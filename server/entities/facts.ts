/**
 * THE KINDS OF FACT A CONTRACT IS MADE OF (entity contracts, 10-17; ENTITY-CONTRACT-DESIGN.md 2.1).
 *
 * A fact is one business fact, declared once: its type, its unit or its list of values, its checks, the column (or
 * columns) it is kept in, and the line the model reads for it. Everything else (the tool's field, the validator, the
 * store's write, the reader's typed value, the search filter) is made from it in defineEntity.ts, so they cannot
 * drift apart.
 *
 * The value schemas here are built ONCE, when the fact is declared, and every generated form reuses the same object:
 * the JSON schema the model is shown (z.toJSONSchema) and the validator that checks its call are one thing.
 *
 * No `number | string` for a figure or a day: a figure is a number with its unit, a day is YYYY-MM-DD. The model turns
 * his words into them; code never parses words (rule 4).
 */
import { periodFactSchema } from "./datePrecision";
import { z } from "zod";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/** Every unit a plain figure may carry, defined once. */
export const UNITS = ["sq_ft", "ft", "usd", "usd_per_year", "usd_per_month", "usd_per_sf_per_month", "percent", "day_of_month", "hour_of_day", "count", "amps", "volts", "year", "minutes", "seconds", "days", "months", "years", "miles", "stars"] as const;
export type Unit = (typeof UNITS)[number];

export type FactKind = "integer" | "number" | "money" | "date" | "datetime" | "enum" | "boolean" | "text" | "words" | "ref" | "object" | "list";

/** What the column must be for each kind of fact (drizzle's columnType). The binding test holds them together. */
export const COLUMN_TYPES: Record<FactKind | "moneyValue" | "moneyUnit" | "moneyWords", readonly string[]> = {
  integer: ["PgInteger", "PgSerial"],
  number: ["PgNumericNumber", "PgNumeric", "PgDoublePrecision", "PgReal"],
  money: [],
  moneyValue: ["PgNumericNumber", "PgNumeric"],
  moneyUnit: ["PgVarchar", "PgText"],
  moneyWords: ["PgVarchar", "PgText"],
  date: ["PgDateString"],
  datetime: ["PgTimestamp", "PgTimestampString"],
  // A choice in a text column, or in a Postgres enum of the same values (tasks.status G3.5, reviewResponses.status G3.9).
  enum: ["PgVarchar", "PgText", "PgEnumColumn"],
  boolean: ["PgBoolean"],
  text: ["PgVarchar", "PgText"],
  words: ["PgVarchar", "PgText"],
  ref: ["PgInteger"],
  object: ["PgJsonb"],
  // A list in a jsonb column, or in a Postgres array of the same items (listings.spaceUseKinds, G3.14b).
  list: ["PgJsonb", "PgArray"],
};

type Common = {
  /** What he calls it, in plain words, for what is said back ("available from", "building size"): never a field name. */
  label: string;
  /** The line the model reads for this fact: what it is and how to pass it. Figures first in what is said back (rule 9). */
  describe: string;
  /** Never written to a log line or a trace. */
  sensitive?: boolean;
  /**
   * What a list, a headline or a row calls it, a word or two, beside its figure ("available", "building", "built"): rule 9,
   * figures first. None: the figure says it alone (a space's "4,950 SF").
   */
  short?: string;
  /**
   * ITS HOME, WHEN IT IS A COPY (build-1031 Rule 5, one home per fact): "<kind>.<fact>", the one store that owns the fact; this one is a
   * reading kept as read, a printed value, or a read of that home. Absent: this fact is its own home.
   */
  copyOf?: string;
  /**
   * WHY IT IS ITS RECORD'S OWN, when another kind keeps a different fact by the same name (build-1031 Rule 5: a contact's address is where
   * the person is, a building's is the building's). Absent: none shares its name, or the other is its copy (copyOf).
   */
  ownOf?: string;
};

/**
 * THESE FACTS AS COPIES OF THEIR HOME (Rule 5): each fact `home` names a home for is marked copyOf it; the rest stay their own home.
 * The facts are otherwise unchanged. Pure.
 */
export const asCopies = <T extends Record<string, object>>(facts: T, home: (key: string) => string | null): T =>
  Object.fromEntries(Object.entries(facts).map(([k, f]) => { const h = home(k); return [k, h ? { ...f, copyOf: h } : f]; })) as T;

/** THESE FACTS AS THEIR RECORD'S OWN (Rule 5): each fact `why` gives a reason for is marked ownOf it; the rest unchanged. Pure. */
export const asOwn = <T extends Record<string, object>>(facts: T, why: Record<string, string>): T =>
  Object.fromEntries(Object.entries(facts).map(([k, f]) => [k, why[k] ? { ...f, ownOf: why[k] } : f])) as T;

/** One column a fact is kept in. */
export type Col = AnyPgColumn;

export type IntegerFact = Common & { kind: "integer"; column: Col; unit: Unit; min?: number; max?: number; schema: z.ZodNumber };
export type NumberFact = Common & { kind: "number"; column: Col; unit: Unit; schema: z.ZodNumber };
/** A day, kept with how exact it was said (FIX3, 0218): its precision column, and whether it is a day said ahead (a period ended is refused). */
export type DateFact = Common & { kind: "date"; column: Col; schema: z.ZodString; precision: Col; ahead?: true };
export type DatetimeFact = Common & { kind: "datetime"; column: Col; schema: z.ZodString };
/** The zod schema of a choice from a fixed list. */
export type EnumSchema<V extends readonly [string, ...string[]]> = z.ZodEnum<{ [K in V[number]]: K }>;
export type EnumFact<V extends readonly [string, ...string[]] = readonly [string, ...string[]]> = Common & {
  kind: "enum"; column: Col; vocabulary: V;
  /** The column's own spelling of a value, where it differs (a property kind "apartments" kept as "multifamily"). */
  storedAs?: Partial<Record<string, string>>;
  /**
   * AN OPEN LIST (item 10, 10-21): the list's name (openLists.ts). Its words are the vocabulary and every word his records were
   * written with; a new word is taken and kept for his business (store.ts keepWords), never refused for being new. At run time
   * the schema takes any word; the type names the list's own.
   */
  open?: string;
  /**
   * EACH VALUE AS THE SCREEN SAYS IT, WHOLE (L110, the owner's screen 10-23, rule 9: a round's card read "whose round: them"):
   * the value's own words in place of its label and value ("their offer"), by the typed value. Absent: label and value, as
   * every choice is said. The screen only; Claude reads the typed value.
   */
  said?: Partial<Record<V[number], string>>;
  /**
   * VALUES NO LONGER MADE (plan 11-03, batch A): kept in the vocabulary so a stored record keeps reading as it is (rule 18), and left out of
   * every form that makes or changes a record (defineEntity's create and update forms, and every tool generated from them).
   */
  notMade?: readonly V[number][];
  schema: EnumSchema<V>;
};
export type BooleanFact = Common & { kind: "boolean"; column: Col; schema: z.ZodBoolean };
/**
 * `match`: a text fact that NAMES something (a town, a ZIP, a lease type as a file writes it) is searched as any of the
 * values the model passes, compared whole, case and spacing aside (search from types: "anyText"). Absent: his words, not
 * searched. Never a match inside the words: the model names the values, code compares them whole (rule 4).
 */
export type TextFact = Common & { kind: "text"; column: Col; maxLength: number; match?: "whole"; schema: z.ZodString };
/**
 * HIS OWN WORDS, NEVER A FIGURE (design 2.4): a preference, a story, a reason. `notFor` names the facts that may never be
 * passed here; the contract test feeds each of them to the tool and expects it refused with the typed field named.
 */
export type WordsFact = Common & { kind: "words"; column: Col; maxLength: number; notFor: string[]; schema: z.ZodString };
export type RefFact = Common & {
  kind: "ref"; column: Col; to: string; schema: z.ZodNumber;
  /**
   * THE LINKED RECORD'S NAME SAYS WHAT IT IS (L110, rule 9: "unit turn: Unit turn: Suite 5 at 1450 Harrow Road"): on a card the
   * link is said by that name alone, without its label. The screen only.
   */
  alone?: true;
};
export type ObjectFact<S extends z.ZodObject<z.ZodRawShape> = z.ZodObject<z.ZodRawShape>> = Common & { kind: "object"; column: Col; schema: S };
export type ListFact = Common & { kind: "list"; column: Col; schema: z.ZodArray<z.ZodTypeAny> };
/**
 * A FIGURE WITH ITS UNIT AND, ON A LEASE, ITS BASIS (e.g. 2.10 / per SF per month / NNN; rule 14). Shown to the model as
 * `<name>Value`, `<name>Unit`, `<name>Basis` and, when it keeps his words beside it, `<name>` itself.
 */
export type MoneyFact<U extends readonly [string, ...string[]] = readonly [string, ...string[]], B extends readonly [string, ...string[]] = readonly [string, ...string[]]> = Common & {
  kind: "money";
  columns: { value: Col; unit: Col; basis?: Col; words?: Col };
  units: U;
  bases?: B;
  /**
   * HIS WORDS STAND WITHOUT A FIGURE (a round's term, G3.10): "3 to 5 years", "a stepped rent" are kept as words with no
   * number, and read back as the fact with its value empty. Absent: a fact with no number is none (a listing's asking).
   */
  wordsAlone?: boolean;
  /** The longest his words may be (none: 200, as the listing's asking column takes). */
  wordsMax?: number;
  /** Its bases are an open list (item 10): the list's name; a new basis is taken and kept, as an open enum's word. */
  basesOpen?: string;
  schemas: { value: z.ZodNumber; unit: EnumSchema<U>; basis?: EnumSchema<B>; words?: z.ZodString };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Fact = IntegerFact | NumberFact | MoneyFact<any, any> | DateFact | DatetimeFact | EnumFact<any> | BooleanFact | TextFact | WordsFact | RefFact | ObjectFact<any> | ListFact;

/** A day as the database keeps it, YYYY-MM-DD, and a real day on the calendar. Pure. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string" || v.length !== 10) return false;
  // parse-only: an ISO day's machine shape, YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** An ISO date-time with its offset, as the model passes one. Pure. */
function isIsoDateTime(v: unknown): v is string {
  if (typeof v !== "string") return false;
  // parse-only: an ISO date-time's machine shape
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(new Date(v).getTime());
}

/**
 * A WHOLE NUMBER, checked as one; shown to the model as a number with its line (and its bounds when it has real ones),
 * never the 16-digit safe-integer bound zod's int() prints. Positive unless a floor is given.
 */
export function wholeNumber(describe: string, min?: number, max?: number): z.ZodNumber {
  let s = min != null ? z.number().min(min) : z.number().positive();
  if (max != null) s = s.max(max);
  return s.refine(Number.isInteger, { message: "a whole number" }).describe(describe) as unknown as z.ZodNumber;
}

/**
 * WHAT A TYPED PART OF AN OBJECT FACT IS CALLED (search from types, 10-17; trace 3832: a record's height was typed in
 * its specs and could not be searched). Every typed part of an object fact is searchable from its type (defineEntity.ts);
 * the part says, once, where it is declared, what he calls it (`label`: "ceiling"), its unit, the word or two a row
 * says beside its figure (`short`: "ft clear", so a row reads "22 ft clear"), and, only where its path alone would say the
 * wrong thing, the filter's name (`as`: a space's doors are spaceDoors, never the building's). Kept beside the schema, never
 * in it, so what the model reads of a create or an update form does not change.
 */
export type PartSay = { label: string; unit?: Unit; short?: string; as?: string };
const PART_SAY = new WeakMap<z.ZodTypeAny, PartSay>();
/** A part of an object fact's shape with what it is called (outermost: after .optional() and .describe()). */
export function part<S extends z.ZodTypeAny>(schema: S, say: PartSay): S {
  PART_SAY.set(schema, say);
  return schema;
}
/** What a part is called, when it was declared with part(). */
export const partSay = (schema: z.ZodTypeAny): PartSay | undefined => PART_SAY.get(schema);

/**
 * AN OPEN LIST'S WORD (item 10, 10-21): any word, its line naming the list's own and saying a new one is kept. Which word a
 * value is, an existing one or a new one, is Claude's to say; no word is matched here.
 */
export function openWord(vocabulary: readonly string[], describe: string): z.ZodString {
  return z.string().trim().min(1).max(64).describe(`${describe} One of ${vocabulary.map((v) => `"${v}"`).join(", ")}, or a word of the business's own: one his records already use, or a new one, kept for him from then on. A word that means one of these is that one.`);
}

/** The fact builders. Each value schema is made here, once, with its line for the model. */
export const fact = {
  integer: (o: Common & { column: Col; unit: Unit; min?: number; max?: number }): IntegerFact => ({ ...o, kind: "integer", schema: wholeNumber(o.describe, o.min, o.max) }),
  /** A figure, positive unless a floor is given (`min: 0` where none is a value on file: nothing owed, a rent of $0). */
  number: (o: Common & { column: Col; unit: Unit; min?: number }): NumberFact => ({ ...o, kind: "number", schema: (o.min != null ? z.number().min(o.min) : z.number().positive()).describe(o.describe) }),
  /**
   * EVERY DATE AS EXACT AS HE SAID IT (FIX3, the owner 10-31: "every date the model can pass takes a precision, and a month is always
   * accepted"): a day or a period he said (L148), written as the period's first day with its precision in `precision`, the column beside
   * it (0218). Required, so no date is declared without one. `ahead`: a day said ahead (a need-by, a due day), where a period that had
   * already ended when he said it is refused (the owner 10-28); a day of something that happened is never refused for being past.
   */
  date: (o: Common & { column: Col; precision: Col; ahead?: true }): DateFact => ({
    ...o, kind: "date",
    // The typed period the model passes (F3), or the day and period forms code writes and old records keep; stored as the day (text here).
    schema: periodFactSchema(o.describe) as unknown as z.ZodString,
  }),
  datetime: (o: Common & { column: Col }): DatetimeFact => ({
    ...o, kind: "datetime", schema: z.string().refine(isIsoDateTime, { message: "a date and time, YYYY-MM-DDTHH:MM with its offset" }).describe(o.describe),
  }),
  enum: <const V extends readonly [string, ...string[]]>(o: Common & { column: Col; vocabulary: V; storedAs?: Partial<Record<V[number], string>>; open?: string; said?: Partial<Record<V[number], string>>; notMade?: readonly V[number][] }): EnumFact<V> => ({
    ...o, kind: "enum",
    schema: (o.open ? openWord(o.vocabulary, o.describe) : z.enum(o.vocabulary as unknown as [string, ...string[]]).describe(o.describe)) as unknown as EnumSchema<V>,
  }),
  boolean: (o: Common & { column: Col }): BooleanFact => ({ ...o, kind: "boolean", schema: z.boolean().describe(o.describe) }),
  text: (o: Common & { column: Col; maxLength: number; match?: "whole" }): TextFact => ({
    ...o, kind: "text", schema: z.string().trim().min(1).max(o.maxLength).describe(o.describe),
  }),
  words: (o: Common & { column: Col; maxLength: number; notFor: string[] }): WordsFact => ({
    ...o, kind: "words", schema: z.string().trim().min(1).max(o.maxLength).describe(o.describe),
  }),
  ref: (o: Common & { column: Col; to: string; alone?: true }): RefFact => ({ ...o, kind: "ref", schema: wholeNumber(o.describe) }),
  object: <S extends z.ZodObject<z.ZodRawShape>>(o: Common & { column: Col; shape: S }): ObjectFact<S> => ({ label: o.label, describe: o.describe, sensitive: o.sensitive, column: o.column, kind: "object", schema: o.shape.describe(o.describe) as S }),
  list: (o: Common & { column: Col; item: z.ZodTypeAny }): ListFact => ({ label: o.label, describe: o.describe, sensitive: o.sensitive, column: o.column, kind: "list", schema: z.array(o.item).describe(o.describe) }),
  money: <const U extends readonly [string, ...string[]], const B extends readonly [string, ...string[]]>(o: Common & {
    columns: { value: Col; unit: Col; basis?: Col; words?: Col }; units: U; bases?: B;
    /** The lines for each part, after the fact's own. */
    say: { value: string; unit: string; basis?: string; words?: string };
    /** A floor for the number (none: above zero). A round's term may be 0 (no free rent). */
    min?: number;
    wordsAlone?: boolean;
    wordsMax?: number;
    basesOpen?: string;
  }): MoneyFact<U, B> => ({
    label: o.label, describe: o.describe, sensitive: o.sensitive, kind: "money", columns: o.columns, units: o.units, bases: o.bases,
    ...(o.basesOpen ? { basesOpen: o.basesOpen } : {}),
    ...(o.wordsAlone ? { wordsAlone: true } : {}), ...(o.wordsMax != null ? { wordsMax: o.wordsMax } : {}),
    schemas: {
      value: (o.min != null ? z.number().min(o.min) : z.number().positive()).describe(o.say.value),
      unit: z.enum(o.units as unknown as [string, ...string[]]).describe(o.say.unit) as unknown as EnumSchema<U>,
      ...(o.columns.basis && o.bases ? { basis: (o.basesOpen ? openWord(o.bases, o.say.basis ?? "") : z.enum(o.bases as unknown as [string, ...string[]]).describe(o.say.basis ?? "")) as unknown as EnumSchema<B> } : {}),
      ...(o.columns.words ? { words: z.string().trim().min(1).max(o.wordsMax ?? 200).describe(o.say.words ?? "") } : {}),
    },
  }),
};
