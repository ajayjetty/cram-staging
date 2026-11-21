/**
 * LISTING FRESHNESS (the owner and Paul, 10-24, plan item a). Reports come a couple of times a week, each an export filtered by area,
 * type and size. The newest report wins (the save, listingsTable.ts). Here, after a report is saved:
 *   1. ITS COVERAGE, typed on its upload: the filters the export prints when the read kept them (coverageFrom printed: the model reads
 *      them, code stores them), else worked out in SQL from its own rows (rows): its towns, its space uses, its smallest and largest
 *      size, and the day it is as of.
 *   2. NOT IN LATEST: a listing of his that this newer report covers (its town among the report's towns, its space use among its uses
 *      (its own space use, else its building's property type) when the report names any, its size inside the report's range, last seen before the report's day) and that this report does not
 *      list is marked (listings.notInLatestDocId, notInLatestSince): "not in latest report since <day>, unconfirmed". Never leased; a
 *      listing he marked leased or off the market, set aside, taken off or marked the same space is left as it is. A listing this report
 *      lists has its mark taken off. Only reports whose coverage overlaps are compared: that is the coverage test itself.
 *   3. STALE: a listing whose newest reading is older than his staleListingWeeks (4) weeks; read in SQL wherever it is said (staleSql).
 * Every mark goes through the listing's store (its line on the record of changes, never a delete). No word is read for its meaning: the
 * compares are of typed values (town, space use, size, days).
 */
import { and, eq, sql, type SQL } from "drizzle-orm";
import { businessDocuments, businesses, listings } from "../../../drizzle/schema";
import { getDb } from "../../db";

export type Coverage = { towns: string[]; types: string[]; sfMin: number | null; sfMax: number | null; reportDate: string; from: "printed" | "rows" };

async function db() { const d = await getDb(); if (!d) throw new Error("Database not available"); return d; }

/** A report's coverage worked out from its own rows (its readings), and its day. */
export async function coverageFromRows(businessId: number, docId: number, reportDate: string): Promise<Coverage> {
  const [c] = (await (await db()).execute(sql`
    SELECT array_remove(array_agg(DISTINCT l.town), NULL) AS towns, array_remove(array_agg(DISTINCT coalesce(l."spaceUse", p."propertyType")), NULL) AS types,
      min(coalesce(h."sfMin", h."sfMax"))::int AS smin, max(coalesce(h."sfMax", h."sfMin"))::int AS smax
    FROM "listingHistory" h JOIN listings l ON l.id = h."listingId" AND l."businessId" = h."businessId"
    LEFT JOIN properties p ON p.id = l."propertyId" AND p."businessId" = l."businessId"
    WHERE h."businessId" = ${businessId} AND h."documentId" = ${docId} AND h."removedAt" IS NULL`)) as unknown as Array<{ towns: string[] | null; types: string[] | null; smin: number | null; smax: number | null }>;
  return { towns: c?.towns ?? [], types: c?.types ?? [], sfMin: c?.smin ?? null, sfMax: c?.smax ?? null, reportDate, from: "rows" };
}

/** The coverage typed on the upload (businessDocuments), through its store. */
async function keepCoverage(businessId: number, docId: number, c: Coverage): Promise<void> {
  const { writeBusinessDocument } = await import("../../db");
  await writeBusinessDocument(businessId, docId, { reportDate: c.reportDate, coverageTowns: c.towns, coverageTypes: c.types, coverageSfMin: c.sfMin, coverageSfMax: c.sfMax, coverageFrom: c.from } as never);
}

/**
 * AFTER A REPORT IS SAVED (uploadV2/save.ts): its coverage kept, then the listings it covers and does not list marked, and the ones it
 * lists unmarked. `printed`: the coverage the export prints, as the read kept it (none: worked out from its rows). The counts, said.
 */
export async function afterReportSaved(businessId: number, docId: number, reportDate: string, printed: Omit<Coverage, "reportDate" | "from"> | null, said: string): Promise<{ marked: number; cleared: number; coverage: Coverage }> {
  const rows = await coverageFromRows(businessId, docId, reportDate);
  // What the export prints wins where it says it (its filters); what it does not say is taken from its rows.
  const c: Coverage = printed ? { towns: printed.towns.length ? printed.towns : rows.towns, types: printed.types.length ? printed.types : rows.types, sfMin: printed.sfMin ?? rows.sfMin, sfMax: printed.sfMax ?? rows.sfMax, reportDate, from: "printed" } : rows;
  await keepCoverage(businessId, docId, c);
  const { MARKET_LISTING_STORE } = await import("./entities");
  const d = await db();
  // Listed by this report: any mark it had is taken off.
  const listed = (await d.execute(sql`SELECT l.id FROM listings l WHERE l."businessId" = ${businessId} AND l."notInLatestDocId" IS NOT NULL
    AND EXISTS (SELECT 1 FROM "listingHistory" h WHERE h."listingId" = l.id AND h."documentId" = ${docId} AND h."removedAt" IS NULL)`)) as unknown as Array<{ id: number }>;
  if (listed.length) {
    const w = await MARKET_LISTING_STORE.updateMany(businessId, listed.map((r) => ({ id: r.id, patch: { notInLatestDocId: null, notInLatestSince: null }, said, clear: ["notInLatestDocId", "notInLatestSince"] })), { domain: true, op: "in_latest" });
    const bad = w.find((x) => !x.ok); if (bad) throw new Error(String((bad as { refused?: string }).refused));
  }
  if (!c.towns.length) return { marked: 0, cleared: listed.length, coverage: c };
  // Covered by this report and not in it: marked (never leased), only listings in play and last seen before its day.
  const covered = (await d.execute(sql`SELECT l.id FROM listings l LEFT JOIN properties p ON p.id = l."propertyId" AND p."businessId" = l."businessId" WHERE l."businessId" = ${businessId}
    AND l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NULL AND l."setAsideAt" IS NULL AND l."notInLatestDocId" IS NULL
    AND l.town = ANY(${sql.param(c.towns)}::text[])
    ${c.types.length ? sql`AND coalesce(l."spaceUse", p."propertyType") = ANY(${sql.param(c.types)}::text[])` : sql``}
    ${c.sfMin != null ? sql`AND coalesce(l."sfMax", l."sfMin") >= ${c.sfMin}` : sql``}
    ${c.sfMax != null ? sql`AND coalesce(l."sfMin", l."sfMax") <= ${c.sfMax}` : sql``}
    AND l."lastSeenAt" < ${reportDate}::date
    AND NOT EXISTS (SELECT 1 FROM "listingHistory" h WHERE h."listingId" = l.id AND h."documentId" = ${docId} AND h."removedAt" IS NULL)`)) as unknown as Array<{ id: number }>;
  if (covered.length) {
    const w = await MARKET_LISTING_STORE.updateMany(businessId, covered.map((r) => ({ id: r.id, patch: { notInLatestDocId: docId, notInLatestSince: reportDate }, said })), { domain: true, op: "not_in_latest" });
    const bad = w.find((x) => !x.ok); if (bad) throw new Error(String((bad as { refused?: string }).refused));
  }
  return { marked: covered.length, cleared: listed.length, coverage: c };
}

/** STALE, in SQL: a listing whose newest reading is older than his staleListingWeeks weeks (his business's own setting). */
export const staleSql = (businessId: number): SQL => sql`${listings.lastSeenAt} < now() - make_interval(weeks => (SELECT ${businesses.staleListingWeeks} FROM ${businesses} WHERE ${businesses.id} = ${businessId}))`;

/** His weeks before a listing is stale; undefined when not on file (Rule 4: never 4), and then no listing is said stale by age. */
export async function staleWeeksOf(businessId: number): Promise<number | undefined> {
  const { getBusinessById } = await import("../../db");
  return (await getBusinessById(businessId))?.staleListingWeeks ?? undefined;
}
void and; void eq; void businessDocuments;
