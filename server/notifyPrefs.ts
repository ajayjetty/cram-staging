/**
 * WHICH NOTIFICATIONS REACH HIS PHONE, AND WHEN (the owner's phone redesign, 10-22; migration 0140).
 *
 * Four kinds, told apart by a typed `kind` the sender passes, never by a notification's words:
 *   waiting           something waits for his yes (a held step: heldId)
 *   work_done         work behind the conversation finished (threadId)
 *   reminder          a reminder due, 15 minutes before its time (taskId)
 *   knowledge_prompt  the daily "Anything happen yesterday?" (scheduled on his phone; kept here so the server knows it)
 * Each one on or off, and quiet hours, are typed columns on his login (users.notify*), set by the phone (mobile.setNotifyPrefs).
 * A kind he never chose is sent, as before the choices existed; only his own "off" stops it. Quiet hours stop every
 * notification of his account to his phones while they last, in his zone.
 */
import { eq } from "drizzle-orm";
import { inList } from "./inList";
import { users } from "../drizzle/schema";
import { getDb } from "./db";
import { isValidTimezone } from "./timezone";

export const NOTIFY_KINDS = ["waiting", "work_done", "reminder", "knowledge_prompt"] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

/** A time of day, typed: hour 0-23, minute 0-59. */
export type DayTime = { hour: number; minute: number };

/** His choices as stored: a kind is null while he never chose; quiet hours null when he has none. */
export type NotifyPrefs = {
  kinds: Record<NotifyKind, boolean | null>;
  dailyAt: DayTime | null;
  quietFrom: DayTime | null;
  quietTo: DayTime | null;
  timezone: string | null;
};

const COLUMN: Record<NotifyKind, "notifyWaiting" | "notifyWorkDone" | "notifyReminder" | "notifyKnowledgePrompt"> = {
  waiting: "notifyWaiting", work_done: "notifyWorkDone", reminder: "notifyReminder", knowledge_prompt: "notifyKnowledgePrompt",
};

const timeOf = (v: unknown): DayTime | null => {
  const m = typeof v === "string" ? v.match(/^(\d{2}):(\d{2})/) : null; // parse-only: Postgres's own "HH:MM:SS" for a time column
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
};
const timeText = (t: DayTime): string => `${String(t.hour).padStart(2, "0")}:${String(t.minute).padStart(2, "0")}:00`;

/** Each login's choices, by its id; a login with none on file is absent. Throws when they cannot be read. */
export async function prefsOf(userIds: number[]): Promise<Map<number, NotifyPrefs>> {
  const ids = Array.from(new Set(userIds.filter((n) => Number.isInteger(n) && n > 0)));
  const out = new Map<number, NotifyPrefs>();
  const db = await getDb();
  if (!db || !ids.length) return out;
  const rows = await db.select({
    id: users.id, notifyWaiting: users.notifyWaiting, notifyWorkDone: users.notifyWorkDone, notifyReminder: users.notifyReminder,
    notifyKnowledgePrompt: users.notifyKnowledgePrompt, notifyDailyAt: users.notifyDailyAt, notifyQuietFrom: users.notifyQuietFrom,
    notifyQuietTo: users.notifyQuietTo, notifyTimezone: users.notifyTimezone,
  }).from(users).where(inList(users.id, ids));
  for (const r of rows) {
    out.set(r.id, {
      kinds: { waiting: r.notifyWaiting, work_done: r.notifyWorkDone, reminder: r.notifyReminder, knowledge_prompt: r.notifyKnowledgePrompt },
      dailyAt: timeOf(r.notifyDailyAt), quietFrom: timeOf(r.notifyQuietFrom), quietTo: timeOf(r.notifyQuietTo), timezone: r.notifyTimezone,
    });
  }
  return out;
}

/** The time of day it is now in a zone. Pure but for the clock it is given. */
export function timeIn(zone: string, now: Date): DayTime {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { hour: n("hour") % 24, minute: n("minute") };
}

/** Whether a time falls inside quiet hours that may run past midnight; equal ends are no quiet hours. Pure. */
export function inQuiet(from: DayTime, to: DayTime, at: DayTime): boolean {
  const m = (t: DayTime) => t.hour * 60 + t.minute;
  const a = m(from), b = m(to), x = m(at);
  if (a === b) return false;
  return a < b ? x >= a && x < b : x >= a || x < b;
}

/**
 * WHY A NOTIFICATION DOES NOT GO TO THIS LOGIN'S PHONES NOW, OR NULL WHEN IT GOES. "off": he turned its kind off; "quiet": it
 * is inside his quiet hours, in his zone. No choices on file, or a kind he never chose: it goes. Pure.
 */
export function heldBack(p: NotifyPrefs | undefined, kind: NotifyKind | undefined, now: Date): "off" | "quiet" | null {
  if (!p) return null;
  if (kind && p.kinds[kind] === false) return "off";
  if (p.quietFrom && p.quietTo && p.timezone && isValidTimezone(p.timezone) && inQuiet(p.quietFrom, p.quietTo, timeIn(p.timezone, now))) return "quiet";
  return null;
}

/** His choices from the phone, kept on his login: every kind, the daily time, quiet hours or none, and their zone. */
export async function setPrefs(userId: number, p: { kinds: Record<NotifyKind, boolean>; dailyAt: DayTime; quietFrom: DayTime | null; quietTo: DayTime | null; timezone: string }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(users).set({
    [COLUMN.waiting]: p.kinds.waiting, [COLUMN.work_done]: p.kinds.work_done, [COLUMN.reminder]: p.kinds.reminder, [COLUMN.knowledge_prompt]: p.kinds.knowledge_prompt,
    notifyDailyAt: timeText(p.dailyAt),
    notifyQuietFrom: p.quietFrom ? timeText(p.quietFrom) : null,
    notifyQuietTo: p.quietTo ? timeText(p.quietTo) : null,
    notifyTimezone: p.timezone,
    notifyPrefsAt: new Date(),
  }).where(eq(users.id, userId));
}
