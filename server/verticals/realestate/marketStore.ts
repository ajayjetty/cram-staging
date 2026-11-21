/**
 * HIS MARKET, READ AND WRITTEN THROUGH ITS STORES (G3.14b, 10-17).
 *
 * The one place every reader of his market listings asks: each listing (MARKET_LISTING over `listings`) and each file's
 * reading of it (LISTING_SNAPSHOT over `listingHistory`), as their contracts type them, with what was taken off left out.
 * And the one writer of a file's rows: each row one change set (its reading, then its listing rebuilt from every reading
 * of it on file, then the reading tied to the listing by id), all or nothing; a row the same file no longer has is marked
 * taken off, never deleted; a row that is refused is named, with why.
 *
 * Nothing here reads a file's text: the import (listingsTable.ts) reads the file once, by the columns Claude named, and
 * hands its rows here; every other reader takes the typed rows.
 */
import type { ListingFields } from "./listingsTable";
import type { Projection } from "../../entities/defineEntity";
import { LISTING_VALUE_FACTS, readingOf, type ListingValueKey } from "./entities/marketListing";
import { cellsOf } from "./listingCellStore";
import { labelKey } from "./exportInventory";
import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import { inList } from "../../inList";

/**
 * One reading of one listing, as the store types it: a file's (documentId and fileName) or what he said in chat (source chat, no
 * file; 0081). `id` is the reading's own id, as text.
 */
export type MarketRow = { id: string; historyId: number; documentId: number | null; fileName: string | null; source: "file" | "chat"; observedAt: Date; fields: ListingFields; propertyKey: string; listingId: number | null;
  /** What kind of file it is from (0187): a report, or a listing broker's own flyer; null for what he said, or a file named neither. */
  sourceKind?: "report" | "broker_flyer" | null };

/**
 * ONE LISTING, AS THE STORE TYPES IT: its own bookkeeping, its reading whole (`fields`), and every value of its reading the
 * listing shows (LISTING_VALUE_FACTS) at the top, each as its fact types it, none as null. Made from the contract, never a
 * list of facts here (the owner's lifecycle rule 1, 10-20).
 */
type ListingValues = { [K in ListingValueKey]-?: Exclude<ListingFields[K], undefined> | null };
export type MarketListingRow = ListingValues & {
  id: number; propertyKey: string; address: string; /** Its building, properties.id (0071); null: none named yet. */ propertyId: number | null;
  fields: ListingFields; files: number; lastDocumentId: number | null; lastFileName: string | null; firstSeenAt: Date; lastSeenAt: Date; removedAt: Date | null;
  /** A file of his, read again, that no longer lists it (0081). */ notInFileId: number | null;
  /** The older listing it is the same space as, marked (0083, #70): in no list while set. */ sameAsId: number | null;
};

/** The values of a listing's reading at the top of its row, from its facts: every value fact, none as null. Pure. */
export const listingValuesAtTop = (f: Record<string, unknown>): ListingValues =>
  Object.fromEntries(LISTING_VALUE_FACTS.filter((k) => k !== "address").map((k) => [k, f[k] ?? null])) as ListingValues;

const dateOf = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v ?? "")));

/** A reading's projection as its row, its reading put together from its typed facts and its cells (step 6). Pure. */
export function rowOfSnapshot(p: Projection, cells?: import("./entities/marketListing").ReadingCells): MarketRow {
  const f = p.facts as { propertyKey: string; documentId: number | null; fileName: string | null; source?: string | null; observedAt: string; listingId: number | null; sourceKind?: "report" | "broker_flyer" | null };
  return { id: String(p.id), historyId: p.id, documentId: f.documentId ?? null, fileName: f.fileName ?? null, source: f.source === "chat" ? "chat" : "file", observedAt: dateOf(f.observedAt), fields: readingOf(p.facts, cells) as ListingFields, propertyKey: f.propertyKey, listingId: f.listingId ?? null, sourceKind: f.sourceKind ?? null };
}

/** A listing's projection as its row, its reading put together from its typed facts and its cells (step 6). Pure. */
export function rowOfListing(p: Projection, cells?: import("./entities/marketListing").ReadingCells): MarketListingRow {
  const f = p.facts as Record<string, unknown>;
  return {
    ...listingValuesAtTop(f),
    id: p.id, propertyKey: String(f.propertyKey ?? ""), address: String(f.address ?? ""), propertyId: (f.propertyId as number) ?? null,
    fields: readingOf(f, cells) as ListingFields,
// rule4-ok: a count of his files: a listing no file lists (said in chat) is in none
    files: Number(f.files ?? 0), lastDocumentId: (f.lastDocumentId as number) ?? null, lastFileName: (f.lastFileName as string) ?? null,
    firstSeenAt: dateOf(f.firstSeenAt), lastSeenAt: dateOf(f.lastSeenAt), removedAt: (p.bookkeeping.removedAt as Date | null) ?? null,
    notInFileId: (f.notInFileId as number) ?? null,
    sameAsId: (f.sameAsId as number) ?? null,
  };
}

const untypedSaid = (what: string, businessId: number, ps: Projection[]) => {
  const bad = ps.filter((p) => Object.keys(p.untyped).length > 0);
  if (bad.length) console.error(`[market] biz=${businessId}: ${bad.length} ${what} hold a value that is not of its type (#${bad.slice(0, 5).map((p) => p.id).join(", #")})`);
};

/** The first word of an address as a building's key spells it (exportInventory.ts labelKey): "" for none. Pure. */
export const firstWordOf = (address: unknown): string => labelKey(String(address ?? "")).split(" ")[0];

/**
 * THE ROWS WHOSE ADDRESS CAN BEGIN WITH ONE OF THESE WORDS, AS THE BUILDING'S KEY SPELLS IT (fix 2, the owner's go 10-21): the
 * database's first run of letters and digits of the address, lower case, is one of them; or it is "ste" and "suite" is one (the
 * key spells "ste" as "suite"); or there is none and "" is one; or a character outside plain ASCII stands before that run or
 * right after it (lower case may turn one into a letter of the first word). Only a narrowing: every row whose key begins with
 * one of the words is in it; code then keeps the exact building. None given: none.
 */
export function startsLike(address: AnyColumn, words: Set<string>): SQL {
  const ws = Array.from(words).filter(Boolean);
  const first = sql`substring(lower(coalesce(${address}, '')) from '[a-z0-9]+')`;
  const parts: SQL[] = [sql`substring(coalesce(${address}, '') from '^[^a-zA-Z0-9]*[a-zA-Z0-9]*.?') ~ '[^\\x01-\\x7e]'`];
  if (ws.length) parts.push(sql`${first} in ${ws}`);
  if (words.has("suite")) parts.push(sql`${first} = 'ste'`);
  if (words.has("")) parts.push(sql`${first} is null`);
  return sql`(${sql.join(parts, sql` or `)})`;
}

/**
 * EVERY READING ON FILE, THROUGH THE STORE: of these uploads, or of every upload; `where`, the caller's own conditions on the
 * readings' table (a building's, a key's). A failed read throws (never "none").
 */
export async function marketReadings(businessId: number, documentIds?: number[], opts: { where?: SQL[]; /** false: each reading's typed facts only, not its cells (fix 4, 10-21: a caller that reads no cell is sent none). */ cells?: boolean } = {}): Promise<MarketRow[]> {
  if (documentIds && !documentIds.length) return [];
  const { LISTING_SNAPSHOT_STORE } = await import("./entities");
  const found = await LISTING_SNAPSHOT_STORE.find(businessId, documentIds ? { documentId: documentIds } : {}, opts.where?.length ? { where: opts.where } : {});
  if (!Array.isArray(found)) throw new Error(found.refused);
  untypedSaid("readings", businessId, found);
  const only = documentIds ? new Set(documentIds) : null;
  const cells = opts.cells === false ? new Map() : await cellsOf(businessId, "history", found.map((p) => p.id));
  return found.map((p) => rowOfSnapshot(p, cells.get(p.id))).filter((r) => !only || (r.documentId != null && only.has(r.documentId))).sort((a, b) => a.historyId - b.historyId);
}

/**
 * EVERY LISTING ON FILE, THROUGH THE STORE (taken off left out; `withRemoved` for the import that puts one back). A listing
 * marked the same space as an older one (sameAsId, 0083, #70) is in no list: only the import reads it (`withMarked`), to write
 * a reading of it to the listing kept.
 */
export async function marketListings(businessId: number, opts: { withRemoved?: boolean; withMarked?: boolean; /** The caller's own conditions on the listings' table. */ where?: SQL[]; /** false: no cells (marketReadings). */ cells?: boolean } = {}): Promise<MarketListingRow[]> {
  const { MARKET_LISTING_STORE } = await import("./entities");
  const { listings } = await import("../../../drizzle/schema");
  const where = [...(opts.withMarked ? [] : [sql`${listings.sameAsId} is null`]), ...(opts.where ?? [])];
  const found = await MARKET_LISTING_STORE.find(businessId, {}, { ...(opts.withRemoved ? { withRemoved: true } : {}), ...(where.length ? { where } : {}) });
  if (!Array.isArray(found)) throw new Error(found.refused);
  untypedSaid("listings", businessId, found);
  const cells = opts.cells === false ? new Map() : await cellsOf(businessId, "listing", found.map((p) => p.id));
  return found.map((p) => rowOfListing(p, cells.get(p.id))).sort((a, b) => a.id - b.id);
}

/** Each listing marked the same space as an older one (0083, #70), by its #id, with the listing kept. Throws when unread. */
export async function sameAsMarks(businessId: number): Promise<Map<number, number>> {
  const { getDb } = await import("../../db");
  const { listings } = await import("../../../drizzle/schema");
  const { and, eq, isNotNull } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: listings.id, to: listings.sameAsId }).from(listings).where(and(eq(listings.businessId, businessId), isNotNull(listings.sameAsId)));
  return new Map(rows.map((r) => [r.id, Number(r.to)] as const));
}

/**
 * HOW MANY READINGS EACH OF THESE UPLOADS HAS ON FILE, COUNTED IN THE DATABASE (fix 4, the owner's go 10-21: each reading was read
 * whole with its cells, 1.45 MB on a test account, to count it): per upload its live readings, the listings they are of, how many
 * name their file and that file's name on the newest of them. One grouped read; an upload with none is not in the map.
 */
export type ReadingCount = { readings: number; listings: number; named: number; fileName: string | null };
export async function readingCounts(businessId: number, documentIds: number[]): Promise<Map<number, ReadingCount>> {
  const out = new Map<number, ReadingCount>();
  if (!documentIds.length) return out;
  const { getDb } = await import("../../db");
  const { listingHistory } = await import("../../../drizzle/schema");
  const { and, eq, inArray } = await import("drizzle-orm");
  const { LISTING_SNAPSHOT } = await import("./entities/marketListing");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({
    doc: listingHistory.documentId, readings: sql<number>`count(*)::int`, listings: sql<number>`count(distinct ${listingHistory.propertyKey})::int`,
    named: sql<number>`(count(*) filter (where ${listingHistory.fileName} is not null))::int`,
    fileName: sql<string | null>`(array_agg(${listingHistory.fileName} order by ${listingHistory.id} desc) filter (where ${listingHistory.fileName} is not null))[1]`,
  }).from(listingHistory)
    .where(and(eq(listingHistory.businessId, businessId), LISTING_SNAPSHOT.where(), inList(listingHistory.documentId, documentIds)))
    .groupBy(listingHistory.documentId);
  for (const r of rows) if (r.doc != null) out.set(Number(r.doc), { readings: Number(r.readings), listings: Number(r.listings), named: Number(r.named), fileName: r.fileName ?? null });
  return out;
}

/** How many readings each of these uploads has on file that name their file, and its name (readingCounts). A reading he stated in chat is no file's. */
export async function readingsByFile(businessId: number, documentIds: number[]): Promise<Map<number, { fileName: string; rows: number }>> {
  const out = new Map<number, { fileName: string; rows: number }>();
  for (const [id, c] of Array.from(await readingCounts(businessId, documentIds))) if (c.named && c.fileName != null) out.set(id, { fileName: c.fileName, rows: c.named });
  return out;
}

/**
 * EACH SPACE-USE WORD HIS LISTINGS WRITE, WITH HOW MANY STATE IT, COUNTED IN THE DATABASE (fix 4: every listing of the account was read
 * whole with its cells, 19.3 MB and 23.6 s on a test account, every turn, to count one word): the listings of every list (marketListings:
 * not taken off, not marked the same space as another) grouped by their own column, each word as the listing's contract types it.
 */
export async function spaceUseCounts(businessId: number): Promise<Array<{ use: string | null; n: number }>> {
  const { getDb } = await import("../../db");
  const { listings } = await import("../../../drizzle/schema");
  const { and, eq, isNull } = await import("drizzle-orm");
  const { MARKET_LISTING } = await import("./entities/marketListing");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ use: listings.spaceUse, n: sql<number>`count(*)::int` }).from(listings)
    .where(and(eq(listings.businessId, businessId), MARKET_LISTING.where(), isNull(listings.sameAsId))).groupBy(listings.spaceUse);
  const key = MARKET_LISTING.fields.spaceUse.key;
  const out = new Map<string | null, number>();
  for (const r of rows) {
    const use = (MARKET_LISTING.project({ [key]: r.use }).facts.spaceUse ?? null) as string | null;
    out.set(use, (out.get(use) ?? 0) + Number(r.n));
  }
  return Array.from(out, ([use, n]) => ({ use, n }));
}

/**
 * THESE FACTS ONLY, OF HIS LISTINGS OR OF THEIR READINGS (fix 4): the columns asked for and the id, of the rows of every list
 * (marketListings, marketReadings: not taken off; a listing marked the same space as another left out) and the caller's own
 * conditions, each typed by its contract's own projection; no cell, no other column. Newest first, as the store reads.
 */
export async function listingFactsOnly(businessId: number, facts: string[], where: SQL[] = []): Promise<Projection[]> {
  const { listings } = await import("../../../drizzle/schema");
  const { MARKET_LISTING } = await import("./entities/marketListing");
  return factsOnly(MARKET_LISTING as never, businessId, facts, [sql`${listings.sameAsId} is null`, ...where], "listings");
}
export async function readingFactsOnly(businessId: number, facts: string[], where: SQL[] = []): Promise<Projection[]> {
  const { LISTING_SNAPSHOT } = await import("./entities/marketListing");
  return factsOnly(LISTING_SNAPSHOT as never, businessId, facts, where, "readings");
}
async function factsOnly(c: import("../../entities/defineEntity").EntityContract, businessId: number, facts: string[], where: SQL[], what: string): Promise<Projection[]> {
  const { getDb } = await import("../../db");
  const { and, desc, eq } = await import("drizzle-orm");
  const { keyOn } = await import("../../entities/defineEntity");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const cols: Record<string, AnyColumn> = { [keyOn(c.table, c.idColumn)]: c.idColumn as AnyColumn };
  for (const f of facts) {
    const d = c.fields[f];
    if (!d) throw new Error(`${c.name} has no fact ${f}`);
    cols[d.key] = d.column as AnyColumn;
  }
  const rows = await db.select(cols as never).from(c.table as never).where(and(eq(c.tenantColumn as AnyColumn, businessId), c.where(), ...where)).orderBy(desc(c.idColumn as AnyColumn)) as Array<Record<string, unknown>>;
  const out = rows.map(c.project);
  untypedSaid(what, businessId, out);
  return out;
}

/**
 * WHAT HIS FILES STATE OF THESE READINGS, AS ONE TEXT (the outbound check, publish.ts checkOutboundFiles): each reading's
 * own row, cell by cell as the file wrote it, one line each. Built from the typed rows, never the file's text. Pure.
 */
export function publicTextOf(rows: Array<{ fields: ListingFields }>): string {
  return rows.map((r) => (r.fields.row ?? []).map(([, v]) => v).join("\t") || r.fields.address).join("\n");
}

/** His uploads without their text, newest first (id, name, size, hash, time, kind): which of them are market exports. */
export async function exportHeads(businessId: number): Promise<Array<{ id: number; fileName: string | null; charCount: number | null; contentHash: string | null; createdAt: Date | string | null; kind: string | null }>> {
  const { getBusinessDocumentKeys } = await import("../../db");
  return getBusinessDocumentKeys(businessId);
}
