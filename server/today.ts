/**
 * Today in four tabs (Next Phase - Planning Phase/PLAN-today-tasks.md, New feature 1).
 *
 *   Tasks             the owner's open tasks, each with a priority and a kind, by priority
 *                     then due date
 *   Reminders         "remind me ..." items; they stay until done or snoozed
 *   Waiting for you   what needs the owner's yes (read in server/routers/mobileApp.ts)
 *   Done              one log of what finished, who finished it and when
 *
 * Shared code: it names no trade. Every account has all four tabs.
 */
import { dateAsSaid } from "./entities/datePrecision";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { doneLog, type Task } from "../drizzle/schema";
import { getDb } from "./db";
import { loginColumn } from "./_core/loginScope";
import { forOf, tieLine, tieOf } from "./taskTies";
import { TASK_KINDS, TASK_PRIORITIES, type TaskKind } from "./entities/horizontal/taskVocabulary";

export { TASK_KINDS, type TaskKind };
// A task is finished, reopened and moved by its store's doors (G3.5): one change line and its Done line together.
export { completeTask, reopenTask, moveTask, DoneRefused } from "./taskStore";

/** A task's detail, with who it is for and what it waits on after it, when it has them (taskTies.ts). Pure. */
const withTieLine = (t: Task): string => {
  const tie = tieOf(t);
  const who = forOf(t);
  return [t.description ?? "", who ? `For ${who.name}.` : "", tie ? tieLine(tie) : ""].filter(Boolean).join(" ");
};

// ── Kinds and priorities ─────────────────────────────────────────────────────────

/** The small label each row shows. */
export const KIND_LABEL: Record<TaskKind, string> = {
  we_do: "We're on it",
  needs_you: "Needs you",
  manager_only: "Your account manager",
};

/**
 * A task's kind. Older rows have none: one the crew captured as its own ("crew_said") is
 * ours, anything else was put on the owner's list, so it needs them.
 */
export function taskKindOf(t: { kind?: string | null; capturedFrom?: string | null }): TaskKind {
  // parse-only: a typed task kind enum
  if (t.kind && (TASK_KINDS as readonly string[]).includes(t.kind)) return t.kind as TaskKind;
  return t.capturedFrom === "crew_said" ? "we_do" : "needs_you";
}

export const PRIORITIES = TASK_PRIORITIES;
export type Priority = (typeof PRIORITIES)[number];

/** No priority set reads as medium: it is neither pinned up nor pushed down. */
export function priorityOf(p: string | null | undefined): Priority {
  // parse-only: a typed priority enum
  return (PRIORITIES as readonly string[]).includes(p ?? "") ? (p as Priority) : "medium";
}

const RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const when = (d: unknown): number | null => {
  if (!d) return null;
  const t = new Date(d as string | Date).getTime();
  return Number.isFinite(t) ? t : null;
};

/** Priority first, then the soonest due date (no date last), then the newest. */
export function byPriorityThenDue(
  a: { priority?: string | null; dueAt?: unknown; createdAt?: unknown; id: number },
  b: { priority?: string | null; dueAt?: unknown; createdAt?: unknown; id: number },
): number {
  const p = RANK[priorityOf(a.priority)] - RANK[priorityOf(b.priority)];
  if (p) return p;
  const da = when(a.dueAt), db = when(b.dueAt);
  if (da !== db) {
    if (da === null) return 1;
    if (db === null) return -1;
    return da - db;
  }
  return (when(b.createdAt) ?? b.id) - (when(a.createdAt) ?? a.id);
}

// ── Who finished it ──────────────────────────────────────────────────────────────

export type Who = "crew" | "owner" | "manager";

export const WHO_LABEL: Record<Who, string> = { crew: "The crew", owner: "You", manager: "Your account manager" };

/** The person acting is the owner, or someone on the staff acting inside the account. */
export function whoActs(businessOwnerId: number | null | undefined, userId: number | null | undefined): Who {
  return businessOwnerId != null && userId != null && businessOwnerId !== userId ? "manager" : "owner";
}

/** The first line of a message, without the emoji and marks that open it, for a Done line. */
export function plainLine(s: string | null | undefined): string {
  const first = (s ?? "").split("\n").find((l) => l.trim()) ?? "";
  // parse-only: emoji and markdown marks at the start of a line
  return first.replace(/^[^A-Za-z0-9"'(]+/, "").replace(/\*\*/g, "").trim();
}

// ── The done log ─────────────────────────────────────────────────────────────────

export type DoneInput = {
  what: string; who: Who; kind: string;
  refType?: string | null; refId?: number | null; link?: string | null;
};

/**
 * One line in the Done tab for work that is NOT a task finishing (a campaign sent, a job run, a scheduled action's run):
 * a task's own line is written by its one door to done, in its transaction (taskStore.ts completeTask). A record finished
 * again moves its line to now instead of adding a second. Never throws: a log line must not fail the work it records.
 */
export async function logDone(businessId: number, line: DoneInput): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const row = {
      businessId, what: line.what, who: line.who, kind: line.kind,
      refType: line.refType ?? null, refId: line.refId ?? null, link: line.link ?? null,
      // The person, when a person did it (New feature 83). The crew's own lines carry no one.
      userId: line.who === "crew" ? null : loginColumn(),
    };
    if (row.refType && row.refId != null) {
      await db.insert(doneLog).values(row).onConflictDoUpdate({
        target: [doneLog.businessId, doneLog.refType, doneLog.refId],
        // Done again after it was undone: the same line stands again.
        set: { what: row.what, who: row.who, link: row.link, userId: row.userId, createdAt: new Date(), undoneAt: null },
      });
    } else {
      await db.insert(doneLog).values(row);
    }
  } catch (e) {
    console.warn(`[done] biz=${businessId} could not log "${line.what.slice(0, 60)}": ${(e as Error)?.message}`);
  }
}

/** The Done tab, newest first. `limit` null is every line (the screen's "N more" tap). */
export async function readDone(businessId: number, limit: number | null = 60) {
  const db = await getDb();
  if (!db) return [];
  const q = db.select().from(doneLog).where(and(eq(doneLog.businessId, businessId), isNull(doneLog.undoneAt))).orderBy(desc(doneLog.createdAt));
  return limit == null ? q : q.limit(limit);
}

/** How many Done lines there are in all, so the tab says how many more past the 60 shown (bug 5). */
export async function countDone(businessId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [r] = await db.select({ n: count() }).from(doneLog).where(and(eq(doneLog.businessId, businessId), isNull(doneLog.undoneAt)));
  return Number(r?.n ?? 0);
}

// ── Ringing ──────────────────────────────────────────────────────────────────────

/**
 * How a due task rings: on the phone when the account has one, by email only when it has
 * no phone app, or when no phone took the push.
 */
export function ringPlan(devices: number, pushed: number): { push: boolean; email: boolean } {
  return { push: devices > 0, email: devices === 0 || pushed === 0 };
}

/**
 * Where a reminder will ring, said when it is set (the owner, 10-01). The confirmation always
 * said "on your phone". Summit has no phone app on it: the reminder was emailed, the owner
 * watched his phone, and nothing came. Now it says what the ring will do: the phone when the
 * account has one, the inbox by its address when it does not, and plainly when it has neither.
 * Every ring is also said in the chat (reminderInChat.ts).
 */
export function ringWords(devices: number, inbox: string | null | undefined): string {
  if (devices > 0) return "on your phone";
  const to = (inbox ?? "").trim();
  return to
    ? `by email to ${to} (this account has no phone app signed in, so it cannot ring a phone)`
    : "here in the chat only: this account has no phone app signed in and no email on file";
}

// ── The tabs ─────────────────────────────────────────────────────────────────────

export type TaskRow = {
  id: number; title: string; detail: string; priority: Priority; kind: TaskKind; kindLabel: string;
  due: string | null; overdue: boolean; captured: boolean;
  /** Kept as a day with no time ("2026-10-14"): shown as the day, "no time set". */
  dayOnly?: string;
  /** A due day said as a period (0182), as the screens say it: "June 2027, said Oct 28, to confirm". Shown in place of the day. */
  daySaid?: string;
  /** Done asks this first, and records the answer (verticals/types.ts doneAsks): a lead, signed or lost. */
  doneAsks?: { question: string; choices: Array<{ key: string; label: string }> };
};
export type ReminderRow = { id: number; title: string; detail: string; at: string | null; rang: boolean; dayOnly?: string; /** As TaskRow.daySaid. */ daySaid?: string };
export type DoneRow = { id: number; what: string; who: Who; whoLabel: string; kind: string; at: string; link: string | null };

const iso = (d: unknown): string | null => {
  const t = when(d);
  return t === null ? null : new Date(t).toISOString();
};

/**
 * The Tasks and Reminders tabs from the task rows. Scheduled actions are left out: they run
 * on their own, and a row the owner can tick that was going to happen anyway is a lie
 * about who does it.
 */
/** A due day said as a period, as the screens say it (0182; datePrecision.ts dateAsSaid); a day: nothing more. Pure. */
function daySaidOf(t: Task): { daySaid?: string } {
  const p = t.dueDayPrecision;
  return t.dueDay && p && p !== "day" ? { daySaid: dateAsSaid(String(t.dueDay), p, t.dueDaySaidOn ? String(t.dueDaySaidOn) : null, t.dueDayConfirm) } : {};
}

export function splitTabs(rows: Task[], nowMs = Date.now()): { tasks: TaskRow[]; reminders: ReminderRow[] } {
  const open = rows.filter((t) => t.status !== "done" && t.status !== "merged" && t.status !== "cancelled" && t.removedAt == null && t.scheduledActionName == null);
  const taskRows = open.filter((t) => !t.reminder).sort(byPriorityThenDue).map((t): TaskRow => {
    const kind = taskKindOf(t);
    const due = when(t.dueAt);
    return {
      // What it waits on rides in its detail line (tasks that close themselves): the installed phone shows it with no update.
      id: t.id, title: t.title, detail: withTieLine(t), priority: priorityOf(t.priority), kind, kindLabel: KIND_LABEL[kind],
      due: iso(t.dueAt), overdue: due !== null && due < nowMs, captured: !!t.capturedFrom,
      ...(t.dueDay ? { dayOnly: t.dueDay } : {}), ...daySaidOf(t),
      ...((t as { doneAsks?: TaskRow["doneAsks"] }).doneAsks ? { doneAsks: (t as { doneAsks?: TaskRow["doneAsks"] }).doneAsks } : {}),
    };
  });
  const reminders = open.filter((t) => t.reminder)
    .sort((a, b) => (when(a.dueAt) ?? Infinity) - (when(b.dueAt) ?? Infinity))
    .map((t): ReminderRow => ({ id: t.id, title: t.title, detail: withTieLine(t), at: iso(t.dueAt), rang: !!t.remindedAt, ...(t.dueDay ? { dayOnly: t.dueDay } : {}), ...daySaidOf(t) }));
  return { tasks: taskRows, reminders };
}

/**
 * Who is reading, and the names of the people on the account (New feature 83), so a line says
 * "You" to the person who did it and their name to everyone else. Without it (one person on
 * the account, or our staff's view) a person's line says "You", as it always has.
 */
export type DoneReader = { viewer: number | null; holder: number | null; names: Map<number, string> };

/** Pure. */
export function whoSaid(who: Who, userId: number | null | undefined, reader?: DoneReader): string {
  if (who !== "owner" || !reader) return WHO_LABEL[who];
  // A line from before people could be added is the holder's.
  const by = userId ?? reader.holder;
  if (by == null || by === reader.viewer) return WHO_LABEL.owner;
  return reader.names.get(by) ?? "Someone on your account";
}

export function doneRows(lines: Array<{ id: number; what: string; who: string; kind: string; createdAt: unknown; link: string | null; userId?: number | null }>, reader?: DoneReader): DoneRow[] {
  return lines.map((l) => {
    // parse-only: a typed role enum
    const who = (["crew", "owner", "manager"] as const).includes(l.who as Who) ? (l.who as Who) : "crew";
    return { id: l.id, what: l.what, who, whoLabel: whoSaid(who, l.userId, reader), kind: l.kind, at: iso(l.createdAt) ?? new Date(0).toISOString(), link: l.link };
  });
}
