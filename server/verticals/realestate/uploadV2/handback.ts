/**
 * THE UPLOAD PIPELINE'S HAND-BACK (UPLOAD-PLAN phases 0 and 2, the owner's approval 10-22): what Claude's parser writes for one
 * document, typed, and the zod schema our code checks it with. Code never reads a word of it to decide anything (rule 4): every
 * value arrives as {value, unit, basis, raw, page}, already typed by Claude; our code checks the types, normalizes units with
 * the one unit function (normalize.ts) and stores each value in its fixed column (save.ts). A fact none of the fixed fields
 * holds goes in `extras`, typed the same way. Missing is value null with raw "Not stated", never invented.
 *
 * Three files: listings.jsonl (one line per suite), properties.jsonl (one line per property), report.json (the loop's report).
 */
import { z } from "zod";
import { isIsoDay } from "../../../entities/facts";
import { PROPERTY_KINDS, USE_KINDS } from "../entities/vocabularies";

/** The pipeline's name on every row it writes (the owner's addition, 10-22: no silent routing). */
export const PIPELINE = "upload_v2";
/** The hand-back's version: a cached parser written for another version is not used. 2 (the owner's fix rule 1, 10-30): a typed fact
 *  printed in a suite's text ("1 Grade Level Door") also goes in its own key, so each layout's kept parser is written again once. 3 (0211):
 *  the lease kind and a sublease's end, typed. */
export const SCHEMA_VERSION = 3;
/** What a missing value's raw says. */
export const NOT_STATED = "Not stated";

/** The units a rent may be quoted in, typed. */
export const RENT_UNITS = ["usd_per_sf_per_month", "usd_per_sf_per_year", "usd_per_month", "usd_per_year"] as const;
export type RentUnit = (typeof RENT_UNITS)[number];
/** How exact a day is. */
export const PRECISIONS = ["day", "month", "quarter", "year"] as const;
export type Precision = (typeof PRECISIONS)[number];

const raw = z.string().describe("The value exactly as printed; \"Not stated\" when the document does not state it.");
const page = z.number().int().positive().nullable().describe("The page it was read from.");

/** Any value of extras: a number, words, yes or no, or a day; its unit and basis when it has them. */
export const EXTRA = z.object({
  value: z.union([z.number(), z.string(), z.boolean()]).nullable(),
  unit: z.string().nullable(),
  basis: z.string().nullable(),
  raw,
  page,
});
export type Extra = z.infer<typeof EXTRA>;

const words = z.object({ value: z.string().trim().min(1).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });
const figure = (unit: z.ZodTypeAny) => z.object({ value: z.number().nonnegative().nullable(), unit, basis: z.null().optional(), raw, page });
const size = figure(z.literal("sf").nullable().optional());
const year = z.object({ value: z.number().int().min(1700).max(2100).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });
/** A rent: its figure, the unit it is quoted in, and its lease basis (NNN, Modified Gross, ...) as Claude named it. */
const rent = z.object({
  value: z.number().nonnegative().nullable(),
  unit: z.enum(RENT_UNITS).nullable(),
  basis: z.string().trim().min(1).max(64).nullable(),
  raw,
  page,
}).refine((r) => r.value == null || r.unit != null, { message: "a rent figure needs its unit" });
/** A day, with how exact it is: the first day of the month, quarter or year it names; "now" for available now. */
const day = z.object({
  value: z.union([z.literal("now"), z.string().refine(isIsoDay, { message: "a day, YYYY-MM-DD" })]).nullable(),
  precision: z.enum(PRECISIONS).nullable(),
  unit: z.null().optional(),
  basis: z.null().optional(),
  raw,
  page,
}).refine((d) => d.value == null || d.value === "now" || d.precision != null, { message: "a day needs its precision" });
/** Yes or no as the document states it (build-1030 M1: "Divisible: No"). */
const yesNo = z.object({ value: z.boolean().nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });
const email = z.object({ value: z.string().trim().toLowerCase().email().max(320).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });
/** Direct or sublease, as the file states the lease type (0211, FIX2 rule 1: a sublet is a sublease). */
const leaseKind = z.object({ value: z.enum(["direct", "sublease"]).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });
/** Whose figure a largest contiguous size is (plan 11-02, step 5): the suite's own, its floor's or its building's. */
export const CONTIG_OF = ["suite", "floor", "building"] as const;
export type ContigOf = (typeof CONTIG_OF)[number];
const contigOf = z.object({ value: z.enum(CONTIG_OF).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });
/** A day, YYYY-MM-DD (a sublease's end: the first day of the month the file names). */
const isoDay = z.object({ value: z.string().refine(isIsoDay, { message: "a day, YYYY-MM-DD" }).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });

/** The contact a line names, as printed. */
const contact = {
  contact_name: words,
  contact_company: words,
  contact_phone: words,
  contact_email: email,
};
const propertyType = z.object({ value: z.enum(PROPERTY_KINDS).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });

/** An operating charge (CAM, NNN charges): its figure per SF a month or a year. */
const charge = z.object({ value: z.number().nonnegative().nullable(), unit: z.enum(["usd_per_sf_per_month", "usd_per_sf_per_year"]).nullable(), basis: z.null().optional(), raw, page })
  .refine((r) => r.value == null || r.unit != null, { message: "a charge figure needs its unit" });
const feet = figure(z.literal("ft").nullable().optional());
const dollars = figure(z.literal("usd").nullable().optional());
/** A count has no unit: one given beside its number ("0 shared") leaves the number as the count (owner 10-23, D9), the words kept in raw. */
const count = figure(z.string().nullable().optional().transform(() => null));

/** The kinds of space a suite's use is, each from the one list (Stable 1.0 item 2): a list, never words. */
const useKinds = z.object({ value: z.array(z.enum(USE_KINDS)).min(1).nullable(), unit: z.null().optional(), basis: z.null().optional(), raw, page });

/** Each field of a suite line with its value's type (listings.jsonl): the listing's own typed columns, each once. */
export const SUITE_FIELDS = {
  property_id: words, suite: words, address: words, city: words, state: words, zip: words, floor: words, space_use: words, lease_type: words,
  sf_min: size, sf_max: size, rent_min: rent, rent_max: rent, availability: day,
  lease_term: words, clear_height: feet, dock_doors: count, grade_doors: words, grade_door_count: count, parking_spaces: count, opex: charge, sale_price: dollars,
  space_use_kinds: useKinds,
  time_on_market: words, year_built: year, building_sf: size,
  // build-1030 M1: the largest contiguous size and whether it can be divided, typed (they were left among the extras).
  largest_contiguous_sf: size, divisible: yesNo,
  // plan 11-02, step 5: whose figure the largest contiguous size is (a "Building Contig SF" column is the building's).
  largest_contiguous_of: contigOf,
  // 0211: the lease kind and a sublease's end, typed.
  lease_kind: leaseKind, sublease_ends: isoDay,
  ...contact,
} as const;
/** Each field of a property line with its value's type (properties.jsonl). */
export const PROPERTY_FIELDS = {
  property_id: words, name: words, address: words, city: words, state: words, zip: words, property_type: propertyType, building_sf: size, year_built: year, ...contact,
} as const;

const extrasShape = z.record(z.string().min(1), EXTRA);
/** One suite (listings.jsonl), as stored: every value of its type, a value that was not its type made none with its raw kept. */
/** The fields whose columns keep a raw twin (the size, the rent, the availability; a building's address, size and year). */
const SUITE_RAW = new Set(["sf_min", "sf_max", "rent_min", "rent_max", "availability"]);
const PROPERTY_RAW = new Set(["address", "building_sf", "year_built"]);
export const SUITE_LINE = z.object({ page: z.number().int().positive().nullable(), ...SUITE_FIELDS, extras: extrasShape });
export type SuiteLine = z.infer<typeof SUITE_LINE>;
/** One property (properties.jsonl), as stored. */
export const PROPERTY_LINE = z.object({ page: z.number().int().positive().nullable(), ...PROPERTY_FIELDS, extras: extrasShape });
export type PropertyLine = z.infer<typeof PROPERTY_LINE>;

/** The keys of a value that are read: everything else on it is named (otherKeys) and left out. */
const VALUE_KEYS = new Set(["value", "unit", "basis", "raw", "page", "precision"]);
type ValueIn = { value?: unknown; unit?: unknown; basis?: unknown; raw?: unknown; page?: unknown; precision?: unknown };
const pageOf = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : null);
const rawIn = (x: ValueIn | null): string => (x && typeof x.raw === "string" ? x.raw : x && x.value != null ? (typeof x.value === "string" ? x.value : JSON.stringify(x.value)) : NOT_STATED);
const plain = (v: unknown): string => (typeof v === "string" ? `"${v}"` : JSON.stringify(v) ?? "nothing");
/**
 * A BARE VALUE IS THAT VALUE (the owner's go, 10-23, report 05's suites): where the hand-back gives a field (or an extra) as plain
 * text, a number, yes or no, or nothing, instead of its {value, raw, ...} object, it is taken as that value, its raw the same text,
 * read on its line's page, and then checked by the field's own type like any other. Nothing about it is guessed: no unit, basis or
 * precision is added, so a bare rent or day still needs the unit or precision its type asks for. One place for every field: the
 * line's fields and its extras both come through here. Pure.
 */
function asValue(x: unknown, linePage: number | null, withPrecision: boolean): unknown {
  if (x !== null && typeof x === "object") return x;
  if (x !== null && typeof x !== "string" && typeof x !== "number" && typeof x !== "boolean") return x;
  return { value: x, unit: null, basis: null, raw: x == null ? NOT_STATED : typeof x === "string" ? x : String(x), page: x == null ? null : linePage, ...(withPrecision ? { precision: null } : {}) };
}

/**
 * ONE LINE MADE THE STORED SHAPE, NEVER REFUSED (the owner, 10-22): each value checked by its field's type; one that is not of its
 * type is kept as none with its raw as printed and a flag ("rent_min \"Call\" is not of its type"), never moved to words. Extras
 * are checked for their entry's shape only, never by their keys: an entry of another shape is kept, its raw as given, flagged.
 * A key the schema does not name is kept among the extras, flagged. Pure.
 */
function storedLine(fields: Record<string, z.ZodTypeAny>, o: Record<string, unknown>, where: string, flags: string[], rawTwins: ReadonlySet<string>, moved?: Map<string, number>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  /** The raw of a value not of its type whose column keeps no raw twin: kept among the extras under the field's own key. */
  const rawKept: Record<string, Extra> = {};
  const page = pageOf(o.page);
  if (page == null) flags.push(`${where}: its page ${plain(o.page)} is not a page number; kept with no page`);
  out.page = page;
  const at = page != null ? `page ${page}, ${where}` : where;
  /** A value's keys none of ours reads (Claude's own notes on it): named on the run, never a reason to refuse it. */
  const otherKeys = (k: string, x: unknown) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) return;
    const more = Object.keys(x).filter((key) => !VALUE_KEYS.has(key));
    if (more.length) flags.push(`${at}: ${k} also carried ${more.map((key) => `${key} = ${JSON.stringify((x as Record<string, unknown>)[key])}`).join(", ")}; not read`);
  };
  for (const [k, schema] of Object.entries(fields)) {
    const x = asValue(o[k], page, k === "availability");
    otherKeys(k, x);
    if (x === undefined) { out[k] = { value: null, unit: null, basis: null, raw: NOT_STATED, page: null, ...(k === "availability" ? { precision: null } : {}) }; continue; }
    const ok = schema.safeParse(x);
    if (ok.success) { out[k] = ok.data; continue; }
    const xi = (x && typeof x === "object" ? x : { value: x }) as ValueIn;
    const basis = k.startsWith("rent_") && typeof xi.basis === "string" && xi.basis.trim() && xi.basis.length <= 64 ? xi.basis.trim() : null;
    out[k] = { value: null, unit: null, basis, raw: rawIn(xi), page: pageOf(xi.page), ...(k === "availability" ? { precision: null } : {}) };
    if (!rawTwins.has(k)) rawKept[k] = { value: null, unit: null, basis: null, raw: rawIn(xi), page: pageOf(xi.page) };
    flags.push(`${at}: ${k} ${plain(xi.value)} is not of its type (${ok.error.issues.map((i) => i.message).join("; ")}); stored as none with its raw "${rawIn(xi)}"${rawTwins.has(k) ? "" : " kept among the extras"}`);
  }
  const extras: Record<string, Extra> = {};
  const keep = (key: string, given: unknown) => {
    const e = asValue(given, page, false);
    otherKeys(`the extra "${key}"`, e);
    const ok = EXTRA.safeParse(e);
    if (ok.success) { extras[key] = ok.data; return; }
    const ei = (e && typeof e === "object" ? e : { value: e }) as ValueIn;
    const value = typeof ei.value === "number" || typeof ei.value === "string" || typeof ei.value === "boolean" ? ei.value : null;
    extras[key] = { value, unit: typeof ei.unit === "string" ? ei.unit : null, basis: typeof ei.basis === "string" ? ei.basis : null, raw: rawIn(ei), page: pageOf(ei.page) };
    flags.push(`${at}: the extra "${key}" is not of the entry's shape (${ok.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}); kept, its raw as given`);
  };
  if (o.extras && typeof o.extras === "object" && !Array.isArray(o.extras)) for (const [key, e] of Object.entries(o.extras as Record<string, unknown>)) keep(key, e);
  else if (o.extras !== undefined) { keep("unread_extras", { value: null, unit: null, basis: null, raw: JSON.stringify(o.extras), page }); }
  for (const [key, e] of Object.entries(o)) {
    if (key === "page" || key === "extras" || key in fields) continue;
    flags.push(`${at}: "${key}" is no field of the line; kept among its extras`);
    keep(key, e);
  }
  for (const [k, e] of Object.entries(rawKept)) if (!(k in extras)) extras[k] = e;
  if (fields === SUITE_FIELDS) for (const m of placeKeptAside(out, extras)) { if (moved) moved.set(m, (moved.get(m) ?? 0) + 1); else flags.push(`${at}: ${m}`); }
  out.extras = extras;
  return out;
}

/**
 * THE KEYS A READ HAS KEPT ASIDE FOR THE CONTIGUOUS SIZE AND DIVISIBLE, BY WHOSE FIGURE EACH IS (plan 11-02, step 5). Exact keys
 * the reader has used for them (the stored readings' own keys), each with the typed value the model passed: a key is looked up,
 * never read as words. The desk's ruling: a file's "Building Contig SF" may be each suite's contiguous size, labeled as the
 * building's figure.
 */
const CONTIG_KEPT: ReadonlyArray<{ key: string; of: ContigOf }> = [
  { key: "sf_floor_contig", of: "floor" }, { key: "floor_contiguous", of: "floor" }, { key: "floor_contiguous_area", of: "floor" },
  { key: "building_contiguous_sf", of: "building" }, { key: "sf_bldg_contig", of: "building" }, { key: "building_contiguous", of: "building" }, { key: "building_contiguous_area", of: "building" },
];
const DIVISIBLE_KEPT = "divisible";

/**
 * A suite's contiguous size and divisible, moved from the extras to their fields where the line gives none (plan 11-02, step 5):
 * its floor's first, else its building's, each labeled whose it is (a size the line gives keeps the "of" the line gives, or none); divisible as passed, yes or no. A
 * value moved leaves the extras; an entry not of its field's type stays among them. Each move is named on the run. Pure but for
 * the line given.
 */
function placeKeptAside(out: Record<string, unknown>, extras: Record<string, Extra>): string[] {
  const said: string[] = [];
  const lc = out.largest_contiguous_sf as { value: number | null };
  if (lc.value == null) for (const { key, of } of CONTIG_KEPT) {
    const e = extras[key];
    const sized = e && size.safeParse({ value: e.value, unit: e.unit ?? null, raw: e.raw, page: e.page });
    if (!sized || !sized.success || sized.data.value == null || !(sized.data.value > 0)) continue;
    out.largest_contiguous_sf = sized.data;
    out.largest_contiguous_of = { value: of, unit: null, basis: null, raw: e.raw, page: e.page };
    delete extras[key];
    said.push(`the extra "${key}" is the largest contiguous size, the ${of}'s figure; moved to its field`);
    break;
  }
  const d = extras[DIVISIBLE_KEPT];
  if ((out.divisible as { value: boolean | null }).value == null && d && typeof d.value === "boolean") {
    out.divisible = { value: d.value, unit: null, basis: null, raw: d.raw, page: d.page };
    delete extras[DIVISIBLE_KEPT];
    said.push(`the extra "${DIVISIBLE_KEPT}" is whether the suite is divisible; moved to its field`);
  }
  return said;
}
/**
 * report.json, READ FIELD BY FIELD, NEVER REFUSED (the owner, 10-22, after the golden run's warm pass: a round's own key
 * "count_mismatches" made the strict check throw the whole file out; "no check may reject a whole file; it flags"). Each key
 * we read is taken when it is of its type; one missing or of another type is taken as none and flagged; every key we do not
 * read is named on the run with its value (extraction_runs.flags). A report that cannot be read at all is the report of none.
 */
export type Round = { round: number; started_at: number | null; ended_at: number | null; unparsed_lines: number | null; pages_with_zero_rows: number[];
  extracted_spaces: number | null; extracted_properties: number | null; failures: number | null };
export type Report = { pages: number | null; stated_listings: number | null; stated_spaces: number | null; stated_properties: number | null;
  /** The day the document says it is as of, YYYY-MM-DD; none when it states none (the upload's time is used then). */ report_date: string | null;
  rounds: Round[]; flagged_pages: number[]; no_listings: boolean;
  /** WHAT THE EXPORT SAYS IT COVERS (plan item a): the filters it prints (towns, space uses, size range), as printed; none when it prints
   *  none. Read by the model, kept typed; the save's freshness pass works out the rest from the rows. */
  coverage: { towns: string[]; types: string[]; sfMin: number | null; sfMax: number | null } | null };
const whole0 = z.number().int().nonnegative();
const pageNo = z.number().int().positive();
const seconds = z.number().nonnegative();
const ROUND_READ = { round: pageNo, started_at: seconds, ended_at: seconds, unparsed_lines: whole0, pages_with_zero_rows: z.array(pageNo), extracted_spaces: whole0, extracted_properties: whole0, failures: whole0 } as const;
const REPORT_READ = { pages: pageNo, stated_listings: whole0, stated_spaces: whole0, stated_properties: whole0, report_date: z.string().refine(isIsoDay), flagged_pages: z.array(pageNo), no_listings: z.boolean() } as const;

/** One object's keys we read, each of its type or none (flagged); the rest named. Pure. */
function fieldsRead<K extends string>(o: Record<string, unknown>, read: Record<K, z.ZodTypeAny>, where: string, flags: string[], optional: ReadonlySet<string>): Record<K, unknown> {
  const out = {} as Record<K, unknown>;
  for (const k of Object.keys(read) as K[]) {
    const x = o[k];
    if (x === undefined || x === null) { out[k] = null; if (!optional.has(k)) flags.push(`${where}: "${k}" is not given; taken as none`); continue; }
    const ok = read[k].safeParse(x);
    if (ok.success) out[k] = ok.data;
    else { out[k] = null; flags.push(`${where}: "${k}" ${JSON.stringify(x)} is not of its type; taken as none`); }
  }
  const more = Object.keys(o).filter((k) => !(k in read) && k !== "rounds");
  if (more.length) flags.push(`${where} carried keys not read: ${more.map((k) => `${k} = ${JSON.stringify(o[k])}`).join("; ")}`);
  return out;
}

/** report.json as text, read (see above). Pure. */
export function readReport(text: string | null, flags: string[]): Report {
  let o: unknown = null;
  if (text == null) flags.push(`${REPORT_FILE} was not handed back; the read is taken with no report`);
  else { try { o = JSON.parse(text); } catch { flags.push(`${REPORT_FILE} is not whole JSON; the read is taken with no report`); } }
  const top = (o && typeof o === "object" && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
  const r = fieldsRead(top, REPORT_READ, REPORT_FILE, o == null ? [] : flags, new Set(["no_listings", "report_date", "stated_listings", "stated_spaces", "stated_properties"]));
  const rounds: Round[] = [];
  if (Array.isArray(top.rounds)) top.rounds.forEach((x, i) => {
    const ro = (x && typeof x === "object" && !Array.isArray(x) ? x : {}) as Record<string, unknown>;
    const f = fieldsRead(ro, ROUND_READ, `${REPORT_FILE} round ${i + 1}`, flags, new Set());
    rounds.push({ round: (f.round as number | null) ?? i + 1, started_at: f.started_at as number | null, ended_at: f.ended_at as number | null, unparsed_lines: f.unparsed_lines as number | null,
      pages_with_zero_rows: (f.pages_with_zero_rows as number[] | null) ?? [], extracted_spaces: f.extracted_spaces as number | null, extracted_properties: f.extracted_properties as number | null, failures: f.failures as number | null });
  });
  else if (o != null) flags.push(`${REPORT_FILE}: "rounds" is not a list; no round is on the run`);
  return { pages: r.pages as number | null, stated_listings: r.stated_listings as number | null, stated_spaces: r.stated_spaces as number | null, stated_properties: r.stated_properties as number | null,
    report_date: r.report_date as string | null, rounds, flagged_pages: (r.flagged_pages as number[] | null) ?? [], no_listings: r.no_listings === true,
    coverage: coverageRead(top.coverage, flags) };
}

/** The report's printed coverage, each part of its type or none (flagged); none when it gives none. Pure. */
function coverageRead(x: unknown, flags: string[]): Report["coverage"] {
  if (x == null) return null;
  if (typeof x !== "object" || Array.isArray(x)) { flags.push(`${REPORT_FILE}: "coverage" is not an object; taken as none`); return null; }
  const o = x as Record<string, unknown>;
  const words = (v: unknown, k: string) => { if (v == null) return []; if (Array.isArray(v) && v.every((w) => typeof w === "string")) return (v as string[]).map((w) => w.trim()).filter(Boolean); flags.push(`${REPORT_FILE}: coverage "${k}" is not a list of words; taken as none`); return []; };
  const num = (v: unknown, k: string) => { if (v == null) return null; if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.round(v); flags.push(`${REPORT_FILE}: coverage "${k}" is not a number; taken as none`); return null; };
  const c = { towns: words(o.towns, "towns"), types: words(o.space_uses, "space_uses"), sfMin: num(o.sf_min, "sf_min"), sfMax: num(o.sf_max, "sf_max") };
  return c.towns.length || c.types.length || c.sfMin != null || c.sfMax != null ? c : null;
}

/** The files' names, in the sandbox's output folder. */
export const LISTINGS_FILE = "listings.jsonl";
export const PROPERTIES_FILE = "properties.jsonl";
export const REPORT_FILE = "report.json";
export const PARSER_FILE = "parser.py";
/** The text of each page Claude OCR'd, one {"page", "text"} per line (phase 8, a page with no text layer). */
export const PAGES_FILE = "pages.jsonl";

/** A line that is not whole JSON: the file and its line number (it cannot be placed on a page). Named on the run, never fatal. */
export type LineRefused = { file: string; line: number; page: number | null; why: string };
export type HandBack = { suites: SuiteLine[]; properties: PropertyLine[]; report: Report; refused: LineRefused[];
  /** Each value kept as none with its raw, each extra kept as given, each key moved to extras: named, never refused. */ flags: string[] };

/** A jsonl file's lines made the stored shape (storedLine); a line that is not whole JSON is named. Pure. */
function linesOf<T>(file: string, text: string, fields: Record<string, z.ZodTypeAny>, schema: z.ZodType<T>, label: (o: Record<string, unknown>) => string, flags: string[]): { ok: T[]; refused: LineRefused[] } {
  const ok: T[] = [], refused: LineRefused[] = [];
  const moved = new Map<string, number>();
  text.split("\n").forEach((l, i) => {
    if (!l.trim()) return;
    let v: unknown;
    try { v = JSON.parse(l); } catch { refused.push({ file, line: i + 1, page: null, why: "not whole JSON" }); return; }
    if (!v || typeof v !== "object" || Array.isArray(v)) { refused.push({ file, line: i + 1, page: null, why: "not a JSON object" }); return; }
    const o = v as Record<string, unknown>;
    ok.push(schema.parse(storedLine(fields, o, `${file} line ${i + 1}${label(o)}`, flags, fields === SUITE_FIELDS ? SUITE_RAW : PROPERTY_RAW, moved)));
  });
  for (const [m, n] of Array.from(moved)) flags.push(`${file}, ${n} line${n === 1 ? "" : "s"}: ${m}`);
  return { ok, refused };
}

/** One line of the per-page fallback made the stored shape, as the parser's lines are (storedLine). Pure. */
export function storedOf(kind: "suite" | "property", o: Record<string, unknown>, where: string, flags: string[]): SuiteLine | PropertyLine {
  return kind === "property" ? PROPERTY_LINE.parse(storedLine(PROPERTY_FIELDS, o, where, flags, PROPERTY_RAW)) : SUITE_LINE.parse(storedLine(SUITE_FIELDS, o, where, flags, SUITE_RAW));
}

const idOf = (o: Record<string, unknown>, k: string) => { const x = o[k] as { value?: unknown } | undefined; return x && typeof x.value === "string" ? ` (${x.value})` : ""; };

/** The three files read: the suites, the properties and the report. Nothing here refuses the file: what cannot be read is flagged. Pure. */
export function checkHandBack(files: { listings: string | null; properties: string | null; report: string | null }): HandBack {
  const flags: string[] = [];
  const report = readReport(files.report, flags);
  if (files.listings == null) flags.push(`${LISTINGS_FILE} was not handed back`);
  if (files.properties == null) flags.push(`${PROPERTIES_FILE} was not handed back`);
  const s = linesOf(LISTINGS_FILE, files.listings ?? "", SUITE_FIELDS, SUITE_LINE, (o) => `${idOf(o, "property_id")}${idOf(o, "suite")}`, flags);
  const p = linesOf(PROPERTIES_FILE, files.properties ?? "", PROPERTY_FIELDS, PROPERTY_LINE, (o) => idOf(o, "property_id"), flags);
  for (const r of [...s.refused, ...p.refused]) flags.push(`${r.file} line ${r.line} is ${r.why}; it could not be read, so nothing of it is stored`);
  return { suites: s.ok, properties: p.ok, report, refused: [...s.refused, ...p.refused], flags };
}
