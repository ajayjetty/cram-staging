/**
 * A LEASE'S DAYS, AND WHETHER ITS TENANT IS IN PLACE (Bug 175).
 *
 * A tenant whose lease starts in the future was counted as in the building from the day he was
 * put on file: "2 tenants in place ... rent roll $11,800" with $9,000 of it from a lease that
 * starts in 2099. The column has "future"; nothing set it, and nothing read it.
 *
 * In place is READ BY DATE, never by a job that might not run: a lease that starts after today
 * is "future" (not in place, not in today's rent roll, not behind on rent, named separately as
 * "starts <date>"), and on its start day it is current without anyone touching it. The status
 * written with it is a record of what was true that day; the date decides.
 *
 * Its own small file with no database in it, so the store, the book and the building's file can
 * all read it and none imports another for it.
 */
import { monthAndDay, safeZone } from "../../timezone";

/**
 * A DAY AS A LEASE'S OWN TERMS WRITE IT (the terms kept by lease_terms: a rent step's "from", an option's notice day).
 * Never read for a tenancy's own start or end: those are leaseStartOn and leaseEndOn (g5-rent).
 *
 * A day as it was written on a lease: "2028-10-31", "10/31/2028", "October 31 2028", "31 October
 * 2028", or a month and a year. A format reader; null when it is none of these.
 *
 * A MONTH AND A YEAR IS A DIFFERENT DAY AT EACH END OF A LEASE. "Lease to June 2028" runs to
 * June's last day; "from October 2026" starts on October's first. Read as the last day, a start
 * of "October 2026" kept the tenant out of the rent roll until October 31 (found by review, 10-01).
 *
 * TWO DIGITS OF A YEAR: the century nearer to today. "6/1/98" read as 2098, a lease that had
 * not started for seventy years, and its tenant left the rent roll (the same review). A year
 * more than fifty years ahead is the last century's.
 */
export function leaseDay(written: string | null | undefined, edge: "start" | "end" = "end", now: Date = new Date()): string | null {
  const s = String(written ?? "").trim();
  if (!s) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const ok = (y: number, m: number, d: number) => (y > 1990 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() ? `${y}-${pad(m)}-${pad(d)}` : null);
  const century = (yy: number) => (2000 + yy > now.getUTCFullYear() + 50 ? 1900 + yy : 2000 + yy);
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return ok(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s))) return ok(m[3].length === 2 ? century(+m[3]) : +m[3], +m[1], +m[2]);
  const named = monthAndDay(s);
  if (named?.year) return ok(named.year, named.month, named.day);
  // A month and a year: a lease runs to the month's last day, and starts on its first.
  if ((m = /^([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(s))) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    return month ? ok(+m[2], month, edge === "start" ? 1 : new Date(Date.UTC(+m[2], month, 0)).getUTCDate()) : null;
  }
  return null;
}

export type LeaseState = "past" | "future" | "current";

/**
 * Where a tenancy stands today. "past" is his word (the keys are back). Otherwise the start DAY decides (leaseStartOn,
 * YYYY-MM-DD as Claude typed it or the import's date cell; g5-rent): after today is "future", today or before is
 * "current". With no start day on file, the status as written stands; his words for the start are never read for it.
 * `today` is the business's own day, "YYYY-MM-DD". Pure.
 */
export function leaseState(t: { status: string; leaseStartOn?: string | null }, today: string): LeaseState {
  if (t.status === "past") return "past";
  const start = t.leaseStartOn ?? null;
  if (start) return start > today ? "future" : "current";
  return t.status === "future" ? "future" : "current";
}

/** True when the tenant is in the building today. Pure. */
export const inPlace = (t: { status: string; leaseStartOn?: string | null }, today: string): boolean => leaseState(t, today) === "current";

/** The business's own day, "YYYY-MM-DD". */
export const dayIn = (tz: string, now: Date = new Date()): string => {
  return now.toLocaleDateString("en-CA", { timeZone: safeZone(tz) });
};
