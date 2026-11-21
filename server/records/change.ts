/**
 * change_record: the one way chat changes a record it already has.
 *
 * Hand-built edit tools each re-solved the same four problems, and each solved them a
 * little differently: which record the owner meant, whether the change is allowed, how
 * dangerous it is, and how to take it back. Here they are solved once, from the
 * registry, for every kind of record a business has.
 *
 *   1. THE RECORD by its #id only (G3.13; ENTITY-CONTRACT-DESIGN.md 2.6): no write takes a name. query_records and
 *               resolve_entity list the records a name could mean, each with its id.
 *   2. VALIDATE the op exists on the kind, the patch is the op's own typed form (the record's contract's fields,
 *               never words standing in for a value), and the record's own rules hold.
 *   3. HOLD     one rule for every op (shared/gatedActions.ts waitsForHisYes, from the op's declared effect): an internal
 *               change on his word applies now and offers undo; one that reaches outside, or writes a file's reading he
 *               has not seen, is HELD, named exactly, and applies on the owner's yes.
 *   4. LOG      every change with the record as it was before, so "undo that" is a
 *               lookup rather than a reconstruction.
 *   5. SAY      what changed, and which documents drafted from the record still state
 *               the old values.
 *
 * Shared code: it names no trade. A kind's own `apply` does the writing.
 */
import { toolSchemaOf } from "../toolSchema";
import { toolDescription } from "../router/describe";
import { LOOP_TOOLS } from "../router/loopTools";
import { contractNamed, entityChangeLabel, logChangeLine, markChangeLine, RefusedWrite, storeFor } from "../entities/store";
import { currentToolCallId } from "../_core/toolCallScope";
import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { getDb } from "../db";
import { threadColumn } from "../_core/threadScope";
import { loginColumn } from "../_core/loginScope";
import { chatMessages, recordChanges, type RecordChange } from "../../drizzle/schema";
import { addTurnCard, recordsReadThisTurn } from "../_core/turnPayload";
import type { OpSpec, Patch, RecordKind, RecordRow } from "./types";
import { PROVENANCE_KEYS } from "../entities/defineEntity";
import { kindOfLine } from "./doors";
import { z } from "zod";
import { forClaude, idOf, whichOne } from "../whichOne";
import { optionalRead, couldNotRead } from "../notRead";
import { sameValue } from "../../shared/sameValue";
import { ADDED, addedValueOf, checkValue, valueSaid, type AddedValue } from "../entities/customFields";
import { formSaid, misfitsOf, misfitsSaid, type Misfit } from "./misfit";
import { otherFactSaid, otherFactsOf, otherKeyWords, sameOtherFact, type OtherFact } from "../entities/otherFacts";
import { waitsForHisYes } from "../../shared/gatedActions";
import { resultLine } from "../sendResult";

/** Said in place of a change when the records of that kind could not be read (the desk, 10-10). */
export const recordsNotRead = (plural: string): string => `Your ${plural} could not be read just now, so nothing was changed. Ask again in a moment.`;

export const CHANGE_RECORD = "change_record";

/**
 * ONE OP OF ONE KIND, NAMED AS A RUN AN UNATTENDED TURN MAY DO (10-18: the turn that names a new upload names it by
 * change_record kind upload op name, and nothing else of change_record). Built from Claude's typed kind and op. Pure.
 */
export const opRun = (kind: string, op: string): string => `${CHANGE_RECORD} ${kind}.${op}`;

/**
 * A HELD CHANGE ANSWERED AND MADE BY AN ENTITY'S STORE (retire-legacy, 10-17): the store's own lines are the change; the
 * held line is kept, marked so, and is never read as a change of its own (undo, the history, the counts read "applied").
 */
export const STORED = "stored";

export type ChangeArgs = {
  kind?: string;
  /** The record by its #id, from query_records, resolve_entity or a list (Improvement 33; G3.13: the only way to name it). */
  targetId?: number | string;
  op?: string;
  /** The new values, typed as the op's form takes them (doors.ts opFormOf). */
  patch?: Patch;
  reason?: string;
};

/** What the tool hands back: words for the owner, or the hand-built tool that does this op. */
/** `held`: the change waits for the owner's yes, and the text ends with that question (Improvement 34: typed, never read from the words). */
export type ChangeResult = {
  text: string; held?: boolean;
  /** NOTHING WAS DONE (typed, never read off the words): turned back, a question asked, or refused by a store; the turn's saved
   *  step is then never replayed as done (turnSteps.ts), and the same call runs again once Claude has corrected it (T-9). */
  refused?: boolean;
  /** The held change was put on this turn's card: the card shows it, so the chat does not repeat its words (screen-pass #7). */
  onCard?: boolean;
};

/** How long a held change waits for a yes. Long enough to read it, short enough to go stale. */
const HOLD_MS = 15 * 60_000;
/** The same change asked for twice in this window is done once. */
const REPEAT_MS = 2 * 60_000;

// ── Words ────────────────────────────────────────────────────────────────────────

/** "under_contract" → "under contract"; "sizeSf" → "size sf". */
export const words = (v: unknown): string =>
  // parse-only: our own snake/camel key shown as words
  String(v ?? "").replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
const fieldWords = (f: string) => words(f).toLowerCase();

/**
 * THE BUSINESS'S ZONE, FOR A TIME SAID ON A CHANGE (the test lane's read, 10-11: a held move read "Tue Oct 13 2026 15:00:00
 * GMT-0700 (Pacific Daylight Time) → 2026-10-14T11:00"). `tz` is his zone (or the one every account without one is read
 * in); null when it could not be read: the time is then said in UTC and that is said, never guessed.
 */
export type ChangeZone = { tz: string | null };
export async function changeZoneOf(businessId: number): Promise<ChangeZone> {
  const { getBusinessById } = await import("../db");
  const { safeZone } = await import("../timezone");
  try {
    return { tz: safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined)?.timezone) };
  } catch (e) {
    console.error(`[change_record] biz=${businessId}: the zone could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { tz: null };
  }
}
const DAY_TIME: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
// parse-only: an ISO day and time with no zone (as Claude types his time), and one with its zone (as a stored time reads back)
const LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
// parse-only: see above
const ZONED_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
/** A time in words: a moment in his zone (in UTC, said so, when the zone could not be read); his own wall-clock time as it is. */
function timeSaid(v: unknown, zone: ChangeZone | undefined): string | null {
  // parse-only: ISO date format
  const local = typeof v === "string" && LOCAL_ISO.test(v.trim());
  // parse-only: ISO date format
  const moment = v instanceof Date || (typeof v === "string" && ZONED_ISO.test(v.trim()));
  if (!local && !moment) return null;
  // His wall-clock time is the same in any zone: read as UTC and said in UTC, it is the time he gave.
  if (local) return new Date(`${String(v).trim()}Z`).toLocaleString("en-US", { ...DAY_TIME, timeZone: "UTC" });
  const d = new Date(v as string | Date);
  if (Number.isNaN(d.getTime()) || !zone) return null;
  return zone.tz ? d.toLocaleString("en-US", { ...DAY_TIME, timeZone: zone.tz })
    : `${d.toLocaleString("en-US", { ...DAY_TIME, timeZone: "UTC" })} UTC (your time zone could not be read just now)`;
}
/**
 * A list or a group of values in plain words (the restaurant client, 10-20: the change note read "needs [object Object],
 * [object Object]"): a list item by item, a group as its first value with the rest after it in brackets ("ground floor
 * (preference, at most, 1)"). Values only: no key of ours is said. Pure.
 */
function valueWords(v: unknown): string {
  if (Array.isArray(v)) return v.map(valueWords).filter(Boolean).join("; ");
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const parts = Object.values(v as Record<string, unknown>).filter((x) => x !== null && x !== undefined && String(x).trim() !== "").map(valueWords).filter(Boolean);
    return parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(", ")})` : parts[0] ?? "";
  }
  return words(v);
}
const show = (v: unknown, zone?: ChangeZone) => (v === null || v === undefined || String(v).trim() === "" ? "nothing" : timeSaid(v, zone) ?? (valueWords(v) || "nothing"));

/** "An" before a word that starts with a vowel ("An appointment"), else "A" (the test lane's read, 10-11). Format only. Pure. */
// parse-only: a or an, grammar of a word we print
export const anOrA = (word: string): string => (["a", "e", "i", "o", "u"].includes(word.trim().charAt(0).toLowerCase()) ? "An" : "A");

/** The change, in one line and as rows for a card. `zone`: the business's, for a time on it (changeZoneOf). */
export function describeChange(row: RecordRow, op: string, patch: Patch, before?: Record<string, unknown>, zone?: ChangeZone,
  /** Each field's label as his records name it (labelsOf); its name in words without one. */ labelOf: (field: string) => string = fieldWords) {
  const was = before ?? row.fields;
  const changes = Object.entries(patch).map(([field, after]) => ({ field: labelOf(field), before: show(was[field], zone), after: show(after, zone) }));
  const line = changes.length
    ? `**${row.label}**: ${changes.map((c) => `${c.field} ${c.before} → ${c.after}`).join(", ")}.`
    : op === "delete" || op === "remove"
      ? `**${row.label}** comes off your lists.`
      : `**${row.label}**: ${words(op)}.`;
  return { line, changes };
}

/** A kind change_record offers: one with a writer and an op the model may name (a read-only door is found and counted only). */
const changeableKind = (k: RecordKind): boolean => !!k.apply && Object.values(k.ops).some((s) => !s.internal);

// ── Validating the change ────────────────────────────────────────────────────────

/** A value Claude passed that is no value: absent, null or blank words. */
const noValue = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** The typed form of one op's patch: the record's contract's (doors.ts), or a kind's own form when no contract covers it. */
/** The op's typed form on this record, from the record's own contract (every kind is a contract's, G3.15; doors.ts opFormOf). */
function formOf(kind: RecordKind, op: string, _spec: OpSpec, row: RecordRow): z.ZodObject<z.ZodRawShape> {
  if (!kind.formFor) throw new Error(`records: ${kind.kind} has no contract's form`);
  return kind.formFor(op, row);
}

/** A plain object (not a list, not a day): the form a map of values takes. Pure. */
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);

/**
 * The patch, checked against the op's own typed form (G3.13): only fields the op may change, each of its type (a figure a
 * number, a day YYYY-MM-DD, a choice from its list), never stringified. A value Claude sent under a name the op's form has
 * no field for is a fact he adds (the owner's rule, 10-20): carried under ADDED, its declaration and value checked here
 * (customFields.ts addedValueOf), kept on the record as a typed field by the kind's one save path (doors.ts), never dropped
 * and never put in notes. An op with no record to keep it on (one that takes no targetId and makes none) still names it.
 * Returns the parsed patch, typed.
 */
export function validatePatch(kind: RecordKind, op: string, spec: OpSpec, raw: Patch | undefined, row: RecordRow): { patch: Patch; notTaken: Misfit[] } | { refusal: string; onFile?: true } {
  const form = formOf(kind, op, spec, row);
  const fields = Object.keys(form.shape);
  const given: Patch = {};
  const noPlace: Array<[string, unknown]> = [];
  // EVERY PART THAT FITS IS TAKEN (rule 3, the owner's lifecycle rule 10-20): each field checked on its own against its own
  // schema; one that does not fit is named with its path and the form it takes, never coerced, and the rest go on.
  const notTaken: Misfit[] = [];
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (noValue(v) && v !== null) continue;
    if (v === null && fields.indexOf(k) >= 0) continue;
    // HIS RECORD'S OTHER FACTS SENT AS THEIR WHOLE MAP (otherFacts.ts, #93): each key by its own name, so only the keys given move
    // and every other key stays (rule 2: writing never clears); never the whole map written over what is on file.
    if (isMap(v) && kind.entities.some((e) => otherFactsOf(contractNamed(e) ?? { facts: {} }) === k)) {
      for (const [n, x] of Object.entries(v)) if (x !== undefined) noPlace.push([n, isMap(x) && "value" in x && !("type" in x) ? (isMap(x.value) || x.basis == null ? x.value : { value: x.value, basis: x.basis }) : x]);
      continue;
    }
    // parse-only: field keys in the op's typed form
    if (fields.indexOf(k) >= 0) {
      // A FIELD OF THE FORM SENT AS A NEW FIELD'S DECLARATION ({type, unit, label, value}; #93/#94: powerAmps was declared as new
      // when it is the form's own): its value is taken for the field by its own name, when the unit declared is the field's.
      const owner = kind.entities.map(contractNamed).find((x) => !!x?.fields[k]);
      const factUnit = owner ? (owner.facts[owner.fields[k].fact] as { unit?: string } | undefined)?.unit : undefined;
      if (isMap(v) && "type" in v && "value" in v && (v.unit === undefined || v.unit === factUnit)) {
        const one = (form.shape[k] as z.ZodTypeAny).safeParse(v.value);
        if (one.success) given[k] = v.value; else notTaken.push(...misfitsOf(`patch.${k}`, form.shape[k] as z.ZodTypeAny, one.error));
        continue;
      }
      const one = (form.shape[k] as z.ZodTypeAny).safeParse(v);
      if (one.success) { given[k] = v; continue; }
      // A GROUP OF PARTS WITH A PART THE GROUP HAS NO PLACE FOR (L40, the engineer's Flow 4 step 7: deposit {held, deductions,
      // dueBy} lost the held and the deductions with the one misnamed part, and a second call was needed): every part that fits is
      // taken, each part with no place named with the parts the group takes.
      const extra = isMap(v) ? one.error.issues.filter((i) => i.code === "unrecognized_keys" && i.path.length === 0).flatMap((i) => (i as { keys?: string[] }).keys ?? []) : [];
      if (extra.length) {
        const kept = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([n]) => extra.indexOf(n) < 0));
        const again = (form.shape[k] as z.ZodTypeAny).safeParse(kept);
        if (again.success) {
          given[k] = kept;
          let obj: z.ZodTypeAny = form.shape[k] as z.ZodTypeAny;
          while (obj instanceof z.ZodOptional || obj instanceof z.ZodNullable) obj = obj.unwrap() as z.ZodTypeAny;
          const parts = obj instanceof z.ZodObject ? Object.keys(obj.shape).join(", ") : "its parts";
          for (const n of extra) notTaken.push({ path: `patch.${k}.${n}`, why: `${n} is no part of ${k}`, form: `one of ${k}'s parts: ${parts}` });
          continue;
        }
      }
      notTaken.push(...misfitsOf(`patch.${k}`, form.shape[k] as z.ZodTypeAny, one.error));
      continue;
    }
    // The facts he adds sent as one map under ADDED: each one by its own name, as if sent beside the others.
    if (k === ADDED && isMap(v)) { for (const [n, x] of Object.entries(v)) if (x !== undefined) noPlace.push([n, x]); continue; }
    // What he said, named (stated, inferred), on an op whose form gates none: the call's word on provenance, never a fact he adds
    // (step 2: it was made a field "stated" and refused as one, the market listing's update, 10-20).
    if (PROVENANCE_KEYS.indexOf(k) >= 0) continue;
    noPlace.push([k, v]);
  }
  const added: Record<string, AddedValue> = {};
  if (noPlace.length) {
    // An op with no record to keep them on (it takes no targetId and makes none), or one done by another tool, or a field op
    // of its own: each name is said as not taken, with what the op takes; the rest of the call goes on.
    if ((spec.noTarget && !spec.creates) || spec.general) {
      for (const [k] of noPlace) notTaken.push({ path: `patch.${k}`, why: `no field of this change to a ${kind.label}`, form: `one of the op's fields: ${fields.join(", ") || "none"}; a fact he stated that no field holds goes on the record itself (op update or the op that changes it, with its targetId), never in notes` });
    } else {
      // A FACT OF THE RECORD'S OWN CONTRACT THIS OP DOES NOT TAKE IS NO FACT HE ADDS (the W6 request, FIELD-LISTS S34): named
      // with the contract's own reason (the op that writes it), never kept as a field of his by the same name.
      const contracts = kind.entities.map(contractNamed).filter((c): c is NonNullable<typeof c> => !!c);
      const ownFact = (k: string) => contracts.find((c) => c.fields[k]);
      for (const [k, v] of noPlace) {
        const c = ownFact(k);
        if (c) {
          const fact = c.fields[k].fact as never;
          const why = (spec.creates ? (c.create.forbidden as Record<string, string> | undefined)?.[fact] : (c.update.forbidden as Record<string, string> | undefined)?.[fact]) ?? `this change does not take it`;
          notTaken.push({ path: `patch.${k}`, why: `${c.fieldLabel(k)} is a fact of a ${c.label}: ${why}`, form: `the op that writes it, as the ${c.label}'s ops list; never a field he adds` });
          continue;
        }
        const a = addedValueOf(k, v, { otherKey: contracts.some((x) => !!otherFactsOf(x)) });
        if ("why" in a) notTaken.push({ path: `patch.${k}`, why: a.why, form: `a field already on file takes its value of that field's type; a new one is {"label","type","unit","choices","value"} (type integer, number, money, date, boolean, enum or text; unit for a figure or money; choices for an enum; a money value as {"value","basis"}; a text field only with "textByNature": true)`, ...(a.onFile ? { onFile: true as const } : {}) });
        else added[k] = a.added;
      }
    }
  }
  // WHAT HE SAID, NAMED (provenance): a name in stated that is a fact he adds here, or a field of the op's form that the op
  // does not gate, is no gated fact (the restaurant client, 10-20: "budgetAllIn", "uses", "needs" in stated refused the whole
  // change); it is taken out of the list, and the facts the op gates are named there as before. A name of nothing stays.
  const statedForm = form.shape.stated as z.ZodTypeAny | undefined;
  if (statedForm && Array.isArray((raw ?? {}).stated) && given.stated === undefined) {
    // The list as a whole did not fit: each name that fits the gate is kept, each other named.
    let list: z.ZodTypeAny = statedForm;
    while (list instanceof z.ZodOptional) list = list.unwrap() as z.ZodTypeAny;
    const each = list instanceof z.ZodArray ? (list.element as z.ZodTypeAny) : null;
    if (each) {
      const names = ((raw ?? {}).stated as unknown[]);
      given.stated = names.filter((n) => each.safeParse(n).success);
      for (let i = notTaken.length - 1; i >= 0; i--) if (notTaken[i].path.startsWith("patch.stated")) notTaken.splice(i, 1);
      names.forEach((n, i) => { if (!each.safeParse(n).success && !(String(n) in added || fields.indexOf(String(n)) >= 0)) notTaken.push({ path: `patch.stated.${i}`, why: `${JSON.stringify(n)} is no fact this change gates`, form: formSaid(each) }); });
    }
  } else if (statedForm && Array.isArray(given.stated)) {
    let list: z.ZodTypeAny = statedForm;
    while (list instanceof z.ZodOptional) list = list.unwrap() as z.ZodTypeAny;
    const each = list instanceof z.ZodArray ? (list.element as z.ZodTypeAny) : null;
    if (each) given.stated = (given.stated as unknown[]).filter((n) => each.safeParse(n).success || !(String(n) in added || fields.indexOf(String(n)) >= 0));
  }
  const hasAdded = Object.keys(added).length > 0;
  const misfitWords = () => `${notTaken.length === 1 ? "One part" : "Some parts"} of it could not be taken as sent: ${notTaken.map((m) => labelOfPath(kind, m.path)).join(", ")}.`;
  const forMisfits = () => forClaude(`not taken (${notTaken.length}): ${misfitsSaid(notTaken)}. Send each again in the form it takes, in the same call as nothing else; when what he said gives no such value, ask him.`);
  // A figure sent as a new text field: the caller names the record's figure fields on file with the refusal (#73).
  const onFile = () => (notTaken.some((m) => m.onFile) ? { onFile: true as const } : {});
  if (spec.fields?.length && !Object.keys(given).length && !hasAdded && !spec.patchOptional) {
    if (notTaken.length) return { refusal: `Nothing was changed. ${misfitWords()}\n\n${forMisfits()}`, ...onFile() };
    return { refusal: `Not changed: no new value was passed.\n\n${forClaude(`change_record takes patch with the value he gives for ${fields.join(", ")}, each of its type.`)}` };
  }
  // Only facts he adds, on a record found: the op's own form is not asked for facts it was not given.
  const parsed = hasAdded && !Object.keys(given).length && !spec.creates ? ({ success: true, data: {} } as const) : form.safeParse(given);
  if (!parsed.success) {
    // What the parts that fit still lack together (a fact a new record needs, a rule across two facts): named with every misfit.
    const lacking = parsed.error.issues.map((i) => ({ path: `patch.${i.path.map(String).join(".") || "(the whole)"}`, why: i.message, form: i.path.length && form.shape[String(i.path[0])] ? formSaid(form.shape[String(i.path[0])] as z.ZodTypeAny) : "the op's form" }));
    const all = [...notTaken, ...lacking];
    notTaken.splice(0, notTaken.length, ...all);
    return { refusal: `Nothing was changed. ${misfitWords()}\n\n${forMisfits()}`, ...onFile() };
  }
  const patch = Object.fromEntries(Object.entries(parsed.data as Patch).filter(([, v]) => v !== undefined));
  return { patch: hasAdded ? { ...patch, [ADDED]: added } : patch, notTaken };
}

/** A misfit's path as he reads it: the field's label, never its name in code (rule 9). Pure. */
function labelOfPath(kind: RecordKind, path: string): string {
  const field = path.split(".")[1] ?? "";
  return labelsOf(kind)(field);
}

/** What a held change will leave out (OpSpec.onHold), said by his words with why; "" for none. Pure. */
function leftOutSaid(kind: RecordKind, leftOut: Array<{ field: string; why: string }>): string {
  if (!leftOut.length) return "";
  const label = labelsOf(kind);
  return ` Not in it: ${leftOut.map((l) => `${label(l.field)} (${l.why})`).join("; ")}.`;
}

/** What was not taken of a call that was made, said: his words first, the paths and forms for Claude. "" for none. Pure. */
export function notTakenSaid(kind: RecordKind, notTaken: Misfit[]): string {
  if (!notTaken.length) return "";
  const labels = Array.from(new Set(notTaken.map((m) => labelOfPath(kind, m.path))));
  return `\n\nNot taken, because it was not in the form it takes: ${labels.join(", ")}; everything else was.\n\n${forClaude(`not taken (${notTaken.length}): ${misfitsSaid(notTaken)}. Send each again in the form it takes; when what he said gives no such value, ask him. Never say these are on file.`)}`;
}

/**
 * THE PATCH AS HE READS IT ON A CARD AND IN THE LINE OF A CHANGE: each fact he adds by its own name with its value, figures
 * first when its type was declared (customFields.ts valueSaid), in place of the one ADDED map. Pure.
 */
export function addedShown(patch: Patch): Patch {
  const a = patch[ADDED];
  if (!isMap(a)) return patch;
  const { [ADDED]: _a, ...rest } = patch;
  const shown: Patch = { ...rest };
  for (const [k, v] of Object.entries(a as Record<string, AddedValue>)) {
    const def = v?.def;
    const ok = def && v.value !== null ? checkValue(def, v.value) : null;
    shown[k] = ok && "value" in ok ? valueSaid({ type: def!.type, unit: def!.unit ?? null, value: ok.value }) : v?.value;
  }
  return shown;
}

/** Nothing would move: every field already holds what was asked (one comparison for typed values, shared/sameValue.ts). */
function alreadySo(row: RecordRow, patch: Patch): boolean {
  const keys = Object.keys(patch);
  // His own words compared as words, the same text in any case; every other value by its type.
  const same = (a: unknown, b: unknown) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase().trim() === b.toLowerCase().trim() : sameValue(a, b));
  return keys.length > 0 && keys.every((k) => same(row.fields[k], patch[k]));
}

// ── The log ──────────────────────────────────────────────────────────────────────

const keyOf = (biz: number, kind: string, id: number, op: string, patch: Patch) =>
  createHash("sha1").update(`${biz}|${kind}|${id}|${op}|${JSON.stringify(Object.entries(patch).sort())}`).digest("hex").slice(0, 40);

/** Changes asked for in this conversation only (null threadId: the one that exists today). */
function sameThread() {
  const thread = threadColumn();
  return thread === null ? isNull(recordChanges.threadId) : eq(recordChanges.threadId, thread);
}
/** Messages in this conversation only, for "has anything been said since". */
function sameThreadMessages() {
  const thread = threadColumn();
  return thread === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, thread);
}

/** A held change's line on the record of changes (the only line this door writes; G3.15), by its one writer (entities/store.ts logChangeLine). */
const log = (row: Partial<RecordChange> & { businessId: number; kind: string; recordId: number; op: string }): Promise<number | null> => logChangeLine(row as never);

/**
 * A key the changes made by one call share when they are undone together (several tasks ticked off as one,
 * 10-06): undoing any one of them, by its #id, puts every one of them back.
 */
const TOGETHER = "together-";
const isTogether = (key: string | null | undefined): key is string => !!key && key.startsWith(TOGETHER); // parse-only: our own key's prefix


/** A line's settling, by the record of changes' one writer (entities/store.ts markChangeLine). */
async function update(id: number, businessId: number, set: Partial<RecordChange>): Promise<void> {
  await markChangeLine(businessId, id, set as never);
}

async function recent(businessId: number, where: (r: RecordChange) => boolean, withinMs: number): Promise<RecordChange | null> {
  const db = await getDb();
  if (!db) return null;
  const since = new Date(Date.now() - withinMs);
  const rows = await db.select().from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), gt(recordChanges.createdAt, since), sameThread()))
    .orderBy(desc(recordChanges.id)).limit(30);
  return rows.find(where) ?? null;
}

// ── Applying ─────────────────────────────────────────────────────────────────────

async function staleNote(kind: RecordKind, businessId: number, row: RecordRow, op: string): Promise<string> {
  let docs: Array<{ title: string }>;
  try { docs = (await kind.invalidates?.(businessId, row, op)) ?? []; } catch (e) {
    console.error(`[change_record] biz=${businessId}: drafted documents could not be checked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return "\n\nWhether a document drafted before this change still states the old values could not be checked just now. Check any draft before it goes anywhere.";
  }
  if (!docs.length) return "";
  const names = docs.map((d) => `"${d.title}"`).join(", ");
  return `\n\n${docs.length === 1 ? `${names} was` : `${names} were`} drafted before this change and still state${docs.length === 1 ? "s" : ""} the old values. Redraft ${docs.length === 1 ? "it" : "them"} before ${docs.length === 1 ? "it goes" : "they go"} anywhere.`;
}

/** A change in his words: "to rent on Harrison deal", or "to Harrison deal" when no field is named. Pure. */
function changeWords(row: RecordRow, fields: string[]): string {
  const f = Array.from(new Set(fields)).slice(0, 3);
  return f.length ? `to ${f.join(", ")} on ${row.label}` : `to ${row.label}`;
}

/**
 * The card's buttons name THEIR change by id. "undo that" means the latest change, so an
 * Undo button on an older card sent "undo that" and undid a different change, and a Yes
 * on an old card answered whatever was held newest. A press names the one it is on.
 */
function card(row: RecordRow, kind: RecordKind, changes: Array<{ field: string; before?: string; after: string }>, held: boolean, note?: string, changeId?: number | null, links?: Array<{ label: string; link: string }>, title?: string, next?: { label: string; say: string }, said?: string,
  /** The files this change started reading (OpSpec.readsFiles): the card says Reading and follows their stored reads. */
  reads: number[] = []): boolean {
  // The record the change opens on the right, whole (RecordKind.opens): a deal changed, or a deal's round or person.
  const opens = !held ? kind.opens?.(row) ?? null : null;
  // WHAT HAPPENED, IN PLAIN WORDS (the owner's test, 10-19: "RetailReport3.pdf 1 change · file · changed" was app-speak,
  // rule 9). An op that says itself (OpSpec.said) is the card's one line, with no rows of its fields; any other card
  // names the fields changed ("Harrison deal: rent changed"), and a held one says it waits for his yes.
  const named = changes.filter((c) => c.before !== undefined).map((c) => c.field);
  // The title names the record, never a list of its field names (L123): the rows below say each change in his words.
  void named;
  const plain = said ?? title ?? row.label;
  return addTurnCard({
    kind: "diff",
    title: plain,
    ...(held && !said ? { subtitle: "waiting for your yes" } : {}),
    status: { label: held ? "Waiting for your yes" : reads.length ? "Reading" : "Done", tone: held || reads.length ? "warn" : "good" },
    ...(reads.length && !held ? { reads } : {}),
    ...(opens ? { opens } : {}),
    // ITS RECORD, TYPED (L134): which record this change is on, so one answer shows one card per record (shared/answerCards.ts).
    ...(row.id ? { record: { kind: kind.kind, id: row.id } } : {}),
    changes: said ? [] : changes,
    // ITS CHANGE BY ITS TYPED ID (the card's own key: an undone round's cards are found by it), never in his words.
    ...(changeId ? { changeId } : {}),
    // HIS SENTENCES NAME THE CHANGE BY WHAT IT CHANGES AND ON WHAT, NEVER ITS #ID (rule 9, the owner's phone redesign 10-22: the
    // phone puts them in his message box). Claude answers the held change they name from the changes listed for it.
    actions: held
      // Each press answers this change by its #id in code, at once (CardAction.answers); its words go in the conversation.
      ? [{ label: "Yes, go ahead", prompt: changeId ? `Yes, go ahead with the change ${changeWords(row, changes.map((c) => c.field))}` : "yes", ...(changeId ? { answers: { held: "change", id: changeId, answer: "yes" } } : {}) },
        { label: "No, leave it", prompt: changeId ? `No, leave ${row.label} as it is` : "no", ...(changeId ? { answers: { held: "change", id: changeId, answer: "no" } } : {}) }]
      // An undo's own card carries no button: "undo that" there would reverse a DIFFERENT,
      // older change, and undoing an undo is just saying what it should be.
      : changeId ? [{ label: "Undo", prompt: `Undo the change ${changeWords(row, changes.map((c) => c.field))}` }] : [],
    ...(links?.length ? { links } : {}),
    ...(next && !held ? { approve: next } : {}),
    note: note ?? (held ? "Nothing has changed yet." : changeId ? "Undo puts it back." : undefined),
  } as never);
}

/**
 * The record whole on a HELD change's card: every field as it reads now, each one asked for as now → asked (his words,
 * as the patch carries them), and the line for the held answer. Null without a whole reading. Pure.
 */
export function heldWhole(
  now: Awaited<ReturnType<NonNullable<RecordKind["whole"]>>>, patch: Patch,
): { changes: Array<{ field: string; before?: string; after: string }>; links: Array<{ label: string; link: string }>; line: string } | null {
  if (!now?.fields.length) return null;
  const asked = (k: string) => Object.prototype.hasOwnProperty.call(patch, k) && String(patch[k] ?? "").trim() !== "";
  const changes = now.fields.map((f) => (asked(f.key) ? { field: f.field, before: f.value, after: String(patch[f.key]) } : { field: f.field, after: f.value }));
  // A field asked for that the record has no value for yet is added as new.
  for (const k of Object.keys(patch)) if (asked(k) && !now.fields.some((f) => f.key === k)) changes.push({ field: fieldWords(k), before: "", after: String(patch[k]) });
  const line = changes.filter((c) => c.before !== undefined).map((c) => `${c.field} ${c.before ? `${c.before} → ` : ""}${c.after}`).join(", ");
  return { changes, links: now.link ? [now.link] : [], line };
}

/**
 * The record whole on the card of a change (types.ts RecordKind.whole): every field as he reads it after, a changed
 * one as before → after; and its link. Null when the kind has no whole reading or it could not be read: the card then
 * shows the change alone. Pure over the two readings.
 */
export function wholeChanges(
  before: Awaited<ReturnType<NonNullable<RecordKind["whole"]>>>, after: Awaited<ReturnType<NonNullable<RecordKind["whole"]>>>,
): { changes: Array<{ field: string; before?: string; after: string }>; links: Array<{ label: string; link: string }> } | null {
  if (!after?.fields.length) return null;
  const was = new Map((before?.fields ?? []).map((f) => [f.key, f.value] as const));
  return {
    changes: after.fields.map((f) => (was.has(f.key) && was.get(f.key) !== f.value ? { field: f.field, before: was.get(f.key)!, after: f.value } : { field: f.field, after: f.value })),
    links: after.link ? [after.link] : [],
  };
}

/**
 * WHAT A CHANGE WROTE, READ BACK (rule 5, the owner's lifecycle rule 10-20: every "Done" line is a SELECT of the stored rows
 * after commit, never the input): the store's own lines under the change's key, read after the change set committed, each
 * fact that moved by its label with what it was (the line's `before`) and what the record holds now (the record read again
 * through its store); a field he added by its label and the value its line kept. Links by #id are never said (rule 9). The
 * record's name is the one it has now. Empty when nothing was written.
 */
export async function storedChanges(businessId: number, key: string): Promise<Array<{ label: string; changes: Array<{ field: string; before?: string; after: string }> }>> {
  const { changesUnder, contractOfChangeKind, storeOf, flatFields } = await import("../entities/store");
  const { changeLines } = await import("../entities/display");
  const { CUSTOM_VALUE_KIND, valueSaid: customValueSaid } = await import("../entities/customFields");
  const lines = await changesUnder(businessId, key);
  const out = new Map<string, { label: string; changes: Array<{ field: string; before?: string; after: string }> }>();
  const records = new Map<string, Awaited<ReturnType<ReturnType<typeof storeOf>["get"]>>>();
  for (const l of lines) {
    if (l.kind === CUSTOM_VALUE_KIND) {
      const a = (l.after ?? {}) as { label?: string; type?: string; unit?: string | null; value?: unknown; record?: string };
      const b = (l.before ?? {}) as { value?: unknown };
      const said = (v: unknown) => (v == null ? "nothing" : customValueSaid({ type: a.type as never, unit: a.unit ?? null, value: v as never }));
      const at = `${a.record ?? ""}`;
      const entry = out.get(at) ?? { label: a.record ?? "", changes: [] };
      entry.changes.push({ field: a.label ?? "a field", before: said(b.value), after: said(a.value) });
      out.set(at, entry);
      continue;
    }
    const c = contractOfChangeKind(l.kind);
    if (!c) continue;
    const id = `${c.name}#${l.recordId}`;
    if (!records.has(id)) records.set(id, await storeOf(c).get(businessId, l.recordId));
    const now = records.get(id);
    const held = now ? flatFields(c, now) : {};
    const before = (l.before ?? {}) as Record<string, unknown>;
    const entry = out.get(id) ?? { label: now?.label ?? String((l.after as Record<string, unknown> | null)?.[c.labelField] ?? c.label), changes: [] };
    // THE ONE RENDERER OF CHANGE LINES (display.ts changeLines, L123): each fact once, in his words; a followed fact as it was read
    // before the change (its line's $shown, L99). A field given again in this change set keeps its first before and its last after.
    const plain = Object.keys((l.patch ?? {}) as object).filter((f) => c.fields[f] && c.fields[f].fact !== otherFactsOf(c));
    const shownBefore = { ...before, ...((before.$shown ?? {}) as Record<string, unknown>) };
    for (const line of changeLines(c, plain, shownBefore, now ? held : null)) {
      const j = entry.changes.findIndex((x) => x.field === line.field);
      if (j >= 0) entry.changes[j] = { ...line, before: entry.changes[j].before ?? line.before };
      else entry.changes.push(line);
    }
    entry.changes = entry.changes.filter((x) => x.before !== x.after);
    for (const f of Object.keys((l.patch ?? {}) as object)) {
      const d = c.fields[f];
      if (!d || c.facts[d.fact]?.kind === "ref") continue;
      if ((c.cardLeavesOut ?? []).indexOf(f) >= 0) continue;
      // ITS OTHER FACTS (extras, #93): each key that moved, by its name in words, with its value before and now; never the map.
      if (d.fact === otherFactsOf(c)) {
        const was = (isMap(before[f]) ? before[f] : {}) as Record<string, OtherFact>;
        const is = (isMap(held[f]) ? held[f] : {}) as Record<string, OtherFact>;
        for (const k of Array.from(new Set([...Object.keys(was), ...Object.keys(is)]))) {
          if (sameOtherFact(was[k], is[k])) continue;
          entry.changes.push({ field: otherKeyWords(k), before: otherFactSaid(was[k]), after: now ? otherFactSaid(is[k]) : "not on file" });
        }
        continue;
      }
    }
    out.set(id, entry);
  }
  return Array.from(out.values()).filter((e) => e.changes.length);
}

/** The read-back as one line: "**633 Lorimer St**: operating charges per SF a month nothing → $1.45/SF/mo." Pure. */
export function storedLine(read: Awaited<ReturnType<typeof storedChanges>>): string {
  return read.map((r) => `**${r.label}**: ${r.changes.map((c) => `${c.field} ${c.before ?? "nothing"} → ${c.after}`).join(", ")}.`).join(" ");
}

export async function applyNow(
  businessId: number, kind: RecordKind, row: RecordRow, op: string, patch: Patch,
  said: string, reason: string | undefined, heldId?: number,
  /** What happened, typed, for the caller (ChangeResult.refused): set to applied when the change was made (now or by the first run). */
  outcome?: { applied?: boolean },
): Promise<string> {
  const key = keyOf(businessId, kind.kind, row.id, op, patch);
  // EVERY RECORD IS AN ENTITY STORE'S (retire-legacy 10-17; G3.15: every kind is a contract's): its writes are logged by
  // the store, once, in one change set; this door writes no line of its own and numbers the change by the store's lines.
  const { changeKeyFor, changesUnder, inChangeSet, earlierCall, rememberCallResult, rowsWrittenSoFar } = await import("../entities/store");
  // ONE TOOL CALL, ONE CHANGE, ONCE (the horizontal kinds, 10-18; the old tools' oneToolCall): the change set's key is made
  // from the model's id for the call and this change, so the same call run again (a resumed turn) writes nothing twice and
  // answers with what the first run said. Outside a chat call (a button, a held yes from a screen) the key is a new one.
  const callId = currentToolCallId();
  const setKey = changeKeyFor(callId ? createHash("sha1").update(`${callId}|${key}|${heldId ?? ""}`).digest("hex") : null);
  if (callId) {
    const again = await earlierCall(businessId, setKey);
    if (again) { if (outcome) outcome.applied = true; return again.words; }
  }
  // The record whole before the change, for its card (types.ts whole); a reading that fails leaves the card as it was.
  const wholeBefore = kind.whole ? (await kind.whole(businessId, row).catch((e) => optionalRead("the record whole for its card", e))) ?? null : null;
  const applyCtx = { turnId: String(heldId ?? ""), reason: reason ?? said, idempotencyKey: setKey, actor: "owner" as const, said };
  let applied: Awaited<ReturnType<NonNullable<RecordKind["apply"]>>>;
  try {
    // WHAT IT WROTE IS THE ROWS IT WROTE (the desk 11-02): Postgres's own count of data rows around the op, in its transaction,
    // through a store or not; never what the op says of itself.
    applied = await inChangeSet(businessId, setKey, async () => {
      const before = await rowsWrittenSoFar();
      const a = await kind.apply!(businessId, row.id, op, patch, applyCtx);
      return { ...a, wrote: (await rowsWrittenSoFar()) > before };
    }, (await import("../attachedTurn")).hisWordsOf(said));
  } catch (e) {
    // A REFUSAL IN HIS WORDS IS AN ANSWER, NOT A FAULT (the horizontal kinds, 10-18): the change set rolled back, nothing of
    // it is kept, and its words (a question about which contact, a day not understood) are what he is told. A held change
    // his yes could not make stays held.
    if (e instanceof RefusedWrite) return e.words;
    throw e;
  }
  if (outcome) outcome.applied = true;
  if (kind.kind === "client_search") (await import("../_core/turnPayload")).noteSearchWorked(Number(applied.after?.id || row.id));
  const storeIds = (await changesUnder(businessId, setKey)).map((r) => r.id);
  // An op that wrote rows outside the stores leaves no line to show or undo: named, so it is found and given its lines.
  if (applied.wrote && !storeIds.length) console.error(`[change_record] biz=${businessId} ${kind.kind} ${op}: wrote rows and left no line on the record of changes`);
  // What belongs after the change is on file (Applied.afterCommit): run now when the change set has committed, its words said;
  // inside a transaction still open, run when it commits, its words logged.
  let afterWords = "";
  if (applied.afterCommit) {
    const { afterCommit, currentTransaction } = await import("../tenant");
    const then = applied.afterCommit;
    if (currentTransaction()) afterCommit(() => { void then().then((w) => { if (w) console.log(`[change_record] biz=${businessId}: after the change: ${w}`); }); });
    else afterWords = await then();
  }
  kind.worked?.(businessId, applied.after, "changed");
  // A list card of this kind read earlier in the turn is read again from the stored rows (#92): it never shows the values before.
  await (await import("../_core/turnPayload")).redrawCardsShowing(`query_records:${kind.kind}`, applied.after.id || row.id)
    .catch((e: unknown) => console.error(`[change_record] biz=${businessId}: the list card could not be read again after the change: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`));
  // THE LINE AND THE CARD SAY WHAT IS ON FILE NOW (rule 5): read back from the store's lines and the record after the commit.
  // A change that wrote no line says its op in words: nothing it was sent is said as kept.
  const stored = await storedChanges(businessId, setKey);
  // CONFIRMED, AS A LABEL (the owner's general rule, 10-31): an appointment whose status on file, read back after the change, is confirmed.
  if (kind.kind === "appointment" && applied.wrote && String(applied.after.fields?.status ?? "") === "confirmed") (await import("../_core/judgmentLabels")).labelJudgment("confirmed", "appointment", [applied.after.id], [applied.after.label]);
  const fallback = describeChange(applied.after.id ? { ...row, id: applied.after.id, label: applied.after.label } : row, op, {}, applied.before.fields, await changeZoneOf(businessId), labelsOf(kind));
  // NOTHING WRITTEN IS SAID AS NOTHING SAVED, WITH WHY (the desk 11-02): the op wrote no data row (Postgres's count, above).
  const nothingWritten = !applied.wrote;
  const line = stored.length ? storedLine(stored) : applied.wrote ? fallback.line : `**${applied.after.label || row.label}** already held that.`;
  const changes = stored.length ? stored.flatMap((r) => r.changes) : fallback.changes;
  let changeId: number | null = storeIds[0] ?? null;
  // The change is made; one that could not be put on the record of changes is said, never numbered as if it were.
  let notLogged = false;
  try {
    // His yes answered: the held line is marked as made by the store's own lines, never a second applied line.
    // It carries the store lines' key (G3.1), so "undo" of the held number puts back the change his yes made.
    if (heldId) await update(heldId, businessId, { status: STORED, appliedAt: new Date(), reason: storeIds.length ? `applied as change #${storeIds.join(", #")}` : "applied; nothing changed", idempotencyKey: setKey } as never);
  } catch (e) {
    console.error(`[change_record] biz=${businessId}: the change was made but not logged: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    notLogged = true;
    changeId = null;
  }
  const notLoggedNote = notLogged ? "\n\nThis change was made but could not be put on the record of changes, so it cannot be undone from chat." : "";
  const whole = kind.whole ? wholeChanges(wholeBefore, (await kind.whole(businessId, applied.after).catch((e) => optionalRead("the record whole for its card", e))) ?? null) : null;
  // A pointer change has no card of its own: the record's own card says it (types.ts pointer); nor has an op that only starts
  // background work with its own live state (types.ts startsWork).
  if (!kind.ops[op]?.pointer && !kind.ops[op]?.startsWork) card(applied.after, kind, whole?.changes ?? changes, false, undefined, changeId, whole?.links, undefined, applied.next, kind.ops[op]?.said?.({ label: applied.after.label, patch, held: false }), kind.ops[op]?.readsFiles?.(applied.after, patch) ?? []);
  // Its #id for Claude, so "undo that" names this change (the audit, 10-05).
  const idNote = changeId ? `\n\n${forClaude(`this is change #${changeId}; to undo it, answer_changes {"answer":"undo","change":"${changeId}"}.`)}` : "";
  const after = afterWords ? `\n\n${afterWords}` : "";
  // An op that says its own words: what is on file now, read back after the commit, beside them for Claude (rule 5), so what it
  // tells him is what was kept, never what was sent.
  const readBack = applied.said && stored.length ? `\n\n${forClaude(`on file now, read back after the change: ${storedLine(stored).split("**").join("")} Say to him only what is on file.`)}` : "";
  const answer = nothingWritten ? `Nothing was saved: ${line}${after}${notLoggedNote}`
    : applied.said ? `${applied.said}${readBack}${after}${notLoggedNote}${idNote}`
    : `Done. ${line}${applied.note ? ` ${applied.note}` : ""}${await staleNote(kind, businessId, applied.after, op)}${after}${notLoggedNote}${idNote}`;
  // Its answer kept with its change: the same call run again answers exactly this (entities/store.ts rememberCallResult).
  if (callId && storeIds.length) await rememberCallResult(businessId, setKey, { words: answer })
    .catch((e: unknown) => console.error(`[change_record] biz=${businessId}: the answer was not kept for a repeat of the call: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`));
  return answer;
}

/**
 * A CHANGE TO HIS RECORDS SET FOR LATER (schedule_action with action change_record): the record by its #id (or none, for an
 * op that makes one or names its records in its patch), the op his kind has, and the patch checked by the op's own form now,
 * so a schedule that could never run is refused when it is set. Nothing is written. At its time it is made through
 * execChangeRecord, by its op's own rules (one that waits for his yes waits again). Returns the record's name, or why not.
 */
export async function scheduledChangeChecked(businessId: number, args: ChangeArgs, kinds: RecordKind[]): Promise<{ label: string } | { refusal: string }> {
  const op = String(args.op ?? "").trim();
  const kind = kinds.filter(changeableKind).find((k) => k.kind === args.kind);
  if (!kind) return { refusal: `Nothing was scheduled: that is not a kind of record I can change.\n\n${forClaude(`schedule_action's args for change_record are change_record's own: kind (one of ${kinds.filter(changeableKind).map((k) => k.kind).join(", ")}), targetId, op, patch.`)}` };
  const spec = kind.ops[op];
  if (!spec || spec.internal || op === "undo") return { refusal: `Nothing was scheduled: ${anOrA(kind.label)} ${kind.label} can't be changed that way.` };
  if (spec.creates || spec.noTarget) {
    const draft = newRow(kind, (args.patch ?? {}) as Patch, spec);
    const checked = validatePatch(kind, op, spec, args.patch, draft);
    return "refusal" in checked ? { refusal: checked.refusal } : { label: draft.label || kind.label };
  }
  // parse-only: our own #id format
  const id = args.targetId != null && String(args.targetId).trim() !== "" ? Number(String(args.targetId).trim().replace(/^#/, "")) : NaN;
  if (!Number.isInteger(id) || id <= 0) return { refusal: `Nothing was scheduled: which ${kind.label}?\n\n${forClaude(`a scheduled change names its record by targetId, its #id.`)}` };
  let row: RecordRow | undefined;
  try { row = (await kind.read(businessId, [id])).find((r) => r.id === id); }
  catch { return { refusal: recordsNotRead(kind.plural) }; }
  if (!row) return { refusal: `Nothing was scheduled: there is no ${kind.label} #${id}.` };
  const checked = validatePatch(kind, op, spec, args.patch, row);
  return "refusal" in checked ? { refusal: checked.refusal } : { label: row.label };
}

// ── The tool ─────────────────────────────────────────────────────────────────────

export async function execChangeRecord(businessId: number, args: ChangeArgs, said: string, kinds: RecordKind[],
  /** `againStaysHeld`: the same change asked for again while it waits is NOT taken as his yes (a tool of Claude's asked, not he).
   *  `byTool`: the tool this call is made by: an internal op naming it (OpSpec.tool) runs; from the chat it is not offered. */
  opts: { againStaysHeld?: boolean; byTool?: string } = {}): Promise<ChangeResult> {
  // WHAT WAS NOT TAKEN OF THE CALL IS SAID WITH WHAT WAS DONE (rule 3): every answer of a call whose patch had a misfit names it.
  const sink: Sink = { notTaken: [] };
  const made = await changeRecordOnce(businessId, args, said, kinds, opts, sink);
  if (!("text" in made)) return made;
  // Typed: a call that held, made, or found already so is done; every other answer did nothing.
  const out: ChangeResult = made.held || sink.applied || sink.already ? made : { ...made, refused: true };
  if (!("text" in out)) return out;
  // A figure sent as a new text field: the record's own figure fields are named, so the next call sets the right one (#73).
  const figures = sink.onFile ?? (sink.notTaken.some((m) => m.onFile) && sink.kind ? { kind: sink.kind, writes: sink.writes } : undefined);
  const onFile = figures ? await (await import("../entities/customFields")).figureFieldsSaid(businessId, figures.kind.entities.map(contractNamed).filter((x): x is NonNullable<typeof x> => !!x), figures.writes?.length ? figures.writes : undefined).catch((e) => optionalRead("the figure fields on file, for a misfit", e)) : null;
  const figuresSaid = onFile ? `\n\n${forClaude(onFile)}` : "";
  if (!sink.notTaken.length || !sink.kind) return figuresSaid ? { ...out, text: `${out.text}${figuresSaid}` } : out;
  return { ...out, text: `${out.text}${notTakenSaid(sink.kind, sink.notTaken)}${figuresSaid}` };
}



/**
 * WHICH RECORD EACH OP FIELD THAT IS A RECORD'S NUMBER NAMES (DECISIONS 1ga): by the field's own name in our code, typed; SELF is the
 * op's own kind (a merge into, a newer one by). A required whole-number field of an op's form not listed here fails the build
 * (check-record-numbers-1105).
 */
export const SELF = "self";
export const RECORD_NUMBER_OF: Readonly<Record<string, string>> = {
  dealId: "deal", contactId: "contact", tenancyId: "tenancy", propertyId: "property", searchId: "client_search", listingId: "market_listing",
  fileId: "upload", uploadId: "upload", fromFile: "upload", entityId: "contact", into: SELF, by: SELF,
};
/** The record numbers an op's own form declares required, each with the kind it names. Pure. */
export function numbersNeeded(kind: RecordKind, spec: OpSpec): Array<{ field: string; kind: string }> {
  return Object.entries(spec.form ?? {})
    .filter(([, s]) => !s.safeParse(undefined).success && s.safeParse(1).success && !s.safeParse(1.5).success && !s.safeParse("1").success)
    .map(([field]) => ({ field, kind: RECORD_NUMBER_OF[field] === SELF ? kind.kind : RECORD_NUMBER_OF[field] }));
}
/** A record's number as the form takes it: a whole positive number. Pure. */
const wholeId = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v > 0;

/** What one change_record call did, typed, gathered as it runs (execChangeRecord). */
type Sink = { kind?: RecordKind; notTaken: Misfit[]; applied?: boolean; already?: boolean;
  /** Refused for a figure sent as a new text field: this kind's figure fields on file are named, of its own those the op writes (#73). */
  onFile?: { kind: RecordKind; writes?: string[] };
  /** The contract's facts the op writes (OpSpec.fields), for the figure fields said with a misfit. */
  writes?: string[] };

async function changeRecordOnce(businessId: number, args: ChangeArgs, said: string, kinds: RecordKind[], opts: { againStaysHeld?: boolean; byTool?: string },
  sink: Sink): Promise<ChangeResult> {
  const op = String(args.op ?? "").trim();
  // The change to undo is the one Claude names by its #id (the audit, 10-05): the newest was taken.
  if (op === "undo") return { text: await undoLast(businessId, kinds, idOf(args.targetId) ?? undefined) };

  const changeable = kinds.filter(changeableKind);
  const kind = changeable.find((k) => k.kind === args.kind);
  if (!kind) {
    const known = kinds.find((k) => k.kind === args.kind);
    return { text: known
      ? `I can't change ${known.plural} from chat yet. I can change ${changeable.map((k) => k.plural).join(", ")}.`
      : `Which kind of record is that? I can change ${changeable.map((k) => k.plural).join(", ")}.` };
  }
  const spec = kind.ops[op];
  // AN OP ITS OWN TOOL RUNS (OpSpec.tool, batch A): run by that tool only; from the chat it is not offered, and answered as any op not on the list.
  const ownTool = !!spec?.tool && spec.tool === opts.byTool;
  if (!spec || (spec.internal && !ownTool)) {
    const can = Object.entries(kind.ops).filter(([, s]) => !s.internal).map(([, s]) => s.describe);
    return { text: `${anOrA(kind.label)} ${kind.label} can't be changed that way. I can ${can.join("; ")}.` };
  }
  // THE RECORD NUMBERS IT NEEDS, BEFORE THE DATABASE (the owner, DECISIONS 1ga; the NaN class, 1ep): a whole number its own form declares
  // required (OpSpec.form) that the call does not carry as a whole positive number refuses the change by the record it names. An op its
  // own tool runs has had its input checked by that tool's form.
  if (!ownTool) {
    const missing = numbersNeeded(kind, spec).find((n) => !wholeId((args.patch as Patch | undefined)?.[n.field]));
    if (missing) {
      const of = missing.kind === kind.kind ? kind : kinds.find((k) => k.kind === missing.kind)!;
      return { text: `Which ${of.label}? Nothing was changed.\n${resultLine({ refused: "missing", field: missing.field, kind: missing.kind })}` };
    }
  }
  // AN OP THAT MAKES A RECORD (OpSpec.creates): no record to find; its patch is the new record's facts, checked by its form.
  if (spec.creates || spec.noTarget) return createRecord(businessId, kind, op, spec, args, said, sink);

  /**
   * THE RECORD BY ITS #id, AND ONLY BY IT (G3.13; ENTITY-CONTRACT-DESIGN.md 2.6: no write accepts a name). A name is a
   * question for query_records or resolve_entity, which list the records it could mean with their ids; nothing is changed
   * by a name, close or exact.
   */
  // parse-only: our own #id format
  let wantedId = args.targetId != null && String(args.targetId).trim() !== "" ? Number(String(args.targetId).trim().replace(/^#/, "")) : null;
  // No #id, and the op finds its record by a fact passed (OpSpec.targetOf): that record, or its question.
  if (wantedId == null && spec.targetOf) {
    const found = await spec.targetOf(businessId, (args.patch ?? {}) as Patch);
    if (found && "ask" in found) return { text: found.ask };
    if (found) wantedId = found.id;
  }
  if (wantedId == null || !Number.isInteger(wantedId) || wantedId <= 0) {
    // The records it could mean, by name and #id (queryTool.ts candidatesOf): Claude picks the one he means, or asks him which.
    const choices = await (await import("./queryTool")).candidatesOf(businessId, kind, kinds, (await changeZoneOf(businessId)).tz ?? "UTC"); // unread zone: said in UTC, as every change says it (ChangeZone)
    return { text: `Which ${kind.label}? Nothing was changed.${choices}` };
  }
  // THE RECORDS, UNREADABLE, ARE NOT "NO SUCH RECORD" (the desk, 10-10): nothing is changed, and it is said.
  let row: RecordRow | undefined;
  try {
    row = (await kind.read(businessId, [wantedId])).find((r) => r.id === wantedId);
  } catch (e) {
    console.error(`[change_record] biz=${businessId}: the ${kind.plural} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { text: recordsNotRead(kind.plural) };
  }
  if (!row) {
    // What the id IS, when the records know (a deal's id passed for one of its rounds): the kind's own word, as a fact.
    const more = kind.notFound ? await kind.notFound(businessId, wantedId).catch((e: unknown) => {
      console.error(`[change_record] biz=${businessId}: what #${wantedId} is could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return `What #${wantedId} belongs to could not be read just now.`;
    }) : null;
    return { text: `There is no ${kind.label} #${wantedId}. Nothing was changed.${more ? `\n\n${more}` : ""}` };
  }

  const checked = validatePatch(kind, op, spec, args.patch, row);
  if ("refusal" in checked) { if (checked.onFile) sink.onFile = { kind, writes: spec.fields }; return { text: checked.refusal }; }
  sink.kind = kind; sink.notTaken = checked.notTaken; sink.writes = spec.fields;
  const patch = kind.normalize ? kind.normalize(op, checked.patch) : checked.patch;
  // NO FIGURE HE DID NOT GIVE IS KEPT (BUILD-1031 W7): an update's figures each named in stated or shown by a read of this turn.
  if (op === "update" && !(formOf(kind, op, spec, row).shape.stated)) {
    const held = figuresNotGiven(kind, patch, (args.patch as Patch | undefined)?.stated);
    if (held.length) {
      for (const h of held) { delete patch[h.field]; checked.notTaken.push({ path: `patch.${h.field}`, why: `${h.label} ${h.value} is not in his words or in what was read this turn`, form: "the figure as he gives it, with its field named in stated; ask him for it" }); }
      if (!Object.keys(patch).length) return { text: `Nothing was changed: ${held.map((h) => `${h.label} ${h.value}`).join(", ")} ${held.length === 1 ? "is" : "are"} not in his words or in what was read this turn.\n\n${forClaude("ask him for the figure; on his word, call again with that field named in stated.")}` };
    }
  }

  const refusal = (await kind.check?.(businessId, row, op, patch)) ?? (await spec.check?.(businessId, row, patch)) ?? (await kind.checkAdded?.(businessId, row, patch));
  if (refusal) return { text: refusal };
  // Done by its own tool, on the record now found (Bug 357).
  // An op whose own run says what is already so (OpSpec.saysAlready) is run: its words, not the generic "already has".
  if (!spec.saysAlready && alreadySo(row, patch)) { sink.already = true; return { text: `**${row.label}** already has ${Object.entries(patch).map(([k, v]) => `${labelsOf(kind)(k)} ${words(v)}`).join(", ")}. Nothing to change.` }; }

  const key = keyOf(businessId, kind.kind, row.id, op, patch);
  // Said twice in a row is done once. "In a row" means nothing touched this record in
  // between: under contract, back to negotiating, under contract again is three real
  // moves, and answering the third "already done" left the deal where it was (B-02).
  const lastHere = await recent(businessId, (r) => r.kind === kind.kind && r.recordId === row!.id && r.status === "applied", REPEAT_MS);
  if (!spec.saysAlready && lastHere?.idempotencyKey === key) {
    sink.already = true;
    return { text: `That's already done: ${describeChange(row, op, addedShown(patch), undefined, await changeZoneOf(businessId)).line}` };
  }
  // Asked for again while it waits for a yes: the asking IS the yes.
  const waiting = await recent(businessId, (r) => r.idempotencyKey === key && r.status === "held", HOLD_MS);
  // Not when the asking came from a tool Claude called on its own account (a deal's kind, 10-10): a second call is
  // not his word. It is said as still waiting, with its number, and nothing changes.
  if (waiting && opts.againStaysHeld) {
    kind.worked?.(businessId, row, "asked");
    return { text: `${describeChange(row, op, addedShown(patch), undefined, await changeZoneOf(businessId)).line} It is already waiting for your yes, and nothing has changed.\n\n${forClaude(`this is held change #${waiting.id} (a held change's number, not a held action's and not a record's). It is applied only on HIS yes in his own message: answer_changes {"answer":"yes","change":"${waiting.id}","step":null}; his no is the same with "no". Calling this tool again does not apply it.`)}`, held: true };
  }
  if (waiting) return { text: await applyNow(businessId, kind, row, op, patch, said, args.reason, waiting.id, sink) };

  // THE ONE GATED-ACTION POLICY (shared/gatedActions.ts, the owner's 10-23): an internal change on his word is made now.
  if (!waitsForHisYes(spec)) return { text: await applyNow(businessId, kind, row, op, patch, said, args.reason, undefined, sink) };

  // What reaches outside (or writes a file's reading) waits for a yes, with the exact change in front of the owner: what it will
  // write, and what it will leave out.
  const hold = spec.onHold?.(patch);
  const { line, changes } = describeChange(row, op, cardPatch(kind, spec, hold?.writes ?? patch), await beforeWithAdded(businessId, kind, row, hold?.writes ?? patch), await changeZoneOf(businessId), labelsOf(kind));
  const leftOutWords = leftOutSaid(kind, hold?.leftOut ?? []);
  // Not held is said: a change that could not be kept for his yes never reads as waiting for it.
  let heldId: number | null;
  try {
    heldId = await log({
      businessId, kind: kind.kind, recordId: row.id, op, patch, before: row.fields,
      said, reason: args.reason ?? null, status: "held", idempotencyKey: key,
    } as never);
  } catch (e) {
    console.error(`[change_record] biz=${businessId}: the change could not be held: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { text: `${line} could not be kept for your yes just now, so nothing is waiting and nothing changed. Ask again in a moment.` };
  }
  const base = spec.confirmNote ?? (spec.effect === "outside" ? "It reaches people outside your business, so it waits for your word." : "It waits for your word.");
  // What else it would do, from the record's own rows (types.ts heldNote): said beside the fields, before his yes.
  const beside = kind.heldNote ? await kind.heldNote(businessId, row, op, patch) : null;
  const why = beside ? `${beside} ${base}` : base;
  // THE RECORD WHOLE BEFORE HIS YES TOO (the screen pass, 10-12, #6): every field as it reads now, the one asked for as now → asked.
  const whole = kind.whole ? heldWhole((await kind.whole(businessId, row).catch((e) => optionalRead("the record whole for its card", e))) ?? null, addedShown(hold?.writes ?? patch)) : null;
  const onCard = card(row, kind, whole?.changes ?? changes, true, why, heldId, whole?.links, undefined, undefined, spec.said?.({ label: row.label, patch, held: true }));
  // Asked for and held: the turn was about this record, whatever his answer will be.
  kind.worked?.(businessId, row, "asked");
  // ITS NUMBER, FOR CLAUDE (the test lane's read of the yes fix, 10-10).
  const numbered = heldId ? `\n\n${forClaude(`this is held change #${heldId} (a held change's number, not a held action's and not a record's). His yes to it is answer_changes {"answer":"yes","change":"${heldId}","step":null}; his no is the same with "no".`)}` : "";
  return { text: `${whole?.line ? `**${row.label}**: ${whole.line}.` : line}${leftOutWords} ${why}\n\nGo ahead?${numbered}`, held: true, ...(onCard ? { onCard: true } : {}) };
}

/** The patch as the card and the line of the change say it: the op's working fields (OpSpec.notOnCard) left out. Pure. */

/**
 * THE FIGURES OF AN UPDATE HE DID NOT GIVE (BUILD-1031 W7; the realtor's test 10-29: "a grade-level roll-up door serves the suite" was kept
 * with a door count of 1, a number in neither his words nor any read of that turn). A figure (a count, an amount, a money's value) of the
 * kind's own facts is given when Claude names it in `stated` (he said it), or when a read of this turn shows that same field holding that
 * same value (a typed row of query_records or query_sql, by the field's name; never the words of a result). Each other is returned.
 */
function figuresNotGiven(kind: RecordKind, patch: Patch, stated: unknown): Array<{ field: string; label: string; value: string }> {
  const said = new Set(Array.isArray(stated) ? stated.map(String) : []);
  const contracts = kind.entities.map(contractNamed).filter((c): c is NonNullable<typeof c> => !!c);
  const figureOf = (n: string) => contracts.find((c) => { const f = c.fields[n] as { kind?: string; part?: string } | undefined; return !!f && (f.kind === "integer" || f.kind === "number" || (f.kind === "money" && f.part === "value")); });
  const figures = Object.keys(patch).filter((n) => patch[n] != null && typeof patch[n] !== "object" && !said.has(n) && !said.has(figureOf(n)?.fields[n].fact ?? n) && figureOf(n));
  if (!figures.length) return [];
  const shown = new Map<string, Set<number>>();
  for (const r of recordsReadThisTurn()) {
    let rows: Array<Record<string, unknown>> = [];
    // parse-only: the read's own JSON, its first line (the tools write their JSON on one line, notes after it)
    try { rows = ((JSON.parse(r.split("\n")[0]) as { rows?: Array<Record<string, unknown>> } | null)?.rows) ?? []; } catch { continue; }
    for (const row of rows) {
      const fields = (row.fields ?? {}) as Record<string, { value?: unknown } | undefined>;
      for (const n of figures) {
        // parse-only: our own field key as the views' column name (sizeMaxSf as size_max_sf)
        const col = n.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
        for (const v of [fields[n]?.value, row[n], row[col]]) if (v != null && v !== "" && Number.isFinite(Number(v))) { const set = shown.get(n) ?? new Set<number>(); set.add(Number(v)); shown.set(n, set); }
      }
    }
  }
  return figures.filter((n) => !shown.get(n)?.has(Number(patch[n]))).map((n) => {
    const c = figureOf(n)!;
    return { field: n, label: c.fieldLabel(n), value: String(patch[n]) };
  });
}

/**
 * EACH FIELD BY ITS LABEL, AS HIS RECORDS NAME IT (the test lane's T-2, 10-20: a done card read "property id, tenant name,
 * rent said, stated, new contact changed"): a field of one of the kind's contracts by its contract's label; any other by its
 * name in words. Pure over the contracts made.
 */
function labelsOf(kind: RecordKind): (field: string) => string {
  const contracts = kind.entities.map(contractNamed).filter((c): c is NonNullable<typeof c> => !!c);
  return (field) => {
    const c = contracts.find((x) => x.fields[field]);
    return c ? c.fieldLabel(field) : fieldWords(field);
  };
}

/** Whether a field is a link to another record by its #id (a ref fact of one of the kind's contracts): an id is never on a card (rule 9). */
function isLink(kind: RecordKind, field: string): boolean {
  return kind.entities.some((n) => {
    const c = contractNamed(n);
    const d = c?.fields[field];
    return !!c && !!d && c.facts[d.fact]?.kind === "ref";
  });
}

/**
 * THE VALUE ON FILE OF EACH FIELD OF HIS A CHANGE WRITES (pass 2, N12, trace 4120: the held line read "power amps nothing → 400"
 * while listing #222104 held 800, and the reply told him the suite's power was blank): a row's fields are its own facts, not
 * the fields he added, so each of those is read from the record's store, a building's own said as the building's. A read that
 * fails is thrown, never said as "nothing".
 */
async function beforeWithAdded(businessId: number, kind: RecordKind, row: RecordRow, patch: Patch): Promise<Record<string, unknown>> {
  const added = patch[ADDED];
  if (!isMap(added) || !row.id) return row.fields;
  const entity = kind.contractOf?.(row) ?? kind.entities[0];
  const store = entity ? storeFor(entity) : null;
  if (!store) return row.fields;
  const custom = (await store.get(businessId, row.id))?.custom ?? {};
  const out: Record<string, unknown> = { ...row.fields };
  for (const k of Object.keys(added)) { const v = custom[k]; if (v) out[k] = `${valueSaid(v)}${v.of ? ` (${v.of}'s)` : ""}`; }
  return out;
}

function cardPatch(kind: RecordKind, spec: OpSpec | undefined, patch: Patch): Patch {
  // What he said, named, and the links by #id are the call's and the database's: never a row of the card (T-2).
  const hide = [...(spec?.notOnCard ?? []), ...PROVENANCE_KEYS, ...Object.keys(patch).filter((k) => isLink(kind, k))];
  patch = addedShown(patch);
  const shown = hide.length ? Object.fromEntries(Object.entries(patch).filter(([k]) => hide.indexOf(k) < 0)) : patch;
  return spec?.onCard ? spec.onCard(shown) : shown;
}

/**
 * The record an op that creates is about to make, before it exists: no #id, its facts the patch (a door over two contracts
 * reads its kind there). An op that takes no targetId and makes no record (OpSpec.noTarget) is named by its kind's plural.
 */
function newRow(kind: RecordKind, patch: Patch, spec?: OpSpec): RecordRow {
  const label = spec?.noTarget && !spec.creates ? `your ${kind.plural}` : String(patch.title ?? patch.name ?? `a new ${kind.label}`);
  return { id: 0, label, fields: { ...patch } };
}

/**
 * A NEW RECORD THROUGH change_record (OpSpec.creates): the patch checked against the op's form (the contract's create form,
 * typed), the kind's and the op's own rules, then held for his yes or made now by the one policy (waitsForHisYes), as every change is.
 */
async function createRecord(businessId: number, kind: RecordKind, op: string, spec: OpSpec, args: ChangeArgs, said: string, sink: Sink): Promise<ChangeResult> {
  const draft = newRow(kind, (args.patch ?? {}) as Patch, spec);
  const checked = validatePatch(kind, op, spec, args.patch, draft);
  if ("refusal" in checked) { if (checked.onFile) sink.onFile = { kind, writes: spec.fields }; return { text: checked.refusal }; }
  sink.kind = kind; sink.notTaken = checked.notTaken; sink.writes = spec.fields;
  const patch = kind.normalize ? kind.normalize(op, checked.patch) : checked.patch;
  const row = newRow(kind, patch, spec);
  const refusal = (await kind.check?.(businessId, row, op, patch)) ?? (await spec.check?.(businessId, null, patch)) ?? (spec.creates ? await kind.checkAdded?.(businessId, row, patch) : null);
  if (refusal) return { text: refusal };
  // THE SAME CALL SENT AGAIN MAKES NOTHING TWICE: applyNow keys the change set by the call's id and the change (the one
  // guard for every kind, create and change alike), and a call sent again answers what the first run answered.
  if (!waitsForHisYes(spec)) return { text: await applyNow(businessId, kind, row, op, patch, said, args.reason, undefined, sink) };
  const key = keyOf(businessId, kind.kind, 0, op, patch);
  const waiting = await recent(businessId, (r) => r.idempotencyKey === key && r.status === "held", HOLD_MS);
  if (waiting) return { text: await applyNow(businessId, kind, row, op, patch, said, args.reason, waiting.id, sink) };
  const hold = spec.onHold?.(patch);
  const { line, changes } = describeChange(row, op, cardPatch(kind, spec, hold?.writes ?? patch), {}, await changeZoneOf(businessId), labelsOf(kind));
  const leftOutWords = leftOutSaid(kind, hold?.leftOut ?? []);
  let heldId: number | null;
  try {
    heldId = await log({ businessId, kind: kind.kind, recordId: 0, op, patch, before: {}, said, reason: args.reason ?? null, status: "held", idempotencyKey: key } as never);
  } catch (e) {
    console.error(`[change_record] biz=${businessId}: the new record could not be held: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { text: `${line} could not be kept for your yes just now, so nothing is waiting and nothing changed. Ask again in a moment.` };
  }
  // What else it would do, from the records (types.ts heldNote): said beside the new record's facts, before his yes.
  const beside = kind.heldNote ? await kind.heldNote(businessId, row, op, patch) : null;
  const why = beside ? `${beside}\n\n${spec.confirmNote ?? "It waits for your word."}` : spec.confirmNote ?? "It waits for your word.";
  const shown = card(row, kind, changes, true, why, heldId, undefined, undefined, undefined, spec.said?.({ label: row.label, patch, held: true }));
  const numbered = heldId ? `\n\n${forClaude(`this is held change #${heldId}. His yes to it is answer_changes {"answer":"yes","change":"${heldId}","step":null}; his no is the same with "no".`)}` : "";
  return { text: `${line}${leftOutWords} ${why}\n\nGo ahead?${numbered}`, held: true, ...(shown ? { onCard: true } : {}) };
}

// ── The yes, the no, and undo ────────────────────────────────────────────────────

/**
 * EVERY change held in the turn just before this one (Phase C, several asks).
 *
 * "Move Grant to under contract and mark Alvarado lost" holds two changes, and the owner
 * answers once. A yes that applied only the newest left Alvarado open while the owner
 * believed both were done. The rule is the single change's rule, per change: held, and
 * nothing the owner has said since. A change held two turns ago had a message after it,
 * so it is not swept up by a yes meant for something newer. Newest first.
 */
export async function heldChangesAwaiting(businessId: number): Promise<RecordChange[]> {
  const db = await getDb();
  if (!db) return [];
  const since = new Date(Date.now() - HOLD_MS);
  const held = await db.select().from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "held"), gt(recordChanges.createdAt, since), sameThread()))
    .orderBy(desc(recordChanges.id));
  if (!held.length) return [];
  const oldest = held[held.length - 1].createdAt;
  const said = await db.select({ at: chatMessages.createdAt }).from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.role, "user"), gt(chatMessages.createdAt, oldest), sameThreadMessages()));
  const t = (v: unknown) => new Date(v as string).getTime();
  return held.filter((h) => !said.some((m) => t(m.at) > t(h.createdAt)));
}

/**
 * EVERY change still held in this conversation, whenever it was held (the test lane's read of the yes fix, 10-10:
 * after a yes that named one change, another held two turns back was still held, still took a yes by its number,
 * and was not named as waiting). For the list of what still waits; a yes with no number still reads only the
 * last turn (heldChangesAwaiting). Newest first.
 */
export async function heldChangesInChat(businessId: number): Promise<RecordChange[]> {
  // A READ THAT FAILS IS THROWN, never answered as "none held" (his rule of 10-08; the bug lane's row on the yes
  // fix, 10-10): the caller says it could not be read. With no database to read at all, that is a failed read too.
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "held"), sameThread()))
    .orderBy(desc(recordChanges.id));
}

/**
 * A HELD CHANGE, NAMED (the owner's number one, 10-10): what it would do and to whom, for the list of what is
 * still waiting for his yes. The record's own name or title as it stood when the change was held; no number here,
 * the caller says which kind of number goes with it.
 */
export function heldChangeSaid(held: RecordChange, kinds: RecordKind[]): string {
  const kind = kindOfLine(kinds, held.kind);
  const before = (held.before ?? {}) as Record<string, unknown>;
  const who = String(before.title ?? before.name ?? "").trim();
  const fields = Object.keys(addedShown((held.patch ?? {}) as Patch)).map(fieldWords).join(", ");
  return `${held.op} on ${kind?.label ?? held.kind}${who ? ` ${who}` : ""}${fields ? ` (${fields})` : ""}`;
}

/** A yes or no to all of them, in the order they were asked, each said in its own words. */
export async function answerAllHeld(businessId: number, held: RecordChange[], answer: "yes" | "no", kinds: RecordKind[]): Promise<string> {
  const texts: string[] = [];
  for (const h of [...held].reverse()) texts.push(await answerHeld(businessId, h, answer, kinds));
  return texts.join("\n\n");
}

/** A held change whose record is gone, or of a kind not on file (the desk, 10-15): said on Today in its line's place. */
export const HELD_RECORD_GONE = "The record this change was for can no longer be found.";

export async function answerHeld(businessId: number, held: RecordChange, answer: "yes" | "no", kinds: RecordKind[]): Promise<string> {
  // A YES TO A CHANGE WHOSE RECORD IS GONE IS REFUSED, AND IT STAYS HELD (the desk, 10-15): his no still closes it.
  if (answer === "yes" && !kindOfLine(kinds, held.kind)) return `${HELD_RECORD_GONE} Nothing changed.`;
  const kind = kindOfLine(kinds.filter((k) => k.apply), held.kind);
  const patch = (held.patch ?? {}) as Patch;
  const label = String((held.before as Record<string, unknown> | null)?.title ?? (held.before as Record<string, unknown> | null)?.name ?? `that ${held.kind}`);
  if (answer === "no" || !kind) {
    await update(held.id, businessId, { status: "cancelled" } as never);
    // His no is about this record too: the turn of the answer worked on it.
    const asked = kindOfLine(kinds, held.kind);
    const [was] = asked?.worked ? (await asked.read(businessId, [held.recordId]).catch((e) => optionalRead("the record of a change he said no to, to mark it worked on", e))) ?? [] : [];
    if (was) asked!.worked!(businessId, was, "asked");
    return `Left as it was: ${label}. Nothing changed.`;
  }
  // HIS YES TO A HELD CHANGE, WITH THE RECORD UNREADABLE (the desk, 10-10): softened, the read came back empty, the
  // answer was "I can't find it any more", and the held change was CANCELLED. Now it stays held and it is said.
  let row: RecordRow | undefined;
  // A held op that makes a record has no record yet: its patch is the new record's facts.
  const heldSpec = kind.ops[held.op];
  if (heldSpec?.creates || heldSpec?.noTarget) return applyNow(businessId, kind, newRow(kind, patch, heldSpec), held.op, patch, held.said ?? "", held.reason ?? undefined, held.id);
  try { [row] = await kind.read(businessId, [held.recordId]); }
  catch (e) {
    console.error(`[change_record] biz=${businessId}: the record of held change #${held.id} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return `${label} could not be read just now, so nothing changed. The change is still waiting for your yes.`;
  }
  if (!row) return `${HELD_RECORD_GONE} Nothing changed.`;
  // RE-CHECKED AT HIS YES (the owner, 10-24: "tour confirmations (time changed)"): the record as it is now against the record as it was
  // held (held.before, the whole row then). A fact this change does not set that changed meanwhile makes it stale: withdrawn (cancelled,
  // never deleted), the reason kept on its line and said, with how to redo it.
  const contracts = kind.entities.map(contractNamed).filter((c): c is NonNullable<typeof c> => !!c);
  const stale = heldDrift(held, row, labelsOf(kind), (f) => contracts.some((c) => !!c.fields[f]), (await changeZoneOf(businessId)).tz);
  if (stale) {
    await update(held.id, businessId, { status: "cancelled", reason: stale } as never);
    return stale;
  }
  return applyNow(businessId, kind, row, held.op, patch, held.said ?? "", held.reason ?? undefined, held.id);
}

/** A held change's record drifted since it was held: the first fact it does not itself set that differs now, said; null when none. Pure. */
export function heldDrift(held: { before: unknown; patch: unknown }, row: { label?: string; fields: Record<string, unknown> }, label: (field: string) => string,
  /** Its contract's own stored facts only: a value read with the record (a count, a next step) is no fact of it. */ isFact: (field: string) => boolean,
  /** His zone, for a time said in words. */ zone?: string | null): string | null {
  const then = (held.before ?? {}) as Record<string, unknown>, now = row.fields ?? {};
  const sets = new Set(Object.keys((held.patch ?? {}) as Record<string, unknown>));
  // parse-only: our own bookkeeping keys ($-marked and the record's version and time stamps), never facts
  const facts = Object.keys(then).filter((k) => !k.startsWith("$") && !sets.has(k) && !["updatedAt", "version", "createdAt"].includes(k) && k in now && isFact(k));
  // A moment said as a day and time in his zone, never as stored (rule 9). parse-only: a stored moment's own ISO form
  const isMoment = (v: unknown) => v instanceof Date || (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v));
  const said = (v: unknown) => (v == null || v === "" ? "nothing" : Array.isArray(v) ? v.join(", ")
    : isMoment(v) ? new Date(v as string).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(zone ? { timeZone: zone } : {}) }) : String(v));
  for (const k of facts) {
    if (JSON.stringify(then[k] ?? null) === JSON.stringify(now[k] ?? null)) continue;
    return `Not changed: the ${label(k)} of ${row.label ?? "that record"} changed from ${said(then[k])} to ${said(now[k])} since this was held. Say it again to redo it with what is on file now.`;
  }
  return null;
}

/** The changes that can be undone, this conversation's of the last day, newest first, by #id: nothing undone. */
async function undoChoices(businessId: number, kinds: RecordKind[]): Promise<string> {
  const db = await getDb();
  const since = new Date(Date.now() - 24 * 60 * 60_000);
  let rows: RecordChange[];
  try {
    rows = db ? await db.select().from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), gt(recordChanges.createdAt, since), sameThread()))
      .orderBy(desc(recordChanges.id)) : [];
  } catch (e) {
    console.error(`[change_record] biz=${businessId}: the changes could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("the changes from the last day");
  }
  const open = rows.filter((r) => r.status === "applied" && !r.undoesId && !r.undoneAt);
  const line = (r: RecordChange) => {
    const kind = kindOfLine(kinds, r.kind);
    const rec = (r.after ?? r.before ?? {}) as Record<string, unknown>;
    const who = String(rec.name ?? rec.title ?? rec.address ?? "").trim();
    const fields = Object.keys((r.patch ?? {}) as object).map(fieldWords).join(", ");
    return `${r.op} on ${kind?.label ?? entityChangeLabel(r.kind) ?? r.kind}${who ? ` ${who}` : ""}${fields ? ` (${fields})` : ""}, ${new Date((r.appliedAt ?? r.createdAt) as unknown as string).toISOString().slice(11, 16)} UTC`;
  };
  return whichOne({
    tool: "answer_changes", arg: "change", what: "change", done: "undone",
    candidates: open.map((r) => ({ id: r.id, line: line(r) })),
    none: "There is no change of his from the last day to undo. Say so plainly.",
  });
}

async function changeById(businessId: number, id: number): Promise<RecordChange | null> {
  const db = await getDb();
  if (!db) return null;
  const [r] = await db.select().from(recordChanges)
    .where(and(eq(recordChanges.id, id), eq(recordChanges.businessId, businessId))).limit(1);
  return (r as RecordChange | undefined) ?? null;
}

/** The Yes or No on one held change's card. A press is explicit, so no time window. */
export async function answerHeldById(businessId: number, id: number, answer: "yes" | "no", kinds: RecordKind[]): Promise<string> {
  const held = await changeById(businessId, id);
  if (!held) return "I can't find that change any more, so nothing changed.";
  if (held.status === "applied" || held.status === "undone" || held.status === STORED) return "That change already went through. Nothing more to do.";
  if (held.status === "cancelled") return "That one was already left as it was. Nothing changed.";
  return answerHeld(businessId, held, answer, kinds);
}

/**
 * "Undo that": the last change put back from its before-image. The reversal is itself a
 * logged change, so the history reads in order and nothing is rewritten.
 */
export async function undoLast(businessId: number, kinds: RecordKind[], changeId?: number): Promise<string> {
  // NO ID, NOTHING UNDONE (the audit, 10-05): "undo that" took the newest change of the day, which
  // could be an add made hours ago with other work since. The changes come back with their ids.
  if (!changeId) return undoChoices(businessId, kinds);
  const last = await changeById(businessId, changeId);
  if (!last) return "I can't find that change any more.";
  if (last.status === "undone" || last.undoneAt) return "That change is already undone. Nothing to do.";
  // A LINE MARKED AS A COPY OF A STORE'S OWN LINE (retire-legacy, 10-17; #240) puts nothing back: the store's line is the change.
  if (last.status === "duplicate") return `That line is a copy of ${String(last.reason ?? "").split("duplicate of ").join("") || "another change"} on the record of changes and puts nothing back. Nothing was changed.\n\n${forClaude(`undo the change it copies by its own number, if he asks.`)}`;
  // A HELD CHANGE HIS YES MADE THROUGH A STORE (G3.1): its number undoes the store's lines made under its key, together.
  if (last.status === STORED && isTogether(last.idempotencyKey)) {
    const db = await getDb();
    const made = db ? await db.select({ id: recordChanges.id }).from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.idempotencyKey, last.idempotencyKey), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId)))
      .orderBy(recordChanges.id).limit(1) : [];
    if (!made.length) return "That change put nothing new on file, or it is undone already. Nothing was changed.";
    return undoLast(businessId, kinds, made[0].id);
  }
  if (last.status !== "applied") return "That change never went through, so there is nothing to undo.";
  if (last.undoesId) return `That was itself an undo. Nothing was changed.\n\n${forClaude("change_record with the value he gives sets it.")}`;
  // CHANGES MADE TOGETHER ARE UNDONE TOGETHER (a list cleared, 10-06): every one still applied goes back.
  if (isTogether(last.idempotencyKey)) {
    const db = await getDb();
    const all = db ? await db.select().from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.idempotencyKey, last.idempotencyKey), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId)))
      .orderBy(recordChanges.id) : [];
    // Newest first (phase 1): a change set may change one record twice (the asking and the available day of one listing),
    // and an older change is only put back once the newer one on the same record is.
    const each = all.length ? [...(all as RecordChange[])].reverse() : [last];
    const texts: string[] = [];
    // One that cannot go back (gone since) is said; the others still go back.
    for (const one of each) texts.push(await undoOne(businessId, kinds, one).catch((e: unknown) => {
      console.error(`[change_record] biz=${businessId}: change #${one.id} could not be put back: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return `Change #${one.id} could not be put back; nothing on it changed.`;
    }));
    return texts.join("\n");
  }
  return undoOne(businessId, kinds, last);
}

async function undoOne(businessId: number, kinds: RecordKind[], last: RecordChange): Promise<string> {
  // Undoing an older change on a record that has moved again since would overwrite the
  // newer value with the one from before both.
  const db = await getDb();
  // The record's own kind and, for a kind whose stores log it now, theirs (types.ts storeKinds).
  const sameRecordKinds = Array.from(new Set([last.kind, ...(kindOfLine(kinds, last.kind)?.storeKinds ?? [])]));
  const newer = db ? await db.select({ id: recordChanges.id, patch: recordChanges.patch }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), inArray(recordChanges.kind, sameRecordKinds), eq(recordChanges.recordId, last.recordId),
      gt(recordChanges.id, last.id), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId))) : [];
  // A STORE'S LINE NAMES ITS FIELDS (G3.1): it is held back only by a newer line that moved one of the same fields (a stage
  // moved by a round since does not stop a kind change from going back). Any other line, by any newer line on the record.
  const { entityChangeLabel } = await import("../entities/store");
  const own = entityChangeLabel(last.kind) != null ? Object.keys((last.patch ?? {}) as object) : null;
  const later = own ? newer.filter((n) => Object.keys((n.patch ?? {}) as object).some((f) => own.indexOf(f) >= 0)) : newer;
  if (later.length) return `That record has changed again since, so undoing that one would overwrite the newer change. Nothing was changed.\n\n${forClaude("change_record with the value he gives sets it.")}`;
  // A CHANGE AN ENTITY'S STORE MADE (server/entities/store.ts; 10-17): put back by that store, in one transaction with its log.
  const byStore = await (await import("../entities/store")).undoEntityChange(businessId, last as never);
  if (byStore !== null) {
    // The record kind whose store logged it marks the record as this turn's work, as its own undo does (a deal: lastList.ts).
    kinds.find((k) => k.storeKinds?.includes(last.kind))?.worked?.(businessId, { id: last.recordId, label: "", fields: {} }, "changed"); // parse-only: membership in a typed list, our own keys or ids
    return byStore;
  }
  const kind = kindOfLine(kinds.filter((k) => k.apply), last.kind);
  if (!kind) return "I can't undo that one from chat.";
  const spec = kind.ops[last.op];
  if (spec?.noUndo) return "That one cannot be undone from chat (a message that went out cannot be called back). Nothing was changed.";
  const reverseOp = spec?.undo ?? last.op;
  const before = (last.before ?? {}) as Record<string, unknown>;
  // The values from before, as they were kept (typed), for the same op to put back.
  const patch: Patch = spec?.undo
    ? {}
    : Object.fromEntries(Object.keys((last.patch ?? {}) as object).map((k) => [k, before[k] ?? null]));
  const undoCtx = { turnId: `undo-${last.id}`, reason: "undo", idempotencyKey: `undo-${last.id}`, actor: "owner" as const, before };
  // AN OLDER CHANGE ON A RECORD AN ENTITY'S STORE OWNS NOW (retire-legacy, 10-17; every record is, G3.15): put back through the
  // record's own door, every write logged by its store as this change's undo; no line of this log is written for it.
  const [now] = await kind.read(businessId, [last.recordId]);
  if (!now) return `That ${kind.label} is not on file any more. Nothing was changed.`;
  const { asUndoOf } = await import("../entities/store");
  const applied = await asUndoOf(businessId, last.id, async () => {
    const a = await kind.apply!(businessId, last.recordId, reverseOp, patch, undoCtx);
    await update(last.id, businessId, { status: "undone", undoneAt: new Date() } as never);
    return a;
  });
  kind.worked?.(businessId, applied.after, "changed");
  const put = Object.keys((last.patch ?? {}) as object).map((k) => `${labelsOf(kind)(k)} back to ${show(before[k])}`);
  return put.length ? `Undone. **${applied.after.label}**: ${put.join(", ")}.${applied.note ? ` ${applied.note}` : ""}` : `Undone. **${applied.after.label}** is back.${applied.note ? ` ${applied.note}` : ""}`;
}

// ── What the model is shown ──────────────────────────────────────────────────────

/**
 * The tool, generated from the registry: every kind that can be changed, its ops, and a
 * worked example for each. A worked example is the one thing the model reliably copies,
 * so every op a kind declares comes with the sentence an owner says and the arguments
 * it becomes.
 */
/** The fields an op's patch takes, said for the model: its own list, or, for an op that creates, its contract's create form. */
function opFieldsSaid(k: RecordKind, op: string, s: OpSpec): string {
  if (s.fieldsSaid) return ` [${s.fieldsSaid}]`;
  if (s.noTarget && !s.creates) { const names = Object.keys(s.form ?? {}); return names.length ? ` [${names.join(", ")}]` : ""; }
  if (!s.creates) {
    const names = Array.from(new Set([...(s.fields ?? []), ...Object.keys(s.form ?? {})]));
    return names.length ? ` [${names.join(", ")}]` : "";
  }
  if (k.formFor) {
    const names = Object.keys(k.formFor(op, { id: 0, label: "", fields: {} }).shape);
    return names.length ? ` [the new record's facts: ${names.join(", ")}]` : "";
  }
  return "";
}

/**
 * `only`: the router's change_a_record on one kind (plan 11-03, batch A; MASTER: change_record's free-string op becomes an allowed list):
 * that kind alone, its op one of its own offered ops (or undo), so an op not on the list is refused by the form.
 */
export function changeRecordSpec(kinds: RecordKind[], only?: string) {
  const changeable = kinds.filter(changeableKind).filter((k) => only == null || k.kind === only);
  // EACH KIND'S OPS, THEIR FIELDS AND A WORKED EXAMPLE, UP FRONT (the owner's yes, 10-21, trace 3972: with them behind op describe,
  // "save their requirements" went describe, search, describe again, and nothing was saved; #48's move for change_record undone).
  const lines: string[] = [];
  for (const k of changeable) {
    const ops = Object.entries(k.ops).filter(([, s]) => !s.internal && !s.general);
    if (!ops.length) continue;
    // Each op with the fields its patch takes, by name: the record's contract's own fields (G3.13), typed.
    lines.push(`${k.kind} (${k.plural}${k.synonyms.length ? `; also: ${k.synonyms.slice(0, 4).join(", ")}` : ""}): ${ops.map(([op, s]) => `${op} = ${s.describe}${s.creates ? " (new record: no targetId)" : s.noTarget ? " (no targetId)" : ""}${opFieldsSaid(k, op, s)}`).join("; ")}.`);
    // ONE WORKED EXAMPLE PER KIND (B6, the owner's build-1030: the description was 72,385 characters, 21,471 of them examples): its first
    // op's with one; each op's fields stay listed above.
    for (const [op, s] of ops.filter(([, x]) => !!x.example).slice(0, 1)) {
      if (!s.example) continue;
      // Every change names its record by #id (G3.13); the example shows it.
      const ex = { kind: k.kind, ...(s.creates ? {} : { targetId: "#id" }), op, ...(s.example.patch ? { patch: s.example.patch } : {}) };
      lines.push(`  ${JSON.stringify(ex)}`);
    }
  }
  const description = [
    // Cost 13: what each kind can change is said once, in its own line below.
    // The job line, generated from its declaration (item 2.11, router/loopTools.ts); every line after it until the kinds' is a format's
    // only statement, kept and counted (DECISIONS 1cr, tagged 2.1, the form reshape that carries them in the form).
    toolDescription(LOOP_TOOLS.change_record),
    "An op marked \"new record\" makes one (it takes no targetId, its patch the new record's facts).",
    "targetId = the record's #id, from a tool's result; a name is never taken here: find the record first. patch = field → the new value, typed as the field is: a figure a number, a day YYYY-MM-DD, a moment YYYY-MM-DDTHH:MM with its offset, a choice from its list, the owner's words as words.",
    "\"undo that\" / \"put it back\" → {\"op\":\"undo\",\"targetId\":\"#<the change's id>\"}.",
    // The fields he adds, on every kind (doors.ts customFieldOps): said once here, never in each kind's line.
    "A NEW FACT ON ANY RECORD, IN THE SAME CALL: a fact he stated that no field listed for the op holds goes in the same patch under its own camelCase name. A field he added before takes just its value, of that field's type; a new one is {\"label\":\"<his words>\",\"type\":\"integer|number|money|date|boolean|enum|text\",\"unit\":\"<a figure's or money's unit>\",\"choices\":[\"<an enum's list>\"],\"value\":<of that type>,\"differentFrom\":\"<why its fact is none of the fields the record holds>\"} or, when its fact is one the record already holds, \"sameAs\":\"<that field's name>\" in place of differentFrom (one of the two is needed for a new one; without it that fact alone is not kept, the rest of the call is) (a money value as {\"value\":<figure>,\"basis\":<a basis>}; text only for words that are text by nature, a paragraph, a name, a description, declared with \"textByNature\":true). A figure the user states (amps, volts, a height, a count, a size) goes in the record's own field for it by its name, which query_records describe lists with the fields he added; a new text field for a figure is turned back with those fields named. It is kept on that record as a typed field of its kind, read and filtered by query_records. A LISTING OR A BUILDING keeps such facts as its other facts (extras), where the upload keeps them: send the fact under the key on file for it (answers.v_extra_keys lists the account's keys, with their unit; zoning, parking_ratio); a fact with a field of its own (a suite's or a building's electrical service is powerAmps) goes in that field, never in its other facts, a bare value in that key's unit, or {type, unit, value, sameAs: <that key>}; a key a building holds goes on the listing's building. You choose the type; null takes one off.",
    "Every kind also has: add_field = a new typed field on every record of it, before any value (no targetId) [key, label, type, unit, choices, textByNature, provenance; of, on a kind over two]; set_field = a value of a field he added on one record by targetId, on any kind (the one way on a kind with no op of its own) [key, value or clear true, provenance; label, type, unit, choices, textByNature when the field is not on file yet]. provenance is stated (he said it) or inferred (a guess: nothing is kept, he is asked).",
    "A FIGURE ON AN UPDATE IS HIS OR READ: each figure of an op update (a count, a size, an amount) is kept only when patch.stated names its field (he said it or confirmed it in his message), or when a read of this turn shows that same field with that same value; any other is not kept, and he is asked.",
    ...lines,
  ].join("\n");
  return {
    type: "function" as const,
    function: {
      name: CHANGE_RECORD,
      description,
      // Its form, made into the JSON by toolSchema.ts (G3.15).
      parameters: toolSchemaOf(z.object({
        kind: z.enum(changeable.map((k) => k.kind) as [string, ...string[]]).optional(),
        targetId: z.union([z.number(), z.string()]).optional(),
        op: (only != null && changeable[0]
          ? z.enum([...Object.entries(changeable[0].ops).filter(([, x]) => !x.internal && !x.general).map(([o]) => o), "undo"] as unknown as [string, ...string[]])
          : z.string()),
        // The fields are the kind's contract's own, listed above per op; checked by the contract, not here (an object, no string map).
        patch: z.object({}).optional(),
        reason: z.string().optional(),
      }), { strict: false }).parameters,
    },
  };
}

export type { RecordChange };
