/**
 * Recurrence, E3 of the backlog plan (Next Phase - Planning Phase/PLAN-build-the-backlog.md).
 *
 * The blocker was structural: `runDueScheduledActions` re-armed a scheduled task only when
 * `rec.freq === "weekly"`, so every monthly and quarterly row in the catalog (the newsletter,
 * the GEO re-scan, the page refresh) was impossible however good its handler. This module is
 * the ONE place a recurrence rule is read: what the next run is, whether the rule has ended,
 * how the rule reads to an owner, and the rule a catalog cadence turns into.
 *
 * Pure. Every time is computed in the business's own zone via server/timezone.ts, so a
 * "monthly on the 9th at 9:00" job fires at 9:00 in Mumbai for a Mumbai owner and at 9:00 in
 * Redwood City for one there, and a re-arm never drifts: the next run is derived from the
 * rule, not from "now plus a month".
 */
import { formatInZone, nextWeeklyRun, safeZone, wallClockToUtc, zoneParts } from "./timezone";

export type Freq = "once" | "daily" | "weekly" | "monthly" | "quarterly";

/** The cadences a catalog row may declare (shared/playbooks/types.ts `cadence`). */
export const CADENCES = ["daily", "weekly", "monthly", "quarterly"] as const;
export type Cadence = (typeof CADENCES)[number];

export type Recurrence = {
  freq: Freq;
  /** weekly (and daily = every day): 0=Sun … 6=Sat. Empty/absent on weekly = every day. */
  daysOfWeek?: number[];
  /** monthly / quarterly: 1–31, clamped to the month's length ("the 31st" runs on the 30th in June). */
  dayOfMonth?: number;
  h?: number;
  mi?: number;
  /** Kept for the Scheduler panel's edit form; `h`/`mi` are what the engine reads. */
  timeHHmm?: string;
  tz?: string;
  ends?: { type: "never" | "after" | "on"; count?: number; onISO?: string };
  runCount?: number;
};

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Next run strictly after `after` for a MONTHLY rule on `dayOfMonth` at local `h:mi`,
 * stepping `stepMonths` at a time (3 = quarterly). A day the month does not have clamps to
 * the month's last day rather than skipping the month, a "monthly on the 31st" job that
 * silently skipped June would be a job the owner thinks is running.
 */
export function nextMonthlyRun(
  dayOfMonth: number, h: number, mi: number, tz: string | null | undefined, after: Date, stepMonths = 1,
): Date | null {
  const zone = safeZone(tz);
  const cur = zoneParts(after, zone);
  const dom = Math.min(31, Math.max(1, Math.floor(dayOfMonth) || 1));
  const step = Math.max(1, stepMonths);
  for (let add = 0; add <= 24; add += step) {
    const y = cur.y + Math.floor((cur.mo - 1 + add) / 12);
    const mo = ((cur.mo - 1 + add) % 12) + 1;
    const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const at = wallClockToUtc(y, mo, Math.min(dom, daysInMonth), h, mi, zone);
    if (at.getTime() > after.getTime() + 1000) return at; // strictly future
  }
  return null;
}

/** The next run strictly after `after` under `rec`, or null for a one-time rule / no match. */
export function nextRun(rec: Recurrence, after: Date = new Date()): Date | null {
  const h = rec.h ?? 9;
  const mi = rec.mi ?? 0;
  switch (rec.freq) {
    case "once": return null;
    case "daily": return nextWeeklyRun(undefined, h, mi, rec.tz, after);
    case "weekly": return nextWeeklyRun(rec.daysOfWeek, h, mi, rec.tz, after);
    case "monthly": return nextMonthlyRun(rec.dayOfMonth ?? zoneParts(after, safeZone(rec.tz)).d, h, mi, rec.tz, after, 1);
    case "quarterly": return nextMonthlyRun(rec.dayOfMonth ?? zoneParts(after, safeZone(rec.tz)).d, h, mi, rec.tz, after, 3);
    default: return null;
  }
}

export type ReArm =
  | { next: Date; runCount: number }
  | { next: null; runCount: number; reason: "once" | "ended_by_count" | "ended_by_date" | "no_match" };

/**
 * What to do with a task that has just run: the next due time under its rule, or why it is
 * finished. `ends` keeps its meaning from the weekly-only code, "after N" counts runs
 * including this one; "on" stops when the NEXT run would land past the date.
 */
export function reArm(rec: Recurrence, now: Date = new Date()): ReArm {
  const runCount = (rec.runCount ?? 0) + 1;
  if (rec.freq === "once") return { next: null, runCount, reason: "once" };
  if (rec.ends?.type === "after" && !!rec.ends.count && runCount >= rec.ends.count) {
    return { next: null, runCount, reason: "ended_by_count" };
  }
  const next = nextRun(rec, now);
  if (!next) return { next: null, runCount, reason: "no_match" };
  if (rec.ends?.type === "on" && rec.ends.onISO) {
    const end = new Date(rec.ends.onISO).getTime();
    if (!isNaN(end) && next.getTime() > end) return { next: null, runCount, reason: "ended_by_date" };
  }
  return { next, runCount };
}

/** "Monthly on the 9th at 9:00 AM · until Dec 31", the rule as the owner reads it. */
export function describeRecurrence(rec: Recurrence, dueAt: Date, tz?: string | null): string {
  if (rec.freq === "once") return `One-time · ${formatInZone(dueAt, tz ?? rec.tz)}`;
  const time = rec.timeHHmm ?? (rec.h != null ? `${String(rec.h).padStart(2, "0")}:${String(rec.mi ?? 0).padStart(2, "0")}` : "");
  let s: string;
  if (rec.freq === "daily") s = "Every day";
  else if (rec.freq === "weekly") {
    const days = (rec.daysOfWeek && rec.daysOfWeek.length && rec.daysOfWeek.length < 7)
      ? rec.daysOfWeek.slice().sort((a, b) => a - b).map((d) => DOW[d]).join(", ")
      : "every day";
    s = `Weekly on ${days}`;
  } else {
    const dom = rec.dayOfMonth ?? zoneParts(dueAt, safeZone(tz ?? rec.tz)).d;
    s = `${rec.freq === "quarterly" ? "Every 3 months" : "Monthly"} on the ${ordinal(dom)}`;
  }
  if (time) s += ` at ${time}`;
  if (rec.ends?.type === "after" && rec.ends.count) s += ` · ${rec.ends.count}×`;
  else if (rec.ends?.type === "on" && rec.ends.onISO) s += ` · until ${formatInZone(new Date(rec.ends.onISO), tz ?? rec.tz)}`;
  return s;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/**
 * The rule a catalog cadence becomes when a recurring goal step registers its job: 9:00 in
 * the business's zone, anchored on TODAY, weekly on this weekday, monthly on this day of
 * the month (capped at the 28th so the anchor exists in every month). The step ran today;
 * the next run is one cadence on.
 */
export function recurrenceForCadence(cadence: Cadence, tz: string | null | undefined, now: Date = new Date()): Recurrence {
  const zone = safeZone(tz);
  const cur = zoneParts(now, zone);
  const dow = new Date(Date.UTC(cur.y, cur.mo - 1, cur.d)).getUTCDay();
  const base: Recurrence = { freq: cadence, h: 9, mi: 0, timeHHmm: "09:00", tz: zone, ends: { type: "never" }, runCount: 0 };
  if (cadence === "weekly") base.daysOfWeek = [dow];
  if (cadence === "monthly" || cadence === "quarterly") base.dayOfMonth = Math.min(28, cur.d);
  return base;
}

/**
 * A TASK'S SCHEDULE, FROM ITS TYPED COLUMNS (G3.5: no JSON): how often, which days, the time and zone, when it ends and
 * how many runs so far. Null when it repeats on no schedule. Pure.
 */
export type RecurrenceCols = {
  recurrenceFreq: string | null; recurrenceWeekdays: number[] | null; recurrenceDayOfMonth: number | null; recurrenceTime: string | null;
  recurrenceZone: string | null; recurrenceEnds: string | null; recurrenceEndsAfter: number | null; recurrenceEndsOn: string | null; recurrenceRunCount: number | null;
};
const FREQS: readonly Freq[] = ["once", "daily", "weekly", "monthly", "quarterly"];
export function recurrenceOf(t: Partial<RecurrenceCols>): Recurrence | null {
  const freq = FREQS.find((f) => f === t.recurrenceFreq);
  if (!freq) return null;
  // parse-only: our own HH:MM column
  const hm = /^(\d{1,2}):(\d{2})$/.exec(t.recurrenceTime ?? "");
  const ends = t.recurrenceEnds === "after" || t.recurrenceEnds === "on" || t.recurrenceEnds === "never" ? t.recurrenceEnds : null;
  return {
    freq,
    ...(t.recurrenceWeekdays ? { daysOfWeek: t.recurrenceWeekdays } : {}),
    ...(t.recurrenceDayOfMonth != null ? { dayOfMonth: t.recurrenceDayOfMonth } : {}),
    ...(hm ? { h: +hm[1], mi: +hm[2], timeHHmm: t.recurrenceTime! } : {}),
    ...(t.recurrenceZone ? { tz: t.recurrenceZone } : {}),
    ...(ends ? { ends: { type: ends, ...(t.recurrenceEndsAfter != null ? { count: t.recurrenceEndsAfter } : {}), ...(t.recurrenceEndsOn ? { onISO: t.recurrenceEndsOn } : {}) } } : {}),
    runCount: t.recurrenceRunCount ?? 0, // rule4-ok: a run counter the scheduler itself keeps and increments
  };
}

/** A schedule as the task's typed columns. Pure. */
export function recurrenceValues(rec: Recurrence): RecurrenceCols {
  const time = rec.timeHHmm ?? (rec.h != null ? `${String(rec.h).padStart(2, "0")}:${String(rec.mi ?? 0).padStart(2, "0")}` : null);
  return {
    recurrenceFreq: rec.freq, recurrenceWeekdays: rec.daysOfWeek?.length ? rec.daysOfWeek : null, recurrenceDayOfMonth: rec.dayOfMonth ?? null,
    recurrenceTime: time, recurrenceZone: rec.tz ?? null, recurrenceEnds: rec.ends?.type ?? null, recurrenceEndsAfter: rec.ends?.count ?? null,
    recurrenceEndsOn: rec.ends?.onISO ? rec.ends.onISO.slice(0, 10) : null, recurrenceRunCount: rec.runCount ?? 0,
  };
}
