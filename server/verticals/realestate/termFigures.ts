/**
 * A TERM'S FIGURE, AS CLAUDE PASSES IT (the owner, 10-05: "Old deals' terms stay as words only;
 * filtering and comparing by rate or price covers terms recorded from now on").
 *
 * A round keeps his words for each term, as he said them, and beside them the figure Claude read from
 * those words: a number and its unit. Code never reads a figure out of words; it stores what Claude
 * passes, checks its shape, and compares, sums and sorts by it. A term with no figure (every round
 * recorded before this, or a term that is no number) is shown in his words and left out of any
 * comparison, and the answer says so. Pure.
 */
// usd_per_sf: dollars a square foot once, not a rent (A2, 10-06: a TI of "80 bucks a foot" was kept as "$80").
// date: a day, as YYYYMMDD (the tester's #3572, 10-13: a closing date kept as "18/10/2026"), said as "October 18, 2026".
import { asPeriod, DATE_PRECISIONS, periodSaid, type DatePrecision } from "../../entities/datePrecision";
import { isoDay } from "./isoDay";
import { figureSaid, moneySaid } from "../../entities/display";
import { LEASE_BASIS_WORDS, type LeaseBasis } from "./entities/vocabularies";

// months_of_rent: a count of months of rent (a security deposit of "one month's rent", the desk's ruling 11-02), never a span of time.
export const FIGURE_UNITS = ["usd", "usd_per_sf", "usd_per_sf_month", "usd_per_sf_year", "usd_per_month", "usd_per_year", "months", "years", "sf", "percent", "days", "date", "months_of_rent"] as const;
export type FigureUnit = typeof FIGURE_UNITS[number];
/**
 * `basis`: the lease basis a rent is on (NNN, gross, full service), as Claude typed it on a round of terms,
 * or carried from the round before when none was passed (dealWork.ts, rentBasis). Only on a rent.
 */
/**
 * `plain`: Claude's reading of his words when it recorded them (the desk, 10-13: "the model is the floor"): true when they
 * say nothing beyond this number and the term's own name ("45 day close" for a closing), false when they say more
 * ("45 day close, subject to financing"). With it the round shows the figure alone, or the figure with his words; a row
 * kept before it has none, and the letter-for-letter rule decides.
 */
/** `count`: how many of it his words give ("two 5-year options": 2), on a term that may come more than once (termsRound.ts COUNT_TERMS). */
export type TermFigure = { value: number; unit: FigureUnit; basis?: string; plain?: boolean; count?: number;
  /** A day said as a period (0182): how exact, the day being its first; none: a day. */ precision?: import("../../entities/datePrecision").DatePrecision;
  /** A day still to be made a day (0182); none on a round from before. */ confirm?: boolean };
export type TermFigures = Record<string, TermFigure>;

/**
 * The unit as Claude typed it: one of FIGURE_UNITS, or the two short names a TI is said in, per_sf (a
 * figure a square foot, once) and total (dollars in all). Anything else is no unit. Pure.
 */
function unitOf(v: unknown): FigureUnit {
  const u = String(v ?? "").trim().toLowerCase();
  if (u === "per_sf") return "usd_per_sf";
  if (u === "total") return "usd";
  return u as FigureUnit;
}

/** The figures Claude passed, by term, each checked for shape; what is not a figure is named. Pure. */
export function figuresArg(v: unknown): { figures: TermFigures; refused: string[] } {
  const figures: TermFigures = {};
  const refused: string[] = [];
  if (!v || typeof v !== "object" || Array.isArray(v)) return { figures, refused };
  for (const [field, raw] of Object.entries(v as Record<string, unknown>)) {
    const f = raw as { value?: unknown; unit?: unknown } | null;
    const unit = unitOf(f?.unit);
    // A DATE CLAUDE TYPED AS YYYY-MM-DD (the test lane's B11, 10-16: a rent commencement passed as "2027-01-01" with unit
    // date was dropped, since only the YYYYMMDD number was taken). The same day, by its shape (isoDay), as that number.
    // A PERIOD CLAUDE TYPED FOR A DAY TERM (0182, the owner 10-28: "commencement next June" is 2027-06): its first day, with its precision.
    // OR THE PERIOD TYPED (F3, BUILD-1030): {year, month, precision} as the model passes a day term's day; a day only with precision day.
    const typedPeriod = unit === "date" && !!f?.value && typeof f.value === "object" ? asPeriod(f.value) : null;
    const period = typedPeriod ?? (unit === "date" && typeof f?.value === "string" && !isoDay(f.value) ? asPeriod(f.value) : null);
    const asDay = typedPeriod ? typedPeriod.day : unit === "date" && typeof f?.value === "string" ? (isoDay(f.value) ?? period?.day ?? null) : null;
    // parse-only: a figure's number format
    const value = asDay ? Number(asDay.split("-").join("")) : typeof f?.value === "number" ? f.value : typeof f?.value === "string" && /^-?\d+(\.\d+)?$/.test(f.value.trim()) ? Number(f.value.trim()) : NaN;
    // parse-only: checks a typed unit enum
    if (!Number.isFinite(value) || !(FIGURE_UNITS as readonly string[]).includes(unit)) { refused.push(field); continue; }
    // A basis Claude typed is one of the lease bases (nnn, full_service...): kept as he reads it (NNN, full service).
    const typedBasis = typeof (f as { basis?: unknown } | null)?.basis === "string" ? String((f as { basis: string }).basis).trim() : "";
    const basis = LEASE_BASIS_WORDS[typedBasis as LeaseBasis] ?? typedBasis;
    const said = (f as { plain?: unknown } | null)?.plain;
    const plain = said === true || said === "true" || said === "yes" ? true : said === false || said === "false" || said === "no" ? false : undefined;
    const count = (f as { count?: unknown } | null)?.count;
    // A day's precision, typed: from the period passed, or one kept on the figure (a round read back); a day: none.
    const kept = (f as { precision?: unknown } | null)?.precision;
    const precision = period && period.precision !== "day" ? period.precision : unit === "date" && typeof kept === "string" && (DATE_PRECISIONS as readonly string[]).includes(kept) && kept !== "day" ? kept as DatePrecision : undefined; // parse-only: membership in our typed list
    const confirm = (f as { confirm?: unknown } | null)?.confirm;
    figures[field] = { value, unit, ...(basis ? { basis } : {}), ...(plain !== undefined ? { plain } : {}), ...(typeof count === "number" && Number.isInteger(count) && count > 0 ? { count } : {}), ...(precision ? { precision } : {}), ...(typeof confirm === "boolean" ? { confirm } : {}) };
  }
  return { figures, refused };
}

/** The figures stored on a round, read back with care (a row is ours, but read as data). Pure. */
export function figuresOf(raw: unknown): TermFigures {
  return figuresArg(raw).figures;
}

/** A rate as dollars per SF per month, whichever per-SF unit it was given in; null for any other. Pure. */
export function ratePerSfMonth(f: TermFigure | undefined): number | null {
  if (!f) return null;
  if (f.unit === "usd_per_sf_month") return f.value;
  if (f.unit === "usd_per_sf_year") return f.value / 12;
  return null;
}

/** Dollars: a price, a deposit, a TI allowance in total. Null for any other unit. Pure. */
export const dollars = (f: TermFigure | undefined): number | null => (f && f.unit === "usd" ? f.value : null);
/** Months (a term, free rent): a figure typed in years is its months, twelve a year (AUDIT-7). Pure. */
export const months = (f: TermFigure | undefined): number | null => (f && f.unit === "months" ? f.value : f && f.unit === "years" ? f.value * 12 : null);
/** Square feet. Pure. */
export const squareFeet = (f: TermFigure | undefined): number | null => (f && f.unit === "sf" ? f.value : null);

/** A figure as he reads it: "$1.80/SF/mo", "$9,800,000", "60 months", "8,000 SF", "3%". Pure. */
export function sayFigure(f: TermFigure): string {
  return `${f.count ? `${f.count} x ` : ""}${sayNumber(f)}${f.basis ? ` ${f.basis}` : ""}`;
}
function sayNumber(f: TermFigure): string {
  // A day kept as YYYYMMDD, said in full ("April 1, 2027"); every other unit by the figure types' one formatter (display.ts).
  if (f.unit === "date") {
    const y = Math.floor(f.value / 10000), m = Math.floor(f.value / 100) % 100, d = f.value % 100;
    // A period, as the period (0182): "June 2027", "Q1 2027", never a day he did not give.
    if (f.precision && f.precision !== "day") return periodSaid(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, f.precision);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  return figureSaid(f.value, f.unit, { per: true });
}

/**
 * THE WAYS ONE FIGURE IS WRITTEN (the desk, 10-10: the realtor's price recorded as "2.9 million" was listed as
 * recorded "in more words" than the "$2,900,000" on the page, and it is the same figure written another way).
 * The figure is written out by the language's own number writer (Intl.NumberFormat, en-US) in each form it has:
 * plain, with commas, with two decimals, short ("2.9M"), with its word of size ("2.9 million"), each bare and
 * with the sign, the code and the name of its money ("$", "USD", "US dollars") or of its unit ("days", "d").
 * Every digit of the figure is written, never a rounded one: "2.9 million" is not a way of writing 2,940,000.
 * No spelling here is ours and no word is read, so a way the writer does not have ("forty days", "2.9 million
 * dollars", "2.9MM") is not among them. A unit the writer has no name for is written as sayFigure writes it. Pure.
 */
function waysWritten(f: TermFigure): string[] {
  const out = new Set<string>([sayFigure(f)]);
  // A day as it is commonly written in numbers: the same day, compared whole (#3572).
  if (f.unit === "date") {
    const y = Math.floor(f.value / 10000), m = Math.floor(f.value / 100) % 100, d = f.value % 100;
    const p2 = (n: number) => String(n).padStart(2, "0");
    for (const w of [`${y}-${p2(m)}-${p2(d)}`, `${p2(d)}/${p2(m)}/${y}`, `${d}/${m}/${y}`, `${p2(m)}/${p2(d)}/${y}`, `${m}/${d}/${y}`]) out.add(w);
    return Array.from(out);
  }
  const named = (unit: string): Intl.NumberFormatOptions[] => (["long", "short", "narrow"] as const).map((unitDisplay) => ({ style: "unit", unit, unitDisplay }));
  const kinds: Intl.NumberFormatOptions[] | null = f.unit === "usd"
    ? (["symbol", "narrowSymbol", "code", "name"] as const).map((currencyDisplay) => ({ style: "currency", currency: "USD", currencyDisplay }))
    : f.unit === "days" ? named("day") : f.unit === "months" ? named("month") : f.unit === "years" ? named("year") : f.unit === "percent" ? named("percent") : null;
  const exact = { minimumFractionDigits: 0, maximumFractionDigits: 20 } as const;
  const shapes: Intl.NumberFormatOptions[] = [
    exact, { ...exact, useGrouping: false }, { ...exact, minimumFractionDigits: 2 }, { ...exact, minimumFractionDigits: 2, useGrouping: false },
    { ...exact, notation: "compact", compactDisplay: "short" }, { ...exact, notation: "compact", compactDisplay: "long" },
  ];
  // A RATE IN THE DEAL'S OWN UNIT, A SQUARE FOOT BY THE MONTH OR THE YEAR, IS ALSO ITS PLAIN NUMBER AND ITS DOLLARS (the
  // desk's word, 10-12 night, his rule "number first; his words on a second line only when they say more": "$1.52/SF/mo
  // (1.52)" said nothing more). Any other unit the app reads into his words (a TI "$70" read as a square foot's) keeps
  // his words beside, so the reading stays visible. Written by the same writer; no word of his is read.
  if (!kinds) {
    if (f.unit === "usd_per_sf_month" || f.unit === "usd_per_sf_year") {
      for (const kind of [{}, { style: "currency", currency: "USD", currencyDisplay: "symbol" }, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" }] as Intl.NumberFormatOptions[]) {
        for (const shape of shapes.slice(0, 4)) out.add(new Intl.NumberFormat("en-US", { ...kind, ...shape }).format(f.value));
      }
    }
    return Array.from(out);
  }
  for (const kind of [{}, ...kinds]) for (const shape of shapes) out.add(new Intl.NumberFormat("en-US", { ...kind, ...shape }).format(f.value));
  // The number with its unit's word in the singular, as it is written before a noun ("a 30 day period", "a 60 month
  // term"): the writer's own unit name, singular, beside the writer's own number. Still no word of his is read.
  if (f.unit === "days" || f.unit === "months" || f.unit === "years") {
    // parse-only: a unit's word from Intl formatting
    const one = new Intl.NumberFormat("en-US", { style: "unit", unit: f.unit === "days" ? "day" : f.unit === "months" ? "month" : "year", unitDisplay: "long" }).format(1).replace(/^1\s*/, "");
    out.add(`${new Intl.NumberFormat("en-US", exact).format(f.value)} ${one}`);
  }
  return Array.from(out);
}

/**
 * WHETHER THESE WORDS ARE THE FIGURE WRITTEN ANOTHER WAY: one of waysWritten, letter for letter, with case,
 * spaces and marks aside. A point between two digits is kept, so "2.9 million" is not "29 million". Pure.
 */
export function writtenAs(words: string, f: TermFigure): boolean {
  // parse-only: case, spaces and marks aside, compared whole with our own written forms of a typed figure
  const letters = (t: string) => t.toLowerCase().replace(/[^a-z0-9.]+/g, "").replace(/\.(?!\d)|(?<!\d)\./g, "");
  const said = letters(words);
  return !!said && waysWritten(f).some((w) => letters(w) === said);
}

/**
 * A TERM IN WORDS THAT GO OUT TO SOMEONE ELSE (a message to a company about a listing): his words first, the figure
 * beside them unless his words are that figure written another way (writtenAs). His words are never searched for the
 * number among other words (rule 14, 10-16). Pure.
 */
export function wordsWithFigure(words: string, f: TermFigure | undefined): string {
  if (f && writtenAs(words, f)) return words;
  const { value, more } = figureFirst(words, f);
  return more ? `${more} (${value})` : f ? words : value;
}

/**
 * A TERM IN A REPLY, THE FIGURE FIRST (the desk on the owner's B, 10-12: "Purchase price: $4,100,000", not "4.1 million").
 * With a stored figure: the figure alone when his words say the same (writtenAs, or the same letters as sayFigure); else
 * the figure with his words in brackets, those that carry the number among other words too (the desk, 10-13, on his rule
 * of 10-12: "45 days (45 day close)", where it read "45 day close" alone). With none, his words alone. No word is read. Pure.
 */
/**
 * A TERM ON ITS ROUND, SAID NUMBER FIRST, WITH WHAT IT COMES TO WHEN THE ROUND HOLDS WHAT IT IS A SHARE OF (the tester's
 * account, 10-13, #3564: "Earnest money deposit: 3 percent deposit" on a round priced at $5,400,000). A deposit typed as
 * a percent, on a round whose price is typed in dollars, reads "3% ($162,000)", worked out here from the typed figures;
 * with no typed price, the percent alone. Every other term as withFigure says it. Pure.
 */
export function termOnRound(field: string, words: string, figures: Record<string, TermFigure | undefined>, /** The term's own name as the line says it ("Due diligence"). */ label?: string): string {
  const f = figures[field];
  // Claude's own reading when it recorded the term: plain says nothing more, so the figure alone (a deposit with its dollars).
  if (f?.plain === true) {
    const price = figures.purchasePrice;
    const share = (field === "earnestMoney" || field === "earnestMoneyIncreased") && f.unit === "percent" && price?.unit === "usd" ? ` (${moneySaid(Math.round((price.value * f.value) / 100))})` : "";
    return `${sayFigure(f)}${share}`;
  }
  // HIS WORDS THAT ARE ONLY THE FIGURE AND THE TERM'S OWN NAME SAY NOTHING MORE (the tester's account, 10-13, #3567:
  // "Due diligence: 30 days due diligence"). Compared whole, letter for letter, as writtenAs does; no word is read.
  if (f && label) {
    // parse-only: case, spaces and marks aside, compared whole with our own written forms of a typed figure
    const letters = (t: string) => t.toLowerCase().replace(/[^a-z0-9.]+/g, "");
    const said = letters(words), name = letters(label);
    if (name && waysWritten(f).some((w) => said === letters(w) + name || said === name + letters(w))) return sayFigure(f);
  }
  const price = figures.purchasePrice;
  if ((field === "earnestMoney" || field === "earnestMoneyIncreased") && f?.unit === "percent") {
    const pct = sayFigure(f);
    const amount = price?.unit === "usd" ? ` (${moneySaid(Math.round((price.value * f.value) / 100))})` : "";
    return writtenAs(words, f) ? `${pct}${amount}` : `${pct}${amount} (${words})`;
  }
  return withFigure(words, f);
}

function withFigure(words: string, f: TermFigure | undefined): string {
  // NUMBER FIRST, EVERY TERM (the owner's rule of 10-12, through the desk 10-13: "Closing: 45 days"): his words that
  // already carry the number no longer stand in for the figure ("45 day close" read raw everywhere); they come beside
  // it only when they say more than the figure (figureFirst) and the field's own name (termOnRound).
  const { value, more } = figureFirst(words, f);
  return more ? `${value} (${more})` : value;
}

/**
 * A TERM AS THE DEAL'S PANEL SHOWS IT (the owner's word, 10-12, choosing B over his 10-05 rule of "his words, the figure
 * beside"): with a stored figure, the figure is the value, and his words come as a second line only when they carry
 * more than the figure; with none, his words alone. No word is read: "more" is the same test as withFigure's. Pure.
 */
export function figureFirst(words: string, f: TermFigure | undefined): { value: string; more?: string } {
  if (!f) return { value: words };
  const said = sayFigure(f);
  // Claude's own reading when it recorded the term (the desk's yes, 10-14, #3657): plain says nothing more, so the figure alone.
  if (f.plain === true) return { value: said };
  // parse-only: case, spaces and marks aside, compared whole with the typed figure and basis
  const bare = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");
  // HIS WORDS THAT ARE THE FIGURE AND ITS OWN TYPED BASIS SAY NOTHING MORE (the test lane, 10-13: "$1.60/SF/mo gross
  // ($1.60 gross)", "$1.95/SF/mo NNN (1.95/SF/mo NNN)"). Compared letter for letter with the basis Claude typed; no word is read.
  const { basis, ...plain } = f;
  const withBasis = !!basis && [sayFigure(plain as TermFigure), ...waysWritten(plain as TermFigure)].some((w) => bare(words) === bare(w) + bare(basis));
  return bare(words) === bare(said) || writtenAs(words, f) || withBasis ? { value: said } : { value: said, more: words };
}

/** Whether two rounds give a term the same figure: by number and unit when both have one, else by his words. Pure. */
export function sameTerm(a: { words?: string | null; figure?: TermFigure }, b: { words?: string | null; figure?: TermFigure }): boolean {
  // A basis on both that differs is a different rent ($1.70 NNN is not $1.70 gross); one with none says nothing of it.
  if (a.figure && b.figure) return a.figure.unit === b.figure.unit && a.figure.value === b.figure.value
    // resolver-ok: a rent basis in our own vocabulary, not a record
    && (!a.figure.basis || !b.figure.basis || a.figure.basis.toLowerCase() === b.figure.basis.toLowerCase());
  return String(a.words ?? "").trim().toLowerCase() === String(b.words ?? "").trim().toLowerCase();
}

/**
 * THE BASIS A NEW RENT IS ON (a tester's case, 10-07: "a dollar and 70 cents for five years" after a
 * $1.95 NNN round was kept with no basis, and NNN was gone). The basis Claude typed wins; with none, the
 * round before's typed basis carries; with none typed, none carries (G3.10: the rate words were read for one before).
 * `carried` says it came from the round before, so the reply says so and Claude can correct it. Pure.
 */
export function rentBasis(typed: unknown, before: { figure?: TermFigure }): { basis: string; carried: boolean } | null {
  const said = typeof typed === "string" ? typed.trim() : "";
  // The basis Claude typed is one of the lease bases, said as he reads it (nnn is NNN); the figures' own spelling kept as it is.
  if (said) return { basis: LEASE_BASIS_WORDS[said as LeaseBasis] ?? (said.toUpperCase() === "NNN" ? "NNN" : said), carried: false };
  // The round before's typed basis only (G3.10, rule 14): a basis is never read out of the words a round holds.
  const stored = before.figure?.basis?.trim() ?? "";
  return stored ? { basis: stored, carried: true } : null;
}
