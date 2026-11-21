/**
 * A RECORD'S LIST OF CHILD THINGS, AS ROWS OF THEIR OWN (step 6, 10-19; the owner's rule 14: values are typed columns).
 *
 * A list that used to sit in a JSON column of its parent (a page's key figures, a contact's ties, a note's links) is a child
 * table: one row per item, its parent by a real foreign key, its place in the list (`position`, unique per parent) and a
 * typed column for each of its parts. These are the three ways such a list is written and the one way it is read, so every
 * child table is written the same way:
 *  - `writeChildList`: the whole list as it now is. Each item lands at its place (a row already there takes the new values),
 *    and the places past the new end are marked removed (`removedAt`), never deleted (rule 5).
 *  - `appendChildren`: a list that only grows (a history): the items past what is on file are added; nothing is changed.
 *  - `readChildren`: the items on file, each parent's in its order, the removed left out.
 *  - `nextPosition`: the place after every item a parent has ever had (removed ones too), for an item added on its own
 *    through its contract's store (a contact's tie).
 *
 * Every statement goes through getDb(), so inside inOneTransaction it is the caller's transaction. Never reads words.
 */
import { and, asc, eq, getTableColumns, gte, isNull, sql, type SQL } from "drizzle-orm";
import { inList } from "../inList";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb } from "../db";

/** One child table: its parent column, its business column, its place column and, when items can be taken off, its mark. */
export type ChildTable = {
  table: PgTable;
  parent: PgColumn;
  business: PgColumn;
  position: PgColumn;
  removedAt?: PgColumn;
};

async function db() {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  return d;
}

/** The table's column keys (drizzle's), and each one's name in the database. */
function keysOf(t: ChildTable): Map<string, string> {
  return new Map(Object.entries(getTableColumns(t.table)).map(([k, c]) => [k, (c as PgColumn).name]));
}

/** The table's key for a column. */
function keyOf(t: ChildTable, col: PgColumn): string {
  for (const [k, c] of Object.entries(getTableColumns(t.table))) if (c === col) return k;
  throw new Error(`column ${col.name} is not on its child table`);
}

/**
 * THE WHOLE LIST AS IT NOW IS: item i at place i (its parts by the table's column keys). A row already at a place takes the
 * new values (and is no longer marked removed); the places past the new end are marked removed. A table with no mark may
 * only grow: a shorter list for it throws.
 */
export async function writeChildList(t: ChildTable, businessId: number, parentId: number, items: Array<Record<string, unknown>>): Promise<void> {
  const d = await db();
  const parentKey = keyOf(t, t.parent), businessKey = keyOf(t, t.business), positionKey = keyOf(t, t.position);
  const markKey = t.removedAt ? keyOf(t, t.removedAt) : null;
  const names = keysOf(t);
  if (items.length) {
    const rows = items.map((it, i) => ({ ...it, [parentKey]: parentId, [businessKey]: businessId, [positionKey]: i, ...(markKey ? { [markKey]: null } : {}) }));
    const partKeys = new Set<string>();
    for (const r of rows) for (const k of Object.keys(r)) if (k !== parentKey && k !== positionKey) partKeys.add(k);
    const set: Record<string, SQL> = {};
    partKeys.forEach((k) => { set[k] = sql.raw(`excluded."${names.get(k)}"`); });
    await d.insert(t.table).values(rows as never).onConflictDoUpdate({ target: [t.parent, t.position], set: set as never });
  }
  const past = and(eq(t.parent, parentId), eq(t.business, businessId), gte(t.position, items.length));
  if (t.removedAt) {
    await d.update(t.table).set({ [markKey!]: new Date() } as never).where(and(past, isNull(t.removedAt)));
  } else {
    const [over] = await d.select({ n: sql<number>`count(*)::int` }).from(t.table).where(past);
    if ((over?.n ?? 0) > 0) throw new Error("a list kept without a removal mark cannot be made shorter");
  }
}

/** A LIST THAT ONLY GROWS: item i at place i, added only where the place is still empty; nothing on file changes. */
export async function appendChildren(t: ChildTable, businessId: number, parentId: number, items: Array<Record<string, unknown>>): Promise<void> {
  if (!items.length) return;
  const d = await db();
  const parentKey = keyOf(t, t.parent), businessKey = keyOf(t, t.business), positionKey = keyOf(t, t.position);
  const rows = items.map((it, i) => ({ ...it, [parentKey]: parentId, [businessKey]: businessId, [positionKey]: i }));
  await d.insert(t.table).values(rows as never).onConflictDoNothing({ target: [t.parent, t.position] });
}

/** THE ITEMS ON FILE of these parents, in their order, the removed left out: rows keyed by the table's column keys. */
export async function readChildren<R extends Record<string, unknown>>(t: ChildTable, businessId: number, parentIds: number[]): Promise<R[]> {
  if (!parentIds.length) return [];
  const d = await db();
  const where = and(eq(t.business, businessId), inList(t.parent, parentIds), ...(t.removedAt ? [isNull(t.removedAt)] : []));
  return await d.select().from(t.table).where(where).orderBy(asc(t.parent), asc(t.position)) as unknown as R[];
}

/** The items of each parent, by its id (a parent with none is absent). */
export function byParent<R extends Record<string, unknown>>(rows: R[], parentKey: keyof R): Map<number, R[]> {
  const out = new Map<number, R[]>();
  for (const r of rows) {
    const id = Number(r[parentKey]);
    const list = out.get(id);
    if (list) list.push(r); else out.set(id, [r]);
  }
  return out;
}

/** The place after every item this parent has ever had, removed ones too: where one added on its own goes. */
export async function nextPosition(t: ChildTable, businessId: number, parentId: number): Promise<number> {
  const d = await db();
  const [r] = await d.select({ n: sql<number>`coalesce(max(${t.position}) + 1, 0)::int` }).from(t.table).where(and(eq(t.parent, parentId), eq(t.business, businessId)));
  return r?.n ?? 0;
}

/** ONE ITEM ADDED ON ITS OWN, after every item the parent has ever had; its id. */
export async function addChild(t: ChildTable, businessId: number, parentId: number, item: Record<string, unknown>): Promise<number> {
  const d = await db();
  const parentKey = keyOf(t, t.parent), businessKey = keyOf(t, t.business), positionKey = keyOf(t, t.position);
  const position = await nextPosition(t, businessId, parentId);
  const [made] = await d.insert(t.table).values({ ...item, [parentKey]: parentId, [businessKey]: businessId, [positionKey]: position } as never).returning() as Array<{ id: number }>;
  return made.id;
}

/** THESE ITEMS TAKEN OFF: marked removed with the moment, never deleted (rule 5). */
export async function markChildren(t: ChildTable, businessId: number, ids: number[]): Promise<void> {
  if (!ids.length) return;
  if (!t.removedAt) throw new Error("a list kept without a removal mark cannot lose an item");
  const d = await db();
  const idCol = (getTableColumns(t.table) as Record<string, PgColumn>).id;
  await d.update(t.table).set({ [keyOf(t, t.removedAt)]: new Date() } as never).where(and(eq(t.business, businessId), inList(idCol, ids), isNull(t.removedAt)));
}
