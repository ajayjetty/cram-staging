/**
 * HIS LISTINGS ON FILE, ONE SET UNDER ONE ID (the listing contract, 10-18; the owner's turns #3848 to #3850).
 *
 * query_records and query_records over market_listing are the one search of his listings (records.ts listingKind reads
 * them from here). What takes listing ids (the ranking, edit_survey and client_page, plan_tour, check_listings, the
 * deal's open op, a broker's answer) and the market snapshot read the very same listings here, each under the same #id: the
 * listing's own. A listing is on file when he stated it in chat or an upload on file read it (heldOnFile), and he has not
 * set it aside: conditions on the one read of the listings table, through the contract's store, in SQL. Nothing is copied,
 * no file is read; none found is said as none.
 */
import { and, sql, type SQL } from "drizzle-orm";
import { inList } from "../../inList";
import { businessDocuments, listingHistory, listings } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { isDoubtfulRent, rentMiddle } from "./doubtfulRent";
import type { Projection } from "../../entities/defineEntity";
import type { ListingFields } from "./listingsTable";
import { readingOf, type ReadingCells } from "./entities/marketListing";
import { cellsOf } from "./listingCellStore";

export { SNAPSHOT_FORM } from "./listingForms";

/** Which of his uploads a listing must be in: any of `inFiles`, and every one of `inEveryFile` (upload #ids, typed by Claude). */
export type InFiles = { inFiles?: number[]; inEveryFile?: number[] };

/** A listing with a live reading in one of `docs`, uploads on file. One SQL condition on the listings table. */
const inFileOnFile = (businessId: number, docs: number[]): SQL => sql`${listings.id} = any(array(select ${listingHistory.listingId} from ${listingHistory} inner join ${businessDocuments} on ${businessDocuments.id} = ${listingHistory.documentId} where ${listingHistory.businessId} = ${businessId} and ${listingHistory.removedAt} is null and ${businessDocuments.removedAt} is null and ${inList(listingHistory.documentId, docs)}))`;
/**
 * A LISTING IS HIS WHATEVER ITS SOURCE (the owner, 10-21: "listing belongs to listing, not a document"; "the import never removes a
 * listing because no file holds it"): one he stated in chat, or one read from an upload still on file, a reading a later read of
 * that file no longer has included (that is kept on the listing as notInFileId). Only an upload he took off takes its listings
 * with it. One SQL condition on the listings table.
 *
 * Both read the account's readings ONCE per query, as one array each listing is matched against (#72, 10-21): as a test per
 * listing (exists ... where listingId = listings.id) the planner, its row counts not yet gathered, read every reading once per
 * listing: 1,179 ms at 1,500 listings, 6 ms as one array.
 */
const heldOnFile = (businessId: number): SQL => sql`${listings.id} = any(array(select ${listingHistory.listingId} from ${listingHistory} left join ${businessDocuments} on ${businessDocuments.id} = ${listingHistory.documentId} where ${listingHistory.businessId} = ${businessId} and ((${listingHistory.source} = 'chat' and ${listingHistory.removedAt} is null) or (${businessDocuments.id} is not null and ${businessDocuments.removedAt} is null))))`;

/** The listing's own conditions for being on file: in an upload on file (in those asked for), and not set aside by him. */
export function onFileWhere(businessId: number, files: InFiles = {}): SQL[] {
  // Set aside: its own typed column (step 6).
  // Marked the same space as an older listing (0083, #70): in no list or count; the one kept is.
  return [sql`${listings.setAsideAt} is null`, sql`${listings.sameAsId} is null`, files.inFiles?.length ? inFileOnFile(businessId, files.inFiles) : heldOnFile(businessId), ...(files.inEveryFile ?? []).map((d) => inFileOnFile(businessId, [d]))];
}

// EMPTY MEANS UNKNOWN (build-1031 Rule 4): its lowest asking rent as on file; none on file sorts as none, never as its top rent.
const rentOf = (p: Projection): number | null => (p.facts.rentMonthMin ?? null) as number | null;

/**
 * HIS LISTINGS ON FILE MATCHING THE CONTRACT'S TYPED FILTERS AND THE FILES ASKED FOR, through MARKET_LISTING_STORE, each
 * with whether its rent is far below the rest (doubtfulRent.ts; the middle is of every listing on file). Refused in his
 * words when a filter is not the contract's. Throws when they cannot be read.
 */
export async function listingsFound(businessId: number, filter: Record<string, unknown> = {}, files: InFiles = {},
  /** These listings only, by #id (query_records' card, #72): the rents' middle is still of every listing on file. */
  ids?: number[]): Promise<{ rows: Projection[]; doubtful: Set<number> } | { refused: string }> {
  const { MARKET_LISTING_STORE } = await import("./entities");
  if (ids) {
    // THE ROWS FOUND, NOT EVERY LISTING (#72: the card of a query that found one listing read all of them whole): the rents'
    // middle from the rent columns alone, the rows whole by their ids.
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const rents = await db.select({ min: listings.rentMonthMin, max: listings.rentMonthMax }).from(listings)
      .where(and(sql`${listings.businessId} = ${businessId}`, sql`${listings.removedAt} is null`, ...onFileWhere(businessId)));
    const middle = rentMiddle(rents.map((r) => r.min ?? r.max ?? null));
    const rows = ids.length ? await MARKET_LISTING_STORE.find(businessId, filter, { where: [...onFileWhere(businessId, files), inList(listings.id, ids)] }) : [];
    if (!Array.isArray(rows)) return rows;
    return { rows, doubtful: new Set(rows.filter((p) => isDoubtfulRent(rentOf(p), middle)).map((p) => p.id)) };
  }
  // A SEARCH OF HIS LISTINGS IS OF THE SPACES STILL AVAILABLE (L52): one leased or no longer available (spaceGone.ts) is left out; one
  // chosen by its #id (above) is read as it is.
  const available = sql`${listings.offMarketAs} is null`;
  if (!Object.keys(filter).length && !files.inFiles?.length && !files.inEveryFile?.length) {
    const all = await MARKET_LISTING_STORE.find(businessId, {}, { where: [...onFileWhere(businessId), available] });
    if (!Array.isArray(all)) throw new Error(all.refused);
    const middle = rentMiddle(all.map(rentOf));
    return { rows: all, doubtful: new Set(all.filter((p) => isDoubtfulRent(rentOf(p), middle)).map((p) => p.id)) };
  }
  // THE ROWS FOUND, AND EVERY LISTING'S RENT ONLY (fix 4: every listing on file was read whole for the rents' middle): the middle
  // from each listing's two rent facts, typed by its contract; the rows found whole, each marked against it.
  const rows = await MARKET_LISTING_STORE.find(businessId, filter, { where: [...onFileWhere(businessId, files), available] });
  if (!Array.isArray(rows)) return rows;
  const middle = rentMiddle((await (await import("./marketStore")).listingFactsOnly(businessId, ["rentMonthMin", "rentMonthMax"], onFileWhere(businessId))).map(rentOf));
  return { rows, doubtful: new Set(rows.filter((p) => isDoubtfulRent(rentOf(p), middle)).map((p) => p.id)) };
}

/** A listing on file as the tools that take listing ids read it: its #id, its newest file and that file's day, its reading, its doubtful-rent mark. */
export type ListingOnFile = { id: string; propertyKey: string; fileName: string; observedAt: Date | string; fields: ListingFields; doubtful?: boolean };

/** A listing found, as the tools that take listing ids read it: its reading from its typed facts and its cells. Pure. */
function onFileOf(p: Projection, doubtful: boolean, cells: ReadingCells | undefined): ListingOnFile {
  const f = p.facts;
  return { id: String(p.id), propertyKey: String(f.propertyKey), fileName: String(f.lastFileName ?? ""), observedAt: f.lastSeenAt as Date | string, fields: readingOf(f, cells) as ListingFields, ...(doubtful ? { doubtful: true } : {}) };
}

/**
 * THE LISTINGS CLAUDE CHOSE, BY THEIR #IDS (the ids query_records gives): each on file, in the order passed; an id that is
 * not one of his listings on file is said. Throws when they cannot be read.
 */
export async function listingsOfIds(businessId: number, ids: string[]): Promise<{ rows: ListingOnFile[]; unknown: string[] }> {
  // parse-only: an id Claude passed, its own mark ("#812") taken off
  const asked = ids.map((id) => String(id).replace(/^#/, "").trim());
  // THESE LISTINGS ONLY, BY THEIR IDS (fix 4, the owner's go 10-21: every listing on file was read, with its cells, to keep the few
  // chosen): an id written as a listing's own #id is read, and only those; the rents' middle is still of every listing (listingsFound).
  const wanted = Array.from(new Set(asked.filter((a) => Number.isInteger(Number(a)) && Number(a) > 0 && String(Number(a)) === a).map(Number)));
  const found = await listingsFound(businessId, {}, {}, wanted);
  if ("refused" in found) throw new Error(found.refused);
  const cells = await cellsOf(businessId, "listing", found.rows.map((p) => p.id));
  const byId = new Map(found.rows.map((p) => [String(p.id), onFileOf(p, found.doubtful.has(p.id), cells.get(p.id))] as const));
  const rows: ListingOnFile[] = [];
  const unknown: string[] = [];
  ids.forEach((id, i) => { const r = byId.get(asked[i]); if (r) rows.push(r); else unknown.push(id); });
  return { rows, unknown };
}

/**
 * THESE FACTS ONLY OF EVERY LISTING ON FILE, the same ones query_records lists under the same #ids (fix 4; it replaces listingsOnFile,
 * which read every listing on file whole with its cells): for a caller that reads a listing's address, ZIP or town and no other part
 * of it. Each typed by the listing's contract; no cell. Throws when they cannot be read.
 */
export async function onFileFactsOnly(businessId: number, facts: string[]): Promise<Projection[]> {
  return (await import("./marketStore")).listingFactsOnly(businessId, facts, onFileWhere(businessId));
}


/**
 * HIS LISTINGS' FILES NOT ALL IN YET (records/types.ts PartialFile; was query_listings' note, 10-18), typed from their own
 * work rows: a file still being read or read only in part (marketReportReader.ts, the one reader of every file). A report read again over
 * its whole earlier rows is in. Throws when any of it cannot be read.
 */
export async function listingFilesUnderWay(businessId: number): Promise<import("../../records/types").PartialFile[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const out: import("../../records/types").PartialFile[] = [];
  const reader = await import("./marketReportReader");
  for (const r of await reader.readsInProgress(businessId)) {
    if (!r.kept && r.earlier) continue;
    out.push({ fileName: r.fileName, state: "reading", kept: r.kept, ...(r.total ? { total: r.total } : {}) });
  }
  for (const r of await reader.readsCutShort(businessId)) out.push({ fileName: r.fileName, state: "cutShort", kept: r.kept, ...(r.total ? { total: r.total } : {}) });
  return out;
}

/** A listing found, as the market snapshot's row (marketSnapshot.ts): its reading from its typed facts and its cells. Pure. */
export function snapshotRowOf(p: Projection, doubtful: boolean, cells?: ReadingCells): { propertyKey: string; fields: ListingFields; files: number; firstSeenAt: Date; lastFileName: string | null; doubtful?: boolean } {
  const f = p.facts;
// rule4-ok: a count of his files: a listing no file lists (said in chat) is in none
  return { propertyKey: String(f.propertyKey), fields: readingOf(f, cells) as ListingFields, files: Number(f.files ?? 0), firstSeenAt: new Date(String(f.firstSeenAt)), lastFileName: (f.lastFileName as string) ?? null, ...(doubtful ? { doubtful: true } : {}) };
}
