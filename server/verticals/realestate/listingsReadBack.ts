/**
 * WHAT A FILE'S READ OR IMPORT LEFT IN HIS LISTINGS, READ BACK AFTER IT (rule 5, the owner's lifecycle rule 10-20: a job's
 * finish line, its feed line and its push say what the stored rows show, never the job's own input): the file's readings on
 * file (each one a space, through the reading's store), the listings they are tied to, and, of those, how many the run made
 * new or put back, from their own lines on the record of changes after the run's mark (changeMark: the last line's #id before
 * it began; never a clock, AUDIT-11). Everything else tied to the file was on
 * file already. A read that fails throws; the caller says the count could not be read, never a count of none.
 */
import { and, eq, gt, sql } from "drizzle-orm";
import { inList } from "../../inList";
import { recordChanges } from "../../../drizzle/schema";
import { getDb } from "../../db";

export type ListingsReadBack = { spaces: number; listings: number; made: number; back: number; onFile: number;
  /** A report's own listing numbers among its stored readings (reportLayout.ts reportPlaceOf); 0 for a file with none. */ numbered: number };

/** The record of changes' last line of this business now: a run's mark, taken before it writes. */
export async function changeMark(businessId: number): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [r] = await db.select({ n: sql<number>`coalesce(max(${recordChanges.id}), 0)::int` }).from(recordChanges).where(eq(recordChanges.businessId, businessId));
  return Number(r?.n ?? 0);
}

export async function listingsReadBack(businessId: number, documentId: number, mark: number): Promise<ListingsReadBack> {
  const readings = await (await import("./marketStore")).marketReadings(businessId, [documentId]);
  const ids = Array.from(new Set(readings.map((r) => r.listingId).filter((x): x is number => typeof x === "number")));
  const { MARKET_LISTING } = await import("./entities/marketListing");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // MADE BY THIS RUN: a listing with no line on the record of changes before the mark (every listing's making is logged, so one
  // on file before the run has a line before it). PUT BACK: one of the others with its restore line after the mark.
  const firsts = ids.length ? await db.select({ recordId: recordChanges.recordId, first: sql<number>`min(${recordChanges.id})::int` }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, MARKET_LISTING.changeKind), inList(recordChanges.recordId, ids)))
    .groupBy(recordChanges.recordId) : [];
  const made = new Set(firsts.filter((f) => Number(f.first) > mark).map((f) => f.recordId));
  const restores = ids.length ? await db.select({ recordId: recordChanges.recordId }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, MARKET_LISTING.changeKind), inList(recordChanges.recordId, ids),
      eq(recordChanges.op, "restore"), eq(recordChanges.status, "applied"), gt(recordChanges.id, mark))) : [];
  const back = new Set(restores.map((l) => l.recordId).filter((id) => !made.has(id)));
  const { reportPlaceOf } = await import("./reportLayout");
  const numbered = new Set(readings.map((r) => reportPlaceOf(r.fields as never).listing.trim()).filter(Boolean)).size;
  return { spaces: readings.length, listings: ids.length, made: made.size, back: back.size, onFile: ids.length - made.size - back.size, numbered };
}
