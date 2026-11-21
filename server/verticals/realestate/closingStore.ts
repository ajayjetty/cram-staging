/**
 * A CLOSING, ON ITS STORES (G3.5 R3, 10-17; entities/closing.ts is its contract).
 *
 * Each closing is a task on his list (its title, its summary, its status) and one row of `closingRecords` keyed to that
 * task, its steps rows of `closingSteps` in their order, and the files filed on a step rows of `closingStepFiles`. Every
 * fact is a typed column; nothing is read from or written to the task's JSON. A closing is FOUND by its row, never by its
 * task's title.
 *
 * Every write goes through the stores: checked against the contract, scoped to the business, one transaction with its
 * lines on the record of changes, the closing's version the guard (a write made on what was read before another write is
 * refused, `stale`, and nothing is written). A read that fails throws: it is never "none".
 */
import { sameValue } from "../../../shared/sameValue";
import { RefusedWrite, type Written } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { inOneTransaction } from "../../tenant";
import type { ClosingKind, WaitsOn } from "./entities/closing";
import { nullsStated } from "../../entities/stated";
import type { SQL } from "drizzle-orm";

/** A file filed on a step: his upload's #id, its name then, the day it came. */
export type StepFile = { id: number; name: string; on: string };
/** A step as the closing's readers take it; `rowId` is its row (bookkeeping, never said). */
export type StepRow = {
  rowId?: number;
  name: string; done: boolean; doneOn?: string; dueOn?: string; waitsOn?: WaitsOn; who?: string; /** Who, by their contact's #id (RC1). */ whoContactId?: number; note?: string;
  files?: StepFile[];
};
/** A closing as read: its row, its version, its facts and its live steps in order. */
export type ClosingRecord = {
  recordId: number; version: number; taskId: number; dealId: number; dealTitle: string; kind: ClosingKind;
  endedOn?: string; endedWhy?: string; steps: StepRow[];
};

const stores = async () => {
  const s = await import("./entities");
  return { closing: s.CLOSING_STORE, step: s.CLOSING_STEP_STORE, file: s.CLOSING_STEP_FILE_STORE };
};

const posOf = (p: Projection) => Number(/* rule4-ok: a sort key only, never said or stored */ p.bookkeeping.position ?? 0);
/** A step's file's place: a fact its door keeps (CLOSING_STEP_FILE keptByDoors). */
const filePosOf = (p: Projection) => Number(/* rule4-ok: a sort key only, never said or stored */ p.facts.position ?? 0);
const opt = <T>(v: unknown): T | undefined => (v === null || v === undefined ? undefined : (v as T));
const live = (p: Projection) => p.facts.removedAt == null;

/** The rows a store's search found, or its refusal thrown (a filter of the wrong type is our own error here). */
async function found(p: Promise<Projection[] | { refused: string }>): Promise<Projection[]> {
  const r = await p;
  if (!Array.isArray(r)) throw new Error(r.refused);
  return r;
}

/**
 * Every closing of the business, each with its live steps in order and each step's files; only those matching the
 * closing contract's `filter` (and the caller's own conditions on its table, `where`: one closing by its #id) when given.
 * Throws when it cannot be read.
 */
export async function closingRecords(businessId: number, filter: Record<string, unknown> = {}, opts: { where?: SQL[] } = {}): Promise<ClosingRecord[]> {
  const s = await stores();
  const records = await found(s.closing.find(businessId, filter, opts));
  if (!records.length) return [];
  const steps = (await found(s.step.find(businessId, { closingId: records.map((r) => r.id) }))).filter(live);
  const files = steps.length ? (await found(s.file.find(businessId, { stepId: steps.map((x) => x.id) }))).filter(live) : [];
  const filesOf = new Map<number, Projection[]>();
  for (const f of files) filesOf.set(Number(f.facts.stepId), [...(filesOf.get(Number(f.facts.stepId)) ?? []), f]);
  const stepsOf = new Map<number, Projection[]>();
  for (const x of steps) stepsOf.set(Number(x.facts.closingId), [...(stepsOf.get(Number(x.facts.closingId)) ?? []), x]);
  return records.map((r) => {
    const f = r.facts;
    return {
      recordId: r.id, version: Number(/* rule4-ok: the record's own version for its write check, never said */ r.bookkeeping.version ?? 0), taskId: Number(f.taskId), dealId: Number(f.dealId), dealTitle: String(f.dealTitle ?? ""),
      kind: f.kind as ClosingKind, endedOn: opt<string>(f.endedOn), endedWhy: opt<string>(f.endedWhy),
      steps: (stepsOf.get(r.id) ?? []).sort((a, b) => posOf(a) - posOf(b) || a.id - b.id).map((x) => stepOf(x, filesOf.get(x.id) ?? [])),
    };
  });
}

/** One step from its row and its files' rows. Pure. */
function stepOf(x: Projection, files: Projection[]): StepRow {
  const f = x.facts;
  const out: StepRow = { rowId: x.id, name: String(f.name ?? ""), done: f.done === true };
  if (f.doneOn) out.doneOn = String(f.doneOn);
  if (f.dueOn) out.dueOn = String(f.dueOn);
  if (f.waitsOn) out.waitsOn = f.waitsOn as WaitsOn;
  if (f.who) out.who = String(f.who);
  if (typeof f.whoContactId === "number") out.whoContactId = f.whoContactId;
  if (f.note) out.note = String(f.note);
  if (files.length) out.files = files.sort((a, b) => filePosOf(a) - filePosOf(b) || a.id - b.id).map((p) => ({ id: Number(p.facts.fileId), name: String(p.facts.fileName ?? ""), on: String(p.facts.receivedOn ?? "") }));
  return out;
}

/** A refusal from a store, thrown so the transaction leaves nothing. */
const must = (w: Written): Extract<Written, { ok: true }> => {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w;
};

/** A step's facts as its store takes them (none is null, so a value taken off is cleared). Pure. */
const stepFacts = (st: StepRow) => ({
  done: st.done, doneOn: st.done ? st.doneOn ?? null : null, dueOn: st.dueOn ?? null, waitsOn: st.waitsOn ?? null, who: st.who ?? null, whoContactId: st.whoContactId ?? null, note: st.note ?? null,
});

/** The step's files written: each new one made, a name or day changed written, one no longer there marked taken off. */
async function writeFiles(businessId: number, stepId: number, was: StepFile[], now: StepFile[], op: string): Promise<void> {
  const s = await stores();
  const rows = (await found(s.file.find(businessId, { stepId: [stepId] }))).filter(live);
  let next = rows.reduce((m, r) => Math.max(m, filePosOf(r)), 0);
  for (const f of now) {
    const row = rows.find((r) => Number(r.facts.fileId) === f.id);
    if (!row) { must(await s.file.create(businessId, { stepId, fileId: f.id, fileName: f.name, receivedOn: f.on }, { op, columns: { position: ++next } })); continue; }
    if (row.facts.fileName !== f.name || row.facts.receivedOn !== f.on) must(await s.file.update(businessId, row.id, { fileName: f.name, receivedOn: f.on }, { domain: true, op }));
  }
  for (const r of rows) if (!now.some((f) => f.id === Number(r.facts.fileId)) && was.some((f) => f.id === Number(r.facts.fileId))) {
    must(await s.file.update(businessId, r.id, { removedAt: new Date().toISOString() }, { domain: true, op }));
  }
}

/**
 * A NEW CLOSING, ITS STEPS AND FILES, WITH ITS TASK (the task made by `makeTask` in the same transaction): all or none.
 * Returns the task's id and the closing's row id. A refusal of a contract is thrown (RefusedWrite) and nothing is written.
 */
export async function insertClosing(businessId: number, makeTask: () => Promise<number>, c: { dealId: number; dealTitle: string; kind: ClosingKind; steps: StepRow[] }, op = "start"): Promise<{ taskId: number; recordId: number }> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const taskId = await makeTask();
    const rec = must(await s.closing.create(businessId, { taskId, dealId: c.dealId, dealTitle: c.dealTitle, kind: c.kind }, { op }));
    let pos = 0;
    for (const st of c.steps) {
      const facts = Object.fromEntries(Object.entries({ closingId: rec.id, name: st.name, ...stepFacts(st) }).filter(([, v]) => v !== null));
      const made = must(await s.step.create(businessId, facts, { op, columns: { position: ++pos } }));
      st.rowId = made.id;
      if (st.files?.length) await writeFiles(businessId, made.id, [], st.files, op);
    }
    return { taskId, recordId: rec.id };
  });
}

/**
 * A CLOSING WRITTEN BACK AS ONE CHANGE, ONLY IF IT IS STILL AT THE VERSION READ: its own facts that moved (the day it was
 * ended and why, its deal and the deal's title), each step that moved (done, the days, who it waits on, the notes), each
 * step added (in order, after the others), each step dropped (marked, never deleted) and each step's files. `stale`: another
 * write came first and nothing is written; the caller reads again. Inside the caller's transaction when it has one (the
 * task's writes go with it).
 */
export async function saveClosing(businessId: number, was: ClosingRecord, next: { steps: StepRow[]; endedOn?: string; endedWhy?: string; dealId?: number; dealTitle?: string }, ctx: { op: string; said?: string }): Promise<{ ok: true } | { ok: false; stale: true }> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const patch: Record<string, unknown> = {};
    if ((next.endedOn ?? null) !== (was.endedOn ?? null)) patch.endedOn = next.endedOn ?? null;
    if ((next.endedWhy ?? null) !== (was.endedWhy ?? null)) patch.endedWhy = next.endedWhy ?? null;
    if (next.dealId != null && next.dealId !== was.dealId) patch.dealId = next.dealId;
    if (next.dealTitle != null && next.dealTitle !== was.dealTitle) patch.dealTitle = next.dealTitle;
    const head = await s.closing.update(businessId, was.recordId, patch, { clear: nullsStated(patch), domain: true, expectVersion: was.version, op: ctx.op, said: ctx.said });
    if (!head.ok) {
      if (head.stale) return { ok: false as const, stale: true as const };
      throw new RefusedWrite(head.refused);
    }
    const before = new Map(was.steps.filter((x) => x.rowId != null).map((x) => [x.rowId!, x] as const));
    // A step added goes after every step the closing has had (a dropped one keeps its place).
    let pos = (await found(s.step.find(businessId, { closingId: [was.recordId] }))).reduce((m, r) => Math.max(m, posOf(r)), 0);
    for (const st of next.steps) {
      if (st.rowId != null && before.has(st.rowId)) {
        const old = stepFacts(before.get(st.rowId)!), now = stepFacts(st);
        const moved = Object.fromEntries(Object.entries(now).filter(([k, v]) => old[k as keyof typeof old] !== v));
        if (Object.keys(moved).length) must(await s.step.update(businessId, st.rowId, moved, { domain: true, op: ctx.op, said: ctx.said, clear: nullsStated(moved) }));
        const a = before.get(st.rowId)!.files ?? [], b = st.files ?? [];
        if (!sameValue(a, b)) await writeFiles(businessId, st.rowId, a, b, ctx.op);
        continue;
      }
      const facts = Object.fromEntries(Object.entries({ closingId: was.recordId, name: st.name, ...stepFacts(st) }).filter(([, v]) => v !== null));
      const made = must(await s.step.create(businessId, facts, { op: ctx.op, said: ctx.said, columns: { position: ++pos } }));
      st.rowId = made.id;
      if (st.files?.length) await writeFiles(businessId, made.id, [], st.files, ctx.op);
    }
    const kept = new Set(next.steps.map((x) => x.rowId).filter((x): x is number => x != null));
    for (const id of Array.from(before.keys())) if (!kept.has(id)) must(await s.step.update(businessId, id, { removedAt: new Date().toISOString() }, { domain: true, op: ctx.op, said: ctx.said }));
    return { ok: true as const };
  });
}
