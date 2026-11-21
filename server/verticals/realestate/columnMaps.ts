/**
 * WHICH COLUMN OF A LISTINGS FILE IS WHICH, AS CLAUDE NAMED IT (the owner's rule of 10-05: Claude does
 * all the understanding; no word list, pattern or rule reads a file's headings or cells to decide what
 * they mean).
 *
 * Claude reads the file in the turn and names its columns (the upload op name, `columns`): each value is a
 * heading exactly as the file writes it. Code keeps that map per document and reads the file by it,
 * and by nothing else. A document with no map is not read as listings: it waits for Claude to name it.
 *
 * Kept on one private record per business: a task row of kind "columnMap" (server/taskRecord.ts, a private kind),
 * so it is in no list of tasks (server/routers/tasks.ts notKeptPrivate).
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import { backgroundWriteFailed } from "../../notRead";
import { and, desc, eq, sql } from "drizzle-orm";
import { tasks } from "../../../drizzle/schema";
import { getDb, getTasksOfKind } from "../../db";
import { createTask, onList, writeTask } from "../../taskStore";
import { inOneTransaction } from "../../tenant";
import { recordOf } from "../../taskRecord";
import { structureOf } from "./requirement";
import { isIsoDay } from "../../entities/facts";
import { COLUMN_MAP_FORM, type CustomColumn } from "./listingForms";
export { COLUMN_MAP_FORM };

/**
 * The columns of one listings file. Every value is a heading exactly as the file writes it.
 *   sfMin/sfMax, rentMin/rentMax   a range split over two columns; one column for both is named in both
 *   rentUnit                       what the file's rents are quoted per (Claude reads it from the file)
 *   sale                           true for a sale export (no rents to score for a lease)
 *   skipRows                       rows under the heading row that are not listings (totals, notes):
 *                                  1 for the first row under the headings, blank rows not counted, and in
 *                                  a workbook counted on through each further sheet's rows
 *   headerRow                      which row holds the headings, when a title or notes sit above them:
 *                                  its row number as read (1 for the first, blank rows not counted), or
 *                                  one heading as it is written on that row
 *   meanings                       what the words in a column mean, by the column's key, each word as the
 *                                  file writes it: a count, "yes", "no" or "not stated"
 *                                  ({"dockDoors": {"none": 0, "n/a": "not stated"}}). In the availability
 *                                  column "yes" is free as of the file's date and a count is days after it
 *                                  ({"Immediately": "yes", "30 Days": 30}); in the lease structure column
 *                                  each word is the basis it quotes, one of the client search's lease bases
 *                                  ({"Triple Net": "nnn", "FSG": "full_service"}). Break 37/39, 10-05. In the space
 *                                  use column each word is the kinds of space it names, of USE_KINDS
 *                                  ({"Office/Flex": ["office", "flex"]}; rule 14, 10-17).
 *   A size or rent range written in one cell ("3,800 - 4,600") is named as the same heading for both
 *   ends (sfMin and sfMax): the low figure is the min, the high one the max.
 */
/** A lease structure's basis as Claude named it (the client search's lease basis names, typed by structureOf). */
export type Basis = ReadBasis;
/** The kinds of space a space-use word names, as Claude read it ({"Office/Flex": ["office", "flex"]}; rule 14, 10-17). */
// The one list (entities/vocabularies.ts USE_KINDS; G3.14b), used by the market listing contract too.
import { USE_KINDS, type ReadBasis } from "./entities/vocabularies";
import { COLUMN_NAMES, columnNameOf, STORED_COLUMN_NAMES, type ColumnName } from "./entities/marketListing";
export { USE_KINDS };
export type UseKind = (typeof USE_KINDS)[number];
/** A day, YYYY-MM-DD: what an availability word means when Claude named the day itself (a report's read, reportSpaces.ts). */
export type DayMeant = `${number}-${number}-${number}`;
export type Meaning = number | "yes" | "no" | "not stated" | Basis | UseKind[] | DayMeant;
/**
 * THE COLUMNS OF ONE LISTINGS FILE, AS CLAUDE NAMED THEM: one heading per column name the listing contract declares
 * (entities/marketListing.ts LISTING_COLUMNS; never a list of names here), with how the file is laid out.
 */
export type ColumnMap = { [K in ColumnName]?: string } & {
  address: string; rentUnit?: "month" | "year"; sale?: boolean; skipRows?: number[];
  headerRow?: number | string; meanings?: Partial<Record<ColumnName, Record<string, Meaning>>>;
  /** Every other column, as a typed field of his listings (listingForms.ts CUSTOM_COLUMN). */
  custom?: CustomColumn[];
};

export const COLUMNS_TITLE = "Listing columns";


/**
 * A MAP AS CLAUDE PASSED IT OR AS IT WAS STORED, READ BY THE ONE FORM (COLUMN_MAP_FORM): its headings trimmed, its meanings
 * typed. Refused, with the form's own words, when a name is not the contract's or a value is not of its type; null with no
 * map or no address heading (a file whose columns were not named). Pure.
 */
export function readColumnMap(raw: unknown): { map: ColumnMap; /** Each part that did not fit, named with why; every other part is read. */ misfits?: string[] } | { refused: string } | null {
  oldPathCalled("readColumnMap");
  if (raw == null) return null;
  const named = byFactNames(raw);
  if (typeof named === "string") return { refused: `${named}. The column names are: ${COLUMN_NAMES.join(", ")}.` };
  // EVERY PART THAT FITS IS READ, EACH MISFIT NAMED (the owner's lifecycle rule 3, 10-20; W5 F1: one name the contract does not
  // declare refused the whole file's columns, and nothing was read): a name no column has, a value not of its form, a meaning
  // or a field of his that does not fit are each taken out and said, with the names there are; the rest is read as given.
  let candidate: unknown = named;
  const misfits: string[] = [];
  let parsed = COLUMN_MAP_FORM.safeParse(candidate);
  for (let round = 0; !parsed.success && round < 100 && candidate && typeof candidate === "object" && !Array.isArray(candidate); round++) {
    const c = { ...(candidate as Record<string, unknown>) };
    if (c.meanings && typeof c.meanings === "object" && !Array.isArray(c.meanings)) c.meanings = Object.fromEntries(Object.entries(c.meanings as Record<string, unknown>).map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : v]));
    const dropCustom = new Set<number>();
    for (const i of parsed.error.issues) {
      const path = i.path.map((x) => (typeof x === "number" ? x : String(x)));
      if (i.code === "unrecognized_keys") {
        const at = path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[String(k)] : undefined), c) as Record<string, unknown> | undefined;
        for (const k of (i as { keys?: string[] }).keys ?? []) {
          if (at && typeof at === "object") delete at[k];
          misfits.push(path.length ? `${[...path, k].join(".")} is not part of that form` : `${k} is no column name a listing keeps`);
        }
        continue;
      }
      misfits.push(`${path.join(".") || "columns"}: ${i.message}`);
      if (path[0] === "custom" && typeof path[1] === "number") dropCustom.add(path[1]);
      else if (path[0] === "meanings" && path.length >= 2) {
        const m = c.meanings as Record<string, Record<string, unknown> | unknown>;
        if (path.length >= 3 && m?.[String(path[1])] && typeof m[String(path[1])] === "object") delete (m[String(path[1])] as Record<string, unknown>)[String(path[2])];
        else if (m) delete m[String(path[1])];
      } else delete c[String(path[0])];
    }
    if (dropCustom.size && Array.isArray(c.custom)) c.custom = (c.custom as unknown[]).filter((_, n) => !dropCustom.has(n));
    candidate = c;
    parsed = COLUMN_MAP_FORM.safeParse(candidate);
  }
  if (!parsed.success) return { refused: `${parsed.error.issues.slice(0, 1).map((i) => `${i.path.join(".") || "columns"}: ${i.message}`).join("")}. The column names are: ${COLUMN_NAMES.join(", ")}.` };
  const r = parsed.data as Record<string, unknown>;
  if (typeof r.address !== "string" || !r.address) return misfits.length ? { refused: `no address column could be read (${misfits.join("; ")}). The column names are: ${COLUMN_NAMES.join(", ")}.` } : null;
  const out: Record<string, unknown> = {};
  for (const k of COLUMN_NAMES) if (typeof r[k] === "string" && r[k]) out[k] = r[k];
  if (r.rentUnit) out.rentUnit = r.rentUnit;
  if (r.sale === true) out.sale = true;
  if (Array.isArray(r.skipRows) && r.skipRows.length) out.skipRows = Array.from(new Set(r.skipRows as number[])).sort((a, b) => a - b);
  if (r.headerRow != null && r.headerRow !== "") out.headerRow = r.headerRow;
  const meanings = meaningsOf(r.meanings);
  if (meanings) out.meanings = meanings;
  // A COLUMN NAMED AS A FIELD OF HIS BY A FACT'S OWN NAME IS THAT FACT'S COLUMN (the owner's lifecycle rule 1; W1 d9c11385c: the
  // store refuses a field of his by a fact's name, so its cells would be kept only as written): "floor" given as a field is the
  // floor column, its words' meanings the column's (a yes or no as "yes" or "no"). Only when the fact's column is not named
  // for another heading; then it stays his field and its refusal is said.
  const custom: CustomColumn[] = [];
  for (const c of (Array.isArray(r.custom) ? r.custom : []) as CustomColumn[]) {
    const fact = columnNameOf(c.field.key);
    if (!fact || (out[fact] && !sameHeading(String(out[fact]), c.heading))) { custom.push(c); continue; }
    out[fact] = c.heading;
    const words = Object.entries(c.meanings ?? {}).map(([w, m]) => [w, meaningOf(typeof m === "boolean" ? (m ? "yes" : "no") : m, fact)] as const).filter(([, m]) => m !== undefined);
    if (words.length) out.meanings = { ...(out.meanings as Record<string, unknown> ?? {}), [fact]: { ...((out.meanings as Record<string, Record<string, Meaning>> | undefined)?.[fact] ?? {}), ...Object.fromEntries(words) } };
  }
  if (custom.length) out.custom = custom;
  return { map: out as ColumnMap, ...(misfits.length ? { misfits } : {}) };
}

/**
 * A MAP IN THE FACTS' OWN NAMES (the owner's lifecycle rule 1, 10-20): each column named in a name a stored map was written in
 * (marketListing.ts STORED_COLUMN_NAMES: "city", "postcode", "clearHeight", "parking", "opex") read as the fact it always fed,
 * in the map and in its meanings, so a map stored on a live account reads as it was written. One column named twice, by both
 * names, for two headings is refused out loud (said back); every other key is left for the form to read. Pure.
 */
function byFactNames(raw: unknown): unknown {
  oldPathCalled("byFactNames");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const rename = (o: Record<string, unknown>, where: string): Record<string, unknown> | string => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      const fact = Object.prototype.hasOwnProperty.call(STORED_COLUMN_NAMES, k) ? STORED_COLUMN_NAMES[k as keyof typeof STORED_COLUMN_NAMES] : k;
      if (fact !== k && Object.prototype.hasOwnProperty.call(o, fact) && JSON.stringify(o[fact]) !== JSON.stringify(v)) return `${where}${k} and ${fact} are one column, named for two headings`;
      if (!(fact in out)) out[fact] = v;
    }
    return out;
  };
  const top = rename(raw as Record<string, unknown>, "");
  if (typeof top === "string") return top;
  const m = top.meanings;
  if (m && typeof m === "object" && !Array.isArray(m)) {
    const meanings = rename(m as Record<string, unknown>, "meanings: ");
    if (typeof meanings === "string") return meanings;
    top.meanings = meanings;
  }
  return top;
}

/** One meaning as Claude passed it: a count, "yes", "no" or "not stated"; in the lease structure column, the basis; in the space use column, its kinds. */
function meaningOf(v: unknown, key?: string): Meaning | undefined {
  oldPathCalled("meaningOf");
  // A word that quotes no basis (TBD) is "not stated"; any other word Claude could not name a basis for is left unnamed.
  if (key === "leaseStructure" || key === "leaseBasis") return (structureOf(v) as Basis | undefined) ?? (typeof v === "string" && v.trim().toLowerCase() === "not stated" ? "not stated" : undefined);
  // In the space use column, the kinds of space the word names: one of USE_KINDS, or a list of them.
  if (key === "spaceUse" || key === "spaceUseKinds") {
    const kinds = (Array.isArray(v) ? v : [v]).map((x) => String(x ?? "").trim().toLowerCase()).filter((x): x is UseKind => (USE_KINDS as readonly string[]).includes(x)); // parse-only: membership in a typed list, our own keys or ids
    return kinds.length ? Array.from(new Set(kinds)) : undefined;
  }
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : undefined;
  if (typeof v !== "string") return undefined;
  // In the availability column, the day it is free as Claude named it, kept as that day.
  if ((key === "availability" || key === "availableBy") && isIsoDay(v.trim())) return v.trim() as DayMeant;
  const t = v.trim().toLowerCase();
  if (t === "yes" || t === "no" || t === "not stated") return t;
  // parse-only: Claude's own argument, a count passed as digits.
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  return undefined;
}

/** The words of each named column and what Claude said each means; undefined when none is usable. */
function meaningsOf(v: unknown): ColumnMap["meanings"] {
  oldPathCalled("meaningsOf");
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, Record<string, Meaning>> = {};
  for (const k of COLUMN_NAMES) {
    const words = (v as Record<string, unknown>)[k];
    if (!words || typeof words !== "object" || Array.isArray(words)) continue;
    const kept: Record<string, Meaning> = {};
    for (const [word, m] of Object.entries(words as Record<string, unknown>)) {
      const meant = meaningOf(m, k);
      if (word.trim() && meant !== undefined) kept[word.trim()] = meant;
    }
    if (Object.keys(kept).length) out[k] = kept;
  }
  return Object.keys(out).length ? out : undefined;
}

/** One heading as the file writes it and as Claude named it: the same, whatever the spacing or case. */
// parse-only: a heading Claude passed against the sheet's own heading, case and spacing aside
export const sameHeading = (a: string, b: string): boolean => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Which of a sheet's rows (blank rows left out) holds the headings, by what Claude named (headerRow):
 * the numbered row when it is there and holds the address heading, else the row holding the heading
 * text named, else the row holding the address heading. With no headerRow named, the first row
 * (as before). Pure.
 */
export function headingRowIn(rows: string[][], map: Pick<ColumnMap, "headerRow" | "address"> | null | undefined): number {
  const hr = map?.headerRow;
  if (hr == null) return 0;
  const holds = (row: string[] | undefined, h: string | undefined) => !!row && !!h && row.some((c) => sameHeading(c, h));
  if (typeof hr === "number" && rows[hr - 1] && (!map?.address || holds(rows[hr - 1], map.address))) return hr - 1;
  for (const h of [typeof hr === "string" ? hr : undefined, map?.address]) {
    const i = rows.findIndex((r) => holds(r, h));
    if (i >= 0) return i;
  }
  return 0;
}

/** What Claude said a cell of this column means (meanings), matched on the cell as written after trimming; undefined when it said nothing for it. */
export function meaningFor(map: Pick<ColumnMap, "meanings"> | null | undefined, key: string, cell: string): Meaning | undefined {
  oldPathCalled("meaningFor");
  const words = map?.meanings?.[key as ColumnName];
  if (!words) return undefined;
  const t = cell.trim();
  return Object.prototype.hasOwnProperty.call(words, t) ? words[t] : undefined;
}

type Row = { id: number; recordKind: string | null; record: unknown };

/** Every row of ours on the account, newest first: there should be one; an account may hold more (see storeColumnMap). */
async function keptRows(businessId: number): Promise<Array<{ taskId: number; maps: Record<string, ColumnMap> }>> {
  const rows = (await getTasksOfKind(businessId, "columnMap")) as unknown as Row[];
  const out: Array<{ taskId: number; maps: Record<string, ColumnMap> }> = [];
  for (const r of rows) {
    const m = recordOf<Record<string, ColumnMap>>(r, "columns");
    if (m && typeof m === "object") out.push({ taskId: r.id, maps: m });
  }
  return out;
}

/**
 * Every document's column map for this business, by document id. EVERY ROW IS READ TOGETHER, the newest winning for
 * a file that is in more than one (the desk, 10-10): two rows could be made by two stores at the same moment, and
 * only the newest was read, so a file whose map sat in the older row was not read until its columns were named
 * again. Nothing stored is merged or removed; the read takes them together.
 */
export async function columnMapsOf(businessId: number): Promise<Map<number, ColumnMap>> {
  const out = new Map<number, ColumnMap>();
  // Oldest first, so a newer row's map for the same file takes its place.
  for (const row of (await keptRows(businessId)).reverse()) {
    for (const [id, m] of Object.entries(row.maps)) {
      const read = readColumnMap(m);
      if (read && "map" in read) {
        out.set(Number(id), read.map);
        if (read.misfits?.length) console.error(`[columns] biz=${businessId} #${id}: parts of its stored column map that do not fit are not read: ${read.misfits.join("; ")}`);
      }
      // A stored map the contract's form refuses is said, never dropped unseen: the file waits to be named again.
      else if (read) console.error(`[columns] biz=${businessId} #${id}: its stored column map is refused, so it is not read until it is named again: ${read.refused}`);
    }
  }
  return out;
}

/** One store at a time for an account, inside this process: each waits for the one before it. */
const storing = new Map<number, Promise<unknown>>();

/**
 * Keeps Claude's map for these documents, replacing any map they had. Throws the database's own error.
 *
 * FOUND OR ADDED, AND REWRITTEN, IN ONE STEP UNDER ONE LOCK FOR THE ACCOUNT (the desk, 10-10; the test lane's flows
 * of that day showed one extra task row once). The row was looked for and, when none was found, added, in two
 * steps: two listing files named at the same moment on an account with no row yet each added one. And each store
 * rewrote the WHOLE row from what it had read, so two at the same moment could lose one file's map. Now two
 * stores take turns: inside this process each waits for the one before it, and in the database the step runs in
 * one transaction holding a lock of the account's own, so another process waits too. With a row already there it
 * is the NEWEST that is written; an older row an account may hold is left exactly as it is.
 */
export async function storeColumnMap(businessId: number, documentIds: number[], map: ColumnMap): Promise<void> {
  oldPathCalled("storeColumnMap");
  const before = storing.get(businessId) ?? Promise.resolve();
  // The one before failed to ITS caller, who was told; this store still takes its turn.
  const mine = before.catch((e) => backgroundWriteFailed("the column map stored just before this one", e)).then(() => storeInOneStep(businessId, documentIds, map));
  storing.set(businessId, mine);
  try { await mine; } finally { if (storing.get(businessId) === mine) storing.delete(businessId); }
}

async function storeInOneStep(businessId: number, documentIds: number[], map: ColumnMap): Promise<void> {
  // One transaction (inOneTransaction): the task's store joins it, so the lock covers the task's write too (G3.5).
  await inOneTransaction(businessId, async () => {
    const tx = await getDb();
    if (!tx) throw new Error("Database not available");
    // The account's own lock for this row, held to the end of the transaction (two numbers: ours, and the account).
    await tx.execute(sql`select pg_advisory_xact_lock(${COLUMNS_LOCK}, ${businessId})`);
    const rows = await tx.select({ id: tasks.id, recordKind: tasks.recordKind, record: tasks.record }).from(tasks)
      .where(and(eq(tasks.businessId, businessId), eq(tasks.recordKind, "columnMap"), onList())).orderBy(desc(tasks.createdAt));
    let row: { id: number; maps: Record<string, ColumnMap> } | null = null;
    for (const r of rows) {
      const m = recordOf<Record<string, ColumnMap>>(r, "columns");
      if (m && typeof m === "object") { row = { id: r.id, maps: m }; break; }
    }
    const maps: Record<string, ColumnMap> = { ...(row?.maps ?? {}) };
    for (const id of documentIds) maps[String(id)] = map;
    const record = { columns: maps };
    if (row) await writeTask(businessId, row.id, { record }, { op: "record" });
    else await createTask(businessId, { title: COLUMNS_TITLE, description: "Which column of each listings file is which, as Claude named them.", status: "done", recordKind: "columnMap", record });
  });
}

/** Our own number for the lock above; the account's id is the second. */
const COLUMNS_LOCK = 771_042;



