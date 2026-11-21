/**
 * THE GENERIC DOORS' KINDS, MADE FROM THE ENTITY REGISTRY (G3.13, 10-17; ENTITY-CONTRACT-DESIGN.md 2.2 and 2.6).
 *
 * query_records, query_records and change_record read one list of kinds, and every registered contract is one of them:
 *  - its fields are the contract's fields; a change's patch is checked against the contract's own update form (or, for a
 *    domain operation of its door, the contract's field schemas), typed: a figure a number, a day YYYY-MM-DD, a choice
 *    from its list, never words standing in for them;
 *  - its filters are the contract's whole generated search form (every fact by its type, and the fields he added);
 *  - its rows are read, filtered and counted through the contract's store, and every write goes through that store, logged
 *    there once, so "undo" is the store's.
 *
 * A contract's door rules that are more than its facts (a deal's stage moves by its stages, a contact taken off by the one
 * removal, a task merged into another) are a thin entry on the contract (DoorOverlay): its operations, checks and words,
 * never a second declaration of the contract's fields. A generated operation an entry does not want is withheld by name,
 * with why, so a door's gap is a decision.
 *
 * Shared code: it names no trade and no entity.
 */
import { z } from "zod";
import { type AnyColumn } from "drizzle-orm";
import { inList } from "../inList";
import { PROVENANCE_KEYS, type EntityContract, type Projection } from "../entities/defineEntity";
import { linksOf } from "../entities/displayLinks";
import { defineCustomField, flatFields, RefusedWrite, storeOf, type EntityStore } from "../entities/store";
import { ADDED, addedNotTakenSaid, addedValueOf, customSaid, FIELD_DEF_FORM, OTHER_KEY, fieldSaid, fieldsOf, figureFieldsSaid, routeAdded, TEXT_NOT_BY_NATURE, textFieldMarked, valueSaid, type AddedValue } from "../entities/customFields";
import { forClaude } from "../whichOne";
import { PERIOD_INPUT } from "../entities/datePrecision";
import { keepOtherFacts, otherFactSaid, otherFactsOf, otherKeyWords } from "../entities/otherFacts";
import { cardColumns, cardOf, displayLine, displayOf, onCard, pickableNames, pickedOf, saidWithin } from "../entities/display";
import type { Applied, ApplyCtx, Fact, OpSpec, Patch, QuerySpec, RecordKind, RecordRow } from "./types";
import type { Effect } from "../../shared/gatedActions";

/** The operations every contract's door has, made from the contract. */
export const GENERATED_OPS = ["update", "remove"] as const;
export type GeneratedOp = (typeof GENERATED_OPS)[number];

/**
 * A CONTRACT'S OWN DOOR RULES (G3.13): the kind is the contract's (its name, label, fields, filters, reads and writes, all
 * generated); an entry adds only what the contract cannot say. Its `ops` sit beside the generated ones (an op of the same
 * name is the entry's); `withhold` names a generated op this door does not offer, with why.
 */
export type DoorOverlay = Partial<Omit<RecordKind, "entities" | "fields" | "kind">> & {
  /** The contracts it is the door of, by name; a kind over two (a deal row is a listing's or another deal's) names both. */
  entities: string[];
  /**
   * The door's name, when it is not its contract's: only for a door over two contracts, which has no one contract's name.
   */
  kind?: string;
  withhold?: Partial<Record<GeneratedOp, string>>;
  /**
   * WHAT ITS GENERATED CORRECTION AND REMOVAL DO (shared/gatedActions.ts, the owner's policy of 10-23): outside for a record
   * people outside the firm read or that goes out by itself (a page, his website, an offer customers are quoted, a post, a
   * review's reply, a sequence's touches, an ad plan, a joint offer), so a change to it waits for his yes; absent, internal:
   * only his own records change, made at once on his word.
   */
  effect?: Effect;
  /**
   * A NEW RECORD OF THIS KIND, MADE BY change_record FROM WHAT HE STATED (step 2, the owner's order 10-21: change_record is the
   * one path that creates records): the generated op create, the contract's own create form through its store, with its line
   * on the record of changes (undo) and the facts he adds. Given only to a kind whose records are made from his words alone,
   * never one made by a file's import, an outside service or another record's own op. The words say what it makes.
   */
  create?: string;
};

/**
 * A RECORD'S LABEL AS EVERY CARD SHOWS IT, NEVER ITS NUMBER (FIX4 D, the owner's yes 11-01: a card read "listing as a file stated it
 * #224710"; rule 9): its own label as stored, or with none, its kind's name alone. Its #id rides beside it (`id`), never in the label. Pure.
 */
export const shownLabel = (c: { label: string }, p: { label: string }): string => p.label || c.label;

/** One record as the doors hand it out: its #id, its label, every field of its contract as stored, typed. Pure. */
export function rowOfProjection(c: EntityContract, p: { id: number; label: string; facts: Record<string, unknown>; untyped: Record<string, unknown> }): RecordRow {
  return { id: p.id, label: shownLabel(c, p), fields: flatFields(c, p as never) };
}

/** Each fact made from a projection, with its contract and projection: its display (display.ts) is read from them. */
const PROJECTED = new WeakMap<Fact, { c: EntityContract; p: Pick<Projection, "facts" | "custom" | "asWritten"> }>();

/** A record made by factOf, as he reads it on screen (display.ts): "" for a fact made otherwise. Pure. */
export function factShown(f: Fact, tz: string): string {
  const at = PROJECTED.get(f);
  return at ? displayLine(displayOf(at.c, at.p, tz)) : "";
}

/** A record made by factOf, as its card says it (display.ts cardOf): null for a fact made otherwise or a contract with no card. Pure. */
export function factCard(f: Fact, tz: string) {
  const at = PROJECTED.get(f);
  return at ? cardOf(at.c, at.p, tz) : null;
}

/**
 * A RECORD MADE BY factOF, ITS FACTS BY NAME (query_records `fields` and `sortField`; display.ts pickedOf): each record by its
 * own contract, so a door over two contracts names each one's facts. Pure.
 */
const FACT_PICK: NonNullable<QuerySpec["pick"]> = {
  names: (rows) => {
    const out = new Set<string>();
    const byContract = new Map<EntityContract, Set<string>>();
    for (const f of rows) {
      const at = PROJECTED.get(f);
      if (!at) continue;
      const custom = byContract.get(at.c) ?? new Set<string>();
      for (const k of Object.keys(at.p.custom ?? {})) custom.add(k);
      byContract.set(at.c, custom);
    }
    for (const [c, custom] of Array.from(byContract)) for (const n of pickableNames(c, custom)) out.add(n);
    return Array.from(out);
  },
  one: (f, name, tz) => { const at = PROJECTED.get(f); return at ? pickedOf(at.c, at.p, name, tz) : undefined; },
  onCard: (f, name) => { const at = PROJECTED.get(f); return at ? onCard(at.c, name) : false; },
  within: (f, name, others) => { const at = PROJECTED.get(f); return at ? saidWithin(at.c, name, others) : false; },
  added: (rows) => {
    const out = new Map<string, { name: string; label: string; records: number }>();
    for (const f of rows) {
      const at = PROJECTED.get(f);
      for (const [k, v] of Object.entries(at?.p.custom ?? {})) {
        if (v?.value == null || at!.c.facts[k] || at!.c.fields[k]) continue;
        const had = out.get(k) ?? out.set(k, { name: k, label: v.label, records: 0 }).get(k)!;
        had.records++;
      }
    }
    return Array.from(out.values());
  },
};

/** A projection's fields as facts to count and list by: dates as moments, the record's own made-at day beside them. Pure. */
export function factOf(c: EntityContract, p: { id: number; label: string; facts: Record<string, unknown>; untyped: Record<string, unknown>; bookkeeping: Record<string, unknown> }): Fact {
  const out: Fact = { id: p.id, label: shownLabel(c, p) };
  for (const [name, v] of Object.entries(flatFields(c, p as never))) {
    const d = c.fields[name];
    if (v == null) { out[name] = null; continue; }
    if (d.kind === "date" || d.kind === "datetime") out[name] = new Date(d.kind === "date" ? `${String(v)}T12:00:00Z` : String(v));
    else if (typeof v === "number" || typeof v === "string") out[name] = v;
    else if (typeof v === "boolean") out[name] = v ? "yes" : "no";
    else out[name] = JSON.stringify(v);
  }
  const made = p.bookkeeping.createdAt;
  if (made instanceof Date || typeof made === "string") out.createdAt = new Date(made as string);
  PROJECTED.set(out, { c, p });
  return out;
}

/** Every record of the contract this business has, through its store; a refused or failed read throws (G8). */
async function projectionsOf(c: EntityContract, businessId: number, filter: Record<string, unknown> = {}, ids?: number[]) {
  if (ids && !ids.length) return [];
  const found = await storeOf(c).find(businessId, filter, ids ? { where: [inList(c.idColumn as AnyColumn, ids)] } : {});
  if (!Array.isArray(found)) throw new RefusedWrite(found.refused);
  // Each link to another record with that record's name (displayLinks.ts), so a list and a card say a link by name, never "#id".
  return linksOf(businessId, c, found);
}

/**
 * WHAT CAN BE COUNTED OVER A CONTRACT'S RECORDS, FROM ITS FACTS' TYPES: how many; the total and the average of every figure
 * (a money fact's figure in its own unit); split by every choice and yes-or-no; placed in time by every day and moment it
 * keeps, and by the day the record was made. Pure.
 */
export function querySpecOf(c: EntityContract): QuerySpec {
  const dimensions: NonNullable<QuerySpec["dimensions"]> = {};
  const time: NonNullable<QuerySpec["time"]> = {};
  // A FACT THE CONTRACT HIDES IS NO MEASURE, SPLIT OR TIME (FIELD-LISTS D6): one hide list, the contract's (a point on the map,
  // which reading wrote it, its key).
  const hidden = (c.display?.hide ?? {}) as Record<string, string>;
  for (const [name, d] of Object.entries(c.fields)) {
    if (hidden[d.fact]) continue;
    const f = c.facts[d.fact];
    const label = c.fieldLabel(name);
    if (d.kind === "enum" || d.kind === "boolean" || d.part === "unit" || d.part === "basis") {
      dimensions[name] = { describe: label, field: name, ...(d.part === "unit" || d.part === "basis" ? { part: d.part } : {}) };
    } else if (d.kind === "date" || d.kind === "datetime") {
      time[name] = { describe: label, field: name, ...(d.kind === "datetime" ? { clock: true } : {}) };
    }
  }
  time.createdAt = { describe: "the day it was made", field: "createdAt" };
  // Every fact on its row as he reads it, by its label (display.ts): never a field's name, an id, a key or a raw blob.
  return {
    facts: async (biz, ids) => (await projectionsOf(c, biz, {}, ids)).map((p) => factOf(c, p)), dimensions, time, shows: [], display: factShown, pick: FACT_PICK,
    ...(c.display?.card?.length ? { card: { name: c.facts[c.labelField]?.label ?? c.label, columns: cardColumns(c), row: factCard } } : {}),
  };
}

/**
 * WHAT CAN BE COUNTED OVER A DOOR OF SEVERAL CONTRACTS (a deal row is a listing's or another deal's): every contract's records,
 * each read through its own store, and every measure, split and date any of them has. A measure of a fact only some of them
 * keep counts only their records (Measure.appliesTo), so a record of the others is never said to be missing it. Pure.
 */
export function querySpecOfContracts(contracts: EntityContract[]): QuerySpec {
  const [first] = contracts;
  if (contracts.length === 1) return querySpecOf(first);
  const each = contracts.map((c) => ({ c, q: querySpecOf(c) }));
  const dimensions: NonNullable<QuerySpec["dimensions"]> = {};
  const time: NonNullable<QuerySpec["time"]> = {};
  for (const { q } of each) {
    for (const [name, d] of Object.entries(q.dimensions ?? {})) dimensions[name] ??= d;
    for (const [name, t] of Object.entries(q.time ?? {})) time[name] ??= t;
  }
  return {
    facts: async (biz, ids) => (await Promise.all(each.map(({ q }) => q.facts(biz, ids)))).flat(),
    dimensions, time, shows: [], display: factShown, pick: FACT_PICK,
  };
}

/** The generated operations of one contract's door: a correction of its facts, and, when it may be taken off, its removal. Pure. */
function generatedOps(c: EntityContract, withhold: Partial<Record<GeneratedOp, string>> = {}, create?: string, effect: Effect = "internal"): Record<string, OpSpec> {
  const ops: Record<string, OpSpec> = {};
  // A NEW RECORD ON A DOOR THAT REACHES OUTSIDE WAITS FOR HIS YES (rule 6; the owner 10-29, the acceptance's Offer: a new offer went live
  // at once, its create marked internal though the offer door reaches his customers): the create takes the door's own effect, as a
  // correction and a removal do. On a door of his own records it is made at once.
  if (create) ops.create = { effect, creates: true, describe: create };
  const fields = Object.keys(c.updateShape);
  // A correction on his word is made at once (the owner's policy, 10-23): the exact change is said, and it is the store's line,
  // so "undo" puts it back; on a record that reaches outside (the door's `effect`) it waits for his yes.
  // A FACT TAKEN OFF ON HIS WORD (rule 2): `clear` names the facts he said to take off ("there is no parking any more");
  // a fact not named stays as it is, whatever else the call carries.
  if (!withhold.update && fields.length) ops.update = { effect, describe: "correct its facts (clear: the facts he said to take off)", fields, form: {
    clear: z.array(z.enum(fields as [string, ...string[]])).min(1).describe("The facts he said to take off, by name; each is taken off, its old value kept on the record of changes. Only on his words."),
  } };
  if (!withhold.remove && c.removable) ops.remove = { effect, describe: `take it off (${c.removable.why})`, soft: true };
  return ops;
}

/** What he said and what was guessed, for a field or a value he adds (the old add_field and set_field took the same choice). */
const FIELD_PROVENANCE = z.enum(["stated", "inferred"]).describe("stated: he said this fact. inferred: you guessed it; then nothing is kept and he is asked.");
const NOT_SAID = (what: string) => `Not ${what}: he did not say it. Nothing was changed.\n\n${forClaude("ask him; on his word, call again with provenance stated.")}`;

/**
 * THE FIELDS HE ADDS, ON EVERY DOOR (G3.12; the old add_field and set_field, 10-18): add_field defines a new typed field on
 * every record of the kind (no targetId; on a door over two contracts, `of` names whose), said back in plain words, a field
 * already on file under that name handed back, never made twice; set_field keeps one value of such a field on one record, of
 * the field's type, written through the record's own contract's store (its own line on the record of changes, undone like any
 * change). Only what he said is kept: a guess is asked back. Pure: the doors' behaviour, run by change_record.
 */
/** A new text field says it is words by nature (customFields.ts TEXT_NOT_BY_NATURE, #73). */
const TEXT_BY_NATURE = z.literal(true).describe('Only with type "text": true when the value is words by nature (a paragraph, a name, a description). A figure is never a text field.').optional();
/** A figure sent as a new text field: refused, with the figure fields these records already have, by name (#73). */
async function notTextSaid(businessId: number, contracts: EntityContract[], key: string): Promise<string> {
  const onFile = await figureFieldsSaid(businessId, contracts);
  return `Nothing was changed: the field given could not be taken as sent.\n\n${forClaude(`${TEXT_NOT_BY_NATURE(key)}.${onFile ? ` ${onFile}` : ""}`)}`;
}

function customFieldOps(contracts: EntityContract[], contractOf: (row: RecordRow) => EntityContract): Record<string, OpSpec> {
  const names = contracts.map((c) => c.name) as [string, ...string[]];
  const byName = new Map(contracts.map((c) => [c.name, c] as const));
  const label = contracts[0].label;
  // A record that keeps its other facts in extras takes the upload's own keys (power, parking_ratio) by name too (#93).
  const keyForm = (contracts.some((c) => !!otherFactsOf(c)) ? OTHER_KEY : FIELD_DEF_FORM.shape.key) as z.ZodTypeAny;
  return {
    add_field: {
      effect: "internal", general: true, noTarget: true,
      describe: `add a new typed field to every ${label} (a fact he stated that no field covers)`,
      form: {
        ...(FIELD_DEF_FORM.shape as Record<string, z.ZodTypeAny>),
        ...(contracts.length > 1 ? { of: z.enum(names).describe(`Which records it is on: ${names.join(" or ")}.`) } : {}),
        textByNature: TEXT_BY_NATURE,
        provenance: FIELD_PROVENANCE,
      },
      run: async (businessId, _row, patch, ctx) => {
        if (patch.provenance !== "stated") throw new RefusedWrite(NOT_SAID("added"));
        const c = (typeof patch.of === "string" ? byName.get(patch.of) : undefined) ?? contracts[0];
        const { provenance: _p, of: _o, textByNature, ...def } = patch;
        if (!textFieldMarked(def, textByNature)) throw new RefusedWrite(await notTextSaid(businessId, contracts, String(def.key)));
        const w = await defineCustomField(businessId, c, def, { said: ctx.reason });
        if (!w.ok) throw new RefusedWrite(w.refused);
        const row = { id: w.def.id, label: w.def.label, fields: { key: w.def.key, type: w.def.type } };
        return {
          before: { id: w.def.id, label: w.def.label, fields: {} }, after: row, wrote: w.created, changed: [],
          said: w.created
            ? `Added a new field to every ${c.label}: ${fieldSaid(w.def)}.\n\n${forClaude(`change_record with kind ${c.name}, op set_field, the record's #id as targetId and patch {"key":"${w.def.key}","value":<his value>,"provenance":"stated"} keeps his value in it.`)}`
            : `Every ${c.label} already has the field ${fieldSaid(w.def)}; nothing new was added.\n\n${forClaude(`op set_field with key ${w.def.key} keeps a value in it.`)}`,
        };
      },
      example: { say: "the building has 4 roll-up doors (no field keeps roll-up doors yet)", patch: { key: "rollUpDoors", label: "roll-up doors", type: "integer", unit: "count", provenance: "stated" } },
    },
    set_field: {
      effect: "internal", general: true,
      describe: "keep a value in a field he added, on this record (clear true takes it off); a field not on file yet is made from label, type, unit and choices given with it",
      form: {
        key: keyForm,
        value: z.union([
          z.number(), z.boolean(), z.string().max(500),
          z.object({ value: z.number().min(0), basis: z.string().max(40).optional() }).strict(),
          PERIOD_INPUT,
        ]).describe("Of the field's type: a figure (in its unit), a day YYYY-MM-DD when he said the day or a month YYYY-MM when he said a month (another period typed: {year, precision, ...}), true or false, one of its choices, words for a text field, {value, basis} for a money field."),
        clear: z.literal(true).describe("true takes the value off (in place of value)."),
        // A field not on file yet: its form beside its value (the owner's rule, 10-20: a new fact is a typed field in the same call).
        label: FIELD_DEF_FORM.shape.label as z.ZodTypeAny,
        type: FIELD_DEF_FORM.shape.type as z.ZodTypeAny,
        unit: FIELD_DEF_FORM.shape.unit as z.ZodTypeAny,
        choices: FIELD_DEF_FORM.shape.choices as z.ZodTypeAny,
        sameAs: FIELD_DEF_FORM.shape.sameAs as z.ZodTypeAny,
        differentFrom: FIELD_DEF_FORM.shape.differentFrom as z.ZodTypeAny,
        textByNature: TEXT_BY_NATURE,
        provenance: FIELD_PROVENANCE,
      },
      fields: ["key", "value", "clear", "label", "type", "unit", "choices", "sameAs", "differentFrom", "textByNature", "provenance"],
      notOnCard: ["provenance", "label", "type", "unit", "choices", "sameAs", "differentFrom", "textByNature"],
      run: async (businessId, row, patch, ctx) => {
        if (patch.provenance !== "stated") throw new RefusedWrite(NOT_SAID("kept"));
        const c = contractOf(row!);
        const key = String(patch.key);
        if (patch.value === undefined && patch.clear !== true) throw new RefusedWrite(`Nothing was changed: no value was given.\n\n${forClaude("set_field takes value, of the field's type, or clear true to take it off.")}`);
        // A FACT OF THE RECORD'S OWN CONTRACT, BY ITS NAME (W5's A5: "42 parking spaces, not 40" on a listing, whose door has no
        // correction op): written into its own column through the record's store, checked by its type there, never a field of
        // his by the same name. One the contract says is written by another door is refused with that reason.
        if (c.fields[key]) {
          const why = (c.update.forbidden as Record<string, string> | undefined)?.[c.fields[key].fact];
          if (why) throw new RefusedWrite(`Nothing was changed: the ${c.fieldLabel(key)} ${why}.`);
          const w = await storeOf(c).update(businessId, row!.id, { [key]: patch.clear === true ? null : patch.value }, { said: ctx.reason, op: "set_field", ...(patch.clear === true ? { clear: [key] } : {}) });
          return appliedOf(c, w);
        }
        // The one save path of the facts he adds (keepAdded): a field on file takes the value as its type, a new one is made
        // from its declaration, a name with neither is refused with the shape to send.
        const declared = patch.type !== undefined ? Object.fromEntries(["label", "type", "unit", "choices", "textByNature", "sameAs", "differentFrom"].filter((n) => patch[n] !== undefined).map((n) => [n, patch[n]])) : null;
        const one = patch.clear === true ? { added: { value: null } as AddedValue } : addedValueOf(key, declared ? { ...declared, value: patch.value } : patch.value, { otherKey: !!otherFactsOf(c) });
        if ("why" in one && one.onFile) throw new RefusedWrite(await notTextSaid(businessId, contracts, key));
        if ("why" in one) throw new RefusedWrite(`Nothing was changed: the field given could not be taken as sent.\n\n${forClaude(`${one.why}.`)}`);
        const kept = await keepAdded(c, businessId, row!.id, { [key]: one.added }, ctx, patch.clear === true ? [key] : []);
        if (kept && !kept.moved.length && kept.notTakenWords) throw new RefusedWrite(`Nothing was changed. ${kept.notTakenWords}`);
        const after = kept?.after ? rowOfProjection(c, kept.after) : row!;
        const now = kept?.after?.custom?.[key];
        return {
          before: row!, after, wrote: !!kept?.moved.length, changed: [],
          said: !kept?.moved.length
            ? `**${after.label}**: ${now ? customSaid({ [key]: now })[0] : kept?.other ? "that" : "none"} was already on file; nothing changed.`
            : `**${after.label}**: ${kept.said.join("; ")}.`,
        };
      },
      example: { say: "building #12 has 4 roll-up doors", patch: { key: "rollUpDoors", value: 4, provenance: "stated" } },
    },
  };
}

/** A store's write as the doors' Applied, or its refusal thrown in his words. */
function appliedOf(c: EntityContract, w: Awaited<ReturnType<EntityStore["update"]>>): Applied {
  if (!w.ok) throw new RefusedWrite(w.refused);
  const after = rowOfProjection(c, w.after);
  const before = w.before ? rowOfProjection(c, w.before) : after;
  return {
    before, after, wrote: w.changed.length > 0,
    changed: w.changed.map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") })),
  };
}

/**
 * THE KINDS' WRITES THAT KEEP THE FACTS HE ADDS (the owner's rule, 10-20): every door's apply made by kindOfContracts, so the
 * boot check finds a kind whose writes have no such path. Pure.
 */
export const ADDED_ROUTED = new WeakSet<object>();

/** The facts he adds on a change (change.ts validatePatch put them under ADDED), and the patch without them. Pure. */
function addedOf(patch: Patch): { added: Record<string, AddedValue> | null; facts: Patch } {
  const { [ADDED]: a, ...facts } = patch;
  const added = a && typeof a === "object" && !Array.isArray(a) && Object.keys(a).length ? (a as Record<string, AddedValue>) : null;
  return { added, facts };
}

/**
 * THE FACTS HE ADDS, KEPT ON ONE RECORD AS TYPED FIELDS OF ITS KIND, in the change set of the call (so one undo puts all of
 * it back, and a refusal leaves nothing of the change): routed against the fields on file (customFields.ts routeAdded), each
 * new one defined by its declaration (store.ts defineCustomField), every value written by the record's store (its `custom`,
 * checked there once more by its field's type, each value its own line on the record of changes). A refusal is thrown in
 * his words. Returns the store's write and its fields said, figures first.
 */
type Kept = { after: Projection | null; moved: Array<{ field: string; before: string; after: string }>; said: string[]; notTakenWords: string;
  /** Kept in the record's other facts (otherFacts.ts), not as fields he added. */ other?: true };
async function keepAdded(c: EntityContract, businessId: number, recordId: number, added: Record<string, AddedValue>, ctx: { reason: string },
  /** The fields he said to take off (set_field clear true; rule 2): only these are taken off; a null for any other is no value. */
  clears: string[] = []): Promise<Kept | null> {
  // A RECORD THAT KEEPS ITS OTHER FACTS IN EXTRAS (a listing, a building; #93): the fact goes where the upload keeps it, never
  // into a separate field he added, so one search reads one place (otherFacts.ts).
  if (otherFactsOf(c)) {
    const o = await keepOtherFacts(c, businessId, recordId, added, ctx, clears);
    if (!o.moved.length && !o.notTakenWords) return null;
    const after = o.moved.length ? await storeOf(c).get(businessId, recordId) : null;
    return {
      after, said: o.said, notTakenWords: o.notTakenWords, other: true,
      moved: o.moved.map((m) => ({ field: m.name ?? otherKeyWords(m.key), before: m.before ? otherFactSaid(m.before) : "", after: otherFactSaid(m.after) })),
    };
  }
  const defs = await fieldsOf(businessId, c.name);
  const routed = routeAdded(defs, c.label, added);
  // Each one that could not be taken is said with what was kept (rule 3); every other is kept.
  const refusedDefs: string[] = [];
  const values0 = { ...routed.values };
  for (const def of routed.define) {
    const made = await defineCustomField(businessId, c, def, { said: ctx.reason });
    // A NEW FIELD NOT MADE IS NOT TAKEN, AND THE REST OF THE CALL IS (#94, rule 16: the first call answered NOTHING MOVED because
    // the new field had no differentFrom, and the rent and the day it carried were turned back with it): its value is left
    // out and its refusal said, the other parts kept.
    if (!made.ok) { refusedDefs.push(made.refused); delete values0[def.key]; }
  }
  const notTakenWords = [addedNotTakenSaid(defs, c.label, routed.notTaken), ...refusedDefs].filter(Boolean).join("\n\n");
  // A none given for a field he did not say to take off is no value (rule 2): left out, and what is on file stays.
  const values = Object.fromEntries(Object.entries(values0).filter(([k, v]) => v !== null || clears.indexOf(k) >= 0));
  if (!Object.keys(values).length) return notTakenWords ? { after: null, moved: [], said: [] as string[], notTakenWords } : null;
  const w = await storeOf(c).update(businessId, recordId, { custom: values }, { said: ctx.reason, ...(clears.length ? { clear: clears } : {}) });
  if (!w.ok) throw new RefusedWrite(w.refused);
  const moved = w.customChanged ?? [];
  const said = moved.map((m) => (m.after == null ? `${m.def.label} taken off` : customSaid({ [m.def.key]: { label: m.def.label, type: m.def.type, unit: m.def.unit, value: m.after } })[0]));
  return {
    after: w.after, said, notTakenWords,
    moved: moved.map((m) => ({ field: m.def.label, before: m.before == null ? "" : valueSaid({ type: m.def.type, unit: m.def.unit, value: m.before }), after: m.after == null ? "" : valueSaid({ type: m.def.type, unit: m.def.unit, value: m.after }) })),
  };
}

/**
 * ONE CONTRACT'S DOOR (or two contracts', for a kind whose rows are either): the generated kind, with its entry's rules
 * over it. Every read and write of a generated op goes through the record's own contract's store. Pure: no database here.
 */
export function kindOfContracts(contracts: EntityContract[], overlay?: DoorOverlay): RecordKind {
  const [first] = contracts;
  if (!first) throw new Error("records: a door with no contract");
  const byName = new Map(contracts.map((c) => [c.name, c] as const));
  const contractOf = (row: RecordRow): EntityContract => byName.get(overlay?.contractOf?.(row) ?? first.name) ?? first;
  const name = overlay?.kind ?? (contracts.length === 1 ? first.name : null);
  if (!name) throw new Error(`records: the door over ${contracts.map((c) => c.name).join(" and ")} needs its own name`);
  // One contract's generated ops (a door over two takes its entry's own: no correction form is one contract's alone).
  const generated: Record<string, OpSpec> = {
    ...(contracts.length === 1 ? generatedOps(first, overlay?.withhold, overlay?.create, overlay?.effect) : {}),
    // The fields he adds, on every door (customFieldOps): defined on every record of the kind, a value kept on one.
    ...customFieldOps(contracts, (row) => contractOf(row)),
  };
  const read = async (businessId: number, ids?: number[]): Promise<RecordRow[]> => {
    const out: RecordRow[] = [];
    for (const c of contracts) {
      if (ids?.length) {
        // The store's get keeps to the contract's own rows (its scope) and to those not taken off.
        for (const id of ids) {
          const p = await storeOf(c).get(businessId, id);
          if (p) out.push(rowOfProjection(c, p));
        }
      } else out.push(...(await projectionsOf(c, businessId)).map((p) => rowOfProjection(c, p)));
    }
    return out;
  };
  const apply = async (businessId: number, id: number, op: string, patch: Patch, ctx: { reason: string }): Promise<Applied> => {
    const c = first;
    if (op === "update") {
      const { clear, ...facts } = patch;
      return appliedOf(c, await storeOf(c).update(businessId, id, facts, { said: ctx.reason, ...(Array.isArray(clear) ? { clear: clear.map(String) } : {}) }));
    }
    if (op === "remove") return appliedOf(c, await storeOf(c).remove(businessId, id, { said: ctx.reason }));
    throw new Error(`A ${c.label} can't be changed by ${op}.`);
  };
  /**
   * AN OP WITH ITS OWN BEHAVIOUR (OpSpec.run) runs it on the record read by its #id (none for an op that creates); an op that
   * creates with no behaviour of its own is the create of the record's contract's store, its contract the one its patch names.
   */
  const runOp = async (spec: OpSpec, businessId: number, id: number, op: string, patch: Patch, ctx: ApplyCtx): Promise<Applied> => {
    if (spec.run) {
      let row: RecordRow | null = null;
      if (!spec.creates && !spec.noTarget) {
        [row] = await read(businessId, [id]);
        if (!row) throw new RefusedWrite(`That ${first.label} is not on file. Nothing was changed.`);
      }
      return spec.run(businessId, row, patch, ctx);
    }
    const c = (spec.contract ? byName.get(spec.contract) : undefined) ?? contractOf({ id: 0, label: "", fields: patch });
    const w = await storeOf(c).create(businessId, patch, { said: ctx.reason, op });
    if (!w.ok) throw new RefusedWrite(w.refused);
    const after = rowOfProjection(c, w.after);
    return { before: { id: after.id, label: after.label, fields: {} }, after, wrote: !w.repeated, changed: w.changed.map((field) => ({ field, after: String(after.fields[field] ?? "") })) };
  };
  const ownApply = overlay?.apply;
  const kind: RecordKind = {
    label: first.label,
    plural: first.plural ?? `${first.label}s`,
    synonyms: [],
    display: [first.labelField],
    read,
    ...overlay,
    kind: name,
    entities: contracts.map((c) => c.name),
    storeKinds: Array.from(new Set([...contracts.map((c) => c.changeKind), ...(overlay?.storeKinds ?? [])])),
    ops: { ...generated, ...(overlay?.ops ?? {}) },
    // The entry's own ops by its own apply; a generated op by the store; the facts he adds by the record's store after it.
    apply: async (businessId, id, op, patch, ctx) => {
      const { added, facts } = addedOf(patch);
      const opApply = (p: Patch): Promise<Applied> => {
        const spec = overlay?.ops?.[op];
        if (spec && (spec.run || spec.creates)) return runOp(spec, businessId, id, op, p, ctx);
        // A generated op with its own behaviour (the fields he adds): run on the record by its store, whatever the entry's apply.
        if (!spec && (generated[op]?.run || generated[op]?.creates)) return runOp(generated[op], businessId, id, op, p, ctx);
        return ownApply && spec ? ownApply(businessId, id, op, p, ctx) : apply(businessId, id, op, p, ctx);
      };
      if (!added) return opApply(patch);
      const creates = !!kind.ops[op]?.creates;
      // ONLY FACTS HE ADDS, ON A RECORD FOUND: they are the change, and the op has nothing of its own to do (DECISIONS 1db, every
      // kind). The call's word on what he said (stated, inferred) is no fact of the op: "Alder Dana wears a 42" carries the new field
      // and stated naming it, and the contact's update refused it as empty, so nothing was kept. Only a patch with nothing is asked back.
      const ownFacts = Object.keys(facts).filter((k) => PROVENANCE_KEYS.indexOf(k) < 0);
      if (!creates && !ownFacts.length) {
        const [row] = await read(businessId, [id]);
        if (!row) throw new RefusedWrite(`That ${first.label} is not on file. Nothing was changed.`);
        const kept = await keepAdded(contractOf(row), businessId, row.id, added, ctx);
        if (kept && !kept.moved.length && kept.notTakenWords) throw new RefusedWrite(`Nothing was changed. ${kept.notTakenWords}`);
        const after = kept?.after ? rowOfProjection(contractOf(row), kept.after) : row;
        const notTaken = kept?.notTakenWords ? `\n\n${kept.notTakenWords}` : "";
        return {
          before: row, after, wrote: !!kept?.moved.length,
          changed: kept?.moved ?? [],
          said: `${kept?.moved.length ? `**${after.label}**: ${kept.said.join("; ")}.` : `**${row.label}** already has that on file; nothing changed.`}${notTaken}`,
        };
      }
      // The op first, then the facts he adds on the record it changed or made, in the same change set.
      const applied = await opApply(facts);
      if (!applied.after?.id) throw new RefusedWrite(`The new fields could not be kept: the change named no ${first.label} to keep them on. Nothing was changed.`);
      const c = contractOf(applied.after);
      const kept = await keepAdded(c, businessId, applied.after.id, added, ctx);
      const notTaken = kept?.notTakenWords ? ` ${kept.notTakenWords}` : "";
      if (!kept?.moved.length) return notTaken ? { ...applied, ...(applied.said ? { said: `${applied.said}\n\n${notTaken.trim()}` } : { note: `${applied.note ? `${applied.note} ` : ""}${notTaken.trim()}` }) } : applied;
      return {
        ...applied, 
        changed: [...applied.changed, ...kept.moved.map((m) => ({ field: m.field, after: m.after }))],
        ...(applied.said ? { said: `${applied.said}\n\nAlso kept on **${applied.after.label}**: ${kept.said.join("; ")}.${notTaken}` } : notTaken ? { note: `${applied.note ? `${applied.note} ` : ""}${notTaken.trim()}` } : {}),
      };
    },
    // The facts he adds, checked against the fields on file before the change is held or made (types.ts checkAdded).
    checkAdded: async (businessId, row, patch) => {
      const { added, facts } = addedOf(patch);
      if (!added) return null;
      const c = contractOf(row);
      // Every fact he adds that fits is kept, one that does not is named with what was kept (rule 3): the call is turned back
      // only when nothing in it can be taken (no fact of the op, and none of the facts he adds fits), each one named.
      // A record that keeps its other facts in extras names each misfit itself, with the keys on file (otherFacts.ts).
      if (otherFactsOf(c)) return null;
      const defs = await fieldsOf(businessId, c.name);
      const routed = routeAdded(defs, c.label, added);
      const nothing = !Object.keys(facts).length && !Object.keys(routed.values).length && !routed.define.length;
      return nothing && routed.notTaken.length ? `Nothing was changed. ${addedNotTakenSaid(defs, c.label, routed.notTaken)}` : null;
    },
    query: overlay?.query ?? querySpecOfContracts(contracts),
    ...(contracts.length > 1 || overlay?.contractOf ? { contractOf: (row: RecordRow) => contractOf(row).name } : {}),
    formFor: (op, row) => {
      const spec = kind.ops[op] ?? ({ effect: "internal", describe: op } as OpSpec);
      return opFormOf((spec.contract ? byName.get(spec.contract) : undefined) ?? contractOf(row), spec);
    },
  };
  ADDED_ROUTED.add(kind.apply!);
  delete (kind as { withhold?: unknown }).withhold;
  delete (kind as { create?: unknown }).create;
  if (overlay?.withhold) kind.withheld = Object.fromEntries(Object.entries(overlay.withhold).filter(([, why]) => !!why)) as Record<string, string>;
  return kind;
}

/**
 * THE FORM ONE OPERATION'S PATCH IS CHECKED AGAINST, TYPED (G3.13): each field it may change, from the record's own contract
 * (the update form's field for a correction; the contract's field schema for a domain operation of its door, which is the
 * door a forbidden fact names), or from the operation's own form. Strict: a field it has no place for is refused, named.
 * Throws when an operation names a field neither has (a door entry's mistake, found when the form is first made). Pure.
 */
export function opFormOf(c: EntityContract, spec: OpSpec): z.ZodObject<z.ZodRawShape> {
  const shape: Record<string, z.ZodTypeAny> = {};
  // AN OP THAT MAKES A RECORD (OpSpec.creates): the contract's own create form, its required facts required, with the op's
  // own form beside it; `fields`, when given, is the part of the create form it takes.
  if (spec.creates) {
    const create = c.createSchema.shape as Record<string, z.ZodTypeAny>;
    for (const n of spec.fields ?? Object.keys(create)) {
      const s = spec.form?.[n] ?? create[n];
      if (!s) throw new Error(`records: ${c.name}'s ${n} is no field of its create form or its operation`);
      shape[n] = s;
    }
    for (const [n, s] of Object.entries(spec.form ?? {})) shape[n] ??= s.optional();
    return z.object(shape).strict();
  }
  // AN OP THAT TAKES NO targetId (OpSpec.noTarget): its own form alone, each field as declared there (required stays required).
  if (spec.noTarget) return z.object({ ...(spec.form ?? {}) }).strict();
  if (spec.correction) for (const [n, s] of Object.entries(c.updateShape as Record<string, z.ZodTypeAny>)) shape[n] = s.optional();
  for (const n of spec.fields ?? []) {
    const s = spec.form?.[n] ?? (c.updateShape as Record<string, z.ZodTypeAny>)[n] ?? (c.domainSchema.shape as Record<string, z.ZodTypeAny>)[n];
    if (!s) throw new Error(`records: ${c.name}'s ${n} is no field of its contract or its operation`);
    shape[n] = s.optional();
  }
  for (const [n, s] of Object.entries(spec.form ?? {})) shape[n] ??= s.optional();
  return z.object(shape).strict();
}

/**
 * EVERY KIND THE DOORS OFFER, FROM THE REGISTRY (G3.13; G3.15: every kind is a contract's): each registered contract's door,
 * with its entry over it when it has one. An entry over a contract that is not registered and a contract with two entries
 * are refused when the list is made. Pure.
 */
export function doorsFor(registry: Map<string, EntityContract>, overlays: DoorOverlay[]): RecordKind[] {
  const taken = new Map<string, DoorOverlay>();
  for (const o of overlays) for (const e of o.entities) {
    if (!registry.has(e)) throw new Error(`records: a door entry is for ${e}, which is no registered contract`);
    if (taken.has(e)) throw new Error(`records: ${e} has two door entries`);
    taken.set(e, o);
  }
  const out: RecordKind[] = [];
  const made = new Set<DoorOverlay>();
  for (const c of Array.from(registry.values())) {
    const o = taken.get(c.name);
    if (o) {
      if (made.has(o)) continue;
      made.add(o);
      out.push(kindOfContracts(o.entities.map((e) => registry.get(e)!), o));
    } else out.push(kindOfContracts([c]));
  }
  return out;
}

/** The kind that answers a line of the record of changes: its own name, or one it was called before the registry. Pure. */
export function kindOfLine<K extends Pick<RecordKind, "kind" | "was">>(kinds: K[], line: string): K | undefined {
  return kinds.find((k) => k.kind === line) ?? kinds.find((k) => (k.was ?? []).indexOf(line) >= 0);
}
