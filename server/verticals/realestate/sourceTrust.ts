/**
 * SOURCE TRUST (plan item c, the owner's ranking 10-24: "my own words win, a newer report wins, a broker's own flyer beats an aggregator
 * report of the same or older date"; same-date conflicts across files flagged).
 *   - What kind of file a reading is from is what Claude named the file (businessDocuments.kind): market_export is a report, brochure
 *     a listing broker's own flyer. Code maps one typed name to the other; it never reads the file's words for it.
 *   - The order of a suite's readings (listingsTable.ts planListing): the newer day wins; on the same day the flyer outranks the report;
 *     what he said in chat wins over every file. Every reading is kept on the suite's history.
 *   - Two files of the same day that disagree about a suite are named on it (listings.sameDayDiffer, the other file) and said at the
 *     save, with which one shows: compared as typed values, never as words.
 */
import { sql } from "drizzle-orm";
import { getDb } from "../../db";

export type SourceKind = "report" | "broker_flyer";

/** The kind of file an upload is, from what Claude named it; null when it was named neither. */
export async function sourceKindOf(businessId: number, documentId: number): Promise<SourceKind | null> {
  const { getBusinessDocumentOf } = await import("../../db");
  const kind = ((await getBusinessDocumentOf(businessId, documentId)) as { kind?: string | null } | undefined)?.kind ?? null;
  return kind === "market_export" ? "report" : kind === "brochure" ? "broker_flyer" : null;
}

/** The typed fields two readings of a suite are compared on (as the one file's several entries are, save.ts COMPARED). */
const COMPARED: Array<[column: string, label: string]> = [
  ["sfMin", "size"], ["sfMax", "size"], ["rentMin", "asking rent"], ["rentMax", "asking rent"],
  ["rentMonthMin", "monthly rent"], ["rentMonthMax", "monthly rent"], ["leaseBasis", "lease basis"], ["leaseType", "lease type"],
  ["availableBy", "free date"], ["floor", "floor"],
];

/**
 * AFTER A FILE IS SAVED: each suite this file reads that another file of the same day also reads, where the two disagree on a typed
 * field, is named on the suite (the fields and the other file) through its store; the lines said at the save name the suite, the
 * fields and which file's values show. A suite where they agree is cleared of an earlier such mark from this file.
 */
export async function sameDayDiffers(businessId: number, documentId: number, day: string, said: string): Promise<string[]> {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  const differ = COMPARED.map(([c]) => sql`CASE WHEN a.${sql.identifier(c)} IS DISTINCT FROM b.${sql.identifier(c)} AND a.${sql.identifier(c)} IS NOT NULL AND b.${sql.identifier(c)} IS NOT NULL THEN ${c} END`);
  const rows = (await d.execute(sql`
    SELECT a."listingId" AS id, b."documentId" AS other, b."fileName" AS "otherName", a."sourceKind" AS mine, b."sourceKind" AS theirs,
      l.address, l.space, l."lastDocumentId" AS shown, array_remove(ARRAY[${sql.join(differ, sql`, `)}]::text[], NULL) AS fields
    FROM "listingHistory" a
    JOIN "listingHistory" b ON b."businessId" = a."businessId" AND b."listingId" = a."listingId" AND b."documentId" IS NOT NULL
      AND b."documentId" <> a."documentId" AND b."removedAt" IS NULL AND (b."observedAt" AT TIME ZONE 'UTC')::date = ${day}::date
    JOIN listings l ON l.id = a."listingId" AND l."businessId" = a."businessId"
    WHERE a."businessId" = ${businessId} AND a."documentId" = ${documentId} AND a."removedAt" IS NULL AND a."listingId" IS NOT NULL
    ORDER BY a."listingId", b."documentId" DESC`)) as unknown as Array<{ id: number; other: number; otherName: string | null; mine: string | null; theirs: string | null; address: string | null; space: string | null; shown: number | null; fields: string[] }>;
  // One line a suite: the latest other file of the day it disagrees with.
  const bySuite = new Map<number, (typeof rows)[number]>();
  for (const r of rows) if (r.fields.length && !bySuite.has(r.id)) bySuite.set(r.id, r);
  const { MARKET_LISTING_STORE } = await import("./entities");
  const marks = Array.from(bySuite.values()).map((r) => ({ id: r.id, patch: { sameDayDiffer: r.fields, sameDayDifferDocId: r.other }, said }));
  // A suite of this file that agrees with every file of its day now: an earlier same-day mark against one of those is taken off.
  const agree = Array.from(new Set(rows.map((r) => r.id))).filter((id) => !bySuite.has(id));
  const cleared = agree.length ? (await d.execute(sql`SELECT id FROM listings WHERE "businessId" = ${businessId} AND id = ANY(${sql.param(agree)}::int[]) AND "sameDayDiffer" IS NOT NULL`)) as unknown as Array<{ id: number }> : [];
  const writes = [
    ...marks,
    ...cleared.map((r) => ({ id: r.id, patch: { sameDayDiffer: null, sameDayDifferDocId: null }, said, clear: ["sameDayDiffer", "sameDayDifferDocId"] })),
  ];
  if (writes.length) {
    const w = await MARKET_LISTING_STORE.updateMany(businessId, writes as never, { domain: true, op: "same_day_differ" });
    const bad = w.find((x) => !x.ok); if (bad) throw new Error(String((bad as { refused?: string }).refused));
  }
  const label = (c: string) => COMPARED.find(([k]) => k === c)?.[1] ?? c;
  return Array.from(bySuite.values()).map((r) => {
    const where = `${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ r.address ?? "a suite"}${r.space ? `, suite ${r.space}` : ""}`;
    // Which file's values the suite shows: the newest by his ranking (its newest file on the listing, written by the save).
    const which = r.shown === documentId ? "this file's" : r.shown === r.other ? `${r.otherName ?? "the other file"}'s` : null;
    const why = r.mine !== r.theirs && (r.mine === "broker_flyer" || r.theirs === "broker_flyer") ? " (a broker's flyer outranks a report of the same day)" : "; check which is right";
    const shows = which ? `the suite shows ${which} values${why}` : `check which is right`;
    const dated = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return `${where}: this file and ${r.otherName ?? "another file"}, both of ${dated}, differ on ${Array.from(new Set(r.fields.map(label))).join(", ")}; both are kept; ${shows}`;
  });
}
