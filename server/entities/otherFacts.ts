/**
 * ONE PLACE FOR EVERY VALUE OF A RECORD'S OTHER FACTS (#93, the owner's live test 10-22): a fact of a listing or a building that
 * no column holds is kept in the record's extras ({key: {value, unit, basis, raw, page}}, migration 0096), which is where the
 * upload pipeline puts it and where the answers' views read it (extras->'power'->>'value'). A fact said in chat went into a
 * separate added field (powerAmps beside the building's extras.power), so a search for 300 amps and up read one place and
 * missed the other. Here a fact said in chat for a record whose contract keeps other facts (defineEntity otherFacts) is kept
 * in the same extras, under the key the account already uses, typed the same way.
 *
 * WHERE IT GOES, BY THE KEY CLAUDE NAMES (rule 4: no name is matched to another; which key is the same fact is Claude's):
 *   1. the key (or the one its sameAs names) on this record's extras: there;
 *   2. else on the extras of the record this one is part of (defineEntity fieldsFrom: a listing's building): there, the one
 *      place the upload put it;
 *   3. else a key the account's records of this kind hold (an indexed `extras ? key`): on this record; else one the account
 *      keeps on buildings: on this record's building when it has one, else on this record;
 *   4. else a new key: kept on this record when the call says why it is no fact on file (differentFrom); with neither that
 *      nor sameAs it is not taken, named with the keys on file for Claude, and every other part of the call is kept (#94).
 * Writing never clears (rule 2): only the key given moves; every other key stays. The value before is kept on the record of
 * changes by the store's own line (rule 5), so undo puts it back.
 */
import { and, eq, sql, type AnyColumn } from "drizzle-orm";
import { getDb } from "../db";
import { contractNamed, RefusedWrite, storeOf } from "./store";
import type { EntityContract } from "./defineEntity";
import type { AddedValue } from "./customFields";
import { forClaude } from "../whichOne";
import { asPeriod, periodSaid } from "./datePrecision";

/** One other fact as kept in extras (uploadV2/handback.ts EXTRA's shape). */
export type OtherFact = { value: number | string | boolean | null; unit: string | null; basis: string | null; raw: string; page: number | null };
/** One other fact that moved on a record: its key, the record it is on, and what it held before and holds now. */
export type OtherMoved = { key: string; recordId: number; recordLabel: string; entity: string; before: OtherFact | null; after: OtherFact | null; /** Its name in his words. */ name?: string };

/** The fact of a contract that keeps its other facts (defineEntity otherFacts), or null for a contract without one. Pure. */
export function otherFactsOf(c: Pick<EntityContract, "otherFacts" | "facts">): string | null {
  const f = c.otherFacts;
  return f && (c.facts as Record<string, unknown>)[f] ? f : null;
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);

/** An other fact in plain words: "400 amps", "yes", "Industrial". Format only. Pure. */
export function otherFactSaid(f: OtherFact | null | undefined): string {
  if (!f || f.value === null || f.value === undefined) return f?.raw && f.raw !== "Not stated" ? f.raw : "nothing";
  if (typeof f.value === "boolean") return f.value ? "yes" : "no";
  if (typeof f.value === "number") {
    const unit = f.unit && f.unit !== "count" ? ` ${f.unit.split("_").join(" ")}` : "";
    return `${f.value.toLocaleString("en-US")}${unit}${f.basis ? ` ${f.basis}` : ""}`;
  }
  // A day or a month in our own typed form is said as he reads it (FIX3; rule 9): "Feb 15, 2029", "February 2029", never "2029-02".
  // parse-only: our own typed day and month forms
  const p = /^\d{4}-\d{2}(-\d{2})?$/.test(f.value) ? asPeriod(f.value) : null;
  if (p) return p.precision === "day" ? new Date(`${p.day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : periodSaid(p.day, p.precision);
  return `${f.value}${f.unit ? ` ${f.unit}` : ""}${f.basis ? ` ${f.basis}` : ""}`;
}

/** Two other facts hold the same: value, unit and basis (the raw and the page are how it was read, not what it holds). Pure. */
export function sameOtherFact(a: OtherFact | null | undefined, b: OtherFact | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.value === b.value && (a.unit ?? null) === (b.unit ?? null) && (a.basis ?? null) === (b.basis ?? null);
}

/** A key as words for his screen ("parking_ratio" is "parking ratio", "powerAmps" is "power amps"). Format only. Pure. */
// parse-only: our own key shown as words
export const otherKeyWords = (key: string): string => key.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();

/** The value Claude gave, as an other fact: its figure, unit and basis from the declaration or the key on file. Pure. */
function entryOf(a: AddedValue, onFile: OtherFact | null): OtherFact | { why: string } {
  const v = a.value;
  const def = a.def;
  const unit = def?.unit ?? onFile?.unit ?? null;
  if (isMap(v)) {
    // A money value: {value, basis}.
    if (typeof v.value !== "number") return { why: "a money value is {\"value\":<figure>,\"basis\":<its basis>}" };
    const basis = typeof v.basis === "string" && v.basis.trim() ? v.basis.trim() : onFile?.basis ?? null;
    const f: OtherFact = { value: v.value, unit, basis, raw: "", page: null };
    return { ...f, raw: otherFactSaid(f) };
  }
  if (typeof v !== "number" && typeof v !== "string" && typeof v !== "boolean") return { why: "a value is a figure, words, yes or no, or a day" };
  if (def && (def.type === "integer" || def.type === "number") && typeof v !== "number") return { why: `a ${def.type} is a figure` };
  if (def && def.type === "boolean" && typeof v !== "boolean") return { why: "yes or no is true or false" };
  const f: OtherFact = { value: v, unit: typeof v === "number" ? unit : null, basis: null, raw: "", page: null };
  // The value as he said it, in words (the figure and its unit): what the record now says of it.
  return { ...f, raw: otherFactSaid(f) };
}

/** The extras of one record, read; {} when it holds none. */
function extrasOn(c: EntityContract, facts: Record<string, unknown>): Record<string, OtherFact> {
  const f = otherFactsOf(c);
  const v = f ? facts[f] : null;
  return isMap(v) ? (v as Record<string, OtherFact>) : {};
}

/** Whether any record of the business of this contract holds the key in its extras: one indexed read (the GIN index, 0098). */
async function keyOnFile(c: EntityContract, businessId: number, key: string): Promise<boolean> {
  const f = otherFactsOf(c);
  if (!f) return false;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const col = (c.facts as Record<string, { column: AnyColumn }>)[f].column;
  const rows = await db.select({ one: sql<number>`1` }).from(c.table as never)
    .where(and(eq(c.tenantColumn as AnyColumn, businessId), sql`${col} ? ${key}`)).limit(1);
  return rows.length > 0;
}

/**
 * THE FACTS HE ADDS ON A RECORD WHOSE CONTRACT KEEPS OTHER FACTS, KEPT IN EXTRAS (see the head of this file). One write per
 * record moved, through its own contract's store (a domain write: extras is the pipeline's column on a building's form), in
 * the call's change set. Returns what moved, and what was not taken with why and the keys on file, for Claude.
 */
export async function keepOtherFacts(c: EntityContract, businessId: number, recordId: number, added: Record<string, AddedValue>, ctx: { reason: string },
  clears: string[] = []): Promise<{ moved: OtherMoved[]; said: string[]; notTakenWords: string }> {
  const own = await storeOf(c).get(businessId, recordId);
  if (!own) return { moved: [], said: [], notTakenWords: `That ${c.label} is not on file, so its other facts were not kept.` };
  const parentC = c.fieldsFrom ? contractNamed(c.fieldsFrom.entity) ?? null : null;
  const parentId = c.fieldsFrom ? own.facts[c.fieldsFrom.fact] : null;
  const parent = parentC && typeof parentId === "number" && otherFactsOf(parentC) ? await storeOf(parentC).get(businessId, parentId) : null;
  const ownX = extrasOn(c, own.facts);
  const parentX = parent && parentC ? extrasOn(parentC, parent.facts) : {};
  // Each record's extras as they will be written: only the keys given move.
  const writes = new Map<string, { c: EntityContract; id: number; label: string; extras: Record<string, OtherFact>; moved: OtherMoved[] }>();
  const at = (on: "own" | "parent") => {
    const k = on === "own" ? `own` : `parent`;
    if (!writes.has(k)) writes.set(k, on === "own"
      ? { c, id: own.id, label: own.label, extras: { ...ownX }, moved: [] }
      : { c: parentC!, id: parent!.id, label: parent!.label, extras: { ...parentX }, moved: [] });
    return writes.get(k)!;
  };
  const notTaken: Array<{ key: string; why: string }> = [];
  // Its own facts named by an other fact's key (defineEntity otherFactsAs): written to the fact, on this record.
  const asFacts: Record<string, unknown> = {};
  const asMoved: OtherMoved[] = [];
  for (const [key, a] of Object.entries(added)) {
    // The key Claude says its fact is (sameAs), else its own name.
    const target = a.def?.sameAs?.trim() || key;
    const asFact = c.otherFactsAs?.[target];
    if (asFact && (c.facts as Record<string, unknown>)[asFact]) {
      const f = (c.facts as Record<string, { unit?: string; label?: string }>)[asFact];
      const v = isMap(a.value) ? a.value.value : a.value;
      if (a.def?.unit && f.unit && a.def.unit !== f.unit) { notTaken.push({ key, why: `${f.label ?? asFact} is kept in ${f.unit}, and the value was given in ${a.def.unit}` }); continue; }
      if (typeof v !== "number") { notTaken.push({ key, why: `${f.label ?? asFact} is a figure in ${f.unit ? f.unit : "a unit not on file" /* Rule 4 */}` }); continue; }
      asFacts[asFact] = v;
      asMoved.push({ key: asFact, recordId: own.id, recordLabel: own.label, entity: c.name, before: null, after: { value: v, unit: f.unit ?? null, basis: null, raw: "", page: null } });
      continue;
    }
    let place: "own" | "parent" | null = null;
    if (target in ownX) place = "own";
    else if (parent && target in parentX) place = "parent";
    else if (await keyOnFile(c, businessId, target)) place = "own";
    else if (parentC && (await keyOnFile(parentC, businessId, target))) place = parent ? "parent" : "own";
    else if (a.def?.sameAs) { notTaken.push({ key, why: `"${a.def.sameAs}" is no other fact on file on a ${c.label} or its ${c.fieldsFrom?.label ?? "record"}` }); continue; }
    else if (a.def?.differentFrom) place = "own";
    else {
      notTaken.push({ key, why: a.def ? "a new other fact says which fact on file it is (sameAs, that key) or why it is none of them (differentFrom)" : `no other fact ${key} is on file, and no type was given for it` });
      continue;
    }
    const w = at(place);
    const before = w.extras[target] ?? null;
    if (a.value === null) {
      // Taken off only on his word (rule 2): kept as none with its raw, the value before on the record of changes.
      if (clears.indexOf(key) < 0 || !before) continue;
      const after: OtherFact = { value: null, unit: before.unit, basis: before.basis, raw: "Not stated", page: null };
      w.extras[target] = after;
      w.moved.push({ key: target, recordId: w.id, recordLabel: w.label, entity: w.c.name, before, after });
      continue;
    }
    const entry = entryOf(a, before);
    if ("why" in entry) { notTaken.push({ key, why: entry.why }); continue; }
    if (sameOtherFact(before, entry)) continue;
    w.extras[target] = entry;
    w.moved.push({ key: target, recordId: w.id, recordLabel: w.label, entity: w.c.name, before, after: entry });
  }
  const moved: OtherMoved[] = [];
  if (Object.keys(asFacts).length) {
    const done = await storeOf(c).update(businessId, own.id, asFacts, { said: ctx.reason, op: "update" });
    if (!done.ok) throw new RefusedWrite(done.refused);
    for (const m of asMoved) if (done.changed.indexOf(m.key) >= 0) moved.push({ ...m, before: own.facts[m.key] == null ? null : { value: own.facts[m.key] as number, unit: m.after!.unit, basis: null, raw: "", page: null } });
  }
  for (const w of Array.from(writes.values())) {
    if (!w.moved.length) continue;
    const f = otherFactsOf(w.c)!;
    const done = await storeOf(w.c).update(businessId, w.id, { [f]: w.extras }, { said: ctx.reason, op: "update", domain: true });
    if (!done.ok) throw new RefusedWrite(done.refused);
    moved.push(...w.moved);
  }
  const nameOf = (m: OtherMoved) => (m.entity === c.name && (c.facts as Record<string, unknown>)[m.key] ? c.fieldLabel(m.key) : otherKeyWords(m.key));
  const said = moved.map((m) => `${nameOf(m)} ${otherFactSaid(m.after)}${m.entity !== c.name ? ` (kept on ${c.fieldsFrom?.label ?? "the record it is part of"}, ${m.recordLabel})` : ""}`);
  let notTakenWords = "";
  if (notTaken.length) {
    const keys = (x: Record<string, OtherFact>) => Object.entries(x).map(([k, v]) => `${k} (${otherFactSaid(v)})`).join(", ") || "none";
    notTakenWords = `Not kept, because it was not given in a form it takes: ${notTaken.map((n) => otherKeyWords(n.key)).join(", ")}; everything else was.\n\n${forClaude(`${notTaken.map((n) => `custom.${n.key}: ${n.why}`).join(" | ")}. The other facts on file on this ${c.label}: ${keys(ownX)}${parent ? `; on ${c.fieldsFrom?.label ?? "the record it is part of"} (${parent.label}): ${keys(parentX)}` : ""}; every key the account uses is in answers.v_extra_keys (query_sql). Send it again under the key on file that holds this fact (or with "sameAs": that key), or as a new one with "differentFrom".`)}`;
  }
  return { moved: moved.map((m) => ({ ...m, name: nameOf(m) })), said, notTakenWords };
}
