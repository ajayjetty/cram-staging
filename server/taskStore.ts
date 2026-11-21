/**
 * THE TASK'S STORE AND ITS DOORS (G3.5, 10-17). The one place a task row is written: made, changed, done, reopened,
 * moved, its status set, merged, removed (marked, never deleted: rule 5), claimed when it rings. Each write goes through the
 * task contract's store (server/entities/horizontal/task.ts): checked, scoped to the business, the version raised, one line
 * on the record of changes per write that moved a fact, in one transaction.
 *
 * ONE DONE LOG (G3.5): a task is finished by completeTask only. It writes the task's change line (op "complete": status,
 * when, who) and the user-facing Done line (doneLog, the Done tab's view of it) in the SAME transaction: both or neither.
 * No other audit row is written for it (no activity log, no feed line, no second change line).
 *
 * The other columns a task row keeps that are no fact of its contract (a scheduled action's own tool arguments, the frozen
 * JSON of rows from before) are its bookkeeping: written with the facts, in the same statement, never on the record of
 * changes.
 */
import { and, eq, gt, isNull, lte, ne, isNotNull, or, type SQL } from "drizzle-orm";
import { inList } from "./inList";
import { doneLog, tasks, type InsertTask, type Task } from "../drizzle/schema";
import { getDb } from "./db";
import { inOneTransaction } from "./tenant";
import { loginColumn } from "./_core/loginScope";
import { TASK } from "./entities/horizontal/task";
import { entityStore, RefusedWrite, rowOf as recordOf, rowsOf, type StoreCtx, type UpdateCtx, type Written } from "./entities/store";
import { CAMPAIGN_TYPES, PRIVATE_RECORD_KINDS, TASK_STATUSES, type RecordKind, type TaskDoneBy } from "./entities/horizontal/taskVocabulary";
import { nullsStated } from "./entities/stated";

export const TASK_STORE = entityStore(TASK);

/** A task's values as the table names them (a fact or bookkeeping), as every door has always handed them. */
export type TaskValues = Omit<Partial<InsertTask>, "id" | "businessId" | "createdAt" | "updatedAt" | "version">;

/** An action waiting for its time, as the code that schedules it hands it over. */
export type ScheduledAction = {
  action: string;
  /** The tool call's own arguments, checked by the tool's form (kept whole: scheduledArgs). */
  args?: Record<string, unknown> | null;
  campaignId?: number | null;
  sendMode?: "draft" | "auto" | null;
  sendToAll?: boolean | null;
  /** None: all his customers. */
  recipientEmails?: string[] | null;
  recipientPhones?: string[] | null;
  missionTitle?: string | null;
};

const said = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const CAMPAIGN_KINDS: ReadonlySet<string> = new Set(CAMPAIGN_TYPES);

/**
 * A SCHEDULED ACTION AS THE TASK'S TYPED COLUMNS (step 6, 10-19; migration 0048_task_values): the action, the tool call
 * kept whole (scheduledArgs, a document handed to the tool), and the values the schedule itself reads at its time, each
 * taken from the tool's own checked arguments as they are handed here (a reminder's words, the platform, a campaign's
 * kind, goal and event date). Every other column is written empty, so a new schedule replaces the one before. Pure.
 */
export function scheduledValues(s: ScheduledAction): TaskValues {
  const a = s.args ?? {};
  const kind = typeof a.campaignType === "string" && CAMPAIGN_KINDS.has(a.campaignType) ? (a.campaignType as TaskValues["scheduledCampaignType"]) : null;
  return {
    scheduledActionName: s.action,
    scheduledArgs: a,
    scheduledCampaignId: s.campaignId ?? null,
    scheduledSendMode: s.sendMode ?? null,
    scheduledSendToAll: s.sendToAll ?? null,
    scheduledRecipientEmails: s.recipientEmails ?? null,
    scheduledRecipientPhones: s.recipientPhones ?? null,
    scheduledMissionTitle: s.missionTitle ?? null,
    scheduledText: said(a.text),
    scheduledPlatform: said(a.platform),
    scheduledCampaignType: kind,
    scheduledGoal: said(a.goal),
    scheduledEventDate: said(a.eventDate),
  };
}

/** The scheduled columns of a task row. */
type ScheduledCols = Pick<Task, "scheduledActionName" | "scheduledArgs" | "scheduledCampaignId" | "scheduledSendMode" | "scheduledSendToAll"
  | "scheduledRecipientEmails" | "scheduledRecipientPhones" | "scheduledMissionTitle">;

/** The action a task runs at its time, from its typed columns; null when it runs none. Pure. */
export function scheduledOf(t: Partial<ScheduledCols>): ScheduledAction | null {
  if (!t.scheduledActionName) return null;
  return {
    action: t.scheduledActionName,
    args: (t.scheduledArgs ?? {}) as Record<string, unknown>,
    campaignId: t.scheduledCampaignId ?? null,
    sendMode: t.scheduledSendMode === "auto" || t.scheduledSendMode === "draft" ? t.scheduledSendMode : null,
    sendToAll: t.scheduledSendToAll ?? null,
    recipientEmails: t.scheduledRecipientEmails ?? null,
    recipientPhones: t.scheduledRecipientPhones ?? null,
    missionTitle: t.scheduledMissionTitle ?? null,
  };
}

const DOORS = new Set(["status", "completedAt", "completedBy", "mergedIntoId", "removedAt"]);

/**
 * A row's values split into the contract's facts (by field) and its bookkeeping columns. A day kept as a Date is the ISO
 * text the form takes; an empty text is none (nothing he said). Pure.
 */
function split(values: Record<string, unknown>): { facts: Record<string, unknown>; columns: Record<string, unknown> } {
  const facts: Record<string, unknown> = {};
  const columns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    const name = TASK.fieldByKey[k];
    if (!name) { columns[k] = v; continue; }
    const d = TASK.fields[name];
    // A fact the task's own doors keep (keptByDoors) is written as its column, as before it was declared.
    if ((TASK.keptByDoors as Record<string, string> | undefined)?.[d.fact]) { columns[k] = v; continue; }
    facts[name] = v instanceof Date && d.kind === "datetime" ? v.toISOString() : typeof v === "string" && v.trim() === "" && (d.kind === "text" || d.kind === "words") ? null : v;
  }
  return { facts, columns };
}

/** The row a write left, as the table types it. */
const rowOf = (w: Written): Task => (w.ok ? (w.row as unknown as Task) : (null as never));

/**
 * A NEW TASK (the old insertTask's one replacement): its facts checked by the contract and written with its line on the
 * record of changes, in one transaction; its bookkeeping beside them. Returns THE ROW IT MADE (never "the newest task of
 * the business", which another write could be). A refusal of the contract is thrown (RefusedWrite), nothing written.
 */
export async function createTask(businessId: number, values: TaskValues & { title: string }, ctx: StoreCtx = {}): Promise<Task> {
  const { facts, columns } = split(values as Record<string, unknown>);
  for (const k of Object.keys(facts)) if (facts[k] === null) delete facts[k];
  const kind = facts.recordKind as RecordKind | undefined;
  if (kind && PRIVATE_RECORD_KINDS.has(kind)) facts.keptPrivate = true;
  const w = await TASK_STORE.create(businessId, facts, { ...ctx, op: ctx.op ?? "create", columns: { ...columns, ...(ctx.columns ?? {}) } });
  if (!w.ok) throw new RefusedWrite(w.refused);
  return rowOf(w);
}

/**
 * A TASK CANCELLED BY ITS TOUR (fix round 4, item 3): the tour it was the call for was cancelled, so the task is marked cancelled,
 * a status of its own, never done. Only an open task (pending, in progress, escalated) is marked; false when none was.
 */
export async function cancelTask(businessId: number, id: number, said?: string): Promise<boolean> {
  const w = await TASK_STORE.update(businessId, id, { status: "cancelled" }, {
    domain: true, op: "cancel", said,
    // parse-only: membership in a typed list of our own status values
    onlyIf: (c: { facts: Record<string, unknown> }) => (["pending", "in_progress", "escalated"].includes(String(c.facts.status)) ? null : "That task is not open."),
  } as never);
  if (!w.ok && !(w as { unmet?: boolean }).unmet) throw new RefusedWrite(w.refused);
  return w.ok;
}

/**
 * SOME OF A TASK'S VALUES CHANGED (the old updateTask's one replacement): only this business's own task; each fact that
 * moved logged, its bookkeeping written beside it. A task is done, reopened, merged and removed by its own doors below,
 * never here (refused, thrown). False: not on file for this business, nothing changed.
 */
export async function writeTask(businessId: number, id: number, values: TaskValues, ctx: UpdateCtx = {}): Promise<boolean> {
  const { facts, columns } = split(values as Record<string, unknown>);
  for (const k of Object.keys(facts)) {
    if (DOORS.has(k) && !(k === "status" && (facts.status === "pending" || facts.status === "in_progress" || facts.status === "escalated"))) {
      throw new Error(`writeTask: ${k} is written by its own door (completeTask, reopenTask, mergeTask, removeTask)`);
    }
  }
  const w = await TASK_STORE.update(businessId, id, facts, { ...ctx, clear: [...nullsStated(facts), ...(ctx.clear ?? [])], domain: true, op: ctx.op ?? "update", columns: { ...columns, ...(ctx.columns ?? {}) } });
  if (!w.ok) {
    if (w.missing) return false;
    throw new RefusedWrite(w.refused);
  }
  return true;
}

/** A task's status set to an open one (pending, in progress, escalated), logged; false when it is not on file. */
export async function setTaskStatus(businessId: number, id: number, status: "pending" | "in_progress" | "escalated", ctx: UpdateCtx = {}): Promise<boolean> {
  return writeTask(businessId, id, { status }, { ...ctx, op: ctx.op ?? "status" });
}

/** A tick the trade refused (verticals/types.ts doneRefused): its message is said to him as it is. */
export class DoneRefused extends Error {}

export type DoneLine = {
  /** What the Done tab says; the task's title (a reminder's with "Reminder:") when none is given. */
  what?: string;
  /** The Done line's kind: "task", "reminder", "scheduled"... */
  kind?: string;
  link?: string | null;
};

/** `changeId`: its line on the record of changes (none when it was done already). */
export type Completed = { task: Task; already: boolean; changeId?: number | null };

/**
 * A TASK DONE, ONCE (the one door to done): status done, when and who, and any facts the door that finished it gives (its
 * proof, what closed it), written through the store as ONE change (op "complete") with its Done line, in one transaction.
 * `trade`: the trade's own code finishing its own kept work (a lead signed); otherwise a tick on a row that closes another
 * way is refused by the trade (DoneRefused). Already done: nothing is written, `already` true. Null: not on file.
 */
export async function completeTask(businessId: number, id: number, who: TaskDoneBy, opts: DoneLine & {
  trade?: boolean; facts?: TaskValues; columns?: Record<string, unknown>; said?: string; idempotencyKey?: string;
} = {}): Promise<Completed | null> {
  return inOneTransaction(businessId, async () => {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const [t] = await db.select().from(tasks).where(and(eq(tasks.businessId, businessId), eq(tasks.id, id))).for("update").limit(1);
    if (!t) return null;
    if (t.status === "done") return { task: t, already: true };
    if (!opts.trade) {
      const refused = await (await import("./verticalModule")).doneRefusedFor(businessId, t);
      if (refused) throw new DoneRefused(refused);
    }
    const at = new Date();
    const { facts, columns } = split({ ...(opts.facts ?? {}), status: "done", completedAt: at, completedBy: who });
    const w = await TASK_STORE.update(businessId, id, facts, { domain: true, op: "complete", said: opts.said, idempotencyKey: opts.idempotencyKey, columns: { ...columns, ...(opts.columns ?? {}) } });
    if (!w.ok) throw new RefusedWrite(w.refused);
    await writeDoneLine(businessId, {
      what: opts.what ?? (t.reminder ? `Reminder: ${t.title}` : t.title), who, kind: opts.kind ?? (t.reminder ? "reminder" : "task"),
      refType: "task", refId: id, link: opts.link ?? null,
    });
    return { task: rowOf(w), already: false, changeId: w.changeId };
  });
}

/**
 * BACK ON THE LIST, AND OFF THE DONE TAB, AS ONE CHANGE: the open status it had before (an undo knows it; pending
 * otherwise), when and who cleared, logged (op "reopen"); its Done line marked undone (kept, rule 5), in one transaction.
 */
export async function reopenTask(businessId: number, id: number, was?: unknown, ctx: StoreCtx = {}): Promise<boolean> {
  return inOneTransaction(businessId, async () => {
    const status = was === "in_progress" || was === "escalated" ? was : "pending";
    const w = await TASK_STORE.update(businessId, id, { status, completedAt: null, completedBy: null }, { ...ctx, domain: true, op: "reopen", clear: ["completedAt", "completedBy"] });
    if (!w.ok) { if (w.missing) return false; throw new RefusedWrite(w.refused); }
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    await db.update(doneLog).set({ undoneAt: new Date() })
      .where(and(eq(doneLog.businessId, businessId), eq(doneLog.refType, "task"), eq(doneLog.refId, id), isNull(doneLog.undoneAt)));
    return true;
  });
}

/** Later: a new time, and it rings again then (open again). Logged as "move". False: not on file. */
export async function moveTask(businessId: number, id: number, dueAt: Date, ctx: StoreCtx = {}): Promise<boolean> {
  const w = await TASK_STORE.update(businessId, id, { dueAt: dueAt.toISOString(), remindedAt: null, status: "pending" }, { ...ctx, domain: true, op: "move", clear: ["remindedAt"] });
  if (!w.ok) { if (w.missing) return false; throw new RefusedWrite(w.refused); }
  return true;
}

/**
 * TAKEN OFF HIS LIST, KEPT (rule 5; the old deleteTask's replacement): marked removed, logged (op "remove"); every list
 * skips it from then on. False: not on file for this business.
 */
export async function removeTask(businessId: number, id: number, ctx: StoreCtx = {}): Promise<boolean> {
  const w = await TASK_STORE.update(businessId, id, { removedAt: new Date().toISOString() }, { ...ctx, domain: true, op: "remove" });
  if (!w.ok) { if (w.missing) return false; throw new RefusedWrite(w.refused); }
  return true;
}

/**
 * FOLDED INTO ANOTHER (#3551): status merged and the task it went into, logged (op "merge"). The door that merges writes
 * the history line on the one kept through writeTask. False: not on file.
 */
export async function markMerged(businessId: number, id: number, into: number, ctx: StoreCtx = {}): Promise<boolean> {
  const w = await TASK_STORE.update(businessId, id, { status: "merged", mergedIntoId: into }, { ...ctx, domain: true, op: "merge" });
  if (!w.ok) { if (w.missing) return false; throw new RefusedWrite(w.refused); }
  return true;
}

/** Put back from a merge: its open status again, the task it went into cleared (op "unmerge"). */
export async function unmergeTask(businessId: number, id: number, was: string | undefined, ctx: StoreCtx = {}): Promise<boolean> {
  const status = was === "in_progress" || was === "escalated" ? was : "pending";
  const w = await TASK_STORE.update(businessId, id, { status, mergedIntoId: null }, { ...ctx, domain: true, op: "unmerge", clear: ["mergedIntoId"] });
  if (!w.ok) { if (w.missing) return false; throw new RefusedWrite(w.refused); }
  return true;
}

/**
 * THE CLAIM ON A DUE TASK (the scheduler's cross-process lock): `remindedAt` stamped only while it is still empty, under
 * the row's lock, through the store (op "rang"). True only for the caller that won it; a second instance waiting on the
 * lock reads it stamped and skips, so a task never rings or runs twice.
 */
export async function claimTaskForProcessing(businessId: number, id: number): Promise<boolean> {
  return inOneTransaction(businessId, async () => {
    const db = await getDb();
    if (!db) return false;
    const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.businessId, businessId), eq(tasks.id, id), isNull(tasks.remindedAt))).for("update").limit(1);
    if (!t) return false;
    const w = await TASK_STORE.update(businessId, id, { remindedAt: new Date().toISOString() }, { domain: true, op: "rang" });
    return w.ok;
  });
}

/** How long before a reminder's time its heads-up rings his phone (the owner's redesign, 10-22: "reminders 15 min before"). */
export const HEADS_UP_MS = 15 * 60_000;

/**
 * THE REMINDERS WHOSE HEADS-UP IS DUE, of every business (the scheduler): a reminder on a list, not rung, not done, due within
 * the next 15 minutes and not yet past, whose heads-up was not sent for this due time (headsUpFor). A reminder moved to another
 * time has a different due time, so its heads-up rings again for the new one.
 */
export async function remindersForHeadsUp(now = new Date()): Promise<Task[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(tasks).where(and(
    eq(tasks.reminder, true), isNotNull(tasks.dueAt), gt(tasks.dueAt, now), lte(tasks.dueAt, new Date(now.getTime() + HEADS_UP_MS)),
    isNull(tasks.remindedAt), isNull(tasks.scheduledActionName), ne(tasks.status, "done"), ne(tasks.status, "merged"), ne(tasks.status, "cancelled"), onList(),
    or(isNull(tasks.headsUpFor), ne(tasks.headsUpFor, tasks.dueAt)),
  ));
}

/**
 * THE CLAIM ON A REMINDER'S HEADS-UP (as the claim on a due task): `headsUpFor` stamped with the due time it is for, under the
 * row's lock, through the store (op "heads_up"), only while that due time still stands and it has not rung. True only for the
 * caller that won it.
 */
export async function claimHeadsUp(businessId: number, id: number, dueAt: Date): Promise<boolean> {
  return inOneTransaction(businessId, async () => {
    const db = await getDb();
    if (!db) return false;
    const [t] = await db.select({ id: tasks.id }).from(tasks)
      .where(and(eq(tasks.businessId, businessId), eq(tasks.id, id), eq(tasks.dueAt, dueAt), isNull(tasks.remindedAt), or(isNull(tasks.headsUpFor), ne(tasks.headsUpFor, tasks.dueAt))))
      .for("update").limit(1);
    if (!t) return false;
    const w = await TASK_STORE.update(businessId, id, { headsUpFor: dueAt.toISOString() }, { domain: true, op: "heads_up" });
    return w.ok;
  });
}

/** How many of his phones took the heads-up (op "heads_up"): at its due time the reminder is not rung on them twice. */
export async function noteHeadsUpPhones(businessId: number, id: number, phones: number): Promise<void> {
  const w = await TASK_STORE.update(businessId, id, { headsUpPhones: phones }, { domain: true, op: "heads_up" });
  if (!w.ok && !w.missing) throw new RefusedWrite(w.refused);
}

// ── The Done line ─────────────────────────────────────────────────────────────────

export type DoneInput = { what: string; who: TaskDoneBy; kind: string; refType?: string | null; refId?: number | null; link?: string | null };

/**
 * One line on the Done tab, in the work's own transaction when it has one (a failure fails the work: never "done" without
 * its line, never a line without the work). A record finished again moves its line to now instead of adding a second.
 */
export async function writeDoneLine(businessId: number, line: DoneInput): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const row = {
    businessId, what: line.what, who: line.who, kind: line.kind,
    refType: line.refType ?? null, refId: line.refId ?? null, link: line.link ?? null,
    userId: line.who === "crew" ? null : loginColumn(),
  };
  if (row.refType && row.refId != null) {
    await db.insert(doneLog).values(row).onConflictDoUpdate({
      target: [doneLog.businessId, doneLog.refType, doneLog.refId],
      set: { what: row.what, who: row.who, link: row.link, userId: row.userId, createdAt: new Date(), undoneAt: null },
    });
  } else await db.insert(doneLog).values(row);
}

// ── Reads ─────────────────────────────────────────────────────────────────────────

/** A task that is on his lists: not removed. */
export const onList = (): SQL => isNull(tasks.removedAt);

/** One task of this business by its id (removed ones too: an undo reads them); null when none. Throws when unread. */
export async function taskById(businessId: number, id: number): Promise<Task | null> {
  return recordOf<Task>(TASK, businessId, id);
}

/** Tasks of this business by their ids, removed ones too. Throws when unread. */
export async function tasksByIds(businessId: number, ids: number[]): Promise<Task[]> {
  if (!ids.length) return [];
  // The task contract keeps removed ones (it is not removable), so these are every one of the ids on file.
  return rowsOf<Task>(TASK, businessId, {}, { where: [inList(tasks.id, ids)] });
}

/** Every status but merged (a merged task lives on in the one it went into). */
const NOT_MERGED = TASK_STATUSES.filter((s) => s !== "merged");
/** Newest made first, as these lists have always read. */
const newestMade = (rows: Task[]): Task[] => rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

/** A business's rows of one kept-record kind, newest first (removed ones left out). */
export async function tasksOfKind(businessId: number, kind: RecordKind): Promise<Task[]> {
  return newestMade(await rowsOf<Task>(TASK, businessId, { recordKind: [kind], notStated: ["removedAt"] }));
}

/** Open tasks of this business tied to a rent or a repair by its #id (typed columns; never by title). Throws when unread. */
export async function openTasksTiedTo(businessId: number, kind: "rent" | "repair", id: number): Promise<Task[]> {
  const open = NOT_MERGED.filter((s) => s !== "done");
  return (await rowsOf<Task>(TASK, businessId, { waitsOnKind: [kind], waitsOnId: [id], status: open, notStated: ["removedAt"] })).reverse();
}

/**
 * THE OPEN STEPS ON THESE DEALS (the deals board's next step, the owner's phone redesign, 10-22): his plain tasks and reminders tied
 * to each deal by its #id (tasks.dealId), not done, merged or removed, never a kept record or one kept in confidence. Throws when unread.
 */
export async function openTasksOnDeals(businessId: number, dealIds: number[]): Promise<Task[]> {
  if (!dealIds.length) return [];
  const open = NOT_MERGED.filter((s) => s !== "done");
  const rows = await rowsOf<Task>(TASK, businessId, { status: open, notStated: ["removedAt", "recordKind", "scheduledActionName"] }, { where: [inList(tasks.dealId, dealIds)] });
  return rows.filter((t) => t.keptPrivate !== true);
}

/** Every due, not-yet-processed, open task on a list, of every business (the scheduler). */
export async function dueUnprocessedTasks(): Promise<Task[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(tasks).where(and(isNotNull(tasks.dueAt), lte(tasks.dueAt, new Date()), isNull(tasks.remindedAt), ne(tasks.status, "done"), ne(tasks.status, "merged"), ne(tasks.status, "cancelled"), onList()));
}

/** Finished tasks with growth-loop lineage whose opportunity has not been credited yet (the loop back). */
export async function uncreditedLineageTasks(businessId: number): Promise<Task[]> {
  // Fifty a pass, as the loop back always took them (its batch, not a list he reads).
  return (await rowsOf<Task>(TASK, businessId, { status: ["done", "escalated"], notStated: ["outcomeStatus", "removedAt"] }, { where: [isNotNull(tasks.opportunityId)] })).slice(0, 50);
}
