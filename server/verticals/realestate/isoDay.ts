import { wallClockToUtc } from "../../timezone";

/**
 * A DAY AS CLAUDE PASSES IT: YYYY-MM-DD (the owner, 10-05: no pattern code reads his words). Claude
 * turns "by October 31", "Friday" or "tomorrow" into the date itself, and asks him when a day is
 * not one date ("within 21 days of move-out", "next Friday" said two ways). Code checks only the
 * shape and that the day is real. Null otherwise. Pure.
 */
export function isoDay(raw: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? m[0] : null;
}

/** What a tool tells Claude when a day is not in that shape. */
export const DAY_SHAPE = "Pass the day as YYYY-MM-DD (the date itself, worked out from what he said); when what he said is not one date, ask him which day.";

/**
 * A TIME AS CLAUDE PASSES IT: YYYY-MM-DDTHH:MM, the wall clock in the business's zone (the audit,
 * 10-05: no words are read for a time). The moment it is, or null when it is not that shape or not
 * a real date and time. Pure.
 */
export function isoLocalTime(raw: string | null | undefined, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m || !isoDay(`${m[1]}-${m[2]}-${m[3]}`)) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (h > 23 || mi > 59) return null;
  return wallClockToUtc(y, mo, d, h, mi, tz);
}


/**
 * A DAY OR A TIME CLAUDE PASSED, AS A PERSON READS IT (break 64, 10-05: "best and final offer by
 * 2026-10-09T17:00" went out in copy to companies). YYYY-MM-DD reads "Friday, October 9";
 * YYYY-MM-DDTHH:MM, a wall-clock time in the business's zone, reads "Friday, October 9 at 5:00 PM".
 * Anything else is returned as given (parse-only: the shape of a date Claude typed, never its words).
 * Every place a stored or passed ISO day or time is written into text he or a company reads goes
 * through here. `year`: the year is said too ("Monday, June 30, 2031"), for a day years away,
 * such as a lease's notice date (t6a, 10-05). Pure.
 */
export function sayIsoForPeople(raw: string | null | undefined, tz: string, opts: { year?: boolean } = {}): string {
  const s = String(raw ?? "").trim();
  const y = opts.year ? { year: "numeric" as const } : {};
  const day = isoDay(s);
  if (day) return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", ...y, timeZone: "UTC" });
  const at = isoLocalTime(s, tz);
  if (!at) return s;
  const date = at.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", ...y, timeZone: tz });
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  return `${date} at ${time}`;
}
