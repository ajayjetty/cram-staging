/**
 * A DAY AS EXACT AS HE SAID IT (L65, the owner 10-25: "relative dates get stored as exact dates ('by spring', 'next June' -> June 30).
 * Keep them as stated, with the anchor date, or ask"). A date fact that can be said as a period keeps, beside its day, how exact it is
 * (typed: day, month, season, quarter or year) and the day he said it. The day kept is the period's FIRST day, as a listing's availability
 * already is (0096 availablePrecision); what it is compared with reads the period's last day. It is said as the period, never as a day he
 * did not give: "June 2027 (said Oct 25)", "spring 2027 (said Oct 22)". None (a record kept before 0172): the day, as it was kept.
 */
import { z } from "zod";
import { AsyncLocalStorage } from "node:async_hooks";
import { noteNotDated, type HisDay } from "./hisDay";

/**
 * THE DAY A WRITE IS MADE ON, IN HIS OWN TIME ZONE (plan 11-02 item 5, the owner: "the 'said on' date is stored in his time zone"): the
 * one store (entities/store.ts) sets it for each write from the business's own zone; a period's "said on" and the check that a period
 * said ahead has not already ended read it here (hisDay.ts, the one place today is worked out). With no zone on file it is none: the
 * write goes on, the day said stays empty, and the call's answer names it once (the desk's ruling 11-02); never a UTC day.
 */
/** The day of a write in his time zone, or why it has none (his zone is not on file). */
type WriteDay = HisDay;
const WRITE_DAY = new AsyncLocalStorage<WriteDay>();
export const withWriteDay = <T>(day: WriteDay, run: () => T): T => WRITE_DAY.run(day, run);
export const inWriteDay = (): boolean => WRITE_DAY.getStore() !== undefined;
/** Today in his zone for the write under way; none, named for the call's answer, when his zone is not on file. */
export function writeDay(): string | null {
  const at = WRITE_DAY.getStore();
  if (!at) throw new Error("a dated write was made outside the record store, so its day in his time zone is not known");
  if (at.day == null) { noteNotDated(at.why); return null; }
  return at.day;
}

export const DATE_PRECISIONS = ["day", "month", "season", "quarter", "half", "third", "year"] as const;
/**
 * A DAY AND HOW EXACT HE SAID IT, AS A TOOL TAKES IT (2.11a; the owner's month rule FIX3): day is YYYY-MM-DD, for a period said (a month, a
 * season, a year) its first day, with that precision. One declaration: save_round's dates (roundTools.ts DATE_ITEM) and tenant_notice's
 * move-out take it. check-dates-class-1031 reads it as a pair that takes a month.
 */
export const DATE_PAIR = { day: z.string(), precision: z.enum(DATE_PRECISIONS) };
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

const SEASON_OF_MONTH = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "fall", "fall", "fall", "winter"] as const;

/** The period a first day stands for, in words: "Jun 2027", "spring 2027", "Q2 2027", "2027"; a day: "Jun 1, 2027". Pure. */
export function periodSaid(day: string, precision: string | null | undefined): string {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (precision === "year") return String(y);
  if (precision === "quarter") return `Q${Math.floor(m / 3) + 1} ${y}`;
  if (precision === "season") return `${SEASON_OF_MONTH[m]} ${y}`;
  // "early next year" is the first third (Jan to Apr), "mid" the second, "late" the last; a half is H1 or H2.
  if (precision === "third") return `${m < 4 ? "early" : m < 8 ? "mid" : "late"} ${y}`;
  if (precision === "half") return `${m < 6 ? "first" : "second"} half of ${y}`;
  if (precision === "month") return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The day said with how exact it is and when he said it, for every screen and reply line. Pure. */
export function dateAsSaid(day: string, precision: string | null | undefined, saidOn: string | null | undefined, /** Its typed confirm flag (0182); none: by its precision. */ confirm?: boolean | null): string {
  const p = periodSaid(day, precision);
  if (!precision || precision === "day") return p;
  if (!toConfirm(precision, confirm)) return p;
  // AS SAID, WITH A PLAIN "TO CONFIRM" (the owner 10-25: "keep 'June 2027' as said with a 'confirm' flag"): no day was given.
  const on = saidOn ? new Date(`${String(saidOn).slice(0, 10)}T12:00:00Z`) : null;
  return on && !Number.isNaN(on.getTime()) ? `${p}, said ${on.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}, to confirm` : `${p}, to confirm`;
}

/** The SQL of a period's last day from its first day and precision (a season and a quarter are three months), for every comparison. */
export function periodEndSql(dayCol: string, precisionCol: string): string {
  return `(case ${precisionCol} when 'month' then (${dayCol}::date + interval '1 month' - interval '1 day')::date
    when 'season' then (${dayCol}::date + interval '3 months' - interval '1 day')::date
    when 'quarter' then (${dayCol}::date + interval '3 months' - interval '1 day')::date
    when 'third' then (${dayCol}::date + interval '4 months' - interval '1 day')::date
    when 'half' then (${dayCol}::date + interval '6 months' - interval '1 day')::date
    when 'year' then (${dayCol}::date + interval '1 year' - interval '1 day')::date
    else ${dayCol}::date end)`;
}

/** What the model is told for such a day: only a day he said; a period is passed as the period, typed; never a day he did not give. */
export const PERIOD_DAY_RULE = "Only a day he said. When he said a month, season, quarter or year (\"next June\", \"by March 2027\", \"by spring\", \"Q3\"), pass the period itself, typed ({year, month, precision month}); never a day he did not give, never the period's last day. Said with no year and no way to tell which: ask.";

const SEASONS = ["spring", "summer", "fall", "winter"] as const;
const THIRDS = ["early", "mid", "late"] as const;
/**
 * A DAY OR A PERIOD AS CLAUDE TYPES IT (the owner's order BUILD-1030, F3: "by March 2027" was passed as 2027-03-31 and kept as that day,
 * and "by June 2027" as June 30, on search #1738 and deal #411). The model passes what he said, typed: its year, its month, season,
 * quarter, half or third, and how exact it was; a day of the month only with precision day. Code makes the day kept from it (the period's
 * first day, as before). Each precision takes its own part and no other.
 */
type PeriodInput = { year: number; precision: DatePrecision; month?: number; day?: number; season?: (typeof SEASONS)[number]; quarter?: number; half?: number; third?: (typeof THIRDS)[number] };
const PART_OF: Record<DatePrecision, Array<keyof PeriodInput>> = { day: ["month", "day"], month: ["month"], season: ["season"], quarter: ["quarter"], half: ["half"], third: ["third"], year: [] };
const PARTS: Array<keyof PeriodInput> = ["month", "day", "season", "quarter", "half", "third"];
/** The day kept and its precision, from a typed period; or what is wrong with it, in plain words. Pure. */
export function periodOfInput(o: PeriodInput): { day: string; precision: DatePrecision } | { wrong: string } {
  const need = PART_OF[o.precision];
  if (!need) return { wrong: `precision is one of ${DATE_PRECISIONS.join(", ")}` };
  const missing = need.filter((k) => o[k] == null);
  const extra = PARTS.filter((k) => o[k] != null && need.indexOf(k) < 0);
  if (missing.length || extra.length) return { wrong: `precision ${o.precision} takes ${need.length ? need.join(" and ") : "the year alone"}${extra.length ? `, not ${extra.join(" or ")}` : ""}: a day of the month only with precision day, when he said that day` };
  const p2 = (n: number) => String(n).padStart(2, "0");
  const y = o.year;
  if (o.precision === "day") {
    const d = new Date(Date.UTC(y, o.month! - 1, o.day!));
    if (d.getUTCMonth() !== o.month! - 1) return { wrong: `${y}-${p2(o.month!)}-${p2(o.day!)} is no day` };
    return { day: `${y}-${p2(o.month!)}-${p2(o.day!)}`, precision: "day" };
  }
  if (o.precision === "month") return { day: `${y}-${p2(o.month!)}-01`, precision: "month" };
  if (o.precision === "season") return { day: `${y}-${({ spring: "03", summer: "06", fall: "09", winter: "12" })[o.season!]}-01`, precision: "season" };
  if (o.precision === "quarter") return { day: `${y}-${p2((o.quarter! - 1) * 3 + 1)}-01`, precision: "quarter" };
  if (o.precision === "half") return { day: `${y}-${o.half === 1 ? "01" : "07"}-01`, precision: "half" };
  if (o.precision === "third") return { day: `${y}-${({ early: "01", mid: "05", late: "09" })[o.third!]}-01`, precision: "third" };
  return { day: `${y}-01-01`, precision: "year" };
}
/**
 * A DAY AND HOW EXACT IT IS, AS THE TYPED PERIOD (the plan 11-02, step 4: save_search's move-in is a day and its precision, as save_round's
 * dates; the search's form takes the typed period): the inverse of periodOfInput, by the day's own year and month. Pure.
 */
export function periodInputOf(day: string, precision: DatePrecision): PeriodInput {
  const year = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  if (precision === "day") return { year, precision, month: m, day: Number(day.slice(8, 10)) };
  if (precision === "month") return { year, precision, month: m };
  if (precision === "season") return { year, precision, season: SEASON_OF_MONTH[m - 1] as (typeof SEASONS)[number] };
  if (precision === "quarter") return { year, precision, quarter: Math.floor((m - 1) / 3) + 1 };
  if (precision === "half") return { year, precision, half: m < 7 ? 1 : 2 };
  if (precision === "third") return { year, precision, third: m < 5 ? "early" : m < 9 ? "mid" : "late" };
  return { year, precision };
}
/** The typed period form the model fills (PeriodInput), checked part by part. */
export const PERIOD_INPUT = z.object({
  year: z.number().int().min(1900).max(2200).describe("The year he said or meant (\"next June\" said in October 2026 is 2027)."),
  precision: z.enum(DATE_PRECISIONS).describe("How exact he said it: day only when he said the day of the month (\"March 15\"); \"by March\" and \"end of March\" are month."),
  month: z.number().int().min(1).max(12).optional().describe("The month, 1 to 12, with precision month or day."),
  day: z.number().int().min(1).max(31).optional().describe("The day of the month, only with precision day."),
  season: z.enum(SEASONS).optional().describe("With precision season."),
  quarter: z.number().int().min(1).max(4).optional().describe("With precision quarter."),
  half: z.number().int().min(1).max(2).optional().describe("With precision half."),
  third: z.enum(THIRDS).optional().describe("With precision third: early, mid or late in the year."),
}).strict().superRefine((o, ctx) => { const r = periodOfInput(o as PeriodInput); if ("wrong" in r) ctx.addIssue({ code: "custom", message: r.wrong }); });
/**
 * THE TYPED PERIOD IN A STRICT TOOL'S FORM (plan 11-02, S3: every field required, none nullable, 0 optional and 0 unions): the year and
 * the precision, and each part its precision takes as a list of none or one, so a part not said is an item left out, never a null.
 * The same period as PERIOD_INPUT (periodOfStrict reads it back).
 */
export const STRICT_PERIOD = z.object({
  year: PERIOD_INPUT.shape.year, precision: PERIOD_INPUT.shape.precision,
  month: z.array(z.number().int().min(1).max(12)).max(1).describe("The month, 1 to 12, with precision month or day; else empty."),
  day: z.array(z.number().int().min(1).max(31)).max(1).describe("The day of the month, only with precision day; else empty."),
  season: z.array(z.enum(SEASONS)).max(1).describe("With precision season; else empty."),
  quarter: z.array(z.number().int().min(1).max(4)).max(1).describe("With precision quarter; else empty."),
  half: z.array(z.number().int().min(1).max(2)).max(1).describe("With precision half; else empty."),
  third: z.array(z.enum(THIRDS)).max(1).describe("With precision third: early, mid or late in the year; else empty."),
});
export type StrictPeriod = z.infer<typeof STRICT_PERIOD>;
/** A strict tool's period as the typed period (PeriodInput). Pure. */
export function periodOfStrict(p: StrictPeriod): PeriodInput {
  const out: PeriodInput = { year: p.year, precision: p.precision };
  if (p.month.length) out.month = p.month[0];
  if (p.day.length) out.day = p.day[0];
  if (p.season.length) out.season = p.season[0];
  if (p.quarter.length) out.quarter = p.quarter[0];
  if (p.half.length) out.half = p.half[0];
  if (p.third.length) out.third = p.third[0];
  return out;
}
const isPeriodInput = (v: unknown): v is PeriodInput => !!v && typeof v === "object" && !Array.isArray(v) && typeof (v as { year?: unknown }).year === "number" && typeof (v as { precision?: unknown }).precision === "string";

/**
 * A PERIOD AS CLAUDE TYPES IT (L148, the owner 10-25, third time: "next June" was passed as "2027-06", refused as no day, and passed again
 * as "2027-06-30"): the typed forms a period is written in, "YYYY-MM" a month, "YYYY-Qn" a quarter, "YYYY-spring" (summer, fall, winter)
 * a season, "YYYY" a year, read as the period's first day and its precision. A day "YYYY-MM-DD" is a day. Our own typed format, never his
 * words. Null: neither. Pure.
 */
export function asPeriod(v: unknown): { day: string; precision: DatePrecision } | null {
  // The typed period the model passes (F3); the string forms below are the day and period forms code and old records keep.
  if (isPeriodInput(v)) { const r = periodOfInput(v); return "wrong" in r ? null : r; }
  const s = String(v ?? "").trim();
  // parse-only: the typed date and period forms of our own protocol
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return { day: s, precision: "day" };
  m = /^(\d{4})-(\d{2})$/.exec(s); // parse-only
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { day: `${m[1]}-${m[2]}-01`, precision: "month" };
  m = /^(\d{4})-Q([1-4])$/i.exec(s); // parse-only
  if (m) return { day: `${m[1]}-${String((Number(m[2]) - 1) * 3 + 1).padStart(2, "0")}-01`, precision: "quarter" };
  m = /^(\d{4})-(spring|summer|fall|autumn|winter)$/i.exec(s); // parse-only
  if (m) { const start: Record<string, string> = { spring: "03", summer: "06", fall: "09", autumn: "09", winter: "12" }; return { day: `${m[1]}-${start[m[2].toLowerCase()]}-01`, precision: "season" }; }
  m = /^(\d{4})-(early|mid|late)$/i.exec(s); // parse-only: "early next year" is 2027-early
  if (m) { const start: Record<string, string> = { early: "01", mid: "05", late: "09" }; return { day: `${m[1]}-${start[m[2].toLowerCase()]}-01`, precision: "third" }; }
  m = /^(\d{4})-H([12])$/i.exec(s); // parse-only
  if (m) return { day: `${m[1]}-${m[2] === "1" ? "01" : "07"}-01`, precision: "half" };
  m = /^(\d{4})$/.exec(s); // parse-only
  if (m) return { day: `${m[1]}-01-01`, precision: "year" };
  return null;
}

/** What the model is told a period field takes. */
export const PERIOD_FORMS = "Typed: {year, precision} and the part its precision takes (\"by March 2027\": {year 2027, month 3, precision month}; \"next spring\": {year 2027, season spring, precision season}); a day of the month only with precision day, when he said that day.";

/** A DAY AND HOW EXACT IT IS, AS ITS TYPED FORM (FIX3): the form asPeriod reads back ("2029-02" a month, "2027-Q1", "2027-spring",
 *  "2027-early", "2027-H1", "2027"; a day as itself). For a value kept as a day and its precision and handed on whole. Pure. */
export function periodForm(day: string, precision: string | null | undefined): string {
  const d = day.slice(0, 10), y = d.slice(0, 4), m = Number(d.slice(5, 7));
  if (precision === "month") return d.slice(0, 7);
  if (precision === "quarter") return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
  if (precision === "season") return `${y}-${SEASON_OF_MONTH[m - 1]}`;
  if (precision === "third") return `${y}-${m < 5 ? "early" : m < 9 ? "mid" : "late"}`;
  if (precision === "half") return `${y}-H${m < 7 ? 1 : 2}`;
  if (precision === "year") return y;
  return d;
}

/** A PERIOD AS THE DAYS IT SPANS (FIX3, the owner 10-31: every date the model can pass takes a month): a day or a typed period (asPeriod)
 *  as its first and last day, for a filter that compares by it ("available by March 2027" is on or before Mar 31, 2027). Null: neither. Pure. */
export function periodRange(v: unknown): { from: string; to: string; precision: DatePrecision } | null {
  const p = asPeriod(v);
  if (!p) return null;
  const d = new Date(`${p.day}T12:00:00Z`);
  const months: Partial<Record<DatePrecision, number>> = { month: 1, season: 3, quarter: 3, third: 4, half: 6, year: 12 };
  const n = months[p.precision];
  if (!n) return { from: p.day, to: p.day, precision: p.precision };
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 0, 12));
  return { from: p.day, to: end.toISOString().slice(0, 10), precision: p.precision };
}

/** A period passed in a day's field, made its first day with its precision beside it, on the patch itself (L148); a day is left as it is. */
export function periodOnPatch(patch: Record<string, unknown>, key: string, precisionKey = `${key}Precision`): void {
  const typed = isPeriodInput(patch[key]);
  const p = asPeriod(patch[key]);
  if (!p) return;
  if (p.precision === "day") { if (typed) { patch[key] = p.day; delete patch[precisionKey]; } return; }
  patch[key] = p.day;
  patch[precisionKey] = p.precision;
}
/** The zod check of a field the MODEL fills with a day or a period: the typed period only (PERIOD_INPUT, F3), with its line for the model. */
export function periodSchema(describe: string) {
  return PERIOD_INPUT.describe(`${describe} ${PERIOD_FORMS}`);
}
/**
 * The same for a record's own day fact (facts.ts fact.date period): the typed period, or the day and period forms code writes and old
 * records keep (asPeriod), since every writer of the record passes through it. The model is told the typed period.
 */
export function periodFactSchema(describe: string) {
  return z.union([PERIOD_INPUT, z.string().refine((v) => asPeriod(v) != null, { message: PERIOD_FORMS })]).describe(`${describe} ${PERIOD_FORMS}`);
}

/** A period's last day, from its first day and precision: the SQL of periodEndSql, as a pure function. A day is itself. Pure. */
export function periodEnd(day: string, precision: string | null | undefined): string {
  const months: Record<string, number> = { month: 1, season: 3, quarter: 3, third: 4, half: 6, year: 12 };
  const n = precision ? months[precision] : undefined;
  if (!n) return day.slice(0, 10);
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, 12) - 86_400_000);
  return end.toISOString().slice(0, 10);
}

/**
 * A PERIOD THAT HAD ENDED BEFORE THE DAY HE SAID IT (the owner 10-28: "next June" said on Oct 28, 2026 is June 2027, never June 2026): its
 * words for a refusal, or null when it stands. A day is never refused here. Pure.
 */
export function periodEnded(day: string, precision: string | null | undefined, saidOn: string): string | null {
  if (!precision || precision === "day") return null;
  if (periodEnd(day, precision) >= saidOn.slice(0, 10)) return null;
  return `${periodSaid(day, precision)} had already ended on ${periodSaid(saidOn, "day")}, the day it was said: a period he says ahead ("next June" said in October 2026) is the coming one (2027-06).`;
}

/**
 * THE TYPED FACTS BESIDE A DAY THAT MAY BE SAID AS A PERIOD (the owner 10-28, 0182; one place for every record: entities/store.ts), on a
 * write's checked facts: a period passed in the day's field (asPeriod) is its first day with its precision; a period that ended before
 * today is refused; then, written with it, `<day>Confirm` (true while it is a period still to be made a day), a day given with no
 * precision is a day (`<day>Precision` none), his words (`<day>Said`) none when a new day came without them, and `<day>SaidOn` today, each unless the write states it.
 * `has` names the facts the record keeps. Returns the extra facts to write, or the refusal. Pure but for today.
 */
export function periodFacts(dayFacts: ReadonlyArray<{ day: string; precision: string; ahead: boolean }>, has: (fact: string) => boolean, data: Record<string, unknown>, merged: Record<string, unknown>, todayOf: string | null | (() => string | null)): { refused: string } | { extra: Record<string, unknown> } {
  // Today in his zone, asked for only when a day is checked or stamped (a write with no dated fact never needs it).
  const today = () => (typeof todayOf === "function" ? todayOf() : todayOf);
  const extra: Record<string, unknown> = {};
  for (const { day: k, precision: pk, ahead } of dayFacts) {
    const dayGiven = k in data && (typeof data[k] === "string" || isPeriodInput(data[k]));
    if (!dayGiven && !(pk in data)) continue;
    if (dayGiven) {
      const p = asPeriod(data[k]);
      if (p) { data[k] = p.day; merged[k] = p.day; if (p.precision !== "day" && has(pk)) { data[pk] = p.precision; merged[pk] = p.precision; } }
      else if (isPeriodInput(data[k])) return { refused: `That day is not one: ${(periodOfInput(data[k] as PeriodInput) as { wrong: string }).wrong}.` };
      // A new day with no precision is a day, never the period kept before (L65).
      if (has(pk) && !(pk in data)) { extra[pk] = null; merged[pk] = null; }
      if (has(`${k}Said`) && !(`${k}Said` in data)) extra[`${k}Said`] = null;
    }
    const day = typeof merged[k] === "string" ? String(merged[k]) : null;
    const precision = typeof merged[pk] === "string" ? String(merged[pk]) : null;
    // With no day of his (his zone not on file), whether the period has ended is not known: it is written, and that is named once.
    if (day && ahead) { const t = today(); const why = t ? periodEnded(day, precision, t) : null; if (why) return { refused: why }; }
    // Each stamped unless the write states it itself (an undo puts back the ones on its change's line).
    if (has(`${k}Confirm`) && !(`${k}Confirm` in data)) extra[`${k}Confirm`] = !!day && !!precision && precision !== "day";
    if (has(`${k}SaidOn`) && !(`${k}SaidOn` in data)) extra[`${k}SaidOn`] = today();
  }
  return { extra };
}

/** Whether a date is shown "to confirm": its typed flag, or, on a row from before 0182, its precision (a period). Pure. */
export function toConfirm(precision: string | null | undefined, confirm: boolean | null | undefined): boolean {
  return confirm != null ? confirm : !!precision && precision !== "day";
}
