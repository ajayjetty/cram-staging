/**
 * A FILE'S ROW, CELL BY CELL, KEPT AS ROWS (step 6, 10-19; contract entities/marketListing.ts LISTING_CELL).
 *
 * A listing's reading kept the file's row as written (`row`) and the cells that held no figure (`notTyped`) as JSON lists
 * inside one JSON value. They are rows of listingCells now, on a listing or on one file's reading of it; a notTyped cell
 * keeps beside it what it would have been (the reading's notUnderstood: fact, fieldKey, fieldLabel). `cellsOf` reads
 * them for many at once; `writeCellsMany` writes every reading's cells of a save in its transaction (the import's change
 * set); a cell a later write no longer has is marked removedAt, never deleted.
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { rowsOf } from "../../entities/store";
import { listingCells } from "../../../drizzle/schema";
import { getDb } from "../../db";
import type { ReadingCells } from "./entities/marketListing";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
async function db(): Promise<Db> {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  return d;
}
/** Whose cells: a listing's, or one file's reading's. */
export type CellOwner = "listing" | "history";
const ownerColumn = (o: CellOwner) => (o === "listing" ? listingCells.listingId : listingCells.historyId);

/** Each owner's cells, by its id, in order, what a later write took off left out. A read that fails throws. */
export async function cellsOf(businessId: number, owner: CellOwner, ids: number[]): Promise<Map<number, ReadingCells>> {
  const out = new Map<number, ReadingCells>();
  if (!ids.length) return out;
  const col = ownerColumn(owner);
  // Through the cell's contract; its owner's id and when it was taken off are no search of its, so conditions on its columns.
  const { LISTING_CELL } = await import("./entities/marketListing");
  const ownerOf = (r: typeof listingCells.$inferSelect) => Number(owner === "listing" ? r.listingId : r.historyId);
  const rows = (await rowsOf<typeof listingCells.$inferSelect>(LISTING_CELL, businessId, {}, { where: [inList(col, ids), isNull(listingCells.removedAt)] }))
    .sort((a, b) => ownerOf(a) - ownerOf(b) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || a.position - b.position);
  for (const r of rows) {
    const id = Number(owner === "listing" ? r.listingId : r.historyId);
    let c = out.get(id);
    if (!c) { c = { row: [], notTyped: [], notUnderstood: [] }; out.set(id, c); }
    (r.kind === "notTyped" ? c.notTyped : c.row).push([r.heading, r.cell]);
    if (r.kind === "notTyped" && [r.fact, r.fieldKey].some(Boolean)) c.notUnderstood.push({ fact: r.fact, field: r.fieldKey, label: r.fieldLabel, asWritten: r.cell });
  }
  return out;
}

/** THE CELLS' OWN STORE (rule 2): a cell a file now writes otherwise is changed through it, so the cell as it was stays on its line of the record of changes. */
let cellStore: import("../../entities/store").EntityStore | null = null;
async function cellStoreOf(): Promise<import("../../entities/store").EntityStore> {
  if (cellStore) return cellStore;
  const { entityStore } = await import("../../entities/store");
  const { LISTING_CELL } = await import("./entities/marketListing");
  cellStore = entityStore(LISTING_CELL);
  return cellStore;
}


/**
 * MANY READINGS' CELLS WRITTEN AT ONCE (writeCells' rule for many, the batch save of 10-20), in the transaction of the save: every
 * owner's cells read in one statement; a cell as it is on file left alone; every cell at a new place added in one statement; every cell
 * a file now writes otherwise at a place changed through the cells' store in one updateMany, so the cell as it was stays on its line
 * of the record of changes (rule 2); every cell no longer there marked taken off in one statement (rule 5), never deleted.
 */
export async function writeCellsMany(businessId: number, owner: CellOwner, items: Array<{ id: number; cells: ReadingCells }>): Promise<void> {
  if (!items.length) return;
  const d = await db();
  const col = ownerColumn(owner);
  const ids = Array.from(new Set(items.map((i) => i.id)));
  const onFile = new Map<string, typeof listingCells.$inferSelect>();
  // Read through the cells' contract (R3, 2.10 B), every owner's cells, taken off ones too (a cell at its place is put back).
  const { rowsOf } = await import("../../entities/store");
  const { LISTING_CELL } = await import("./entities/marketListing");
  for (let k = 0; k < ids.length; k += 5000) {
    for (const r of await rowsOf<typeof listingCells.$inferSelect>(LISTING_CELL, businessId, {}, { where: [inList(col, ids.slice(k, k + 5000))] })) onFile.set(`${owner === "listing" ? r.listingId : r.historyId}|${r.kind}|${r.position}`, r);
  }
  const fresh: Array<typeof listingCells.$inferInsert> = [];
  const lengths: Array<{ id: number; row: number; notTyped: number }> = [];
  /** Each cell a file now writes otherwise, as the cells' store takes it (update's patch and what it takes off). */
  const changes: Array<{ id: number; patch: Record<string, unknown>; clear: string[] }> = [];
  const store = await cellStoreOf();
  for (const { id, cells: given } of items) {
    // A blank cell states nothing (rule 2): the row's cells with a value, in their order (writeCells).
    const cells: ReadingCells = { ...given, row: given.row.filter(([h, c]) => h !== "" && c !== "") };
    const ownerKey = owner === "listing" ? { listingId: id } : { historyId: id };
    for (const kind of ["row", "notTyped"] as const) {
      for (let i = 0; i < cells[kind].length; i++) {
        const [heading, cell] = cells[kind][i];
        const was = kind === "notTyped" ? cells.notUnderstood[i] : undefined;
        const now = { heading, cell, fact: was?.fact ?? null, fieldKey: was?.field ?? null, fieldLabel: was?.label ?? null };
        const had = onFile.get(`${id}|${kind}|${i}`);
        if (!had) { fresh.push({ businessId, ...ownerKey, kind, position: i, ...now, removedAt: null }); continue; }
        const same = had.removedAt == null && had.heading === now.heading && had.cell === now.cell && (had.fact ?? null) === now.fact && (had.fieldKey ?? null) === now.fieldKey && (had.fieldLabel ?? null) === now.fieldLabel;
        if (same) continue;
        const patch: Record<string, unknown> = { ...now, ...(had.removedAt != null ? { removedAt: null } : {}) };
        changes.push({ id: had.id, patch, clear: Object.keys(patch).filter((k) => patch[k] === null) });
      }
    }
    lengths.push({ id, row: cells.row.length, notTyped: cells.notTyped.length });
  }
  // EVERY CELL WRITTEN OTHERWISE, THROUGH THE CELLS' STORE, A FEW THOUSAND AT A TIME IN ONE updateMany (fix 3, 10-21; was one
  // update per cell, four statements each): each its own line on the record of changes, as before. A cell given twice is written
  // in turn, as before. The first the store refuses stops the save, as before (the save's one transaction then leaves nothing).
  for (let left = changes; left.length;) {
    const ids = new Set<number>();
    const round: typeof changes = [], later: typeof changes = [];
    for (const x of left) (ids.has(x.id) ? later : (ids.add(x.id), round)).push(x);
    for (let k = 0; k < round.length; k += 5000) {
      const refused = (await store.updateMany(businessId, round.slice(k, k + 5000), { domain: true, op: "import" })).find((w) => !w.ok);
      if (refused && !refused.ok) throw new Error(`a cell of the file's row could not be kept: ${refused.refused}`);
    }
    left = later;
  }
  // EVERY CELL AT A NEW PLACE, THROUGH THE CELLS' STORE (R3, 2.10 B): one createMany, its rows and their lines in batches; the
  // first the store refuses stops the save, as before.
  if (fresh.length) {
    const made = await store.createMany(businessId, fresh.map((f) => ({ input: Object.fromEntries(Object.entries(f).filter(([k, v]) => v != null && k !== "businessId" && k !== "removedAt")) })),
      { matchBy: [owner === "listing" ? "listingId" : "historyId", "kind", "position"], op: "import" });
    const refused = made.find((w) => !w.ok);
    if (refused && !refused.ok) throw new Error(`a cell of the file's row could not be kept: ${refused.refused}`);
  }
  // Every cell no longer there, of either kind, for every owner, marked in one statement per few thousand owners.
  const { sql } = await import("drizzle-orm");
  for (let k = 0; k < lengths.length; k += 5000) {
    const rows = sql.join(lengths.slice(k, k + 5000).map((l) => sql`(${l.id}::int, ${l.row}::int, ${l.notTyped}::int)`), sql`, `);
    await d.execute(sql`update ${listingCells} set "removedAt" = now() from (values ${rows}) as v(owner, rows, typed)
      where ${listingCells.businessId} = ${businessId} and ${col} = v.owner and ${listingCells.removedAt} is null
      and ((${listingCells.kind} = 'row' and ${listingCells.position} >= v.rows) or (${listingCells.kind} = 'notTyped' and ${listingCells.position} >= v.typed))`);
  }
}
