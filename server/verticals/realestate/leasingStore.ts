/**
 * A VACANCY BEING LEASED, ON ITS STORES (G3.5 R2, 10-17; entities/leasing.ts are its contracts).
 *
 * Each vacancy is a task on his list (its title; done while someone on it is signed) and one row in `leasingRecords` keyed
 * to that task, with its prospects, their notes and their showings each in rows of their own, every fact in its own typed
 * column. A vacancy is read whole here, in the shape every reader has always taken (leasing.ts OpenLeasing), and written
 * back whole by saveVacancy: only what moved is written, each change on the record of changes, the vacancy's version the
 * guard (a write made on what was read before another write is refused, nothing written), in one transaction with the
 * task's own status. Nothing here is read from or written to the task's JSON.
 *
 * The messages held for a prospect (a showing's confirmation, a follow-up, a "no longer available") are tied to the
 * prospect by the task's own typed columns (madeFromKind "leasingProspect", madeFromId the prospect's #id); a "no longer
 * available" is the task's record kind vacancyNotice. Found by those, never by a title or a line of words.
 *
 * A read that fails throws: it is never "no vacancies".
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { tasks } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { inOneTransaction } from "../../tenant";
import { RefusedWrite, type Written } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { completeTask, createTask, reopenTask, tasksByIds, writeTask } from "../../taskStore";
import type { Leasing, OpenLeasing, Prospect, Showing, Stage, ShowingState } from "./leasingRules";
import { nullsStated } from "../../entities/stated";

/** The kind of record a held message for a prospect is tied to (the task's madeFromKind). */
export const PROSPECT_TIE = "leasingProspect";

const stores = async () => await import("./entities");

/** A store's search as rows; a refusal (a filter of the wrong type) thrown in its words. */
async function rowsOf(found: Promise<Projection[] | { refused: string }>): Promise<Projection[]> {
  const r = await found;
  if (!Array.isArray(r)) throw new RefusedWrite(r.refused);
  return r;
}

/** A write that must land: its refusal (stale, missing, of the wrong type) thrown in its words, the transaction rolled back. */
function landed(w: Written): Extract<Written, { ok: true }> {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w;
}

const pos = (p: Projection): number => Number(/* rule4-ok: a sort key only, never said or stored */ p.bookkeeping.position ?? 0);
/** A note's place: a fact its door keeps (LEASING_PROSPECT_NOTE keptByDoors). */
const notePos = (p: Projection): number => Number(/* rule4-ok: a sort key only, never said or stored */ p.facts.position ?? 0);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

/** One showing as its readers take it, from its row. Pure. */
function showingOf(p: Projection): Showing {
  const f = p.facts;
  return {
    id: pos(p), at: String(f.at), minutes: Number(f.minutes), status: f.status as ShowingState,
    ...(str(f.access) ? { access: str(f.access) } : {}), ...(str(f.feedback) ? { feedback: str(f.feedback) } : {}),
    ...(num(f.appointmentId) ? { appointmentId: num(f.appointmentId) } : {}), ...(num(f.holdTaskId) ? { holdTaskId: num(f.holdTaskId) } : {}),
    ...(str(f.releasedOn) ? { releasedOn: str(f.releasedOn) } : {}),
    rowId: p.id,
  };
}

/**
 * THE PROSPECT'S OWN FACTS, BY THE CONTRACT'S NAMES (rule 1: the reader and the writer of a prospect are the contract's
 * fields, never a hand map of them, so a fact added to the prospect is read and written back the day it is added): every
 * field of the prospect's contract but its vacancy (the parent it is read under) and the release a signing made (kept
 * nested on the prospect, below). Pure.
 */
const RELEASE = ["releasedBySignerId", "releasedStage", "releasedLostWhy", "releasedNextStep", "releasedNextStepOn"];
const ownNames = (fields: Record<string, unknown>): string[] => Object.keys(fields).filter((n) => n !== "leasingRecordId" && RELEASE.indexOf(n) < 0);
const isValue = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && !v.trim());

/** One prospect as its readers take it, from its rows. `numberOf`: a prospect's number on the vacancy by its row's #id. Pure. */
function prospectOf(p: Projection, notes: Projection[], showings: Projection[], numberOf: (rowId: number) => number | undefined, fields: Record<string, unknown>): Prospect {
  const f = p.facts;
  const signer = num(f.releasedBySignerId) != null ? numberOf(num(f.releasedBySignerId)!) : undefined;
  return {
    // Every fact of the prospect on file, by its own name (a value only: none is no key).
    ...Object.fromEntries(ownNames(fields).filter((n) => isValue(f[n])).map((n) => [n, f[n]])),
    id: pos(p), name: String(f.name),
    stage: f.stage as Stage,
    addedOn: String(f.addedOn), lastTouchOn: String(f.lastTouchOn),
    notes: [...notes].sort((a, b) => notePos(a) - notePos(b)).map((n) => ({ on: String(n.facts.on), text: String(n.facts.text) })),
    showings: [...showings].sort((a, b) => pos(a) - pos(b)).map(showingOf),
    ...(f.releasedStage && signer != null ? {
      releasedBy: {
        signerId: signer, stage: f.releasedStage as Stage,
        ...(str(f.releasedLostWhy) ? { lostWhy: str(f.releasedLostWhy) } : {}), ...(str(f.releasedNextStep) ? { nextStep: str(f.releasedNextStep) } : {}),
        ...(str(f.releasedNextStepOn) ? { nextStepOn: str(f.releasedNextStepOn) } : {}),
      },
    } : {}),
    rowId: p.id,
  };
}

/** Rows grouped by one of their facts (a parent's #id). Pure. */
function byFact(rows: Projection[], fact: string): Map<number, Projection[]> {
  const out = new Map<number, Projection[]>();
  for (const r of rows) {
    const k = Number(r.facts[fact]);
    out.set(k, [...(out.get(k) ?? []), r]);
  }
  return out;
}

/**
 * EVERY VACANCY OF THE BUSINESS (or those on the tasks given), read whole from its rows, newest first; a vacancy whose
 * task was taken off his list is on none. `closed`: its task is done. Throws when it cannot be read.
 */
export async function readVacancies(businessId: number, only: { taskIds?: number[] } = {}): Promise<OpenLeasing[]> {
  if (only.taskIds && !only.taskIds.length) return [];
  const S = await stores();
  const recs = await rowsOf(S.LEASING_STORE.find(businessId, only.taskIds ? { taskId: only.taskIds } : {}));
  if (!recs.length) return [];
  const taskRows = new Map((await tasksByIds(businessId, recs.map((r) => Number(r.facts.taskId)))).filter((t) => !t.removedAt).map((t) => [t.id, t] as const));
  const live = recs.filter((r) => taskRows.has(Number(r.facts.taskId)));
  if (!live.length) return [];
  const prospects = await rowsOf(S.LEASING_PROSPECT_STORE.find(businessId, { leasingRecordId: live.map((r) => r.id) }));
  const prospectIds = prospects.map((p) => p.id);
  const [notes, showings] = prospectIds.length
    ? await Promise.all([rowsOf(S.LEASING_PROSPECT_NOTE_STORE.find(businessId, { prospectId: prospectIds })), rowsOf(S.LEASING_SHOWING_STORE.find(businessId, { prospectId: prospectIds }))])
    : [[], []];
  const onRecord = byFact(prospects, "leasingRecordId");
  const notesOf = byFact(notes, "prospectId");
  const showingsOf = byFact(showings, "prospectId");
  const numberOf = new Map(prospects.map((p) => [p.id, pos(p)] as const));
  return live.map((r) => {
    const task = taskRows.get(Number(r.facts.taskId))!;
    const mine = [...(onRecord.get(r.id) ?? [])].sort((a, b) => pos(a) - pos(b));
    return {
      propertyId: Number(r.facts.propertyId), propertyLabel: String(r.facts.propertyLabel), unit: str(r.facts.unit) ?? "",
      prospects: mine.map((p) => prospectOf(p, notesOf.get(p.id) ?? [], showingsOf.get(p.id) ?? [], (id) => numberOf.get(id), S.LEASING_PROSPECT_STORE.contract.fields)),
      taskId: task.id, closed: task.status === "done", recordId: r.id, version: Number(/* rule4-ok: the record's own version for its write check, never said */ r.bookkeeping.version ?? 0),
    };
  });
}

/**
 * A VACANCY OPENED: the task on his list (with its building, typed) and the vacancy's row, written together through their
 * stores, both or neither. Returns the vacancy as read, with nobody on it. A refusal of a contract is thrown (RefusedWrite).
 */
export async function createVacancy(businessId: number, fresh: Leasing, task: { title: string; description: string }): Promise<OpenLeasing> {
  return inOneTransaction(businessId, async () => {
    const S = await stores();
    const t = await createTask(businessId, { title: task.title, description: task.description, status: "pending", recordKind: "leasing", propertyId: fresh.propertyId }, { op: "open_vacancy" });
    const w = landed(await S.LEASING_STORE.create(businessId, {
      taskId: t.id, propertyId: fresh.propertyId, propertyLabel: fresh.propertyLabel, ...(fresh.unit.trim() ? { unit: fresh.unit } : {}),
    }, { op: "open_vacancy" }));
    return { ...fresh, prospects: [], taskId: t.id, closed: false, recordId: w.id, version: 0 };
  });
}

/** None for a value not kept (an empty text is none). Pure. */
const orNull = <T>(v: T | undefined | null): T | null => (v === undefined || v === null || (typeof v === "string" && !v.trim()) ? null : v);

/**
 * A prospect's facts as its store takes them, by the contract's own names (ownNames): the prospect is read whole from its
 * row (prospectOf), so what is not on it is none. Pure.
 */
function prospectFacts(p: Prospect, signerRow: number | null, fields: Record<string, unknown>): Record<string, unknown> {
  const r = p.releasedBy;
  const own = p as unknown as Record<string, unknown>;
  return {
    ...Object.fromEntries(ownNames(fields).map((n) => [n, orNull(own[n])])),
    releasedBySignerId: r ? signerRow : null, releasedStage: r ? r.stage : null, releasedLostWhy: orNull(r?.lostWhy),
    releasedNextStep: orNull(r?.nextStep), releasedNextStepOn: orNull(r?.nextStepOn),
  };
}

/** A showing's facts as its store takes them. Pure. */
function showingFacts(s: Showing): Record<string, unknown> {
  return {
    at: new Date(s.at).toISOString(), minutes: s.minutes, status: s.status, access: orNull(s.access), feedback: orNull(s.feedback),
    appointmentId: orNull(s.appointmentId), holdTaskId: orNull(s.holdTaskId), releasedOn: orNull(s.releasedOn),
  };
}

/** The facts given that are kept (a create takes no none). Pure. */
const kept = (o: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
/** The facts a create may not take, left for the update that follows. Pure. */
const without = (o: Record<string, unknown>, names: string[]): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([k]) => names.indexOf(k) < 0));
const SET_LATER = ["releasedBySignerId", "releasedStage", "releasedLostWhy", "releasedNextStep", "releasedNextStepOn", "fellThroughDealId"];

/**
 * A VACANCY WRITTEN BACK, AS ONE CHANGE (G3.5 R2; the old unguarded save): the vacancy as read (readVacancies), changed in
 * memory, written through its stores only where it moved: a new prospect, note or showing made, a changed fact written
 * and logged, an equal one left as it is. Only if the vacancy is still at the version read: another write since is refused
 * (RefusedWrite, stale), and nothing is written. The task follows: done while someone on it is signed, open again when
 * nobody is. `l.version` and `l.closed` are brought up to what was written, so the same vacancy may be written again.
 */
export async function saveVacancy(businessId: number, l: OpenLeasing, op = "leasing"): Promise<void> {
  if (l.recordId == null || l.version == null) throw new Error("saveVacancy: a vacancy not read from its store");
  await inOneTransaction(businessId, async () => {
    const S = await stores();
    const claim = landed(await S.LEASING_STORE.update(businessId, l.recordId!, {}, { domain: true, expectVersion: l.version, op }));
    const onFile = new Map((await rowsOf(S.LEASING_PROSPECT_STORE.find(businessId, { leasingRecordId: [l.recordId!] }))).map((p) => [pos(p), p] as const));
    // Every prospect new to the vacancy is made first, so a prospect marked lost to one made in the same write finds them.
    for (const p of l.prospects) {
      const row = onFile.get(p.id);
      if (row) { p.rowId = row.id; continue; }
      const w = landed(await S.LEASING_PROSPECT_STORE.create(businessId, { leasingRecordId: l.recordId, ...kept(without(prospectFacts(p, null, S.LEASING_PROSPECT_STORE.contract.fields), SET_LATER)) }, { op, columns: { position: p.id } }));
      p.rowId = w.id;
    }
    const rowOfNumber = (n: number) => l.prospects.find((x) => x.id === n)?.rowId ?? null;
    const ids = l.prospects.map((p) => p.rowId!);
    const notes = byFact(await rowsOf(S.LEASING_PROSPECT_NOTE_STORE.find(businessId, { prospectId: ids })), "prospectId");
    const shows = byFact(await rowsOf(S.LEASING_SHOWING_STORE.find(businessId, { prospectId: ids })), "prospectId");
    for (const p of l.prospects) {
      const signer = p.releasedBy ? rowOfNumber(p.releasedBy.signerId) : null;
      if (p.releasedBy && signer == null) throw new Error(`saveVacancy: the prospect who signed (${p.releasedBy.signerId}) is not on the vacancy`);
      const facts = prospectFacts(p, signer, S.LEASING_PROSPECT_STORE.contract.fields);
      landed(await S.LEASING_PROSPECT_STORE.update(businessId, p.rowId!, facts, { domain: true, op, clear: nullsStated(facts) }));
      // A note is added, never changed: the ones past those on file are made, in order.
      const had = (notes.get(p.rowId!) ?? []).length;
      for (let i = had; i < p.notes.length; i++) {
        landed(await S.LEASING_PROSPECT_NOTE_STORE.create(businessId, { prospectId: p.rowId, on: p.notes[i].on, text: p.notes[i].text }, { op, columns: { position: i + 1 } }));
      }
      const showOnFile = new Map((shows.get(p.rowId!) ?? []).map((s) => [pos(s), s] as const));
      for (const s of p.showings) {
        const row = showOnFile.get(s.id);
        if (!row) {
          const w = landed(await S.LEASING_SHOWING_STORE.create(businessId, { prospectId: p.rowId, ...kept(without(showingFacts(s), ["releasedOn"])) }, { op, columns: { position: s.id } }));
          s.rowId = w.id;
          if (s.releasedOn) landed(await S.LEASING_SHOWING_STORE.update(businessId, w.id, { releasedOn: s.releasedOn }, { domain: true, op }));
          continue;
        }
        s.rowId = row.id;
        landed(await S.LEASING_SHOWING_STORE.update(businessId, row.id, showingFacts(s), { domain: true, op, clear: nullsStated(showingFacts(s)) }));
      }
    }
    l.version = Number(claim.row?.version ?? (l.version! + 1));
    // The task follows the vacancy: done while one of its prospects is signed, whoever else on it is touched.
    const leased = l.prospects.some((p) => p.stage === "signed");
    if (leased && !l.closed) await completeTask(businessId, l.taskId, "crew", { trade: true, what: `Leased: ${vacancyWords(l)}` });
    else if (!leased && l.closed) await reopenTask(businessId, l.taskId);
    l.closed = leased;
  });
}

/** The vacancy in a few words, for the Done line. Pure. */
const vacancyWords = (l: Pick<Leasing, "unit" | "propertyLabel">): string => (l.unit ? `${l.unit}, ${l.propertyLabel}` : l.propertyLabel);

// ── The messages held for a prospect ──────────────────────────────────────────────

/** A message held for a prospect, as the readers of a vacancy need it. */
export type ProspectHeld = { id: number; title: string; status: string; description: string | null; notice: boolean; prospectRowId: number };

/**
 * Every message held for these prospects (their #ids), by the task's typed tie, on his list or done; a task taken off his
 * list is left out. Throws when it cannot be read.
 */
export async function heldForProspects(businessId: number, prospectRowIds: number[]): Promise<ProspectHeld[]> {
  if (!prospectRowIds.length) return [];
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: tasks.id, title: tasks.title, status: tasks.status, description: tasks.description, recordKind: tasks.recordKind, madeFromId: tasks.madeFromId })
    .from(tasks).where(and(eq(tasks.businessId, businessId), eq(tasks.madeFromKind, PROSPECT_TIE), inList(tasks.madeFromId, prospectRowIds), isNull(tasks.removedAt)))
    .orderBy(tasks.id);
  return rows.map((t) => ({ id: t.id, title: t.title, status: String(t.status), description: t.description ?? null, notice: t.recordKind === "vacancyNotice", prospectRowId: Number(t.madeFromId) }));
}

/** The held message's task tied to its prospect by #id (typed), in the transaction it was made in. */
export async function tieToProspect(businessId: number, taskId: number, prospectRowId: number): Promise<void> {
  const ok = await writeTask(businessId, taskId, { madeFromKind: PROSPECT_TIE, madeFromId: prospectRowId }, { op: "tie" });
  if (!ok) throw new Error(`The held message #${taskId} is not on file.`);
}

/**
 * A HELD MESSAGE THAT IS NO LONGER TRUE, CLOSED NOT SENT: its held rows withdrawn and its task done (the one door to
 * done), with why kept on its log, in one transaction. Throws when it could not be written.
 */
export async function closeHeld(businessId: number, t: { id: number; title: string; description: string | null }, why: string): Promise<void> {
  const { withdrawHeldOn } = await import("./heldSendStore");
  await inOneTransaction(businessId, async () => {
    await withdrawHeldOn(businessId, [t.id]);
    await completeTask(businessId, t.id, "crew", {
      trade: true, what: `Withdrawn, not sent: ${t.title}`,
      ...(why ? { facts: { description: `${t.description ?? ""}\n\nWithdrawn, not sent: ${why}` } } : {}),
    });
  });
}


/** A line added to a held message's log (a sent "no longer available" whose vacancy opened again). */
export async function addToLog(businessId: number, t: { id: number; description: string | null }, line: string): Promise<void> {
  await writeTask(businessId, t.id, { description: `${t.description ?? ""}\n\n${line}` }, { op: "reopened" });
}

/** The tasks by their ids (their status and log), for a showing's held confirmation. Throws when unread. */
export async function heldTasks(businessId: number, ids: number[]): Promise<Array<{ id: number; title: string; status: string; description: string | null }>> {
  return (await tasksByIds(businessId, ids)).map((t) => ({ id: t.id, title: t.title, status: String(t.status), description: t.description ?? null }));
}
