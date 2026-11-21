/**
 * HIS EXPORTS AS ONE LISTINGS TABLE (New feature 43; Next Phase - Planning Phase/
 * PLAN-new-feature-43-listings-table.md).
 *
 * Every export he uploads is read by the one reader (marketReportReader.ts: Claude's program writes its rows in our column
 * names), one row one listing (listingRows.ts listingsOfFile, writeReportRows),
 * into `listings` (one row per listing, its newest facts) and `listingHistory` (one row per
 * listing per upload). The same listing in several files is one listing (its key: address with
 * suite and ZIP, and what its row states of its space) that knows every file it is in.
 *
 * Questions reach it through query_records and query_records: Claude fills a typed form, and the code here
 * runs it. Nothing here writes SQL from a sentence, and no model is asked anything. Counts are
 * the rows'; an average says how many rows stated the figure.
 *
 * Until migration 0014 is applied the tables do not exist; the tool then says the table is
 * not set up yet instead of failing the turn.
 */
import { oldPathCalled } from "./uploadV2/guard";
import { and, eq, isNull, sql } from "drizzle-orm";
import { inList, notInList } from "../../inList";
import { businessDocuments } from "../../../drizzle/schema";
import { getDb } from "../../db";
import type { ComparableOption } from "../../../shared/capabilities";
import { currentExports, propertyKey } from "./exportInventory";
import type { getDb as GetDb } from "../../db";
import { exportAsOf } from "./scoreWork";
import { identityBeforeOf, identityOf, identityZipOf, keyBit, listingsOfFile, type CellNotRead, type CustomValues, type ListingOfRow } from "./listingRows";
import { columnMapsOf, storeColumnMap, type ColumnMap } from "./columnMaps";
import { getBusinessDocumentKeys, writeBusinessDocument } from "../../db";
import { firstWordOf, listingValuesAtTop, marketListings, marketReadings, readingsByFile, startsLike, type MarketListingRow, type MarketRow } from "./marketStore";
import { COLUMN_NAMES, comparedName, FEATURE_SOURCED, LISTING_READ_VALUES, LISTING_VALUE_FACTS, ONE_CELL_RANGES, readingCellsOf, readingFactsOf, withoutMarks, type ListingFieldsTyped, type SAID_SOURCES } from "./entities/marketListing";
import { factValueSaid } from "../../entities/display";
import { writeCellsMany } from "./listingCellStore";

export type { ColumnMap } from "./columnMaps";
import { exportUseOf } from "./understand";
import { refreshClientPages, type NewUpload } from "./clientPageRefresh";
import { backgroundWriteFailed } from "../../notRead";

/**
 * A LISTING'S WHOLE READING (the owner's lifecycle rule 1, 10-20): the listing contract's own type of it (marketListing.ts
 * ListingFieldsTyped), every part typed by the fact that declares it; never a list of parts here.
 */
export type ListingFields = ListingFieldsTyped;

/**
 * The reading that writes the table. 2: a building listed more than once keeps every listing
 * (Bug 130). A file whose rows were written by an older reading is read again, once.
 */
// 3 (10-01): the same street address in another town is its own building now, so every file
// is read once more and a row that had been joined to another town's building is put right.
// 4 (Improvement 101): the Term column is kept, so every file is read once more.
// 8 (the realtor's three reports, 10-06): two spaces at one address are two listings (spaceKey), so
// every file is read once more and a building's spaces that had been one listing are put apart.
// 9 (10-07): the $0.50 rent floor is gone and a space no longer takes another space's rent, so every
// file is read once more from its stored text and the rents set aside or lent come back as the file has them.
// 10 (G3.14b, 10-17): every reading is written through the stores, with what Claude said a word means where it is no
// count (meant) and the cells that are no figure (notTyped), so every reader takes the typed rows and none reads a
// file's text: every file is read once more, in the background, through the stores.
export const READER = 10;

/** What sets a listing's key after its building's: "<address and ZIP>#<its space>" (listingRows.ts). */
export { SPACE_MARK } from "./identity";
import { SPACE_MARK, isOwnBuilding } from "./identity";
/** The building a listing's key is of: the key without the part that names its space. Pure. */
export const buildingKeyOf = (key: string): string => key.split(SPACE_MARK)[0];

/** The one writer of a document's row count (G3.14c): as the file lands, and as it is imported. */
async function keepRowsInFile(businessId: number, documentId: number, n: number): Promise<void> {
  await writeBusinessDocument(businessId, documentId, { rowsInFile: n });
}

/** A document's row count as kept (writeReportRows, when its read saves); null when none is kept. */
export async function rowsInFileOf(businessId: number, documentId: number): Promise<number | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [doc] = await db.select({ n: businessDocuments.rowsInFile }).from(businessDocuments)
    .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), eq(businessDocuments.id, documentId))).limit(1);
  return doc?.n ?? null;
}

/** Postgres says the table is not there: migration 0014 is not applied yet. */
export function isMissingTable(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string }; message?: string };
  return err?.code === "42P01" || err?.cause?.code === "42P01" || /relation "(listings|listingHistory)" does not exist/i.test(String(err?.message ?? "")); // parse-only: a database error code
}

/** One write of a file's rows per account at a time (inImportLine): a second waits for the first. */
const importing = new Map<number, Promise<unknown>>();

/**
 * THE FIELDS A FILE'S OTHER COLUMNS ARE KEPT IN (ColumnMap.custom): each defined on his listings through the store, once (the
 * same field on file is handed back). One the store refuses (that name is a field of another type) is said, with why, and
 * its column stays only on each listing's row as written.
 */
async function fieldsForColumns(businessId: number, columns: ColumnMap, fileName: string): Promise<{ keys: Set<string>; refused: string[] }> {
  oldPathCalled("fieldsForColumns");
  const keys = new Set<string>();
  const refused: string[] = [];
  if (!columns.custom?.length) return { keys, refused };
  const { MARKET_LISTING } = await import("./entities");
  const { defineCustomField } = await import("../../entities/store");
  for (const c of columns.custom) {
    const w = await defineCustomField(businessId, MARKET_LISTING, c.field as unknown as Record<string, unknown>, { said: `import of ${fileName}`.slice(0, 2000) });
    if (w.ok) keys.add(c.field.key);
    else refused.push(`${fileName}: the column ${c.heading} is kept only as written on each listing (${w.refused})`);
  }
  return { keys, refused };
}

/**
 * A FILE'S COLUMNS, EACH NAMED FOR A FIELD HIS LISTINGS ALREADY HAVE TAKEN AS THAT FIELD (the owner's test, 10-20: "Building
 * class", "Tenancy" and "Percent leased" were on file, a report's read named them again another way, the store refused them as
 * new fields, and every value was kept as text). By its key: the field on file as it is defined (its label, type, unit and
 * choices), so each value is read as that field's and written into it; a value that does not fit it is named, kept as written.
 * A column for a field not on file is unchanged and made new (fieldsForColumns).
 */
async function onFileColumns(businessId: number, columns: ColumnMap): Promise<ColumnMap> {
  oldPathCalled("onFileColumns");
  if (!columns.custom?.length) return columns;
  const { MARKET_LISTING } = await import("./entities");
  const { fieldsOf, formOfDef } = await import("../../entities/customFields");
  const onFile = new Map((await fieldsOf(businessId, MARKET_LISTING.name)).map((d) => [d.key, d] as const));
  return { ...columns, custom: columns.custom.map((c) => { const d = onFile.get(c.field.key); return d ? { ...c, field: formOfDef(d) } : c; }) };
}

/** A row's field values for the fields on file only. Pure. */
const keepOnly = (custom: CustomValues, keys: Set<string>): CustomValues => Object.fromEntries(Object.entries(custom).filter(([k]) => keys.has(k)));

/**
 * ONE FILE'S ROWS, THROUGH THE STORES, ONE CHANGE SET PER ROW (G3.14b, 10-17). For each row: the file's reading of the
 * listing (made, or written over its own reading of the file, put back if it had been taken off); the listing set from
 * its newest reading on file, with every file it is in, made or written, put back if taken off, keeping his own marks on
 * it (set aside, its point on the map), and the fields of his it holds when this file's reading is its newest; the reading
 * tied to its listing by id. ONE BAD CELL NEVER SINKS ITS ROW (the owner, 10-19): before the write, each value of a field of his is
 * checked by the store's own check against the field on file (customFields.ts checkValue); one it would refuse is kept on the
 * row as written, not understood, and listed (cellsNotRead), and the row is written with every other value. A row the store
 * still refuses leaves nothing of itself, and is named with the store's own words (notWritten, rowsNotWritten): every other row
 * is written. Then each reading of this file the file no longer has is
 * MARKED taken off (never deleted), and its listing rebuilt; a listing no reading holds any more is marked too.
 */
export type RowsWritten = { written: number;
  /** The listings this file's rows wrote, counted by what each was before (T-2, 10-20): new to his listings, back on them after
   * being taken off, or on file already and written from this file. Each counted once, from rows whose change committed. */
  listingsMade: number; listingsBack: number; listingsUpdated: number;
  notWritten: string[];
  /** Each row not written, typed: its listing (address), its key, and the store's words. */ rowsNotWritten: Array<{ listing: string; key: string; why: string; where?: string }>;
  /** Each cell kept as written, not understood, because it could not be read as a value (the read's, and the write's own check). */ cellsNotRead: CellNotRead[];
  /** Each value the file gives that differs from the one on file: kept as on file, the difference on the record of changes (rule 2). */ differs: ValueDiffers[];
  /** Each row's key as given, and the key of the listing on file it was written to (its identity found it). */ keyOf: Map<string, string>;
  /** Each space with no suite label kept as its own listing because it may be one on file (L67): its key and the ones it may be. */
  mayBeSame: Array<{ key: string; address: string; candidates: number[]; why: string }>;
  /** Each row whose identity several listings on file share (made before the key left its broker out): written to the one seen last. */ sameListing?: string[] };

/**
 * A FILE'S ROWS NOT SAVED, WHOLE (step 2, the owner's order 10-20: "batch all-or-nothing saves for PDF and Excel"): a row the
 * stores refuse leaves NOTHING of the file, never the other rows without it. Thrown inside the save's one transaction, so every
 * write of the file (its fields, its column map, its buildings when the caller's transaction holds them) rolls back; it carries
 * each refused row with the store's own words, so the finish names every one.
 */
export class FileNotSaved extends Error {
  constructor(readonly fileName: string, readonly rowsRefused: Array<{ listing: string; key: string; why: string; where?: string }>, readonly rowsInFile: number) {
    super(`Nothing of ${fileName} was saved: ${rowsRefused.length} of its ${rowsInFile} row${rowsInFile === 1 ? "" : "s"} could not be stored, and a file is saved whole or not at all. ${rowsRefused.map((r) => `${r.where ? `${r.where}, ` : ""}${r.listing}: ${r.why}`).join("; ")}`);
    this.name = "FileNotSaved";
  }
}

/** A value a file gives that differs from the listing's value on file (rule 2): its listing, the fact by its label, both values as said. */
export type ValueDiffers = { listing: string; label: string; onFile: string; inFile: string; file: string };

/**
 * WHERE A LISTING'S READING COMES FROM (0081; the owner, 10-21: "listing belongs to listing, not a document"): one of his files, or
 * what he said in chat (change_record, under its change set). A chat reading is his word: the values it states are written over
 * what is on file, each change on its line; a file's are written only where the listing has none, a difference noted (rule 2).
 */
export type ListingSource = { kind: "file"; id: number; fileName: string;
  /**
   * THE NEWER DOCUMENT WINS (the owner's decision, 10-22; the upload pipeline): on a listing on file, what its readings give (the
   * newest by the document's own day, else its upload time) is written over what is on file, so an older document saved later
   * changes nothing and only adds its reading; a value he stated in chat or edited by hand always stays, a difference noted.
   * Without it a file's values are written only where the listing has none (rule 2), as every other writer of a file.
   */
  newerWins?: boolean;
  /**
   * A SAVE AGAIN OF THIS FILE FROM ITS KEPT READING (item 11, resaveFromReading.ts): this file's own reading is written over with
   * what the save gives now, and a listing's value that is still what this file's earlier reading gave it (no other file and
   * nothing he said in chat holds it) is written over too; a value he or another file put there stays (rule 2), its difference noted.
   */
  again?: boolean;
  /** What kind of file it is (0187), from what Claude named it: a report, or a listing broker's own flyer. Kept on each reading. */
  sourceKind?: "report" | "broker_flyer" | null } | { kind: "chat"; said: string; changeKey: string;
    /** Where what he said comes from, as Claude typed it on the change (0213), and who relayed it; none when not said. */
    saidSource?: (typeof SAID_SOURCES)[number] | null; saidVia?: number | null };

/** A file's rows, written through the one write path of his listings (writeListingRows). */
export function writeFileRows(businessId: number, file: { id: number; fileName: string; again?: boolean; newerWins?: boolean; sourceKind?: "report" | "broker_flyer" | null }, observedAt: Date, given: Array<Pick<ListingOfRow, "key" | "fields" | "written" | "notRead" | "source"> & { custom?: CustomValues; /** In a report: its listing number and page. */ where?: string;
  /** In a report: the building Claude named for the listing, properties.id (0071), written on the listing; none given leaves it as on file. */ propertyId?: number | null;
  /** The listing on file this row is, by its id, as Claude's program named it (the reader checked it is his): written to that one. */ listingId?: number | null }>): Promise<RowsWritten> {
  return writeListingRows(businessId, { kind: "file", id: file.id, fileName: file.fileName, ...(file.again ? { again: true } : {}), ...(file.newerWins ? { newerWins: true } : {}), ...(file.sourceKind ? { sourceKind: file.sourceKind } : {}) }, observedAt, given);
}

/** The building of a reading, a listing or a row: the building part of its identity (identityOf: its address and town). Pure. */
const buildingOfFields = (f: Record<string, unknown>): string => identityOf(f).split(SPACE_MARK)[0];

/**
 * HIS LISTINGS AT THESE ROWS' BUILDINGS (fix 2, the owner's go 10-21: a report's match read every listing of the account): those
 * whose building (buildingOfFields) is one of the rows', with the flags given; the database narrows by the address's first word
 * (startsLike) and code keeps the exact building. The rules that match a space decide among them, unchanged (sameSpace.ts).
 */
export async function listingsAtBuildingsOf(businessId: number, rows: Array<{ fields: ListingFields }>, opts: { withRemoved?: boolean; withMarked?: boolean } = {}): Promise<MarketListingRow[]> {
  if (!rows.length) return [];
  const { listings } = await import("../../../drizzle/schema");
  const at = new Set(rows.map((r) => buildingOfFields(r.fields as Record<string, unknown>)));
  const found = await marketListings(businessId, { ...opts, where: [startsLike(listings.address, new Set(rows.map((r) => firstWordOf(r.fields.address))))] });
  return found.filter((l) => at.has(buildingOfFields(l.fields as Record<string, unknown>)));
}

/**
 * WHAT IS ON FILE FOR THESE ROWS, READ AT THEIR BUILDINGS (fix 2, the owner's go 10-21: the save read every reading and every
 * listing of the account, about 6 MB of cells on a test account, about a minute a read from the laptop). Only the candidates are
 * narrowed; the save's rules decide among them, unchanged (identityOf, resolveOwn, kept, planListing):
 *  - every live reading, and every listing (taken off and marked too), whose building is one of the rows' (buildingOfFields);
 *  - every listing named by its id, and every listing and live reading under a row's own key or one of `keys` (this file's own);
 *  - each listing's kept one (sameAsId), and every live reading and listing under any key found, again until nothing new is
 *    found, so a key's listing is rebuilt from all of its readings.
 * Each sorted as the whole reads sort it (readings by their id, listings by theirs), so every rule sees them in the same order.
 */
export async function onFileAt(businessId: number, rows: Array<{ key: string; fields: ListingFields; listingId?: number | null }>, keys: string[]): Promise<{ live: MarketRow[]; listings: MarketListingRow[] }> {
  const { listings, listingHistory } = await import("../../../drizzle/schema");
  const at = new Set(rows.map((r) => buildingOfFields(r.fields as Record<string, unknown>)));
  const words = new Set(rows.map((r) => firstWordOf(r.fields.address)));
  const live = new Map<number, MarketRow>();
  const all = new Map<number, MarketListingRow>();
  if (rows.length) {
    for (const r of await marketReadings(businessId, undefined, { where: [startsLike(listingHistory.address, words)] })) if (at.has(buildingOfFields(r.fields as Record<string, unknown>))) live.set(r.historyId, r);
    for (const l of await listingsAtBuildingsOf(businessId, rows, { withRemoved: true, withMarked: true })) all.set(l.id, l);
  }
  const keysAsked = new Set<string>(), idsAsked = new Set<number>();
  const wantKeys = new Set([...rows.map((r) => r.key), ...keys]);
  const wantIds = new Set(rows.flatMap((r) => (typeof r.listingId === "number" ? [r.listingId] : [])));
  for (;;) {
    for (const r of Array.from(live.values())) wantKeys.add(r.propertyKey);
    for (const l of Array.from(all.values())) { wantKeys.add(l.propertyKey); if (l.sameAsId != null) wantIds.add(l.sameAsId); }
    const byKey = Array.from(wantKeys).filter((k) => !keysAsked.has(k));
    const byId = Array.from(wantIds).filter((id) => !idsAsked.has(id) && !all.has(id));
    if (!byKey.length && !byId.length) break;
    byKey.forEach((k) => keysAsked.add(k));
    byId.forEach((id) => idsAsked.add(id));
    // Only what is not held already: a row read once is read once.
    if (byKey.length) {
      for (const r of await marketReadings(businessId, undefined, { where: [inList(listingHistory.propertyKey, byKey), ...(live.size ? [notInList(listingHistory.id, Array.from(live.keys()))] : [])] })) live.set(r.historyId, r);
      for (const l of await marketListings(businessId, { withRemoved: true, withMarked: true, where: [inList(listings.propertyKey, byKey), ...(all.size ? [notInList(listings.id, Array.from(all.keys()))] : [])] })) all.set(l.id, l);
    }
    if (byId.length) for (const l of await marketListings(businessId, { withRemoved: true, withMarked: true, where: [inList(listings.id, byId)] })) all.set(l.id, l);
  }
  return { live: Array.from(live.values()).sort((a, b) => a.historyId - b.historyId), listings: Array.from(all.values()).sort((a, b) => a.id - b.id) };
}

/**
 * HOW EACH ROW IS FOUND AS THE LISTING ON FILE IT IS (the save's rules, writeListingRows; taken out of it whole, unchanged, by fix 2
 * so the same rules run on any set of what is on file and can be compared): `live`, the live readings; `mine`, this file's own
 * readings by key; `listings`, his listings taken off and marked too. `resolve` is called on the rows in their order (a key it
 * gives is claimed for the rows after). Pure but for the state it keeps between rows.
 */
export function matcherOf<M extends { facts: Record<string, unknown> }>(live: MarketRow[], mine: Map<string, M>, listings: MarketListingRow[], /** This call's file, by #id, for the keys of spaces it cannot tell apart; none for what he said. */ fileTag: string = "chat") {
  const byKey = new Map<string, MarketRow[]>();
  for (const r of live) byKey.set(r.propertyKey, [...(byKey.get(r.propertyKey) ?? []), r]);
  const listingOf = new Map(listings.map((l) => [l.propertyKey, l] as const));
  // EACH ROW FOUND AS THE LISTING ON FILE IT IS, BY ITS IDENTITY (the owner's lifecycle rule 4, 10-20; listingRows.ts identityOf:
  // address and ZIP, suite, floor, lease type, size; never who lists it). A row whose key is no listing's on file is the listing
  // whose readings (or whose own facts) have its identity: this file's own earlier reading first, else the one listing that has
  // it, else, of several (made before the key left its broker out), the one seen last, said. None: a new listing, by its key.
  const keysOf = new Map<string, Set<string>>();
  const known = (facts: Record<string, unknown>, key: string) => { const id = identityOf(facts); (keysOf.get(id) ?? keysOf.set(id, new Set()).get(id)!).add(key); };
  for (const r of live) known(r.fields as Record<string, unknown>, r.propertyKey);
  for (const [key, p] of Array.from(mine)) known(p.facts, key);
  for (const l of Array.from(listingOf.values())) known(l.fields as Record<string, unknown>, l.propertyKey);
  const claimed = new Set<string>();
  const sameListing: string[] = [];
  /** A row with no suite label that may be a space on file (L67): kept as its own listing, the ones it may be named for his check. */
  const mayBeSame: Array<{ key: string; address: string; candidates: number[]; why: string }> = [];
  const freshCount = new Map<string, number>();
  /** His listings by their ids, for a row Claude's program named as one of them. */
  const listingById = new Map(Array.from(listingOf.values()).map((l) => [l.id, l] as const));
  // A LISTING MARKED THE SAME SPACE AS AN OLDER ONE (0083, #70): what a file says of it is written to the one kept.
  const kept = <R extends { key: string }>(r: R): R => {
    const l = listingOf.get(r.key);
    const to = l?.sameAsId != null ? listingById.get(l.sameAsId) : undefined;
    return to ? { ...r, key: to.propertyKey } : r;
  };
  const resolve = <R extends { key: string; fields: ListingFields; listingId?: number | null }>(r: R): R => kept(resolveOwn(r));
  const resolveOwn = <R extends { key: string; fields: ListingFields; listingId?: number | null }>(r: R): R => {
    // THE LISTING CLAUDE NAMED, BY ITS ID (the owner, 10-20: a space one file prints with more or fewer parts than another is the
    // same listing when Claude says so): its reading goes under that listing's key, and the save writes to that listing by the
    // rules of every write (a fact written only where none is on file, a difference noted). Never matched from fewer parts by code.
    const named = typeof r.listingId === "number" ? listingById.get(r.listingId) : undefined;
    if (named && !claimed.has(named.propertyKey)) { claimed.add(named.propertyKey); return { ...r, key: named.propertyKey }; }
    // A SPACE WITH NO SUITE LABEL (L67, the owner 10-22: never matched or split by its size): this file's own earlier reading of it (by
    // its key now, or the key it was kept under before L67) first; else the building's one unlabeled space on file is it; with two or
    // more, or none but a labeled suite of the same size, it is kept as its own listing and the ones it may be are named for his check.
    const f = r.fields as Record<string, unknown>;
    if (keyBit(f.space) === "" && typeof r.listingId !== "number") {
      const id = identityOf(f);
      const n = (freshCount.get(id) ?? 0) + 1;
      freshCount.set(id, n);
      const fresh = `${id}|new.${fileTag}.${n}`.slice(0, 300);
      // The keys this file's own earlier reading may be under: now, as a fresh key, as kept from L67 to RC1 (address and ZIP), as before L67.
      const zipId = identityZipOf(f);
      for (const k of [r.key, fresh, zipId, `${zipId}|new.${fileTag}.${n}`.slice(0, 300), identityBeforeOf(f)]) if (mine.has(k) && !claimed.has(k)) { claimed.add(k); return { ...r, key: k }; }
      const open = Array.from(listingOf.values()).filter((l) => l.removedAt == null && l.sameAsId == null && !claimed.has(l.propertyKey) && identityOf(l.fields as Record<string, unknown>) === id);
      if (open.length === 1) { claimed.add(open[0].propertyKey); return { ...r, key: open[0].propertyKey }; }
      // rule4-ok: two readings compared for being one space, spelled as their stored keys are; no value is said or judged
      const sfOf = (x: Record<string, unknown>) => [x.sfMin, x.sfMax ?? x.sfMin].map((v) => (v == null ? null : Number(v)));
      const [lo, hi] = sfOf(f);
      const building = buildingKeyOf(id);
      const sameSize = lo == null ? [] : Array.from(listingOf.values()).filter((l) => l.removedAt == null && l.sameAsId == null && keyBit((l.fields as Record<string, unknown>).space) !== ""
        && buildingKeyOf(identityOf(l.fields as Record<string, unknown>)) === building && sfOf(l.fields as Record<string, unknown>)[0] === lo && sfOf(l.fields as Record<string, unknown>)[1] === hi);
      if (open.length >= 2 || sameSize.length) {
        mayBeSame.push({ key: fresh, address: String(f.address ?? ""), candidates: (open.length >= 2 ? open : sameSize).map((l) => l.id),
          why: open.length >= 2 ? `the building has ${open.length} spaces with no suite label on file` : `a suite of the building on file has the same size` });
        claimed.add(fresh);
        return { ...r, key: fresh };
      }
      return r;
    }
    // A REPEAT OF A SUITE IN ONE FILE KEPT BEFORE RC1 (its key the identity of then, with its count): the same repeat is that row again.
    const now = identityOf(r.fields as Record<string, unknown>);
    if (!listingOf.has(r.key) && !mine.has(r.key) && r.key !== now && r.key.startsWith(now)) {
      const then = `${identityZipOf(r.fields as Record<string, unknown>)}${r.key.slice(now.length)}`.slice(0, 300); // parse-only: our own key's count
      if ((listingOf.has(then) || mine.has(then)) && !claimed.has(then)) { claimed.add(then); return { ...r, key: then }; }
    }
    if (listingOf.has(r.key) || mine.has(r.key) || r.key !== identityOf(r.fields as Record<string, unknown>)) return r;
    const all = Array.from(keysOf.get(r.key) ?? []).filter((k) => !claimed.has(k));
    if (!all.length) return r;
    const own = all.filter((k) => mine.has(k));
    const seenAt = (k: string) => listingOf.get(k)?.lastSeenAt?.getTime() ?? 0;
    const key = own.length ? own[0] : all.sort((a, b) => seenAt(b) - seenAt(a))[0];
    if (!own.length && all.length > 1) sameListing.push(`${r.fields.address}: ${all.length} listings on file are this space; written to the one seen last`);
    claimed.add(key);
    return { ...r, key };
  };
  return { byKey, listingOf, sameListing, mayBeSame, resolve };
}

/**
 * THE ONE WRITE PATH OF HIS MARKET LISTINGS (step 2, the owner's order 10-21): a file's rows and what he says in chat alike. Each
 * row is a reading on the listing's history with its source; the listing it is found as (by its identity, or by the id named)
 * is made or written from its readings by the rules above; a refused row refuses the whole call (FileNotSaved).
 */
export async function writeListingRows(businessId: number, source: ListingSource, observedAt: Date, given: Array<Pick<ListingOfRow, "key" | "fields" | "written" | "notRead" | "source"> & { custom?: CustomValues; /** In a report: its listing number and page. */ where?: string;
  /** In a report: the building Claude named for the listing, properties.id (0071), written on the listing; none given leaves it as on file. */ propertyId?: number | null;
  /** The listing on file this row is, by its id, as Claude's program named it (the reader checked it is his): written to that one. */ listingId?: number | null }>): Promise<RowsWritten> {
  const fileId = source.kind === "file" ? source.id : null;
  const fileName = source.kind === "file" ? source.fileName : null;
  const again = source.kind === "file" && source.again === true;
  /** What the call is, in his words: the file's name, or "what you said". */
  const whatSaid = fileName ?? "what you said";
  const { LISTING_SNAPSHOT_STORE, MARKET_LISTING_STORE, MARKET_LISTING } = await import("./entities");
  const { changeKeyFor } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const { checkValue, fieldsOf, valueSaid } = await import("../../entities/customFields");
  // Each value of a field of his checked as the store checks it, against the field on file, before the write.
  const cellsNotRead: CellNotRead[] = given.flatMap((r) => r.notRead ?? []);
  // Words longer than the listing's column keeps: not cut, kept whole on the file's reading and its row, each named (W5 F7).
  const { tooLongOf } = await import("./entities/marketListing");
  for (const r of given) for (const t of tooLongOf(r.fields)) cellsNotRead.push({ listing: r.fields.address, field: t.label, asWritten: t.asWritten, why: `longer than the ${t.max} characters the listing keeps for it; kept whole on the file's own reading`, ...(r.where ? { where: r.where } : {}) });
  const defs = given.some((r) => Object.values(r.custom ?? {}).some((v) => v != null)) ? new Map((await fieldsOf(businessId, MARKET_LISTING.name)).map((d) => [d.key, d] as const)) : new Map();
  const rows = given.map((r) => {
    if (!r.custom) return r;
    const custom: CustomValues = { ...r.custom };
    const notTyped = [...(r.fields.notTyped ?? [])], notUnderstood = [...(r.fields.notUnderstood ?? [])];
    for (const [k, v] of Object.entries(r.custom)) {
      if (v == null) continue;
      const def = defs.get(k);
      const ok = def ? checkValue(def, v) : { why: "no such field", said: "no field of your listings holds it" };
      if (!("why" in ok)) continue;
      const asWritten = r.written?.[k] ?? (typeof v === "object" ? String(v.value) : String(v));
      const label = def?.label ?? k;
      // Not understood: no value given for it (rule 2), the cell kept as written below.
      delete custom[k];
      notTyped.push([label, asWritten]);
      notUnderstood.push({ field: k, label, asWritten });
      cellsNotRead.push({ listing: r.fields.address, field: label, asWritten, why: ok.said, ...(r.where ? { where: r.where } : {}) });
      console.error(`[listings] biz=${businessId} ${whatSaid}: ${r.fields.address}: ${label} "${asWritten}" kept as written, not understood: ${ok.why}`);
    }
    return notTyped.length === (r.fields.notTyped ?? []).length ? r : { ...r, custom, fields: { ...r.fields, notTyped, notUnderstood } };
  });
  const fileSaid = (source.kind === "file" ? `import of ${source.fileName}` : source.said).slice(0, 2000);
  /**
   * WHERE EACH VALUE CAME FROM, ON ITS ROW'S RECORD OF CHANGES (the owner's order, W8's request 10-20): a row's evidence (`source`:
   * a report's page and each value's cell ids, a sheet's row and each value's heading) is put beside the file's name in the
   * `said` of every write of that row. Set per row below; the file's name alone for what no row states.
   */
  let said = fileSaid;
  // A value said as its fact says it, or a field of his as that field says it (a money value in its field's unit): never "[object Object]".
  const valueOnListingSaid = (field: string, v: unknown): string => {
    if (Object.prototype.hasOwnProperty.call(MARKET_LISTING.facts, field)) return factValueSaid(MARKET_LISTING, field, v, undefined, undefined, null) ?? ""; // a link with no name read: no cell (reg-display; a file's cells hold no #id) // a cell beside the one on file: the value alone
    const def = defs.get(field) as { type: string; unit: string | null } | undefined;
    if (v == null || !def) return v == null ? "none" : typeof v === "object" ? String((v as { value?: unknown }).value ?? "") : String(v);
    const value = def.type === "money" && typeof v === "object" ? { value: (v as { value: number }).value, unit: (v as { unit?: string }).unit ?? def.unit ?? "usd", basis: (v as { basis?: string | null }).basis ?? null } : v;
    return valueSaid({ type: def.type as never, unit: def.unit as never, value: value as never });
  };
  // This file's own readings on file, taken off too (to put one back); none for what he said: each thing he says is a reading of its own.
  const mineFound = fileId != null ? await LISTING_SNAPSHOT_STORE.find(businessId, { documentId: [fileId] }, { withRemoved: true }) : [];
  if (!Array.isArray(mineFound)) throw new Error(mineFound.refused);
  const mine = new Map(mineFound.map((p) => [String((p.facts as { propertyKey: string }).propertyKey), p] as const));
  // What is on file for these rows, read once at their buildings (onFileAt): the live readings (a listing is rebuilt from all of
  // its) and the listings, taken off and marked too (its key is still its row's).
  const onFile = await onFileAt(businessId, rows, Array.from(mine.keys()));
  const { byKey, listingOf, sameListing, mayBeSame, resolve } = matcherOf(onFile.live, mine, onFile.listings, fileId != null ? String(fileId) : "chat");
  const newerWins = source.kind === "file" && source.newerWins === true && !again;
  // HIS VALUES ON EACH LISTING (the owner, 10-22): what he stated in chat (a reading of source chat) and what he edited by hand
  // (any applied change of the listing on the record of changes that is no file's import and no noted difference), by field.
  const handEdited = newerWins ? await handEditedFields(businessId, "market_listing", onFile.listings.map((l) => l.id)) : new Map<number, Set<string>>();
  const hisFieldsOf = (key: string, id: number): Set<string> => {
    const his = new Set(handEdited.get(id) ?? []);
    for (const r of byKey.get(key) ?? []) if (r.source === "chat") for (const [k, v] of Object.entries(r.fields as Record<string, unknown>)) if (v != null && k !== "address") his.add(k);
    return his;
  };
  /** Each row's key as given, and the key of the listing it was written to. */
  const keyOf = new Map<string, string>();

  /** Each value a file gives that differs from the one on file, kept as on file (rule 2): for the finish. */
  const differs: ValueDiffers[] = [];
  /**
   * THE LISTING OF A KEY, AS IT WILL BE (settle's rule, in memory): set from its newest reading on file (this file's among them),
   * a value the newest leaves empty kept from another reading that states it (T-8), his own marks never written (LISTING_MARKS).
   * Made when none is on file; on file, put back if taken off, what the files state written only where it has none (rule 2, its
   * differences noted), and what the import keeps of its own written; taken off when no reading holds it any more.
   */
  type ListingPlan =
    | { kind: "none" }
    /** No reading holds it any more: the listing stays as it is (it is his record, not a file's). */
    | { kind: "kept"; had: MarketListingRow }
    | { kind: "create"; input: Record<string, unknown>; fields: ListingFields; facts: Record<string, unknown>; propertyId: number | null;
        /** Where each feature comes from (0213): written as its columns, kept by the doors, never a fact of the create form. */ columns: Record<string, unknown> }
    | { kind: "existing"; had: MarketListingRow; fill: Record<string, unknown>; update: Record<string, unknown>; fields: ListingFields; facts: Record<string, unknown>; propertyId: number | null;
        /** A feature's source and relay taken off: its value now from a reading said in chat with no source typed (0213). */ clear: string[] };
  const planListing = (key: string, custom?: CustomValues, propertyId?: number | null, /** The values he stated in chat on this call: written over what is on file. */ stated?: Set<string>): ListingPlan => {
    const readings = byKey.get(key) ?? [];
    const had = listingOf.get(key);
    if (!readings.length) return had && !had.removedAt ? { kind: "kept", had } : { kind: "none" };
    // HIS RANKING OF SOURCES (plan item c, the owner 10-24): the newer day wins; on the same day a listing broker's own flyer outranks a
    // report (a flyer is newer than a report of an older day already); then the upload, then the reading. What he said in chat is his
    // word over every file (his values, below). The losing reading is kept on the listing's history.
    const rank = (r: MarketRow) => (r.sourceKind === "broker_flyer" ? 1 : 0);
    const dayOf = (r: MarketRow) => r.observedAt.toISOString().slice(0, 10);
    const sorted = [...readings].sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : 0) || rank(a) - rank(b)
      // rule4-ok: a sort key: one with none sorts at the end; not a record's value
      || a.observedAt.getTime() - b.observedAt.getTime() || (a.documentId ?? 0) - (b.documentId ?? 0) || a.historyId - b.historyId);
    const newest = sorted[sorted.length - 1];
    const none = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);
    const filled: Record<string, unknown> = {};
    // The reading each value is from (0213: a feature's source is its reading's: a file's is the report, one said in chat as Claude typed it).
    const from: Record<string, MarketRow> = {};
    for (const k of LISTING_VALUE_FACTS) {
      if (!none((newest.fields as Record<string, unknown>)[k])) { from[k] = newest; continue; }
      for (let i = sorted.length - 2; i >= 0; i--) {
        const v = (sorted[i].fields as Record<string, unknown>)[k];
        if (!none(v)) { filled[k] = v; from[k] = sorted[i]; break; }
      }
    }
    // WHERE EACH FEATURE COMES FROM (0213), by the reading that gave its value; a reading said in chat with no source typed gives none.
    const sources: Record<string, unknown> = {};
    const sourceless: string[] = [];
    for (const f of FEATURE_SOURCED) {
      const r = from[f];
      if (!r) continue;
      const said = r.fields as unknown as { saidSource?: string | null; saidVia?: number | null };
      const src = r.source === "file" ? "report" : said.saidSource ?? null;
      if (src) sources[`${f}Source`] = src; else sourceless.push(`${f}Source`);
      if (r.source === "chat" && said.saidVia) sources[`${f}Via`] = said.saidVia; else sourceless.push(`${f}Via`);
    }
    // A value now from a reading with no source typed takes off the source the listing held for its earlier value (never left beside it).
    const clearOf = (h: MarketListingRow) => sourceless.filter((k) => (h.fields as unknown as Record<string, unknown>)[k] != null);
    // His files among its readings (a reading he stated in chat is no file's).
    const fileReadings = sorted.filter((r) => r.documentId != null && r.fileName != null);
    const newestFile = fileReadings[fileReadings.length - 1];
    // THE FILES' OTHER FACTS BY KEY (0096, the upload pipeline's extras): each key as the first reading that states it gives it, a
    // key of a later reading added; on a listing on file, its own value of a key stays (rule 2), below.
    // With newerWins each key as the newest reading that states it gives it.
    const extras: Record<string, unknown> = {};
    for (const r of newerWins ? [...sorted].reverse() : sorted) for (const [k, v] of Object.entries(((r.fields as { extras?: Record<string, unknown> | null }).extras) ?? {})) if (!(k in extras)) extras[k] = v;
    const fields: ListingFields = { ...newest.fields, ...filled, ...(Object.keys(extras).length ? { extras } : {}), inFiles: Array.from(new Set(fileReadings.map((r) => r.fileName!))) } as ListingFields;
    const facts: Record<string, unknown> = {
      // Every typed column of the listing, made from its reading by the contract (readingFactsOf; step 6), never listed here.
      ...withoutMarks(readingFactsOf(stripNulls(fields) as never, "listing")),
      files: new Set(fileReadings.map((r) => r.documentId)).size,
      ...(newestFile ? { lastDocumentId: newestFile.documentId, lastFileName: newestFile.fileName!.slice(0, 255) } : {}),
      firstSeenAt: sorted[0].observedAt.toISOString(), lastSeenAt: newest.observedAt.toISOString(),
      // The day its newest file is as of (0100): the document its current values are from.
      ...(newestFile ? { sourceAsOf: newestFile.observedAt.toISOString() } : {}),
    };
    const own = custom && Object.keys(custom).length ? withoutNulls(custom) : null;
    // The building the row names, by its id (a report's read: the building Claude named for the listing), only when it is the
    // building at the listing's own address (build-1031 Rule 1C; ownBuildingOf below; the contract derives the street key with it).
    const pid = typeof propertyId === "number" && ownBuildingOf(propertyId, fields.address, fields.zip) ? propertyId : null;
    const building = pid != null ? { propertyId: pid } : {};
    if (!had) return { kind: "create", input: { propertyKey: key, ...withoutNulls(facts), ...building, ...(own ? { custom: own } : {}) }, fields, facts, propertyId: pid, columns: sources };
    // WRITING NEVER CLEARS, AND A FILE NEVER WRITES OVER A VALUE ON FILE (rule 2, the owner's lifecycle rule 10-20): what the
    // files state (LISTING_READ_VALUES, and the fields of his this row holds) is written only where the listing has none, a
    // value that differs kept as on file and its difference logged; what the import keeps of its own is written.
    // WHAT HE SAID IN CHAT IS HIS WORD (the owner, 10-21: "listing can be updated"): the values he stated on this call are written,
    // each change on its line with what it was; the rest of the listing as a file's (filled where none).
    // THE NEWER DOCUMENT WINS (ListingSource.newerWins): the readings' values written over the listing's, his values kept (each
    // difference noted by the fill, below).
    if (newerWins) {
      const his = hisFieldsOf(key, had.id);
      const read = Object.entries(facts).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) >= 0 && v != null);
      const keptOwn = Object.fromEntries(Object.entries(facts).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) < 0 && v != null));
      const hadX = (had.fields as { extras?: Record<string, unknown> | null }).extras;
      if (keptOwn.extras && hadX) keptOwn.extras = { ...hadX, ...(keptOwn.extras as Record<string, unknown>) };
      const backAgain = fileId != null && had.notInFileId === fileId ? { notInFileId: null, notInFileAt: null } : {};
      return { kind: "existing", had, fill: { ...Object.fromEntries(read.filter(([k]) => his.has(k))), ...(own ? { custom: own } : {}) },
        update: { ...keptOwn, ...Object.fromEntries(read.filter(([k]) => !his.has(k))), ...building, ...backAgain, ...sources }, fields, facts, propertyId: pid, clear: clearOf(had) };
    }
    const said = (k: string) => !!stated && stated.has(k);
    const values = Object.fromEntries(Object.entries(facts).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) >= 0 && v != null && !said(k)));
    const his = Object.fromEntries(Object.entries(facts).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) >= 0 && v != null && said(k)));
    const kept = Object.fromEntries(Object.entries(facts).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) < 0 && v != null));
    const hadExtras = (had.fields as { extras?: Record<string, unknown> | null }).extras;
    if (kept.extras && hadExtras) kept.extras = { ...(kept.extras as Record<string, unknown>), ...hadExtras };
    // The file that no longer listed it lists it again: that is no longer so.
    const back = fileId != null && had.notInFileId === fileId ? { notInFileId: null, notInFileAt: null } : {};
    return { kind: "existing", had, fill: { ...values, ...(own ? { custom: own } : {}) }, update: { ...kept, ...his, ...building, ...back, ...sources }, fields, facts, propertyId: pid, clear: clearOf(had) };
  };

  let written = 0;
  const made = new Set<number>(), back = new Set<number>(), updated = new Set<number>();
  const notWritten: string[] = [];
  const rowsNotWritten: RowsWritten["rowsNotWritten"] = [];
  /**
   * A SPACE IS ONLY ON THE BUILDING AT ITS OWN ADDRESS (build-1031 Rule 1C: a fact on a space comes only from its own building; the
   * database holds the same rule, 0197). The buildings the rows name, read once by id; a row naming a building at another address
   * is written on no building, and named.
   */
  const namedBuildings = Array.from(new Set(rows.flatMap((r) => (typeof r.propertyId === "number" ? [r.propertyId] : []))));
  const buildingKeyOfId = new Map<number, { addressKey: string; address: string; postalCode: string | null }>();
  if (namedBuildings.length) {
    const { properties } = await import("../../../drizzle/schema");
    for (const b of await (await getDb())!.select({ id: properties.id, addressKey: properties.addressKey, address: properties.address, postalCode: properties.postalCode }).from(properties)
      .where(and(eq(properties.businessId, businessId), inList(properties.id, namedBuildings)))) buildingKeyOfId.set(b.id, { addressKey: b.addressKey, address: b.address, postalCode: b.postalCode });
  }
  const ownBuildingOf = (id: number, address: unknown, zip: unknown): boolean => { const b = buildingKeyOfId.get(id); return !!b && isOwnBuilding(String(address ?? ""), b.addressKey, { space: zip, building: b.postalCode }); };
  for (const r of rows) if (typeof r.propertyId === "number" && !ownBuildingOf(r.propertyId, r.fields.address, r.fields.zip)) {
    notWritten.push(`${r.fields.address} in ${whatSaid}: not put on the building at ${buildingKeyOfId.get(r.propertyId)?.address ?? `#${r.propertyId}`}, which is not at its address; that building's facts are not on it`);
  }
  /**
   * EVERY SPACE ON THE BUILDING AT ITS OWN ADDRESS (build-1031 Rule 1C, the desk's ruling 10-30: a space always has its building; the
   * owner's 10-21 D5 rule, one building per address). A row with no building of its own is put on the one on file at its own address (its
   * address and town, the town its ZIP's when it names none, the M2 rule), else on one made from those and its ZIP only; nothing of another
   * building is on it, and a building on file is never written over here.
   */
  {
    const { propertyKey: buildingKey } = await import("./identity");
    const { townOfZip } = await import("./uploadV2/zipTown");
    const placeOf = (r: (typeof rows)[number]) => {
// rule4-ok: the town of its ZIP by the US postal table, the owner's M2 rule, as its listing keeps it (townSource zip)
      const city = (r.fields.town as string | null | undefined) ?? townOfZip(r.fields.zip as string | null | undefined)?.city ?? null;
      return { address: String(r.fields.address ?? "").trim(), city, postalCode: (r.fields.zip as string | null | undefined) ?? null };
    };
    // A row that names a listing already on a building (what he said in chat about it, by its id) stays on that building.
    const { listings: listingsT } = await import("../../../drizzle/schema");
    const named = rows.flatMap((r) => (typeof r.listingId === "number" ? [r.listingId] : []));
    const onABuilding = new Set<number>();
    if (named.length) for (const l of await (await getDb())!.select({ id: listingsT.id, propertyId: listingsT.propertyId }).from(listingsT)
      .where(and(eq(listingsT.businessId, businessId), inList(listingsT.id, named)))) if (l.propertyId != null) onABuilding.add(l.id);
    const lacking = rows.map((r, i) => ({ r, i })).filter(({ r }) => placeOf(r).address && !(typeof r.listingId === "number" && onABuilding.has(r.listingId))
      && !(typeof r.propertyId === "number" && ownBuildingOf(r.propertyId, r.fields.address, r.fields.zip)));
    if (lacking.length) {
      const wanted = new Map<string, ReturnType<typeof placeOf>>();
      for (const { r } of lacking) { const p = placeOf(r); const k = buildingKey(p.address, p.city); if (k && !wanted.has(k)) wanted.set(k, p); }
      const { properties } = await import("../../../drizzle/schema");
      const onFile = new Map<string, { id: number; postalCode: string | null }>();
      for (const b of await (await getDb())!.select({ id: properties.id, addressKey: properties.addressKey, postalCode: properties.postalCode }).from(properties)
        .where(and(eq(properties.businessId, businessId), inList(properties.addressKey, Array.from(wanted.keys())), isNull(properties.removedAt)))) onFile.set(b.addressKey, { id: b.id, postalCode: b.postalCode });
      const toMake = Array.from(wanted.keys()).filter((k) => !onFile.has(k));
      if (toMake.length) {
        const { PROPERTY_STORE } = await import("./entities");
        const made = await PROPERTY_STORE.upsertMany(businessId, toMake.map((k) => ({ input: withoutNulls(wanted.get(k)!), said: fileSaid, key: changeKeyFor(null) })), { op: "import" });
        made.forEach((w, i) => { if (w.ok) onFile.set(toMake[i], { id: w.id, postalCode: wanted.get(toMake[i])!.postalCode }); else notWritten.push(`the building at ${wanted.get(toMake[i])!.address} was not put on file (${String(w.refused).split("\n")[0].slice(0, 160)})`); });
      }
      for (const { r, i } of lacking) {
        const p = placeOf(r);
        const b = onFile.get(buildingKey(p.address, p.city));
        if (b && isOwnBuilding(p.address, buildingKey(p.address, p.city), { space: p.postalCode, building: b.postalCode })) {
          buildingKeyOfId.set(b.id, { addressKey: buildingKey(p.address, p.city), address: p.address, postalCode: b.postalCode });
          rows[i] = { ...r, propertyId: b.id };
        }
      }
    }
  }
  const seen = new Set<string>();
  const iso = observedAt.toISOString();
  // 1. EVERY ROW IN MEMORY: the listing on file it is (by its identity), its reading as typed facts, its own change key.
  type RowPlan = { r0: (typeof rows)[number]; r: (typeof rows)[number]; key: string; was: ReturnType<typeof mine.get>;
    reading: Record<string, unknown>; row: MarketRow; said: string; changeKey: string; before: MarketRow[] | undefined };
  const plans: RowPlan[] = [];
  const taken = new Set<string>();
  for (const r0 of rows) {
    const r = resolve(r0);
    const said = r.source ? `${fileSaid}; ${r.source}`.slice(0, 2000) : fileSaid;
    keyOf.set(r0.key, r.key);
    // The same listing twice in one file: the first row is its reading; the second is named, never a second reading.
    if (taken.has(r.key)) { rowsNotWritten.push({ listing: r.fields.address, key: r0.key, why: "the same listing as an earlier row of the file", ...(r.where ? { where: r.where } : {}) }); notWritten.push(`${r.fields.address} in ${whatSaid} (the same listing as an earlier row)`); continue; }
    taken.add(r.key);
    seen.add(r.key);
    const was = mine.get(r.key);
    const kindOfFile = source.kind === "file" ? source.sourceKind ?? null : null;
    // A reading said in chat keeps where it comes from as Claude typed it (0213); a file's reading is the report.
    const saidFrom = source.kind === "chat" && source.saidSource ? { saidSource: source.saidSource, ...(source.saidVia ? { saidVia: source.saidVia } : {}) } : {};
    const reading = { ...(fileName != null ? { fileName: fileName.slice(0, 255) } : {}), source: source.kind, ...(source.kind === "chat" ? { changeKey: source.changeKey } : {}), ...(kindOfFile ? { sourceKind: kindOfFile } : {}), observedAt: iso, ...readingFactsOf(stripNulls(r.fields) as never, "snapshot"), ...saidFrom };
    const row: MarketRow = { id: String(was?.id ?? 0), historyId: was?.id ?? Number.MAX_SAFE_INTEGER, documentId: fileId, fileName, source: source.kind, observedAt, fields: { ...r.fields, ...saidFrom } as ListingFields, propertyKey: r.key, listingId: null, sourceKind: kindOfFile };
    const before = byKey.get(r.key);
    byKey.set(r.key, [...(before ?? []).filter((x) => !(fileId != null && x.documentId === fileId && x.propertyKey === r.key)), row]);
    // A chat save's lines go under its own change key (the call's), so what it changed is read from the rows it wrote (the desk 11-02).
    plans.push({ r0, r, key: r.key, was, reading, row, said, changeKey: source.kind === "chat" ? source.changeKey : changeKeyFor(null), before });
  }

  // HIS VALUES THIS FILE DISAGREES WITH (newerWins, the owner 10-22): each value of his on a listing this file's own reading states
  // otherwise, named; his stays, the file's is on its reading.
  if (newerWins) for (const p of plans) {
    const had = listingOf.get(p.key);
    if (!had) continue;
    const mineNow = readingFactsOf(stripNulls(p.r.fields) as never, "listing");
    const said = (x: unknown) => (x == null ? null : x instanceof Date ? x.toISOString().slice(0, 10) : typeof x === "number" ? String(Math.round(x * 1e6) / 1e6) : String(x));
    for (const k of Array.from(hisFieldsOf(p.key, had.id))) {
      const given = mineNow[k], onFile = (had.fields as Record<string, unknown>)[k];
      if (given == null || onFile == null || said(given) === said(onFile)) continue;
      const label = (MARKET_LISTING.facts as Record<string, { label?: string }>)[k]?.label ?? k;
      // rule4-ok: the listing named in a line of what differs: its key begins with its address
      differs.push({ listing: had.fields.address ?? p.key, label, onFile: valueOnListingSaid(k, onFile), inFile: valueOnListingSaid(k, given), file: whatSaid });
    }
  }

  // 2. EVERY WRITE CHECKED FIRST (the stores' own checks, nothing written). ALL OR NOTHING (step 2, the owner's order 10-20): a row
  // any of whose writes would be refused refuses the whole file, every such row named with the store's words; nothing is written.
  const listingPlans = new Map<string, ListingPlan>();
  /**
   * ON A SAVE AGAIN, THE LISTING'S VALUES THAT ARE STILL THIS FILE'S (item 11): each value the listing holds that equals what this
   * file's earlier reading gave it, and that no chat reading of his on the listing states. Compared as typed values (a day as its
   * day, a figure to six places), never as words.
   */
  const plain = (v: unknown): string | null => (v == null || v === "" || (Array.isArray(v) && !v.length) ? null : v instanceof Date ? v.toISOString().slice(0, 10)
    : typeof v === "number" ? String(Math.round(v * 1e6) / 1e6) : Array.isArray(v) ? v.map(String).sort().join("|") : String(v).trim());
  const stillThisFiles = (p: RowPlan): Set<string> => {
    const had = listingOf.get(p.key);
    const old = (p.before ?? []).find((x) => x.documentId === fileId);
    if (!had || !old) return new Set();
    const was = readingFactsOf(stripNulls(old.fields) as never, "listing");
    const now = { ...(had.fields as Record<string, unknown>), ...(had as unknown as Record<string, unknown>) };
    const his = (p.before ?? []).filter((x) => x.source === "chat").map((x) => readingFactsOf(stripNulls(x.fields) as never, "listing"));
    return new Set(LISTING_READ_VALUES.filter((k) => plain(was[k]) != null && plain(was[k]) === plain(now[k]) && !his.some((h) => plain(h[k]) != null)));
  };
  // The values each row he said in chat states (his word); none for a file's row.
  const statedOf = (p: RowPlan) => (source.kind === "chat" ? new Set(Object.keys(withoutNulls(readingFactsOf(stripNulls(p.r.fields) as never, "listing")))) : again ? stillThisFiles(p) : undefined);
  const planAll = () => { listingPlans.clear(); for (const p of plans) listingPlans.set(p.key, planListing(p.key, p.r.custom, p.r.propertyId, statedOf(p))); };
  const snapshotCreate = (p: RowPlan, listingId: number | null) => ({ input: { propertyKey: p.key, ...(fileId != null ? { documentId: fileId } : {}), ...withoutNulls(p.reading), ...(listingId != null ? { listingId } : {}) }, said: p.said, key: p.changeKey, columns: { fields: {} } });
  const readValues = (p: RowPlan) => Object.fromEntries(Object.entries(p.reading).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) >= 0 && v != null));
  // A save again writes this file's own reading over with what the save gives now (its earlier reading was this file's, by the
  // save as it was); a first save fills only where the reading has none, as every write of a file does.
  const snapshotFill = (p: RowPlan) => (again ? {} : readValues(p));
  const snapshotOwn = (p: RowPlan, listingId: number | null) => ({ ...(again ? readValues(p) : {}), ...Object.fromEntries(Object.entries(p.reading).filter(([k, v]) => LISTING_READ_VALUES.indexOf(k) < 0 && v != null)), ...(listingId != null ? { listingId } : {}) });
  const first = <T extends { ok: boolean; refused?: string }>(ws: T[]) => ws.map((w) => (w.ok ? null : String(w.refused).split("\n")[0]));
  {
    planAll();
    const at = (k: ListingPlan["kind"]) => plans.filter((p) => listingPlans.get(p.key)!.kind === k);
    const creating = at("create"), existing = at("existing");
    const why = new Map<RowPlan, string>();
    const mark = (ps: RowPlan[], ws: Array<string | null>) => ps.forEach((p, i) => { if (ws[i] && !why.has(p)) why.set(p, ws[i]!); });
    mark(creating, first(await MARKET_LISTING_STORE.createMany(businessId, creating.map((p) => ({ input: (listingPlans.get(p.key) as Extract<ListingPlan, { kind: "create" }>).input, columns: { fields: {}, ...(listingPlans.get(p.key) as Extract<ListingPlan, { kind: "create" }>).columns } })), { op: "import", matchBy: ["propertyKey"], check: true })));
    mark(existing, first(await MARKET_LISTING_STORE.fillMany(businessId, existing.map((p) => { const l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>; return { id: l.had.id, input: l.fill }; }), { op: "import", check: true })));
    mark(existing, first(await MARKET_LISTING_STORE.updateMany(businessId, existing.map((p) => { const l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>; return { id: l.had.id, patch: l.update, clear: l.clear }; }), { domain: true, op: "import", check: true })));
    const fresh = plans.filter((p) => !p.was), again = plans.filter((p) => p.was);
    mark(fresh, first(await LISTING_SNAPSHOT_STORE.createMany(businessId, fresh.map((p) => snapshotCreate(p, null)), { op: "import", matchBy: ["propertyKey"], check: true })));
    mark(again, first(await LISTING_SNAPSHOT_STORE.fillMany(businessId, again.map((p) => ({ id: p.was!.id, input: snapshotFill(p) })), { op: "import", check: true })));
    mark(again, first(await LISTING_SNAPSHOT_STORE.updateMany(businessId, again.map((p) => ({ id: p.was!.id, patch: snapshotOwn(p, null) })), { domain: true, op: "import", check: true })));
    // A suite the store refuses is left out and named (plan 11-02, step 5): every other row of the file is written.
    for (const [p, w] of Array.from(why)) {
      rowsNotWritten.push({ listing: p.r.fields.address, key: p.r0.key, why: w, ...(p.r.where ? { where: p.r.where } : {}) });
      notWritten.push(`${p.r.fields.address} in ${whatSaid} (${w})`);
      plans.splice(plans.indexOf(p), 1);
    }
    if (why.size) planAll();
  }

  // 3. THE WRITES, IN ONE TRANSACTION THAT COMMITS ONCE, A FEW STATEMENTS PER TABLE (the owner's order, 10-20): the listings (put
  // back, made, filled, their own facts), their cells, the readings (put back, made, filled, their own facts and their listing),
  // their cells. Each row's lines on the record of changes are under its own change key, as one change set per row was.
  await inOneTransaction(businessId, async () => {
    const byPlan = (k: ListingPlan["kind"]) => plans.filter((p) => listingPlans.get(p.key)!.kind === k);
    const creating = byPlan("create"), existing = byPlan("existing");
    const listingIdOf = new Map<string, number>();
    const how = new Map<string, "made" | "back" | "updated">();
    const failed = new Set<RowPlan>();
    // A row refused at the write (another write since its check): the whole file rolls back, that row named (all or nothing).
    const refusedOf = (p: RowPlan, w: { ok: boolean; refused?: string }) => { if (!w.ok && !failed.has(p)) { failed.add(p); throw new FileNotSaved(whatSaid, [{ listing: p.r.fields.address, key: p.r0.key, why: String(w.refused).split("\n")[0], ...(p.r.where ? { where: p.r.where } : {}) }], given.length); } };
    // The listings taken off before, put back.
    const restoring = existing.filter((p) => (listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>).had.removedAt);
    (await MARKET_LISTING_STORE.markMany(businessId, restoring.map((p) => ({ id: (listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>).had.id, said: p.said, key: p.changeKey })), false, { op: "import" }))
      .forEach((w, i) => refusedOf(restoring[i], w));
    const madeNow = await MARKET_LISTING_STORE.createMany(businessId, creating.map((p) => ({ input: (listingPlans.get(p.key) as Extract<ListingPlan, { kind: "create" }>).input, said: p.said, key: p.changeKey, columns: { fields: {}, ...(listingPlans.get(p.key) as Extract<ListingPlan, { kind: "create" }>).columns } })), { op: "import", matchBy: ["propertyKey"] });
    madeNow.forEach((w, i) => { if (w.ok) { listingIdOf.set(creating[i].key, w.id); how.set(creating[i].key, "made"); } else refusedOf(creating[i], w); });
    const filling = existing.filter((p) => !failed.has(p));
    const filledNow = await MARKET_LISTING_STORE.fillMany(businessId, filling.map((p) => { const l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>; return { id: l.had.id, input: l.fill, said: p.said, key: p.changeKey }; }), { op: "import", noteDifferences: true });
    filledNow.forEach((w, i) => {
      const p = filling[i], l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>;
      if (!w.ok) { refusedOf(p, w); return; }
      // rule4-ok: the listing named in a line of what differs: its key begins with its address
      for (const d of w.notWrittenOver ?? []) differs.push({ listing: l.had.fields.address ?? p.key, label: d.label, onFile: valueOnListingSaid(d.field, d.stored), inFile: valueOnListingSaid(d.field, d.given), file: whatSaid });
    });
    const updating = existing.filter((p) => !failed.has(p));
    (await MARKET_LISTING_STORE.updateMany(businessId, updating.map((p) => { const l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>; return { id: l.had.id, patch: l.update, said: p.said, key: p.changeKey, clear: l.clear }; }), { domain: true, op: "import" }))
      .forEach((w, i) => {
        const p = updating[i], l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "existing" }>;
        if (!w.ok) { refusedOf(p, w); return; }
        listingIdOf.set(p.key, l.had.id);
        how.set(p.key, l.had.removedAt ? "back" : "updated");
      });
    const ok = (p: RowPlan) => !failed.has(p) && listingIdOf.has(p.key);
    await writeCellsMany(businessId, "listing", plans.filter(ok).map((p) => ({ id: listingIdOf.get(p.key)!, cells: readingCellsOf((listingPlans.get(p.key) as Extract<ListingPlan, { kind: "create" | "existing" }>).fields as never) })));
    // The readings: put back, made (tied to their listing), filled and given their own facts and their listing.
    const live = plans.filter(ok);
    const restoreReadings = live.filter((p) => p.was?.bookkeeping.removedAt);
    (await LISTING_SNAPSHOT_STORE.markMany(businessId, restoreReadings.map((p) => ({ id: p.was!.id, said: p.said, key: p.changeKey })), false, { op: "import" })).forEach((w, i) => refusedOf(restoreReadings[i], w));
    const fresh = live.filter((p) => !p.was && !failed.has(p));
    const readingsMade = await LISTING_SNAPSHOT_STORE.createMany(businessId, fresh.map((p) => snapshotCreate(p, listingIdOf.get(p.key)!)), { op: "import", matchBy: ["propertyKey"] });
    const historyIdOf = new Map<RowPlan, number>();
    readingsMade.forEach((w, i) => { if (w.ok) historyIdOf.set(fresh[i], w.id); else refusedOf(fresh[i], w); });
    const again = live.filter((p) => p.was && !failed.has(p));
    (await LISTING_SNAPSHOT_STORE.fillMany(businessId, again.map((p) => ({ id: p.was!.id, input: snapshotFill(p), said: p.said, key: p.changeKey })), { op: "import", noteDifferences: true })).forEach((w, i) => refusedOf(again[i], w));
    const own = again.filter((p) => !failed.has(p));
    (await LISTING_SNAPSHOT_STORE.updateMany(businessId, own.map((p) => ({ id: p.was!.id, patch: snapshotOwn(p, listingIdOf.get(p.key)!), said: p.said, key: p.changeKey })), { domain: true, op: "import" }))
      .forEach((w, i) => { if (w.ok) historyIdOf.set(own[i], own[i].was!.id); else refusedOf(own[i], w); });
    await writeCellsMany(businessId, "history", Array.from(historyIdOf).map(([p, id]) => ({ id, cells: readingCellsOf(p.r.fields as never) })));
    // What each row did, counted once its writes are in: a listing two rows wrote is counted once.
    for (const [p, hid] of Array.from(historyIdOf)) {
      const listingId = listingIdOf.get(p.key)!;
      p.row.id = String(hid); p.row.historyId = hid; p.row.listingId = listingId;
      written += 1;
      const h = how.get(p.key);
      if (h && !made.has(listingId) && !back.has(listingId) && !updated.has(listingId)) (h === "made" ? made : h === "back" ? back : updated).add(listingId);
      const l = listingPlans.get(p.key) as Extract<ListingPlan, { kind: "create" | "existing" }>;
      listingOf.set(p.key, { ...rowOfListingFacts(listingId, p.key, l.facts, l.fields, l.propertyId ?? (l.kind === "existing" ? l.had.propertyId : null)), removedAt: null });
    }

    // 4. A READING THIS FILE NO LONGER GIVES (read again with its spaces apart, or a row a report's read no longer keeps) is marked
    // taken off, never deleted. THE LISTING STAYS (the owner, 10-21: "listing belongs to listing, not a document"): it is never
    // taken off because no file holds it. That this file no longer lists it is kept on it as a typed fact (notInFileId and
    // notInFileAt), which Claude reads; a listing other readings still hold is written from them, as before.
    const gone = fileId != null ? Array.from(mine).filter(([key, p]) => !seen.has(key) && !p.bookkeeping.removedAt) : [];
    if (gone.length) {
      const goneKey = changeKeyFor(null);
      const offNow = await LISTING_SNAPSHOT_STORE.markMany(businessId, gone.map(([, p]) => ({ id: p.id, said: fileSaid, key: goneKey })), true, { op: "import" });
      const rebuilt: Array<{ key: string; plan: ListingPlan }> = [];
      offNow.forEach((w, i) => {
        const [key, p] = gone[i];
        if (!w.ok) { notWritten.push(`marking that ${whatSaid} no longer has ${String((p.facts as { address?: string }).address ?? key)} (${String(w.refused).split("\n")[0].slice(0, 160)})`); return; }
        byKey.set(key, (byKey.get(key) ?? []).filter((x) => x.historyId !== p.id));
        rebuilt.push({ key, plan: planListing(key) });
      });
      const listed = rebuilt.flatMap((x) => (x.plan.kind === "kept" || x.plan.kind === "existing" ? [{ key: x.key, id: x.plan.had.id }] : []));
      (await MARKET_LISTING_STORE.updateMany(businessId, listed.map((x) => ({ id: x.id, patch: { notInFileId: fileId, notInFileAt: observedAt.toISOString() }, said: fileSaid, key: goneKey })), { domain: true, op: "import" }))
        .forEach((w, i) => { if (!w.ok) notWritten.push(`marking that ${whatSaid} no longer has listing #${listed[i].id} (${String(w.refused).split("\n")[0].slice(0, 160)})`); });
      const keep = rebuilt.filter((x) => x.plan.kind === "existing");
      const kept = (x: { plan: ListingPlan }) => x.plan as Extract<ListingPlan, { kind: "existing" }>;
      (await MARKET_LISTING_STORE.fillMany(businessId, keep.map((x) => ({ id: kept(x).had.id, input: kept(x).fill, said: fileSaid, key: goneKey })), { op: "import", noteDifferences: true }))
        // rule4-ok: the listing named in a line of what differs: its key begins with its address
        .forEach((w, i) => { for (const d of w.ok ? w.notWrittenOver ?? [] : []) differs.push({ listing: kept(keep[i]).had.fields.address ?? keep[i].key, label: d.label, onFile: valueOnListingSaid(d.field, d.stored), inFile: valueOnListingSaid(d.field, d.given), file: whatSaid }); });
      await MARKET_LISTING_STORE.updateMany(businessId, keep.map((x) => ({ id: kept(x).had.id, patch: kept(x).update, said: fileSaid, key: goneKey, clear: kept(x).clear })), { domain: true, op: "import" });
      await writeCellsMany(businessId, "listing", keep.map((x) => ({ id: kept(x).had.id, cells: readingCellsOf(kept(x).fields as never) })));
    }
  });
  return { written, listingsMade: made.size, listingsBack: back.size, listingsUpdated: updated.size, notWritten, rowsNotWritten, cellsNotRead, differs: sameDiffersOnce(differs), keyOf, ...(sameListing.length ? { sameListing } : {}), mayBeSame };
}

/**
 * THE FIELDS OF THESE RECORDS HE CHANGED HIMSELF (the owner, 10-22: "values the owner stated in chat, or edited by hand, always
 * stay"): by record, every field of an applied change on the record of changes that is no file's import and no noted difference.
 * Read from the change log's own typed rows (kind, record, op, the patch's keys); one statement.
 */
export async function handEditedFields(businessId: number, kind: string, ids: number[]): Promise<Map<number, Set<string>>> {
  const out = new Map<number, Set<string>>();
  if (!ids.length) return out;
  const { recordChanges } = await import("../../../drizzle/schema");
  const db = await getDb();
  if (!db) return out;
  const rows = await db.select({ id: recordChanges.recordId, field: sql<string>`jsonb_object_keys(case when jsonb_typeof(${recordChanges.patch}) = 'object' then ${recordChanges.patch} else '{}'::jsonb end)` }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, kind), inList(recordChanges.recordId, ids), eq(recordChanges.status, "applied"), notInList(recordChanges.op, ["import", "differs"])));
  for (const r of rows) (out.get(r.id) ?? out.set(r.id, new Set()).get(r.id)!).add(r.field);
  return out;
}

/** Each difference once (a listing settled by two rows of the file says it twice). Pure. */
const sameDiffersOnce = (all: ValueDiffers[]): ValueDiffers[] => {
  const seen = new Set<string>();
  return all.filter((d) => { const k = `${d.listing}|${d.label}|${d.inFile}`; if (seen.has(k)) return false; seen.add(k); return true; });
};

/**
 * A PDF MARKET REPORT'S ROWS, AS ITS READER PUT THEM TOGETHER (reportLayout.ts), STORED UNDER THE REPORT'S OWN UPLOAD (10-18, the owner's issue 27: "listings
 * from this upload" found none, and a listing's card named a file the reader wrote, not his). The reader's rows, in the
 * report's own headings (`table`, never stored as a file), are typed by the column map Claude named for it exactly as any export's rows
 * are (listingsOfFile), and written through the stores (writeFileRows) with the PDF's id and name. The map is kept on the PDF,
 * so every reader of his exports reads its readings by it (its town column, its lease structures). A reading the rows no
 * longer give is marked taken off, never deleted. In the import's line, so no other import of the account writes meanwhile.
 */
export function writeReportRows(businessId: number, file: { id: number; fileName: string; createdAt?: Date | string | null }, table: string, columns: ColumnMap,
  /** Run on the rows as read, before they are written: the reader's own marks (reportLayout.ts settleReportRows). */ settle?: (listings: import("./listingRows").ListingOfRow[]) => void,
  /** The building of each row, properties.id, in the rows' order (one listing per row): the building Claude named for it; or the
   * work that puts the buildings on file and gives them, run inside the save's one transaction (all or nothing). */ propertyIdsOf?: Array<number | null> | (() => Promise<Array<number | null>>),
  /** Match each space to his listing on file that is the same space, by typed comparisons (sameSpace.ts): a report's read does. */ matchOnFile = false,
  /** A save again from the file's kept reading (item 11; ListingSource.again). */ again = false): Promise<RowsWritten & {
    /** Each space kept as its own listing though a listing of his is at its address, and why (sameSpace.ts). */ keptApart: string[];
    /** How many spaces were written to one of his listings on file by sameSpace.ts. */ matchedOnFile: number;
    /** Rows put together with cells but no address, their cells as written: no listing is kept without one. */ noAddress: string[];
    /** The report's columns whose field the store refused: each kept only as written on every listing, with why. */ fieldsRefused: string[];
    /** The rows not written, by their place in the rows given (one listing per row, in order). */ rowsNotWrittenAt: number[] }> {
  oldPathCalled("writeReportRows");
  return inImportLine(businessId, async () => {
    const seenBefore = (await readingsByFile(businessId, [file.id])).has(file.id);
    // THE WHOLE REPORT IN ONE TRANSACTION (step 2, the owner's order 10-20): its fields, its column map, its rows and its row count
    // commit together or not at all (FileNotSaved, or any fault, rolls every one back); in the caller's transaction when it has
    // one (the reader's, with the report's buildings). What follows the save outside the database runs once it has committed.
    const { inOneTransaction, afterCommit, currentTransaction } = await import("../../tenant");
    const saved = await inOneTransaction(businessId, async () => {
      const propertyIds = typeof propertyIdsOf === "function" ? await propertyIdsOf() : propertyIdsOf;
      // The report's columns for fields his listings already have, as those fields (onFileColumns), kept so on its map.
      columns = await onFileColumns(businessId, columns);
      await storeColumnMap(businessId, [file.id], columns);
      const observedAt = exportAsOf(file);
      const read = listingsOfFile(table, observedAt, columns, READER, await (await import("./zone")).zoneOf(businessId));
      settle?.(read.listings);
      // THE SAME SPACE AS ONE OF HIS ON FILE, BY CODE, BEFORE THE ONE WRITE (the owner, 10-20; sameSpace.ts): the same address, ZIP
      // and suite, or one side with no suite and the same size and rent. Each space matched is written to that listing by its id.
      let listingIds: Array<number | null> = read.listings.map(() => null);
      const keptApart: string[] = [];
      if (matchOnFile && read.listings.length) {
        const { sameSpacesOnFile } = await import("./sameSpace");
        const fileKeys = new Set((await marketReadings(businessId, [file.id])).map((r) => r.propertyKey));
        const m = sameSpacesOnFile(read.listings, await listingsAtBuildingsOf(businessId, read.listings), fileKeys);
        listingIds = m.listingIds;
        keptApart.push(...m.keptApart);
      }
      // The report's other facts, typed fields of his listings (columns.custom, named by the reader's layout), on file before any row needs
      // them; one the store refuses stays only on each listing's row as written.
      const fields = await fieldsForColumns(businessId, columns, file.fileName);
      if (fields.refused.length) console.error(`[listings] biz=${businessId} file ${file.id}: ${fields.refused.join("; ")}`);
      // Each row's place in the report (settleReportRows), so every cell or row not kept is named by its listing number and page.
      const whereOf = (r: import("./listingRows").ListingOfRow): string | undefined => {
        const at = r.fields.report;
        return at ? [at.listing ? `listing ${at.listing}` : "", at.page ? `page ${at.page}` : ""].filter(Boolean).join(", ") || undefined : undefined;
      };
      const out = await writeFileRows(businessId, { id: file.id, fileName: file.fileName, ...(again ? { again: true } : {}) }, observedAt, read.listings.map((r, i) => {
        const where = whereOf(r);
        const propertyId = propertyIds?.[i];
        const listingId = listingIds[i];
        return { ...r, custom: keepOnly(r.custom, fields.keys), ...(where ? { where, notRead: (r.notRead ?? []).map((c) => ({ ...c, where })) } : {}), ...(typeof propertyId === "number" ? { propertyId } : {}), ...(typeof listingId === "number" ? { listingId } : {}) };
      }));
      await keepRowsInFile(businessId, file.id, read.rowsInFile);
      return { out, read, fields, keptApart, listingIds, observedAt };
    });
    const { out, read, fields, keptApart, listingIds, observedAt } = saved;
    // A report new to his listings is news for the client pages, as any new export is (New feature 38). Never throws. Once committed.
    const news = async () => {
      if (!seenBefore && read.listings.length) await refreshClientPages(businessId, [{
        documentId: file.id, fileName: file.fileName, observedAt,
        kind: exportUseOf(file.fileName, read.listings.map((r) => ({ attributes: { spaceUse: r.fields.spaceUse } })))?.use ?? null,
        keys: new Set(read.listings.flatMap((r) => { const k = out.keyOf.get(r.key) ?? r.key; return [k, buildingKeyOf(k)]; })),
      }]);
      void import("./listingCoords").then((m) => m.geocodeMissing(businessId)).catch((e) => backgroundWriteFailed("placing new listings on the map", e));
    };
    // Committed already (no caller's transaction): run now, as before. Inside the caller's: once it commits.
    if (!currentTransaction()) await news();
    else afterCommit(() => { void news().catch((e: unknown) => backgroundWriteFailed("telling the client pages of a new report", e)); });
    const notAt = new Set(out.rowsNotWritten.map((r) => r.key));
    return { ...out, rowsNotWrittenAt: read.listings.flatMap((r, i) => (notAt.has(r.key) ? [i] : [])), noAddress: read.noAddress ?? [], fieldsRefused: fields.refused, keptApart, matchedOnFile: listingIds.filter((x) => x != null).length };
  });
}

/**
 * A REPORT'S EARLIER READINGS PUT BACK EXACTLY AS THEY WERE, with the column map they were read by (a fresh read over them
 * that did not land, marketReportReader.ts putBackEarlierRead): each reading's own fields, written through the stores; a
 * reading of the report they do not hold is marked taken off. None given: every reading of the report is marked taken off.
 */
export function writeReadingsBack(businessId: number, file: { id: number; fileName: string }, readings: MarketRow[], columns: ColumnMap | null): Promise<{ written: number; notWritten: string[] }> {
  oldPathCalled("writeReadingsBack");
  return inImportLine(businessId, async () => {
    if (columns) await storeColumnMap(businessId, [file.id], columns);
    const observedAt = readings[0]?.observedAt ?? new Date();
    return writeFileRows(businessId, file, observedAt, readings.map((r) => ({ key: r.propertyKey, fields: r.fields })));
  });
}

/** Work in the account's one import line: no other write of a file's rows on the account runs meanwhile. */
export function inImportLine<T>(businessId: number, work: () => Promise<T>): Promise<T> {
  const before = importing.get(businessId) ?? Promise.resolve();
  const run = before.catch((e) => backgroundWriteFailed("the listings import before this one", e)).then(work);
  importing.set(businessId, run);
  void run.catch((e) => backgroundWriteFailed("a report's listings write (answered to its caller)", e)).finally(() => { if (importing.get(businessId) === run) importing.delete(businessId); });
  return run;
}

/** The listing a write just made, as the row the import keeps in hand: its values from the facts written (listingValuesAtTop). Pure. */
function rowOfListingFacts(id: number, key: string, f: Record<string, unknown>, fields: ListingFields, propertyId: number | null): MarketListingRow {
  return {
    ...listingValuesAtTop(f),
    id, propertyKey: key, address: String(f.address ?? ""), propertyId,
// rule4-ok: a count of his files: a listing no file lists (said in chat) is in none
    fields, files: Number(f.files ?? 0), lastDocumentId: (f.lastDocumentId as number) ?? null, lastFileName: (f.lastFileName as string) ?? null,
    firstSeenAt: new Date(String(f.firstSeenAt)), lastSeenAt: new Date(String(f.lastSeenAt)), removedAt: null,
    notInFileId: (f.notInFileId as number) ?? null, sameAsId: null,
  };
}

/** A reading without the parts left undefined (a stored reading holds none). Pure. */
function stripNulls(f: ListingFields): ListingFields {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as ListingFields;
}
/** The facts a create takes: none given is left out. Pure. */
const withoutNulls = (f: Record<string, unknown>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v != null));

/**
 * Every file Claude named columns for, newest first, with its map: a listings file, whatever else is said of it. A file
 * never named is not here. No text: the import reads the text of the files it reads, and nothing else does (G3.14b).
 */
export async function namedExportHeads(businessId: number): Promise<Array<{ id: number; fileName: string; createdAt: Date | string | null; columns: ColumnMap }>> {
  const docs = await getBusinessDocumentKeys(businessId);
  const maps = await columnMapsOf(businessId);
  return docs.filter((d) => maps.has(d.id) && d.charCount != null && Number(d.charCount) > 0)
    // rule4-ok: the words of a line when its name is not on file, said as such; not a record's value
    .map((d) => ({ id: d.id, fileName: d.fileName || "the export", createdAt: d.createdAt ?? null, columns: maps.get(d.id)! }));
}

// ── Helpers over the rows (the search is the listing contract's own: listingSearch.ts) ──

/**
 * An address in one spelling: "3583 Venture Boulevard, Suite 2" and "3583 Venture Blvd
 * Ste 2" are one. The postal abbreviations, a fixed format of the data. Pure.
 */
const STREET_WORDS: Record<string, string> = {
  boulevard: "blvd", street: "st", avenue: "ave", road: "rd", drive: "dr", parkway: "pkwy", lane: "ln",
  court: "ct", place: "pl", highway: "hwy", circle: "cir", terrace: "ter", expressway: "expy", suite: "ste",
  north: "n", south: "s", east: "e", west: "w",
};
export function addressWords(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map((w) => STREET_WORDS[w] ?? w); // parse-only: one spelling of an address's street words, a format
}
/** Every word of the address asked is in the listing's address, in one spelling. Pure. */
export function addressMatches(listing: string, asked: string): boolean {
  const have = new Set(addressWords(listing));
  const want = addressWords(asked);
  return want.length > 0 && want.every((w) => have.has(w));
}
/**
 * THE ROWS WHOSE ADDRESS CAN HOLD EVERY WORD OF THE ONE ASKED, AS ONE CONDITION FOR THE DATABASE (fix 4, the owner's go 10-21: a
 * building looked up read every listing of the account, with its cells, to keep the few at one address). Only a narrowing for
 * addressMatches(the row's address, asked), which code then applies as before: a word of the address asked that no spelling
 * makes (not "blvd", "st", ...) is a run of letters and digits of every address that matches, so each such word is in the row's
 * address, lower case; or a character outside plain ASCII is in it (lower case may turn one into a letter). With no such word, none.
 */
export function addressCanMatch(address: import("drizzle-orm").AnyColumn, asked: string): import("drizzle-orm").SQL[] {
  const spelt = new Set(Object.values(STREET_WORDS));
  const plain = Array.from(new Set(addressWords(asked).filter((w) => !spelt.has(w))));
  if (!plain.length) return [];
  return [sql`(coalesce(${address}, '') ~ '[^\\x01-\\x7e]' or (${sql.join(plain.map((w) => sql`lower(coalesce(${address}, '')) like ${`%${w}%`}`), sql` and `)}))`];
}
/**
 * Does this text name the address: its words in a row, in one spelling ("3583 Investment
 * Boulevard" and "3583 Venture Blvd" are one). In a row, because "3583 Main St ... 100
 * Venture Blvd" is not this address. Used to narrow the export listings SHOWN for an address
 * he said (tourWork, brokerCheck); records of ours are found by their ids, never by this.
 */
export const names = (text: string | null | undefined, address: string): boolean => {
  const want = addressWords(address).join(" ");
  // remaining: a typed listingId passed by Claude replaces picking an export listing by the address words he said (tourWork matchNamed)
  return !!text && !!want && ` ${addressWords(text).join(" ")} `.includes(` ${want} `);
};
export type ListingRow = { propertyKey: string; fields: ListingFields; files: number; firstSeenAt: Date; lastFileName: string | null;
  /** The listing's typed kinds of space (its spaceUseKinds column), read where a kind is matched. */
  spaceUseKinds?: string[] | null };

/** A figure over rows: a count, a rent (per SF per month) or a size. */
type Measure = "count" | "avgRent" | "medianRent" | "minRent" | "maxRent" | "totalSf" | "avgSf";

/** A measure over rows, and how many rows stated the figure it needs. */
export function measureOf(rows: ListingRow[], m: Measure): { value: number | null; stated: number } {
  if (m === "count") return { value: rows.length, stated: rows.length };
  const rents = rows.map((r) => r.fields.rentMonthMin).filter((x): x is number => x != null).sort((a, b) => a - b);
  // EMPTY MEANS UNKNOWN (build-1031 Rule 4): a size counts only where its largest size is stated.
  const sfs = rows.map((r) => r.fields.sfMax).filter((x): x is number => x != null);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  switch (m) {
    case "avgRent": return { value: avg(rents), stated: rents.length };
    case "medianRent": return { value: rents.length ? (rents.length % 2 ? rents[(rents.length - 1) / 2] : (rents[rents.length / 2 - 1] + rents[rents.length / 2]) / 2) : null, stated: rents.length };
    case "minRent": return { value: rents.length ? rents[0] : null, stated: rents.length };
    case "maxRent": return { value: rents.length ? rents[rents.length - 1] : null, stated: rents.length };
    case "totalSf": return { value: sfs.length ? sfs.reduce((s, x) => s + x, 0) : null, stated: sfs.length };
    case "avgSf": return { value: avg(sfs), stated: sfs.length };
  }
}

/**
 * THE LISTINGS ON FILE NOW: those in at least one export that is on file today, in its newest
 * copy. The table keeps every listing it has ever read (that is how "new since Monday" is
 * answered), so a listing that left the newest copy of its file, or whose file was deleted,
 * was still counted and shown as on file (found by review, 10-01). `history` is each listing's
 * (key, document) pairs; `current` the documents that are the newest copy of their file name.
 * With no current documents known (the read failed), nothing is taken out. Pure.
 */
export function onFileNow<R extends { propertyKey: string; files?: number }>(rows: R[], history: Array<{ key: string; doc: number }>, current: Set<number>): { rows: R[]; gone: number } {
  if (!current.size) return { rows, gone: 0 };
  // How many of the files on file now hold each listing: "in more than one export" counts only those
  // (a report the Market Report Reader read is one file, the report itself).
  const docsOf = new Map<string, Set<number>>();
  for (const h of history) if (current.has(h.doc)) (docsOf.get(h.key) ?? docsOf.set(h.key, new Set()).get(h.key)!).add(h.doc);
  const kept = rows.filter((r) => docsOf.has(r.propertyKey)).map((r) => (typeof r.files === "number" ? { ...r, files: docsOf.get(r.propertyKey)!.size } : r));
  return { rows: kept, gone: rows.length - kept.length };
}

/**
 * The rows of the table that are on file now (onFileNow), read for one business: the exports
 * on file, each listing's (key, document) pairs, and which same-named file is a copy of a newer
 * one (currentExports, by how many listings they share). A read that fails is thrown, never taken as all on file.
 */
export async function listingsOnFileNow<R extends { propertyKey: string }>(businessId: number, rows: R[]): Promise<{ rows: R[]; gone: number }> {
  {
    const exports = await namedExportHeads(businessId);
    if (!exports.length) return { rows, gone: 0 };
    // Each live reading's key, upload and source only, typed by its contract (fix 4: every reading was read whole with its cells for these three).
    const readings = (await (await import("./marketStore")).readingFactsOnly(businessId, ["propertyKey", "documentId", "source"])).reverse()
      .map((p) => ({ propertyKey: String(p.facts.propertyKey), documentId: (p.facts.documentId as number | null) ?? null, source: p.facts.source === "chat" ? "chat" : "file" }));
    // A listing he stated in chat is his whatever his files say: never out of what is on file now.
    const said = new Set(readings.filter((r) => r.source === "chat").map((r) => r.propertyKey));
    const history = readings.flatMap((r) => (r.documentId != null ? [{ key: r.propertyKey, doc: r.documentId }] : []));
    if (!history.length) return { rows, gone: 0 };
    const byDoc = new Map<number, Set<string>>();
    for (const h of history) { const set = byDoc.get(h.doc) ?? new Set<string>(); set.add(h.key); byDoc.set(h.doc, set); }
    const current = new Set(currentExports(exports, (e) => byDoc.get(e.id) ?? new Set<string>()).map((e) => e.id));
    const now = onFileNow(rows.filter((r) => !said.has(r.propertyKey)), history, current);
    const onFile = new Set<R>(now.rows);
    const kept = rows.filter((r) => said.has(r.propertyKey) || onFile.has(r));
    return { rows: kept, gone: rows.length - kept.length };
  }
}

/**
 * WHERE EACH FILE HE JUST SENT STANDS WITH HIS LISTINGS, AS OUR CODE READS IT (Improvement 137, row 8; the
 * owner's own upload, 10-09 1:09 PM: a spreadsheet and a report in one message, the reply said "they aren't in
 * your listings yet" and offered to add them, while the spreadsheet's 458 rows were in and the report's read
 * had begun). Said to Claude as the files go into its sandbox. Two states, each from what is stored:
 *   in his listings now   its rows are in the table, with how many
 *   not named yet         the turn it came with has not said what it is (upload op name, with its columns); once
 *                         it does, in that same turn, its listings are added by our code, with no step of his
 * A report its reader already has is said by the reader's own note (beingReadForChat). Null when neither holds.
 */
export async function listingsAboutFilesSent(businessId: number, uploadIds: number[]): Promise<string | null> {
  if (!uploadIds.length) return null;
  // Unread is said to Claude, never as "not in his listings".
  try { return await filesSentNow(businessId, uploadIds); } catch (e) {
    console.error(`[listings] biz=${businessId}: whether the files sent are in his listings could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return "Whether the files just sent are in his listings could not be read just now. Never say they are not in; say it could not be checked.";
  }
}

async function filesSentNow(businessId: number, uploadIds: number[]): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const byFile = await readingsByFile(businessId, uploadIds);
  const read = uploadIds.filter((id) => byFile.has(id)).map((id) => ({ documentId: id, fileName: byFile.get(id)!.fileName, rows: byFile.get(id)!.rows }));
  const inNow = new Set(read.map((r) => r.documentId));
  const rest = uploadIds.filter((id) => !inNow.has(id));
  const naming: Array<{ id: number; fileName: string }> = [];
  if (rest.length) {
    const docs = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, kind: businessDocuments.kind }).from(businessDocuments)
      .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), inList(businessDocuments.id, rest)));
    for (const d of docs) if (!d.kind) naming.push({ id: d.id, fileName: d.fileName });
  }
  return filesSentSaid(read.map((r) => ({ fileName: r.fileName, rows: Number(r.rows) })), naming);
}

/**
 * THE VALUES A FILE GIVES THAT DIFFER FROM THOSE ON FILE, SAID (rule 2): each listing, the fact by its label, the value on file
 * kept and the file's; "" for none. Every one is said: none is cut. Pure.
 */
export function differsSaid(all: ValueDiffers[]): string {
  if (!all.length) return "";
  return `Kept as on file, because the file says otherwise (${all.length}): ${all.map((d) => `${d.listing}, ${d.label}: ${d.onFile} on file, ${d.inFile} in ${d.file}`).join("; ")}.`;
}

/** The listings a write made new, put back and wrote over, said plainly ("6 new, 102 already there, updated from it"); "" for none. Pure. */
export function newAndOnFileSaid(made = 0, back = 0, updated = 0): string {
  const n = (x: number) => x.toLocaleString("en-US");
  return [made ? `${n(made)} new` : "", back ? `${n(back)} back after being taken off` : "", updated ? `${n(updated)} already there, updated from it` : ""].filter(Boolean).join(", ");
}

/** The fact for Claude: the files in his listings now, each with its count, and the files this turn has not named yet. Pure. */
export function filesSentSaid(inNow: Array<{ fileName: string; rows: number }>, naming: Array<{ id: number; fileName: string }>): string | null {
  const out: string[] = [];
  if (inNow.length) {
    const list = [...inNow].sort((x, y) => x.fileName.localeCompare(y.fileName));
    const one = list.length === 1;
    // No word here says how it is stored (the owner, 10-09: nothing he reads says rows, pages or tables; Claude can
    // repeat what it is told). The number is how many the file added: a spreadsheet's listings, a report's spaces,
    // so it is given with no unit that would be wrong for one of the two.
    out.push(`${list.map((f) => `${f.fileName} (${f.rows})`).join(", ")} ${one ? "is" : "are"} in his listings now, whole; the number beside ${one ? "it" : "each"} is how many ${one ? "it" : "that file"} added. Which of ${one ? "its" : "their"} spaces fit a client is match (the client's searchId, inFiles ${one ? "this upload" : "these uploads"}); a listing's own facts are query_records by its #id; what neither finds is not on file. For anything else the file says, its text is open to you. Tell him ${one ? "it is" : "each is"} in his listings now, with its count.`);
  }
  if (naming.length) {
    // NAMED IN THIS TURN, NEVER BY A SEPARATE PASS (the owner, 10-19: a background naming turn cost about two minutes before a
    // file's listings could start): what the file is, Claude says in its own answer, and passes as typed fields here.
    const list = [...naming].sort((x, y) => x.fileName.localeCompare(y.fileName));
    out.push(`Not named yet: ${list.map((f) => `${f.fileName} (file #${f.id})`).join(", ")}. You have ${list.length === 1 ? "its" : "their"} whole text in this turn: say what ${list.length === 1 ? "it is" : "each is"} in your answer, and name ${list.length === 1 ? "it" : "each"} in this same turn with change_record kind upload op name (${list.length > 1 ? "or op name_each for all at once" : "its kind"}). That starts what follows from its kind at once (a market report's or export's listings read); nothing is his to do. To him, never say how any of this is done.`);
  }
  return out.length ? out.join(" ") : null;
}

/** The largest contiguous size the reading keeps (its typed maxContigSf, worked out once from its row when written). Pure. */
function contigOf(f: ListingFields): number | null {
  return f.maxContigSf ?? null;
}

/**
 * A listing of the table as a row to rank or survey (the listings Claude chose by id, 10-05): every
 * field it states, rents per SF per month whatever the file quoted, its own id and file kept on it. Pure.
 */
/** A space marked no longer available (spaceGone.ts), as a client page says it: its words, and his mark that a newer export does not undo. Pure. */
export function goneOfMark(as: unknown, on: unknown): { gone: string; confirmed: { at: string; line: string; gone: true } } | null {
  if (as !== "leased" && as !== "not_available") return null;
  const day = on == null ? null : new Date(`${String(on).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const line = `${as === "leased" ? "Leased" : "No longer available"}${day ? ` ${day}` : ""}.`;
  return { gone: line, confirmed: { at: on == null ? "" : String(on).slice(0, 10), line, gone: true } };
}

export function optionOfListing(l: { id: string; fileName: string; fields: ListingFields; propertyKey?: string }): ComparableOption & { file: string; listingId: string; listingKey?: string } {
  const f = l.fields;
  // EMPTY MEANS UNKNOWN (build-1031 Rule 4): its size is its largest stated size; an end not on file is never the other end.
  const sf = f.sfMax ?? null;
  // Each column's fact as the comparison engine calls it (LISTING_COLUMNS `reads`): never a list of fields here.
  // Every fact the reading states, by the comparison engine's name for it (marketListing.ts comparedName), one value each: a
  // fact added to the contract is on the option with no line here. The two ends of a range are the ranges' own, below; a
  // list (its kinds of space) is the engine's `_useKinds`.
  const ends = new Set<string>(ONE_CELL_RANGES.flat());
  const byColumn = Object.fromEntries(COLUMN_NAMES.filter((k) => k !== "address" && !ends.has(k))
    .map((k) => [comparedName(k), (f as Record<string, unknown>)[k]] as const)
    .filter(([, v]) => typeof v === "number" || typeof v === "string")) as Record<string, number | string>;
  const attrs: Record<string, number | string | null> = {
    ...byColumn,
    sizeSf: sf, sizeSfMin: f.sfMin, sizeSfMax: f.sfMax,
    rentPerSf: f.rentMonthMin ?? null, rentPerSfMin: f.rentMonthMin, rentPerSfMax: f.rentMonthMax,
    _basis: f.leaseBasis ?? null, _useKinds: f.spaceUseKinds?.length ? f.spaceUseKinds.join(",") : null,
    // A space no longer available (spaceGone.ts) has no available day to meet a move-in by; its mark goes with it (10-23).
    availableBy: f.offMarketAs ? null : f.availableBy, listingId: l.id,
    _offMarketAs: (f.offMarketAs as string | null | undefined) ?? null, _offMarketOn: f.offMarketOn == null ? null : String(f.offMarketOn).slice(0, 10),
    // The largest contiguous size its row states (the building's, else the floor's), from the reader's own columns: a survey's Max Contig.
    maxContigSf: contigOf(f),
    // What Claude said a word means where it is no count, as the scorer reads it (`_meant:<reading>`).
    ...Object.fromEntries(Object.entries(f.meant ?? {}).map(([k, v]) => [`_meant:${k}`, v])),
  };
  const attributes = Object.fromEntries(Object.entries(attrs).filter(([, v]) => v != null && v !== "")) as Record<string, number | string | null>;
  return { id: l.id, label: f.address, attributes, file: l.fileName, listingId: l.id, ...(l.propertyKey ? { listingKey: l.propertyKey } : {}) } as ComparableOption & { file: string; listingId: string; listingKey?: string };
}

