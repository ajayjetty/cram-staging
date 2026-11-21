/**
 * Timezone helpers. Times are interpreted and displayed in the OWNER's own
 * timezone (the browser sends its IANA zone with each chat message). The weak
 * routing model must NOT do offset/DST math: it emits a wall-clock and the
 * SERVER converts it to an absolute UTC instant here, for whatever zone the
 * owner is in.
 *
 * A ZONE NOT ON FILE IS NEVER A DEFAULT (BUILD-1031 rule 4, the desk's ruling 10-30): safeZone is the one rule. A zone that is empty or
 * not a real zone stops what dates or schedules with "Your time zone is not set" (zone.ts NO_TIME_ZONE); a caller that only shows a time
 * passes shownZone, which names no zone when none is set; a job over many businesses skips one with none (hasZone) and logs it.
 */
import { TRPCError } from "@trpc/server";

/** What he reads when his business has no time zone on file: set at sign-up and in Settings. */
export const NO_TIME_ZONE = "Your time zone is not set. Set it in Settings, then try again.";

/** True when `tz` is a real IANA zone the runtime knows. Unlike safeZone, does not
 *  substitute a default zone, used to decide whether a browser-supplied zone is worth storing. */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Whether `tz` is a time zone on file: not empty, and a real IANA zone. */
export function hasZone(tz?: string | null): tz is string {
  const z = String(tz ?? "").trim();
  return !!z && isValidTimezone(z);
}

/** The business's zone, for anything that dates or schedules: a zone not on file throws his words, never a default. */
export function safeZone(tz?: string | null): string {
  if (!hasZone(tz)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: NO_TIME_ZONE });
  return String(tz).trim();
}

/**
 * THE TEAM'S OWN ZONE: the Cram team's day for its own spend and usage (the visitor chat's daily spend, model credit, turn cost,
 * usage stamps). Not a business's value: a business's zone is safeZone or shownZone above, never this.
 */
// rule4-ok: the team's own zone, a fixed fact of the team, never a business's zone
export const TEAM_ZONE = "America/Los_Angeles";

/** The zone option for a time that is only shown: the business's zone when on file; none named when not (never a default). */
export function shownZone(tz?: string | null): { timeZone?: string } {
  return hasZone(tz) ? { timeZone: String(tz).trim() } : {};
}

/** Minutes that `tz` is behind UTC at the given instant (e.g. 420 PDT, -330 IST). */
function zoneOffsetMinutes(at: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = dtf.formatToParts(at).reduce<Record<string, string>>((a, x) => { a[x.type] = x.value; return a; }, {});
  const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +(p.hour === "24" ? "0" : p.hour), +p.minute, +p.second);
  return Math.round((at.getTime() - asIfUtc) / 60000);
}

/** Convert a wall-clock in `tz` (e.g. "2026-06-29T10:00") to the absolute UTC instant. */
export function wallClockToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const naiveUtc = Date.UTC(y, mo - 1, d, h, mi);
  const off = zoneOffsetMinutes(new Date(naiveUtc), tz);
  let result = naiveUtc + off * 60000;
  const off2 = zoneOffsetMinutes(new Date(result), tz); // correct across a DST boundary
  if (off2 !== off) result = naiveUtc + off2 * 60000;
  return new Date(result);
}

/**
 * THE DAY AND TIME CLAUDE TYPED, OR NOTHING (the desk, 10-10, on his rule of 10-09: "real-world dates, not made-up
 * dates"). This handed anything that was not year-month-day to the language's own loose reader, which makes a
 * date out of almost any words: "October 13" became October 13 of the year 2001, "Tuesday at 2" became February
 * 1, 2001, and a task was filed and an appointment booked on that day. And a real date followed by a time it
 * could not read ("2026-10-13 2pm") was written as 9:00 AM. Now only a date is a date:
 * - a whole ISO day and time with its zone ("2026-10-13T14:00Z", "2026-10-13T14:00:00-07:00") is trusted;
 * - a bare day, or a day and a clock time ("2026-10-13", "2026-10-13T14:00", "2026-10-6 9:00"), is that
 *   wall-clock in `tz`;
 * - anything else, anything after the day that is not a clock time, and a day the month does not have, is
 *   null: the caller refuses and says which day was not understood.
 * `timeGiven` says whether a clock time came with the day: a day alone is read as 9:00 AM, and a caller that
 * must never use a time he did not give (an appointment) asks for one.
 */
export function readDayTime(raw: string | null | undefined, tz?: string | null): { at: Date; timeGiven: boolean } | null {
  if (!raw) return null;
  const zone = safeZone(tz);
  const s = raw.trim();
  const realDay = (y: number, mo: number, d: number) => mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
  // parse-only: a whole ISO day and time that carries its own zone.
  const z = s.match(/^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:[zZ]|[+-]\d{2}:?\d{2})$/);
  if (z) {
    if (!realDay(+z[1], +z[2], +z[3])) return null;
    const at = new Date(s);
    return isNaN(at.getTime()) ? null : { at, timeGiven: true };
  }
  // parse-only: the digits of an ISO date (and time) Claude typed, and nothing after them. Forgiving about
  // padding ("2026-10-6T9:00" counts); a day the month does not have ("2026-02-30") is no date.
  // parse-only: ISO date format
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d{1,9})?)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  if (!realDay(+y, +mo, +d)) return null;
  if (h && (+h > 23 || +mi > 59)) return null;
  return { at: wallClockToUtc(+y, +mo, +d, h ? +h : 9, mi ? +mi : 0, zone), timeGiven: !!h };
}

/** For Claude alone, in the note of a refusal: how a day he said becomes the date to type. */
export const HOW_TO_TYPE_A_DAY = "the date and the clock time themselves, worked out by you from what he said and the NOW you are told";

/** The same, as the moment alone (see readDayTime). Null when what came is not a date. */
export function resolveDueAt(raw: string | null | undefined, tz?: string | null): Date | null {
  return readDayTime(raw, tz)?.at ?? null;
}

/**
 * The END of the ISO day Claude typed (23:59 in the owner's zone): an offer's or a block's last
 * day. Null when nothing ISO-shaped was passed; a time after the day is ignored. Parse-only.
 */
export function endOfDay(raw: unknown, tz?: string | null): Date | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (!m) return null;
  return resolveDueAt(`${m[1]}-${m[2]}-${m[3]}T23:59`, tz);
}

/** A day with no time, "2026-10-14" as "Wed, Oct 14, 2026": the calendar day itself, no zone to move it. Pure. */
export function sayDayOnly(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
}


/** Owner-facing format in their zone, e.g. "Mon, Jun 29, 2026, 10:00 AM GMT+5:30". */
export function formatInZone(date: Date | string | null | undefined, tz?: string | null): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone(tz), weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(d);
}

/**
 * How far a date is from today, in the owner's calendar: "today", "tomorrow", "in 3 days",
 * "yesterday", "2 days overdue". Computed here because the model does not compare dates:
 * given a task due Thursday and asked on Monday "what do I need to do today?", it listed
 * Thursday's call as today's.
 */
export function relativeDayLabel(date: Date | string, tz?: string | null, now: Date = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";
  const zone = safeZone(tz);
  const a = zoneParts(now, zone);
  const b = zoneParts(d, zone);
  const days = Math.round((Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d)) / 86_400_000);
  if (days === 0) return d.getTime() < now.getTime() ? "today, time already passed" : "today";
  if (days === 1) return "tomorrow";
  if (days > 1) return `in ${days} days`;
  return days === -1 ? "yesterday, overdue" : `${-days} days overdue`;
}

/** The Y/M/D/H/M wall-clock components of `at` in `tz`. */
export function zoneParts(at: Date, tz: string) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(at).reduce<Record<string, string>>((a, x) => { a[x.type] = x.value; return a; }, {});
  return { y: +p.year, mo: +p.month, d: +p.day, h: +(p.hour === "24" ? "0" : p.hour), mi: +p.minute };
}

/**
 * Next run strictly AFTER `after` for a WEEKLY schedule on `daysOfWeek`
 * (0=Sun … 6=Sat) at local `h:mi` in `tz`. Empty/owner-omitted days → every day
 * (i.e. "daily"). Returns null if nothing matches within two weeks (shouldn't
 * happen for a valid schedule). Used by the recurring scheduler to re-arm a task.
 */
export function nextWeeklyRun(daysOfWeek: number[] | undefined, h: number, mi: number, tz: string | null | undefined, after: Date = new Date()): Date | null {
  const zone = safeZone(tz);
  const days = (daysOfWeek && daysOfWeek.length) ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
  for (let add = 0; add <= 14; add++) {
    const cand = new Date(after.getTime() + add * 86_400_000);
    const cp = zoneParts(cand, zone);
    const dow = new Date(Date.UTC(cp.y, cp.mo - 1, cp.d)).getUTCDay();
    // parse-only: a weekday number in a typed list
    if (!days.includes(dow)) continue;
    const at = wallClockToUtc(cp.y, cp.mo, cp.d, h, mi, zone);
    if (at.getTime() > after.getTime() + 1000) return at; // strictly future
  }
  return null;
}

/**
 * The clock as Claude is told it, each turn: the owner's date, weekday and time in his zone.
 * Every date or time a tool takes is typed by Claude as ISO in this zone (the owner, 10-05:
 * "the model reads and understands everything"), and it can only do that knowing today.
 */
export function nowForClaude(tz?: string | null, now: Date = new Date()): string {
  const zone = safeZone(tz);
  const p = zoneParts(now, zone);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(now);
  return `NOW, in the owner's timezone (${zone}): ${weekday} ${day} ${pad(p.h)}:${pad(p.mi)}. `
    + `Every date or time you pass to a tool is ISO in this zone, worked out by you from his words: `
    + `a day as ${day}, a day and a time as ${day}T15:00.`;
}

// ── HELD FOR THE REAL-ESTATE LANE ONLY (horizontal hardcoding audit, 10-05) ──────────────
// monthAndDay reads a month and day out of a short date Claude passed. Every tool takes an ISO
// date Claude typed (resolveDueAt); this stays only for the real-estate callers that still read
// a short date shape (leaseDay.ts, brokerCheck.ts). Delete it with the last of them.

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/**
 * A month named with a day, and a year when one was said: "november 3", "3rd of november",
 * "nov 3, 2027". A format, read from the phrase the caller was handed. Month is 1 to 12.
 */
export function monthAndDay(text: string): { month: number; day: number; year?: number } | null {
  const s = (text || "").toLowerCase();
  const MON = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
  // parse-only: a date format (month name and day)
  const after = new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*:)(?:,?\\s+(\\d{4})\\b)?`).exec(s);
  // parse-only: a date format (day and month name)
  const before = after ? null : new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}(?:,?\\s+(\\d{4})\\b)?`).exec(s);
  const m = after ? { mon: after[1], day: after[2], year: after[3] } : before ? { mon: before[2], day: before[1], year: before[3] } : null;
  if (!m) return null;
  const month = MONTH_NAMES.indexOf(m.mon) + 1;
  const day = Number(m.day);
  if (month < 1 || day < 1 || day > 31) return null;
  return { month, day, ...(m.year ? { year: Number(m.year) } : {}) };
}

