/**
 * WHICH OF HIS FILES ARE IN HIS LISTINGS, BY THE RECORDS THEMSELVES (the listing contract, 10-18; production turn #3835: a
 * spreadsheet of 470 listings, all stored, was opened in the sandbox and filtered by code for 95 seconds, because the check
 * that holds a stored file for its records looked only at PDF reports).
 *
 * A file is in his listings when the listing contract's store holds its readings (LISTING_SNAPSHOT, by the file's own id;
 * a report the Market Report Reader read holds its own, 10-18). Whatever the file's format. Not while its records are still being written: a spreadsheet's import still running, or a report's read
 * still running or cut short (its records are then partial, and the chat may open the file).
 *
 * The chat turn is told so (chatRouter.ts RECORDS_AND_TEXT): its listings are searched and counted where they are kept, by
 * query_records and query_records over market_listing; the file itself stays open to the turn for what it says beyond them
 * (the owner, 10-19: the file is never closed because its records exist).
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { businessDocuments } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { forClaude } from "../../whichOne";

/**
 * `note`: said beside a file's text when the file is sent or read. `earlier`: the one line said on a later turn of the
 * conversation, when the file was sent earlier and is not sent again: its listings are in his records, and read_file gives
 * its text when a question needs it (the desk's item 13, 10-20: later turns re-read a 158-page report whole).
 */
export type InListings = { ids: number[]; names: string[]; note: string; earlier: string };

export async function filesInListings(businessId: number, uploadIds: number[]): Promise<InListings | null> {
  const ids = Array.from(new Set(uploadIds.filter((n) => Number.isInteger(n) && n > 0)));
  const db = await getDb();
  if (!db || !ids.length) return null;
  const docs = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName }).from(businessDocuments)
    .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), inList(businessDocuments.id, ids)));
  if (!docs.length) return null;
  const reader = await import("./marketReportReader");
  // Still being written: its read not finished.
  const reads = await reader.readStatesOf(businessId, docs.map((d) => d.id));
  // Its readings counted in the database, every file in one read (fix 4: each reading was read whole with its cells to be counted).
  const counts = await (await import("./marketStore")).readingCounts(businessId, docs.map((d) => d.id));
  const found: Array<{ id: number; name: string; readings: number }> = [];
  for (const d of docs) {
    const read = reads.get(d.id);
    if (read && read !== "finished" && read !== "none") continue;
    const held = counts.get(d.id)?.readings ?? 0;
    if (!held) continue;
    found.push({ id: d.id, name: d.fileName, readings: held });
  }
  if (!found.length) return null;
  const one = found.length === 1;
  const each = found.map((f) => `${JSON.stringify(f.name)} (upload #${f.id}): ${f.readings.toLocaleString("en-US")} ${f.readings === 1 ? "listing" : "listings"}`).join("; ");
  return {
    ids: found.map((f) => f.id), names: found.map((f) => f.name),
    note: forClaude(`${one ? "This file is" : "These files are"} in his listings, whole: ${each}. Their listings are records of his, kind market_listing. `
      // #72 (the desk's yes, 10-21): trace 3960 read the whole report before the typed records that held every value.
      // The plan 11-02, step 8: which of them fit a client is match's (inFiles names this upload), never a filter of Claude's own.
      + `Which of ${one ? "its" : "their"} spaces fit a client is match (its searchId, with inFiles [${found.map((f) => f.id).join(", ")}]); what spaces cost side by side is compare; a listing's own facts, by its #id, are query_records with ids; the file's text is for what no field holds. `
      + `For anything else ${one ? "the file says" : "the files say"} (a listing's overview: its operating costs, improvement allowance, free rent, term and options, key money, time on market; a remark, a page), and for any fact those records do not hold, read ${one ? "its" : "their"} text (search_files with ${one ? "its" : "their"} fileId, then read_file) and name the page; a fact missing from the records is never said as not in the file until the text is read. `
      + `To him, say listings and what they hold; never records or a query.`),
    earlier: forClaude(`Sent earlier in this conversation and already in his listings: ${each}. Their listings are records of his, kind market_listing: which fit a client is match with inFiles [${found.map((f) => f.id).join(", ")}]; read_file with ${one ? "its" : "a"} fileId gives ${one ? "its" : "a file's"} text when a question needs what the records do not hold. To him, say listings; never records or a query.`),
  };
}

/**
 * WHAT OF THESE FILES WAS ON FILE ALREADY, FROM THE DATABASE (L68): per file, its saved suites (its readings' listings, a listing marked
 * the same space as another counted as that one), and how many of them carry a reading of another file or of his chat (on file before
 * or beside it, by the suite's typed identity, the save's own match), at how many addresses. A file with no reading: not saved yet.
 */
export async function filesMatched(businessId: number, uploadIds: number[]): Promise<Array<{ id: number; name: string; saved: boolean; suites: number; matched: number; addresses: number }>> {
  if (!uploadIds.length) return [];
  const { getDb } = await import("../../db");
  const { sql } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const ids = uploadIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const idList = sql`ARRAY[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::int[]`;
  const rows = Array.from(await db.execute(sql`
    WITH mine AS (
      SELECT h."documentId" AS doc, coalesce(l."sameAsId", l.id) AS suite, l.address
      FROM "listingHistory" h JOIN listings l ON l.id = h."listingId"
      WHERE h."businessId" = ${businessId} AND h."documentId" = ANY(${idList}) AND h."removedAt" IS NULL),
    other AS (
      SELECT DISTINCT m.doc, m.suite, m.address FROM mine m
      JOIN listings l2 ON coalesce(l2."sameAsId", l2.id) = m.suite AND l2."businessId" = ${businessId}
      JOIN "listingHistory" h2 ON h2."listingId" = l2.id AND h2."removedAt" IS NULL AND (h2."documentId" IS NULL OR h2."documentId" <> m.doc))
    SELECT d.id, d."fileName" AS name, (SELECT count(DISTINCT suite) FROM mine WHERE mine.doc = d.id)::int AS suites,
      (SELECT count(DISTINCT suite) FROM other WHERE other.doc = d.id)::int AS matched, (SELECT count(DISTINCT address) FROM other WHERE other.doc = d.id)::int AS addresses
    FROM "businessDocuments" d WHERE d."businessId" = ${businessId} AND d.id = ANY(${idList})`)) as unknown as Array<{ id: number; name: string; suites: number; matched: number; addresses: number }>;
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name), saved: Number(r.suites) > 0, suites: Number(r.suites), matched: Number(r.matched), addresses: Number(r.addresses) }));
}
