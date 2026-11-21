/**
 * ONE UPLOAD'S LISTINGS AGAINST THE READER'S OWN READING OF IT (the owner's yes, 10-21, check C: "for an upload id, it compares
 * every saved listing value with the reader's own stored reading of the file ... It reports mismatches. It runs after every
 * upload and on demand"). Read only. Run by scripts/check-upload-against-source.ts, and logged by the market report reader once
 * its save has landed (it stops nothing).
 *
 * The reader's reading of the file is its reading of each space, kept under the upload (listingHistory: every value the file
 * states, typed), and the read's own counts (the spaces it handed over, the spaces and listings the report states, the rows
 * not stored). Against them:
 *   count      the readings on file against the spaces handed over less those not stored, the spaces and listings stated;
 *   not read   each cell the read kept as written, not read as its field's value (its own list, N5);
 *   values     every value a reading states (LISTING_VALUE_FACTS: sizes, rents per month, basis, availability, contact, the
 *              rest; and the rent as quoted with its unit)
 *              against the listing it was written to: none on the listing ("lost"), or another value there ("differs": the
 *              listing kept its own, rule 2, or a newer file holds it; said which);
 *   building   a listing with no building, or a building at another address than the listing's;
 *   duplicates two spaces of the file written to one listing; two listings of the file that are the same space (sameSpace.ts);
 *   extras     each of his fields the file's columns feed: how many of its listings hold a value, and how many cells were kept
 *              as written for it (told, not a mismatch: a row may not state it).
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { businessDocuments, entityAttributeDefs, entityAttributeValues, listingCells, properties } from "../../../drizzle/schema";
import { getDb } from "../../db";

/** A cell the read kept as written, not read as its field's value (listingsTable.ts CellNotRead). */
type CellNotRead = { listing: string; field: string; asWritten: string; why: string; where?: string };
/** The read's own counts: given by the reader as it ends, or read from its job (the script). */
export type ReadCounts = { spacesRead?: number; rowsNotStored?: number; spacesStated?: number; listingsStated?: number; /** Each cell it kept as written (N5). */ cellsNotRead?: CellNotRead[] };
export type UploadMismatch = { kind: "count" | "lost" | "differs" | "building" | "duplicate" | "no listing" | "not read"; said: string; listingId?: number; readingId?: number; field?: string };
export type UploadCheck = { uploadId: number; fileName: string; readings: number; listings: number; counts: ReadCounts | null; mismatches: UploadMismatch[]; extras: string[] };

const blank = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
/** A value as compared: a day as its day, a figure to six places, a list in order, words trimmed. Pure. */
function compared(v: unknown): string | null {
  if (blank(v)) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return String(Math.round(v * 1e6) / 1e6);
  if (Array.isArray(v)) return v.map(String).sort().join(" | ");
  return String(v).trim();
}
const shown = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : Array.isArray(v) ? v.join(", ") : String(v));

/** The read's counts kept on its job, newest first: the job that read this upload. Null when none is on file. */
export async function readCountsOf(businessId: number, uploadId: number): Promise<ReadCounts | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { jobs } = await import("../../../drizzle/schema");
  const { sql, desc } = await import("drizzle-orm");
  const [job] = await db.select({ result: jobs.result }).from(jobs).where(and(eq(jobs.businessId, businessId), eq(jobs.kind, "document"), eq(jobs.status, "done"),
    sql`(${jobs.result}->>'documentId' = ${String(uploadId)} or ${jobs.result}->'resume'->'args'->>'documentId' = ${String(uploadId)})`)).orderBy(desc(jobs.id)).limit(1);
  const r = job?.result as Record<string, unknown> | null | undefined;
  if (!r) return null;
  const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : undefined);
  return { spacesRead: n("spacesRead"), rowsNotStored: Array.isArray(r.rowsNotStored) ? r.rowsNotStored.length : 0, spacesStated: n("spacesStated"), listingsStated: n("listingsStated"),
    cellsNotRead: Array.isArray(r.cellsNotRead) ? (r.cellsNotRead as CellNotRead[]) : [] };
}

/** The upload's listings against its reading. Read only. Throws when the upload is not his or cannot be read. */
export async function uploadAgainstReading(businessId: number, uploadId: number, counts: ReadCounts | null): Promise<UploadCheck> {
  oldPathCalled("uploadAgainstReading");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [doc] = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName }).from(businessDocuments)
    .where(and(eq(businessDocuments.businessId, businessId), eq(businessDocuments.id, uploadId)));
  if (!doc) throw new Error(`upload #${uploadId} is not one of account ${businessId}'s`);
  const { marketReadings, marketListings } = await import("./marketStore");
  const { LISTING_VALUE_FACTS } = await import("./entities/marketListing");
  // Every value the listing shows, and the rent as the file quoted it with its unit (kept on the reading whole).
  const COMPARED = [...LISTING_VALUE_FACTS, "rentMin", "rentMax", "rentUnit"];
  const readings = (await marketReadings(businessId, [uploadId])).filter((r) => r.documentId === uploadId);
  const all = await marketListings(businessId, { withRemoved: true, withMarked: true });
  const byId = new Map(all.map((l) => [l.id, l] as const));
  const mine = Array.from(new Set(readings.map((r) => r.listingId).filter((x): x is number => x != null))).map((id) => byId.get(id)).filter((l): l is NonNullable<typeof l> => !!l);
  const out: UploadMismatch[] = [];

  // Count.
  if (counts?.spacesRead != null) {
    const expected = counts.spacesRead - (counts.rowsNotStored ?? 0);
    if (expected !== readings.length) out.push({ kind: "count", said: `${readings.length} readings on file; the read handed over ${counts.spacesRead} spaces${counts.rowsNotStored ? `, ${counts.rowsNotStored} not stored` : ""}` });
  }
  if (counts?.spacesStated != null && counts.spacesStated !== readings.length) out.push({ kind: "count", said: `${readings.length} readings on file; the report states ${counts.spacesStated} spaces` });
  const numbers = new Set(readings.map((r) => (r.fields as { report?: { listing?: string | null } }).report?.listing).filter(Boolean));
  if (counts?.listingsStated != null && numbers.size && counts.listingsStated !== numbers.size) out.push({ kind: "count", said: `${numbers.size} of the report's listings on file; the report states ${counts.listingsStated}` });

  // CELLS NOT READ, EACH A MISMATCH (pass 2, N5: all 39 suites of #450 lost their grease duct status, refused at the save, and the
  // check saw none of it): a value the file states that no listing holds.
  for (const c of counts?.cellsNotRead ?? []) out.push({ kind: "not read", said: `${c.where ? `${c.where}, ` : ""}${c.listing}: ${c.field} "${c.asWritten}" kept as written, not read (${c.why})` });

  // Values, reading by reading.
  for (const r of readings) {
    const l = r.listingId != null ? byId.get(r.listingId) : undefined;
    if (!l) { out.push({ kind: "no listing", readingId: r.historyId, said: `reading #${r.historyId} (${r.fields.address}) is written to no listing on file` }); continue; }
    const where = `listing #${l.id} (${l.address}${l.removedAt ? ", taken off" : ""}${l.sameAsId ? `, marked the same as #${l.sameAsId}` : ""})`;
    const newer = l.lastDocumentId != null && l.lastDocumentId !== uploadId ? ` (its newest file is upload #${l.lastDocumentId})` : " (the listing kept its own value)";
    for (const f of COMPARED) {
      const top = l as unknown as Record<string, unknown>;
      const inReading = (r.fields as Record<string, unknown>)[f], onListing = f in top ? top[f] : (l.fields as Record<string, unknown>)[f];
      const a = compared(inReading), b = compared(onListing);
      if (a == null || a === b) continue;
      if (b == null) out.push({ kind: "lost", listingId: l.id, readingId: r.historyId, field: f, said: `${where} ${f}: the file states ${shown(inReading)}, the listing has none` });
      else out.push({ kind: "differs", listingId: l.id, readingId: r.historyId, field: f, said: `${where} ${f}: the file states ${shown(inReading)}, the listing has ${shown(onListing)}${newer}` });
    }
  }

  // Building.
  const propIds = Array.from(new Set(mine.map((l) => l.propertyId).filter((x): x is number => x != null)));
  const props = propIds.length ? await db.select({ id: properties.id, address: properties.address }).from(properties).where(and(eq(properties.businessId, businessId), inList(properties.id, propIds))) : [];
  const propAt = new Map(props.map((p) => [p.id, p.address] as const));
  for (const l of mine) {
    if (l.propertyId == null) { out.push({ kind: "building", listingId: l.id, said: `listing #${l.id} (${l.address}) has no building` }); continue; }
    const at = propAt.get(l.propertyId);
    if (at == null) out.push({ kind: "building", listingId: l.id, said: `listing #${l.id} (${l.address}): its building #${l.propertyId} is not on file` });
    // resolver-ok: an address tied record to record (a listing, a building, a reading), not his words; the listing area's item 2.L (1aj), desk 1cf
    else if (at.trim().toLowerCase() !== l.address.trim().toLowerCase()) out.push({ kind: "building", listingId: l.id, said: `listing #${l.id} (${l.address}) is on building #${l.propertyId} at ${at}` });
  }

  // Duplicates.
  const perListing = new Map<number, number[]>();
  for (const r of readings) if (r.listingId != null) perListing.set(r.listingId, [...(perListing.get(r.listingId) ?? []), r.historyId]);
  for (const [id, hs] of Array.from(perListing)) if (hs.length > 1) out.push({ kind: "duplicate", listingId: id, said: `${hs.length} spaces of the file (readings #${hs.join(", #")}) are written to one listing, #${id}` });
  const { twinsOf } = await import("./listingTwins");
  for (const p of twinsOf(mine).pairs) out.push({ kind: "duplicate", listingId: p.marked.id, said: `listings #${p.kept.id} and #${p.marked.id} (${p.kept.address}) are the same space` });

  // His fields the file's columns feed: told, not a mismatch.
  const extras: string[] = [];
  const map = (await (await import("./columnMaps")).columnMapsOf(businessId)).get(uploadId);
  const keys = (map?.custom ?? []).map((c) => c.field.key);
  if (keys.length && mine.length) {
    const ids = mine.map((l) => l.id);
    const held = await db.select({ key: entityAttributeDefs.key, recordId: entityAttributeValues.recordId }).from(entityAttributeValues)
      .innerJoin(entityAttributeDefs, eq(entityAttributeDefs.id, entityAttributeValues.defId))
      .where(and(eq(entityAttributeValues.businessId, businessId), eq(entityAttributeValues.current, true), inList(entityAttributeValues.recordId, ids), inList(entityAttributeDefs.key, keys)));
    // The cells read through their contract (R3, 2.10 B).
    const { rowsOf } = await import("../../entities/store");
    const { LISTING_CELL } = await import("./entities/marketListing");
    const cells = (await rowsOf<{ fieldKey: string | null }>(LISTING_CELL, businessId, {}, { where: [inList(listingCells.listingId, ids), inList(listingCells.fieldKey, keys), isNull(listingCells.removedAt)] })).map((r) => ({ key: r.fieldKey }));
    for (const k of keys) {
      const n = new Set(held.filter((h) => h.key === k).map((h) => h.recordId)).size, c = cells.filter((x) => x.key === k).length;
      extras.push(`${k}: ${n} of ${mine.length} listings hold a value${c ? `; ${c} cells kept as written` : ""}`);
    }
  }
  return { uploadId, fileName: doc.fileName, readings: readings.length, listings: mine.length, counts, mismatches: out, extras };
}

/** The check, as lines. Pure. */
export function uploadCheckLines(c: UploadCheck): string[] {
  const n = c.counts;
  return [
    `upload #${c.uploadId} ${c.fileName}: ${c.readings} readings, ${c.listings} listings; ${n ? `the read: ${n.spacesRead ?? "?"} spaces handed over, ${n.rowsNotStored ?? 0} not stored, ${n.spacesStated ?? "?"} spaces and ${n.listingsStated ?? "?"} listings stated` : "the read's counts are not on file"}`,
    ...(c.mismatches.length ? [`${c.mismatches.length} mismatches:`, ...c.mismatches.map((m) => `  ${m.kind}: ${m.said}`)] : ["no mismatches"]),
    ...(c.extras.length ? ["his fields from its columns:", ...c.extras.map((e) => `  ${e}`)] : []),
  ];
}

/**
 * ONCE A READ'S SAVE HAS LANDED (marketReportReader.ts): check B (the account's values kept as words, typedValuesCheck.ts) and
 * check C (this upload against its reading), in turn, each logged for the desk. They stop nothing: one that cannot read is
 * logged as not read.
 */
export async function logUploadChecks(businessId: number, uploadId: number, counts: ReadCounts): Promise<void> {
  oldPathCalled("logUploadChecks");
  const notRead = (what: string, e: unknown) => console.error(`[${what}] biz=${businessId} upload #${uploadId}: not read: ${e instanceof Error ? e.message : String(e)}`);
  try { await (await import("../../typedValuesCheck")).logValuesAsWords(businessId, uploadId); } catch (e) { notRead("typed values", e); }
  try {
    const c = await uploadAgainstReading(businessId, uploadId, counts);
    console.log(`[upload check] biz=${businessId} ${uploadCheckLines(c).join("\n  ")}`);
  } catch (e) { notRead("upload check", e); }
}
