/**
 * HIS MARKET LISTINGS: WHAT MAY BE DONE AND READ, DECLARED ON THEIR DESCRIPTION (market listings rebuilt on the descriptions,
 * 10-18). The op that reads one of his PDF market reports again, its own filters beyond the contract's (the listings one
 * upload has that another has not), and its views (his files, listing by listing).
 *
 * The reader itself (marketReportReader.ts: Claude's read of the PDF, reportSpaces.ts) is called, never changed here.
 */
import { z } from "zod";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { inList } from "../../../inList";
import { businessDocuments, listingHistory, listings } from "../../../../drizzle/schema";
import { UPLOAD } from "../../../entities/horizontal/upload";
import { LISTING_SNAPSHOT, LISTING_VALUE_FACTS, SAID_SOURCES } from "./marketListing";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow, ViewSpec } from "../../../records/types";
import { rowsOf } from "../../../entities/store";
import { inputId } from "../../../records/inputId";

const NONE = (label: string): RecordRow => ({ id: 0, label, fields: {} });
const UPLOAD_ID = z.number().int().positive();

/** A PDF market report read again, whole, on his ask: what it stored stays until the new read lands whole. */
async function readAgain(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { readReportAgain } = await import("../marketReportReader");
  const said = await readReportAgain(businessId, inputId(patch.fileId, "fileId"), ctx.reason);
  return { before: NONE("report"), after: NONE("report"), wrote: false, changed: [], said };
}

/**
 * A LISTING HE STATES IN CHAT, MADE OR CHANGED THROUGH THE ONE WRITE PATH OF HIS LISTINGS (step 2, the owner's order 10-21: "listing
 * belongs to listing, not a document"; "listing can be updated"): what he said is a reading on the listing's history, source
 * chat, under this change's own key (listingsTable.ts writeListingRows), exactly as a file's row is; the listing is made from it,
 * or found by its identity (the same space as one on file is that one: its building and its suite) and written: the values he
 * stated over what is on file, each change on its line. Refused by a store: nothing is written, said in its words. Its one caller
 * is save_listing (capabilities/saveListing.ts, plan 11-02 S3); change_record's listing ops point there (via).
 */
export async function saveStatedListing(businessId: number, stated: Record<string, unknown>,
  how: { said: string; changeKey: string; saidSource: (typeof SAID_SOURCES)[number] | null; saidVia: number | null; propertyId: number | null;
    /** A listing on file named by its #id: written to that one, under its own key (save_listing's listingIds). */ listingId?: number; key?: string }): Promise<{ id: number; label: string; made: boolean; fields: Record<string, unknown>;
  /** The facts he stated that this write changed on the listing, from the rows it wrote (its lines on the record of changes). */ changed: string[] }> {
  const { writeListingRows, FileNotSaved } = await import("../listingsTable");
  const { identityOf } = await import("../listingRows");
  const { MARKET_LISTING_STORE, MARKET_LISTING } = await import("./index");
  const { rowOfProjection } = await import("../../../records/doors");
  const { RefusedWrite } = await import("../../../entities/store");
  if (!Object.keys(stated).length) throw new RefusedWrite("Nothing was changed: no fact of a listing was given.");
  const fields = stated as never as import("../listingRows").ListingOfRow["fields"];
  const key = how.key ?? identityOf(fields as never);
  let written: Awaited<ReturnType<typeof writeListingRows>>;
  try {
    // Where what he said comes from, as Claude typed it from his words (0213): kept on the reading, never guessed.
    written = await writeListingRows(businessId, { kind: "chat", said: how.said, changeKey: how.changeKey, saidSource: how.saidSource, saidVia: how.saidVia }, new Date(), [{ key, fields, ...(how.propertyId != null ? { propertyId: how.propertyId } : {}), ...(how.listingId != null ? { listingId: how.listingId } : {}) }]);
  } catch (e) {
    if (e instanceof FileNotSaved) throw new RefusedWrite(`Nothing was changed: ${e.rowsRefused.map((r) => r.why).join("; ")}`);
    throw e;
  }
  if (written.rowsNotWritten.length) throw new RefusedWrite(`Nothing was changed: ${written.rowsNotWritten.map((r) => r.why).join("; ")}`);
  // The listing it was written to, by the key the write gives back (the same space as one on file is that one).
  const { marketListings } = await import("../marketStore");
  const keyNow = written.keyOf.get(key) ?? key;
  const had = how.listingId != null ? { id: how.listingId } : (await marketListings(businessId, { where: [eq(listings.propertyKey, keyNow)], cells: false }))[0];
  const p = had ? await MARKET_LISTING_STORE.get(businessId, had.id) : null;
  if (!p) throw new RefusedWrite("Nothing was changed: the listing could not be read back.");
  const after = rowOfProjection(MARKET_LISTING as never, p as never);
  // WHAT CHANGED, FROM THE ROWS WRITTEN (the desk 11-02: "a write's result says what changed, from the rows written"): the listing's own
  // lines under this change's key, each fact he stated that they wrote; never what was sent.
  const { changesUnder, contractOfChangeKind } = await import("../../../entities/store");
  const lines = (await changesUnder(businessId, how.changeKey)).filter((l) => contractOfChangeKind(l.kind)?.name === MARKET_LISTING.name && l.recordId === after.id);
  const changed = Array.from(new Set(lines.flatMap((l) => Object.keys((l.patch ?? {}) as object)))).filter((k) => k in stated);
  return { id: after.id, label: after.label, made: written.listingsMade > 0, fields: after.fields, changed };
}

export const MARKET_LISTING_OPS: Record<string, OpSpec> = {
  reread_report: {
    effect: "internal", creates: true, startsWork: true, fields: [], form: { fileId: UPLOAD_ID.describe("The PDF market report's upload #id.") },
    describe: "read one of his PDF market reports again, whole (fileId); what it stored stays until the new read lands whole",
    example: { say: "read that sale report again", patch: { fileId: 812 } },
    run: readAgain,
  },
};

// ── Its own filters: the listings one upload has that another has not ─────────────

/**
 * EACH UPLOAD WITH LIVE READINGS OF LISTINGS (the snapshot's contract, none taken off), with how many listings they are of, counted
 * in the database (fix 4, the owner's go 10-21: every reading of the account was read whole to count them); with the upload it is
 * (the upload's contract, none taken off).
 */
async function uploadsWithListings(businessId: number): Promise<Array<{ doc: number; listings: number; name: string; label: string | null; at: Date | null }>> {
  const { getDb } = await import("../../../db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const counts = await db.select({ doc: listingHistory.documentId, listings: sql<number>`count(distinct ${listingHistory.listingId})::int` }).from(listingHistory)
    .where(and(eq(listingHistory.businessId, businessId), LISTING_SNAPSHOT.where(), isNotNull(listingHistory.documentId))).groupBy(listingHistory.documentId)
    // In the order the newest reading of each came in, as the files are listed when they came in at the same moment.
    .orderBy(sql`max(${listingHistory.id}) desc`);
  const docIds = counts.map((c) => Number(c.doc));
  if (!docIds.length) return [];
  const files = new Map((await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, {}, { where: [inList(businessDocuments.id, docIds)] })).map((f) => [f.id, f]));
  return counts.flatMap((c) => {
    const f = files.get(Number(c.doc));
    return f ? [{ doc: f.id, listings: Number(c.listings), name: f.fileName, label: f.label ?? null, at: f.createdAt ?? null }] : [];
  });
}

// ── Views ────────────────────────────────────────────────────────────────────────

/** HIS FILES OF LISTINGS, FILE BY FILE: each upload with how many of his listings it states, the newest first. */
async function files(businessId: number): Promise<{ text: string }> {
  const rows = await uploadsWithListings(businessId);
  if (!rows.length) return { text: "No listings are on file from any upload yet." };
  const byDoc = new Map(rows.map((r) => [r.doc, { name: r.label || r.name, at: r.at ? new Date(r.at as unknown as string) : null, listings: r.listings }] as const));
  const sorted = Array.from(byDoc.entries()).sort((a, b) => (b[1].at?.getTime() ?? 0) - (a[1].at?.getTime() ?? 0));
  const zone = await (await import("../../../zone")).shownZoneOfId(businessId);
  const day = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...zone }) : "a day not on file");
  return { text: [`${sorted.length} upload${sorted.length === 1 ? "" : "s"} with listings, newest first:`, ...sorted.map(([id, d]) => `- upload #${id} ${d.name}, ${day(d.at)}: ${d.listings.toLocaleString("en-US")} listing${d.listings === 1 ? "" : "s"}`)].join("\n") };
}

export const MARKET_LISTING_VIEWS: Record<string, ViewSpec> = {
  files: {
    describe: "his uploads of listings, file by file, each with how many listings it states (inFiles and notInFiles filters then compare two files)",
    one: false,
    example: { say: "what market files do I have" },
    run: (biz) => files(biz),
  },
};
