/**
 * ONE STORE PER ENTITY (entity contracts, 10-17; ENTITY-CONTRACT-DESIGN.md 2.3).
 *
 * create, update, get and find for any contract, each write:
 *  - checked against the contract first (the generated form, then the record's own rules): an invalid value is refused,
 *    named in his words, before anything is written;
 *  - scoped to the business (the tenant column in every condition, and the database's own wall when it is on: getDb()
 *    is the scoped handle inside a request), so an id of another business is "not on file" and nothing moves;
 *  - written in ONE transaction with its line on the record of changes (recordChanges), so a change is either written
 *    and logged or neither; "undo change #N" puts it back through `undoEntityChange` (records/change.ts asks it).
 *
 * The workflow tools keep their own domain steps (a pipeline, a held yes); what they write of an entity's facts goes
 * through here. A read that fails throws: it is never "none" (notRead.ts).
 */
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { inList } from "../inList";
import { recordChanges, vocabularyWords } from "../../drizzle/schema";
import { getDb } from "../db";
import { threadColumn } from "../_core/threadScope";
import { loginColumn } from "../_core/loginScope";
import { actorColumn } from "../_core/actorScope";
import { afterCommit, currentTransaction, inOneTransaction, outsideTransaction } from "../tenant";
import { notDone } from "../_core/notDone";

/** The change kinds a held item can be drafted from (heldBasis.ts MATTERS, a letter's terms): a change of one re-checks the waiting items. */
const RECHECK_KINDS = new Set(["customer", "appointment_facts", "terms_round_facts", "terms_round_change"]);
import { getTableColumns, type AnyColumn } from "drizzle-orm";
import { AsyncLocalStorage } from "node:async_hooks";
import { inWriteDay, withWriteDay } from "./datePrecision";
import { randomUUID } from "node:crypto";
import { keyOn, NOT_STATED_FILTER, type EntityContract, type FieldDef, type HeldFact, type Projection, type SearchTarget } from "./defineEntity";
import { forClaude } from "../whichOne";
import { currentToolCall, currentToolCallId } from "../_core/toolCallScope";
import { sameValue } from "../../shared/sameValue";
import {
  checkCustom, checkCustomFilter, currentValueId, customFilterSql, customOf, withParentFields, fieldById, fieldSaid, fieldsOf, FIELD_DEF_FORM, insertDef, retireDef, sameDef, writeValues, writeValuesMany,
  valueSaid as customValueSaid, CUSTOM_DEF_KIND, CUSTOM_VALUE_KIND, type CustomChange, type CustomDef, type CustomValue, type PreparedValue,
} from "./customFields";

export type StoreCtx = {
  /** His sentence that asked for it, kept with the change. */
  said?: string;
  /** The op the change is logged as ("update" by default; "open" from the deal's open op, "fix" from a building's correction). */
  op?: string;
  /**
   * The caller's transaction (the listing slice, 10-17): the write and its change line go inside it, and fail with it.
   * Absent, the transaction the work already joined (tenant.ts inOneTransaction), else one of the store's own.
   */
  tx?: Db;
  /** Columns a new record keeps that are no fact of its contract (who it is assigned to, where it came from). Create only. */
  columns?: Record<string, unknown>;
  /** The key the change is logged under; inside a change set (inChangeSet), the set's key. */
  idempotencyKey?: string;
  /**
   * THE VERSION THE CALLER READ (tenancies, G3.2; the g11 guard kept in the store): on a contract with a version column, the
   * write is made only when the record still has this version, under its row lock; another write since is refused as
   * `stale` and nothing is written. Every write that changes a record of such a contract raises its version.
   */
  expectVersion?: number;
  /**
   * What a domain operation's own undo needs beside the facts (the reminders a lease read made or moved): kept on the
   * change line's `before` under `$undo`, never a fact, never said. Read back only by that operation's registered undo.
   */
  undoState?: Record<string, unknown>;
  /**
   * CREATE ONLY: a record whose unique key is already on file is left as it is and nothing is written (a person already on
   * a deal in that role; G3.1). The result is `exists`, never a failed transaction: inside a caller's transaction a clash
   * would abort all of its work.
   */
  ifAbsent?: boolean;
  /**
   * WHAT THE RECORD MUST BE FOR THIS WRITE (campaigns and held messages, G3.7): asked of the record as it is, under its row
   * lock, before anything is written: the words of a refusal, or null. A held message is marked sent only while it is still
   * held, a campaign's words change only while it has not gone, so two writes at the same moment never both pass. A refused
   * write writes nothing and comes back `unmet`.
   */
  onlyIf?: (current: Projection) => string | null;
};

/**
 * WHAT AN UPDATE MAY CARRY BESIDE THE FACTS (retire-legacy, 10-17): the record's own bookkeeping columns that are no fact
 * of its contract (a deal's notes, its stage list, when it closed, who has it; a building's import reference and whether
 * he manages it), written in the same statement and the same transaction as the facts, never on the record of changes
 * (they are no fact he states). `domain`: the write of a domain operation (a stage, a kind, an archive): it may write the
 * facts the update form forbids, because it is the door each of them names, and the record may enter or leave the
 * entity's scope with it (a deal whose kind becomes a listing's).
 */
export type UpdateCtx = StoreCtx & { columns?: Record<string, unknown>; domain?: boolean;
  /**
   * THE FACTS THIS WRITE TAKES OFF: a fact, or a field he added (its key), is
   * taken off only when the write names it here. A null for a fact not named is no value stated, and the value on file
   * stays: a caller that rebuilds a record and has nothing for a fact never clears it. Named by the fact's name, or by its
   * column's key on a write given as columns (store.write). A value taken off is kept on its line of the record of changes
   * (its `before`), and a field he added keeps its old value row (marked not current): never deleted.
   */
  clear?: readonly string[] };

export { nullsStated } from "./stated";

/**
 * A FACT NOT WRITTEN OVER WHAT IS ON FILE (entity program phase 1, 10-17): a record found by its identity (a building by
 * its address) keeps a value it already has when the call gives another; that value is handed back to be asked, never
 * written over in silence. An update he asked for is the way to change it.
 */
export type NotWrittenOver = { entity: string; recordLabel: string; recordId: number; field: string; label: string; stored: unknown; given: unknown };

export type Written =
  | { ok: true; id: number; before: Projection | null; after: Projection; changed: string[]; changeId: number | null;
      /** create: the same key was applied before; this is the record it made, and nothing was written now. */ repeated?: true;
      /** The stored row as written. */ row?: Record<string, unknown>;
      /** upsert: true when the record was made, false when one by the same identity was found. */ created?: boolean;
      /** upsert: the facts given that differ from a value on file, not written (NotWrittenOver). */ notWrittenOver?: NotWrittenOver[];
      /** The fields he added that moved on this write (G3.12, customFields.ts), each with its own line on the record of changes. */ customChanged?: CustomChange[];
      /** upsert: the record found had been taken off, and is put back (G3.14b). */ restored?: boolean }
  /** missing: the record is not on file; exists: a create with ifAbsent found it on file already; stale: another write came
   *  since the version the caller read (StoreCtx.expectVersion). clash: another record of the business already has the value
   *  a unique rule keeps to one (a contact's email or number). Typed, so a caller never reads the words. */
  | { ok: false; refused: string; missing?: true; stale?: true; exists?: true; clash?: true; /** StoreCtx.onlyIf refused it: the record is not as the write needs. */ unmet?: true };

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function dbOrThrow(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

/**
 * A FILTER IN HIS WORDS: the label of the fact or part it searches, with "at least" / "at most" for a range and
 * "unit" / "basis" for a money range's own parts; never its name in code. Pure.
 */
function filterLabel(c: EntityContract, name: string): string {
  if (name === "custom") return "the fields you added";
  if (name === NOT_STATED_FILTER) return "not stated";
  const t = c.searchTargets.find((x) => x.names.indexOf(name) >= 0);
  if (!t) return c.fieldLabel(name);
  const label = t.label || c.facts[t.fact]?.label || c.label;
  if (name === `${t.base}Min` || name === `${t.base}ValueMin`) return `at least this ${label}`;
  if (name === `${t.base}Max` || name === `${t.base}ValueMax`) return `at most this ${label}`;
  if (name === `${t.base}Overlaps`) return `${label} range`;
  if (name === `${t.base}Unit`) return `${label} unit`;
  if (name === `${t.base}Basis`) return `${label} basis`;
  return label;
}

/**
 * A REFUSED FORM, EACH FIELD BY ITS LABEL, with what it takes. A write's refusal says nothing was
 * changed; a search's says nothing was searched. Names the contract has no label for (a field it does not have) are said to
 * Claude only. Pure.
 */
function refusedWords(contract: EntityContract, issues: Array<{ path?: PropertyKey[]; message?: string; code?: string; keys?: string[] }>, of: "write" | "search" = "write"): string {
  const unknown: string[] = [];
  const parts = issues.flatMap((i) => {
    if (i.code === "unrecognized_keys" && i.keys?.length) { unknown.push(...i.keys); return [`something given is not ${of === "search" ? "a way to search" : "a fact of"} a ${contract.label}`]; }
    const field = String(i.path?.[0] ?? "");
    const label = !field ? contract.label : of === "search" ? filterLabel(contract, field) : contract.fieldLabel(field);
    return [`${label}: ${i.message ?? "not of its type"}`];
  });
  const lead = of === "search" ? "Nothing was searched" : "Nothing was changed";
  return `${lead}: ${parts.join("; ")}.${unknown.length ? `\n\n${forClaude(`${unknown.join(", ")} ${unknown.length === 1 ? "is" : "are"} not on the ${contract.label}'s ${of === "search" ? "search" : "form"}; call again without ${unknown.length === 1 ? "it" : "them"}.`)}` : ""}`;
}

/** Postgres refused a second row with the same unique key. */
function isUniqueClash(e: unknown): boolean {
  const code = (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}

/**
 * The work in the caller's transaction, or the one the work joined, or a transaction of its own. `inCaller` says which:
 * inside a caller's transaction a failed statement has aborted it, so the error is never turned into words here (the
 * caller's work would carry on in a transaction that can only roll back); it is thrown to the caller.
 */
async function inTransaction<T>(ctx: StoreCtx, work: (tx: Db, inCaller: boolean) => Promise<T>): Promise<T> {
  const joined = ctx.tx ?? (currentTransaction() as Db | undefined);
  if (joined) return work(joined, true);
  const db = await dbOrThrow();
  return db.transaction((tx) => work(tx as unknown as Db, false));
}

/**
 * THE SEARCH FORM AS SQL CONDITIONS (the listing slice, 10-17; search from types, 10-17): each filter of a contract's search
 * form (defineEntity.ts SearchTarget) a condition on its own column, or on its own path in an object column with its typed
 * cast: a range a >= / <= (inclusive), a list of choices an IN in the column's own spelling, one value an =. A money range
 * is compared in the unit (and basis) given with it, never across units (trace 3825). A count of one kind in an object
 * fact's part is the sum of that kind's counts, in SQL; a list of figures is met by one of them in the range. With
 * `orMissing`, a record with no value for a filtered fact or part is kept (the condition is "or none"; for a money range
 * also "or in another unit"), so the caller can name it as having none instead of dropping it unseen. A filter the form
 * does not have is refused, in his words. Pure.
 */
export function searchWhere(c: EntityContract, filter: Record<string, unknown>, opts: { orMissing?: boolean } = {}): { conds: SQL[]; given: string[]; scope?: SQL } | { refused: string } {
  const parsed = c.searchSchema.safeParse(filter);
  if (!parsed.success) return { refused: refusedWords(c, parsed.error.issues as never, "search") };
  const data = parsed.data as Record<string, unknown>;
  const has = (n: string) => data[n] !== undefined;
  const conds: SQL[] = [];
  const given: string[] = [];
  for (const t of c.searchTargets) {
    if (!t.names.some(has)) continue;
    // A fact read through its source (defineEntity follows, RC1) is compared as its source holds it, never as the column written then.
    const f = (c.followed?.[t.fact] ? { ...c.facts[t.fact], column: c.followed[t.fact] } : c.facts[t.fact]) as (typeof c.facts)[string];
    const lo = `${t.base}Min`, hi = `${t.base}Max`;
    let cond: SQL | undefined;
    let missing: SQL | undefined;
    if (t.how === "money" && f.kind === "money") {
      const key = t.fact;
      const vlo = `${key}ValueMin`, vhi = `${key}ValueMax`, u = `${key}Unit`, b = `${key}Basis`;
      const ranged = has(vlo) || has(vhi);
      if (ranged && !has(u)) return { refused: `Nothing was searched: a range of ${f.label} needs its unit; a figure is never compared in another unit.\n\n${forClaude(`pass ${u} (${f.units.join(", ")}) with the range.`)}` };
      const cols = f.columns;
      const parts: SQL[] = [];
      if (has(u)) parts.push(eq(cols.unit, data[u] as never));
      if (has(b) && cols.basis) parts.push(eq(cols.basis, data[b] as never));
      if (has(vlo)) parts.push(gte(cols.value, data[vlo] as never));
      if (has(vhi)) parts.push(lte(cols.value, data[vhi] as never));
      cond = and(...parts);
      missing = or(isNull(cols.value), isNull(cols.unit), ...(ranged ? [ne(cols.unit, data[u] as never)] : []), ...(has(b) && cols.basis ? [isNull(cols.basis)] : []));
    } else if (t.how === "overlaps" && t.ends) {
      // A RANGE OF TWO FACTS (EntitySpec.ranges) that meets the one asked: its largest at least the lowest asked and its
      // smallest at most the highest asked, a blank end open (no largest: from its smallest up). Neither end: none on file.
      const { from, to } = data[t.base + "Overlaps"] as { from?: number; to?: number };
      const loCol = (c.facts[t.ends.min] as { column: AnyColumn }).column, hiCol = (c.facts[t.ends.max] as { column: AnyColumn }).column;
      const parts: SQL[] = [or(isNotNull(loCol), isNotNull(hiCol)) as SQL];
      if (from != null) parts.push(or(isNull(hiCol), gte(hiCol, from as never)) as SQL);
      if (to != null) parts.push(or(isNull(loCol), lte(loCol, to as never)) as SQL);
      cond = and(...parts);
      missing = and(isNull(loCol), isNull(hiCol));
    // parse-only: a field name looked up in the contract's identity list (machine data), no word of his
    } else if ((t.how === "anyText" || t.how === "containsText") && f.kind === "text" && (c.identity ?? []).includes(t.fact)) {
      // A FACT THAT NAMES THE RECORD (its contract's identity, item 2.8): any of the values given, each equal to the stored value,
      // whole and exactly; no case, spacing or part is read (resolver.ts compares a name the same way).
      const col = f.column as AnyColumn;
      cond = inArray(col, (data[t.base] as string[]) as never[]);
      missing = sql`coalesce(btrim(${col}), '') = ''`;
    } else if (t.how === "anyText" && f.kind === "text") {
      // A text fact that names something (a town, a ZIP): any of the values given, each compared whole, case and runs of
      // spaces aside, in SQL. Never a match inside the words: the model names the values.
      // parse-only: case and spacing of a value the model typed, against the column's own spelling
      const one = (x: string) => x.replace(/\s+/g, " ").trim().toLowerCase();
      const col = f.column as AnyColumn;
      cond = sql`regexp_replace(lower(btrim(${col})), '\\s+', ' ', 'g') in (${sql.join((data[t.base] as string[]).map((x) => sql`${one(x)}`), sql`, `)})`;
      missing = sql`coalesce(btrim(${col}), '') = ''`;
    } else if (t.how === "containsText" && f.kind === "text") {
      // A text fact that names something, found by a part the model passed:
      // any of the values inside the column's own value, case and runs of spaces aside.
      // parse-only: case and spacing of a value the model typed, against the column's own spelling
      const one = (x: string) => x.replace(/\s+/g, " ").trim().toLowerCase();
      const col = f.column as AnyColumn;
      const value = sql`regexp_replace(lower(btrim(${col})), '\\s+', ' ', 'g')`;
      cond = or(...(data[t.base] as string[]).map((x) => sql`position(${one(x)} in ${value}) > 0`)) as SQL;
      missing = sql`coalesce(btrim(${col}), '') = ''`;
    } else if (!t.path.length && f.kind !== "object" && f.kind !== "list") {
      // A fact in its own column.
      const col = (f as { column: AnyColumn }).column;
      if (t.how === "range") {
        const parts: SQL[] = [];
        // A moment is compared as the column's own Date (its ISO text is what the form takes), as toColumns writes it.
        const bound = (v: unknown) => (f.kind === "datetime" && typeof v === "string" ? new Date(v) : v);
        if (has(lo)) parts.push(gte(col, bound(data[lo]) as never));
        if (has(hi)) parts.push(lte(col, bound(data[hi]) as never));
        cond = and(...parts);
      } else {
        const v = data[t.base];
        cond = Array.isArray(v) ? inList(col, v.map((x) => (f.kind === "enum" && f.storedAs?.[String(x)]) || x) as never) : eq(col, v as never);
      }
      missing = isNull(col);
    } else {
      // A typed part of an object column, on its own path, cast to its type.
      const col = (f as { column: AnyColumn }).column;
      const at = partSql(col, t.path);
      if (t.how === "counts") {
        // A count of one kind (a listing's dock-high doors): the sum of that kind's counts in the part.
        const parts: SQL[] = [];
        let byKind = false;
        for (const [n, op] of [[lo, ">="], [hi, "<="]] as const) {
          if (!has(n)) continue;
          const { kind, count } = data[n] as { kind?: string; count: number };
          if (kind != null) byKind = true;
          parts.push(sql`${countOfKindSql(at, kind ?? null)} ${sql.raw(op)} ${count}`);
        }
        cond = and(...parts);
        missing = sql`not ${countsOnFileSql(at, byKind)}`;
      } else if (t.how === "range") {
        const n = typedSql(at, "number");
        const parts: SQL[] = [];
        if (has(lo)) parts.push(sql`${n} >= ${data[lo]}`);
        if (has(hi)) parts.push(sql`${n} <= ${data[hi]}`);
        cond = and(...parts);
        missing = sql`${n} is null`;
      } else if (t.how === "in") {
        const v = typedSql(at, "string");
        cond = sql`${v} in (${sql.join((data[t.base] as unknown[]).map((x) => sql`${x}`), sql`, `)})`;
        missing = sql`${v} is null`;
      } else if (t.how === "eq") {
        const v = typedSql(at, "boolean");
        cond = sql`${v} = ${data[t.base]}`;
        missing = sql`${v} is null`;
      } else if (!t.path.length && (col as unknown as { columnType?: string }).columnType === "PgArray") {
        // A list kept in a Postgres array (listings.spaceUseKinds, G3.14b), met by one of its items: its own array's items,
        // never read as jsonb (Phase 5, 10-18: the jsonb read of an array column failed the search with an error).
        const v = sql`e`;
        const parts: SQL[] = [];
        if (t.how === "anyRange") {
          if (has(lo)) parts.push(sql`${v} >= ${data[lo]}`);
          if (has(hi)) parts.push(sql`${v} <= ${data[hi]}`);
        } else parts.push(sql`${v} in (${sql.join((data[t.base] as unknown[]).map((x) => sql`${x}`), sql`, `)})`);
        cond = sql`exists (select 1 from unnest(${col}) e where ${and(...parts)})`;
        missing = sql`coalesce(cardinality(${col}), 0) = 0`;
      } else {
        // A list of figures or of choices: met by one of its items.
        const items = sql`jsonb_array_elements(case when jsonb_typeof(${at}) = 'array' then ${at} else '[]'::jsonb end)`;
        const type = t.how === "anyRange" ? "number" : "string";
        const v = typedSql(sql`e`, type);
        const parts: SQL[] = [sql`jsonb_typeof(e) = ${type}`];
        if (t.how === "anyRange") {
          if (has(lo)) parts.push(sql`${v} >= ${data[lo]}`);
          if (has(hi)) parts.push(sql`${v} <= ${data[hi]}`);
        } else parts.push(sql`${v} in (${sql.join((data[t.base] as unknown[]).map((x) => sql`${x}`), sql`, `)})`);
        cond = sql`exists (select 1 from ${items} e where ${and(...parts)})`;
        missing = sql`not exists (select 1 from ${items} e where jsonb_typeof(e) = ${type})`;
      }
    }
    for (const n of t.names) if (has(n)) given.push(n);
    if (cond) conds.push(opts.orMissing && missing ? or(cond, missing) as SQL : cond);
  }
  // THE FIELDS HE ADDED (G3.12): the one `custom` filter every search shape has, each entry on its typed column, in the
  // same query. A record with no value of a field is not kept (it is not named as having none: see the G3.12 report). It
  // is no fact of the contract, so it is not in `given` and never narrows a search to this entity's rows (a search of
  // listings and other deals in one query keeps both).
  // VALUE NOT STATED (defineEntity.ts NOT_STATED_FILTER): each fact listed with no value on its own column (a money fact's
  // figure; words with none but spaces; a list with no item). A search by a fact, so a search of this entity's records.
  if (Array.isArray(data[NOT_STATED_FILTER])) {
    for (const k of data[NOT_STATED_FILTER] as string[]) {
      const f = c.facts[k];
      const col = (f.kind === "money" ? f.columns.value : (f as { column: AnyColumn }).column) as AnyColumn;
      const ct = (col as unknown as { columnType?: string }).columnType;
      conds.push(f.kind === "text" || f.kind === "words" ? sql`coalesce(btrim(${col}), '') = ''`
        : ct === "PgArray" ? sql`coalesce(cardinality(${col}), 0) = 0`
        : f.kind === "list" ? sql`(${col} is null or (jsonb_typeof(${col}) = 'array' and jsonb_array_length(${col}) = 0))`
        : isNull(col));
    }
    given.push(NOT_STATED_FILTER);
  }
  // His fields searched on the record, else on the record it is part of (its building, N1: defineEntity fieldsFrom).
  const from = c.fieldsFrom ? { entity: c.fieldsFrom.entity, column: (c.facts[c.fieldsFrom.fact] as unknown as { column: AnyColumn }).column } : undefined;
  if (Array.isArray(data.custom) && data.custom.length) conds.push(...customFilterSql(c.name, c.idColumn as AnyColumn, c.tenantColumn as AnyColumn, data.custom as never, from));
  // A SEARCH BY AN ENTITY'S FACTS IS A SEARCH OF THAT ENTITY'S RECORDS (phase 1, 10-17): its own rows of its table (a
  // listing's are the deals of a listing kind), handed to the caller as one more condition for the same query.
  const scope = given.length ? c.where?.() : undefined;
  return { conds, given, ...(scope ? { scope } : {}) };
}

/** A part of an object column by its path ('{power,amps}'); the column itself for the whole. */
const partSql = (col: AnyColumn, path: string[]): SQL => (path.length ? sql`(${col} #> ${`{${path.join(",")}}`}::text[])` : sql`${col}`);
/** A jsonb value as its type, or null when it is not of that type (a value kept before the part was typed is no figure). */
const typedSql = (v: SQL, type: "number" | "string" | "boolean"): SQL => {
  const cast = type === "number" ? sql.raw("numeric") : type === "boolean" ? sql.raw("boolean") : sql.raw("text");
  return sql`(case when jsonb_typeof(${v}) = ${type} then (${v} #>> '{}')::${cast} end)`;
};
/** A count of a kind's entries: a list of {count, kind}, or one, as a list; an empty list when it is neither. */
const entriesSql = (at: SQL) => sql`(case jsonb_typeof(${at}) when 'array' then ${at} when 'object' then jsonb_build_array(${at}) else '[]'::jsonb end)`;
/** The sum of one kind's counts (of every kind when none is named), 0 when it has none of the kind. */
const countOfKindSql = (at: SQL, kind: string | null) =>
  sql`(select coalesce(sum(case when jsonb_typeof(e -> 'count') = 'number' then (e ->> 'count')::numeric end), 0) from jsonb_array_elements(${entriesSql(at)}) e${kind != null ? sql` where e ->> 'kind' = ${kind}` : sql``})`;
/** Whether the counts are on file: at least one entry, and, when a kind is asked, every entry with its kind (a count with no kind is no count of a kind). */
const countsOnFileSql = (at: SQL, byKind: boolean) =>
  byKind
    ? sql`(jsonb_array_length(${entriesSql(at)}) > 0 and not exists (select 1 from jsonb_array_elements(${entriesSql(at)}) e where e ->> 'kind' is null))`
    : sql`(jsonb_array_length(${entriesSql(at)}) > 0)`;

/** A count of a kind's entries as read: a list, or one entry as a list of one. Pure. */
const entriesOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v && typeof v === "object" ? [v] : []);
/**
 * The same as the SQL, on a part already read, for saying which records have none (countsOnFileSql). Pure.
 */
function countsOnFile(part: unknown, byKind = true): boolean {
  const list = entriesOf(part);
  return list.length > 0 && (!byKind || list.every((e) => e && typeof e === "object" && (e as { kind?: unknown }).kind != null));
}


/** A typed part of a fact's value already read, by its path; the value itself for []. Pure. */
export function valueAt(v: unknown, path: string[]): unknown {
  let cur = v;
  for (const p of path) cur = cur && typeof cur === "object" && !Array.isArray(cur) ? (cur as Record<string, unknown>)[p] : undefined;
  return cur ?? null;
}


/** One thing a search filtered by: its contract, its fact and part (the target), and the filter's values (by filter name). */
export type Searched = { contract: EntityContract; fact: string; target: SearchTarget; data: Record<string, unknown> };

/** What a search filtered by (searchWhere's `given`), each once, in the contract's order, with the values given. Pure. */
export function searchedFacts(c: EntityContract, filter: Record<string, unknown>, given: string[]): Searched[] {
  return c.searchTargets
    .filter((t) => t.names.some((k) => given.indexOf(k) >= 0))
    .map((t) => ({ contract: c, fact: t.fact, target: t, data: Object.fromEntries(t.names.filter((k) => filter[k] !== undefined).map((k) => [k, filter[k]])) }));
}

/**
 * WHY A RECORD THAT PASSED THE SQL HAS NONE OF A FACT IT WAS FILTERED BY (searchWhere's orMissing keeps it, to be named,
 * never dropped unseen): none on file; a money fact kept in another unit than the one asked (never converted); or no basis
 * when a basis was asked. Read from the record's projection, at the part's path. Null: it has it, and the SQL compared it.
 * Pure.
 */
type NoneOf = { why: "none" } | { why: "other unit"; unit: string } | { why: "no basis" } | null;
export function noneOf(s: Searched, facts: Record<string, unknown> | null): NoneOf {
  const t = s.target;
  const v = valueAt(facts ? facts[s.fact] : null, t.path);
  if (t.how === "counts") {
    const byKind = Object.values(s.data).some((d) => (d as { kind?: unknown } | null)?.kind != null);
    return countsOnFile(v, byKind) ? null : { why: "none" };
  }
  if (t.how === "money") {
    const m = v as { value: unknown; unit: string | null; basis: string | null } | null;
    if (!m || m.value == null || m.unit == null) return { why: "none" };
    const unit = s.data[`${s.fact}Unit`];
    if (unit != null && m.unit !== unit) return { why: "other unit", unit: m.unit };
    if (s.data[`${s.fact}Basis`] != null && !m.basis) return { why: "no basis" };
    return null;
  }
  if (t.how === "overlaps" && t.ends) return facts && (facts[t.ends.min] != null || facts[t.ends.max] != null) ? null : { why: "none" };
  if (t.how === "anyRange") return Array.isArray(v) && v.some((x) => typeof x === "number") ? null : { why: "none" };
  if (t.how === "anyIn") return Array.isArray(v) && v.some((x) => typeof x === "string") ? null : { why: "none" };
  if (t.path.length && t.how === "range") return typeof v === "number" ? null : { why: "none" };
  return v == null ? { why: "none" } : null;
}

/** The entities whose changes "undo" can put back, by the kind their changes are logged under. */
const BY_CHANGE_KIND = new Map<string, EntityContract>();
/** Each entity's store, by the entity's name (applyChanges finds them here). */
const STORES = new Map<string, { contract: EntityContract; update: (businessId: number, id: number, patch: Record<string, unknown>, ctx?: UpdateCtx) => Promise<Written>;
  create: (businessId: number, input: Record<string, unknown>, ctx?: StoreCtx) => Promise<Written>; remove: (businessId: number, id: number, ctx?: StoreCtx) => Promise<Written>;
  restore: (businessId: number, id: number, ctx?: StoreCtx) => Promise<Written> }>();

// ── A change set: several changes as one ────────────────────────────────────────

/**
 * The key every change of one change set is logged under. Its prefix is the record of changes' own mark for changes made
 * together (records/change.ts TOGETHER): "undo" of any one of them puts every one back.
 */
const TOGETHER = "together-";
const changeSet = new AsyncLocalStorage<{ key: string; words?: string }>();
/** The facts handed back as not written over, gathered for the call that asked (collectNotWrittenOver). */
const heldBack = new AsyncLocalStorage<NotWrittenOver[]>();
/** The change an undo is putting back: every store write inside it is logged as that change's undo. */
const undoing = new AsyncLocalStorage<{ changeId: number }>();

/**
 * WORK THAT PUTS A CHANGE BACK (retire-legacy, 10-17): every store write inside `work` is logged as the undo of change
 * #changeId (undoesId, said "undo"), outside any change set's key, in one transaction.
 */
export async function asUndoOf<T>(businessId: number, changeId: number, work: () => Promise<T>): Promise<T> {
  return inOneTransaction(businessId, () => undoing.run({ changeId }, work));
}

/**
 * A DOMAIN OPERATION'S OWN UNDO (retire-legacy, 10-17): a change a stage, kind or archive door made is put back by that
 * door's own rules (a suite given back, a client's role following the kind), not by its facts alone. The vertical
 * registers one per change kind and op; it runs inside asUndoOf, so its writes are logged as the undo. It returns the
 * words said, and whether it put the change back (`undone: false` leaves the change as it was, applied).
 */
type DomainUndo = (businessId: number, change: { id: number; recordId: number; op: string; before: Record<string, unknown>; after: Record<string, unknown> }) => Promise<{ said: string; undone: boolean }>;
const DOMAIN_UNDO = new Map<string, DomainUndo>();
export function registerDomainUndo(changeKind: string, ops: string[], fn: DomainUndo): void {
  for (const op of ops) DOMAIN_UNDO.set(`${changeKind}|${op}`, fn);
}

/** The key a change is logged under: the change set's, else the caller's, else none. */
function changeKeyOf(ctx: StoreCtx): { idempotencyKey?: string; said?: string; reason?: string | null } {
  if (undoing.getStore()) return {};
  const call = currentToolCallId();
  const set = changeSet.getStore();
  const key = set?.key ?? ctx.idempotencyKey ?? (call ? changeKeyFor(call) : undefined);
  // HIS WORDS ON EVERY LINE OF HIS CHANGE: a change set made from his message carries it; each line's said is
  // that message, and the op's own words for it (Claude's reason) go in reason. Spread after a line's said, so it is the one kept.
  const words = set?.words ? { said: set.words, reason: ctx.said ?? null } : {};
  return { ...(key ? { idempotencyKey: key.slice(0, 64) } : {}), ...words };
}

/**
 * EVERY CALL WRITES ONCE (G3.1, 10-17; brief item 2): a store write inside a tool call (or a screen's request, run as one) is
 * logged under that call's key (changeKeyOf), and the FIRST write of a run checks the key first: changes already applied
 * under it mean this run is the same call sent again, and nothing is written (RepeatedCall, said with what was done). The
 * run's own later writes pass (they are its own). No caller transaction is needed for this; a door with several writes
 * runs them in one change set besides.
 */
const RUNS = new WeakMap<object, Map<string, Awaited<ReturnType<typeof changesUnder>>>>();
async function notRepeated(businessId: number, ctx: StoreCtx): Promise<void> {
  const key = changeKeyOf(ctx).idempotencyKey;
  if (!currentToolCall() || !key) return;
  const again = await earlierCall(businessId, key);
  if (again) throw again;
}

/**
 * WHAT THE FIRST RUN ANSWERED, KEPT WITH ITS CHANGE (G3.1, 10-17): a call sent again answers as the first run did, as a
 * success (a tool's words, a screen's data), never an error. Kept on the first line under the call's key (its `after`,
 * under CALL_RESULT, never a fact, never said), in the call's own transaction when it has one. Nothing kept when the call
 * wrote no line (then a repeat runs again and changes nothing).
 */
const CALL_RESULT = "$call";
export async function rememberCallResult(businessId: number, key: string, result: { words?: string; data?: unknown }): Promise<void> {
  const db = await dbOrThrow();
  const [first] = await db.select({ id: recordChanges.id }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.idempotencyKey, key.slice(0, 64)), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId)))
    .orderBy(recordChanges.id).limit(1);
  if (!first) return;
  await db.update(recordChanges).set({ after: sql`coalesce(${recordChanges.after}, '{}'::jsonb) || ${JSON.stringify({ [CALL_RESULT]: result })}::jsonb` } as never)
    .where(and(eq(recordChanges.id, first.id), eq(recordChanges.businessId, businessId)));
}

/** The first run's answer among a call's lines, when it was kept. Pure. */
function callResultOf(lines: Array<{ after: unknown }>): { words?: string; data?: unknown } | null {
  for (const l of lines) {
    const r = (l.after as Record<string, unknown> | null)?.[CALL_RESULT];
    if (r && typeof r === "object") return r as { words?: string; data?: unknown };
  }
  return null;
}

/**
 * A CALL ALREADY MADE, BY ITS KEY (the one check, used before a screen's request runs, by a door before its work, and by
 * the store's first write): its lines and what it answered; null when nothing was written under the key. Inside a running
 * call the key is read once per run, at its first check: what this run itself wrote since is its own, never a repeat.
 */
export async function earlierCall(businessId: number, key: string): Promise<RepeatedCall | null> {
  const run = currentToolCall();
  let earlier: Awaited<ReturnType<typeof changesUnder>>;
  if (!run) earlier = await changesUnder(businessId, key);
  else {
    let seen = RUNS.get(run);
    if (!seen) { seen = new Map(); RUNS.set(run, seen); }
    const k = key.slice(0, 64);
    if (!seen.has(k)) seen.set(k, await changesUnder(businessId, k));
    earlier = seen.get(k)!;
  }
  return earlier.length ? new RepeatedCall(earlier) : null;
}

/** The change set's key for one tool call (by the model's id for it), or a new one when no call is named. Pure but for the new id. */
export function changeKeyFor(callId: string | null | undefined): string {
  const id = String(callId ?? "").trim();
  return `${TOGETHER}${id || randomUUID()}`.slice(0, 64);
}

/** Runs `fn` in no change set (a job a change started runs behind it, as itself: jobs.ts runRow). */
export function outsideChangeSet<T>(fn: () => T): T {
  return changeSet.exit(fn);
}

/** The key of the change set the work is in, or null. */
export function currentChangeKey(): string | null {
  return changeSet.getStore()?.key ?? null;
}

/**
 * SEVERAL CHANGES AS ONE (entity program phase 1, 10-17): `work` runs in one transaction (tenant.ts inOneTransaction: every
 * write inside it, however deep, is that transaction), and every store write in it is logged under `key`. A failure or a
 * thrown refusal anywhere leaves none of its rows and none of its change lines. Inside a set already, it joins that set.
 */
/**
 * THE DATA ROWS THIS TRANSACTION HAS WRITTEN SO FAR, BY POSTGRES'S OWN COUNT (the desk 11-02: "a write's result says what changed, from the
 * rows written"): rows inserted, updated or deleted on every table but the record of changes (its lines, and a call's kept answer on
 * them), the chat's own (a message's card redrawn, a round, a trace) and his Today feed's notes (a line telling him what was done):
 * what the screen shows, not his records. Read twice around an op, the difference is what the op wrote, through a store or not. Inside a change set only (one
 * transaction: pg_stat_xact_user_tables is the transaction's own).
 */
export async function rowsWrittenSoFar(): Promise<number> {
  const { getSql } = await import("../db");
  const sql = await getSql();
  if (!sql) throw new Error("Database not available");
  const [r] = await sql`select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::int as n from pg_stat_xact_user_tables where relname not in ('recordChanges', 'dashboardFeed') and relname not like 'chat%'`;
  return Number((r as { n: number }).n);
}

export async function inChangeSet<T>(businessId: number, key: string, work: () => Promise<T>,
  /** His message the change was made from, kept as the said of every line of the set (changeKeyOf). */
  words?: string): Promise<T> {
  if (changeSet.getStore()) return work();
  const w = (words ?? "").trim();
  return inOneTransaction(businessId, () => changeSet.run({ key, ...(w ? { words: w } : {}) }, work));
}

/**
 * ONE TOOL CALL, ONE CHANGE (tenancies, G3.2; the building correction's rule made shared): everything `work` writes is one change set
 * under the call's key (the model's id for the call, toolCallScope.ts): one transaction, every line on the record of changes
 * under that key, all or nothing; a refusal thrown inside (RefusedWrite) leaves nothing and its words are the answer. The
 * same call sent again (its key already applied) writes nothing twice and says what it did the first time. Outside a chat
 * call (no id), the work still runs as one change set under a key of its own.
 */
export async function oneToolCall(businessId: number, work: () => Promise<string>,
  /** What the call adds to its answer when it ran (not on a repeat, which says only what the first run did). */
  after: (out: string) => string = (out) => out): Promise<string> {
  const key = changeKeyFor(currentToolCallId());
  try {
    // THE ONE CHECK OF A CALL SENT AGAIN (G3.1 + G3.2, unified): the store's own (notRepeated), made before any work runs.
    if (!changeSet.getStore()) await notRepeated(businessId, { idempotencyKey: key });
    return await inChangeSet(businessId, key, async () => {
      const out = after(await work());
      // Its answer kept with its change, in its transaction: a repeat answers this (RepeatedCall's words).
      await rememberCallResult(businessId, key, { words: out });
      return out;
    });
  } catch (e) {
    if (e instanceof RepeatedCall) return e.words;
    if (e instanceof RefusedWrite) return after(e.words);
    throw e;
  }
}

/**
 * A TOOL CALL ANSWERED ONCE, AT THE DISPATCHER (horizontal and trade alike, the one rule): a call sent again (its key
 * already applied, read before anything of it runs) is answered with the first run's own words, as a success, and nothing
 * of it runs: no draft, no send, no write. A store write that finds it a repeat while it runs (RepeatedCall) is answered
 * the same way. A run that answered in words keeps them with its change (rememberCallResult) for a repeat. Outside a chat
 * call, or inside a change set already (its outer call checked), it just runs. `again`: it was the same call sent again.
 */
export async function answerOnce<T>(businessId: number, run: () => Promise<T>): Promise<{ out: T | string; again: boolean }> {
  const callId = currentToolCallId();
  if (!callId || changeSet.getStore()) return { out: await run(), again: false };
  const key = changeKeyFor(callId);
  const before = await earlierCall(businessId, key);
  if (before) return { out: before.words, again: true };
  let out: T;
  try { out = await run(); } catch (e) { if (e instanceof RepeatedCall) return { out: e.words, again: true }; throw e; }
  // Its words: the answer itself, or the note a tool answered with.
  const words = typeof out === "string" ? out : typeof (out as { note?: unknown } | null)?.note === "string" ? (out as { note: string }).note : null;
  if (words) {
    await rememberCallResult(businessId, key, { words })
      .catch((e: unknown) => console.error(`[answerOnce] biz=${businessId}: the answer was not kept for a repeat of the call: ${(e as Error)?.message}`));
  }
  return { out, again: false };
}

/** The changes already applied under a key, oldest first; [] when none. A read that fails throws. */
export async function changesUnder(businessId: number, key: string): Promise<Array<{ id: number; kind: string; recordId: number; op: string; patch: unknown; before: unknown; after: unknown }>> {
  const db = await dbOrThrow();
  return db.select({ id: recordChanges.id, kind: recordChanges.kind, recordId: recordChanges.recordId, op: recordChanges.op, patch: recordChanges.patch, before: recordChanges.before, after: recordChanges.after })
    .from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.idempotencyKey, key.slice(0, 64)), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId)))
    .orderBy(recordChanges.id);
}

/** Changes already made, said: each record by its name, each fact in his words with what it is now. Pure. */
function changesSaid(rows: Array<{ id: number; kind: string; patch: unknown; after: unknown }>): string {
  return rows.map((r) => {
    if (r.kind === CUSTOM_VALUE_KIND || r.kind === CUSTOM_DEF_KIND) {
      const a = (r.after ?? {}) as { label?: string; value?: CustomValue | null; type?: string; unit?: string | null };
      if (r.kind === CUSTOM_DEF_KIND) return `change #${r.id}: a new field, ${a.label ?? ""}`;
      return `change #${r.id}: ${a.label ?? "a field"} ${a.value == null ? "none" : customValueSaid({ type: a.type as never, unit: a.unit ?? null, value: a.value })}`;
    }
    const c = BY_CHANGE_KIND.get(r.kind);
    const after = (r.after ?? {}) as Record<string, unknown>;
    const fields = Object.keys((r.patch ?? {}) as object).filter((f) => c?.fields[f]);
    const name = String(after[c?.labelField ?? ""] ?? "").trim();
    const said = fields.map((f) => `${c!.fieldLabel(f)} ${after[f] == null ? "none" : typeof after[f] === "object" ? "as given" : String(after[f])}`);
    return `change #${r.id}${name ? ` on **${name}**` : ""}${said.length ? `: ${said.join(", ")}` : ""}`;
  }).join("; ");
}

/** The facts not written over what was on file while `fn` ran (store.upsert), with what `fn` returned. */
export async function collectNotWrittenOver<T>(fn: () => Promise<T>): Promise<{ out: T; notWrittenOver: NotWrittenOver[] }> {
  const list: NotWrittenOver[] = [];
  const out = await heldBack.run(list, fn);
  return { out, notWrittenOver: list };
}

/** A stored or given value said, figures first: a size with its SF. Pure. */
function valueSaid(entity: string, field: string, v: unknown): string {
  if (v == null || v === "") return "none";
  const c = STORES.get(entity)?.contract;
  const d = c?.fields[field];
  const unit = d && c ? (c.facts[d.fact] as { unit?: string }).unit : undefined;
  if (typeof v === "number") return `${v.toLocaleString("en-US")}${unit === "sq_ft" ? " SF" : ""}`;
  return typeof v === "object" ? "as given" : String(v);
}

/**
 * WHAT A CALL DID NOT KEEP, SAID (phase 1): each fact passed and not stated, or guessed, and each fact not written over a
 * value on file. The first part is plain for him; the part for Claude says how one is kept on his word (`how`). "" when
 * nothing was held. Pure but for the mark that the call left these undone (_core/notDone.ts, bug lane A3 10-28).
 */
export function heldSaid(held: HeldFact[], notWrittenOver: NotWrittenOver[], how: string): string {
  const out: string[] = [];
  if (held.length) {
    out.push(notDone(`Not kept: ${held.map((h) => `${h.label} ${h.value} (${h.why === "guessed" ? "a guess" : "not said"})`).join("; ")}.`));
    out.push(forClaude(`${held.map((h) => h.fact).join(", ")} ${held.length === 1 ? "was" : "were"} passed but not in stated${held.some((h) => h.why === "guessed") ? " or given as inferred" : ""}, so nothing of ${held.length === 1 ? "it" : "them"} was kept. Ask him whether ${held.length === 1 ? "it is" : "they are"} right; never say ${held.length === 1 ? "it is" : "they are"} on file. On his word, ${how}`));
  }
  if (notWrittenOver.length) {
    for (const n of notWrittenOver) out.push(notDone(`Not changed on **${n.recordLabel}**: its ${n.label} on file is ${valueSaid(n.entity, n.field, n.stored)}; ${valueSaid(n.entity, n.field, n.given)} was not written over it.`));
    out.push(forClaude(`ask him which is right. If it changed, ${how}`));
  }
  return out.join("\n\n");
}

export type Change = { entity: string | EntityContract; id: number; patch: Record<string, unknown> };
export type Applied =
  | { ok: true; key: string; repeated: false; written: Written[] }
  /** The same key was applied before: nothing was written now; `earlier` are its changes. */
  | { ok: true; key: string; repeated: true; earlier: Awaited<ReturnType<typeof changesUnder>> }
  | { ok: false; refused: string };

/**
 * SEVERAL FACTS OF ONE OR MORE RECORDS CHANGED AS ONE (entity program phase 1, 10-17; the owner: rent and availability
 * changed in one request were two transactions). Each change is one record of one entity of the registry and a patch of
 * its update form's fields: checked by that entity's store exactly as a single update is (its form, its rules, its
 * forbidden facts, the business's scope), written with its own line on the record of changes, every line under one key.
 * All or nothing: a refusal or a failure on any change leaves every record as it was and no change line.
 *
 * Idempotent by its key (the tool call's, changeKeyFor): changes already applied under it are returned as `repeated`
 * and nothing is written twice. Inside a change set or a transaction already, it joins it, and a refusal is thrown
 * (RefusedWrite) so the caller's transaction rolls back whole.
 */
export async function applyChanges(businessId: number, changes: Change[], opts: { idempotencyKey?: string; said?: string; op?: string } = {}): Promise<Applied> {
  const outer = changeSet.getStore();
  const key = outer?.key ?? (opts.idempotencyKey ? opts.idempotencyKey.slice(0, 64) : changeKeyFor(null));
  const stores = changes.map((ch) => {
    const name = typeof ch.entity === "string" ? ch.entity : ch.entity.name;
    const s = STORES.get(name);
    if (!s) throw new Error(`applyChanges: no store for entity ${name}`);
    return s;
  });
  if (!outer) {
    const earlier = await changesUnder(businessId, key);
    if (earlier.length) return { ok: true, key, repeated: true, earlier };
  }
  const run = async () => {
    const written: Written[] = [];
    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      const w = await stores[i].update(businessId, ch.id, ch.patch, { said: opts.said, op: opts.op });
      if (!w.ok) throw new RefusedWrite(w.refused);
      written.push(w);
    }
    return written;
  };
  if (outer) return { ok: true, key, repeated: false, written: await run() };
  if (currentTransaction()) return { ok: true, key, repeated: false, written: await changeSet.run({ key }, run) };
  try {
    return { ok: true, key, repeated: false, written: await inChangeSet(businessId, key, run) };
  } catch (e) {
    if (e instanceof RefusedWrite) return { ok: false, refused: e.words };
    throw e;
  }
}

/**
 * THE LINE ON THE RECORD OF CHANGES FOR ONE FIELD HE ADDED THAT MOVED ON A RECORD (G3.12): one per field, under the same key
 * as the write's other lines, so "undo" puts it back and the same call sent again writes nothing twice. Its patch names
 * the field by kind of record and name, so only a newer change of the same field holds its undo back.
 */
function customLine(businessId: number, entity: string, recordId: number, recordLabel: string, ch: CustomChange, ctx: StoreCtx) {
  const undo = undoing.getStore();
  const say = { label: ch.def.label, type: ch.def.type, unit: ch.def.unit, defId: ch.def.id, entity, key: ch.def.key, record: recordLabel };
  return {
    businessId, kind: CUSTOM_VALUE_KIND, recordId, op: ch.after === null ? "clear" : "set",
    patch: { [`${entity}:${ch.def.key}`]: ch.after }, before: { ...say, valueId: ch.beforeId, value: ch.before }, after: { ...say, valueId: ch.afterId, value: ch.after },
    said: undo ? "undo" : ctx.said ?? null, status: "applied", appliedAt: new Date(), ...changeKeyOf(ctx),
    threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...(undo ? { undoesId: undo.changeId } : {}),
  };
}

/**
 * THE FIELDS HE ADDED ON THESE RECORDS, AS A READ SHOWS THEM: their own, and, on a kind that takes them from the record it is part
 * of (fieldsFrom, N1: a listing from its building), each field the record has none of from that record, marked as its.
 */
async function customFor(businessId: number, c: EntityContract, ps: Projection[], db: Db): Promise<Map<number, NonNullable<Projection["custom"]>>> {
  const own = await customOf(businessId, c.name, ps.map((p) => p.id), db);
  if (!c.fieldsFrom) return own;
  const parentOf = new Map<number, number>();
  for (const p of ps) { const v = p.facts[c.fieldsFrom.fact]; if (typeof v === "number") parentOf.set(p.id, v); }
  return withParentFields(businessId, c.fieldsFrom, own, parentOf, db);
}

/** The fields he added on one record (customFields.ts), read in the transaction given; {} when it has none. */
async function customOn(tx: Db, businessId: number, entity: string, id: number): Promise<NonNullable<Projection["custom"]>> {
  return (await customOf(businessId, entity, [id], tx)).get(id) ?? {};
}

/** The `custom` of a write taken out of its facts, checked against the fields on file for the entity. */
async function customOfInput(businessId: number, c: EntityContract, input: Record<string, unknown>, clears?: ReadonlySet<string>): Promise<{ facts: Record<string, unknown>; values: PreparedValue[] } | { refused: string }> {
  const { custom, ...facts } = input;
  // A field he added named to be taken off (UpdateCtx.clear) with no value given beside it is taken off as if given none.
  const named = clears ? Array.from(clears).filter((k) => !c.fields[k]) : [];
  if ((custom === undefined || custom === null) && !named.length) return { facts, values: [] };
  if (custom !== undefined && custom !== null && (typeof custom !== "object" || Array.isArray(custom))) return { refused: `Nothing was changed: the fields he added are given by name, each with its value.` };
  const defs = await fieldsOf(businessId, c.name);
  const all: Record<string, unknown> = { ...Object.fromEntries(named.map((k) => [k, null])), ...((custom ?? {}) as Record<string, unknown>) };
  // None given for a name with no field of his on file: there is nothing of it to take off.
  const checked = checkCustom(defs, c.label, Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== null || defs.some((d) => d.key === k))), clears);
  return "refused" in checked ? checked : { facts, values: checked.values };
}

export type EntityStore = ReturnType<typeof entityStore>;

/**
 * A MOMENT IS TAKEN AS THE TYPED DATE IT IS: a Date given for a datetime fact, by code, is that moment,
 * in the fact's own form (ISO text, as the store's read gives it back, defineEntity.ts readField). Every create and update form checks
 * the input through here; the model's forms are not touched. Any other value passes as given. Pure.
 */
function momentsTyped<T>(c: EntityContract, input: T): T {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (v instanceof Date && (c.facts as Record<string, { kind?: string }>)[k]?.kind === "datetime") (out ??= { ...(input as Record<string, unknown>) })[k] = v.toISOString();
  }
  return (out ?? input) as T;
}

/** How a search is cut, ordered and grouped (store.search): each by a field of the contract, refused when it is none. */
export type SearchOpts = {
  /** The caller's own conditions on the contract's table (a listing still in a file on file), ANDed with the filters. */
  where?: SQL[];
  /** A figure or a day to order by (nulls last), then newest first. */
  sortBy?: string; order?: "asc" | "desc";
  /** How many records to hand back (all, without it); `total` counts them all. */
  limit?: number;
  countOnly?: boolean;
  /** A choice, a yes or no, or a text that names something (a town): each value with its count. */
  groupBy?: string;
  /** With groupBy: a figure, its average, lowest and highest over the records that state it. */
  measure?: string;
};
type SearchGroup = { value: unknown; count: number; measure?: { stated: number; avg: number | null; min: number | null; max: number | null } };
type SearchResult = { total: number; missing: number; given: string[]; rows: Projection[]; groups?: SearchGroup[] };

/**
 * A HELD ITEM DRAFTED FROM A RECORD RE-CHECKS IT: a line written on the record of changes of a kind a held item can
 * depend on (a contact's address, an appointment's time, a round of terms; RECHECK_KINDS) re-checks every item still waiting once it is
 * on file (heldSteps.ts recheckWaiting), outside the transaction it was written in; a failure is logged and never in the way of the
 * write. Called after every write of the record of changes, or marked there why not (a note, a field definition, a field's own line).
 */
function waitingRecheck(businessId: number, kind: string): void {
  if (!RECHECK_KINDS.has(kind)) return;
  afterCommit(() => { void outsideTransaction(async () => { await (await import("../heldSteps")).recheckWaiting(businessId); })
    .catch((e: unknown) => console.error(`[held] biz=${businessId}: the waiting items were not re-checked after a ${kind} change: ${(e as Error)?.message ?? e}`)); });
}

export function entityStore(c: EntityContract) {
  const prior = BY_CHANGE_KIND.get(c.changeKind);
  if (prior && prior !== c) throw new Error(`entity store: change kind ${c.changeKind} is already ${prior.name}'s`);
  BY_CHANGE_KIND.set(c.changeKind, c);
  const tenantKey = keyOn(c.table, c.tenantColumn);
  const idKey = keyOn(c.table, c.idColumn);
  /**
   * A NEW RECORD IS ONE OF ITS OWN ROWS (Phase 5, 10-18): a contract kept on some rows of a table (its scope) never makes a row
   * outside them. A kept page made with no kind was written as one of his notes, and its own store could not read it back.
   * The scope column's value, given or its column's default, must be one of the scope's values; else nothing is written.
   */
  const scopeKey = c.scope ? keyOn(c.table, c.scope.column) : null;
  const outOfScope = (values: Record<string, unknown>): string | null => {
    if (!c.scope || !scopeKey) return null;
    const v = values[scopeKey] ?? (c.scope.column as unknown as { default?: unknown }).default;
    // parse-only: membership in a typed list of ids, keys or enum values
    return v != null && (c.scope.values as readonly unknown[]).includes(v) ? null : `Nothing was changed: a ${c.label} is kept as one of ${c.scope.values.join(", ")}, and none was given.`;
  };
  /**
   * A record marked taken off, or put back (remove / restore): the mark, its line, one transaction. Only a record in the
   * state it is moving from is found: a second removal of the same record is "not on file", nothing written.
   */
  async function mark(businessId: number, id: number, removing: boolean, ctx: StoreCtx): Promise<Written> {
    const r = c.removable;
    if (!r) throw new Error(`entity store: a ${c.name} is never removed (no removable on its contract)`);
    await notRepeated(businessId, ctx);
    const markKey = keyOn(c.table, r.column);
    return inTransaction(ctx, async (tx) => {
      const state = removing ? isNull(r.column) : isNotNull(r.column);
      const [row] = await tx.select(c.readColumns as never).from(table).where(and(eq(c.tenantColumn, businessId), eq(c.idColumn, id), state)).for("update").limit(1) as Array<Record<string, unknown>>;
      if (!row) return { ok: false as const, refused: `That ${c.label} is not on file${removing ? "" : " as taken off"}. Nothing was changed.`, missing: true as const };
      const before = c.project(row);
      const [next] = await tx.update(table).set({ [markKey]: removing ? new Date() : null } as never).where(and(eq(c.tenantColumn, businessId), eq(c.idColumn, id))).returning(c.readColumns as never) as Array<Record<string, unknown>>;
      const all = Object.keys(c.fields);
      const log = await markLine(tx, businessId, id, row, removing ? "remove" : "restore", ctx);
      return { ok: true as const, id, before, after: c.project(next), changed: all, changeId: log?.id ?? null, row: next };
    });
  }

  /** The line on the record of changes of a record marked taken off or put back: the record whole kept on it (its `before`). */
  async function markLine(tx: Db, businessId: number, id: number, row: Record<string, unknown>, op: "remove" | "restore", ctx: StoreCtx): Promise<{ id: number } | undefined> {
    const [log] = await tx.insert(recordChanges).values(markLineOf(businessId, id, row, op, ctx) as never).returning({ id: recordChanges.id });
    waitingRecheck(businessId, c.changeKind);
    return log;
  }
  /** That line, as written (markLine; upsertMany writes many in one statement). */
  function markLineOf(businessId: number, id: number, row: Record<string, unknown>, op: "remove" | "restore", ctx: StoreCtx) {
    const undo = undoing.getStore();
    const all = Object.keys(c.fields);
    return {
      businessId, kind: c.changeKind, recordId: id, op, patch: c.storedFields(row, all, false), before: c.storedFields(row, all, false), after: c.storedFields(row, [], true),
      said: undo ? "undo" : ctx.said ?? null, status: "applied", appliedAt: new Date(), threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf(ctx),
      ...(undo ? { undoesId: undo.changeId } : {}),
    };
  }

  /** One record of this business, of this entity's rows. */
  const one = (businessId: number, id: number): SQL => and(eq(c.tenantColumn, businessId), eq(c.idColumn, id), c.where()) as SQL;
  /** One record of this business by its id, in or out of the entity's scope (a domain write may move it in or out). */
  const anyOf = (businessId: number, id: number): SQL => and(eq(c.tenantColumn, businessId), eq(c.idColumn, id), c.removable ? isNull(c.removable.column) : undefined) as SQL;
  const table = c.table as never;
  // The columns of the facts the form takes. A fact its own doors keep (keptByDoors) is not one: its door passes it as the row's column
  // (factsOfColumns), and the bookkeeping writes it, as before it was declared (1ch: a deal's stage list lost its columns from 11-02).
  const kept = (c.keptByDoors ?? {}) as Record<string, string>;
  const factKeys = new Set(Object.values(c.fields).filter((d) => !kept[d.fact]).map((d) => d.key));
  /** The version column's key, on a contract that keeps one (StoreCtx.expectVersion). */
  const versionKey = c.version ? keyOn(c.table, c.version) : null;
  /**
   * WHAT A FOLLOWED FACT'S COLUMN HOLDS, BESIDE WHAT IS READ (L99, 10-23): a fact the contract reads through its source (follows) is
   * read as its source says it now, while its column keeps what was written. A write compares with the column and logs the column
   * (its before and after on the record of changes), so an undo puts back what the column held, never the text read through the
   * source. Read in the same select, under its own key, and kept apart from the row: the row and its projection are as read.
   */
  const followedCols = Object.keys(c.followed ?? {}).flatMap((f) => {
    const col = (c.facts[f] as unknown as { column?: AnyColumn } | undefined)?.column;
    return col ? [[keyOn(c.table, col as never), col] as const] : [];
  });
  const STORED = "held$";
  const writeCols = (followedCols.length ? { ...c.readColumns, ...Object.fromEntries(followedCols.map(([k, col]) => [`${STORED}${k}`, col])) } : c.readColumns) as never;
  /** A row read with writeCols: the row as read, and its followed facts' columns as held. */
  const split = (r: Record<string, unknown>): [Record<string, unknown>, Record<string, unknown> | undefined] => {
    if (!followedCols.length || !r) return [r, undefined];
    const row: Record<string, unknown> = {};
    for (const k in r) if (!k.startsWith(STORED)) row[k] = r[k];
    const held: Record<string, unknown> = {};
    for (const [k] of followedCols) held[k] = r[`${STORED}${k}`];
    return [row, held];
  };
  /** The row with each followed fact as its column holds it: what a write compares with and logs. */
  const asHeld = (row: Record<string, unknown>, held?: Record<string, unknown>): Record<string, unknown> => (held ? { ...row, ...held } : row);
  /**
   * THE COLUMNS OF ITS OPEN LISTS: each enum fact declared open, and each money fact whose bases are, by its
   * column's key, with the list's name and the words the list has of its own (its vocabulary and their stored spellings).
   */
  const openColumns = Object.values(c.fields).flatMap((d) => {
    const f = (c.facts as Record<string, Record<string, unknown>>)[d.fact];
    const list = f?.kind === "enum" ? (f.open as string | undefined) : f?.kind === "money" && d.part === "basis" ? (f.basesOpen as string | undefined) : undefined;
    if (!list) return [];
    const own = (f.kind === "enum" ? f.vocabulary : f.bases) as readonly string[];
    return [{ key: d.key, list, known: new Set([...own, ...Object.values((f.storedAs ?? {}) as Record<string, string>)]) }];
  });
  /**
   * A WORD HIS LIST DID NOT HAVE, KEPT FOR HIS BUSINESS: every value written to an open list's column that is none of
   * the list's own is kept once, in the write's own transaction, with where it was first used, who (the login) and the change
   * set; a word his business already has is left as it is. Exact as written: which word a value is was Claude's to say.
   */
  async function keepWords(tx: Db, businessId: number, rows: Array<{ id: number; set: Record<string, unknown>; /** firstUse: the row's own change key. */ key?: string }>, ctx: StoreCtx,
    /** The rows in the order they were written one by one (upsertMany): a word is kept where it was first used, under that row's key, as writes in a row keep it. */ firstUse = false): Promise<void> {
    if (!openColumns.length) return;
    const words = new Map<string, { list: string; value: string; id: number; key: string | null }>();
    for (const r of rows) for (const o of openColumns) {
      const v = r.set[o.key];
      if (typeof v !== "string" || !v.trim() || o.known.has(v)) continue;
      const k = `${o.list}\u0000${v}`;
      if (firstUse && words.has(k)) continue;
      words.set(k, { list: o.list, value: v, id: r.id, key: changeKeyOf(firstUse ? { ...ctx, idempotencyKey: r.key } : ctx).idempotencyKey ?? null });
    }
    if (!words.size) return;
    await tx.insert(vocabularyWords).values(Array.from(words.values()).map((w) => ({
      businessId, list: w.list, value: w.value, firstKind: c.name, firstRecordId: w.id, addedBy: loginColumn() ?? null, changeKey: w.key,
    })) as never).onConflictDoNothing();
  }
  /**
   * THE RECORD A CHILD BELONGS TO IS THIS BUSINESS'S (tenancies, G3.2): a charge, a payment or a renewal is made only on a
   * tenancy of the same business, and a tenancy only on a building of it; another business's id is "not on file".
   */
  async function parentOnFile(tx: Db, businessId: number, data: Record<string, unknown>): Promise<string | null> {
    if (!c.parent) return null;
    const p = c.parent.to();
    const id = data[c.parent.fact];
    if (typeof id !== "number") return null;
    const [hit] = await tx.select({ id: p.idColumn as never }).from(p.table as never).where(and(eq(p.tenantColumn, businessId), eq(p.idColumn, id), p.where()) as SQL).limit(1);
    return hit ? null : `That ${p.label} is not on file. Nothing was changed.`;
  }

  /** The line on the record of changes for one write, as this store logs every change: only the fields that moved. */
  /**
   * A change's line. `row` and `next` as read; `held` and `heldNext` their followed facts' columns as held (split): the line keeps the
   * columns (what an undo puts back), and a followed fact read otherwise than its column held is kept beside them as shown
   * ($shown), for the card's before (L99).
   */
  function changeLine(businessId: number, id: number, row: Record<string, unknown>, next: Record<string, unknown>, changed: string[], ctx: StoreCtx & { undoesId?: number },
    held?: Record<string, unknown>, heldNext?: Record<string, unknown>) {
    const undo = undoing.getStore();
    const undoesId = ctx.undoesId ?? undo?.changeId;
    const was = asHeld(row, held), now = asHeld(next, heldNext);
    const read = c.storedFields(row, changed, false), kept = c.storedFields(was, changed, false);
    const shown = Object.fromEntries(Object.keys(kept).filter((f) => !sameValue(read[f], kept[f])).map((f) => [f, read[f]]));
    return {
      businessId, kind: c.changeKind, recordId: id, op: ctx.op ?? "update",
      patch: c.storedFields(now, changed, false), before: { ...kept, ...(Object.keys(shown).length ? { $shown: shown } : {}), ...(ctx.undoState ? { $undo: ctx.undoState } : {}) }, after: c.storedFields(now, changed),
      said: undoesId ? "undo" : ctx.said ?? null, status: "applied", appliedAt: new Date(), ...changeKeyOf(ctx),
      threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...(undoesId ? { undoesId } : {}),
    };
  }

  /**
   * Every changed column written and the change logged, in one transaction. `columns`: the record's bookkeeping columns,
   * written with the facts and never logged (UpdateCtx). `domain`: the record may be in the entity's scope before or after.
   */
  async function writeLogged(businessId: number, id: number, values: Record<string, unknown>, ctx: UpdateCtx & { undoesId?: number; finalise?: (tx: Db) => Promise<void>; /** The fields he added, checked (G3.12). */ custom?: PreparedValue[] }): Promise<Written> {
    await notRepeated(businessId, ctx);
    let inCaller = false;
    try {
      return await inTransaction(ctx, async (tx, caller) => {
        inCaller = caller;
        const [read] = await tx.select(writeCols).from(table).where(ctx.domain ? anyOf(businessId, id) : one(businessId, id)).for("update").limit(1) as Array<Record<string, unknown>>;
        const [row, held] = split(read);
        if (!row || (ctx.domain && !c.covers(row) && !c.covers({ ...row, ...values }))) return { ok: false as const, refused: `That ${c.label} is not on file. Nothing was changed.`, missing: true };
        // THE VERSION READ IS STILL THE RECORD'S (tenancies, G3.2): checked under the row lock, before anything is written.
        if (versionKey && ctx.expectVersion != null && Number(row[versionKey]) !== ctx.expectVersion) {
          return { ok: false as const, refused: `That ${c.label} was changed by something else at the same moment. Nothing was changed.`, stale: true };
        }
        const before = c.project(row);
        // WHAT THE RECORD MUST BE (StoreCtx.onlyIf, G3.7), asked under the same lock.
        const unmet = ctx.onlyIf?.(before);
        if (unmet) return { ok: false as const, refused: unmet, unmet: true as const };
        const set: Record<string, unknown> = {};
        const changed: string[] = [];
        const was = asHeld(row, held);
        for (const [name, d] of Object.entries(c.fields)) {
          if (!(d.key in values)) continue;
          if (sameValue(was[d.key], values[d.key])) continue;
          set[d.key] = values[d.key];
          changed.push(name);
        }
        // Columns derived from the facts (the address key) and the record's bookkeeping follow, unlogged.
        let bookkept = false;
        for (const [k, v] of Object.entries({ ...values, ...(ctx.columns ?? {}) })) {
          if (factKeys.has(k) || k === versionKey || sameValue(row[k], v)) continue;
          set[k] = v;
          bookkept = true;
        }
        // A write made on the version read claims it (the work around it writes the record's other rows), so a second write
        // made on the same read is refused, as the g11 guard did; any other write that changes the record raises it too.
        const claims = versionKey != null && ctx.expectVersion != null;
        // A domain operation's own state to put back (StoreCtx.undoState: the reminders a lease read moved) is a change too,
        // even when no fact moved: it gets its line, so its undo can put that state back.
        const carries = !!ctx.undoState && Object.keys(ctx.undoState).length > 0;
        // THE FIELDS HE ADDED (G3.12): each value written as a new row under its lock, in this transaction; an equal one moves nothing.
        if (ctx.custom?.length) before.custom = await customOn(tx, businessId, c.name, id);
        const customChanged = ctx.custom?.length ? await writeValues(tx, businessId, c.name, id, ctx.custom) : [];
        if (!changed.length && !bookkept && !claims && !carries && !customChanged.length) return { ok: true as const, id, before, after: before, changed, changeId: null, row };
        let next = row;
        let heldNext = held;
        if (changed.length || bookkept || claims || carries) {
          if (versionKey) set[versionKey] = Number(row[versionKey] ?? 0) + 1;
          // A write that is no news about the record keeps its time when its caller says so (a task renamed with its deal, G3.5).
          if ("updatedAt" in row) set.updatedAt = ctx.columns && "updatedAt" in ctx.columns ? ctx.columns.updatedAt : new Date();
          const [wrote] = await tx.update(table).set(set as never).where(anyOf(businessId, id)).returning(writeCols) as Array<Record<string, unknown>>;
          [next, heldNext] = split(wrote);
          await keepWords(tx, businessId, [{ id, set }], ctx);
        }
        const after = c.project(next);
        let changeId: number | null = null;
        if (changed.length || carries) {
          const [log] = await tx.insert(recordChanges).values(changeLine(businessId, id, row, next, changed, ctx, held, heldNext) as never).returning({ id: recordChanges.id });
          waitingRecheck(businessId, c.changeKind);
          changeId = log?.id ?? null;
        }
        for (const ch of customChanged) {
          const [log] = await tx.insert(recordChanges).values(customLine(businessId, c.name, id, after.label, ch, ctx) as never).returning({ id: recordChanges.id });
          // no re-check: a field he added has its own line; no held item is drafted from one
          changeId = changeId ?? log?.id ?? null;
        }
        if (customChanged.length) after.custom = await customOn(tx, businessId, c.name, id);
        if (ctx.finalise) await ctx.finalise(tx as unknown as Db);
        return { ok: true as const, id, before, after, changed, changeId, row: next, ...(customChanged.length ? { customChanged } : {}) };
      });
    } catch (e) {
      if (isUniqueClash(e) && !inCaller) return { ok: false, refused: `That ${c.label} is already on file as another record. Nothing was changed.`, clash: true };
      throw e;
    }
  }

  /** A new record's line on the record of changes, as a create. */
  async function logCreate(tx: Db, businessId: number, row: Record<string, unknown>, data: Record<string, unknown>, ctx: StoreCtx) {
    const after = c.project(row);
    await keepWords(tx, businessId, [{ id: after.id, set: row }], ctx);
    const [log] = await tx.insert(recordChanges).values(createLineOf(businessId, row, ctx) as never).returning({ id: recordChanges.id });
    waitingRecheck(businessId, c.changeKind);
    return { ok: true as const, id: after.id, before: null, after, changed: Object.keys(data), changeId: log?.id ?? null, row };
  }
  /** A new record's line, as written (logCreate; upsertMany writes many in one statement). */
  function createLineOf(businessId: number, row: Record<string, unknown>, ctx: StoreCtx) {
    // A record put back by an undo (a removed one made again) is logged as that change's undo.
    const undoesId = undoing.getStore()?.changeId;
    return {
      businessId, kind: c.changeKind, recordId: c.project(row).id, op: ctx.op ?? "create", patch: {}, before: {}, after: c.storedFields(row),
      said: undoesId ? "undo" : ctx.said ?? null, status: "applied", appliedAt: new Date(), threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf(ctx),
      ...(undoesId ? { undoesId } : {}),
    };
  }

  /** A new record's row and its line on the record of changes, in the transaction given. */
  async function insertLogged(tx: Db, businessId: number, values: Record<string, unknown>, data: Record<string, unknown>, ctx: StoreCtx) {
    const [row] = await tx.insert(table).values(values as never).returning(c.readColumns as never) as Array<Record<string, unknown>>;
    return logCreate(tx, businessId, row, data, ctx);
  }

  /** A new record's fields he added (G3.12): written with it, each with its line, in its transaction. */
  async function withCustom(tx: Db, businessId: number, w: Written, values: PreparedValue[], ctx: StoreCtx): Promise<Written> {
    if (!w.ok) return w;
    if (!values.length) return { ...w, after: { ...w.after, custom: {} } };
    const changes = await writeValues(tx, businessId, c.name, w.id, values);
    for (const ch of changes) await tx.insert(recordChanges).values(customLine(businessId, c.name, w.id, w.after.label, ch, ctx) as never);
    // no re-check: a field he added has its own line; no held item is drafted from one
    return { ...w, after: { ...w.after, custom: await customOn(tx, businessId, c.name, w.id) }, ...(changes.length ? { customChanged: changes } : {}) };
  }

  /** One record by its id, as typed facts; null when this business has none by that id. Throws when it cannot be read. */
  async function get(businessId: number, id: number): Promise<Projection | null> {
    const db = await dbOrThrow();
    const [row] = await db.select(c.readColumns as never).from(table).where(one(businessId, id)).limit(1) as Array<Record<string, unknown>>;
    if (!row) return null;
    // With the fields he added on it (G3.12), typed.
    const p = c.project(row);
    p.custom = (await customFor(businessId, c, [p], db)).get(p.id) ?? {};
    return p;
  }

  /**
   * MANY RECORDS' COLUMNS SET BY THEIR IDS IN ONE STATEMENT (the batch save, 10-20): UPDATE ... FROM a list of values, each row
   * setting only the columns given for it (a flag beside each value says whether it is given), the rest left as they are. Each
   * value goes to the database as its column takes it (drizzle's own mapping), cast to the column's own type.
   */
  async function setByIds(tx: Db, businessId: number, sets: Array<{ id: number; set: Record<string, unknown> }>): Promise<void> {
    const todo = sets.filter((s) => Object.keys(s.set).length);
    if (!todo.length) return;
    const cols = getTableColumns(c.table) as Record<string, AnyColumn & { getSQLType(): string; mapToDriverValue(v: unknown): unknown; dataType: string }>;
    const keys = Array.from(new Set(todo.flatMap((s) => Object.keys(s.set))));
    for (const k of keys) if (!cols[k]) throw new Error(`entity store: ${c.name} has no column ${k}`);
    const tenantName = (c.tenantColumn as AnyColumn).name, idName = (c.idColumn as AnyColumn).name;
    const driver = (k: string, v: unknown) => (v == null ? null : cols[k].dataType === "date" && typeof v === "string" ? v : cols[k].mapToDriverValue(v));
    const per = Math.max(1, Math.floor(30_000 / (1 + 2 * keys.length)));
    for (let n = 0; n < todo.length; n += per) {
      const chunk = todo.slice(n, n + per);
      const values = sql.join(chunk.map((s) => sql`(${s.id}::int, ${sql.join(keys.map((k) => sql`${k in s.set}::boolean, ${driver(k, s.set[k])}::${sql.raw(cols[k].getSQLType())}`), sql`, `)})`), sql`, `);
      const names = ["id", ...keys.flatMap((_, i) => [`s${i}`, `v${i}`])].map((x) => `"${x}"`).join(", ");
      const setSql = sql.join(keys.map((k, i) => sql`${sql.identifier(cols[k].name)} = case when v.${sql.identifier(`s${i}`)} then v.${sql.identifier(`v${i}`)} else t.${sql.identifier(cols[k].name)} end`), sql`, `);
      await tx.execute(sql`update ${c.table} as t set ${setSql} from (values ${values}) as v(${sql.raw(names)}) where t.${sql.identifier(tenantName)} = ${businessId} and t.${sql.identifier(idName)} = v."id"`);
    }
  }

  /**
   * MANY RECORDS' WRITES, EACH AS writeLogged MAKES ONE (the batch save, 10-20): for each record as read (`row`), the facts that
   * move are written and logged, the bookkeeping that follows them written unlogged, the version raised and the time touched;
   * a record nothing moves on is left alone. All in one update (setByIds), the rows read back in one select, every line in one
   * insert, each under its own key. In the caller's transaction.
   */
  async function writeMany(tx: Db, businessId: number, items: Array<{ id: number; row: Record<string, unknown>; values: Record<string, unknown>; said?: string; key?: string;
    /** Its followed facts' columns as held (split): compared with and logged. */ held?: Record<string, unknown> }>, ctx: StoreCtx): Promise<Map<number, Written>> {
    const out = new Map<number, Written>();
    const sets: Array<{ id: number; set: Record<string, unknown>; changed: string[]; item: (typeof items)[number] }> = [];
    for (const it of items) {
      const set: Record<string, unknown> = {};
      const changed: string[] = [];
      const was = asHeld(it.row, it.held);
      for (const [name, d] of Object.entries(c.fields)) {
        if (!(d.key in it.values) || sameValue(was[d.key], it.values[d.key])) continue;
        set[d.key] = it.values[d.key];
        changed.push(name);
      }
      let bookkept = false;
      for (const [k, v] of Object.entries(it.values)) {
        if (factKeys.has(k) || k === versionKey || sameValue(it.row[k], v)) continue;
        set[k] = v;
        bookkept = true;
      }
      const before = c.project(it.row);
      if (!changed.length && !bookkept) { out.set(it.id, { ok: true, id: it.id, before, after: before, changed, changeId: null, row: it.row }); continue; }
      if (versionKey) set[versionKey] = Number(it.row[versionKey] ?? 0) + 1;
      if ("updatedAt" in it.row) set.updatedAt = new Date();
      sets.push({ id: it.id, set, changed, item: it });
    }
    await setByIds(tx, businessId, sets);
    await keepWords(tx, businessId, sets.map((x) => ({ id: x.id, set: x.set })), ctx);
    const read = ((sets.length ? await tx.select(writeCols).from(table).where(and(eq(c.tenantColumn, businessId), inList(c.idColumn, sets.map((s) => s.id)))) : []) as Array<Record<string, unknown>>).map(split);
    const next = new Map(read.map(([r]) => [c.project(r).id, r] as const));
    const heldNext = new Map(read.map(([r, h]) => [Number(r[idKey]), h] as const));
    const logged = sets.filter((s) => s.changed.length);
    const lines = logged.map((s) => changeLine(businessId, s.id, s.item.row, next.get(s.id)!, s.changed, { ...ctx, said: s.item.said ?? ctx.said, idempotencyKey: s.item.key }, s.item.held, heldNext.get(s.id)));
    const ids: number[] = [];
    for (let k = 0; k < lines.length; k += 2000) ids.push(...(await tx.insert(recordChanges).values(lines.slice(k, k + 2000) as never).returning({ id: recordChanges.id })).map((r) => r.id));
    waitingRecheck(businessId, c.changeKind);
    const changeIdOf = new Map(logged.map((s, n) => [s.id, ids[n] ?? null] as const));
    for (const s of sets) {
      const row = next.get(s.id)!;
      out.set(s.id, { ok: true, id: s.id, before: c.project(s.item.row), after: c.project(row), changed: s.changed, changeId: changeIdOf.get(s.id) ?? null, row });
    }
    return out;
  }

  const store = {
    contract: c,
    get,

    /**
     * The records matching the contract's typed filters, newest first. A filter the contract does not have is refused.
     * `orMissing`: a record with none of a filtered fact is kept too, for the caller to name (searchWhere).
     */
    async find(businessId: number, filter: Record<string, unknown> = {}, opts: { orMissing?: boolean; /** Records taken off too (an import that puts one back by its key, G3.14b): each with its mark in bookkeeping. */ withRemoved?: boolean; /** The caller's own conditions on the contract's table (a listing in a file on file), ANDed with the filters. */ where?: SQL[] } = {}): Promise<Projection[] | { refused: string }> {
      // THE FIELDS HE ADDED ARE SEARCHED BY THEIR TYPES TOO (G3.12): `custom`, each filter run in SQL on its typed column.
        const unfit = await checkCustomFilter(businessId, [c, ...(c.fieldsFrom ? [{ name: c.fieldsFrom.entity, label: c.fieldsFrom.label }] : [])], filter.custom);
      if (unfit) return { refused: unfit };
      const where = searchWhere(c, filter, opts);
      if ("refused" in where) return where;
      const scoped = opts.withRemoved && c.scope ? inArray(c.scope.column, c.scope.values as unknown as string[]) : undefined;
      const conds: Array<SQL | undefined> = [eq(c.tenantColumn, businessId), opts.withRemoved ? scoped : c.where?.(), ...where.conds, ...(opts.where ?? [])];
      const db = await dbOrThrow();
      const rows = await db.select(c.readColumns as never).from(table).where(and(...conds)).orderBy(desc(c.idColumn)) as Array<Record<string, unknown>>;
      const out = rows.map(c.project);
      const custom = await customFor(businessId, c, out, db);
      for (const p of out) p.custom = custom.get(p.id) ?? {};
      return out;
    },

    /**
     * THE CONTRACT'S SEARCH, IN THE DATABASE, BEHIND THE WALL (the listing contract, 10-18): the records matching the
     * contract's typed filters (searchWhere), with the caller's own conditions on the same table (`where`), counted,
     * sorted and cut to a page in SQL, in one read-only transaction that has become the business's restricted role
     * (tenant.ts readInWall), so the database itself returns this business's rows alone. Grouped by a field (a town, a
     * ZIP), each group's count and, for a figure (`measure`), its average, lowest and highest over the records that state
     * it. `missing`: how many more records match every other filter and have none of a filtered fact (orMissing), to be
     * said, never dropped unseen. A filter the contract does not have, or a sort or group by no field of its kind, is
     * refused in his words; nothing is searched.
     */
    async search(businessId: number, filter: Record<string, unknown>, opts: SearchOpts = {}): Promise<SearchResult | { refused: string }> {
        const unfit = await checkCustomFilter(businessId, [c, ...(c.fieldsFrom ? [{ name: c.fieldsFrom.entity, label: c.fieldsFrom.label }] : [])], filter.custom);
      if (unfit) return { refused: unfit };
      const strict = searchWhere(c, filter);
      if ("refused" in strict) return strict;
      const loose = searchWhere(c, filter, { orMissing: true });
      if ("refused" in loose) return loose;
      const fieldOf = (name: string | undefined, kinds: string[], what: string): FieldDef | { refused: string } | null => {
        if (!name) return null;
        const d = c.fields[name];
        const ok = d && (kinds.indexOf(d.kind) >= 0 || (d.kind === "text" && kinds.indexOf("anyText") >= 0 && (c.facts[d.fact] as { match?: string }).match === "whole"));
        return ok ? d : { refused: `Nothing was searched: ${c.plural ?? `${c.label}s`} cannot be ${what} "${name}".` };
      };
      const sort = fieldOf(opts.sortBy, ["integer", "number", "date", "datetime"], "sorted by");
      if (sort && "refused" in sort) return sort;
      const group = fieldOf(opts.groupBy, ["enum", "boolean", "anyText"], "grouped by");
      if (group && "refused" in group) return group;
      const measure = fieldOf(opts.measure, ["integer", "number"], "measured by");
      if (measure && "refused" in measure) return measure;
      const base: Array<SQL | undefined> = [eq(c.tenantColumn, businessId), c.where?.(), ...(opts.where ?? [])];
      const { readInWall } = await import("../tenant");
      return readInWall(businessId, async (db) => {
        const countOf = async (conds: SQL[]) => Number(((await db.select({ n: sql<number>`count(*)::int` }).from(table).where(and(...base, ...conds))) as unknown as Array<{ n: number }>)[0]?.n ?? 0);
        const total = await countOf(strict.conds);
        const missing = strict.given.length ? (await countOf(loose.conds)) - total : 0;
        const order = opts.order === "asc" ? sql`asc` : sql`desc`;
        const rows = opts.countOnly || group ? [] : await db.select(c.readColumns as never).from(table).where(and(...base, ...strict.conds))
          .orderBy(...(sort ? [sql`${sort.column} ${order} nulls last`] : []), desc(c.idColumn))
          .limit(opts.limit ?? 1_000_000) as Array<Record<string, unknown>>; // rule4-ok: the caller's read option, every row when not given
        const out = rows.map(c.project);
        if (out.length) {
          const custom = await customFor(businessId, c, out, db as never);
          for (const p of out) p.custom = custom.get(p.id) ?? {};
        }
        let groups: SearchGroup[] | undefined;
        if (group) {
          const m = measure ? sql`${measure.column}` : null;
          const g = await db.select({
            value: sql<unknown>`${group.column}`, count: sql<number>`count(*)::int`,
            ...(m ? { stated: sql<number>`count(${m})::int`, avg: sql<number | null>`avg(${m})::float8`, min: sql<number | null>`min(${m})::float8`, max: sql<number | null>`max(${m})::float8` } : {}),
          }).from(table).where(and(...base, ...strict.conds)).groupBy(group.column).orderBy(sql`count(*) desc`, sql`${group.column} asc nulls last`) as Array<Record<string, unknown>>;
          groups = g.map((r) => ({ value: r.value ?? null, count: Number(r.count), ...(m ? { measure: { stated: Number(r.stated), avg: r.avg == null ? null : Number(r.avg), min: r.min == null ? null : Number(r.min), max: r.max == null ? null : Number(r.max) } } : {}) }));
        }
        return { total, missing, given: strict.given, rows: out, ...(groups ? { groups } : {}) };
      });
    },

    /** A new record from typed facts, checked first, written with its line on the record of changes in one transaction. */
    async create(businessId: number, rawInput: Record<string, unknown>, ctx: StoreCtx = {}): Promise<Written> {
      // The fields he added (G3.12) are checked against the fields on file, and the facts against the form.
      const split = await customOfInput(businessId, c, rawInput);
      if ("refused" in split) return { ok: false, refused: split.refused };
      const input = split.facts;
      const parsed = c.createSchema.safeParse(momentsTyped(c, input));
      if (!parsed.success) return { ok: false, refused: refusedWords(c, parsed.error.issues as never) };
      const data = parsed.data as Record<string, unknown>;
      const why = c.check(data, "create", Object.keys(data));
      if (why) return { ok: false, refused: `Nothing was changed: ${why}` };
      const away = await linkOutsideAccount(c, businessId, data, ctx.tx);
      if (away) return { ok: false, refused: `Nothing was changed: ${away}` };
      // THE SAME CREATE SENT AGAIN WITH ITS OWN KEY (G3.1): a record made under that key already is handed back, nothing written.
      if (ctx.idempotencyKey && !changeSet.getStore() && !undoing.getStore()) {
        const made = (await changesUnder(businessId, ctx.idempotencyKey)).find((r) => r.kind === c.changeKind && r.op === (ctx.op ?? "create"));
        if (made) {
          const again = await get(businessId, made.recordId);
          if (again) return { ok: true, id: again.id, before: null, after: again, changed: [], changeId: made.id, repeated: true };
        }
      }
      await notRepeated(businessId, ctx);
      let inCaller = false;
      try {
        return await inTransaction(ctx, async (tx, caller) => {
          inCaller = caller;
          const away = await parentOnFile(tx, businessId, data);
          if (away) return { ok: false as const, refused: away, missing: true as const };
          const values = { ...(ctx.columns ?? {}), [tenantKey]: businessId, ...c.toColumns(data), ...(c.create.derive?.(data) ?? {}) };
          const notOurs = outOfScope(values);
          if (notOurs) return { ok: false as const, refused: notOurs };
          if (!ctx.ifAbsent) return withCustom(tx, businessId, await insertLogged(tx, businessId, values, data, ctx), split.values, ctx);
          const [row] = await tx.insert(table).values(values as never).onConflictDoNothing().returning(c.readColumns as never) as Array<Record<string, unknown>>;
          if (!row) return { ok: false as const, refused: `That ${c.label} is already on file. Nothing was changed.`, exists: true as const };
          return withCustom(tx, businessId, await logCreate(tx, businessId, row, data, ctx), split.values, ctx);
        });
      } catch (e) {
        if (isUniqueClash(e) && !inCaller) return { ok: false, refused: `That ${c.label} is already on file. Nothing was changed.`, clash: true };
        throw e;
      }
    },

    /**
     * ONE RECORD PER IDENTITY, MADE OR FOUND (the listing slice, 10-17; a building per address and town, as
     * the deleted upsertProperty kept them): checked as a create; a record of this business with the same identity
     * (contract.upsert.by, derived from the facts) is found, else made. Found, the facts given are written over what is
     * on file as that put wrote them (never the identity's own facts or his notes, never a value `keeps` holds),
     * and that change is logged like any other; made, it is logged as a create. One transaction either way.
     */
    async upsert(businessId: number, input: Record<string, unknown>, ctx: StoreCtx = {}): Promise<Written> {
      const by = c.upsert?.by;
      if (!by) throw new Error(`entity store: ${c.name} has no identity to upsert by`);
      const parsed = c.createSchema.safeParse(momentsTyped(c, input));
      if (!parsed.success) return { ok: false, refused: refusedWords(c, parsed.error.issues as never) };
      const data = Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined));
      const why = c.check(data, "create", Object.keys(data));
      if (why) return { ok: false, refused: `Nothing was changed: ${why}` };
      const away = await linkOutsideAccount(c, businessId, data, ctx.tx);
      if (away) return { ok: false, refused: `Nothing was changed: ${away}` };
      const derived = c.create.derive?.(data) ?? {};
      const notOurs = outOfScope({ ...(ctx.columns ?? {}), ...c.toColumns(data), ...derived });
      if (notOurs) return { ok: false, refused: notOurs };
      const byColumn = (getTableColumns(c.table) as Record<string, AnyColumn>)[by];
      if (!byColumn || derived[by] == null) throw new Error(`entity store: ${c.name}'s identity ${by} is not derived from its facts`);
      await notRepeated(businessId, ctx);
      return inTransaction(ctx, async (tx) => {
        // Made when no record has this identity; a record made at the same moment by another call is found instead.
        const [made] = await tx.insert(table).values({ ...(ctx.columns ?? {}), [tenantKey]: businessId, ...c.toColumns(data), ...derived } as never)
          .onConflictDoNothing({ target: [c.tenantColumn, byColumn] as never }).returning(c.readColumns as never) as Array<Record<string, unknown>>;
        if (made) return { ...(await logCreate(tx, businessId, made, data, ctx)), created: true };
        const [found] = await tx.select(writeCols).from(table).where(and(eq(c.tenantColumn, businessId), eq(byColumn as never, derived[by] as never))).for("update").limit(1) as Array<Record<string, unknown>>;
        const [row, held] = split(found);
        if (!row) throw new Error(`entity store: ${c.name} clashed on ${by} and was not found`);
        const before = c.project(row);
        const onFile = flatFields(c, before);
        const set: Record<string, unknown> = {};
        const changed: string[] = [];
        const notWrittenOver: NotWrittenOver[] = [];
        const never = new Set<string>((c.upsert?.never ?? []) as string[]);
        for (const [name, v] of Object.entries(data)) {
          const d = c.fields[name];
          // A null given is no value stated: the record found keeps what it has.
          if (!d || never.has(d.fact) || v === null) continue;
          const keep = (c.upsert?.keeps as Record<string, (stored: unknown) => boolean> | undefined)?.[d.fact];
          if (keep && keep(row[d.key])) continue;
          const value = c.toColumns({ [name]: v })[d.key];
          if (sameValue(row[d.key], value) || sameValue(onFile[name], v)) continue;
          // NEVER WRITTEN OVER IN SILENCE (phase 1): a record found by its identity takes the facts it has none of; a value
          // that differs from one it keeps (a stored value its contract reads, or one kept before it was typed) stays, and is
          // handed back to be asked.
          if (row[d.key] !== null && row[d.key] !== undefined) {
            notWrittenOver.push({ entity: c.name, recordLabel: before.label, recordId: before.id, field: name, label: c.fieldLabel(name), stored: onFile[name] ?? row[d.key], given: v });
            continue;
          }
          set[d.key] = value;
          changed.push(name);
        }
        heldBack.getStore()?.push(...notWrittenOver);
        // The record's bookkeeping given with it (an import's reference, that he manages it) is kept on the one found too.
        for (const [k, v] of Object.entries(ctx.columns ?? {})) if (!factKeys.has(k) && v !== undefined && v !== null && !sameValue(row[k], v)) set[k] = v;
        // As the old put did: a building found is touched, so the newest worked on is first.
        if ("updatedAt" in row) set.updatedAt = new Date();
        // FOUND TAKEN OFF, IT IS PUT BACK (G3.14b, 10-17): a record marked removed is still its identity's one row (the
        // unique key holds it), so the same identity given again brings it back, with its own "restore" line.
        const markKey = c.removable ? keyOn(c.table, c.removable.column) : null;
        const restoring = !!markKey && row[markKey] != null;
        if (restoring) set[markKey!] = null;
        const [wrote] = await tx.update(table).set(set as never).where(and(eq(c.tenantColumn, businessId), eq(c.idColumn, before.id))).returning(writeCols) as Array<Record<string, unknown>>;
        const [next, heldNext] = split(wrote);
        await keepWords(tx, businessId, [{ id: before.id, set }], ctx);
        const after = c.project(next);
        let changeId: number | null = null;
        if (restoring) changeId = (await markLine(tx, businessId, before.id, row, "restore", ctx))?.id ?? null;
        if (changed.length) {
          const [log] = await tx.insert(recordChanges).values(changeLine(businessId, before.id, row, next, changed, { ...ctx, op: "update" }, held, heldNext) as never).returning({ id: recordChanges.id });
          waitingRecheck(businessId, c.changeKind);
          changeId = log?.id ?? null;
        }
        return { ok: true as const, id: before.id, before, after, changed, changeId, row: next, created: false, ...(restoring ? { restored: true } : {}), ...(notWrittenOver.length ? { notWrittenOver } : {}) };
      });
    },

    /**
     * WORDS TAKEN OUT, AT HIS ASK (the erase door, R3 11-05; L124): the facts given written over these rows of this business in one
     * update, and one line each on the record of changes saying which facts were erased, never their words (before and after hold
     * only ERASED_LINE). An erase is never undone. The rows' earlier lines are blanked by eraseChangeLines. In the caller's
     * transaction when it has one. Returns the ids written.
     */
    async erase(businessId: number, ids: number[], values: Record<string, unknown>, ctx: StoreCtx = {}): Promise<number[]> {
      if (!ids.length) return [];
      const set: Record<string, unknown> = {};
      for (const [name, v] of Object.entries(values)) {
        const d = c.fields[name];
        if (!d) throw new Error(`entity store: ${c.name} has no fact ${name} to erase`);
        set[d.key] = v;
      }
      return inTransaction(ctx, async (tx) => {
        const done = await tx.update(table).set(set as never).where(and(eq(c.tenantColumn, businessId), inArray(c.idColumn as never, ids))).returning({ id: c.idColumn as never }) as Array<{ id: number }>;
        if (done.length) {
          const named = Object.fromEntries(Object.keys(values).map((k) => [k, ERASED_LINE]));
          await tx.insert(recordChanges).values(done.map((r) => ({
            businessId, kind: c.changeKind, recordId: r.id, op: "erase", patch: named, before: ERASED_LINE, after: ERASED_LINE,
            said: null, status: "applied", appliedAt: new Date(), threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf(ctx),
          })) as never);
          waitingRecheck(businessId, c.changeKind);
        }
        return done.map((r) => r.id);
      });
    },

    /**
     * ONE ROW PER PLACE, MADE OR WRITTEN OVER (contract.put, R3 11-05): the update-or-insert on the table's unique key. Checked as a
     * create. No row of that key: made, logged as a create. A row of this business holds it: locked, and each fact given written over
     * what it holds (nulls included; never `never`, never a value `keeps` holds), with the bookkeeping columns given; put back when
     * taken off; logged as an update of the facts that moved. A row of another business holds the key: refused, nothing written.
     * One transaction, the caller's when it has one.
     */
    async put(businessId: number, input: Record<string, unknown>, ctx: StoreCtx = {},
      /** The facts this door owns on a row found (a derived feed refreshes its own, never his): only these are written over; all are written on a row made. */
      opts: { over?: readonly string[] } = {}): Promise<Written> {
      const p = c.put;
      if (!p) throw new Error(`entity store: ${c.name} declares no put (its unique key)`);
      // A null given is that place holding none now: a stated clear (nullsStated), as update takes one by its name; the rest checked as a create.
      const required = new Set<string>((c.create.required ?? []) as string[]);
      const cleared = Object.keys(input).filter((k) => input[k] === null && c.fields[k] && !required.has(k));
      // parse-only: membership in a typed list of our own field names
      const given = Object.fromEntries(Object.entries(input).filter(([k]) => !cleared.includes(k)));
      const parsed = c.createSchema.safeParse(momentsTyped(c, given));
      if (!parsed.success) return { ok: false, refused: refusedWords(c, parsed.error.issues as never) };
      const data = { ...Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined)), ...Object.fromEntries(cleared.map((k) => [k, null])) };
      const why = c.check(data, "create", Object.keys(data));
      if (why) return { ok: false, refused: `Nothing was changed: ${why}` };
      const away = await linkOutsideAccount(c, businessId, data, ctx.tx);
      if (away) return { ok: false, refused: `Nothing was changed: ${away}` };
      const derived = c.create.derive?.(data) ?? {};
      const values = { ...(ctx.columns ?? {}), [tenantKey]: businessId, ...c.toColumns(data), ...derived };
      const notOurs = outOfScope(values);
      if (notOurs) return { ok: false, refused: notOurs };
      const cols = getTableColumns(c.table) as Record<string, AnyColumn>;
      const on = p.on.map((k) => {
        if (!cols[k]) throw new Error(`entity store: ${c.name}'s put key ${k} is no column of its table`);
        if (values[k] == null) throw new Error(`entity store: ${c.name}'s put key ${k} was not given`);
        return [k, cols[k]] as const;
      });
      await notRepeated(businessId, ctx);
      return inTransaction(ctx, async (tx) => {
        const away = await parentOnFile(tx, businessId, data);
        if (away) return { ok: false as const, refused: away, missing: true as const };
        const [made] = await tx.insert(table).values(values as never)
          .onConflictDoNothing({ target: on.map(([, col]) => col) as never }).returning(c.readColumns as never) as Array<Record<string, unknown>>;
        if (made) return { ...(await logCreate(tx, businessId, made, data, ctx)), created: true };
        const [found] = await tx.select(writeCols).from(table)
          .where(and(eq(c.tenantColumn, businessId), ...on.map(([k, col]) => eq(col as never, values[k] as never)))).for("update").limit(1) as Array<Record<string, unknown>>;
        if (!found) return { ok: false as const, refused: `That ${c.label} is not on file. Nothing was changed.`, missing: true as const };
        const [row, held] = split(found);
        const before = c.project(row);
        const never = new Set<string>((p.never ?? []) as string[]);
        const keeps = (p.keeps ?? {}) as Record<string, (stored: unknown) => boolean>;
        const keyCols = new Set(p.on);
        const set: Record<string, unknown> = {};
        const changed: string[] = [];
        for (const [name, v] of Object.entries(data)) {
          const d = c.fields[name];
          if (!d || never.has(d.fact) || keyCols.has(d.key)) continue;
          // parse-only: membership in a typed list of our own field names
          if (opts.over && !opts.over.includes(name) && !opts.over.includes(d.fact)) continue;
          if (keeps[d.fact]?.(row[d.key])) continue;
          const value = c.toColumns({ [name]: v })[d.key] ?? null;
          if (sameValue(row[d.key], value)) continue;
          set[d.key] = value;
          changed.push(name);
        }
        // The bookkeeping given with it, and what the facts derive, kept on the row found too (never logged as facts).
        for (const [k, v] of Object.entries({ ...(ctx.columns ?? {}), ...derived })) if (!factKeys.has(k) && !keyCols.has(k) && k !== tenantKey && v !== undefined && !sameValue(row[k], v)) set[k] = v;
        const markKey = c.removable ? keyOn(c.table, c.removable.column) : null;
        const restoring = !!markKey && row[markKey] != null;
        if (restoring) set[markKey!] = null;
        if (!Object.keys(set).length) return { ok: true as const, id: before.id, before, after: before, changed: [], changeId: null, row, created: false };
        if ("updatedAt" in row && !("updatedAt" in set)) set.updatedAt = new Date();
        const [wrote] = await tx.update(table).set(set as never).where(and(eq(c.tenantColumn, businessId), eq(c.idColumn, before.id))).returning(writeCols) as Array<Record<string, unknown>>;
        const [next, heldNext] = split(wrote);
        await keepWords(tx, businessId, [{ id: before.id, set }], ctx);
        let changeId: number | null = null;
        if (restoring) changeId = (await markLine(tx, businessId, before.id, row, "restore", ctx))?.id ?? null;
        if (changed.length) {
          const [log] = await tx.insert(recordChanges).values(changeLine(businessId, before.id, row, next, changed, { ...ctx, op: "update" }, held, heldNext) as never).returning({ id: recordChanges.id });
          waitingRecheck(businessId, c.changeKind);
          changeId = log?.id ?? null;
        }
        return { ok: true as const, id: before.id, before, after: c.project(next), changed, changeId, row: next, created: false, ...(restoring ? { restored: true } : {}) };
      });
    },

    /**
     * THE IDENTITY A RECORD IS FOUND BY, FROM THE FACTS GIVEN (upsert's own: contract.upsert.by, derived from the facts as upsert
     * parses them); null when the facts are refused by its form or derive none. Pure. So a caller of upsertMany can tell which of
     * its records meet the same row before anything is written.
     */
    identityOf(input: Record<string, unknown>): string | null {
      const by = c.upsert?.by;
      if (!by) throw new Error(`entity store: ${c.name} has no identity to upsert by`);
      const parsed = c.createSchema.safeParse(momentsTyped(c, input));
      if (!parsed.success) return null;
      const v = (c.create.derive?.(Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, x]) => x !== undefined))) ?? {})[by];
      return v == null ? null : String(v);
    },

    /**
     * MANY RECORDS, EACH ONE PER IDENTITY, MADE OR FOUND AT ONCE (fix 3, the owner's go 10-21: a report's 132 buildings were put on
     * file by 132 upserts, one statement after another, inside the save's one transaction). Each one checked exactly as upsert
     * checks one, in memory; then for all of them: the ones no record has, made in one insert (a record made by the same identity
     * at the same moment is found instead); the ones on file found and locked in one select, and each written as upsert writes one
     * (the facts it has none of; never the identity's own facts or his notes, never a value `keeps` holds; a value that differs not
     * written, handed back as NotWrittenOver; the bookkeeping given; touched; put back when taken off), all in one update; every
     * line on the record of changes in one insert, each under its own key; each new word of an open list kept where it was first
     * used. EACH IDENTITY ONCE PER CALL: two records of one identity are two calls in a row (the second finds the first). One
     * result per item, in order. In the caller's transaction when it has one.
     */
    async upsertMany(businessId: number, items: Array<{ input: Record<string, unknown>; said?: string; key?: string }>, ctx: StoreCtx = {}): Promise<Written[]> {
      const by = c.upsert?.by;
      if (!by) throw new Error(`entity store: ${c.name} has no identity to upsert by`);
      const byColumn = (getTableColumns(c.table) as Record<string, AnyColumn>)[by];
      type Ready = { data: Record<string, unknown>; values: Record<string, unknown>; identity: string };
      const ready: Array<Ready | { refused: string }> = items.map((it) => {
        const parsed = c.createSchema.safeParse(momentsTyped(c, it.input));
        if (!parsed.success) return { refused: refusedWords(c, parsed.error.issues as never) };
        const data = Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined));
        const why = c.check(data, "create", Object.keys(data));
        if (why) return { refused: `Nothing was changed: ${why}` };
        const derived = c.create.derive?.(data) ?? {};
        const notOurs = outOfScope({ ...(ctx.columns ?? {}), ...c.toColumns(data), ...derived });
        if (notOurs) return { refused: notOurs };
        if (!byColumn || derived[by] == null) throw new Error(`entity store: ${c.name}'s identity ${by} is not derived from its facts`);
        return { data, values: { ...(ctx.columns ?? {}), [tenantKey]: businessId, ...c.toColumns(data), ...derived }, identity: String(derived[by]) };
      });
      for (let i = 0; i < ready.length; i++) {
        const r = ready[i];
        const away = "data" in r ? await linkOutsideAccount(c, businessId, r.data, ctx.tx) : null;
        if (away) ready[i] = { refused: `Nothing was changed: ${away}` };
      }
      const at = ready.flatMap((r, i) => ("identity" in r ? [i] : []));
      const identities = at.map((i) => (ready[i] as Ready).identity);
      if (new Set(identities).size !== identities.length) throw new Error(`entity store: ${c.name} upsertMany takes each identity once (two of one identity are two calls in a row)`);
      await notRepeated(businessId, ctx);
      return inTransaction(ctx, async (tx) => {
        const out: Written[] = ready.map((r) => ("refused" in r ? { ok: false as const, refused: r.refused } : { ok: false as const, refused: "" }));
        if (!at.length) return out;
        const lineCtx = (i: number): StoreCtx => ({ ...ctx, said: items[i].said ?? ctx.said, idempotencyKey: items[i].key });
        const read = { ...(writeCols as Record<string, unknown>), [by]: byColumn } as never;
        // 1. Made where no record has the identity, in one insert; one made meanwhile by another call is found instead (step 2).
        const madeOf = new Map<string, Record<string, unknown>>();
        const width = Math.max(1, ...at.map((i) => Object.keys((ready[i] as Ready).values).length));
        const per = Math.max(1, Math.floor(30_000 / width));
        for (let k = 0; k < at.length; k += per) {
          const made = await tx.insert(table).values(at.slice(k, k + per).map((i) => (ready[i] as Ready).values) as never)
            .onConflictDoNothing({ target: [c.tenantColumn, byColumn] as never }).returning(read) as Array<Record<string, unknown>>;
          for (const row of made) madeOf.set(String(row[by]), split(row)[0]);
        }
        // 2. Found: every record on file by its identity, read and locked in one select.
        const finding = at.filter((i) => !madeOf.has((ready[i] as Ready).identity));
        const foundOf = new Map<string, Record<string, unknown>>();
        const heldFound = new Map<string, Record<string, unknown>>();
        for (let k = 0; k < finding.length; k += 5000) {
          const keys = finding.slice(k, k + 5000).map((i) => (ready[i] as Ready).identity);
          for (const r of await tx.select(read).from(table).where(and(eq(c.tenantColumn, businessId), inList(byColumn as never, keys as never))).for("update") as Array<Record<string, unknown>>) {
            const [row, held] = split(r);
            foundOf.set(String(row[by]), row);
            if (held) heldFound.set(String(row[by]), held);
          }
        }
        const never = new Set<string>((c.upsert?.never ?? []) as string[]);
        const keeps = c.upsert?.keeps as Record<string, (stored: unknown) => boolean> | undefined;
        const markKey = c.removable ? keyOn(c.table, c.removable.column) : null;
        type Found = { i: number; row: Record<string, unknown>; before: Projection; set: Record<string, unknown>; changed: string[]; notWrittenOver: NotWrittenOver[]; restoring: boolean };
        const found: Found[] = [];
        for (const i of finding) {
          const r = ready[i] as Ready;
          const row = foundOf.get(r.identity);
          if (!row) throw new Error(`entity store: ${c.name} clashed on ${by} and was not found`);
          const before = c.project(row);
          const onFile = flatFields(c, before);
          const set: Record<string, unknown> = {};
          const changed: string[] = [];
          const notWrittenOver: NotWrittenOver[] = [];
          for (const [name, v] of Object.entries(r.data)) {
            const d = c.fields[name];
            // A null given is no value stated: the record found keeps what it has.
            if (!d || never.has(d.fact) || v === null) continue;
            const keep = keeps?.[d.fact];
            if (keep && keep(row[d.key])) continue;
            const value = c.toColumns({ [name]: v })[d.key];
            if (sameValue(row[d.key], value) || sameValue(onFile[name], v)) continue;
            // Never written over in silence: a value that differs from one it keeps stays, and is handed back to be asked.
            if (row[d.key] !== null && row[d.key] !== undefined) {
              notWrittenOver.push({ entity: c.name, recordLabel: before.label, recordId: before.id, field: name, label: c.fieldLabel(name), stored: onFile[name] ?? row[d.key], given: v });
              continue;
            }
            set[d.key] = value;
            changed.push(name);
          }
          for (const [k, v] of Object.entries(ctx.columns ?? {})) if (!factKeys.has(k) && v !== undefined && v !== null && !sameValue(row[k], v)) set[k] = v;
          if ("updatedAt" in row) set.updatedAt = new Date();
          const restoring = !!markKey && row[markKey] != null;
          if (restoring) set[markKey!] = null;
          found.push({ i, row, before, set, changed, notWrittenOver, restoring });
        }
        // Each one's differences handed back in the order given, as upsert hands back each.
        heldBack.getStore()?.push(...found.slice().sort((a, b) => a.i - b.i).flatMap((f) => f.notWrittenOver));
        // 3. Every found one written in one update, and read back in one select.
        await setByIds(tx, businessId, found.map((f) => ({ id: f.before.id, set: f.set })));
        const next = new Map<number, Record<string, unknown>>();
        const heldNext = new Map<number, Record<string, unknown>>();
        for (let k = 0; k < found.length; k += 5000) {
          const ids = found.slice(k, k + 5000).map((f) => f.before.id);
          for (const r of await tx.select(writeCols).from(table).where(and(eq(c.tenantColumn, businessId), inList(c.idColumn, ids))) as Array<Record<string, unknown>>) {
            const [row, held] = split(r);
            next.set(c.project(row).id, row);
            if (held) heldNext.set(Number(row[idKey]), held);
          }
        }
        // 4. The new words of open lists, kept where each was first used; every line, in the order given, in one insert.
        const foundAt = new Map(found.map((f) => [f.i, f] as const));
        const words: Array<{ id: number; set: Record<string, unknown>; key?: string }> = [];
        const lines: Array<{ i: number; restore?: true; line: Record<string, unknown> }> = [];
        for (const i of at) {
          const made = madeOf.get((ready[i] as Ready).identity);
          if (made) {
            words.push({ id: c.project(made).id, set: made, key: items[i].key });
            lines.push({ i, line: createLineOf(businessId, made, lineCtx(i)) });
            continue;
          }
          const f = foundAt.get(i)!;
          words.push({ id: f.before.id, set: f.set, key: items[i].key });
          if (f.restoring) lines.push({ i, restore: true, line: markLineOf(businessId, f.before.id, f.row, "restore", lineCtx(i)) });
          if (f.changed.length) lines.push({ i, line: changeLine(businessId, f.before.id, f.row, next.get(f.before.id)!, f.changed, { ...lineCtx(i), op: "update" }, heldFound.get((ready[i] as Ready).identity), heldNext.get(f.before.id)) });
        }
        await keepWords(tx, businessId, words, ctx, true);
        const ids: number[] = [];
        for (let k = 0; k < lines.length; k += 2000) ids.push(...(await tx.insert(recordChanges).values(lines.slice(k, k + 2000).map((l) => l.line) as never).returning({ id: recordChanges.id })).map((r) => r.id));
        waitingRecheck(businessId, c.changeKind);
        // Each one's change: its create, else its update, else its restore (as upsert gives it).
        const changeIdOf = new Map<number, number>();
        lines.forEach((l, n) => { if (!l.restore || !changeIdOf.has(l.i)) changeIdOf.set(l.i, ids[n]); });
        for (const i of at) {
          const made = madeOf.get((ready[i] as Ready).identity);
          if (made) { out[i] = { ok: true, id: c.project(made).id, before: null, after: c.project(made), changed: Object.keys((ready[i] as Ready).data), changeId: changeIdOf.get(i) ?? null, row: made, created: true }; continue; }
          const f = foundAt.get(i)!;
          const row = next.get(f.before.id)!;
          out[i] = { ok: true, id: f.before.id, before: f.before, after: c.project(row), changed: f.changed, changeId: changeIdOf.get(i) ?? null, row, created: false,
            ...(f.restoring ? { restored: true } : {}), ...(f.notWrittenOver.length ? { notWrittenOver: f.notWrittenOver } : {}) };
        }
        return out;
      });
    },

    /**
     * Some facts of one record changed: the patch checked against the update form, then the record's own rules on the
     * facts it would hold; every changed column written and logged in one transaction. A fact given as it already is
     * changes nothing and logs nothing.
     */
    async update(businessId: number, id: number, rawPatch: Record<string, unknown>, ctx: UpdateCtx = {}): Promise<Written> {
      // The fields he added (G3.12), checked against the fields on file; written with the facts, in one transaction.
      // A fact its own doors keep is no fact of the form: its none goes with the row's columns, as before it was declared (keptByDoors).
      const keptHere = (c.keptByDoors ?? {}) as Record<string, string>;
      // AN UNDO TAKES OFF WHAT ITS CHANGE PUT ON, A DOOR'S FACT TOO: it puts back the value on that change's own line (its `before`), whoever wrote it.
      const clears = new Set((ctx.clear ?? []).filter((k) => undoing.getStore() || !(c.fields[k] && keptHere[c.fields[k].fact])));
      const split = await customOfInput(businessId, c, rawPatch, clears);
      if ("refused" in split) return { ok: false, refused: split.refused };
      const patch = split.facts;
      const custom = split.values;
      // WRITING NEVER CLEARS: a fact is taken off only when the write names it (UpdateCtx.clear); a null for a fact
      // it does not name is no value stated, and what is on file stays. Every other value is checked against its form.
      const cleared = Array.from(new Set([
        ...Object.keys(patch).filter((k) => patch[k] === null && c.fields[k] && clears.has(k)),
        ...Array.from(clears).filter((k) => c.fields[k] && !(k in patch)),
      ]));
      const given = Object.fromEntries(Object.entries(patch).filter(([k, v]) => cleared.indexOf(k) < 0 && !(v === null && c.fields[k])));
      // Only nones for facts it did not name: nothing stated, so nothing changes, and that is no refusal (a rebuilt record that
      // has nothing for a fact is no fault of its caller).
      const onlyUnstated = Object.keys(patch).some((k) => patch[k] === null && c.fields[k] && cleared.indexOf(k) < 0);
      const form = ctx.domain ? c.domainSchema : c.updateSchema;
      const parsed = form.safeParse(momentsTyped(c, given));
      if (!parsed.success) return { ok: false, refused: refusedWords(c, parsed.error.issues as never) };
      const forbidden = !ctx.domain ? cleared.find((k) => c.update.forbidden?.[c.fields[k].fact as never]) : undefined;
      if (forbidden) return { ok: false, refused: `Nothing was changed: the ${c.fieldLabel(forbidden)} is changed by its own door.` };
      const data: Record<string, unknown> = { ...Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined)), ...Object.fromEntries(cleared.map((k) => [k, null])) };
      const columns = ctx.columns && Object.keys(ctx.columns).length ? ctx.columns : null;
      if (!Object.keys(data).length && !custom.length && !columns && ctx.expectVersion == null && !onlyUnstated) return { ok: false, refused: `Nothing was changed: no fact of the ${c.label} was given.` };
      const [row] = await (await dbOrThrow()).select(c.readColumns as never).from(table).where(ctx.domain ? anyOf(businessId, id) : one(businessId, id)).limit(1) as Array<Record<string, unknown>>;
      const current = row ? c.project(row) : null;
      if (!current) return { ok: false, refused: `That ${c.label} is not on file. Nothing was changed.`, missing: true };
      if (!Object.keys(data).length) return writeLogged(businessId, id, {}, { ...ctx, custom });
      // The rules read the facts it would hold, flattened as the fields are.
      const merged: Record<string, unknown> = { ...flatFields(c, current), ...data };
      const why = c.check(merged, "update", Object.keys(data));
      if (why) return { ok: false, refused: `Nothing was changed: ${why}` };
      const away = await linkOutsideAccount(c, businessId, data, ctx.tx);
      if (away) return { ok: false, refused: `Nothing was changed: ${away}` };
      const values = { ...c.toColumns(data), ...(c.update.derive?.(merged, Object.keys(data)) ?? {}) };
      return writeLogged(businessId, id, values, { ...ctx, custom });
    },

    /**
     * A WRITE GIVEN AS COLUMNS (retire-legacy, 10-17): the one way a door that keeps a record by its columns (a deal's
     * title, suite, size, notes, stage list) writes one of this entity's records. Each column that is a fact is checked
     * and logged as the update form (or, with `domain`, the domain form) takes it; the rest are the record's bookkeeping,
     * written in the same statement (UpdateCtx.columns). A refusal is returned in his words; nothing is written.
     */
    async write(businessId: number, id: number, values: Record<string, unknown>, ctx: UpdateCtx = {}): Promise<Written> {
      const { facts, columns } = factsOfColumns(c, values, ctx.columns);
      // The facts it takes off, named by their columns' keys or by their names (UpdateCtx.clear), as the update names them.
      return store.update(businessId, id, facts, { ...ctx, columns, ...(ctx.clear ? { clear: ctx.clear.map((k) => c.fieldByKey[k] ?? k) } : {}) });
    },

    /**
     * A NEW RECORD GIVEN AS COLUMNS (G3.15): the one way a door that makes a record from its columns (an upload, a photo, a
     * made document) makes one of this entity's records. Each column that is a fact is checked by the create form and logged
     * as the create; the rest are the record's bookkeeping, written in the same statement (StoreCtx.columns). A fact given
     * as none is left out (none kept). A refusal is returned in his words; nothing is written.
     */
    async add(businessId: number, values: Record<string, unknown>, ctx: StoreCtx = {}): Promise<Written> {
      const { facts, columns } = factsOfColumns(c, values, ctx.columns);
      const given = Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== null));
      return store.create(businessId, given, { ...ctx, columns });
    },

    /**
     * A RECORD ALREADY ON FILE, GIVEN FACTS BESIDE ANOTHER WRITE (phase 1, 10-17: the deal's open op on a listing whose building is
     * on file): checked as an update; each fact it has none of is written, with its change line; a fact that differs from a
     * value it keeps is not written and is handed back (NotWrittenOver), as upsert does for a record found by its identity.
     * The identity's own facts (upsert.never) and a value `keeps` holds are left as they are. One transaction, its caller's
     * when it has one.
     */
    async fill(businessId: number, id: number, rawInput: Record<string, unknown>, ctx: StoreCtx & {
      /**
       * A READING OF A FILE: each value it gives that differs from a value on file
       * is kept as on file and its difference is logged, typed, on the record of changes (op "differs", status "noted": the
       * fact, the value on file and the value read), in the same transaction, so the finish names it and it is never lost.
       */
      noteDifferences?: boolean } = {}): Promise<Written> {
      const { custom: customIn, ...rest } = rawInput;
      // A null or blank given is no value stated: it neither writes nor differs.
      const input = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== undefined && !(typeof v === "string" && v.trim() === "")));
      const parsed = c.updateSchema.safeParse(momentsTyped(c, input));
      if (!parsed.success) return { ok: false, refused: refusedWords(c, parsed.error.issues as never) };
      const data = Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null));
      const split = customIn !== undefined && customIn !== null ? await customOfInput(businessId, c, { custom: customIn }) : { facts: {}, values: [] as PreparedValue[] };
      if ("refused" in split) return { ok: false, refused: split.refused };
      const current = await get(businessId, id);
      if (!current) return { ok: false, refused: `That ${c.label} is not on file. Nothing was changed.`, missing: true };
      const onFile = flatFields(c, current);
      const never = new Set<string>((c.upsert?.never ?? []) as string[]);
      const toWrite: Record<string, unknown> = {};
      const notWrittenOver: NotWrittenOver[] = [];
      for (const [name, v] of Object.entries(data)) {
        const d = c.fields[name];
        if (!d || never.has(d.fact) || sameValue(onFile[name], v)) continue;
        const keep = (c.upsert?.keeps as Record<string, (stored: unknown) => boolean> | undefined)?.[d.fact];
        if (keep && keep(c.toColumns({ [name]: onFile[name] })[d.key])) continue;
        if (onFile[name] != null || current.untyped[d.fact] != null) {
          notWrittenOver.push({ entity: c.name, recordLabel: current.label, recordId: id, field: name, label: c.fieldLabel(name), stored: onFile[name] ?? current.untyped[d.fact], given: v });
          continue;
        }
        toWrite[name] = v;
      }
      // THE FIELDS HE ADDED, THE SAME WAY: one with no value on the record is written; one with another value stays, its difference said.
      const customToWrite: PreparedValue[] = [];
      for (const pv of split.values) {
        if (pv.value === null) continue;
        const had = current.custom?.[pv.def.key];
        if (had == null || had.value == null) { customToWrite.push(pv); continue; }
        if (sameValue(had.value, pv.value)) continue;
        notWrittenOver.push({ entity: c.name, recordLabel: current.label, recordId: id, field: pv.def.key, label: pv.def.label, stored: had.value, given: pv.value });
      }
      heldBack.getStore()?.push(...notWrittenOver);
      const noted = ctx.noteDifferences ? notWrittenOver : [];
      const logNoted = async (tx: Db) => {
        if (!noted.length) return;
        await tx.insert(recordChanges).values(noted.map((n) => ({
          businessId, kind: c.changeKind, recordId: id, op: "differs", status: "noted",
          patch: { [n.field]: n.given }, before: { [n.field]: n.stored }, after: { [n.field]: n.stored },
          said: ctx.said ?? null, threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf(ctx),
        })) as never);
        // no re-check: a value noted as differing, not a change
      };
      if (!Object.keys(toWrite).length && !customToWrite.length) {
        if (noted.length) await inTransaction(ctx, (tx) => logNoted(tx));
        return { ok: true, id, before: current, after: current, changed: [], changeId: null, ...(notWrittenOver.length ? { notWrittenOver } : {}) };
      }
      const merged: Record<string, unknown> = { ...onFile, ...toWrite };
      const why = c.check(merged, "update", Object.keys(toWrite));
      if (why) return { ok: false, refused: `Nothing was changed: ${why}` };
      const away = await linkOutsideAccount(c, businessId, toWrite, ctx.tx);
      if (away) return { ok: false, refused: `Nothing was changed: ${away}` };
      const values = Object.keys(toWrite).length ? { ...c.toColumns(toWrite), ...(c.update.derive?.(merged, Object.keys(toWrite)) ?? {}) } : {};
      const w = await inTransaction(ctx, async (tx) => {
        const out = await writeLogged(businessId, id, values, { ...ctx, tx, custom: customToWrite });
        if (out.ok) await logNoted(tx);
        return out;
      });
      return w.ok && notWrittenOver.length ? { ...w, notWrittenOver } : w;
    },

    /**
     * A RECORD TAKEN OFF, MARKED, NEVER WIPED (G3.1, 10-17; rule 5), only for a contract that says it may be (EntitySpec.removable):
     * its column stamped with the moment and its line on the record of changes, in one transaction; the line keeps the record
     * whole (its `before`). From then on it is out of every read of the store. Another business's id is "not on file".
     */
    async remove(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
      return mark(businessId, id, true, ctx);
    },

    /** A RECORD TAKEN OFF, PUT BACK (G3.1): its mark cleared, with its line; the undo of a removal, or the same one added again. */
    async restore(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
      return mark(businessId, id, false, ctx);
    },

    /**
     * MANY NEW RECORDS AT ONCE (the owner's order, 10-20: "make the save instant"; 458 rows of a file took 80 s, one round trip
     * after another). Each one checked exactly as create checks one (the fields he added against the fields on file, the create
     * form, the record's own rules, its scope, its parent on file), in memory; then every one that passed is written in a few
     * statements for all: the rows (one insert, a row already on file by its unique key skipped and said), every line on the
     * record of changes (one insert, each under its own key), and the fields he added (customFields.ts writeValuesMany) with
     * their lines. `matchBy`: the columns that tell the rows written back apart (a listing's key). With `check`, nothing is
     * written: each one's refusal, or ok. One result per item, in order. In the caller's transaction when it has one.
     */
    async createMany(businessId: number, items: Array<{ input: Record<string, unknown>; said?: string; key?: string; columns?: Record<string, unknown> }>,
      ctx: StoreCtx & { matchBy: string[]; check?: boolean }): Promise<Written[]> {
      const defs = items.some((i) => i.input.custom != null) ? await fieldsOf(businessId, c.name) : [];
      type Ready = { values: Record<string, unknown>; data: Record<string, unknown>; custom: PreparedValue[] };
      const ready: Array<Ready | { refused: string }> = items.map((it) => {
        const { custom, ...facts } = it.input;
        const cu = checkCustom(defs, c.label, custom);
        if ("refused" in cu) return { refused: cu.refused };
        const parsed = c.createSchema.safeParse(momentsTyped(c, facts));
        if (!parsed.success) return { refused: refusedWords(c, parsed.error.issues as never) };
        const data = parsed.data as Record<string, unknown>;
        const why = c.check(data, "create", Object.keys(data));
        if (why) return { refused: `Nothing was changed: ${why}` };
        const values = { ...(ctx.columns ?? {}), ...(it.columns ?? {}), [tenantKey]: businessId, ...c.toColumns(data), ...(c.create.derive?.(data) ?? {}) };
        const notOurs = outOfScope(values);
        return notOurs ? { refused: notOurs } : { values, data, custom: cu.values };
      });
      for (let i = 0; i < ready.length; i++) {
        const r = ready[i];
        const away = "data" in r ? await linkOutsideAccount(c, businessId, r.data, ctx.tx) : null;
        if (away) ready[i] = { refused: `Nothing was changed: ${away}` };
      }
      await notRepeated(businessId, ctx);
      return inTransaction(ctx, async (tx) => {
        // Its parent on file, for all at once: a record of a parent this business does not have is "not on file".
        if (c.parent) {
          const p = c.parent.to();
          const fact = c.parent.fact;
          const asked = Array.from(new Set(ready.flatMap((r) => ("data" in r && typeof r.data[fact] === "number" ? [r.data[fact] as number] : []))));
          const there = new Set(asked.length ? (await tx.select({ id: p.idColumn as never }).from(p.table as never).where(and(eq(p.tenantColumn, businessId), inList(p.idColumn, asked), p.where()) as SQL) as Array<{ id: number }>).map((r) => Number(r.id)) : []);
          ready.forEach((r, i) => { if ("data" in r && typeof r.data[fact] === "number" && !there.has(r.data[fact] as number)) ready[i] = { refused: `That ${p.label} is not on file. Nothing was changed.` }; });
        }
        const out: Written[] = ready.map((r) => ("refused" in r ? { ok: false as const, refused: r.refused } : { ok: true as const, id: 0, before: null, after: null as never, changed: [], changeId: null }));
        if (ctx.check) return out;
        const at = ready.flatMap((r, i) => ("values" in r ? [i] : []));
        if (!at.length) return out;
        const keyOf = (row: Record<string, unknown>) => ctx.matchBy.map((k) => String(row[k] ?? "")).join("\u0000");
        const byKey = new Map(at.map((i) => [keyOf((ready[i] as Ready).values), i] as const));
        const width = Math.max(1, ...at.map((i) => Object.keys((ready[i] as Ready).values).length));
        const per = Math.max(1, Math.floor(30_000 / width));
        const rowOf = new Map<number, Record<string, unknown>>();
        for (let k = 0; k < at.length; k += per) {
          const made = await tx.insert(table).values(at.slice(k, k + per).map((i) => (ready[i] as Ready).values) as never).onConflictDoNothing().returning(c.readColumns as never) as Array<Record<string, unknown>>;
          for (const row of made) { const i = byKey.get(keyOf(row)); if (i != null) rowOf.set(i, row); }
        }
        await keepWords(tx, businessId, Array.from(rowOf.values()).map((row) => ({ id: c.project(row).id, set: row })), ctx);
        const lines: Array<{ i: number; line: Record<string, unknown> }> = [];
        for (const i of at) {
          const row = rowOf.get(i);
          if (!row) { out[i] = { ok: false, refused: `That ${c.label} is already on file. Nothing was changed.`, clash: true }; continue; }
          const it = items[i];
          lines.push({ i, line: { businessId, kind: c.changeKind, recordId: c.project(row).id, op: ctx.op ?? "create", patch: {}, before: {}, after: c.storedFields(row),
            said: it.said ?? ctx.said ?? null, status: "applied", appliedAt: new Date(), threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf({ ...ctx, idempotencyKey: it.key }) } });
        }
        const ids: number[] = [];
        for (let k = 0; k < lines.length; k += 2000) ids.push(...(await tx.insert(recordChanges).values(lines.slice(k, k + 2000).map((l) => l.line) as never).returning({ id: recordChanges.id })).map((r) => r.id));
        waitingRecheck(businessId, c.changeKind);
        lines.forEach((l, n) => {
          const row = rowOf.get(l.i)!;
          const after = c.project(row);
          out[l.i] = { ok: true, id: after.id, before: null, after, changed: Object.keys((ready[l.i] as Ready).data), changeId: ids[n] ?? null, row };
        });
        // The fields he added on the new records, all at once, each with its line.
        const custom = lines.map((l) => ({ recordId: (out[l.i] as { id: number }).id, values: (ready[l.i] as Ready).custom, i: l.i }));
        const moved = await writeValuesMany(tx, businessId, c.name, custom);
        const customLines = custom.flatMap((x) => (moved.get(x.recordId) ?? []).map((ch) => customLine(businessId, c.name, x.recordId, (out[x.i] as { after: Projection }).after.label, ch, { ...ctx, said: items[x.i].said ?? ctx.said, idempotencyKey: items[x.i].key })));
        for (let k = 0; k < customLines.length; k += 2000) await tx.insert(recordChanges).values(customLines.slice(k, k + 2000) as never);
        // no re-check: the lines of fields he added; no held item is drafted from one
        for (const x of custom) { const ch = moved.get(x.recordId); if (ch?.length) out[x.i] = { ...(out[x.i] as Extract<Written, { ok: true }>), customChanged: ch }; }
        return out;
      });
    },

    /**
     * MANY RECORDS ON FILE GIVEN FACTS AT ONCE (fill's rule, the owner's order 10-20): each record read once, all of them in one
     * statement; each one's facts checked as fill checks them, in memory: a fact it has none of is written, a fact that differs
     * from a value it keeps is not written and is handed back (NotWrittenOver), and with noteDifferences logged, typed, as
     * "differs". Then every write in a few statements for all: the columns (one update from a list of values), the lines, the
     * fields he added and their lines, the differences. With `check`, nothing is written. One result per item, in order.
     */
    async fillMany(businessId: number, items: Array<{ id: number; input: Record<string, unknown>; said?: string; key?: string }>,
      ctx: StoreCtx & { noteDifferences?: boolean; check?: boolean } = {}): Promise<Written[]> {
      const defs = items.some((i) => i.input.custom != null) ? await fieldsOf(businessId, c.name) : [];
      await notRepeated(businessId, ctx);
      return inTransaction(ctx, async (tx) => {
        const ids = Array.from(new Set(items.map((i) => i.id)));
        const read = ((ids.length ? await tx.select(writeCols).from(table).where(and(eq(c.tenantColumn, businessId), inList(c.idColumn, ids), c.where()) as SQL).for("update") : []) as Array<Record<string, unknown>>).map(split);
        const rows = new Map(read.map(([r]) => [c.project(r).id, r] as const));
        const heldOf = new Map(read.map(([r, h]) => [Number(r[idKey]), h] as const));
        const customs = await customOf(businessId, c.name, ids, tx);
        type Plan = { i: number; row: Record<string, unknown>; current: Projection; values: Record<string, unknown>; toWrite: Record<string, unknown>; custom: PreparedValue[]; notWrittenOver: NotWrittenOver[] };
        const out: Written[] = [];
        const plans: Plan[] = [];
        items.forEach((it, i) => {
          const { custom: customIn, ...rest } = it.input;
          const input = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== undefined && !(typeof v === "string" && v.trim() === "")));
          const parsed = c.updateSchema.safeParse(momentsTyped(c, input));
          if (!parsed.success) { out[i] = { ok: false, refused: refusedWords(c, parsed.error.issues as never) }; return; }
          const data = Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null));
          const split = customIn !== undefined && customIn !== null ? checkCustom(defs, c.label, customIn) : { values: [] as PreparedValue[] };
          if ("refused" in split) { out[i] = { ok: false, refused: split.refused }; return; }
          const row = rows.get(it.id);
          if (!row) { out[i] = { ok: false, refused: `That ${c.label} is not on file. Nothing was changed.`, missing: true }; return; }
          const current = c.project(row);
          current.custom = customs.get(it.id) ?? {};
          const onFile = flatFields(c, current);
          const never = new Set<string>((c.upsert?.never ?? []) as string[]);
          const toWrite: Record<string, unknown> = {};
          const notWrittenOver: NotWrittenOver[] = [];
          for (const [name, v] of Object.entries(data)) {
            const d = c.fields[name];
            if (!d || never.has(d.fact) || sameValue(onFile[name], v)) continue;
            const keep = (c.upsert?.keeps as Record<string, (stored: unknown) => boolean> | undefined)?.[d.fact];
            if (keep && keep(c.toColumns({ [name]: onFile[name] })[d.key])) continue;
            if (onFile[name] != null || current.untyped[d.fact] != null) {
              notWrittenOver.push({ entity: c.name, recordLabel: current.label, recordId: it.id, field: name, label: c.fieldLabel(name), stored: onFile[name] ?? current.untyped[d.fact], given: v });
              continue;
            }
            toWrite[name] = v;
          }
          const custom: PreparedValue[] = [];
          for (const pv of split.values) {
            if (pv.value === null) continue;
            const had = current.custom?.[pv.def.key];
            if (had == null || had.value == null) { custom.push(pv); continue; }
            if (sameValue(had.value, pv.value)) continue;
            notWrittenOver.push({ entity: c.name, recordLabel: current.label, recordId: it.id, field: pv.def.key, label: pv.def.label, stored: had.value, given: pv.value });
          }
          const merged: Record<string, unknown> = { ...onFile, ...toWrite };
          const why = Object.keys(toWrite).length ? c.check(merged, "update", Object.keys(toWrite)) : null;
          if (why) { out[i] = { ok: false, refused: `Nothing was changed: ${why}` }; return; }
          const values = Object.keys(toWrite).length ? { ...c.toColumns(toWrite), ...(c.update.derive?.(merged, Object.keys(toWrite)) ?? {}) } : {};
          plans.push({ i, row, current, values, toWrite, custom, notWrittenOver });
          out[i] = { ok: true, id: it.id, before: current, after: current, changed: [], changeId: null, ...(notWrittenOver.length ? { notWrittenOver } : {}) };
        });
        // Each link given points at a record of this account (linkOutsideAccount); an item that does not is refused and not written.
        for (let k = plans.length - 1; k >= 0; k--) {
          const away = await linkOutsideAccount(c, businessId, plans[k].toWrite, tx);
          if (away) { out[plans[k].i] = { ok: false, refused: `Nothing was changed: ${away}` }; plans.splice(k, 1); }
        }
        heldBack.getStore()?.push(...plans.flatMap((p) => p.notWrittenOver));
        if (ctx.check) return out;
        const lines = await writeMany(tx, businessId, plans.map((p) => ({ id: p.current.id, row: p.row, held: heldOf.get(p.current.id), values: p.values, said: items[p.i].said, key: items[p.i].key })), ctx);
        for (const p of plans) { const w = lines.get(p.current.id); if (w?.ok) out[p.i] = { ...w, before: p.current, ...(p.notWrittenOver.length ? { notWrittenOver: p.notWrittenOver } : {}) }; }
        // The fields he added, and each record's differences, all at once.
        const moved = await writeValuesMany(tx, businessId, c.name, plans.map((p) => ({ recordId: p.current.id, values: p.custom })));
        const extra: Array<Record<string, unknown>> = [];
        for (const p of plans) {
          const it = items[p.i];
          for (const ch of moved.get(p.current.id) ?? []) extra.push(customLine(businessId, c.name, p.current.id, p.current.label, ch, { ...ctx, said: it.said ?? ctx.said, idempotencyKey: it.key }));
          if (ctx.noteDifferences) for (const n of p.notWrittenOver) extra.push({
            businessId, kind: c.changeKind, recordId: p.current.id, op: "differs", status: "noted",
            patch: { [n.field]: n.given }, before: { [n.field]: n.stored }, after: { [n.field]: n.stored },
            said: it.said ?? ctx.said ?? null, threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf({ ...ctx, idempotencyKey: it.key }),
          });
          const ch = moved.get(p.current.id);
          if (ch?.length) out[p.i] = { ...(out[p.i] as Extract<Written, { ok: true }>), customChanged: ch };
        }
        for (let k = 0; k < extra.length; k += 2000) await tx.insert(recordChanges).values(extra.slice(k, k + 2000) as never);
        // no re-check: the lines of fields he added; no held item is drafted from one
        return out;
      });
    },

    /**
     * MANY RECORDS' FACTS WRITTEN AT ONCE (update's rule, for a caller that writes what it keeps of its own: an import's which
     * files, newest and when): each patch checked by the update form (the domain form with `domain`) and the record's own rules,
     * in memory, each record read once (all in one statement); then every changed column in one update from a list of values and
     * every line in one insert. A none given is no value stated: nothing is taken off. Fields he added are not taken here. With
     * `check`, nothing is written. One result per item, in order.
     */
    async updateMany(businessId: number, items: Array<{ id: number; patch: Record<string, unknown>; said?: string; key?: string;
      /** The facts this item's write takes off, by name (update's UpdateCtx.clear, per item): its none written, as update writes it. */ clear?: readonly string[] }>,
      ctx: UpdateCtx & { check?: boolean } = {}): Promise<Written[]> {
      if (items.some((i) => i.patch.custom != null)) throw new Error(`entity store: ${c.name} updateMany takes no fields he added`);
      await notRepeated(businessId, ctx);
      return inTransaction(ctx, async (tx) => {
        const ids = Array.from(new Set(items.map((i) => i.id)));
        const where = and(eq(c.tenantColumn, businessId), inList(c.idColumn, ids), ctx.domain ? (c.removable ? isNull(c.removable.column) : undefined) : c.where()) as SQL;
        const read = ((ids.length ? await tx.select(writeCols).from(table).where(where).for("update") : []) as Array<Record<string, unknown>>).map(split);
        const rows = new Map(read.map(([r]) => [c.project(r).id, r] as const));
        const heldOf = new Map(read.map(([r, h]) => [Number(r[idKey]), h] as const));
        const form = ctx.domain ? c.domainSchema : c.updateSchema;
        const out: Written[] = [];
        const plans: Array<{ i: number; row: Record<string, unknown>; data: Record<string, unknown>; values: Record<string, unknown> }> = [];
        items.forEach((it, i) => {
          // The facts it takes off, as update names them (UpdateCtx.clear): a none for a fact it names, or a fact it names and gives none of.
          const clears = new Set((it.clear ?? []).filter((k) => !(c.fields[k] && ((c.keptByDoors ?? {}) as Record<string, string>)[c.fields[k].fact])));
          const cleared = Array.from(new Set([
            ...Object.keys(it.patch).filter((k) => it.patch[k] === null && c.fields[k] && clears.has(k)),
            ...Array.from(clears).filter((k) => c.fields[k] && !(k in it.patch)),
          ]));
          const given = Object.fromEntries(Object.entries(it.patch).filter(([k, v]) => cleared.indexOf(k) < 0 && !(v === null && c.fields[k]) && v !== undefined));
          const parsed = form.safeParse(momentsTyped(c, given));
          if (!parsed.success) { out[i] = { ok: false, refused: refusedWords(c, parsed.error.issues as never) }; return; }
          const forbidden = !ctx.domain ? cleared.find((k) => c.update.forbidden?.[c.fields[k].fact as never]) : undefined;
          if (forbidden) { out[i] = { ok: false, refused: `Nothing was changed: the ${c.fieldLabel(forbidden)} is changed by its own door.` }; return; }
          const data = { ...Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([, v]) => v !== undefined)), ...Object.fromEntries(cleared.map((k) => [k, null])) };
          const row = rows.get(it.id);
          if (!row || (ctx.domain && !c.covers(row) && !c.covers({ ...row, ...c.toColumns(data) }))) { out[i] = { ok: false, refused: `That ${c.label} is not on file. Nothing was changed.`, missing: true }; return; }
          const current = c.project(row);
          if (!Object.keys(data).length) { out[i] = { ok: true, id: it.id, before: current, after: current, changed: [], changeId: null, row }; return; }
          const merged: Record<string, unknown> = { ...flatFields(c, current), ...data };
          const why = c.check(merged, "update", Object.keys(data));
          if (why) { out[i] = { ok: false, refused: `Nothing was changed: ${why}` }; return; }
          plans.push({ i, row, data, values: { ...c.toColumns(data), ...(c.update.derive?.(merged, Object.keys(data)) ?? {}) } });
          out[i] = { ok: true, id: it.id, before: current, after: current, changed: [], changeId: null, row };
        });
        // Each link given points at a record of this account (linkOutsideAccount); an item that does not is refused and not written.
        for (let k = plans.length - 1; k >= 0; k--) {
          const away = await linkOutsideAccount(c, businessId, plans[k].data, tx);
          if (away) { out[plans[k].i] = { ok: false, refused: `Nothing was changed: ${away}` }; plans.splice(k, 1); }
        }
        if (ctx.check) return out;
        const written = await writeMany(tx, businessId, plans.map((p) => ({ id: c.project(p.row).id, row: p.row, held: heldOf.get(Number(p.row[idKey])), values: p.values, said: items[p.i].said, key: items[p.i].key })), ctx);
        for (const p of plans) { const w = written.get(c.project(p.row).id); if (w) out[p.i] = w; }
        return out;
      });
    },

    /** MANY RECORDS MARKED TAKEN OFF, OR PUT BACK, AT ONCE (remove and restore's rule): only those in the state they move from; the marks in one statement, every line in one. */
    async markMany(businessId: number, items: Array<{ id: number; said?: string; key?: string }>, removing: boolean, ctx: StoreCtx = {}): Promise<Written[]> {
      const r = c.removable;
      if (!r) throw new Error(`entity store: a ${c.name} is never removed (no removable on its contract)`);
      await notRepeated(businessId, ctx);
      const markKey = keyOn(c.table, r.column);
      return inTransaction(ctx, async (tx) => {
        const ids = Array.from(new Set(items.map((i) => i.id)));
        const state = removing ? isNull(r.column) : isNotNull(r.column);
        const before = new Map(((ids.length ? await tx.select(c.readColumns as never).from(table).where(and(eq(c.tenantColumn, businessId), inList(c.idColumn, ids), state)).for("update") : []) as Array<Record<string, unknown>>).map((row) => [c.project(row).id, row] as const));
        const moving = ids.filter((id) => before.has(id));
        const after = new Map(((moving.length ? await tx.update(table).set({ [markKey]: removing ? new Date() : null } as never).where(and(eq(c.tenantColumn, businessId), inList(c.idColumn, moving))).returning(c.readColumns as never) : []) as Array<Record<string, unknown>>).map((row) => [c.project(row).id, row] as const));
        const all = Object.keys(c.fields);
        const lines = items.filter((it) => before.has(it.id)).map((it) => {
          const row = before.get(it.id)!;
          return { businessId, kind: c.changeKind, recordId: it.id, op: removing ? "remove" : "restore", patch: c.storedFields(row, all, false), before: c.storedFields(row, all, false), after: c.storedFields(row, [], true),
            said: it.said ?? ctx.said ?? null, status: "applied", appliedAt: new Date(), threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), ...changeKeyOf({ ...ctx, idempotencyKey: it.key }) };
        });
        for (let k = 0; k < lines.length; k += 2000) await tx.insert(recordChanges).values(lines.slice(k, k + 2000) as never);
        waitingRecheck(businessId, c.changeKind);
        return items.map((it) => {
          const row = before.get(it.id), next = after.get(it.id);
          return row && next ? { ok: true as const, id: it.id, before: c.project(row), after: c.project(next), changed: all, changeId: null, row: next }
            : { ok: false as const, refused: `That ${c.label} is not on file${removing ? "" : " as taken off"}. Nothing was changed.`, missing: true as const };
        });
      });
    },

    /**
     * THE RECORDS AS THEIR COLUMNS, READ THROUGH THE PROJECTION (G3.14c): find's records of this business, each handed
     * back keyed by its columns, so a reader written for the table's row reads it as it did (columnsOf). Removed records
     * are out, as in every read of the store. A filter the contract does not have is a fault of the caller: thrown.
     */
    async rows(businessId: number, filter: Record<string, unknown> = {}): Promise<Array<Record<string, unknown>>> {
      const found = await store.find(businessId, filter);
      if (!Array.isArray(found)) throw new Error(`entity store: ${c.name} rows: ${found.refused}`);
      return found.map((p) => columnsOf(c, p));
    },

    /** The record's id column key and tenant key, for the binding test. */
    keys: { tenantKey, idKey },
  };
  // EVERY WRITE IS DATED IN HIS ZONE: each write runs with today in the business's own zone (datePrecision.ts
  // withWriteDay), so a period's "said on" is his day, never the server's UTC day. A write inside another write keeps the outer day.
  for (const name of WRITES) {
    const own = (store as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name];
    if (typeof own !== "function") continue;
    (store as unknown as Record<string, unknown>)[name] = async (...a: unknown[]) => {
      if (inWriteDay()) return own.apply(store, a);
      return withWriteDay(await dayInZoneOf(Number(a[0])), () => own.apply(store, a));
    };
  }
  STORES.set(c.name, store);
  return store;
}

/** The store's writes, each dated in his zone. */
const WRITES = ["create", "upsert", "upsertMany", "update", "write", "add", "fill", "remove", "restore", "createMany", "fillMany", "updateMany", "markMany"] as const;
/** Today in the business's own zone, or none with his words when no zone is on file (zone.ts: never another zone's day). */
const dayInZoneOf = async (businessId: number) => (await import("./hisDay")).hisDayOf(businessId);

/**
 * COLUMNS AS A FORM'S FACTS (retire-legacy 10-17, shared by write and add in G3.15): each column that is a fact of the
 * contract by its field's name, typed as the form takes it (a figure a number, a moment its ISO text, a choice by its name;
 * words given as nothing are none); every other column the record's bookkeeping. Pure.
 */
export function factsOfColumns(c: EntityContract, values: Record<string, unknown>, bookkeeping?: Record<string, unknown>): { facts: Record<string, unknown>; columns: Record<string, unknown> } {
  const facts: Record<string, unknown> = {};
  const columns: Record<string, unknown> = { ...(bookkeeping ?? {}) };
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    const name = c.fieldByKey[k];
    if (!name) { columns[k] = v; continue; }
    const d = c.fields[name];
    // A fact its own doors keep (keptByDoors): the door's write goes to the row's columns, as before it was declared.
    if ((c.keptByDoors as Record<string, string> | undefined)?.[d.fact]) { columns[k] = v; continue; }
    const f = c.facts[d.fact];
    // A choice kept in the column's own spelling is read back to its name for the form.
    const back = f.kind === "enum" && f.storedAs ? Object.entries(f.storedAs).find(([, st]) => st === v)?.[0] : undefined;
    facts[name] = typeof v === "string" && (d.kind === "text" || d.kind === "words") && v.trim() === "" ? null
      : typeof v === "string" && (d.kind === "integer" || d.kind === "number" || d.part === "value") && v.trim() !== "" ? Number(v)
      : v instanceof Date && d.kind === "datetime" ? v.toISOString() : back ?? v;
  }
  return { facts, columns };
}

/** A projection's facts as its flat fields (askingValue, askingUnit...), as the forms name them. Pure. */
export function flatFields(c: EntityContract, p: Projection): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, d] of Object.entries(c.fields)) {
    const v = p.facts[d.fact];
    if (d.part) {
      const m = v as Record<string, unknown> | null;
      out[name] = m ? m[d.part] ?? null : null;
    } else out[name] = v ?? null;
  }
  return out;
}

/**
 * A PROJECTION KEYED BY ITS COLUMNS (G3.14c): every fact where its column keeps it, as the column keeps it (a day and time
 * a Date, a choice in the column's own spelling), a value kept before the fact was typed as it is kept (never dropped,
 * rule 1), and the record's bookkeeping (its id, business, when it was made). For readers written for the table's row,
 * reading through the store. Pure.
 */
export function columnsOf(c: EntityContract, p: Projection): Record<string, unknown> {
  const out: Record<string, unknown> = { ...p.bookkeeping };
  const flat = flatFields(c, p);
  for (const [name, d] of Object.entries(c.fields)) {
    const f = c.facts[d.fact] as { kind: string; storedAs?: Record<string, string> };
    let v = flat[name];
    const untyped = p.untyped[d.fact];
    if (v == null && untyped !== undefined && untyped !== null) v = d.part ? (untyped as Record<string, unknown>)[d.part] ?? null : untyped;
    out[d.key] = v == null ? null
      : f.kind === "enum" && f.storedAs?.[String(v)] ? f.storedAs[String(v)]
      : f.kind === "datetime" && typeof v === "string" ? new Date(v)
      : v;
  }
  return out;
}

/**
 * "UNDO CHANGE #N" FOR A CHANGE A STORE MADE (records/change.ts asks this before its record kinds). The fields the change
 * moved are put back to what they were, written and logged as its undo in one transaction, the change marked undone.
 * Null when the change is no store's; words otherwise.
 */
/**
 * A LINE AN OLDER LOG WROTE FOR A RECORD A STORE OWNS NOW (G3.2: the deleted "lease" record kind's lines on production):
 * still undone, through that record's store. The module registers, per old kind, its contract (the record's label and the
 * store's own change kind, to refuse when a newer store change came since) and the work that puts the line back through
 * the store; it runs as this line's undo (asUndoOf), and the line is marked undone only when it was.
 */
type LegacyUndo = { contract: EntityContract; label: string; undo: (businessId: number, change: { id: number; recordId: number; op: string; before: Record<string, unknown> }) => Promise<{ said: string; undone: boolean }> };
const LEGACY_UNDO = new Map<string, LegacyUndo>();
export function registerLegacyUndo(oldKind: string, u: LegacyUndo): void { LEGACY_UNDO.set(oldKind, u); }

async function undoLegacyChange(businessId: number, u: LegacyUndo, change: { id: number; recordId: number; op: string; before: unknown }): Promise<string> {
  const db = await dbOrThrow();
  // A newer change by the store on the same record: putting this one back would write over it.
  const [later] = await db.select({ id: recordChanges.id }).from(recordChanges).where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, u.contract.changeKind),
    eq(recordChanges.recordId, change.recordId), sql`${recordChanges.id} > ${change.id}`, eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId))).limit(1);
  if (later) return `That ${u.label} has changed again since, so undoing that one would overwrite the newer change. Nothing was changed.`;
  return asUndoOf(businessId, change.id, async () => {
    const r = await u.undo(businessId, { id: change.id, recordId: change.recordId, op: change.op, before: (change.before ?? {}) as Record<string, unknown> });
    if (r.undone) await (await dbOrThrow()).update(recordChanges).set({ status: "undone", undoneAt: new Date() } as never).where(and(eq(recordChanges.id, change.id), eq(recordChanges.businessId, businessId)));
    return r.said;
  });
}

/**
 * THE LAST CHANGE OF THESE KINDS AND OPS SINCE A MOMENT (G3.14c: undo_edit's "the last edit"): applied, not an undo itself,
 * newest first; null when there is none. Read by its typed columns, scoped to the business.
 */
export async function lastChangeOf(businessId: number, of: Array<{ kind: string; op: string }>, since: Date): Promise<{ id: number; kind: string; recordId: number; op: string; before: unknown; patch: unknown; after: unknown; status: string } | null> {
  if (!of.length) return null;
  const db = await dbOrThrow();
  const [row] = await db.select({ id: recordChanges.id, kind: recordChanges.kind, recordId: recordChanges.recordId, op: recordChanges.op, before: recordChanges.before, patch: recordChanges.patch, after: recordChanges.after, status: recordChanges.status })
    .from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId), gte(recordChanges.createdAt, since),
      or(...of.map((o) => and(eq(recordChanges.kind, o.kind), eq(recordChanges.op, o.op))))))
    .orderBy(desc(recordChanges.id)).limit(1);
  return (row as never) ?? null;
}

export async function undoEntityChange(businessId: number, change: { id: number; kind: string; recordId: number; op: string; before: unknown; patch: unknown; after?: unknown; status?: string }): Promise<string | null> {
  const legacy = LEGACY_UNDO.get(change.kind);
  if (legacy) return undoLegacyChange(businessId, legacy, change);
  // A FIELD HE ADDED, OR ITS VALUE (G3.12): put back by the one store of them.
  if (change.kind === CUSTOM_VALUE_KIND) return undoCustomValue(businessId, change);
  if (change.kind === CUSTOM_DEF_KIND) return undoCustomDef(businessId, change);
  const c = BY_CHANGE_KIND.get(change.kind);
  if (!c) return null;
  const label = c.label;
  if (change.status === DUPLICATE) return `That line is a copy of another change on the record of changes and puts nothing back. Nothing was changed.`;
  // A RECORD THAT MAY BE TAKEN OFF (G3.1): its add is undone by taking it off, its removal by making it again from the row kept.
  if (c.removable && (change.op === "remove" || change.op === "restore" || (change.op === "create" && !c.removable.addStays))) return undoAddOrRemove(businessId, c, change);
  if (change.op === "create") return `A new ${label} is not taken back from chat; nothing was changed. Archive it instead.`;
  const before = (change.before ?? {}) as Record<string, unknown>;
  const fields = Object.keys((change.patch ?? {}) as object).filter((f) => c.fields[f]);
  // A DOMAIN OPERATION'S CHANGE IS PUT BACK BY ITS OWN DOOR (retire-legacy, 10-17), its writes logged as this change's undo;
  // it may carry state of its own with no fact moved (a lease read's reminders), so it is asked first.
  const hook = DOMAIN_UNDO.get(`${change.kind}|${change.op}`);
  if (!hook && !fields.length) return `That change has nothing to put back. Nothing was changed.`;
  if (hook) {
    return asUndoOf(businessId, change.id, async () => {
      const r = await hook(businessId, { id: change.id, recordId: change.recordId, op: change.op, before, after: (change.after ?? {}) as Record<string, unknown> });
      if (r.undone) await (await dbOrThrow()).update(recordChanges).set({ status: "undone", undoneAt: new Date() } as never).where(and(eq(recordChanges.id, change.id), eq(recordChanges.businessId, businessId)));
      return r.said;
    });
  }
  const s = STORES.get(c.name)!;
  let done: Written | null = null;
  await asUndoOf(businessId, change.id, async () => {
    // Every field the change moved goes back to what it was, through the store (its rules, its derived columns).
    // A fact that had none before the change is taken off again: the undo states it.
    const w = await (s as unknown as EntityStore).update(businessId, change.recordId, Object.fromEntries(fields.map((f) => [f, before[f] ?? null])), { domain: true, op: change.op, clear: fields.filter((f) => before[f] == null) });
    if (!w.ok) { done = w; return; }
    done = w;
    await (await dbOrThrow()).update(recordChanges).set({ status: "undone", undoneAt: new Date() } as never).where(and(eq(recordChanges.id, change.id), eq(recordChanges.businessId, businessId)));
  });
  const w = done as Written | null;
  if (!w || !w.ok) return w && !w.ok && !w.missing ? w.refused : `That ${label} is not on file any more. Nothing was changed.`;
  // A followed fact is said as it reads now (its source's), its column put back as it was held (L99).
  // In his words, as every change line says them (display.ts backLines, L123/L101): a moment on his clock, a figure in its unit.
  const nowFlat = flatFields(c, w.after as Projection);
  const said = (await import("./display")).backLines(c, fields, Object.fromEntries(fields.map((f) => [f, c.followed?.[c.fields[f].fact] ? nowFlat[f] : before[f]])));
  return `Undone. **${w.after.label}**${said.length ? `: ${said.join(", ")}` : ": put back as it was"}.`;
}

/**
 * The undo of an add or a removal of a record its contract lets be taken off (EntitySpec.removable): an add taken off, a
 * removal made again from the row its line kept; written and logged as the change's undo, the change marked undone, in
 * one transaction. A record added since in the same place (its unique key) is said, and nothing moves.
 */
async function undoAddOrRemove(businessId: number, c: EntityContract, change: { id: number; recordId: number; op: string; before: unknown; after?: unknown }): Promise<string> {
  const s = STORES.get(c.name)!;
  let w: Written | null = null;
  await asUndoOf(businessId, change.id, async () => {
    w = change.op === "remove" ? await s.restore(businessId, change.recordId) : await s.remove(businessId, change.recordId);
    if (w.ok) await (await dbOrThrow()).update(recordChanges).set({ status: "undone", undoneAt: new Date() } as never).where(and(eq(recordChanges.id, change.id), eq(recordChanges.businessId, businessId)));
  });
  const done = w as Written | null;
  if (!done) return "Nothing was changed.";
  if (!done.ok) return done.missing ? `That ${c.label} is not on file as it was. Nothing was changed.` : done.refused;
  return change.op === "remove" ? `Undone: the ${c.label} (${done.after.label}) is back.` : `Undone: the ${c.label} (${done.before?.label ?? ""}) is taken off again.`;
}

// ── The fields he adds (G3.12, customFields.ts) ─────────────────────────────────

/** The store of a registered entity, by its name; null when no store of that name is made. */
/** What an erased line holds in place of its words (the erase door). */
const ERASED_LINE = { erased: true } as const;

/**
 * THE WORDS ON A RECORD'S LINES, ERASED (the erase door, R3 11-05): every line on the record of changes of these records of one
 * kind keeps that it happened, when, by whom, and holds ERASED_LINE in place of its patch, before and after; its sentence and
 * reason go. The record of changes is the store's own table, so this is its door. In the caller's transaction when it has one.
 */
export async function eraseChangeLines(businessId: number, kind: string, recordIds: number[], ctx: StoreCtx = {}): Promise<void> {
  if (!recordIds.length) return;
  await inTransaction(ctx, (tx) => tx.update(recordChanges).set({ patch: ERASED_LINE, before: ERASED_LINE, after: ERASED_LINE, said: null, reason: null } as never)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, kind), inArray(recordChanges.recordId, recordIds))));
}

export function storeFor(entity: string): EntityStore | null {
  return (STORES.get(entity) as unknown as EntityStore | undefined) ?? null;
}

/** A contract's store: the one made for it, or made now (a described contract the chat reads has one the first time it is read). */
export const storeOf = (c: EntityContract): EntityStore => storeFor(c.name) ?? entityStore(c);

/**
 * A KIND'S RECORDS AS ITS TABLE'S ROWS, READ THROUGH ITS CONTRACT (spec 13.3, 10-19: a screen never calls a different function
 * than the chat for the same job). The contract's store reads them: this business's alone, the contract's own rows (its
 * scope), none taken off, with the fields he added; each handed back keyed by its columns (columnsOf), so a screen written
 * for the table's row reads it as it did. `filter`: the contract's own typed search form (searchWhere); `where`: the
 * caller's own conditions on the same table. Newest first. A filter the contract does not have is a fault of the caller:
 * thrown, as a failed read is (never "none").
 */
export async function rowsOf<T = Record<string, unknown>>(c: EntityContract, businessId: number, filter: Record<string, unknown> = {}, opts: { where?: SQL[] } = {}): Promise<T[]> {
  const found = await storeOf(c).find(businessId, filter, opts);
  if (!Array.isArray(found)) throw new Error(`entity store: ${c.name} rows: ${found.refused}`);
  return found.map((p) => columnsOf(c, p) as T);
}

/** One record of a kind by its #id as its table's row, read through its contract's store (rowsOf); null when it is not on file. */
export async function rowOf<T = Record<string, unknown>>(c: EntityContract, businessId: number, id: number): Promise<T | null> {
  const p = await storeOf(c).get(businessId, id);
  return p ? (columnsOf(c, p) as T) : null;
}

type FieldDefined = { ok: true; def: CustomDef; created: boolean; changeId: number | null } | { ok: false; refused: string };

/**
 * A NEW FIELD ON A KIND OF RECORD (op add_field): checked against its form (a figure with its unit, a choice with its list),
 * written with its line on the record of changes in one transaction, under the call's key (a call sent again writes
 * nothing twice). The same field on file already is handed back (`created: false`); the same name of another type is
 * refused by name. `undo` takes it off again (marked, never deleted).
 */
export async function defineCustomField(businessId: number, c: Pick<EntityContract, "name" | "label">, input: Record<string, unknown>, ctx: StoreCtx = {}): Promise<FieldDefined> {
  const parsed = FIELD_DEF_FORM.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0] as { path?: PropertyKey[]; message?: string; code?: string; keys?: string[] };
    const what = i?.code === "unrecognized_keys" ? `${(i.keys ?? []).join(", ")} is not part of a field` : `${String(i?.path?.[0] ?? "the field")}: ${i?.message ?? "not of its type"}`;
    return { ok: false, refused: `Not added: ${what}. Nothing was changed.` };
  }
  const input0 = parsed.data;
  // A FIELD HE ADDS IS NEVER ONE OF THE CONTRACT'S OWN FACTS BY ANOTHER DOOR (the W6 request, FIELD-LISTS S34): a name the
  // contract already has is refused by it, so a fact its op writes can never land twice, once as his field.
  const own = STORES.get(c.name)?.contract;
  if (own && (own.fields[input0.key] || own.facts[input0.key])) return { ok: false, refused: `Not added: ${own.fieldLabel(input0.key)} is already a fact of every ${c.label}, written by its own change. Nothing was changed.` };
  // ONE FACT, ONE FIELD, CHECKED HERE (gap 2, the owner's yes 10-21): a field not on file yet says which field of this kind its
  // fact is (sameAs: refused, that field named) or why it is none of them (differentFrom, kept on its line of the record of
  // changes). With neither, nothing is made and every field the kind has is handed back, ours and his, for Claude to say.
  const defs = await fieldsOf(businessId, c.name);
  if (!defs.some((d) => d.key === input0.key)) {
    const facts = own ? Object.entries(own.facts as Record<string, { label?: string; kind?: string; unit?: string }>).map(([k, f]) => ({ key: k, said: `${f.label ?? k} (${k}${f.unit ? `, ${f.unit}` : f.kind ? `, ${f.kind}` : ""})` })) : [];
    const his = defs.map((d) => ({ key: d.key, said: `${d.label} (${d.key}, ${d.unit ?? d.type})` }));
    if (input0.sameAs) {
      const named = [...facts, ...his].find((f) => f.key === input0.sameAs);
      return { ok: false, refused: named
        ? `Not added: ${input0.label} is, as said, the same fact as ${named.said}: its value goes in that field. Nothing was changed.`
        : `Not added: ${input0.label} is said to be the same fact as "${input0.sameAs}", which is no field of a ${c.label}. Its fields: ${[...facts, ...his].map((f) => f.said).join("; ")}. Nothing was changed.` };
    }
    if (!input0.differentFrom) return { ok: false, refused: `Not added: a new field of a ${c.label} says whether its fact is one a ${c.label} already holds (sameAs, that field's name) or why it is a different fact (differentFrom). The fields a ${c.label} has, ours: ${facts.map((f) => f.said).join("; ") || "none"}; his: ${his.map((f) => f.said).join("; ") || "none"}. Nothing was changed.` };
  }
  await notRepeated(businessId, ctx);
  return inTransaction(ctx, async (tx) => {
    const { def, created } = await insertDef(tx, businessId, c.name, input0, loginColumn());
    if (!created) {
      if (sameDef(def, input0)) return { ok: true as const, def, created: false, changeId: null };
      return { ok: false as const, refused: `Not added: a ${c.label} already has the field ${fieldSaid(def)} under that name. Nothing was changed.` };
    }
    const undo = undoing.getStore();
    const say = { label: def.label, entity: c.name, key: def.key, type: def.type, unit: def.unit, choices: def.choices, ...(input0.differentFrom ? { differentFrom: input0.differentFrom } : {}) };
    const [log] = await tx.insert(recordChanges).values({
      businessId, kind: CUSTOM_DEF_KIND, recordId: def.id, op: "create", patch: { [`${c.name}:${def.key}`]: def.type }, before: {}, after: say,
      said: undo ? "undo" : ctx.said ?? null, status: "applied", appliedAt: new Date(), ...changeKeyOf(ctx),
      threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(),
    } as never).returning({ id: recordChanges.id });
    // no re-check: a field's definition, not a record
    return { ok: true as const, def, created: true, changeId: log?.id ?? null };
  });
}

/** Undo of a new field: taken off (marked), its values kept on file; logged as the change's undo. */
async function undoCustomDef(businessId: number, change: { id: number; recordId: number; op: string }): Promise<string> {
  const def = await fieldById(businessId, change.recordId);
  if (!def || def.retired) return "That field is not on file any more. Nothing was changed.";
  await asUndoOf(businessId, change.id, async () => inTransaction({}, async (tx) => {
    await retireDef(tx, businessId, def.id);
    await tx.insert(recordChanges).values({
      businessId, kind: CUSTOM_DEF_KIND, recordId: def.id, op: "retire", patch: { [`${def.entity}:${def.key}`]: null }, before: { label: def.label }, after: { label: def.label },
      said: "undo", status: "applied", appliedAt: new Date(), threadId: threadColumn(), userId: loginColumn(), actor: actorColumn(), undoesId: change.id,
    } as never);
    // no re-check: a field's definition, not a record
    await tx.update(recordChanges).set({ status: "undone", undoneAt: new Date() } as never).where(and(eq(recordChanges.id, change.id), eq(recordChanges.businessId, businessId)));
  }));
  return `Undone: the field ${def.label} is taken off. Anything kept in it stays on file.`;
}

/**
 * Undo of a value of a field he added: the value before it written again as a new row (or the value taken off, when it
 * had none), with its line as the change's undo; refused when the field moved again since.
 */
async function undoCustomValue(businessId: number, change: { id: number; recordId: number; before: unknown; after?: unknown }): Promise<string> {
  const a = (change.after ?? {}) as { defId?: number; valueId?: number | null; record?: string };
  const b = (change.before ?? {}) as { value?: CustomValue | null };
  const def = typeof a.defId === "number" ? await fieldById(businessId, a.defId) : null;
  if (!def || def.retired) return "That field is not on file any more. Nothing was changed.";
  if ((await currentValueId(businessId, def.id, change.recordId)) !== (a.valueId ?? null)) {
    return `That ${def.label} has changed again since, so undoing that one would overwrite the newer change. Nothing was changed.`;
  }
  const value = b.value ?? null;
  await asUndoOf(businessId, change.id, async () => inTransaction({}, async (tx) => {
    const moved = await writeValues(tx, businessId, def.entity, change.recordId, [{ def, value }]);
    for (const ch of moved) await tx.insert(recordChanges).values(customLine(businessId, def.entity, change.recordId, a.record ?? "", ch, {}) as never);
    // no re-check: a field he added has its own line; no held item is drafted from one
    await tx.update(recordChanges).set({ status: "undone", undoneAt: new Date() } as never).where(and(eq(recordChanges.id, change.id), eq(recordChanges.businessId, businessId)));
  }));
  return `Undone. ${a.record ? `**${a.record}**: ` : ""}${def.label} back to ${value == null ? "none" : customValueSaid({ type: def.type, unit: def.unit, value })}.`;
}

/** The status a line on the record of changes is marked with when it is a copy of a store's own line (reconcile, 10-17). */
export const DUPLICATE = "duplicate";

/** The plain name of the record a logged change is on, for the list of changes. Null: no store's. */
/** An entity's contract by its name, from the stores made (a door's kinds name theirs: RecordKind.entities); undefined for none. */
export function contractNamed(name: string): EntityContract | undefined {
  return STORES.get(name)?.contract;
}

/** Every contract of the stores made, by name (the build's column check, F4 10-28: each column a contract names is in the live tables). */
export function contractsMade(): EntityContract[] {
  return Array.from(STORES.values()).map((x) => x.contract);
}

/**
 * THE OTHER CONTRACTS ON THE SAME TABLE AS THIS ONE (#117: a round's, a follow-up's and a tenancy's deal is a listing deal, the
 * listing contract's row of the deals table, and the link read through the deal contract alone said "deal not on file"): each
 * registered contract whose table is this contract's, this one left out. Pure over the stores made.
 */
export function contractsOnTableOf(c: Pick<EntityContract, "name" | "table">): EntityContract[] {
  return Array.from(STORES.values()).map((x) => x.contract).filter((x) => x.table === c.table && x.name !== c.name);
}

/** The contract a line of the record of changes is on, by its change kind; undefined for none (a field he added, a legacy line). */
export function contractOfChangeKind(kind: string): EntityContract | undefined {
  return BY_CHANGE_KIND.get(kind);
}

export function entityChangeLabel(kind: string): string | null {
  if (LEGACY_UNDO.has(kind)) return LEGACY_UNDO.get(kind)!.label;
  if (kind === CUSTOM_VALUE_KIND || kind === CUSTOM_DEF_KIND) return "field";
  return BY_CHANGE_KIND.get(kind)?.label ?? null;
}

/**
 * A DOOR'S WRITE, SAID (G3.15): true when written (or nothing moved), false when the record is not on file (taken off, or
 * another business's); a refusal is thrown in his words (RefusedWrite), never passed over.
 */
export function wrote(w: Written): boolean {
  if (w.ok) return true;
  if (w.missing) return false;
  throw new RefusedWrite(w.refused);
}

/** A DOOR'S NEW RECORD (G3.15): its row as written, keyed by its columns; a refusal is thrown in his words. */
export function madeRow<T = Record<string, unknown>>(store: EntityStore, w: Written): T {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return (w.row ?? columnsOf(store.contract, w.after)) as T;
}

/**
 * A LINK POINTS AT A RECORD OF THE SAME ACCOUNT (the owner's yes, 12-08): every link fact a write gives (a fact of kind ref, by #id)
 * is looked up on its record's own table, in this business. The database's own links check that a row exists, not whose it is, so a
 * link to another account's record went through the store. One read per link given; a link to the accounts table itself (a partner
 * business) is across accounts by design and is not looked up. Returns why, or null.
 */
async function linkOutsideAccount(c: EntityContract, businessId: number, data: Record<string, unknown>, inTx?: Db): Promise<string | null> {
  const { allEntities } = await import("./registry");
  const all = await allEntities();
  const { getTableName } = await import("drizzle-orm");
  for (const [k, v] of Object.entries(data)) {
    const d = c.fields[k];
    const f = d ? (c.facts as Record<string, { kind?: string; to?: string }>)[d.fact] : undefined;
    if (f?.kind !== "ref" || !f.to || v == null) continue;
    const to = all.get(f.to) as EntityContract | undefined;
    if (!to || getTableName(to.table) === "businesses") continue;
    const id = Number(v);
    // The write's own transaction when it is in one: a second connection would wait on it (one session on the built-in database).
    const db = inTx ?? (currentTransaction() as Db | undefined) ?? await dbOrThrow();
    const [hit] = await db.select({ id: to.idColumn as never }).from(to.table as never).where(and(eq(to.tenantColumn, businessId), eq(to.idColumn, id))).limit(1);
    if (!hit) return `${c.fieldLabel(k)}: there is no ${to.label} #${Number.isInteger(id) ? id : String(v)} in this account.`;
  }
  return null;
}

/**
 * A WRITE THE CONTRACT REFUSED, THROWN by a door that has no words of its own to return (deals.ts createDeal, a listing's
 * open inside one transaction): the transaction rolls back, and the caller says `words`, which name what was refused.
 */
export class RefusedWrite extends Error {
  constructor(readonly words: string) { super(words); this.name = "RefusedWrite"; }
}

/**
 * The same call run again (notRepeated, earlierCall): nothing was written. `words` are the first run's own answer when it
 * was kept (rememberCallResult), else what it changed; `result` is what the first run answered (a screen's data).
 */
class RepeatedCall extends RefusedWrite {
  readonly result: { words?: string; data?: unknown } | null;
  constructor(readonly earlier: Awaited<ReturnType<typeof changesUnder>>) {
    const result = callResultOf(earlier);
    super(typeof result?.words === "string" ? result.words : `That was done already, so nothing was changed again: ${changesSaid(earlier)}.`);
    this.result = result;
    this.name = "RepeatedCall";
  }
}


/**
 * THE RECORD OF CHANGES HAS ONE WRITER: THIS FILE (G3.14d). Every line is written here: a store's write logs its own lines
 * in its transaction (above); the lines no store write makes go through these two, and nothing else inserts or updates the
 * table (retiredLegacy.test.ts tripwire):
 *  - `logChangeLine`: a change held for his yes, and only that (change_record's yellow and red: the held line IS the change
 *    waiting, its number what his yes and "undo" name; his yes is made by the record's store, which logs its own lines).
 *    G3.15: every record kind is a contract's, so no applied or undo line is written here any more;
 *  - `markChangeLine`: a line's own settling (applied, stored, cancelled, undone, a duplicate), only on lines of the business.
 * A failed write throws: the caller says the change is not on the record of changes, never that it is.
 */
export async function logChangeLine(row: Record<string, unknown> & { businessId: number; kind: string; recordId: number; op: string }): Promise<number | null> {
  const db = await dbOrThrow();
  const [r] = await db.insert(recordChanges).values({ ...row, threadId: (row.threadId as number | null | undefined) ?? threadColumn(), userId: loginColumn(), actor: actorColumn() } as never).returning({ id: recordChanges.id });
  waitingRecheck(row.businessId, row.kind);
  return r?.id ?? null;
}

/** A line's settling, on that business's line only; `onlyIfStatus`: only while it still stands so. Returns whether it moved. */
export async function markChangeLine(businessId: number, id: number, set: Record<string, unknown>, onlyIfStatus?: string): Promise<boolean> {
  const db = await dbOrThrow();
  const done = await db.update(recordChanges).set(set as never)
    .where(and(eq(recordChanges.id, id), eq(recordChanges.businessId, businessId), ...(onlyIfStatus ? [eq(recordChanges.status, onlyIfStatus)] : [])))
    .returning({ id: recordChanges.id });
  return done.length > 0;
}
