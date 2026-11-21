/**
 * FIELDS HE ADDS, TYPED (G3.12, 10-17; ENTITY-CONTRACT-DESIGN.md 2.5). A fact he states that no contract has yet (a
 * listing's roll-up doors before anyone made them a column) is kept as a typed custom field, never as a note or a line
 * of words (rule 14: value, unit and basis each typed):
 *  - a field is defined once per business and kind of record (entityAttributeDefs): its type, its unit, its choices;
 *  - a value is one row per record (entityAttributeValues), in the column of its type; a new value is a new row, the one
 *    before marked not current and pointed at it (rule 5: never written over);
 *  - every registered contract takes them through its store (store.ts: `custom` on create and update, `custom` on every
 *    read) and its generated search (defineEntity.ts: one `custom` filter on every search shape, customFilter.ts, run by
 *    store.ts searchWhere in the same query), so no contract declares them;
 *  - every reader shows them through one helper (customLinesOf, customSentence), figures first.
 *
 * This file is the only one that writes the two tables, and only the store calls its writes (retiredLegacy.test.ts). The
 * lines on the record of changes are the store's. Nothing here reads his words (rule 4): the model passes the typed value.
 */
import { resultLine } from "../sendResult";
import { z } from "zod";
import { and, eq, isNull, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { inList } from "../inList";
import { entityAttributeDefs, entityAttributeValues, vocabularyWords } from "../../drizzle/schema";
import { loginColumn } from "../_core/loginScope";
import { getDb } from "../db";
import { isIsoDay, UNITS } from "./facts";
import { CUSTOM_FILTER, type CustomFilterEntry } from "./customFilter";
import { asPeriod, PERIOD_INPUT, periodForm, periodRange, periodSaid } from "./datePrecision";
import { sameValue } from "../../shared/sameValue";
import { figureSaid } from "./display";

/** The types a field he adds may have. */
export const CUSTOM_TYPES = ["integer", "number", "money", "date", "boolean", "enum", "text"] as const;
export type CustomType = (typeof CUSTOM_TYPES)[number];
/** A money figure's unit. */
export const MONEY_UNITS = ["usd", "usd_per_month", "usd_per_year", "usd_per_sf", "usd_per_sf_per_month", "usd_per_sf_per_year"] as const;
/** The kinds the store logs these changes under, on the record of changes. */
export const CUSTOM_VALUE_KIND = "custom_value";
export const CUSTOM_DEF_KIND = "custom_field";

export type CustomDef = { id: number; entity: string; key: string; label: string; type: CustomType; unit: string | null; choices: string[] | null; createdAt: Date };
/** A value as its type: a figure, a day (YYYY-MM-DD), a yes or no, a choice, words (text type only), or a money figure. */
export type CustomValue = number | string | boolean | { value: number; unit: string | null; basis: string | null };
/** One field's value on a record, as a reader shows it. */
export type CustomRead = { label: string; type: CustomType; unit: string | null; value: CustomValue;
  /** Read from the record it is part of (its building, N1): that record's label; absent for its own value. */ of?: string };

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
async function dbOrThrow(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

const D = entityAttributeDefs;
const V = entityAttributeValues;

function defOf(row: typeof D.$inferSelect): CustomDef {
  const list = Array.isArray(row.enumValues) ? (row.enumValues as unknown[]).map(String) : null;
  return { id: row.id, entity: row.entity, key: row.key, label: row.label, type: row.type as CustomType, unit: row.unit ?? null, choices: list && list.length ? list : null, createdAt: row.createdAt };
}

// ── Defining a field ────────────────────────────────────────────────────────────

const UNIT_SAID: Record<string, string> = {
  sq_ft: "SF", ft: "ft", usd: "dollars", usd_per_year: "dollars a year", usd_per_month: "dollars a month", percent: "percent", day_of_month: "day of the month", hour_of_day: "hour of the day",
  count: "count", amps: "amps", volts: "volts", year: "year", months: "months", years: "years", days: "days", minutes: "minutes", usd_per_sf: "dollars per SF", usd_per_sf_per_month: "dollars per SF per month", usd_per_sf_per_year: "dollars per SF per year",
};

/**
 * THE FORM OF A NEW FIELD (op add_field): its name in a form, what he calls it, its type, and what its type needs: a figure
 * its unit, a money figure its unit (and, when it has one, its bases), a choice its list. Pure.
 */
export const FIELD_DEF_FORM = z.object({
  // parse-only: a form field's machine name, camelCase letters and digits
  key: z.string().regex(/^[a-z][a-zA-Z0-9]{1,39}$/, { message: "a name in camelCase, letters and digits" })
    .describe("The field's name in a form, camelCase (rollUpDoors)."),
  // Kept whole (rule 1; 0080): no length is set on his name for it.
  label: z.string().trim().min(2).describe("What he calls it, in his plain words (roll-up doors)."),
  type: z.enum(CUSTOM_TYPES).describe("integer: a whole count; number: a figure; money: a dollar figure; date: a day; boolean: yes or no; enum: one of a fixed list; text: words only when the fact is no figure, day, choice or yes/no."),
  // A FIGURE'S OWN UNIT (the owner, 10-20: power in megawatts, demand in kW, an STC rating, air changes per hour, gallons, gpm per
  // sq ft, each a number with its unit): one of ours, or a unit of the figure's own, named as one snake_case word.
  // parse-only: a unit's machine name, snake_case letters and digits
  unit: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, { message: "a unit in snake_case (megawatts, gallons_per_minute)" }).optional()
    .describe(`A figure's unit (integer, number: ${UNITS.join(", ")}, or the figure's own unit in snake_case, such as megawatts, kilowatts, decibels, air_changes_per_hour, gallons, gpm_per_sq_ft) or a money figure's (${MONEY_UNITS.join(", ")}). Required for integer, number and money; none for the others.`),
  choices: z.array(z.string().trim().min(1)).optional()
    .describe("enum: its list of choices (at least two). money: its bases, when it has them (nnn, gross). None for the others."),
  // ONE FACT, ONE FIELD, CHECKED AT THE SAVE (gap 2, the owner's yes 10-21: ceilingHeightFt was made beside the listing's own
  // clearHeightFt, with ceilingHeight, marketedCeilingHeightFt and clearHeightExtraInches): a new field says which existing field
  // its fact is, or why it is none of them. Which is which is Claude's to say, by what each holds; no name is matched.
  sameAs: z.string().trim().min(1).max(64).optional()
    .describe("A new field only: when its fact is one this kind of record already holds (one of our fields or one of his), that field's name: nothing is made; use that field."),
  differentFrom: z.string().trim().min(8).optional()
    .describe("A new field only: why its fact is none of the fields this kind of record already holds, ours and his, by what each holds (not by its name). A new field with neither this nor sameAs is not made, and the fields the kind has are handed back."),
}).strict().superRefine((d, ctx) => {
  const figure = d.type === "integer" || d.type === "number";
  if (figure && (!d.unit || (MONEY_UNITS as readonly string[]).indexOf(d.unit) >= 0)) ctx.addIssue({ code: "custom", path: ["unit"], message: `a ${d.type === "integer" ? "count" : "figure"} needs its unit (${UNITS.join(", ")}, or its own in snake_case); a dollar figure is money` });
  if (d.type === "money" && (!d.unit || (MONEY_UNITS as readonly string[]).indexOf(d.unit) < 0)) ctx.addIssue({ code: "custom", path: ["unit"], message: `a money figure needs its unit (${MONEY_UNITS.join(", ")})` });
  if (!figure && d.type !== "money" && d.unit) ctx.addIssue({ code: "custom", path: ["unit"], message: `a ${d.type} has no unit` });
  if (d.type === "enum" && (!d.choices || new Set(d.choices).size < 2 || new Set(d.choices).size !== d.choices.length)) ctx.addIssue({ code: "custom", path: ["choices"], message: "a choice needs its list: at least two, each once" });
  if (d.type === "money" && d.choices && new Set(d.choices).size !== d.choices.length) ctx.addIssue({ code: "custom", path: ["choices"], message: "each basis once" });
  if (d.type !== "enum" && d.type !== "money" && d.choices?.length) ctx.addIssue({ code: "custom", path: ["choices"], message: `a ${d.type} has no choices` });
});
export type FieldDefInput = z.infer<typeof FIELD_DEF_FORM>;

/** The fields of a business, on file, for one kind of record or every kind; oldest first. A read that fails throws. */
export async function fieldsOf(businessId: number, entity?: string, db?: Db): Promise<CustomDef[]> {
  const d = db ?? (await dbOrThrow());
  const rows = await d.select().from(D).where(and(eq(D.businessId, businessId), isNull(D.retiredAt), entity ? eq(D.entity, entity) : undefined)).orderBy(D.id);
  return rows.map(defOf);
}

/** One field by its id, on file or taken off; null when the business has none by that id. */
export async function fieldById(businessId: number, id: number, db?: Db): Promise<(CustomDef & { retired: boolean }) | null> {
  const d = db ?? (await dbOrThrow());
  const [row] = await d.select().from(D).where(and(eq(D.businessId, businessId), eq(D.id, id))).limit(1);
  return row ? { ...defOf(row), retired: row.retiredAt != null } : null;
}

/**
 * A NEW FIELD WRITTEN (store.ts defineCustomField only), in the caller's transaction. The same name already on file is
 * handed back, nothing written: `same` when it is of the same type, unit and choices, otherwise refused by the store.
 */
export async function insertDef(tx: Db, businessId: number, entity: string, input: FieldDefInput, createdBy: number | null): Promise<{ def: CustomDef; created: boolean }> {
  const [had] = await tx.select().from(D).where(and(eq(D.businessId, businessId), eq(D.entity, entity), eq(D.key, input.key), isNull(D.retiredAt))).for("update").limit(1);
  if (had) return { def: defOf(had), created: false };
  const [row] = await tx.insert(D).values({ businessId, entity, key: input.key, label: input.label, type: input.type, unit: input.unit ?? null, enumValues: input.choices?.length ? input.choices : null, createdBy }).returning();
  return { def: defOf(row), created: true };
}

/** A field taken off (its undo, or his ask): marked, never deleted; its values stay on file (rule 5). */
export async function retireDef(tx: Db, businessId: number, id: number): Promise<boolean> {
  const done = await tx.update(D).set({ retiredAt: new Date() }).where(and(eq(D.businessId, businessId), eq(D.id, id), isNull(D.retiredAt))).returning({ id: D.id });
  return done.length > 0;
}

/** Whether two definitions are the same field (type, unit, choices). Pure. */
export function sameDef(def: CustomDef, input: FieldDefInput): boolean {
  return def.type === input.type && (def.unit ?? null) === (input.unit ?? null) && sameValue(def.choices ?? [], input.choices ?? []);
}

/**
 * A FIELD ON FILE IN THE FORM A NEW ONE IS GIVEN IN (FIELD_DEF_FORM): its key, label, type, and its unit and choices when it has
 * them. A reader that meets a field by a key the account already has uses this, so its values go into the field on file as
 * it is defined (the owner's test, 10-20: "Building class" was refused as a new field and its values kept as text). Pure.
 */
export function formOfDef(def: Pick<CustomDef, "key" | "label" | "type" | "unit" | "choices">): FieldDefInput {
  return { key: def.key, label: def.label, type: def.type, ...(def.unit ? { unit: def.unit } : {}), ...(def.choices?.length ? { choices: def.choices } : {}) } as FieldDefInput;
}

// ── A value, typed ──────────────────────────────────────────────────────────────

/** What a field's definition is, for checking a value of it: its label, type, unit and choices. */
type DefShape = { label: string; type: CustomType; unit?: string | null; choices?: string[] | null };

/** The schema a value of the field is checked against (the type said in his words when it is refused). Pure. */
export function valueSchemaOf(def: Pick<DefShape, "type" | "choices">): z.ZodTypeAny {
  switch (def.type) {
    case "integer": return z.number({ message: "a whole number" }).refine(Number.isInteger, { message: "a whole number" });
    case "number": return z.number({ message: "a figure" });
    case "money": return z.object({
      value: z.number({ message: "a dollar figure" }).min(0),
      // A basis his field did not list yet is taken and kept as one of its choices (item 10; keepChoices).
      ...(def.choices ? { basis: z.string().trim().min(1).max(64).optional() } : {}),
    }, { message: "a dollar figure, as {value}" }).strict();
    // A DAY OR A MONTH AS HE SAID IT (FIX3, the owner 10-31: every date the model can pass takes a month): a day YYYY-MM-DD, a month
    // YYYY-MM (or another typed period form), or the typed period; kept as its first day with its precision (columnsOf).
    case "date": return z.union([PERIOD_INPUT, z.string({ message: "a day YYYY-MM-DD, or a month YYYY-MM" }).refine((v) => isIsoDay(v) || !!asPeriod(v), { message: "a day YYYY-MM-DD, or a month YYYY-MM" })]);
    case "boolean": return z.boolean({ message: "yes or no" });
    // A CHOICE HIS FIELD DID NOT LIST YET IS TAKEN, NEVER REFUSED FOR BEING NEW (item 10, the owner's yes 10-21; N5: "No" and
    // "Unknown" were refused on all 39 suites of #450): it is kept as one of the field's choices at the write (keepChoices).
    // Which choice a word is, one on file or a new one, is Claude's to say (the read's check names a new one: reportSpaces.ts).
    case "enum": return z.string({ message: `one of ${(def.choices ?? []).join(", ")}, or a new choice` }).trim().min(1).max(64);
    case "text": return z.string({ message: "words" }).trim().min(1);
  }
}

/** The line a value takes on the record of changes and in a read: its typed value, the unit the field has. Pure. */
function typed(def: Pick<DefShape, "type" | "unit">, parsed: unknown): CustomValue {
  if (def.type === "money") {
    const m = parsed as { value: number; basis?: string };
    return { value: m.value, unit: def.unit ?? null, basis: m.basis ?? null }; // Rule 4: a unit not on file is never usd
  }
  // A date is handed on as its typed form: a day, or the period as said ("2029-02"), never a day he did not give.
  if (def.type === "date") { const p = asPeriod(parsed); return p ? periodForm(p.day, p.precision) : (parsed as CustomValue); }
  return parsed as CustomValue;
}

/** A value as the store takes it on a write (checkCustom): a figure, a day, a yes or no, a choice, words, or a money figure as {value, basis}. */
export type CustomInput = number | string | boolean | { value: number; basis?: string };

/** What a value of the field is, in his words ("a dollar figure", "one of A, B"), for a value that is not of it. Pure. */
export function typeSaid(def: Pick<DefShape, "type" | "choices">): string {
  switch (def.type) {
    case "integer": return "a whole number";
    case "number": return "a figure";
    case "money": return "a dollar figure";
    case "date": return "a day";
    case "boolean": return "yes or no";
    case "enum": return `one of ${(def.choices ?? []).join(", ")}`;
    case "text": return "words";
  }
}

/**
 * ONE VALUE CHECKED AS THE STORE CHECKS IT (the one check: checkCustom runs it on every write, and the import runs it on each
 * cell before a write, listingRows.ts): its typed value, or why it is not of its field's type, in the schema's words (for
 * Claude) and in his (`said`). Pure.
 */
export function checkValue(def: DefShape, raw: unknown): { value: CustomValue } | { why: string; said: string } {
  const ok = valueSchemaOf(def).safeParse(raw);
  if (!ok.success) return { why: ok.error.issues[0]?.message ?? "not of its type", said: `not ${typeSaid(def)}` };
  return { value: typed(def, ok.data) };
}

/** A value's columns: only the column of its type is set; valueText only for a field of the text type. Pure. */
export function columnsOf(def: CustomDef, v: CustomValue): Pick<typeof V.$inferInsert, "valueNumber" | "valueUnit" | "valueBasis" | "valueDate" | "valueDatePrecision" | "valueBool" | "valueText" | "valueEnum"> {
  const out = { valueNumber: null as number | null, valueUnit: null as string | null, valueBasis: null as string | null, valueDate: null as string | null, valueDatePrecision: null as string | null, valueBool: null as boolean | null, valueText: null as string | null, valueEnum: null as string | null };
  switch (def.type) {
    case "integer": case "number": out.valueNumber = v as number; out.valueUnit = def.unit; break;
    case "money": { const m = v as { value: number; unit: string; basis: string | null }; out.valueNumber = m.value; out.valueUnit = m.unit; out.valueBasis = m.basis; break; }
    // Its first day, and how exact it was said beside it (0218); a day keeps none, as before.
    case "date": { const p = asPeriod(v); out.valueDate = p ? p.day : (v as string); out.valueDatePrecision = p && p.precision !== "day" ? p.precision : null; break; }
    case "boolean": out.valueBool = v as boolean; break;
    case "enum": out.valueEnum = v as string; break;
    case "text": out.valueText = v as string; break;
  }
  return out;
}

/** A stored value read back as its field's type; null when the row holds none of its type. Pure. */
export function readValue(def: CustomDef, row: Pick<typeof V.$inferSelect, "valueNumber" | "valueUnit" | "valueBasis" | "valueDate" | "valueBool" | "valueText" | "valueEnum"> & { valueDatePrecision?: string | null }): CustomValue | null {
  const n = row.valueNumber == null ? null : Number(row.valueNumber);
  switch (def.type) {
    case "integer": case "number": return n;
    case "money": return n == null ? null : { value: n, unit: row.valueUnit ?? def.unit ?? "usd", basis: row.valueBasis ?? null };
    case "date": return row.valueDate == null ? null : periodForm(String(row.valueDate), row.valueDatePrecision);
    case "boolean": return row.valueBool ?? null;
    case "enum": return row.valueEnum ?? null;
    case "text": return row.valueText ?? null;
  }
}

/** One field given on a write, checked: its value as its type, or null to take it off. */
export type PreparedValue = { def: CustomDef; value: CustomValue | null };

/**
 * THE `custom` OF A WRITE, CHECKED AGAINST THE FIELDS ON FILE (store.ts create and update): each key a field of this kind
 * of record, each value of its field's type. A name with no field is refused by name ("no field for X"), a value of
 * another type by the field's label; nothing is ever kept as words in its place. Pure (the fields are given).
 */
export function checkCustom(defs: CustomDef[], recordLabel: string, custom: unknown,
  /** The fields the write takes off (store.ts UpdateCtx.clear, rule 2): a null for one of these takes its value off; a null for any other is no value stated, and skipped. */
  clears?: ReadonlySet<string>): { values: PreparedValue[] } | { refused: string } {
  if (custom === undefined || custom === null) return { values: [] };
  if (typeof custom !== "object" || Array.isArray(custom)) return { refused: `Nothing was changed: the fields he added are given by name, each with its value.` };
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const values: PreparedValue[] = [];
  const problems: string[] = [];
  const unknown: string[] = [];
  for (const [key, raw] of Object.entries(custom as Record<string, unknown>)) {
    if (raw === undefined) continue;
    // WRITING NEVER CLEARS (rule 2): a null takes a value off only when the write names the field to take off.
    if (raw === null && !clears?.has(key)) continue;
    const def = byKey.get(key);
    if (!def) { unknown.push(key); continue; }
    if (raw === null) { values.push({ def, value: null }); continue; }
    const ok = checkValue(def, raw);
    if ("why" in ok) { problems.push(`${def.label}: ${ok.why}`); continue; }
    values.push({ def, value: ok.value });
  }
  if (unknown.length) {
    const on = defs.length ? `the fields on a ${recordLabel} are ${defs.map((d) => `${d.key} (${d.label}, ${d.type})`).join(", ")}` : `a ${recordLabel} has no field added yet`;
    return { refused: `Not stored: no field for ${unknown.join(", ")} on a ${recordLabel}. Nothing was changed.\n\n${resultLine({ noField: unknown, fieldsOn: defs.map((d) => ({ field: d.key, label: d.label, type: d.type, ...(d.unit ? { unit: d.unit } : {}) })) }, [{ job: "change_a_record", args: { op: "add_field" } }])}` };
  }
  if (problems.length) return { refused: `Nothing was changed: ${problems.join("; ")}.` };
  return { values };
}

// ── A fact no field of the record has, sent with a change (change_record) ────────

/**
 * ONE FACT HE STATED THAT NO FIELD OF THE RECORD'S CONTRACT HAS, AS change_record CARRIES IT (the owner's rule, 10-20: every
 * new fact becomes a typed field on the fly, on any kind of record): its value as sent, and the field's form when the model
 * declared one (its label, type, unit, choices). The type is the model's; nothing here guesses one.
 */
export type AddedValue = { value: unknown; def?: FieldDefInput };

/** The place in a change's patch (change_record) for the facts he adds, by name: change.ts puts them there, doors.ts keeps them. */
export const ADDED = "custom";

/** A field's name as words, for his screen ("budgetAllIn" is "budget all in"). Format only. Pure. */
// parse-only: our own camelCase key shown as words
const keyWords = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();

/** A key of a record's other facts (otherFacts.ts): the upload's own keys, snake_case or camelCase. */
// parse-only: a key's machine name, letters, digits and underscores
export const OTHER_KEY = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,63}$/, { message: "a key in snake_case or camelCase" });

/** The parts a new field is declared with beside its value, in a change's patch: {label, type, unit, choices, textByNature, value}. */
const DECLARED = ["label", "type", "unit", "choices", "textByNature", "sameAs", "differentFrom"] as const;

/**
 * A FIGURE IS NEVER KEPT AS WORDS (the owner's #73, 10-21: "450A electrical service" from chat became a new text field beside the
 * listing's typed powerAmps; Fix A put the same rule on a file's read, reportSpaces.ts). A new text field is only for words that
 * are text by nature (a paragraph, a name, a description), and its declaration says so: "textByNature": true. Nothing of its
 * value is read to decide it. Why not, for Claude; `onFile`: the caller names the figure fields the record already has. Pure.
 */
export const TEXT_NOT_BY_NATURE = (key: string) => `${key}: a new text field is only for words that are text by nature (a paragraph, a name, a description), declared with "textByNature": true; a figure (amps, volts, a height, a count, a size) goes in the record's own field for it, by its name, or in a new integer or number field with its unit`;
export function textFieldMarked(def: { type?: unknown }, textByNature: unknown): boolean {
  return def.type !== "text" || textByNature === true;
}

/**
 * THE FIGURE FIELDS RECORDS OF THESE CONTRACTS ALREADY HAVE, BY NAME (#73): each contract's own figures and money, then the fields
 * added to it, each key with his name for it and its unit; said beside TEXT_NOT_BY_NATURE so Claude sets the field on file
 * (powerAmps) instead of making a second one. Read only; a failed read is thrown.
 */
type FigureContract = { name: string; label: string; fields: Record<string, { name: string; kind: string; part?: string }>; fieldLabel: (name: string) => string };
export async function figureFieldsSaid(businessId: number, contracts: FigureContract[],
  /** The contract's own facts the op writes (its OpSpec.fields), when it names them: only those are said of the contract's. */
  writes?: string[]): Promise<string> {
  const out: string[] = [];
  for (const c of contracts) {
    for (const f of Object.values(c.fields)) {
      if ((f.kind === "integer" || f.kind === "number" || f.kind === "money") && (!f.part || f.part === "value") && (!writes || writes.indexOf(f.name) >= 0)) out.push(`${f.name} (${c.fieldLabel(f.name)})`);
    }
    for (const d of await fieldsOf(businessId, c.name)) {
      if (d.type === "integer" || d.type === "number" || d.type === "money") out.push(`${d.key} (${d.label}, ${d.type}${d.unit ? `, ${d.unit}` : ""})`);
    }
  }
  return out.length ? `the figure fields a ${contracts[0].label} already has, by name: ${Array.from(new Set(out)).join("; ")}. Set the one the user's figure is for, by its name, with the figure alone in its unit.` : "";
}

/**
 * ONE ENTRY OF A CHANGE'S PATCH UNDER A NAME THE OP'S FORM DOES NOT HAVE, READ AS A FIELD HE ADDS (change.ts validatePatch):
 * a value with its declaration ({label, type, unit?, choices?, value}) is checked now, the declaration by the form a new field
 * takes and the value by that type; a bare value is for a field on file under that name, checked against it when the change
 * is made (routeAdded). Its name must be a field's name (camelCase). Pure.
 */
export function addedValueOf(key: string, raw: unknown,
  /** The record keeps its other facts in extras (otherFacts.ts, #93): its keys are the upload's own (power, parking_ratio), so a
   *  snake_case key is a key too. */ opts: { otherKey?: boolean } = {}): { added: AddedValue } | { why: string; onFile?: true } {
  const keyOk = opts.otherKey ? OTHER_KEY.safeParse(key).success : (FIELD_DEF_FORM.shape.key as z.ZodTypeAny).safeParse(key).success;
  if (!keyOk) return { why: `${key} is no field name (camelCase letters and digits, as rollUpDoors${opts.otherKey ? ", or a key of its other facts on file, as parking_ratio" : ""})` };
  const declared = raw !== null && typeof raw === "object" && !Array.isArray(raw) && "type" in (raw as object);
  if (!declared) return { added: { value: raw } };
  const { value, textByNature, ...rest } = raw as Record<string, unknown>;
  // An other fact's key is checked above; the declaration is checked by the form a new field takes, under a name of its form.
  const parsed0 = FIELD_DEF_FORM.safeParse({ ...rest, key: opts.otherKey ? "otherFact" : key });
  const parsed = parsed0.success ? { ...parsed0, data: { ...parsed0.data, key } } : parsed0;
  if (!parsed.success) {
    const i = parsed.error.issues[0] as { path?: PropertyKey[]; message?: string; code?: string; keys?: string[] };
    return { why: i?.code === "unrecognized_keys" ? `${key}: ${(i.keys ?? []).join(", ")} is no part of a new field (it takes ${DECLARED.join(", ")} and value)` : `${key}: ${String(i?.path?.[0] ?? "its form")} ${i?.message ?? "is not of its type"}` };
  }
  if (value === undefined) return { why: `${key}: no value was given with it` };
  if (!textFieldMarked(parsed.data, textByNature)) return { why: TEXT_NOT_BY_NATURE(key), onFile: true };
  if (value !== null) {
    const ok = checkValue(parsed.data, value);
    if ("why" in ok) return { why: `${key} (${parsed.data.label}, ${parsed.data.type}): its value is ${ok.why}` };
  }
  return { added: { value, def: parsed.data } };
}

/**
 * THE FACTS HE ADDS ON ONE RECORD, ROUTED AGAINST THE FIELDS ON FILE FOR ITS KIND (doors.ts, the one save path of change_record,
 * every kind): a name on file takes the value into that field, of the field's type as it is on file (a declared shape that
 * differs does not make a second field; a value that does not fit is refused naming the field and its type); a name not on
 * file is a field to define from its declaration, its value then kept; a name with neither is refused, the shape to send
 * said. Nothing is ever kept as words in place of a type. Pure (the fields are given).
 */
export function routeAdded(defs: CustomDef[], recordLabel: string, entries: Record<string, AddedValue>): { define: FieldDefInput[]; values: Record<string, unknown>;
  /** EACH ONE THAT COULD NOT BE TAKEN (rule 3): its name, why, and the form it takes; every other is taken. */ notTaken: Array<{ key: string; why: string; form: string }> } {
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const define: FieldDefInput[] = [];
  const values: Record<string, unknown> = {};
  const notTaken: Array<{ key: string; why: string; form: string }> = [];
  const NEW_FORM = `on file, a value of that field's type (a money field as {"value":<figure>,"basis":<one of its bases>}); new, {"label":"<his words>","type":"integer|number|money|date|boolean|enum|text","unit":"<for a figure or money>","choices":[<for an enum>],"value":<of that type>}`;
  for (const [key, a] of Object.entries(entries)) {
    const onFile = byKey.get(key);
    if (onFile) {
      if (a.value !== null) {
        const ok = checkValue(onFile, a.value);
        if ("why" in ok) { notTaken.push({ key, why: `${onFile.label} is ${typeSaid(onFile)} on every ${recordLabel}, and the value given is not ${typeSaid(onFile)}`, form: typeSaid(onFile) }); continue; }
      }
      values[key] = a.value;
      continue;
    }
    if (a.value === null) continue;
    if (!a.def) { notTaken.push({ key, why: `no field for ${keyWords(key)} on a ${recordLabel} yet, and no type was given for it`, form: NEW_FORM }); continue; }
    define.push(a.def);
    values[key] = a.value;
  }
  return { define, values, notTaken };
}

/** What could not be taken of the facts he adds, said: his words, then each name, why and form for Claude. "" for none. Pure. */
export function addedNotTakenSaid(defs: CustomDef[], recordLabel: string, notTaken: Array<{ key: string; why: string; form: string }>): string {
  if (!notTaken.length) return "";
  const on = defs.length ? `The fields on file on a ${recordLabel}: ${defs.map((d) => `${d.key} (${d.label}, ${d.type}${d.unit ? `, ${d.unit}` : ""})`).join(", ")}.` : `No field has been added to a ${recordLabel} yet.`;
  return `Not kept, because it was not given in a form it takes: ${notTaken.map((n) => keyWords(n.key)).join(", ")}; everything else was.\n\n${resultLine({ notTaken: notTaken.map((n) => ({ field: n.key, why: n.why, takes: n.form })), fieldsOn: defs.map((d) => ({ field: d.key, label: d.label, type: d.type, ...(d.unit ? { unit: d.unit } : {}) })) })}`;
}

/** One field's value moved on a record: what it was and what it is now (row ids and typed values). */
export type CustomChange = { def: CustomDef; beforeId: number | null; before: CustomValue | null; afterId: number | null; after: CustomValue | null };

/**
 * THE VALUES WRITTEN (store.ts only), in the caller's transaction, each under its row lock: a value equal to the one on
 * file changes nothing; a new value is a new row, the one before marked not current and pointed at it; a value taken off
 * marks the one on file not current. Never an update of a value, never a delete (rule 5).
 */
export async function writeValues(tx: Db, businessId: number, entity: string, recordId: number, values: PreparedValue[]): Promise<CustomChange[]> {
  const out: CustomChange[] = [];
  if (!values.length) return out;
  await keepChoices(tx, businessId, entity, [{ recordId, values }]);
  // Every value on file for these fields on the record, read and locked in ONE statement (AUDIT-8: one statement per field
  // made a 108-row file's write 45.7 s); each is then compared and written as before. A field written twice in one call
  // reads the value the first write left.
  type Held = Pick<typeof V.$inferSelect, "id" | "valueNumber" | "valueUnit" | "valueBasis" | "valueDate" | "valueBool" | "valueText" | "valueEnum">;
  const onFile = new Map<number, Held>();
  const defIds = Array.from(new Set(values.map((p) => p.def.id)));
  for (const r of await tx.select().from(V).where(and(eq(V.businessId, businessId), inList(V.defId, defIds), eq(V.recordId, recordId), eq(V.current, true))).for("update")) onFile.set(r.defId, r);
  for (const p of values) {
    const row = onFile.get(p.def.id);
    const before = row ? readValue(p.def, row) : null;
    if (sameValue(before, p.value)) continue;
    if (row) await tx.update(V).set({ current: false }).where(and(eq(V.businessId, businessId), eq(V.id, row.id)));
    let afterId: number | null = null;
    if (p.value !== null) {
      const [made] = await tx.insert(V).values({ businessId, entity, recordId, defId: p.def.id, ...columnsOf(p.def, p.value), current: true }).returning({ id: V.id });
      afterId = made.id;
      if (row) await tx.update(V).set({ replacedBy: afterId }).where(and(eq(V.businessId, businessId), eq(V.id, row.id)));
    }
    if (afterId != null) onFile.set(p.def.id, { id: afterId, ...columnsOf(p.def, p.value!) } as Held); else onFile.delete(p.def.id);
    out.push({ def: p.def, beforeId: row?.id ?? null, before, afterId, after: p.value });
  }
  return out;
}

/**
 * THE VALUES OF MANY RECORDS WRITTEN AT ONCE (store.ts createMany and fillMany; the owner's order, 10-20: "make the save instant"):
 * the same rule as writeValues, record by record and field by field (a value equal to the one on file changes nothing; a new value
 * is a new row, the one before marked not current and pointed at it; never an update of a value, never a delete, rule 5), in four
 * statements for all of them: the values on file read and locked, the ones replaced marked, the new ones added, the replaced ones
 * pointed at theirs. In the caller's transaction. Each record's changes, by its id.
 */
export async function writeValuesMany(tx: Db, businessId: number, entity: string, items: Array<{ recordId: number; values: PreparedValue[] }>): Promise<Map<number, CustomChange[]>> {
  const out = new Map<number, CustomChange[]>();
  const todo = items.filter((i) => i.values.length);
  if (!todo.length) return out;
  await keepChoices(tx, businessId, entity, todo);
  type Held = Pick<typeof V.$inferSelect, "id" | "defId" | "recordId" | "valueNumber" | "valueUnit" | "valueBasis" | "valueDate" | "valueBool" | "valueText" | "valueEnum">;
  const onFile = new Map<string, Held>();
  const recordIds = Array.from(new Set(todo.map((i) => i.recordId)));
  const defIds = Array.from(new Set(todo.flatMap((i) => i.values.map((p) => p.def.id))));
  for (const r of await tx.select().from(V).where(and(eq(V.businessId, businessId), inList(V.defId, defIds), inList(V.recordId, recordIds), eq(V.current, true))).for("update")) onFile.set(`${r.recordId}|${r.defId}`, r);
  const unset: number[] = [];
  const fresh: Array<typeof V.$inferInsert> = [];
  /** Each new row's place in `fresh`, the row it replaces, and its change. */
  const made: Array<{ at: number; replaces: number | null; change: CustomChange }> = [];
  for (const item of todo) {
    // A field given twice for one record: the last value given is the one written, as two writes in a row would leave it.
    const byDef = new Map(item.values.map((p) => [p.def.id, p] as const));
    for (const p of Array.from(byDef.values())) {
      const row = onFile.get(`${item.recordId}|${p.def.id}`);
      const before = row ? readValue(p.def, row) : null;
      if (sameValue(before, p.value)) continue;
      if (row) unset.push(row.id);
      const change: CustomChange = { def: p.def, beforeId: row?.id ?? null, before, afterId: null, after: p.value };
      if (p.value !== null) {
        made.push({ at: fresh.length, replaces: row?.id ?? null, change });
        fresh.push({ businessId, entity, recordId: item.recordId, defId: p.def.id, ...columnsOf(p.def, p.value), current: true });
      }
      out.set(item.recordId, [...(out.get(item.recordId) ?? []), change]);
    }
  }
  if (unset.length) await tx.update(V).set({ current: false }).where(and(eq(V.businessId, businessId), inList(V.id, unset)));
  const ids: number[] = [];
  for (let i = 0; i < fresh.length; i += 2000) ids.push(...(await tx.insert(V).values(fresh.slice(i, i + 2000)).returning({ id: V.id })).map((r) => r.id));
  const pointed: Array<[number, number]> = [];
  for (const m of made) {
    m.change.afterId = ids[m.at] ?? null;
    if (m.replaces != null && m.change.afterId != null) pointed.push([m.replaces, m.change.afterId]);
  }
  if (pointed.length) {
    // The pairs as two lists, each ONE parameter (inList.ts: postgres-js refuses 65,534 parameters in a statement).
    const olds = sql.param(pointed.map(([old]) => old)), nexts = sql.param(pointed.map(([, next]) => next));
    await tx.execute(sql`update ${V} set "replacedBy" = v.next from unnest(${olds}::int[], ${nexts}::int[]) as v(old, next) where ${V.businessId} = ${businessId} and ${V.id} = v.old`);
  }
  return out;
}

/**
 * A CHOICE HIS FIELD DID NOT HAVE, KEPT ON IT (item 10, 10-21): each value of a choice field (or a money field's basis) that is
 * none of the field's choices is added to them, in the write's own transaction, and kept as a word of the field's list
 * ("field:<entity>.<key>") with where it was first used and who; from then on it is one of the field's choices. Exact as
 * written.
 */
async function keepChoices(tx: Db, businessId: number, entity: string, items: Array<{ recordId: number; values: PreparedValue[] }>): Promise<void> {
  const fresh = new Map<number, { def: CustomDef; words: Map<string, number> }>();
  for (const it of items) for (const p of it.values) {
    const word = p.def.type === "enum" ? p.value : p.def.type === "money" && p.def.choices ? (p.value as { basis?: string | null } | null)?.basis : null;
    if (typeof word !== "string" || !word.trim() || (p.def.choices ?? []).indexOf(word) >= 0) continue;
    const f = fresh.get(p.def.id) ?? { def: p.def, words: new Map<string, number>() };
    if (!f.words.has(word)) f.words.set(word, it.recordId);
    fresh.set(p.def.id, f);
  }
  for (const { def, words } of Array.from(fresh.values())) {
    const [now] = await tx.select({ enumValues: D.enumValues }).from(D).where(and(eq(D.businessId, businessId), eq(D.id, def.id))).for("update");
    const had = Array.isArray(now?.enumValues) ? (now!.enumValues as string[]) : [];
    const added = Array.from(words.keys()).filter((w) => had.indexOf(w) < 0);
    if (added.length) await tx.update(D).set({ enumValues: [...had, ...added] }).where(and(eq(D.businessId, businessId), eq(D.id, def.id)));
    def.choices = [...had, ...added];
    await tx.insert(vocabularyWords).values(Array.from(words).map(([value, recordId]) => ({
      businessId, list: `field:${entity}.${def.key}`.slice(0, 48), value, firstKind: entity, firstRecordId: recordId, addedBy: loginColumn() ?? null,
    }))).onConflictDoNothing();
  }
}

/** The id of a field's value on file on one record now (store.ts undo checks nothing moved since); null: none. */
export async function currentValueId(businessId: number, defId: number, recordId: number, db?: Db): Promise<number | null> {
  const d = db ?? (await dbOrThrow());
  const [row] = await d.select({ id: V.id }).from(V).where(and(eq(V.businessId, businessId), eq(V.defId, defId), eq(V.recordId, recordId), eq(V.current, true))).limit(1);
  return row?.id ?? null;
}

/**
 * THE FIELDS HE ADDED ON SOME RECORDS, READ (every store read): by record, each field on file by its name with its label
 * and typed value. One query. A read that fails throws.
 */
export async function customOf(businessId: number, entity: string, ids: number[], db?: Db): Promise<Map<number, Record<string, CustomRead>>> {
  const out = new Map<number, Record<string, CustomRead>>();
  if (!ids.length) return out;
  const d = db ?? (await dbOrThrow());
  const rows = await d.select({ v: V, def: D }).from(V).innerJoin(D, eq(D.id, V.defId))
    .where(and(eq(V.businessId, businessId), eq(D.businessId, businessId), eq(V.entity, entity), eq(V.current, true), isNull(D.retiredAt), inList(V.recordId, ids)))
    .orderBy(D.id);
  for (const r of rows) {
    const def = defOf(r.def);
    const value = readValue(def, r.v);
    if (value === null) continue;
    const m = out.get(r.v.recordId) ?? {};
    m[def.key] = { label: def.label, type: def.type, unit: def.unit, value };
    out.set(r.v.recordId, m);
  }
  return out;
}

// ── Searching by them ───────────────────────────────────────────────────────────

/** The form of the `custom` filter, said to Claude with a refusal of it (customFilter.ts CUSTOM_FILTER_ENTRY). */
/** The form the custom filter takes, as data (2.10): one entry per field, by the field's type. */
const CUSTOM_FILTER_FORM = { boolean: { field: "<its name>", is: true }, enum: { field: "<its name>", in: ["<choice>"] }, range: { field: "<its name>", min: "<figure or YYYY-MM-DD>", max: "<same>" } } as const;

/**
 * THE `custom` FILTER CHECKED AGAINST THE FIELDS ON FILE (store.ts find, and any door that searches several contracts in
 * one query): each entry a field of one of these kinds of record, compared the way its type is (min/max for a figure or
 * a day, in for a choice from its list, is for yes or no). A name with no field is refused by name, a comparison of
 * another type by the field's label. Null: it may run. Reads the fields on file.
 */
export async function checkCustomFilter(businessId: number, kinds: Array<{ name: string; label: string }>, filter: unknown): Promise<string | null> {
  if (filter === undefined || filter === null) return null;
  const parsed = CUSTOM_FILTER.safeParse(filter);
  // Every issue, and the form the filter takes, so the next call is right the first time (AUDIT-4).
  if (!parsed.success) return `Nothing was searched: the fields you added could not be read as given.\n\n${resultLine({ notRead: parsed.error.issues.map((i) => ({ at: i.path.join("."), why: i.message })), takes: CUSTOM_FILTER_FORM })}`;
  const entries = parsed.data ?? [];
  const defs = (await fieldsOf(businessId)).filter((d) => kinds.some((k) => k.name === d.entity));
  const said = kinds.map((k) => k.label).join(" or ");
  for (const e of entries) {
    const mine = defs.filter((d) => d.key === e.field);
    if (!mine.length) {
      return `Nothing was searched: no field for ${e.field} on a ${said}.\n\n${resultLine({ noField: e.field, searchable: defs.filter((d) => d.type !== "text").map((d) => ({ field: d.key, label: d.label, type: d.type })), takes: CUSTOM_FILTER_FORM })}`;
    }
    for (const d of mine) {
      const ranged = e.min !== undefined || e.max !== undefined;
      const day = typeof e.min === "string" || typeof e.max === "string";
      const fits = d.type === "date" ? ranged && day
        : d.type === "integer" || d.type === "number" || d.type === "money" ? ranged && !day
        : d.type === "enum" ? e.in !== undefined && e.in.every((x) => (d.choices ?? []).indexOf(x) >= 0)
        : d.type === "boolean" ? e.is !== undefined
        : false;
      if (!fits) {
        const how = d.type === "date" ? "a range of days, min and max as YYYY-MM-DD or a month YYYY-MM" : d.type === "enum" ? `in, any of ${(d.choices ?? []).join(", ")}` : d.type === "boolean" ? "is, yes or no" : d.type === "text" ? "words, which are not searched" : "a range, min and max as figures";
        return `Nothing was searched: ${d.label} is searched by ${how}.\n\n${resultLine({ field: d.key, type: d.type, takes: CUSTOM_FILTER_FORM })}`;
      }
    }
  }
  return null;
}

/**
 * THE `custom` FILTER AS SQL CONDITIONS on one contract's rows (store.ts searchWhere, so every search of every contract
 * runs it in the same query): each entry met when the record's current value of that field, of this kind of record,
 * compares as asked in its typed column. A field this kind of record has none of is no condition on it (a search of
 * listings and buildings in one query filters each by its own fields). Pure.
 */
export function customFilterSql(entity: string, idColumn: AnyColumn, tenantColumn: AnyColumn, entries: CustomFilterEntry[],
  /** The record it takes his fields from (defineEntity fieldsFrom): its kind and the column that names it (N1). */ from?: { entity: string; column: AnyColumn }): SQL[] {
  return entries.map((e) => {
    // parse-only: our own SQL aliases, one per side
    const partsOn = (a: "cfv" | "pfv"): SQL[] => {
      const parts: SQL[] = [];
      if (e.in !== undefined) parts.push(sql`${sql.raw(a)}."valueEnum" in (${sql.join(e.in.map((x) => sql`${x}`), sql`, `)})`);
      else if (e.is !== undefined) parts.push(sql`${sql.raw(a)}."valueBool" = ${e.is}`);
      else {
        const col = sql.raw(typeof e.min === "string" || typeof e.max === "string" ? `${a}."valueDate"` : `${a}."valueNumber"`);
        parts.push(sql`${col} is not null`);
        // A month he said is compared from its first day through its last (FIX3); a day and a figure as they are.
        const from = (b: string | number) => (typeof b === "string" ? periodRange(b)?.from ?? b : b), to = (b: string | number) => (typeof b === "string" ? periodRange(b)?.to ?? b : b);
        if (e.min !== undefined) parts.push(sql`${col} >= ${from(e.min)}`);
        if (e.max !== undefined) parts.push(sql`${col} <= ${to(e.max)}`);
      }
      return parts;
    };
    const own = (parts: SQL[]) => sql`exists (select 1 from ${V} cfv join ${D} cfd on cfd."id" = cfv."defId" where cfv."businessId" = ${tenantColumn} and cfd."businessId" = ${tenantColumn} and cfv."entity" = ${entity} and cfd."entity" = ${entity} and cfd."key" = ${e.field} and cfd."retiredAt" is null and cfv."current" and cfv."recordId" = ${idColumn}${parts.length ? sql` and ${sql.join(parts, sql` and `)}` : sql``})`;
    const defined = (kind: string) => sql`exists (select 1 from ${D} cfd where cfd."businessId" = ${tenantColumn} and cfd."entity" = ${kind} and cfd."key" = ${e.field} and cfd."retiredAt" is null)`;
    if (!from) return sql`(${own(partsOn("cfv"))} or not ${defined(entity)})`;
    // ITS OWN VALUE FIRST, ELSE ITS BUILDING'S (N1): a record with no value of the field is matched on the record it is part of.
    const parent = sql`exists (select 1 from ${V} pfv join ${D} pfd on pfd."id" = pfv."defId" where pfv."businessId" = ${tenantColumn} and pfd."businessId" = ${tenantColumn} and pfv."entity" = ${from.entity} and pfd."entity" = ${from.entity} and pfd."key" = ${e.field} and pfd."retiredAt" is null and pfv."current" and pfv."recordId" = ${from.column} and ${sql.join(partsOn("pfv"), sql` and `)})`;
    return sql`(${own(partsOn("cfv"))} or (not ${own([])} and ${parent}) or (not ${defined(entity)} and not ${defined(from.entity)}))`;
  });
}

/**
 * HIS FIELDS A RECORD TAKES FROM THE RECORD IT IS PART OF (N1): each field the parent holds that the record has none of, marked as
 * the parent's (`of`). `parentOf`: each record's parent id. One read. A read that fails throws.
 */
export async function withParentFields(businessId: number, from: { entity: string; label: string }, own: Map<number, Record<string, CustomRead>>, parentOf: Map<number, number>, db?: Db): Promise<Map<number, Record<string, CustomRead>>> {
  const parents = Array.from(new Set(Array.from(parentOf.values())));
  if (!parents.length) return own;
  const theirs = await customOf(businessId, from.entity, parents, db);
  const out = new Map(own);
  for (const [id, p] of Array.from(parentOf)) {
    const t = theirs.get(p);
    if (!t) continue;
    const mine = { ...(out.get(id) ?? {}) };
    for (const [k, r] of Object.entries(t)) if (!(k in mine)) mine[k] = { ...r, of: from.label };
    out.set(id, mine);
  }
  return out;
}

/**
 * THE FIELDS HE ADDED, AS A READER SHOWS THEM (the one helper every reader calls: the deal's status view, the property file view, the contact
 * list, the deal list): by record, each field a line, figures first ("4 roll-up doors"). `entities`: the kinds of record
 * the ids are of (a deal's id is a listing's or another deal's). One query. A read that fails throws.
 */
export async function customLinesOf(businessId: number, entities: string[], ids: number[], db?: Db): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  for (const entity of entities) {
    for (const [id, custom] of Array.from((await customOf(businessId, entity, ids, db)).entries())) out.set(id, [...(out.get(id) ?? []), ...customSaid(custom)]);
  }
  return out;
}

/** One record's fields he added as a sentence a reader appends ("Also on file: 4 roll-up doors."); "" when none. Pure. */
export function customSentence(lines: string[] | undefined): string {
  return lines && lines.length ? `Also on file: ${lines.join("; ")}.` : "";
}

// ── Said ────────────────────────────────────────────────────────────────────────


/** One value said, figures first (rule 9): "4", "$2.10/SF/mo NNN", "Mar 1, 2031", "yes". Pure. */
export function valueSaid(r: Pick<CustomRead, "type" | "unit" | "value">): string {
  const v = r.value;
  if (r.type === "money" && v && typeof v === "object") {
    const m = v as { value: number; unit: string; basis: string | null };
    // The figure types' one formatter (display.ts figureSaid), its per-unit said: a money value of his has no label to say it.
    return `${figureSaid(m.value, m.unit, { per: true })}${m.basis ? ` ${m.basis.length <= 3 ? m.basis.toUpperCase() : m.basis.split("_").join(" ")}` : ""}`;
  }
  if (typeof v === "number") {
    // A count of months, years or days says its unit (one month, six months); amps say theirs.
    const span = r.unit === "months" || r.unit === "years" || r.unit === "days" ? ` ${v === 1 ? r.unit.slice(0, -1) : r.unit}` : "";
    // A unit of the figure's own (megawatts, gpm_per_sq_ft) says itself in words; a count says nothing after it.
    const own = r.unit && r.unit !== "count" && !span && (UNITS as readonly string[]).indexOf(r.unit) < 0 ? ` ${r.unit.split("_").join(" ")}` : "";
    return `${v.toLocaleString("en-US")}${r.unit === "sq_ft" ? " SF" : r.unit === "ft" ? " ft" : r.unit === "percent" ? "%" : r.unit === "amps" ? " amps" : span || own}`;
  }
  if (typeof v === "boolean") return v ? "yes" : "no";
  // A period as said ("February 2029"), a day as a day.
  if (r.type === "date" && typeof v === "string") { const p = asPeriod(v); return p && p.precision !== "day" ? periodSaid(p.day, p.precision) : new Date(`${v}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }); }
  return String(v);
}

/** The fields he added on a record, each a line a reader can show: figures first, then what it is ("4 roll-up doors"). Pure. */
export function customSaid(custom: Record<string, CustomRead> | undefined | null): string[] {
  if (!custom) return [];
  // A value read from the record it is part of says whose it is (N1): "800 amps power (the building's)".
  return Object.values(custom).map((r) => `${r.type === "boolean" || r.type === "enum" || r.type === "text" ? `${r.label}: ${valueSaid(r)}` : `${valueSaid(r)} ${r.label}`}${r.of ? ` (${r.of}'s)` : ""}`);
}

/** A field as he reads it in a list (Settings, a reply): "roll-up doors (count)". Pure. */
export function fieldSaid(def: Pick<CustomDef, "label" | "type" | "unit" | "choices">): string {
  const what = def.type === "enum" ? `one of ${(def.choices ?? []).join(", ")}` : def.type === "boolean" ? "yes or no" : def.type === "date" ? "a day or a month" : def.type === "text" ? "words"
    : def.unit ? (UNIT_SAID[def.unit] ?? def.unit) : def.type;
  return `${def.label} (${what})`;
}
