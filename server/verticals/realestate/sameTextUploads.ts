/**
 * THE SAME FILE UPLOADED AGAIN: THE NEWER READ IS THE READING OF IT (the owner's yes, 10-21, D1: "Take rows off by marking
 * (removedAt, never deleted) when a later read of the same file text no longer has them"; the 98 live rows of upload #431,
 * RetailReport3.pdf, whose text is the very text of #434, RetailReport.pdf: 65 of its page bullets read as listings by the
 * read of 10-20 14:23, and 33 copies of #434's spaces under older keys; and D4: suite 90 kept #431's $8.75 though #434's read
 * of it states no rent).
 *
 * An earlier upload on file whose extracted text is the same, whole, as this upload's (a typed equality of the two files' text,
 * never a word looked for) is read again by this read. So, once this read has landed:
 *   - each live reading of the earlier upload is marked taken off (never deleted);
 *   - a listing no live reading holds after that (no other upload's, none he stated in chat) is marked taken off: the same
 *     text, read now, does not have it;
 *   - a listing still held: a value only the earlier upload's readings stated, that no live reading states, is taken off (its old
 *     value kept on its line of the record of changes): it is not in the file as read now (D4: suite 90's $8.75); a value it
 *     holds from the earlier upload's reading that the live readings state otherwise takes the newest live reading's (D3:
 *     suite 17-B kept #431's rent top 3.50, #434's read of it states 2.95). Every other value stays as it is.
 * samePlan reads and decides, writing nothing; applySame writes the plan it is given, through the stores, in one transaction.
 * Run by the market report reader once a read lands, and by scripts/mark-same-text-uploads.ts for the rows already on file.
 */
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { inList } from "../../inList";
import { businessDocuments, listingHistory, listings } from "../../../drizzle/schema";
import { getDb } from "../../db";

export type SamePlan = {
  uploadId: number;
  /** The earlier uploads of the same text, on file. */ earlier: Array<{ id: number; fileName: string }>;
  /** Their live readings, each with its listing. */ readingsOff: Array<{ id: number; uploadId: number; listingId: number | null; address: string }>;
  /** Listings no live reading holds once those are off. */ listingsOff: Array<{ id: number; address: string }>;
  /** Values of listings still held that only those readings stated. */ valuesOff: Array<{ listingId: number; address: string; field: string; value: unknown }>;
  /** Values of listings still held that came from those readings, the live readings stating another: the newest live one's. */
  valuesSet: Array<{ listingId: number; address: string; field: string; from: unknown; to: unknown }>;
};

const blank = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
/** Two values of one fact the same: a day by its day, a figure to six places, a list in order, words as they are. Pure. */
const same = (a: unknown, b: unknown): boolean => {
  const k = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" ? String(Math.round(v * 1e6) / 1e6) : Array.isArray(v) ? v.map(String).sort().join("|") : String(v));
  return k(a) === k(b);
};

/** The plan for this upload: what its earlier uploads of the same text leave, to be taken off. Read only. */
export async function samePlan(businessId: number, uploadId: number): Promise<SamePlan> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const plan: SamePlan = { uploadId, earlier: [], readingsOff: [], listingsOff: [], valuesOff: [], valuesSet: [] };
  const [me] = await db.select({ id: businessDocuments.id }).from(businessDocuments)
    .where(and(eq(businessDocuments.businessId, businessId), eq(businessDocuments.id, uploadId), sql`coalesce(${businessDocuments.extractedText}, '') <> ''`));
  if (!me) return plan;
  plan.earlier = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName }).from(businessDocuments)
    .where(and(eq(businessDocuments.businessId, businessId), ne(businessDocuments.id, uploadId), isNull(businessDocuments.removedAt), sql`${businessDocuments.id} < ${uploadId}`,
      sql`${businessDocuments.extractedText} = (select d."extractedText" from "businessDocuments" d where d.id = ${uploadId})`));
  if (!plan.earlier.length) return plan;
  const earlierIds = plan.earlier.map((e) => e.id);
  const { LISTING_VALUE_FACTS } = await import("./entities/marketListing");
  const off = await db.select({ id: listingHistory.id, uploadId: listingHistory.documentId, listingId: listingHistory.listingId, address: listingHistory.address }).from(listingHistory)
    .where(and(eq(listingHistory.businessId, businessId), inList(listingHistory.documentId, earlierIds), isNull(listingHistory.removedAt)));
  plan.readingsOff = off.map((r) => ({ id: r.id, uploadId: Number(r.uploadId), listingId: r.listingId, address: r.address ?? "" }));
  const ids = Array.from(new Set(off.map((r) => r.listingId).filter((x): x is number => x != null)));
  if (!ids.length) return plan;
  const offIds = new Set(off.map((r) => r.id));
  // Every live reading of those listings (the earlier upload's among them), and the listings themselves, by the value facts.
  const H = listingHistory as unknown as Record<string, never>, L = listings as unknown as Record<string, never>;
  const readings = await db.select({ id: listingHistory.id, listingId: listingHistory.listingId, ...Object.fromEntries(LISTING_VALUE_FACTS.map((f) => [f, H[f]])) } as never).from(listingHistory)
    .where(and(eq(listingHistory.businessId, businessId), inList(listingHistory.listingId, ids), isNull(listingHistory.removedAt))) as Array<Record<string, unknown>>;
  const held = await db.select({ id: listings.id, address: listings.address, ...Object.fromEntries(LISTING_VALUE_FACTS.map((f) => [f, L[f]])) } as never).from(listings)
    .where(and(eq(listings.businessId, businessId), inList(listings.id, ids), isNull(listings.removedAt))) as Array<Record<string, unknown>>;
  for (const l of held) {
    const id = Number(l.id);
    const mine = readings.filter((r) => Number(r.listingId) === id);
    const left = mine.filter((r) => !offIds.has(Number(r.id)));
    if (!left.length) { plan.listingsOff.push({ id, address: String(l.address) }); continue; }
    const gone = mine.filter((r) => offIds.has(Number(r.id)));
    const newest = left.slice().sort((a, b) => Number(b.id) - Number(a.id));
    for (const f of LISTING_VALUE_FACTS) {
      if (f === "address" || blank(l[f])) continue;
      const stated = newest.filter((r) => !blank(r[f]));
      if (!stated.length) {
        if (gone.some((r) => !blank(r[f]))) plan.valuesOff.push({ listingId: id, address: String(l.address), field: f, value: l[f] });
        continue;
      }
      // Its value is the earlier upload's reading's, and no live reading states it: the newest live reading's instead.
      if (stated.some((r) => same(r[f], l[f]))) continue;
      if (gone.some((r) => same(r[f], l[f]))) plan.valuesSet.push({ listingId: id, address: String(l.address), field: f, from: l[f], to: stated[0][f] });
    }
  }
  return plan;
}

/** The plan, as lines. Pure. */
export function samePlanLines(p: SamePlan): string[] {
  if (!p.earlier.length) return [`upload #${p.uploadId}: no earlier upload on file has the same text`];
  return [
    `upload #${p.uploadId}: the same text as ${p.earlier.map((e) => `#${e.id} ${e.fileName}`).join(", ")}`,
    `${p.readingsOff.length} readings of ${p.earlier.length === 1 ? "it" : "them"} to mark taken off`,
    `${p.listingsOff.length} listings no live reading holds after that, to mark taken off:`, ...p.listingsOff.map((l) => `  #${l.id} ${l.address}`),
    `${p.valuesOff.length} values only those readings stated, to take off:`, ...p.valuesOff.map((v) => `  #${v.listingId} ${v.address} ${v.field} = ${String(v.value)}`),
    `${p.valuesSet.length} values from those readings that the live readings state otherwise, to set to the newest live reading's:`,
    ...p.valuesSet.map((v) => `  #${v.listingId} ${v.address} ${v.field} ${String(v.from)} -> ${String(v.to)}`),
  ];
}

/** The plan, written through the stores in one transaction, each change on its line. Returns what was written; throws a refusal. */
export async function applySame(businessId: number, p: SamePlan): Promise<{ readings: number; listings: number; values: number }> {
  if (!p.readingsOff.length) return { readings: 0, listings: 0, values: 0 };
  const { LISTING_SNAPSHOT_STORE, MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const said = `the same file as ${p.earlier.map((e) => `upload #${e.id} (${e.fileName})`).join(", ")}, read again as upload #${p.uploadId}`;
  const sure = (w: { ok: boolean; refused?: string }, what: string) => { if (!w.ok) throw new RefusedWrite(`${what} was not written: ${w.refused}`); };
  return inOneTransaction(businessId, async () => {
    const r = await LISTING_SNAPSHOT_STORE.markMany(businessId, p.readingsOff.map((x) => ({ id: x.id, said })), true, { op: "same_text" });
    r.forEach((w, i) => sure(w, `reading #${p.readingsOff[i].id}`));
    const l = p.listingsOff.length ? await MARKET_LISTING_STORE.markMany(businessId, p.listingsOff.map((x) => ({ id: x.id, said })), true, { op: "same_text" }) : [];
    l.forEach((w, i) => sure(w, `listing #${p.listingsOff[i].id}`));
    const byListing = new Map<number, string[]>();
    for (const v of p.valuesOff) byListing.set(v.listingId, [...(byListing.get(v.listingId) ?? []), v.field]);
    for (const [id, fields] of Array.from(byListing)) sure(await MARKET_LISTING_STORE.update(businessId, id, {}, { domain: true, op: "same_text", said, clear: fields }), `listing #${id}'s ${fields.join(", ")}`);
    const setOn = new Map<number, Record<string, unknown>>();
    for (const v of p.valuesSet) setOn.set(v.listingId, { ...(setOn.get(v.listingId) ?? {}), [v.field]: v.to });
    for (const [id, patch] of Array.from(setOn)) sure(await MARKET_LISTING_STORE.update(businessId, id, patch, { domain: true, op: "same_text", said }), `listing #${id}'s ${Object.keys(patch).join(", ")}`);
    return { readings: r.length, listings: l.length, values: p.valuesOff.length + p.valuesSet.length };
  });
}
