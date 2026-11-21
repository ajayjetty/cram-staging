/**
 * WHAT A TASK IS TIED TO, TYPED (G3.5; the realtor's #3527, #3551, #3552, #3759). A task can be for a contact, on a deal,
 * made from a record's term, and wait on one thing of his records: a tenant's rent (a tenancy) or a repair. Claude ties
 * it by that record's #id when it makes the task (the task door's op add, waitsOn); no word decides it. When the thing happens (a
 * payment that leaves nothing owed, a repair marked done), the trade's own code closes every open task tied to it through
 * the task's one door to done (taskStore.ts completeTask): done, never deleted, with "Closed when <it> was recorded" kept
 * on the task, and the reply that recorded it says which task it closed.
 *
 * Each tie is a typed column of the task (task contract: contactId, dealId, waitsOnKind/waitsOnId, madeFrom*), with the
 * name as it was then beside the #id. Until G3.5 they lived in the task's instructions JSON; that JSON is not read here.
 */
import type { Task } from "../drizzle/schema";
import { TASK_WAITS_ON, type TaskWaitsOn } from "./entities/horizontal/taskVocabulary";
import type { TaskValues } from "./taskStore";

export type TieKind = TaskWaitsOn;
/**
 * `said`: the thing ("the rent", "the leaking sink repair"); `on`: whose and where, as he reads it ("Broadway Coffee
 * (Suite A), 1200 Pier Ave"), with the tenancy's and the building's ids beside it.
 */
export type TaskTie = { kind: TieKind; id: number; said: string; on?: string; tenancyId?: number; propertyId?: number };
type Tied = Pick<Task, "waitsOnKind" | "waitsOnId" | "waitsOnSaid" | "waitsOnPlace" | "tenancyId" | "propertyId">;

/** The tie a task keeps; null when it has none. Pure. */
export function tieOf(t: Partial<Tied>): TaskTie | null {
  const kind = TASK_WAITS_ON.find((k) => k === t.waitsOnKind);
  if (!kind || t.waitsOnId == null) return null;
  return { kind, id: t.waitsOnId, said: t.waitsOnSaid ?? "", ...(t.waitsOnPlace ? { on: t.waitsOnPlace } : {}),
    ...(t.tenancyId != null ? { tenancyId: t.tenancyId } : {}), ...(t.propertyId != null ? { propertyId: t.propertyId } : {}) };
}
/** A tie as the task's columns. Pure. */
export function tieValues(tie: TaskTie): TaskValues {
  return { waitsOnKind: tie.kind, waitsOnId: tie.id, waitsOnSaid: tie.said || null, waitsOnPlace: tie.on ?? null, tenancyId: tie.tenancyId ?? null, propertyId: tie.propertyId ?? null };
}

/** THE CONTACT A TASK IS FOR, by #id, with the name as it was then. Null when it has none. Pure. */
export type TaskFor = { id: number; name: string };
export function forOf(t: Partial<Pick<Task, "contactId" | "contactName">>): TaskFor | null {
  return t.contactId != null ? { id: t.contactId, name: t.contactName ?? "" } : null;
}
export const forValues = (who: TaskFor): TaskValues => ({ contactId: who.id, contactName: who.name || null });

/** THE DEAL A TASK IS ON, by #id, with its title as it was then. Null when it has none. Pure. */
export type TaskDeal = { id: number; title: string };
export const dealValues = (deal: TaskDeal): TaskValues => ({ dealId: deal.id, dealTitle: deal.title || null });

/**
 * THE RECORD A TASK WAS MADE FROM (#3759): the record's kind and #id, the term of it the task is for, and that term said as
 * he reads it (no id in it). Null when it has none. Pure.
 */
export type TaskMadeFrom = { kind: string; id: number; term: string; said: string };
export function madeFromOf(t: Partial<Pick<Task, "madeFromKind" | "madeFromId" | "madeFromTerm" | "madeFromSaid">>): TaskMadeFrom | null {
  return t.madeFromKind && t.madeFromId != null ? { kind: t.madeFromKind, id: t.madeFromId, term: t.madeFromTerm ?? "", said: t.madeFromSaid ?? "" } : null;
}
export const madeFromValues = (from: TaskMadeFrom): TaskValues => ({ madeFromKind: from.kind, madeFromId: from.id, madeFromTerm: from.term || null, madeFromSaid: from.said || null });

/** A new task's typed source (op add), { kind, id, term }: null when none was passed, a reason when one cannot be read. Pure. */
export function sourceArg(v: unknown): TaskMadeFrom | { bad: string } | null {
  if (v == null || v === "" || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0)) return null;
  const o = (typeof v === "object" ? v : {}) as { kind?: unknown; id?: unknown; term?: unknown };
  const kind = String(o.kind ?? "").trim(), term = String(o.term ?? "").trim();
  // parse-only: an id as typed (#12) read as a number
  const id = Number(String(o.id ?? "").trim().replace(/^#/, ""));
  if (!kind) return { bad: "source.kind came empty" };
  if (!Number.isInteger(id) || id <= 0) return { bad: `source.id came as "${String(o.id ?? "")}": it is the record's #id` };
  if (!term) return { bad: "source.term came empty" };
  return { kind, id, term, said: term };
}

/** What the task's card says about its tie (Today, web and phone, in the task's detail line). Pure. */
export const tieLine = (t: TaskTie): string => {
  const when = `${t.said || (t.kind === "rent" ? "the rent" : "the repair")} ${t.kind === "rent" ? "is paid" : "is marked done"}`;
  return t.on ? `${t.on}: closes itself when ${when}.` : `Closes itself when ${when}.`;
};

/**
 * THE OPEN TASK ALREADY WAITING ON THIS RECORD (#3551): one per tie, by the record's id, never by matching titles. Null
 * when none is. A read that fails THROWS (G8): it guards an insert, and "none" on a failed read made a second task.
 */
export async function openTaskTiedTo(businessId: number, kind: TieKind, id: number): Promise<{ id: number; title: string } | null> {
  const { openTasksTiedTo } = await import("./taskStore");
  const [hit] = await openTasksTiedTo(businessId, kind, id);
  return hit ? { id: hit.id, title: hit.title } : null;
}

/**
 * Closes every open task of this business tied to this record, each through the one door to done (completeTask: status
 * done, when, by the crew, what closed it typed on the task, its Done line). Returns the titles closed (none when nothing
 * is tied). A failed read or write THROWS (G8): the caller says the tied task could not be closed.
 */
export async function closeTiedTasks(businessId: number, kind: TieKind, id: number, /** What happened, whole: "Broadway Coffee's payment was recorded". */ how: string): Promise<string[]> {
  const { completeTask, openTasksTiedTo } = await import("./taskStore");
  const closed: string[] = [];
  for (const t of await openTasksTiedTo(businessId, kind, id)) {
    const done = await completeTask(businessId, t.id, "crew", { trade: true, facts: { closedByKind: kind, closedById: id, closedHow: `Closed when ${how}` } });
    if (done && !done.already) closed.push(t.title);
  }
  return closed;
}

/** The reply's line for what closed, or "". Pure. */
export const closedLine = (titles: string[]): string =>
  titles.length ? `Closed ${titles.length === 1 ? "the task" : `${titles.length} tasks`} tied to it: ${titles.map((t) => `"${t}"`).join(", ")}.` : "";
