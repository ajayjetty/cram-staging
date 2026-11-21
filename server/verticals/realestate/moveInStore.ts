/**
 * A MOVE-IN OR A UNIT TURN, ON ITS STORE (G3.5 R4, 10-17; entities/moveIn.ts is its contract).
 *
 * Each move-in and each unit turn is a task on his list (its title, its status) and one row in `moveInRecords` keyed to that
 * task, holding every fact in its own typed column: who and where, the days, the deposit as he said it, a lease that fell
 * through, whose lease a turn's next tenant was ticked for. Its checklist is rows of `moveInItems` and its deposit's
 * deductions rows of `moveInDeductions`, each in its order; one taken off is marked, never deleted (rule 5). Nothing here is
 * read back from JSON on the task, and nothing is written there.
 *
 * Every write goes through the three stores (MOVE_IN_STORE, MOVE_IN_ITEM_STORE, MOVE_IN_DEDUCTION_STORE): checked against
 * the contract, scoped to the business, one transaction with its lines on the record of changes, and the record's version
 * as the guard. The task is made with createTask in the same transaction as the record. A read that fails throws: it is
 * never "none".
 */
import { createTask, tasksByIds } from "../../taskStore";
import { inOneTransaction } from "../../tenant";
import { RefusedWrite } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { nullsStated } from "../../entities/stated";

/** One item of a checklist. `id` and `position` are its row's own (bookkeeping), carried so a write knows the row. */
export type MoveInItem = { name: string; done: boolean; doneOn?: string; note?: string; /** The repair this item became, on a unit turn (New feature 73). */ repairId?: number; id?: number; position?: number };
/** One deduction from a turn's deposit; `id` and `position` are its row's own. */
export type Deduction = { amount: number; why: string; id?: number; position?: number };
/** The deposit accounting, each part as Claude typed it: the figures in dollars (numbers, g11), `returnBy` a day. */
export type Deposit = { held?: number; deductions?: Deduction[]; returnBy?: string; returned?: number; /** He said there was no deposit (Improvement 59). */ none?: boolean;
  /** The return-by day on file when he said there was no deposit: kept, marked as no longer in force (no deposit, no return-by). */ returnByBefore?: string };
/**
 * A move-in. A unit turn (New feature 54) is the same record with `turn` set, and `moveInOn` the day the unit must be ready.
 * A turn that is a MOVE-OUT (New feature 73, moveOut.ts) also names who is leaving (`tenant`, `tenancyId`), the day the
 * notice came, the day they are out, and the deposit accounting as he said it.
 */
export type MoveIn = {
  tenant: string; unit?: string; propertyId: number; propertyLabel: string; moveInOn?: string; items: MoveInItem[]; turn?: boolean;
  tenancyId?: number; noticeOn?: string; moveOutOn?: string; deposit?: Deposit;
  /** How exact each day was said (0218; 2.11a): day, month, season, quarter, half, third or year; none is a day. */
  moveInOnPrecision?: string; noticeOnPrecision?: string; moveOutOnPrecision?: string;
  /** The lease fell through before it started (Bug 233): the day this move-in was closed for that. It takes no more marks. */
  fellThrough?: string;
  /** On a turn: whose lease its "next tenant confirmed" was ticked for (Bug 303), when one lease was waiting for the unit. */
  nextFor?: { tenancyId: number; tenant: string };
};
/** A move-in or a unit turn as read: its task's id and whether the task is done, its record's id and version (the guard), and when it was last written. */
export type KeptMoveIn = MoveIn & { taskId: number; closed: boolean; recordId: number; version: number; updatedAt: Date | null };

const stores = async () => {
  const e = await import("./entities");
  return { rec: e.MOVE_IN_STORE, item: e.MOVE_IN_ITEM_STORE, ded: e.MOVE_IN_DEDUCTION_STORE };
};

/** A search the contract refused, in his words (a filter of the wrong type). */
export class RefusedSearch extends Error {
  constructor(readonly words: string) { super(words); this.name = "RefusedSearch"; }
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const when = (v: unknown): Date | null => (v instanceof Date ? v : typeof v === "string" && v ? new Date(v) : null);

/** A record's facts and its lists, in the shape every reader takes. Pure. */
export function moveInOf(p: Projection, items: Projection[], deductions: Projection[]): MoveIn {
  const f = p.facts;
  const its: MoveInItem[] = items.map((i) => ({
    name: String(i.facts.name ?? ""), done: i.facts.done === true,
    ...(str(i.facts.doneOn) ? { doneOn: str(i.facts.doneOn) } : {}), ...(str(i.facts.note) ? { note: str(i.facts.note) } : {}),
    ...(num(i.facts.repairId) != null ? { repairId: num(i.facts.repairId) } : {}),
    id: i.id, position: Number(i.facts.position ?? 0), // rule4-ok: a row's place in its list, bookkeeping for order
  }));
  const deds: Deduction[] = deductions.map((d) => ({ amount: Number(d.facts.amount), why: String(d.facts.why ?? ""), id: d.id,
    position: Number(d.facts.position ?? 0) })); // rule4-ok: a row's place in its list, bookkeeping for order
  const deposit: Deposit = {
    ...(num(f.depositHeld) != null ? { held: num(f.depositHeld) } : {}),
    ...(deds.length ? { deductions: deds } : {}),
    ...(str(f.depositReturnBy) ? { returnBy: str(f.depositReturnBy) } : {}),
    ...(num(f.depositReturned) != null ? { returned: num(f.depositReturned) } : {}),
    ...(f.depositNone === true ? { none: true } : {}),
    ...(str(f.depositReturnByBefore) ? { returnByBefore: str(f.depositReturnByBefore) } : {}),
  };
  return {
    tenant: str(f.tenant) ?? "",
    ...(str(f.unit) ? { unit: str(f.unit) } : {}),
    propertyId: Number(f.propertyId), propertyLabel: String(f.propertyLabel ?? ""),
    ...(str(f.moveInOn) ? { moveInOn: str(f.moveInOn) } : {}),
    items: its,
    ...(f.turn === true ? { turn: true } : {}),
    ...(num(f.tenancyId) != null ? { tenancyId: num(f.tenancyId) } : {}),
    ...(str(f.noticeOn) ? { noticeOn: str(f.noticeOn) } : {}),
    ...(str(f.moveOutOn) ? { moveOutOn: str(f.moveOutOn) } : {}),
    ...(str(f.moveInOnPrecision) ? { moveInOnPrecision: str(f.moveInOnPrecision) } : {}),
    ...(str(f.noticeOnPrecision) ? { noticeOnPrecision: str(f.noticeOnPrecision) } : {}),
    ...(str(f.moveOutOnPrecision) ? { moveOutOnPrecision: str(f.moveOutOnPrecision) } : {}),
    ...(Object.keys(deposit).length ? { deposit } : {}),
    ...(str(f.fellThroughOn) ? { fellThrough: str(f.fellThroughOn) } : {}),
    ...(num(f.nextForTenancyId) != null ? { nextFor: { tenancyId: num(f.nextForTenancyId)!, tenant: str(f.nextForTenant) ?? "" } } : {}),
  };
}

/** The record's own facts of a move-in, by the contract's names; a fact not there is null (a write of it clears it). Pure. */
export function recordFactsOf(m: MoveIn): Record<string, unknown> {
  const d = m.deposit;
  return {
    tenant: m.tenant?.trim() ? m.tenant.trim() : null,
    tenancyId: m.tenancyId ?? null,
    unit: m.unit?.trim() ? m.unit.trim() : null,
    moveInOn: m.moveInOn ?? null, noticeOn: m.noticeOn ?? null, moveOutOn: m.moveOutOn ?? null,
    moveInOnPrecision: m.moveInOnPrecision ?? null, noticeOnPrecision: m.noticeOnPrecision ?? null, moveOutOnPrecision: m.moveOutOnPrecision ?? null,
    depositHeld: d?.held ?? null, depositNone: d?.none === true ? true : null, depositReturnBy: d?.returnBy ?? null,
    depositReturned: d?.returned ?? null, depositReturnByBefore: d?.returnByBefore ?? null,
    fellThroughOn: m.fellThrough ?? null,
    nextForTenancyId: m.nextFor?.tenancyId ?? null, nextForTenant: m.nextFor?.tenant?.trim() ? m.nextFor.tenant.trim() : null,
  };
}

const given = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
const itemFacts = (i: MoveInItem) => ({ done: i.done === true, doneOn: i.doneOn ?? null, note: i.note?.trim() ? i.note : null, repairId: i.repairId ?? null });

/**
 * The move-ins and unit turns of a business, with their task's status: every one, or those a filter of the contract's own
 * search finds (`orMissing`: one with none of a filtered fact is kept, to be named). A task taken off his list or merged
 * into another is on no list, and neither is its checklist. Open ones first as the tasks come (newest task first). Throws
 * when they cannot be read, or when a filter is refused (RefusedSearch).
 */
export async function moveInsOf(businessId: number, filter: Record<string, unknown> = {}, opts: { orMissing?: boolean } = {}): Promise<Array<KeptMoveIn & { facts: Record<string, unknown> }>> {
  const s = await stores();
  const found = await s.rec.find(businessId, filter, opts);
  if (!Array.isArray(found)) throw new RefusedSearch(found.refused);
  if (!found.length) return [];
  const ids = found.map((p) => p.id);
  const items = await s.item.find(businessId, { moveInId: ids });
  const deds = await s.ded.find(businessId, { moveInId: ids });
  if (!Array.isArray(items)) throw new RefusedSearch(items.refused);
  if (!Array.isArray(deds)) throw new RefusedSearch(deds.refused);
  const live = (p: Projection) => p.facts.removedAt == null;
  const inOrder = (a: Projection, b: Projection) => Number(a.facts.position ?? 0) - Number(b.facts.position ?? 0) || a.id - b.id; // rule4-ok: a row's place in its list, bookkeeping for order
  const tasks = new Map((await tasksByIds(businessId, found.map((p) => Number(p.facts.taskId)))).filter((t) => !t.removedAt && t.status !== "merged").map((t) => [t.id, t] as const));
  const out = found.filter((p) => tasks.has(Number(p.facts.taskId))).map((p) => {
    const t = tasks.get(Number(p.facts.taskId))!;
    const m = moveInOf(p, items.filter((i) => live(i) && i.facts.moveInId === p.id).sort(inOrder), deds.filter((d) => live(d) && d.facts.moveInId === p.id).sort(inOrder));
    return { ...m, taskId: t.id, closed: t.status === "done", recordId: p.id, version: Number(p.bookkeeping.version ?? 0), updatedAt: when(p.bookkeeping.updatedAt), facts: p.facts, createdAtMs: when(t.createdAt)?.getTime() ?? 0 }; // rule4-ok: a record's own version counter, bookkeeping not a value
  });
  out.sort((a, b) => b.createdAtMs - a.createdAtMs || b.taskId - a.taskId);
  return out.map(({ createdAtMs: _c, ...m }) => m);
}

/**
 * A NEW MOVE-IN OR UNIT TURN: the task on his list (createTask: its kind, the building and the lease it is about, typed)
 * and the record with its checklist, written together through their stores: all or none. Returns what was made, as read.
 * A refusal of a contract is thrown (RefusedWrite), and nothing is written.
 */
export async function createMoveIn(businessId: number, task: { title: string; description: string; /** The lease the task is about, when it is not the record's own (a move-in's new lease). */ tenancyId?: number }, m: MoveIn, ctx: { op?: string; said?: string } = {}): Promise<KeptMoveIn> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const t = await createTask(businessId, {
      title: task.title.slice(0, 512), description: task.description, status: "pending",
      recordKind: m.turn ? "unitTurn" : "moveIn", propertyId: m.propertyId, ...((task.tenancyId ?? m.tenancyId) != null ? { tenancyId: task.tenancyId ?? m.tenancyId } : {}),
    } as never, { said: ctx.said });
    const w = await s.rec.create(businessId, given({ taskId: t.id, turn: m.turn === true, propertyId: m.propertyId, propertyLabel: m.propertyLabel, ...recordFactsOf(m) }), { op: ctx.op ?? "opened", said: ctx.said });
    if (!w.ok) throw new RefusedWrite(w.refused);
    const items: MoveInItem[] = [];
    for (let position = 0; position < m.items.length; position++) {
      const i = m.items[position];
      const iw = await s.item.create(businessId, given({ moveInId: w.id, position, name: i.name, ...itemFacts(i) }), { op: ctx.op ?? "opened" });
      if (!iw.ok) throw new RefusedWrite(iw.refused);
      items.push({ ...i, id: iw.id, position });
    }
    const deductions: Deduction[] = [];
    const given0 = m.deposit?.deductions ?? [];
    for (let position = 0; position < given0.length; position++) {
      const d = given0[position];
      const dw = await s.ded.create(businessId, { moveInId: w.id, position, amount: d.amount, why: d.why }, { op: ctx.op ?? "opened" });
      if (!dw.ok) throw new RefusedWrite(dw.refused);
      deductions.push({ ...d, id: dw.id, position });
    }
    const version = Number(w.after.bookkeeping.version ?? 0); // rule4-ok: a record's own version counter, bookkeeping not a value
    return { ...m, items, ...(m.deposit ? { deposit: { ...m.deposit, ...(deductions.length ? { deductions } : {}) } } : {}), taskId: t.id, closed: false, recordId: w.id, version, updatedAt: when(w.after.bookkeeping.updatedAt) };
  });
}

/**
 * A list's rows written as the list now stands: a row changed is updated (only what moved, logged), a new one made after the
 * last, one no longer on it marked taken off (never deleted). Each through its own store, in the caller's transaction.
 */
async function writeList<T extends { id?: number; position?: number }>(
  businessId: number, recordId: number, was: T[], now: T[],
  store: { create: (b: number, i: Record<string, unknown>, c?: { op?: string; said?: string }) => Promise<{ ok: boolean; refused?: string; id?: number }>; update: (b: number, id: number, p: Record<string, unknown>, c?: { op?: string; said?: string; domain?: boolean; clear?: readonly string[] }) => Promise<{ ok: boolean; refused?: string }> },
  factsOf: (x: T) => Record<string, unknown>, newFacts: (x: T) => Record<string, unknown>, ctx: { op: string; said?: string },
): Promise<void> {
  const keep = new Set(now.map((x) => x.id).filter((x): x is number => x != null));
  const before = new Map(was.filter((x) => x.id != null).map((x) => [x.id!, x] as const));
  let next = Math.max(-1, ...was.map((x) => x.position ?? -1), ...now.map((x) => x.position ?? -1)) + 1; // rule4-ok: the next free place in a list, bookkeeping for order
  for (const x of now) {
    if (x.id != null && before.has(x.id)) {
      const a = factsOf(before.get(x.id)!), b = factsOf(x);
      const patch = Object.fromEntries(Object.entries(b).filter(([k, v]) => (a[k] ?? null) !== (v ?? null)));
      if (!Object.keys(patch).length) continue;
      const w = await store.update(businessId, x.id, patch, { op: ctx.op, said: ctx.said, domain: true, clear: nullsStated(patch) });
      if (!w.ok) throw new RefusedWrite(w.refused ?? "Nothing was changed.");
      continue;
    }
    const w = await store.create(businessId, given({ moveInId: recordId, position: next, ...newFacts(x) }), { op: ctx.op, said: ctx.said });
    if (!w.ok) throw new RefusedWrite(w.refused ?? "Nothing was changed.");
    x.id = w.id; x.position = next; next++;
  }
  for (const [id] of Array.from(before.entries())) {
    if (keep.has(id)) continue;
    const w = await store.update(businessId, id, { removedAt: new Date().toISOString() }, { op: ctx.op, said: ctx.said, domain: true });
    if (!w.ok) throw new RefusedWrite(w.refused ?? "Nothing was changed.");
  }
}

/**
 * A MOVE-IN'S OR A TURN'S FACTS WRITTEN BACK, AS ONE CHANGE: the record's facts (only those that moved, logged), its checklist
 * and its deposit's deductions as they now stand, only if the record is still at the version read (`was`). False when
 * another write came first: nothing is written (null), and the caller reads again. Written, it is handed back as it now
 * stands (its new version, its new rows' ids). A refusal of a contract is thrown (RefusedWrite), and nothing is written.
 */
export async function saveMoveIn(businessId: number, was: KeptMoveIn, next: MoveIn, ctx: { op: string; said?: string }): Promise<KeptMoveIn | null> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const w = await s.rec.update(businessId, was.recordId, recordFactsOf(next), { clear: nullsStated(recordFactsOf(next)), domain: true, expectVersion: was.version, op: ctx.op, said: ctx.said });
    if (!w.ok) {
      if (w.stale) return null;
      throw new RefusedWrite(w.refused);
    }
    await writeList(businessId, was.recordId, was.items, next.items, s.item as never, itemFacts, (i: MoveInItem) => ({ name: i.name, ...itemFacts(i) }), ctx);
    const deds = (d?: Deposit) => d?.deductions ?? [];
    await writeList(businessId, was.recordId, deds(was.deposit), deds(next.deposit), s.ded as never, (d: Deduction) => ({ amount: d.amount }), (d: Deduction) => ({ amount: d.amount, why: d.why }), ctx);
    const { taskId, closed, recordId } = was;
    return { ...next, taskId, closed, recordId, version: Number(w.after.bookkeeping.version ?? was.version + 1), updatedAt: when(w.after.bookkeeping.updatedAt) };
  });
}
