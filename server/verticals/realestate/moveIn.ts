/**
 * THE MOVE-IN DATE AGAINST WHEN EACH SPACE IS FREE (Improvement 27;
 * Next Phase - Planning Phase/PLAN-improvement-27-move-in.md).
 *
 * "He'd like to be in by January" was saved and never used: the requirement reader had no
 * date, and the export's own Occupancy column ("Immediately", "30 Days", a date) was listed
 * under "Columns I did not use". Both are formats, read here in code, the way money and size
 * are read: nothing decides what the owner meant.
 *
 *   "by January"          free on or before January 1 (the owner's rule, 09-28)
 *   "in January"          free by January 31
 *   "by the end of March" free by March 31
 *   "by 1/15", "by March 1, 2027", "in Q1", "by Q2"
 *
 * Only calendar dates. "Within 60 days" and "asap" are not read: a client's needs are saved
 * as the owner's sentence and read again later, and a date counted from "today" would move
 * every time it was read. "Immediately" is not read either: "immediately off 880" is a place.
 *
 * A space free by the date fits. One free after it ranks lower, or is ruled out when the date
 * is a must-have, with the reason in words. One whose availability is not stated is never
 * ruled out: it is flagged, as every other gap is.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const startOfDay = (d: Date) => day(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const addDays = (d: Date, n: number) => new Date(startOfDay(d).getTime() + n * 86_400_000);
const addMonths = (d: Date, n: number) => {
  const s = startOfDay(d);
  const m = s.getUTCMonth() + n;
  const y = s.getUTCFullYear() + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return day(y, mm, Math.min(s.getUTCDate(), lastDay(y, mm)));
};

/** "January 1, 2027": how a date is said back to the owner. No dashes. */
export function sayDay(d: Date): string {
  return `${MONTHS[d.getUTCMonth()][0].toUpperCase()}${MONTHS[d.getUTCMonth()].slice(1)} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** Today's date where the business is (Pacific by default), as a UTC midnight. */
function todayAt(now: Date, zone: string): Date {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return day(get("year"), get("month") - 1, get("day"));
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * When a space is free, from the export's availability cell when it is written as a date
 * ("10/1/2026", "2026-10-01"). Anything else ("30 Days", "Immediately", "Negotiable", a blank) is
 * null here and shown as the sheet writes it: no word is read as a date (the audit, 10-05).
 */
export function availableOn(cell: string | null | undefined, _asOf: Date = new Date()): Date | null {
  oldPathCalled("availableOn");
  const c = String(cell ?? "").trim().toLowerCase();
  if (!c) return null;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(c);
  if (us) {
    const m = Number(us[1]) - 1, d = Number(us[2]);
    if (m >= 0 && m <= 11 && d >= 1 && d <= 31) return day(fullYear(us[3]), m, Math.min(d, lastDay(fullYear(us[3]), m)));
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(c);
  if (iso) return day(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  return null;
}


// ── Scoring ──────────────────────────────────────────────────────────────────────

type Opt = { label: string; attributes: Record<string, unknown> };
type Crit = { attribute: string; label: string; direction: "higher" | "lower" | "match"; weight: number; mustHave?: boolean; by?: string };

/** The move-in criterion of a requirement, when it has one. */
export function moveInOf<C extends Crit>(criteria: C[]): (C & { by: string }) | null {
  const c = criteria.find((x) => x.attribute === "availableBy" && typeof x.by === "string");
  return c ? (c as C & { by: string }) : null;
}

/** 1 when free by the date, 0 when after it, null when the export does not say. */
export function fitsMoveIn(freeFrom: unknown, by: string): 1 | 0 | null {
  if (typeof freeFrom !== "string" || !freeFrom) return null;
  return freeFrom <= by ? 1 : 0;
}

/**
 * The options and criteria scoring reads: each option gains `moveInFit`, and the move-in
 * criterion is scored on it as a preference (a fitting space scores higher, one not stated
 * sits in the middle). Whether a late space is ruled out is settled after, in words.
 */
export function withMoveIn<O extends Opt, C extends Crit>(options: O[], criteria: C[]): { options: O[]; criteria: C[] } {
  const mi = moveInOf(criteria);
  if (!mi) return { options, criteria };
  return {
    options: options.map((o) => ({ ...o, attributes: { ...o.attributes, moveInFit: fitsMoveIn(o.attributes.availableBy, mi.by) } })),
    criteria: criteria.map((c) => (c === mi
      ? ({ attribute: "moveInFit", label: c.label, direction: "higher", weight: c.weight } as unknown as C)
      : c)),
  };
}

type Ranked = {
  option: Opt; excludedBy?: string; unverified?: string[];
  /** Why a late space is ruled out on the move-in, kept even when something else ruled it out first. */
  moveInLate?: string;
  contributions?: Array<{ criterion: string; note?: string }>;
};

/**
 * After scoring: the move-in said in words on each option, a late space ruled out when the
 * date is a must-have, and a space whose availability is not stated flagged, never ruled out.
 * Ruled-out options move below the rest, in their order.
 */
export function settleMoveIn<R extends Ranked>(ranked: R[], mi: Crit & { by: string }): R[] {
  const by = new Date(`${mi.by}T00:00:00Z`);
  for (const r of ranked) {
    const from = typeof r.option.attributes.availableBy === "string" ? new Date(`${r.option.attributes.availableBy}T00:00:00Z`) : null;
    const said = String(r.option.attributes.availability ?? "").trim();
    const note = !from ? "not stated"
      : from <= by ? `free ${said ? `${said}, ` : ""}by ${sayDay(by)}`
      : `free from ${sayDay(from)}, after ${sayDay(by)}`;
    for (const c of r.contributions ?? []) if (c.criterion === mi.label) c.note = note;
    if (!mi.mustHave) continue;
    if (!from) {
      r.unverified = Array.from(new Set([...(r.unverified ?? []), mi.label]));
    } else if (from > by) {
      // Kept on the option too: a rent ruling cleared later (a lease structure difference)
      // must not bring a late space back.
      r.moveInLate = `free from ${sayDay(from)}${said ? ` (the export says "${said}")` : ""}, after the move-in by ${sayDay(by)}`;
      if (!r.excludedBy) r.excludedBy = r.moveInLate;
    }
  }
  const kept = ranked.filter((r) => !r.excludedBy);
  const out = ranked.filter((r) => r.excludedBy);
  ranked.splice(0, ranked.length, ...kept, ...out);
  return ranked;
}

/**
 * The day a count of days, weeks, months or years from today falls on ("within 12 months"),
 * counted from today where the business is, so it matches how sayFromToday counts it back.
 */
export function daysFromNow(count: number, unit: "day" | "week" | "month" | "year", now: Date, zone: string): Date {
  const today = todayAt(now, zone);
  if (unit === "month") return addMonths(today, count);
  if (unit === "year") return addMonths(today, count * 12);
  return addDays(today, unit === "week" ? count * 7 : count);
}

/**
 * How far off a day is, in plain words, counted here in the business's time zone so the model
 * never works it out from a bare date (Bug 327). Whole months first, then the days left over:
 * exactly twelve months is "12 months from today", a day more "12 months and 1 day from
 * today", a day less "11 months and 29 days from today". Never "more than".
 */
export function sayFromToday(by: string, now: Date, zone: string): string {
  const target = new Date(`${by}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return "";
  const today = todayAt(now, zone);
  const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return "already past";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  let months = (target.getUTCFullYear() - today.getUTCFullYear()) * 12 + target.getUTCMonth() - today.getUTCMonth();
  while (months > 0 && addMonths(today, months) > target) months -= 1;
  const left = Math.round((target.getTime() - addMonths(today, months).getTime()) / 86_400_000);
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  if (months === 0) return `${n(left, "day")} from today`;
  return `${left ? `${n(months, "month")} and ${n(left, "day")}` : n(months, "month")} from today`;
}
