/**
 * ONE RECORD AS HE READS IT, FROM ITS CONTRACT (10-18; rule 9: the listing card showed its key, its reading as JSON, its
 * coordinates and its raw row). Every contract has this one display projection, made from its facts' types:
 *  - each fact with a value, by its label, its value said figures first ("7,500 SF", "$1.55", "Oct 3, 2026");
 *  - figures first, then days, then choices and yes-or-no, then words;
 *  - an object fact by its labelled typed parts only (part()); a list by its items; the fields he added by their labels;
 *  - a link to another record by that record's name (Linked.links), never its #id; his words (notes, a message, a body) as
 *    written, whole;
 *  - never its label field in the record whole (it is the row's name; a card that names it shows it), an object's untyped
 *    parts (coordinates, the file's raw row), or a fact the contract hides from the screen (display.hide): what is hidden is
 *    the contract's own list, never a kind of fact (the owner's order, 10-20, rule 1);
 *  - every fact with no value said once, by its label, as not stated, on the record whole only (never on a card or a list's line,
 *    displayLine; L110): never a blank or a stray comma; one whose file held a cell that was not understood is said with that
 *    cell, "in the file, not understood: 13 Spaces" (display.asWritten), never as not stated (the owner, 10-19).
 * Shared code: it names no trade and no entity. Pure.
 */
import { dateAsSaid } from "./datePrecision";
import type { EntityContract, Projection } from "./defineEntity";
import { valueSaid } from "./customFields";
import { otherFactSaid, otherFactsOf, otherKeyWords, type OtherFact } from "./otherFacts";
import { valueAt } from "./store";
import { NOT_STATED } from "../../shared/listTable";
import { recordLine } from "../../shared/recordLine";

export type Shown = {
  stated: Array<{ label: string; value: string }>; notStated: string[];
  /**
   * THE RECORD'S CARD (EntitySpec.display.card), the line a list shows for it: each declared cell with a value, by its label,
   * in the card's order. Absent when the contract declares no card. A list's summary line is this, never facts picked by a screen.
   */
  card?: Array<{ label: string; text: string }>;
};

/**
 * THE NAMES OF THE RECORDS A RECORD LINKS TO (displayLinks.ts linksOf, read beside it), by the reference fact's name: the
 * linked record's own label; null when it was looked for and is not on file (taken off, or none). A reference with no
 * entry, or no `links` at all, was not looked up: the link is said by the kind of record it is ("building on file").
 */
export type Linked = { links?: Record<string, string | null> };
type Shownable = Pick<Projection, "facts" | "custom" | "asWritten"> & Linked;

/** What says a missing value, everywhere a record is shown: one word for the screen, the table and its spreadsheet. */
export { NOT_STATED };
/** What says a value whose file holds a cell that was not understood as its type, with that cell as written. */
const notUnderstoodSaid = (asWritten: string): string => `in the file, not understood: "${asWritten}"`;

/** The record's cells not understood, as its reader put them on it (display.asWritten): by fact, and his fields' by label. Pure. */
function cellsNotUnderstood(c: EntityContract, p: Pick<Projection, "asWritten">): { byFact: Map<string, string>; fields: Array<{ label: string; asWritten: string }> } {
  const list = c.display?.asWritten ? p.asWritten ?? [] : [];
  const byFact = new Map<string, string>();
  const fields: Array<{ label: string; asWritten: string }> = [];
  for (const x of list) {
    if (!x?.asWritten) continue;
    if (x.fact && !byFact.has(x.fact)) byFact.set(x.fact, x.asWritten);
    else if (x.field && x.label) fields.push({ label: x.label, asWritten: x.asWritten });
  }
  return { byFact, fields };
}

const ORDER: Record<string, number> = { integer: 0, number: 0, money: 0, date: 1, datetime: 1, enum: 2, boolean: 2, list: 2, object: 3, text: 3, ref: 3, words: 4 };

/** Dollars, figures first: "$1.55", "$4,950,000": the money type's own formatter, for every screen and answer. Pure. */
export const moneySaid = (n: number): string => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** What a dollar figure is per, said after it, by its unit: a fact's unit and a term figure's (termFigures.ts) alike. */
const PER_SAID: Partial<Record<string, string>> = {
  usd_per_month: "/mo", usd_per_year: "/yr", usd_per_sf: "/SF",
  usd_per_sf_per_month: "/SF/mo", usd_per_sf_per_year: "/SF/yr", usd_per_sf_month: "/SF/mo", usd_per_sf_year: "/SF/yr",
};
/**
 * ONE FIGURE IN ITS UNIT, FIGURES FIRST: THE FIGURE TYPES' ONE FORMATTER (spec 13.4; every screen, card and answer): "7,500 SF",
 * "24 ft", "$1.55", "$4.88/SF/mo", "$1.80/SF/mo", "60 months", "3%", "1998". A rate per SF by the month or the year in two
 * decimals. A dollar figure a month or a year says its "/mo" or "/yr" only with `per` (a term's figure); a fact's label says
 * it ("rent a month"). Pure.
 */
export function figureSaid(n: number, unit?: string, opts: { per?: boolean } = {}): string {
  if (unit === "usd_per_sf_month" || unit === "usd_per_sf_year") return `$${n.toFixed(2)}${PER_SAID[unit]}`;
  if (unit === "usd" || unit === "usd_per_sf" || unit === "usd_per_sf_per_month" || unit === "usd_per_sf_per_year") return `${moneySaid(n)}${PER_SAID[unit] ?? ""}`;
  if (unit === "usd_per_month" || unit === "usd_per_year") return `${moneySaid(n)}${opts.per ? PER_SAID[unit] : ""}`;
  if (unit === "year") return String(n);
  if (unit === "minutes" || unit === "seconds" || unit === "days" || unit === "months" || unit === "years") return `${n.toLocaleString("en-US")} ${n === 1 ? unit.slice(0, -1) : unit}`;
  if (unit === "sf") return `${n.toLocaleString("en-US")} SF`;
  // A count of months of rent (a security deposit, the desk's ruling 11-02): "1 month of rent", "2 months of rent".
  if (unit === "months_of_rent") return `${n.toLocaleString("en-US")} ${n === 1 ? "month" : "months"} of rent`;
  if (unit === "percent") return `${n}%`;
  return valueSaid({ type: "number", unit: unit ?? null, value: n });
}

/** A day (YYYY-MM-DD) as the date type says it: "Oct 3, 2026". Pure. */
export const daySaid = (iso: string): string => valueSaid({ type: "date", unit: null, value: iso });
/**
 * A MOMENT AS THE DATE AND TIME TYPE SAYS IT, IN HIS ZONE: its day ("Oct 3, 2026"), or with `time` its day and time
 * ("Fri, Oct 3, 2:00 PM"). Null when it is no moment. Pure.
 */
export function momentSaid(at: string | Date, tz?: string | null, opts: { time?: boolean; year?: boolean } = {}): string | null {
  const d = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(d.getTime())) return null;
  const zone = tz ? { timeZone: tz } : {};
  return opts.time
    ? d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", ...(opts.year ? { year: "numeric" as const } : {}), hour: "numeric", minute: "2-digit", ...zone })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...zone });
}

/** A stored word of ours as words: underscores as spaces. Pure. */
// parse-only: underscores in a stored enum value, shown as words
const wordOf = (v: unknown): string => String(v).split("_").join(" ");

/** One value of a part or a list item as said; null when it is none or not a value he reads. Pure. */
function partValue(v: unknown, unit?: string): string | null {
  if (v == null || v === "") return null;
  // A figure says what it is per ("$4,250/mo", "$4.25/SF/mo"): a label never stands in for the unit (the owner's order, 10-20).
  if (typeof v === "number") return figureSaid(v, unit, { per: true });
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string") return wordOf(v);
  if (Array.isArray(v)) {
    const items = v.map((x) => (x && typeof x === "object" && typeof (x as { count?: unknown }).count === "number"
      ? `${(x as { count: number }).count} ${(x as { kind?: unknown }).kind != null ? wordOf((x as { kind: unknown }).kind) : ""}`.trim()
      : partValue(x, unit))).filter((x): x is string => !!x);
    return items.length ? items.join(", ") : null;
  }
  if (typeof v === "object" && typeof (v as { count?: unknown }).count === "number") return partValue([v], unit);
  return null;
}

/**
 * A LINK TO ANOTHER RECORD AS HE READS IT (rule 9: never a #id; plan 11-03, reg-display): the linked record's name, read with
 * displayLinks.ts linksOf. A link not looked up, or not found, has no cell: never "<kind> not on file" and never "<kind> on file".
 * Null for no link, or no name. Pure.
 */
function linkSaid(fact: string, v: unknown, links: Linked["links"]): string | null {
  if (v == null || v === "") return null;
  return links?.[fact] || null;
}

/** The facts the fields given are of, once each and in order, leaving out a link by #id, a fact the display hides and one the card leaves out. Pure. */
function shownFactsOf(c: EntityContract, fields: string[]): string[] {
  const hide = (c.display?.hide ?? {}) as Record<string, string>;
  const facts: string[] = [];
  for (const f of fields) {
    const d = c.fields[f];
    if (!d || c.facts[d.fact]?.kind === "ref" || hide[d.fact] || hide[f] || (c.cardLeavesOut ?? []).indexOf(f) >= 0) continue;
    if (facts.indexOf(d.fact) < 0) facts.push(d.fact);
  }
  return facts;
}
/** A fact's value from flat fields: a fact kept in parts is its parts put together again, as the store projects it. Pure. */
function wholeOf(c: EntityContract, flat: Record<string, unknown>, fact: string): unknown {
  const parts = Object.values(c.fields).filter((d) => d.fact === fact);
  if (!parts.some((d) => d.part)) return flat[parts[0]?.name ?? fact] ?? null;
  const o = Object.fromEntries(parts.filter((d) => d.part).map((d) => [d.part as string, flat[d.name] ?? null]));
  return Object.values(o).every((v) => v == null) ? null : o;
}
/** An undo's line: each fact put back, "status back to pending", "due back to Oct 24, 3:00 PM", in the same words as change lines. Pure. */
export function backLines(c: EntityContract, fields: string[], flat: Record<string, unknown>, tz?: string): string[] {
  return shownFactsOf(c, fields).map((fact) => { const w = factValueSaid(c, fact, wholeOf(c, flat, fact), tz, undefined, flat); return `${c.facts[fact].label} back to ${w}`; });
}

/**
 * WHAT A CHANGE CHANGED, IN HIS WORDS: THE ONE RENDERER OF CHANGE LINES (L123 with L100 and L101, the owner 10-23: change cards
 * said "status, detail, status, finished, finished by, time, reminders gone", "client's cap on yearly increases unit", unit code
 * words and ISO times). Each fact that moved is one line, by its label: the parts of one fact (a figure, its unit, its basis) are
 * said whole as the display says them ("3% a year", "$4.10/SF/mo NNN"); a day and a moment as a day and a time on his clock. Left
 * out: a link by #id (rule 9), a fact the contract's display hides (its machinery), one the card leaves out, and a line whose
 * before and after read the same. A field given twice is one line. `before` and `after` are flat fields (store.ts flatFields).
 * The field names in `fields` are the ones the change wrote. Pure.
 */
export function changeLines(c: EntityContract, fields: string[], before: Record<string, unknown>, after: Record<string, unknown> | null, tz?: string): Array<{ field: string; before: string; after: string }> {
  const said = (fact: string, v: unknown, rec: Record<string, unknown>): string => {
    // A link never reaches here: shownFactsOf leaves every link out, so the value is always said (null is only a link's).
    const w = factValueSaid(c, fact, v, tz, undefined, rec) as string;
    return w === "none" ? "nothing" : w;
  };
  const out: Array<{ field: string; before: string; after: string }> = [];
  // A DAY AS EXACT AS HE SAID IT (L148): a date said with its precision and the day said ("June 2027, said Oct 25, to confirm"), never
  // a day he did not give; its precision and its day said are part of it, never lines of their own.
  const periodOf = (fact: string, rec: Record<string, unknown>): string | null => {
    const p = c.facts[`${fact}Precision`] ? rec[`${fact}Precision`] : null;
    const v = rec[fact];
    return typeof p === "string" && p && p !== "day" && typeof v === "string" ? dateAsSaid(v, p, rec[`${fact}SaidOn`] as string | null, rec[`${fact}Confirm`] as boolean | null) : null;
  };
  const touched = new Set(fields);
  for (const fact of shownFactsOf(c, fields)) {
    // parse-only: our own fact names, said with their day
    if (/(Precision|SaidOn|Said|Confirm)$/.test(fact) && c.facts[fact.replace(/(Precision|SaidOn|Said|Confirm)$/, "")]?.kind === "date") {
      const base = fact.replace(/(Precision|SaidOn|Said|Confirm)$/, ""); // parse-only: our own fact name
      if (touched.has(base)) continue;
      // Only its precision changed: the date's line, as said.
      const was0 = periodOf(base, before) ?? said(base, before[base], before), now0 = after ? periodOf(base, after) ?? said(base, after[base], after) : "not on file";
      if (was0 !== now0 && !out.some((o) => o.field === c.facts[base].label)) out.push({ field: c.facts[base].label, before: was0, after: now0 });
      continue;
    }
    const was = periodOf(fact, before) ?? said(fact, wholeOf(c, before, fact), before);
    const now = after ? periodOf(fact, after) ?? said(fact, wholeOf(c, after, fact), after) : "not on file";
    if (was === now) continue;
    out.push({ field: c.facts[fact].label, before: was, after: now });
  }
  return out;
}

/**
 * A STORED DAY AS EXACT AS IT WAS SAID: THE ONE FORMATTER (L65, L148; T6, the desk 11-02: "by March 2027" was said back as "March 1, 2027",
 * a day nobody gave). A date fact with a typed precision beside it (<fact>Precision, <fact>SaidOn, <fact>Confirm) is said as its period
 * ("March 2027"); none, a day, or no record in hand: the day. Every renderer of a record's day goes through it. Pure.
 */
export function storedDaySaid(c: EntityContract, fact: string, day: string, rec: Record<string, unknown> | null): string {
  const prec = rec && c.facts[`${fact}Precision`] ? rec[`${fact}Precision`] : null;
  return typeof prec === "string" && prec && prec !== "day" ? dateAsSaid(day, prec, (rec![`${fact}SaidOn`] as string | null) ?? null, (rec![`${fact}Confirm`] as boolean | null) ?? null) : valueSaid({ type: "date", unit: null, value: day });
}

/**
 * ONE VALUE OF ONE FACT, AS THE DISPLAY SAYS IT (rule 9), apart from its record: a figure in its unit ("$1.45/SF/mo",
 * "3,172 SF"), a day, a moment, a choice or words; a field he added by its own type. For a line that names a value beside
 * another (a file's value that differs from the one on file). "none" for no value; null for a link with no name read (no cell). Pure.
 */
export function factValueSaid(c: EntityContract, name: string, v: unknown, tz?: string, links?: Linked["links"],
  /** The record the value is on, flat: a day is said at its stored precision from it (T6, 11-02). Null: the value alone, said as a day. */
  rec: Record<string, unknown> | null = null): string | null {
  if (v == null || v === "") return "none";
  const k = c.fields[name]?.fact ?? name;
  const f = c.facts[k];
  if (!f) return partValue(v) ?? String(v);
  if (f.kind === "ref") return linkSaid(k, v, links);
  if (f.kind === "words") return String(v);
  if (f.kind === "money" && typeof v === "object") {
    const m = v as { value?: number | null; unit?: string | null; basis?: string | null };
    return typeof m.value === "number" && m.unit ? valueSaid({ type: "money", unit: null, value: { value: m.value, unit: m.unit, basis: m.basis ?? null } }) : "none";
  }
  if (f.kind === "date" && typeof v === "string") return storedDaySaid(c, k, v, rec);
  if (f.kind === "datetime") return momentSaid(v as string, tz) ?? String(v);
  return partValue(v, (f as { unit?: string }).unit) ?? String(v);
}

/** `alone`: the value is said whole, without its label (a choice's own words, EnumFact.said: "their offer"). */
type Entry = { fact: string; order: number; label: string; value: string | null; alone?: true };

/**
 * Each fact of a record as the display says it, by its fact's name (a range by its smallest fact's, an object's part by
 * "fact.path"), in the contract's order; null value: none stated. Every fact but the ones the contract's display.hide names,
 * the label field among them (the record whole leaves it out: it is the row's name). Pure.
 */
function entriesOf(c: EntityContract, p: Pick<Projection, "facts" | "asWritten"> & Linked, tz?: string): Entry[] {
  const hide = (c.display?.hide ?? {}) as Record<string, string>;
  const entries: Entry[] = [];
  const odd = cellsNotUnderstood(c, p);
  // A declared range is said once, as its card says it, where its smallest fact stands ("asking rent: $4.88/SF/mo NNN").
  const ranges = Object.values(c.ranges ?? {});
  for (const [k, f] of Object.entries(c.facts)) {
    if (hide[k]) continue;
    // A date's precision and the day it was said are said with the date (L65), never as lines of their own.
    if (/(Precision|SaidOn|Said|Confirm)$/.test(k) && c.facts[k.replace(/(Precision|SaidOn|Said|Confirm)$/, "")]?.kind === "date") continue; // parse-only: our own fact names
    const range = ranges.find((r) => r.min === k);
    if (range) {
      const said = rangeSaid(c, range, p.facts);
      const cell = odd.byFact.get(range.min) ?? odd.byFact.get(range.max);
      entries.push({ fact: k, order: 0, label: range.label, value: said.sort != null ? said.text : cell ? notUnderstoodSaid(cell) : null });
      continue;
    }
    if (ranges.some((r) => r.max === k)) continue;
    const v = p.facts[k];
    const unit = (f as { unit?: string }).unit;
    // A value with none stated whose file held a cell not understood: that cell, as written.
    const at = (value: string | null, label = f.label, fact = k, alone?: true) => entries.push({ fact, order: ORDER[f.kind] ?? 3, label, value: value ?? (odd.byFact.has(k) ? notUnderstoodSaid(odd.byFact.get(k)!) : null), ...(alone ? { alone } : {}) });
    if (f.kind === "object") {
      // Its labelled typed parts (the ones its search names), each by its own label; nothing else of it.
      for (const t of c.searchTargets.filter((x) => x.fact === k && x.path.length && x.label)) at(partValue(valueAt(v, t.path), t.unit), t.label, `${k}.${t.path.join(".")}`);
      continue;
    }
    if (v == null || v === "") { at(null); continue; }
    // A fact said with another of the same record, by typed values (EntitySpec.display.saidWith; B1: a status with its blanks still empty).
    const withOther = (c.display as { saidWith?: Record<string, (x: unknown, facts: Record<string, unknown>) => string | null> } | undefined)?.saidWith?.[k]?.(v, p.facts);
    if (withOther) { at(withOther, f.label, k, true); continue; }
    // A link whose record's name says what it is (RefFact.alone): that name alone.
    if (f.kind === "ref") { const name = linkSaid(k, v, p.links); if (name) at(name, f.label, k, f.alone); }
    else if (f.kind === "words") at(String(v));
    else if (f.kind === "money" && typeof v === "object") {
      const m = v as { value?: number | null; unit?: string | null; basis?: string | null; words?: string | null };
      at(typeof m.value === "number" && m.unit ? valueSaid({ type: "money", unit: null, value: { value: m.value, unit: m.unit, basis: m.basis ?? null } }) : m.words ?? null);
    } else if (f.kind === "date" && typeof v === "string") {
      // A DAY AS EXACT AS HE SAID IT (L65): a date fact with a typed precision beside it (<fact>Precision, <fact>SaidOn) is said as
      // its period with the day he said it ("June 2027 (said Oct 25)"); none, or a day: the day.
      at(storedDaySaid(c, k, v, p.facts));
    }
    // A moment by its day, year and time in his zone ("Fri, Oct 3, 2026, 2:00 PM"): an appointment's hour is never dropped.
    else if (f.kind === "datetime") at(momentSaid(v as string, tz, { time: true, year: true }));
    // A choice with its own words for the screen, by its typed value (EnumFact.said): "their offer", never "whose round: them".
    else if (f.kind === "enum" && typeof v === "string" && f.said?.[v]) at(f.said[v]!, f.label, k, true);
    // A text fact holding our code, in its own words (EntitySpec.display.said): "letter of intent", never "loi".
    else if (typeof v === "string" && (c as unknown as { display?: { said?: Record<string, (x: string) => string> } }).display?.said?.[k]) at((c as unknown as { display: { said: Record<string, (x: string) => string> } }).display.said[k](v));
    else at(partValue(v, unit));
  }
  return entries;
}

/**
 * EACH FACT OF A RECORD AS THE SCREEN SHOWS IT (spec 13.4, 10-19): by its fact's name, said by its type as the display says it
 * ("7,500 SF", "$1.55/SF/mo NNN", "Oct 3, 2026"), "not stated" when none is, or the cell not understood as written. For a
 * screen route to send beside the row, so no screen formats a record's value by hand. Pure.
 */
export function saidOf(c: EntityContract, p: Pick<Projection, "facts" | "asWritten"> & Linked, tz?: string): Record<string, string> {
  return Object.fromEntries(entriesOf(c, p, tz).map((e) => [e.fact, e.value ?? NOT_STATED]));
}

/** Some facts of a record as one line, in the order named, each "label: value" as the display says it; only those stated; null when none is. Pure. */
export function factsLine(c: EntityContract, p: Pick<Projection, "facts" | "asWritten"> & Linked, facts: string[], tz?: string): string | null {
  const all = entriesOf(c, p, tz);
  const line = facts.map((f) => all.find((e) => e.fact === f)).filter((e): e is Entry => !!e && e.value != null).map((e) => (e.alone ? e.value! : `${e.label}: ${e.value}`));
  return line.length ? line.join(", ") : null;
}

/**
 * THE NAMES A RECORD'S FACTS CAN BE ASKED FOR BY (query_records `fields` and `sortField`, 10-20): its contract's fields and
 * facts, its declared ranges, and the fields he added (by their own names), never a fact the contract's display.hide names.
 * A link is asked for by its fact and said by the linked record's name; his words by the fact that keeps them. Pure.
 */
export function pickableNames(c: EntityContract, custom: Iterable<string> = []): string[] {
  const hide = (c.display?.hide ?? {}) as Record<string, string>;
  const shownFact = (k: string) => !!c.facts[k] && !hide[k];
  const out = new Set<string>([
    ...Object.keys(c.ranges ?? {}),
    ...Object.keys(c.facts).filter(shownFact),
    ...Object.entries(c.fields).filter(([, d]) => shownFact(d.fact)).map(([n]) => n),
    ...Array.from(custom),
  ]);
  return Array.from(out);
}

/** One fact of a record asked for by name, as the display says it: its label, its value (null: not stated), its figure or words to sort by. */
export type Picked = { label: string; value: string | null; sort: number | string | null };

/**
 * ONE FACT OF A RECORD ASKED FOR BY NAME (pickableNames), AS THE DISPLAY SAYS IT: a range (or either of its two facts) as its
 * card cell says it, a fact or one of its fields by its label and value, a field he added by its label and value. The
 * record's name (its label field) is null: it is the row's name already. Undefined for a name the record has no such fact by.
 * Pure.
 */
export function pickedOf(c: EntityContract, p: Shownable, name: string, tz?: string): Picked | null | undefined {
  const mine = p.custom?.[name];
  if (mine && !c.facts[name] && !c.fields[name]) {
    const v = mine.value;
    const sort = typeof v === "number" ? v : v && typeof v === "object" ? (v as { value: number }).value : typeof v === "string" ? v : null;
    return { label: mine.label, value: valueSaid(mine), sort };
  }
  const fact = c.ranges?.[name] ? c.ranges[name].min : c.fields[name]?.fact ?? (c.facts[name] ? name : undefined);
  if (!fact) return undefined;
  if (fact === c.labelField) return null;
  const range = Object.values(c.ranges ?? {}).find((r) => r.min === fact || r.max === fact);
  if (range) { const cell = rangeSaid(c, range, p.facts); return { label: range.label, value: cell.sort == null ? null : cell.text, sort: cell.sort }; }
  const all = entriesOf(c, p, tz).filter((e) => e.fact === fact || e.fact.startsWith(`${fact}.`));
  if (!all.length) return undefined;
  const v = p.facts[fact];
  // A link sorts by the linked record's name, never by its #id.
  const sort = c.facts[fact].kind === "ref" ? all[0]?.value ?? null : typeof v === "number" || typeof v === "string" ? v : v instanceof Date ? v.getTime() : v && typeof v === "object" && typeof (v as { value?: unknown }).value === "number" ? (v as { value: number }).value : null;
  const stated = all.filter((e) => e.value != null);
  return { label: all.length === 1 ? all[0].label : c.facts[fact].label, value: stated.length ? stated.map((e) => (all.length === 1 ? e.value! : `${e.label} ${e.value}`)).join(", ") : null, sort: stated.length ? sort : null };
}

/**
 * WHETHER A NAME'S VALUE IS ALREADY SAID INSIDE ANOTHER NAME'S CELL (pass 2, N13: every listing row read "$2.92/SF/mo Modified
 * Gross · Modified Gross"): a range's cell says its basis, so the basis asked beside that range is not a cell again. Pure.
 */
export function saidWithin(c: EntityContract, name: string, others: string[]): boolean {
  const fact = c.fields[name]?.fact ?? (c.facts[name] ? name : undefined);
  if (!fact) return false;
  return Object.entries(c.ranges ?? {}).some(([k, r]) => r.basis === fact
    && others.some((o) => o !== name && (o === k || o === r.min || o === r.max || c.fields[o]?.fact === r.min || c.fields[o]?.fact === r.max)));
}

/** Whether the contract's card already shows the fact a name asks for (a card's range shows both of its facts). Pure. */
export function onCard(c: EntityContract, name: string): boolean {
  const card = c.display?.card ?? [];
  if (card.indexOf(name) >= 0) return true;
  const fact = c.fields[name]?.fact ?? (c.facts[name] ? name : undefined);
  if (!fact) return false;
  return card.some((k) => k === fact || (c.ranges?.[k] && (c.ranges[k].min === fact || c.ranges[k].max === fact)));
}

/** The display projection of one record (see the head of this file). `tz`: his zone, for a moment's day. Pure. */
export function displayOf(c: EntityContract, p: Shownable, tz?: string): Shown {
  const odd = cellsNotUnderstood(c, p);
  // The record whole leaves out its name (its label field): the row, the card and the panel title say it already.
  const ordered = entriesOf(c, p, tz).filter((e) => e.fact !== c.labelField).map((e, i) => ({ ...e, i })).sort((a, b) => a.order - b.order || a.i - b.i);
  return {
    stated: [
      ...ordered.filter((e) => e.value != null).map((e) => ({ label: e.alone ? "" : e.label, value: e.value! })),
      // The fields he added, each by its own label, its value by its own type (customFields.ts valueSaid): one column each in a
      // spreadsheet, as the contract's facts are.
      ...Object.values(p.custom ?? {}).map((r) => ({ label: r.label, value: valueSaid(r) })),
      // The other facts kept in extras (otherFacts.ts, #93), each by its key's own words and its value as said: shown with
      // their labels in the opened record (#25, "grease trap installed: yes", "frontage ft: 42 ft").
      ...extraStatedFacts(c, p),
      // His fields whose cell in the file was not understood, with that cell.
      ...odd.fields.filter((x) => !Object.values(p.custom ?? {}).some((r) => (r as { label?: string }).label === x.label)).map((x) => ({ label: x.label, value: notUnderstoodSaid(x.asWritten) })),
    ],
    // His free words (a note) are never listed as "not stated" (#99: "not stated: note" on a card): only facts that are figures,
    // days, choices or links are said as not stated.
    notStated: ordered.filter((e) => e.value == null && c.facts[e.fact.split(".")[0]]?.kind !== "words").map((e) => e.label),
    ...(c.display?.card?.length ? { card: cardCellsOf(c, p, tz).flatMap((x, i) => (x.sort == null ? [] : [{ label: cardColumns(c)[i].label, text: x.text }])) } : {}),
  };
}

/**
 * THE OTHER FACTS IN A RECORD'S STATED FIELDS (#25): each key of its extras (otherFacts.ts, #93) with a stored value, by
 * its own words and its value as said ("grease trap installed: yes", "frontage ft: 42 ft"). A record with none shows
 * nothing extra. Pure.
 */
function extraStatedFacts(c: EntityContract, p: Pick<Projection, "facts">): Array<{ label: string; value: string }> {
  const f = otherFactsOf(c);
  const raw = f ? p.facts[f] : null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.entries(raw as Record<string, OtherFact>)
    .filter(([, x]) => !!x && typeof x === "object" && x.value !== null && x.value !== undefined)
    .map(([key, x]) => ({ label: otherKeyWords(key), value: otherFactSaid(x) }));
}

/** One cell of a record's card: as said ("4,000 to 10,000 SF"), and its figure or words to sort by (null: none stated). */
type CardCell = { text: string; sort: number | string | null };
/** A record's card (EntitySpec.display.card): its few cells, and the record whole for the tap that opens it. */
export type CardOf = { cells: CardCell[]; whole: Shown };

/** A range of two facts as said, figures first: "4,000 to 10,000 SF", "from 4,000 SF", "$1.55/SF/mo NNN". Pure. */
function rangeSaid(c: EntityContract, r: NonNullable<EntityContract["ranges"]>[string], facts: Record<string, unknown>): CardCell {
  const lo = typeof facts[r.min] === "number" ? facts[r.min] as number : null;
  const hi = typeof facts[r.max] === "number" ? facts[r.max] as number : null;
  if (lo == null && hi == null) return { text: NOT_STATED, sort: null };
  const unit = (c.facts[r.min] as { unit?: string }).unit;
  const n = (x: number) => (unit?.startsWith("usd") ? moneySaid(x) : x.toLocaleString("en-US"));
  // What the range is in, from its facts' own unit: "/SF/mo" for a rent per SF per month, " SF" for a size.
  // The owner's issue 23 (10-18): a rent per SF per month says its "/SF/mo"; the label says no per SF.
  // A range of any dollar unit says what it is per ("/mo", "/SF/yr"): $4.25/SF/mo is not $4.25/mo (the owner's order, 10-20).
  const tail = unit === "sq_ft" ? " SF" : unit && PER_SAID[unit] ? PER_SAID[unit]! : "";
  const said = lo != null && hi != null ? (lo === hi ? `${n(lo)}${tail}` : `${n(lo)} to ${n(hi)}${tail}`) : lo != null ? `from ${n(lo)}${tail}` : `up to ${n(hi!)}${tail}`;
  const basis = r.basis && facts[r.basis] != null && facts[r.basis] !== "" ? ` ${wordOf(facts[r.basis])}` : "";
  return { text: `${said}${basis}`, sort: lo ?? hi };
}

/**
 * A RECORD'S CARD IN A LIST (EntitySpec.display.card; the owner's test, 10-18, rule 9): its few declared facts, each a cell
 * said as the display says it (a range by rangeSaid), in the declared order; the record whole beside them for the tap.
 * Null when the contract declares no card. Pure.
 */
export function cardOf(c: EntityContract, p: Shownable, tz?: string): CardOf | null {
  if (!c.display?.card?.length) return null;
  return { cells: cardCellsOf(c, p, tz), whole: displayOf(c, p, tz) };
}

/** A record's card cells (EntitySpec.display.card), each as the display says it, in the card's order. Pure. */
function cardCellsOf(c: EntityContract, p: Shownable, tz?: string): CardCell[] {
  const names = c.display?.card ?? [];
  // Each cell by its fact's NAME (never by its label: a label two facts share, or a fact the record whole leaves out, read
  // "not stated" over a value on file, the owner's order 10-20): the fact's own entry, an object's parts together.
  const entries = entriesOf(c, p, tz);
  return names.map((k): CardCell => {
    const r = c.ranges?.[k];
    if (r) return rangeSaid(c, r, p.facts);
    const mine = entries.filter((e) => (e.fact === k || e.fact.startsWith(`${k}.`)) && e.value != null);
    const said = !mine.length ? null : mine.length === 1 && mine[0].fact === k ? mine[0].value! : mine.map((e) => `${e.label} ${e.value}`).join(", ");
    const v = p.facts[k];
    const sort = typeof v === "number" || typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { value?: unknown }).value === "number" ? (v as { value: number }).value : said;
    return said == null ? { text: NOT_STATED, sort: null } : { text: said, sort: c.facts[k]?.kind === "ref" ? said : sort };
  });
}

/** A card's columns, by what he calls each (a range by its label), in the card's order. Pure. */
export function cardColumns(c: EntityContract): Array<{ label: string; figure: boolean }> {
  return (c.display?.card ?? []).map((k) => {
    const r = c.ranges?.[k];
    if (r) return { label: r.label, figure: true };
    const kind = c.facts[k].kind;
    return { label: c.facts[k].label, figure: kind === "integer" || kind === "number" || kind === "money" };
  });
}

/**
 * A RECORD ON A CARD OR A PANEL LINE, AS ONE LINE (L110, the owner's screen 10-23, rule 9): each fact with a value, figures first,
 * "smallest space: 7,500 SF · their offer · ..."; never what it does not state (a round of three terms listed some forty
 * empty ones). What is not stated stays on the record whole (Shown.notStated), opened. Pure.
 */
export function displayLine(s: Shown): string {
  return recordLine(s.stated);
}
