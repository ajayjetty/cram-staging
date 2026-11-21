/**
 * QUERY_RECORDS: ONE TYPED READ OF EVERY RECORD KIND (the owner's architecture, 10-20, step 1: "Claude decides what to fetch ... calls
 * database tools with those parameters. The database executes the query and returns matching records"; spec at
 * Cram-work/spec/STEP1-QUERY-RECORDS-2026-10-20.md, with his two corrections).
 *
 * Claude names the kind, the fields to return, typed conditions (on the contract's own facts and on the fields he added), the
 * links to walk, the sort and the page; the database answers. Our code only checks each part fits the schema and turns it into SQL:
 * - describe: the kind's field catalog, read live: its contract facts (type, unit, choices, link) and the account's added fields
 *   (entityAttributeDefs), with how many records hold each.
 * - A condition names a field by its path: its own fact or added field ("sfMax", "powerMw"), or across a declared link, a join each
 *   hop, never a parent's field copied into a child: "propertyId.address" (a ref fact to its record), and
 *   "client_search:clientContactId.sizeMinSf" (the records of client_search whose clientContactId is this one).
 * - An added field is compared in the value column its type keeps (valueNumber, valueDate, valueBool, valueEnum, valueText), from
 *   its definition, never its name; a unit that differs from the field's own is refused, never converted.
 * - ANY condition that does not fit (an unknown field, an op that does not fit the type, a value that does not parse, a unit that
 *   differs) turns the WHOLE query back, each reason named: no query runs partly filtered (the owner's correction 1).
 * - For each field filtered or sorted on, how many records state no value is said (unknown is never dropped unseen); includeUnknown
 *   returns them as their own group. Pages, with the total and whether there is more: no row is cut.
 * - The account comes from the session only; every read runs in one READ ONLY transaction behind the tenant wall (readInWall).
 */
import { getTableName, sql, type SQL } from "drizzle-orm";
import { inList } from "../inList";
import type { EntityContract } from "../entities/defineEntity";
import type { HideWhen, RecordKind } from "./types";
import { otherFactsOf } from "../entities/otherFacts";
import { periodForm, periodRange } from "../entities/datePrecision";
import { periodSpan, type Period } from "./dates";

/** The walled read's transaction handle (tenant.ts readInWall). */
type Db = { execute: (q: SQL) => Promise<unknown> };

export const QUERY_RECORDS_TYPED = "query_records";

export type Condition = { field: string; op: Op; value?: unknown; unit?: string; basis?: string };
const OPS = ["eq", "ne", "lt", "lte", "gt", "gte", "between", "in", "not_in", "contains", "is_set", "is_empty"] as const;
type Op = (typeof OPS)[number];
export type QueryArgsTyped = {
  kind: string;
  describe?: boolean;
  select?: string[];
  where?: Condition[];
  anyOf?: Condition[][];
  ids?: number[];
  sort?: Array<{ field: string; dir?: "asc" | "desc" }>;
  limit?: number;
  /** The row to start from, from 0: the only way to the next rows (a long answer names the next one exactly, cost-1028). No page: a page
   *  counted as (n-1) x limit skips the rows a cut-to-fit page before it did not show (the release lane's proof, 10-28). */
  offset?: number;
  /** Not an input: the rows one contract of a kind over several reads, from its first (queryRecords.ts, the merged page). */
  window?: number;
  aggregate?: { measure: "count" | "sum" | "avg" | "min" | "max"; field?: string; groupBy?: string; grain?: Grain };
  includeClosed?: boolean;
  includeUnknown?: boolean;
};
/** A time grouping of a day or moment, in the business's zone: a calendar span, or the day of the week (1 Monday) or hour of the day. */
const GRAINS = ["day", "week", "month", "quarter", "year", "day_of_week", "hour_of_day"] as const;
type Grain = (typeof GRAINS)[number];
type FieldValue = { value: unknown; unit?: string | null; basis?: string | null; savedAt?: string | null;
  /** Read from the record it is part of (its building, N1): that record's label; absent for its own value. */ of?: string };
export type QueryOut =
  | { refused: string[]; outsideOnly?: boolean }
  | { catalog: CatalogField[]; kind: string; records: number }
  | { rows: Array<{ id: number; kind: string; label: string; fields: Record<string, FieldValue>; _keys?: unknown[]; /** Read whole by its #id: its parts (childRecords.ts). */ parts?: import("./childRecords").Part[] }>; total: number; pageSize: number; hasMore: boolean;
      /** The row this page starts from, from 0; nextOffset where the next starts when a long answer was given in part (queryTool.ts). */
      offset: number; nextOffset?: number;
      unknown: Array<{ field: string; records: number }>; unknownRows?: Array<{ field: string; ids: number[] }>;
      /** The records the kind leaves out until asked (closed, lost, withdrawn) that meet the conditions, and what they are. */
      leftOut?: { records: number; said: string };
      /** Asked with no select, or a field selected that none of these rows holds (N12): the other fields these rows hold, by key
       *  with how many hold each (#81). */
      alsoOnFile?: Array<{ field: string; label: string; records: number }>;
      /** With no select (the complete read, build-1031 Rule 4): what a field a row does not carry is. */
      notOnFile?: string;
      /** The fields selected that none of these rows holds (N12). */ noneHold?: string[];
      /** With noneHold, on a kind that keeps its other facts (otherFacts.ts): each row carries them, and this says so (real-run-1031 item 1). */
      otherFactsOn?: string }
  | { groups: Array<{ group: unknown; value: number | null; records: number }>; measure: string; total: number; leftOut?: { records: number; said: string } };
export type CatalogField = { field: string; label: string; type: string; unit?: string | null; choices?: string[]; link?: string; added?: boolean; records: number;
  /** A field of the record it is part of, read when it has none of its own (N1): that record's label. */ of?: string };

// ── The schema a path walks ──────────────────────────────────────────────────────────────────────────────────────────────

type AddedDef = { id: number; key: string; label: string; type: string; unit: string | null; choices: string[] | null };
/** The read's account, its added fields, the contracts by name, and the business's time zone (a day is his day). */
type Ctx = { businessId: number; tz: string; defs: Map<string, AddedDef[]>; contracts: (name: string) => EntityContract | undefined;
  /** The kind's own declared days (QuerySpec.time) that are columns of its record but no contract fact: a contact's added day. */
  days: Array<{ key: string; label: string }> };
/** A terminal field, typed: a contract fact's column, or an added field's definition. */
type Terminal = { contract: EntityContract; alias: string; key: string; type: string; unit?: string | null; choices?: string[] | null; /** An open list (item 10): any word is searched for. */ open?: boolean;
  column?: string; unitColumn?: string; basisColumn?: string; added?: AddedDef;
  /**
   * A FIELD HE ADDED, READ ON THE RECORD ELSE ON THE RECORD IT IS PART OF (N1, defineEntity fieldsFrom: a listing's power is its
   * own, else its building's): the record's own def (none when only the building has the field), the building's, its kind and
   * label, and the record's column naming it. `added` is then the def that types it (its own, else the building's).
   */
  inherit?: { own: AddedDef | null; def: AddedDef; entity: string; label: string; refColumn: string } };
type Hop = { from: { contract: EntityContract; alias: string }; to: { contract: EntityContract; alias: string }; on: SQL };

const tableOf = (c: EntityContract) => getTableName(c.table as never);
const nameOf = (col: unknown) => String((col as { name: string }).name);
const ident = (s: string) => sql.raw(`"${s.split("\"").join("")}"`);
const colOf = (alias: string, column: string) => sql.raw(`"${alias}"."${column.split("\"").join("")}"`);

/** The contract's own rows: its scope, its account, and (unless closed ones are asked) none taken off. */
function rowsOf(c: EntityContract, alias: string, businessId: number, includeClosed: boolean): SQL {
  const parts: SQL[] = [sql`${colOf(alias, nameOf(c.tenantColumn))} = ${businessId}`];
  if (c.scope) parts.push(sql`${colOf(alias, nameOf(c.scope.column))} in (${sql.join(c.scope.values.map((v) => sql`${v}`), sql`, `)})`);
  if (c.removable && !includeClosed) parts.push(sql`${colOf(alias, nameOf(c.removable.column))} is null`);
  // The rows the kind lists (a permission): other doors' rows on its table stay out, closed or not.
  for (const col of c.listed?.empty ?? []) parts.push(sql`${colOf(alias, nameOf(col))} is null`);
  for (const col of c.listed?.notTrue ?? []) parts.push(sql`${colOf(alias, nameOf(col))} is not true`);
  return sql.join(parts, sql` and `);
}

/** Every field of a contract the catalog and the paths know: its facts, then the account's added fields. */
function factsOf(c: EntityContract): Array<{ key: string; type: string; label: string; unit?: string; choices?: string[]; open?: boolean; link?: string; column?: string; unitColumn?: string; basisColumn?: string }> {
  const out: ReturnType<typeof factsOf> = [];
  for (const [key, f] of Object.entries(c.facts as Record<string, Record<string, unknown>>)) {
    const kind = String(f.kind);
    if (kind === "money") {
      const cols = f.columns as { value: unknown; unit: unknown; basis?: unknown };
      out.push({ key, type: "money", label: String(f.label ?? key), column: nameOf(cols.value), unitColumn: nameOf(cols.unit), ...(cols.basis ? { basisColumn: nameOf(cols.basis) } : {}),
        choices: (f.units as string[] | undefined) ?? undefined });
    } else if (f.column) {
      out.push({ key, type: kind, label: String(f.label ?? key), column: nameOf(f.column), ...(typeof f.unit === "string" ? { unit: f.unit } : {}),
        ...(Array.isArray(f.vocabulary) ? { choices: f.vocabulary as string[] } : {}), ...(typeof f.open === "string" ? { open: true } : {}), ...(kind === "ref" && typeof f.to === "string" ? { link: f.to } : {}) });
    }
  }
  // A value read from another record by id (defineEntity reads, RC1): a text field by its key, read and filtered through its SQL.
  for (const [key, r] of Object.entries(c.reads ?? {})) out.push({ key, type: "text", label: r.label, column: key });
  return out;
}

/** A field's path, walked: each hop through a declared link (a join), the last part the field compared. A reason when it does not fit. */
function walk(ctx: Ctx, base: EntityContract, path: string, hops: Hop[], n: { i: number }): Terminal | string {
  const parts = path.split(".");
  let at = { contract: base, alias: "r" };
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const last = p === parts.length - 1;
    // A reverse link: the records of another kind whose ref fact points at this one ("client_search:clientContactId").
    const colon = part.indexOf(":");
    if (colon > 0) {
      const child = ctx.contracts(part.slice(0, colon));
      const fact = part.slice(colon + 1);
      if (!child) return `"${path}": there is no kind ${part.slice(0, colon)}`;
      const ref = factsOf(child).find((f) => f.key === fact && f.type === "ref");
      // The link names this record's contract, or another contract on the same table (the deal door's two: their ids are one).
      const target = ref?.link ? ctx.contracts(ref.link) : undefined;
      if (!ref || !target || tableOf(target) !== tableOf(at.contract)) return `"${path}": ${child.name} has no link ${fact} to ${at.contract.name}`;
      if (last) return `"${path}": a link names records, not a value; name a field of ${child.name} after it`;
      const alias = `h${n.i++}`;
      hops.push({ from: at, to: { contract: child, alias }, on: sql`${colOf(alias, ref.column!)} = ${colOf(at.alias, nameOf(at.contract.idColumn))}` });
      at = { contract: child, alias };
      continue;
    }
    const fact = factsOf(at.contract).find((f) => f.key === part);
    if (fact && !last) {
      // A forward link: this record's ref fact to the record it names.
      if (fact.type !== "ref" || !fact.link) return `"${path}": ${part} of ${at.contract.name} is no link, so nothing follows it`;
      const to = ctx.contracts(fact.link);
      if (!to) return `"${path}": the link ${part} names ${fact.link}, which is not a kind here`;
      const alias = `h${n.i++}`;
      hops.push({ from: at, to: { contract: to, alias }, on: sql`${colOf(alias, nameOf(to.idColumn))} = ${colOf(at.alias, fact.column!)}` });
      at = { contract: to, alias };
      continue;
    }
    if (fact) return { contract: at.contract, alias: at.alias, key: part, type: fact.type, unit: fact.unit ?? null, choices: fact.choices ?? null, ...(fact.open ? { open: true } : {}), column: fact.column, unitColumn: fact.unitColumn, basisColumn: fact.basisColumn };
    // THE KIND'S OWN DAY (its declared time, a column of the record itself): read as the day or moment its column keeps.
    const day = at.alias === "r" && last ? dayColumn(ctx, at.contract, part) : null;
    if (day) return { contract: at.contract, alias: at.alias, key: part, type: day.type, unit: null, choices: null, column: day.column };
    const def = (ctx.defs.get(at.contract.name) ?? []).find((d) => d.key === part);
    const from = at.contract.fieldsFrom;
    const pdef = from && last ? (ctx.defs.get(from.entity) ?? []).find((d) => d.key === part) : undefined;
    if (pdef && last) {
      const ref = (at.contract.facts[from!.fact] as unknown as { column: unknown }).column;
      const d = def ?? pdef;
      return { contract: at.contract, alias: at.alias, key: part, type: d.type, unit: d.unit, choices: d.choices, added: d, inherit: { own: def ?? null, def: pdef, entity: from!.entity, label: from!.label, refColumn: nameOf(ref) } };
    }
    if (def && last) return { contract: at.contract, alias: at.alias, key: part, type: def.type, unit: def.unit, choices: def.choices, added: def };
    if (def) return `"${path}": ${part} is a field he added, not a link`;
    return `"${path}": ${at.contract.name} has no field ${part}; its fields are listed by describe`;
  }
  return `"${path}": no field named`;
}

/** A declared day of the kind that is a column of this contract's table: its column and whether it keeps a day or a moment. */
function dayColumn(ctx: Ctx, c: EntityContract, key: string): { column: string; type: "date" | "datetime" } | null {
  if (!ctx.days.some((d) => d.key === key)) return null;
  const col = (c.table as unknown as Record<string, { name?: unknown; getSQLType?: () => string }>)[key];
  if (!col || typeof col.name !== "string" || typeof col.getSQLType !== "function") return null;
  const t = col.getSQLType();
  // parse-only: the column's declared SQL type
  return t === "date" ? { column: col.name, type: "date" } : t.startsWith("timestamp") ? { column: col.name, type: "datetime" } : null;
}

// ── Typed values and comparisons ─────────────────────────────────────────────────────────────────────────────────────────

const ADDED_COLUMN: Record<string, string> = { integer: "valueNumber", number: "valueNumber", money: "valueNumber", date: "valueDate", boolean: "valueBool", enum: "valueEnum", text: "valueText" };
/**
 * AN INHERITED FIELD AS ONE VALUE (N1): the record's own current value of the field, else its building's, as one SQL expression
 * (`part`: the value column, or valueUnit for a money figure's unit). Pure.
 */
function inheritedSql(ctx: { businessId: number }, t: Terminal, part?: string): SQL {
  const h = t.inherit!;
  const col = sql.raw(`v."${part ?? ADDED_COLUMN[h.def.type] ?? "valueText"}"`);
  const own = h.own ? sql`(select ${col} from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${t.contract.name} and v."recordId" = ${colOf(t.alias, nameOf(t.contract.idColumn))} and v."defId" = ${h.own.id} and v.current limit 1)` : sql`null`;
  const theirs = sql`(select ${col} from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${h.entity} and v."recordId" = ${colOf(t.alias, h.refColumn)} and v."defId" = ${h.def.id} and v.current limit 1)`;
  return sql`coalesce(${own}, ${theirs})`;
}
// parse-only: a day's format, YYYY-MM-DD (with an optional time), as the date types store it
const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(v) && Number.isFinite(Date.parse(v));
const FITS: Record<string, readonly Op[]> = {
  integer: ["eq", "ne", "lt", "lte", "gt", "gte", "between", "in", "not_in", "is_set", "is_empty"],
  number: ["eq", "ne", "lt", "lte", "gt", "gte", "between", "in", "not_in", "is_set", "is_empty"],
  money: ["eq", "ne", "lt", "lte", "gt", "gte", "between", "is_set", "is_empty"],
  date: ["eq", "ne", "lt", "lte", "gt", "gte", "between", "is_set", "is_empty"],
  datetime: ["eq", "ne", "lt", "lte", "gt", "gte", "between", "is_set", "is_empty"],
  boolean: ["eq", "ne", "is_set", "is_empty"],
  enum: ["eq", "ne", "in", "not_in", "is_set", "is_empty"],
  ref: ["eq", "ne", "in", "not_in", "is_set", "is_empty"],
  text: ["eq", "ne", "in", "not_in", "contains", "is_set", "is_empty"],
  words: ["contains", "is_set", "is_empty"],
  list: ["contains", "is_set", "is_empty"],
};

/** One value as the field's type takes it; a reason when it does not parse. */
function typed(t: Terminal, v: unknown, path: string): { ok: unknown } | { why: string; outside?: boolean } {
  if (t.type === "integer" || t.type === "number" || t.type === "money" || t.type === "ref") {
    const x = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (!Number.isFinite(x)) return { why: `"${path}" takes a number; ${JSON.stringify(v)} is not one` };
    if ((t.type === "integer" || t.type === "ref") && !Number.isInteger(x)) return { why: `"${path}" takes a whole number; ${JSON.stringify(v)} is not one` };
    return { ok: x };
  }
  if (t.type === "date" || t.type === "datetime") {
    if (isDay(v)) return { ok: String(v) };
    // A period he named, already its days in his zone (periodSpan).
    if (v && typeof v === "object" && "from" in v && "to" in v && isDay((v as { from: unknown }).from) && isDay((v as { to: unknown }).to)) return { ok: { from: String((v as { from: string }).from), to: String((v as { to: string }).to) } };
    // A MONTH AS HE SAID IT (FIX3): a month or another typed period is compared as the days it spans, never one day he did not give.
    const r = periodRange(v);
    return r && r.precision !== "day" ? { ok: { from: r.from, to: r.to } } : { why: `"${path}" takes a day YYYY-MM-DD or a month YYYY-MM; ${JSON.stringify(v)} is neither` };
  }
  if (t.type === "boolean") return typeof v === "boolean" ? { ok: v } : { why: `"${path}" takes true or false; ${JSON.stringify(v)} is not one` };
  if (t.type === "enum") {
    if (typeof v !== "string") return { why: `"${path}" takes one of its choices; ${JSON.stringify(v)} is not one` };
    // An open list's word his business took on is one of its words too (item 10): any word is searched for, a word none holds finds none.
    // parse-only: membership in a typed list of ids, keys or enum values
    if (t.choices?.length && !t.open && !t.choices.includes(v)) return { why: `"${path}" takes one of ${t.choices.join(", ")}; "${v}" is not one of them`, outside: true };
    return { ok: v };
  }
  return typeof v === "string" && v.trim() ? { ok: v } : { why: `"${path}" takes words; ${JSON.stringify(v)} is not` };
}

/** The value expression of a terminal on its row, for a contract fact (an added field is compared inside its EXISTS). */
/**
 * A field's value in SQL: its column on the row at its alias; a fact the contract reads through its source (defineEntity follows, RC1)
 * as its source holds it now, the same row's by its id (the follows SQL names the table itself, so it is read on the row by id).
 */
const valueOf = (t: Terminal): SQL => {
  const f = t.contract.followed?.[t.key];
  return f ? sql`(select ${f} from ${t.contract.table} where ${t.contract.idColumn} = ${colOf(t.alias, nameOf(t.contract.idColumn))})` : colOf(t.alias, t.column!);
};

/**
 * WHETHER A CONDITION'S OP FITS A FIELD THAT NAMES THE RECORD (item 2.8, one resolver): a field in its contract's identity list takes no
 * `contains`, so a name is never searched by its words; resolve_entity compares it whole. Every other op, and every other field, fits as
 * FITS says. Pure.
 */
export function conditionFits(contract: { identity?: string[] }, field: string, op: string): boolean {
  // parse-only: a field name looked up in the contract's identity list (machine data), no word of his
  return !(op === "contains" && (contract.identity ?? []).includes(field));
}

/** One condition as SQL, or the reasons it does not fit. */
function conditionSql(ctx: Ctx, base: EntityContract, c: Condition, n: { i: number }): { sql: SQL; terminal: Terminal } | { why: string[]; outside?: boolean } {
  const why: string[] = [];
  if (!c || typeof c.field !== "string" || !c.field.trim()) return { why: ["a condition names no field"] };
  // parse-only: membership in a typed list of ids, keys or enum values
  if (!(OPS as readonly string[]).includes(c.op)) return { why: [`"${c.field}": the op ${JSON.stringify(c.op)} is none of ${OPS.join(", ")}`] };
  const hops: Hop[] = [];
  const t = walk(ctx, base, c.field.trim(), hops, n);
  if (typeof t === "string") return { why: [t] };
  // parse-only: membership in a typed list of ids, keys or enum values
  if (!(FITS[t.type] ?? []).includes(c.op)) why.push(`"${c.field}" is ${t.type}: the op ${c.op} does not fit it (it takes ${(FITS[t.type] ?? []).join(", ")})`);
  else if (!conditionFits(t.contract, t.key, c.op)) why.push(`"${c.field}" names the record: it takes eq or in, compared whole; to find a record by a name, use resolve_entity`);
  // A unit that differs from the field's own is refused, never converted (money: one of its units, kept per value).
  if (c.unit != null) {
    // parse-only: membership in a typed list of ids, keys or enum values
    if (t.type === "money") { if (t.choices?.length && !t.choices.includes(c.unit)) why.push(`"${c.field}" is kept in ${t.choices.join(" or ")}; ${c.unit} is not one of them`); }
    // rule4-ok: words said in a sentence when it is not on file; no value is kept
    else if (!t.unit || t.unit !== c.unit) why.push(`"${c.field}" is kept in ${t.unit ?? "no unit"}; a condition in ${c.unit} is not converted`);
  }
  const needs = c.op === "is_set" || c.op === "is_empty" ? 0 : c.op === "between" ? 2 : c.op === "in" || c.op === "not_in" ? -1 : 1;
  let vals: unknown[] = [];
  if (needs === 2) { if (!Array.isArray(c.value) || c.value.length !== 2) why.push(`"${c.field}": between takes [low, high]`); else vals = c.value; }
  else if (needs === -1) { if (!Array.isArray(c.value) || !c.value.length) why.push(`"${c.field}": ${c.op} takes a list of values`); else vals = c.value; }
  else if (needs === 1) { if (c.value === undefined || c.value === null) why.push(`"${c.field}": ${c.op} takes a value`); else vals = [c.value]; }
  // A PERIOD HE NAMED (today, this week, next week...) is Claude's typed name; its days are computed here from today in his zone.
  vals = vals.map((v) => (v && typeof v === "object" && !Array.isArray(v) && "period" in v ? periodSpan((v as { period: Period }).period, Date.now(), ctx.tz) : v));
  const parsed: unknown[] = [];
  let outside = 0;
  for (const v of vals) { const p = typed(c.op === "contains" && (t.type === "list" || t.type === "words") ? { ...t, type: "text" } : t, v, c.field); if ("why" in p) { why.push(p.why); if (p.outside) outside++; } else parsed.push(p.ok); }
  // Only choices this contract's vocabulary does not hold: on a kind over two contracts, the other one may hold them.
  if (why.length) return outside === why.length ? { why, outside: true } : { why };

  // A DAY IS HIS DAY: a day asked of a moment (a datetime) compares the moment's day in the business's time zone, so "added
  // today" is today where he is; a value with its own time and offset is compared as that moment.
  const span = (p: unknown): p is { from: string; to: string } => !!p && typeof p === "object" && "from" in p && "to" in p;
  const dayOfMoment = t.type === "datetime" && parsed.length > 0 && parsed.every((p) => span(p) || (typeof p === "string" && p.length === 10));
  const asDay = dayOfMoment || t.type === "date" || t.added?.type === "date";
  // A period's first day where the comparison starts from it, its last where it ends with it (a day is both).
  const lo = (p: unknown): unknown => (span(p) ? p.from : p), hi = (p: unknown): unknown => (span(p) ? p.to : p);
  const lit = (p: unknown): SQL => (asDay ? sql`${p}::date` : sql`${p}`);
  const within = (expr: SQL, p: unknown): SQL => (span(p) ? sql`${expr} between ${lit(p.from)} and ${lit(p.to)}` : sql`${expr} = ${lit(p)}`);
  const cmp = (raw: SQL): SQL => {
    const expr = dayOfMoment && !t.added ? sql`(${raw} at time zone ${ctx.tz})::date` : raw;
    switch (c.op) {
      case "eq": return within(expr, parsed[0]);
      case "ne": return sql`not (${within(expr, parsed[0])})`;
      case "lt": return sql`${expr} < ${lit(lo(parsed[0]))}`;
      case "lte": return sql`${expr} <= ${lit(hi(parsed[0]))}`;
      case "gt": return sql`${expr} > ${lit(hi(parsed[0]))}`;
      case "gte": return sql`${expr} >= ${lit(lo(parsed[0]))}`;
      case "between": return sql`${expr} between ${lit(lo(parsed[0]))} and ${lit(hi(parsed[1]))}`;
      // not_in is compared as in, then said as none: NONE of the record's values (or its linked records') is one of them.
      case "in": case "not_in": return parsed.some(span) ? sql`(${sql.join(parsed.map((p) => within(expr, p)), sql` or `)})` : sql`${expr} in (${sql.join(parsed.map((p) => lit(p)), sql`, `)})`;
      // Words the model chose, compared as typed text (case folded): the database matches, nothing in our code reads them.
      case "contains": return t.type === "list" ? sql`${expr}::text ilike ${`%${String(parsed[0])}%`}` : sql`${expr} ilike ${`%${String(parsed[0])}%`}`;
      case "is_set": return sql`${expr} is not null`;
      default: return sql`${expr} is null`;
    }
  };
  let leaf: SQL;
  if (t.inherit) {
    // Its own value, else its building's (N1), compared as one value.
    const v = inheritedSql(ctx, t);
    leaf = c.op === "is_empty" ? sql`${v} is null` : c.op === "is_set" ? sql`${v} is not null`
      : t.added!.type === "money" && c.unit ? sql`(${cmp(v)} and ${inheritedSql(ctx, t, "valueUnit")} = ${c.unit})` : cmp(v);
  } else if (t.added) {
    const col = ADDED_COLUMN[t.added.type] ?? "valueText";
    const exists = (inner: SQL) => sql`exists (select 1 from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${t.contract.name} and v."recordId" = ${colOf(t.alias, nameOf(t.contract.idColumn))} and v."defId" = ${t.added!.id} and v.current${inner})`;
    leaf = c.op === "is_empty" ? sql`not ${exists(sql``)}` : c.op === "is_set" ? exists(sql``)
      : exists(sql` and ${cmp(sql.raw(`v."${col}"`))}${t.added.type === "money" && c.unit ? sql` and v."valueUnit" = ${c.unit}` : sql``}`);
  } else {
    leaf = cmp(valueOf(t));
    if (t.type === "money" && c.unit && t.unitColumn && c.op !== "is_empty") leaf = sql`(${leaf} and ${colOf(t.alias, t.unitColumn)} = ${c.unit})`;
    if (t.type === "money" && c.basis && t.basisColumn) leaf = sql`(${leaf} and ${colOf(t.alias, t.basisColumn)} = ${c.basis})`;
  }
  // Each hop, innermost first: an EXISTS on the linked record's own rows (its account, its scope), joined on the declared link.
  for (const h of hops.slice().reverse()) {
    leaf = sql`exists (select 1 from ${ident(tableOf(h.to.contract))} ${ident(h.to.alias)} where ${h.on} and ${rowsOf(h.to.contract, h.to.alias, ctx.businessId, false)} and ${leaf})`;
  }
  // NONE OF THEM: the record holds none of the values (an empty value is none), or no linked record holds one.
  if (c.op === "not_in") leaf = sql`not coalesce(${leaf}, false)`;
  return { sql: leaf, terminal: t };
}

/** A kind's typed hide rule on one contract, never null: each fact the contract holds (a fact, or its own column of that name). */
function hideOf(ctx: Ctx, c: EntityContract, hide: HideWhen[], n: { i: number }): SQL | null {
  // A column of the record by its fact's name, as the rules below read it.
  const columnOf = (fact: string): SQL | null => {
    const t = walk(ctx, c, fact, [], n);
    const own = typeof t !== "string" && t.alias === "r" && t.column && !t.added ? colOf("r", t.column) : null;
    return own ?? (() => { const x = (c.table as unknown as Record<string, unknown>)[fact]; return x && typeof (x as { name?: unknown }).name === "string" ? colOf("r", nameOf(x)) : null; })();
  };
  const parts = hide.flatMap((h) => {
    // A rule its record owns as SQL on its own columns (the deal's "open"): every column it names must be the record's.
    if ("where" in h) {
      const missing: string[] = [];
      const built = h.where((fact) => { const col = columnOf(fact); if (!col) missing.push(fact); return col ?? sql`null`; });
      if (missing.length) throw new Error(`${c.name}'s hide rule names ${missing.join(", ")}, which it does not hold`);
      return [built];
    }
    const t = walk(ctx, c, h.fact, [], n);
    const own = typeof t !== "string" && t.alias === "r" && t.column && !t.added ? colOf("r", t.column) : null;
    const col = own ?? (() => { const x = (c.table as unknown as Record<string, unknown>)[h.fact]; return x && typeof (x as { name?: unknown }).name === "string" ? colOf("r", nameOf(x)) : null; })();
    if (!col) return [];
    if (h.set) return [sql`${col} is not null`];
    if (h.in?.length) return [sql`coalesce(${col}::text in (${sql.join(h.in.map((v) => sql`${v}`), sql`, `)}), false)`];
    if (h.notIn?.length) return [sql`(${col} is null or ${col}::text not in (${sql.join(h.notIn.map((v) => sql`${v}`), sql`, `)}))`];
    return [];
  });
  return parts.length ? sql`(${sql.join(parts, sql` or `)})` : null;
}

/** A terminal's emptiness on the base row (for the unknown counts): only a field of the record itself. */
function emptySql(ctx: Ctx, t: Terminal): SQL | null {
  if (t.alias !== "r") return null;
  if (t.inherit) return sql`${inheritedSql(ctx, t)} is null`;
  if (t.added) return sql`not exists (select 1 from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${t.contract.name} and v."recordId" = ${colOf("r", nameOf(t.contract.idColumn))} and v."defId" = ${t.added.id} and v.current)`;
  return sql`${valueOf(t)} is null`;
}

// ── The read ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A figure as a number: the database hands a decimal column back as text ("400.0000"). */
const k_in = (xs: string[], k: string) => xs.indexOf(k) >= 0;
/** The fields a row holds a value for (the complete read): an empty one is left off the row, so a field it carries is one on file. Pure. */
const held = (fields: Record<string, FieldValue>): Record<string, FieldValue> =>
  Object.fromEntries(Object.entries(fields).filter(([, f]) => { const v = (f as { value?: unknown }).value; return v != null && v !== "" && !(Array.isArray(v) && !v.length); }));
const figure = (type: string, v: unknown): unknown => (v != null && (type === "integer" || type === "number" || type === "money") && typeof v === "string" && Number.isFinite(Number(v)) ? Number(v) : v);
/** An added field's value as read: a date as its typed form, the period as he said it beside its first day (0218, FIX3). */
const addedValue = (type: string, v: Record<string, unknown>, col: string): unknown =>
  type === "date" && v.valueDate != null ? periodForm(String(v.valueDate instanceof Date ? (v.valueDate as Date).toISOString() : v.valueDate), v.valueDatePrecision as string | null) : figure(type, v[col] ?? null);
const rowsOfResult = (r: unknown): Array<Record<string, unknown>> => (Array.isArray(r) ? r : ((r as { rows?: unknown[] })?.rows ?? [])) as Array<Record<string, unknown>>;

/**
 * ONE PAGE OF A KIND OVER SEVERAL CONTRACTS (the desk 10-28): each part is its contract's first offset + limit rows in the kind's order, each
 * row with its order values (_keys); all of them in that one order (each value compared as the database ordered it, nulls last, then the
 * newest #id), cut once at the offset. Every row of the list comes on exactly one page. Pure.
 */
export function mergedPage<R extends { id: number; _keys?: unknown[] }>(parts: R[][], dirs: number[], start: number, pageSize: number): R[] {
  const cmp = (a: unknown, b: unknown, dir: number): number => (a == null || b == null ? (a == null && b == null ? 0 : a == null ? 1 : -1)
    : (a < b ? -1 : a > b ? 1 : 0) * dir);
  return parts.flat().sort((a, b) => {
    for (let i = 0; i < dirs.length; i++) { const d = cmp(a._keys?.[i], b._keys?.[i], dirs[i]); if (d) return d; }
    return b.id - a.id;
  }).slice(start, start + pageSize);
}

export async function execQueryRecordsTyped(businessId: number, args: QueryArgsTyped, kinds: RecordKind[], tz: string): Promise<QueryOut> {
  // `window` is the merged page's own (below), never an input: one passed in is not read.
  args = { ...args, window: undefined };
  const kind = kinds.find((k) => k.kind === args?.kind);
  if (!kind) return { refused: [`there is no kind ${JSON.stringify(args?.kind)}; the kinds are ${kinds.filter((k) => k.entities?.length).map((k) => k.kind).join(", ")}`] };
  // Every contract by name from the registry of the product's modules (entities/registry.ts), never the stores made so far.
  const { allEntities } = await import("../entities/registry");
  const registry = await allEntities();
  const contractNamed = (n: string) => registry.get(n);
  const contracts = (kind.entities ?? []).map((n) => contractNamed(n)).filter((c): c is EntityContract => !!c);
  if (!contracts.length) return { refused: [`${kind.kind} has no contract to read`] };
  const { fieldsOf } = await import("../entities/customFields");
  const defs = new Map<string, AddedDef[]>();
  for (const d of await fieldsOf(businessId)) {
    const list = defs.get(d.entity) ?? defs.set(d.entity, []).get(d.entity)!;
    list.push({ id: d.id, key: d.key, label: d.label, type: d.type, unit: d.unit ?? null, choices: d.choices ?? null });
  }
  const days = Object.values(kind.query?.time ?? {}).map((t) => ({ key: t.field, label: t.describe }));
  const ctx: Ctx = { businessId, tz, defs, contracts: (n) => contractNamed(n), days };
  // A kind over two contracts on one table (the deal door): each contract read in turn, the rows together.
  // With no sort asked, the kind's own day (its first declared time), newest first, then the newest record: the order its list has always had.
  const own = kind.query?.time ? Object.values(kind.query.time)[0]?.field : undefined;
  // ONE LIST, ONE ORDER, ONE OFFSET (the desk 10-28: 36's deals, page 1 held 21 of 22 and the page at offset 21 held none; won deals #404,
  // #405, #406 and #408 never came back). Over several contracts, each read its own page at the offset and the pages were put together, so a
  // later page skipped what the other contract held before it. Each contract now reads its first offset + limit rows in the kind's order, and
  // the rows together are cut once, at the offset: the same list and order page 1 reads, for every kind and every argument.
  const start = Number.isInteger(args.offset) && Number(args.offset) >= 0 ? Number(args.offset) : 0;
  const pageSize = Math.max(1, Math.min(Number(args.limit) || 50, 500));
  const partArgs = contracts.length > 1 ? { ...args, window: start + pageSize } : args;
  const read = await Promise.all(contracts.map((c) => readOne(ctx, c, kind, partArgs, own, contracts.filter((o) => o !== c))));
  // A contract turned back only for a choice its vocabulary does not hold has no such records, when another contract of the kind holds it.
  const fits = read.filter((o) => !("refused" in o));
  const outs = fits.length && read.every((o) => !("refused" in o) || o.outsideOnly) ? fits : read;
  const refused = outs.flatMap((o) => ("refused" in o ? o.refused : []));
  if (refused.length) return { refused: Array.from(new Set(refused)) };
  if (outs.length === 1) return "rows" in outs[0] ? { ...outs[0], rows: outs[0].rows.map(({ _keys, ...r }) => r) } : outs[0];
  if ("catalog" in outs[0]) {
    const seen = new Map<string, CatalogField>();
    for (const o of outs) if ("catalog" in o) for (const f of o.catalog) seen.set(f.field, seen.has(f.field) ? { ...f, records: seen.get(f.field)!.records + f.records } : f);
    return { catalog: Array.from(seen.values()), kind: kind.kind, records: outs.reduce((n, o) => n + ("records" in o ? o.records : 0), 0) };
  }
  if ("groups" in outs[0]) {
    // The two contracts' groups as one: a count or a sum added, the lowest or highest of both, an average weighted by its records.
    const m = args.aggregate?.measure;
    const merged = new Map<string, { group: unknown; value: number | null; records: number }>();
    for (const o of outs) for (const g of ("groups" in o ? o.groups : [])) {
      const k = JSON.stringify(g.group ?? null);
      const was = merged.get(k);
      if (!was) { merged.set(k, { ...g }); continue; }
      const both = [was.value, g.value].filter((x): x is number => x != null);
      const value = !both.length ? null : m === "min" ? Math.min(...both) : m === "max" ? Math.max(...both)
        // An average over the groups that hold one: a group with no value is unknown, never 0 (BUILD-1031 rule 4).
        : m === "avg" ? (() => { const known = [was, g].filter((x) => x.value != null); const n = known.reduce((a, x) => a + x.records, 0); return n ? known.reduce((a, x) => a + (x.value as number) * x.records, 0) / n : null; })() : both.reduce((a, b) => a + b, 0);
      merged.set(k, { group: g.group, value, records: was.records + g.records });
    }
    return { measure: (outs[0] as { measure: string }).measure, total: outs.reduce((n, o) => n + ("total" in o ? o.total : 0), 0), groups: Array.from(merged.values()) };
  }
  // The two contracts' rows in one order: each row's own order values, compared the same way the database ordered each part.
  const dirs = args.sort?.length ? args.sort.map((x) => (x.dir === "desc" ? -1 : 1)) : [-1];
  const rows = mergedPage(outs.map((o) => ("rows" in o ? o.rows : [])), dirs, start, pageSize).map(({ _keys, ...r }) => r);
  const first = outs[0] as Extract<QueryOut, { rows: unknown }>;
  const total = outs.reduce((n, o) => n + ("total" in o ? o.total : 0), 0);
  const left = outs.reduce((n, o) => n + ("leftOut" in o && o.leftOut ? o.leftOut.records : 0), 0);
  const leftSaid = outs.map((o) => ("leftOut" in o ? o.leftOut?.said : undefined)).find(Boolean);
  return { ...first, rows, total, pageSize, offset: start, hasMore: start + rows.length < total,
    ...(left && leftSaid ? { leftOut: { records: left, said: leftSaid } } : {}),
    unknown: first.unknown.map((u) => ({ field: u.field, records: outs.reduce((n, o) => n + ("unknown" in o ? (o.unknown.find((x) => x.field === u.field)?.records ?? 0) : 0), 0) })) };
}

async function readOne(ctx: Ctx, c: EntityContract, kind: RecordKind, args: QueryArgsTyped, ownDay?: string, siblings: EntityContract[] = []): Promise<QueryOut> {
  // A FIELD ONLY ANOTHER CONTRACT OF THE KIND HOLDS (the deal door: a listing has no dealing terms): on this contract it is no
  // reason to turn the call back. A condition on it holds for none of this contract's records; a select of it is not on them.
  const nn = { i: 0 };
  const known = (x: EntityContract, path: string) => typeof walk(ctx, x, path, [], nn) !== "string";
  const elsewhere = (path: string) => !known(c, path) && siblings.some((o) => known(o, path));
  const kindName = kind.kind;
  const { readInWall } = await import("../tenant");
  const facts = factsOf(c);
  const added = ctx.defs.get(c.name) ?? [];
  const base = rowsOf(c, "r", ctx.businessId, !!args.includeClosed);
  const from = sql`from ${ident(tableOf(c))} ${ident("r")}`;
  const idCol = colOf("r", nameOf(c.idColumn));

  if (args.describe) {
    return readInWall(ctx.businessId, async (handle) => {
      const db = handle as unknown as Db;
      // A FACT READ THROUGH ITS SOURCE IS NO COLUMN OF THIS TABLE (the live-copy check, 10-23: deal_party's name, phone and email,
      // aa0fe255a, were counted as r."name" and every describe of it threw): it is counted as it is read, its source's SQL on the
      // row by id (valueOf, the same expression); every other fact by its column.
      const factValue = (f: (typeof facts)[number]): SQL => {
        const through = c.followed?.[f.key];
        return through ? sql`(select ${through} from ${c.table} where ${c.idColumn} = ${idCol})` : colOf("r", f.column!);
      };
      const counts = facts.length ? rowsOfResult(await db.execute(sql`select count(*)::int as "_all", ${sql.join(facts.map((f, i) => sql`count(${factValue(f)})::int as ${ident(`f${i}`)}`), sql`, `)} ${from} where ${base}`))[0] ?? {} : {};
      // The kind's own days that are no fact of the contract, with how many records hold each.
      const ownDays: Array<{ key: string; label: string; type: string; records: number }> = [];
      for (const d of ctx.days) {
        if (facts.some((f) => f.key === d.key)) continue;
        const col = dayColumn(ctx, c, d.key);
        if (!col) continue;
        const r = rowsOfResult(await db.execute(sql`select count(${colOf("r", col.column)})::int as n ${from} where ${base}`))[0];
        ownDays.push({ key: d.key, label: d.label, type: col.type, records: Number(r?.n ?? 0) });
      }
      const pathCounts: CatalogField[] = [];
      for (const p of kind.paths ?? []) {
        const cond = conditionSql(ctx, c, { field: p.field, op: "is_set" } as Condition, { i: 0 });
        if ("why" in cond) throw new Error(`records: ${kindName}'s declared path ${p.field} does not walk: ${cond.why.join("; ")}`);
        const r = rowsOfResult(await db.execute(sql`select count(*)::int as n ${from} where ${base} and ${cond.sql}`))[0];
        pathCounts.push({ field: p.field, label: p.label, type: p.type, link: p.link, records: Number(r?.n ?? 0) } as CatalogField);
      }
      const addedCounts = new Map(rowsOfResult(await db.execute(sql`select v."defId" as id, count(distinct v."recordId")::int as n from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${c.name} and v.current group by v."defId"`)).map((r) => [Number(r.id), Number(r.n)] as const));
      const inheritedCatalog = async (): Promise<CatalogField[]> => {
        if (!c.fieldsFrom) return [];
        const out: CatalogField[] = [];
        for (const d of (ctx.defs.get(c.fieldsFrom.entity) ?? []).filter((x) => !added.some((a) => a.key === x.key))) {
          const t = walk(ctx, c, d.key, [], { i: 0 });
          if (typeof t === "string") continue;
          const r = rowsOfResult(await db.execute(sql`select count(*)::int as n ${from} where ${base} and ${inheritedSql(ctx, t)} is not null`))[0];
          out.push({ field: d.key, label: d.label, type: d.type, unit: d.unit, ...(d.choices ? { choices: d.choices } : {}), added: true, of: c.fieldsFrom.label, records: Number(r?.n ?? 0) });
        }
        return out;
      };
      return {
        kind: kindName, records: Number(counts._all ?? 0),
        catalog: [
          ...facts.map((f, i) => ({ field: f.key, label: f.label, type: f.type, ...(f.unit ? { unit: f.unit } : {}), ...(f.choices ? { choices: f.choices } : {}), ...(f.link ? { link: f.link } : {}), records: Number(counts[`f${i}`] ?? 0) })),
          ...added.map((d) => ({ field: d.key, label: d.label, type: d.type, unit: d.unit, ...(d.choices ? { choices: d.choices } : {}), added: true, records: addedCounts.get(d.id) ?? 0 })),
          // The building's fields a record reads when it has none of its own (N1), with how many records hold one, theirs or its own.
          ...(await inheritedCatalog()),
          ...ownDays.map((d) => ({ field: d.key, label: d.label, type: d.type, records: d.records })),
          // The filters across a link the kind declares (#68), each by its path, with how many records hold one.
          ...pathCounts,
        ],
      };
    });
  }

  // Every condition checked before anything runs: one that does not fit turns the whole query back, each reason named.
  const n = { i: 0 };
  const why: string[] = [];
  const all = (args.where ?? []).map((w) => (w && typeof w.field === "string" && elsewhere(w.field.trim()) ? { why: [`"${w.field}" is not a field of ${c.name}`], outside: true } as const : conditionSql(ctx, c, w, n)));
  const groups = (args.anyOf ?? []).map((g) => (Array.isArray(g) ? g : []).map((w) => conditionSql(ctx, c, w, n)));
  for (const x of [...all, ...groups.flat()]) if ("why" in x) why.push(...x.why);
  const sortTerms = (args.sort ?? []).map((s) => ({ s, t: walk(ctx, c, String(s?.field ?? ""), [], n) }));
  for (const { s, t } of sortTerms) if (typeof t === "string") why.push(`sort ${t}`); else if (t.alias !== "r") why.push(`sort "${s.field}": a sort is on the record's own fields`);
  // A RANGE NAMED IS ITS FACTS (the owner's #81, 10-21, trace 3967: the card's "size" and "rent" walked to no field and were
  // left out silently, so 108 spaces came back with no size or rent and Claude said none was stated): its two ends, and its basis.
  const rangeOf = (k: string): string[] => {
    const r = (c.ranges as Record<string, { min: string; max: string; basis?: string }> | undefined)?.[k];
    return r ? [r.min, r.max, ...(r.basis ? [r.basis] : [])] : [k];
  };
  // A RECORD'S LINKS ARE IN ITS ROWS (pass 2, N12, trace 4133: tasks came back by their first twelve facts, without the deal each
  // is on, and the reply said task #689 was not linked to Halden's deal #398): asked with no select of a kind with no card, every
  // link its search reads (a deal, a contact, a building, by #id) joins the first twelve.
  const links = () => facts.filter((f) => f.type === "ref" && typeof walk(ctx, c, f.key, [], { i: 0 }) !== "string").map((f) => f.key);
  // EVERY VALUE READ FROM ANOTHER RECORD BY ID JOINS THEM TOO (Flow 11, 10-23: a deal's next step, its soonest open step or booked tour,
  // read by dealNextStep.ts, came after a deal's first twelve facts, so a summary read with no select said "no next step on file").
  const readsOf = () => Object.keys(c.reads ?? {});
  // ONE COMPLETE READ PER KIND (build-1031 Rule 1B, the owner's brief 10-30: a door saved on a listing was said "not saved" six times,
  // because the read did not show it): asked with no select, each row carries every field of the kind it holds, its own facts, the
  // values read from other records, and his added fields, all from the registry (the contract); a field a row does not carry holds no
  // value on it. A select reads those fields only, as before.
  const complete = !args.select?.length;
  const leftOut = (c.display as { wholeReadLeavesOut?: Record<string, string> } | undefined)?.wholeReadLeavesOut ?? {};
  const selected = Array.from(new Set((complete ? [...facts.map((f) => f.key).filter((k) => !(k in leftOut)), ...readsOf(), ...added.map((d) => d.key)] : args.select!).filter((k) => typeof k === "string" && k).flatMap(rangeOf)));
  const selectTerms = selected.filter((k) => !elsewhere(k)).map((k) => ({ k, t: walk(ctx, c, k, [], n) }));
  for (const { k, t } of selectTerms) if (typeof t === "string" && !(c.ranges && k in (c.ranges as object))) why.push(`select ${t}`);
  const agg = args.aggregate;
  let aggField: Terminal | null = null, groupField: Terminal | null = null;
  if (agg) {
    // parse-only: membership in a typed list of ids, keys or enum values
    if (!["count", "sum", "avg", "min", "max"].includes(agg.measure)) why.push(`aggregate: the measure ${JSON.stringify(agg.measure)} is none of count, sum, avg, min, max`);
    if (agg.measure !== "count") {
      const t = walk(ctx, c, String(agg.field ?? ""), [], n);
      // parse-only: membership in a typed list of ids, keys or enum values
      if (typeof t === "string") why.push(`aggregate ${t}`); else if (!["integer", "number", "money"].includes(t.type) || t.alias !== "r" || t.added) why.push(`aggregate "${agg.field}": ${agg.measure} takes a figure of the record itself`); else aggField = t;
    }
    // parse-only: membership in a typed list of ids, keys or enum values
    if (agg.grain != null && !(GRAINS as readonly string[]).includes(agg.grain)) why.push(`aggregate: the grain ${JSON.stringify(agg.grain)} is none of ${GRAINS.join(", ")}`);
    if (agg.groupBy) { const t = walk(ctx, c, agg.groupBy, [], n); if (typeof t === "string") why.push(`groupBy ${t}`); else if (t.alias !== "r" || t.added) why.push(`groupBy "${agg.groupBy}": a group is a field of the record itself`); else groupField = t; }
  }
  if (args.ids != null && (!Array.isArray(args.ids) || args.ids.some((x) => !Number.isInteger(Number(x))))) why.push("ids takes whole record ids");
  if (why.length) {
    // Turned back only for choices this contract does not hold, each in a condition every record must meet.
    const off = all.flatMap((x) => ("why" in x && x.outside ? x.why : []));
    return { refused: why, ...(off.length === why.length ? { outsideOnly: true } : {}) };
  }

  const conds: SQL[] = [base];
  for (const x of all) if ("sql" in x) conds.push(x.sql);
  // anyOf: the records that hold ANY one of its groups, each group all of its conditions.
  const ors = groups.filter((g) => g.length).map((g) => sql`(${sql.join(g.map((x) => ("sql" in x ? x.sql : sql`false`)), sql` and `)})`);
  if (ors.length) conds.push(sql`(${sql.join(ors, sql` or `)})`);
  if (args.ids?.length) conds.push(inList(idCol, args.ids.map((x) => Number(x))));
  // WHAT THE KIND LEAVES OUT UNTIL ASKED (RecordKind.hiddenUnlessAsked, typed): closed and lost deals, withdrawn campaigns. Left
  // out unless includeClosed, a condition on a field in `unless`, or records asked by id; how many is said with the answer.
  const h = kind.hiddenUnlessAsked;
  // Counting by one of those fields (count of deals GROUP BY stage) asks for every value of it, the closed ones too (the desk's L29).
  const askedFor = [...(args.where ?? []), ...(args.anyOf ?? []).flat()].some((w) => h?.unless.indexOf(String(w?.field ?? "").split(".")[0]) !== -1)
    || (!!agg?.groupBy && h?.unless.indexOf(String(agg.groupBy).split(".")[0]) !== -1);
  // A kind whose rule is for counts only (countsOnly, roles-1027) leaves nothing out of a list.
  const hideSql = h && !args.includeClosed && !askedFor && !args.ids?.length && (agg || !h.countsOnly) ? hideOf(ctx, c, h.hide, n) : null;
  const where = sql.join(hideSql ? [...conds, sql`not ${hideSql}`] : conds, sql` and `);

  return readInWall(ctx.businessId, async (handle) => {
      const db = handle as unknown as Db;
    if (agg) {
      const measure = agg.measure === "count" ? sql`count(*)::float` : sql.raw(`${agg.measure}("r"."${aggField!.column}")::float`);
      const grain = groupField && (groupField.type === "date" || groupField.type === "datetime") && agg.grain ? agg.grain : null;
      // A moment grouped is grouped by his clock: its day, week or hour where the business is.
      const local = groupField?.type === "datetime" ? sql`(${valueOf(groupField)} at time zone ${ctx.tz})` : groupField ? valueOf(groupField) : null;
      const groupExpr = groupField ? (grain === "day_of_week" ? sql`extract(isodow from ${local})::int` : grain === "hour_of_day" ? sql`extract(hour from ${local})::int`
        : grain ? sql`date_trunc(${grain}, ${local})::date` : valueOf(groupField)) : null;
      const res = rowsOfResult(await db.execute(groupExpr
        ? sql`select ${groupExpr} as g, ${measure} as v, count(*)::int as n ${from} where ${where} group by 1 order by 1`
        : sql`select ${measure} as v, count(*)::int as n ${from} where ${where}`));
      // What a counts-only rule left out of the figures, said with them (never left out unsaid).
      const leftOut = hideSql && h?.countsOnly ? Number(rowsOfResult(await db.execute(sql`select count(*)::int as n ${from} where ${sql.join([...conds, hideSql], sql` and `)}`))[0]?.n ?? 0) : 0;
      return { measure: agg.measure + (aggField ? ` of ${aggField.key}` : ""), total: res.reduce((s, r) => s + Number(r.n ?? 0), 0), groups: res.map((r) => ({ group: groupExpr ? r.g : null, value: r.v == null ? null : Number(r.v), records: Number(r.n ?? 0) })),
        ...(leftOut ? { leftOut: { records: leftOut, said: h!.said } } : {}) };
    }
    // UNKNOWN IS SAID: for each field of the record filtered or sorted on, the records that hold every other condition and state no value.
    const terms: Array<{ field: string; t: Terminal; at: number }> = [];
    all.forEach((x, i) => { if ("terminal" in x && x.terminal.alias === "r") terms.push({ field: args.where![i].field, t: x.terminal, at: i }); });
    for (const { s, t } of sortTerms) if (typeof t !== "string") terms.push({ field: s.field, t, at: -1 });
    const unknown: Array<{ field: string; records: number }> = [];
    const unknownRows: Array<{ field: string; ids: number[] }> = [];
    for (const u of Array.from(new Map(terms.map((x) => [x.field, x])).values())) {
      const empty = emptySql(ctx, u.t);
      if (!empty) continue;
      const others = [base, ...all.filter((_, i) => i !== u.at).flatMap((x) => ("sql" in x ? [x.sql] : []))];
      const r = rowsOfResult(await db.execute(sql`select ${idCol} as id ${from} where ${sql.join([...others, empty], sql` and `)}`));
      unknown.push({ field: u.field, records: r.length });
      if (args.includeUnknown && r.length) unknownRows.push({ field: u.field, ids: r.map((x) => Number(x.id)) });
    }
    const total = Number(rowsOfResult(await db.execute(sql`select count(*)::int as n ${from} where ${where}`))[0]?.n ?? 0);
    const leftOut = hideSql ? Number(rowsOfResult(await db.execute(sql`select count(*)::int as n ${from} where ${sql.join([...conds, hideSql], sql` and `)}`))[0]?.n ?? 0) : 0;
    const pageSize = Number.isInteger(args.window) && Number(args.window) > 0 ? Number(args.window) : Math.max(1, Math.min(Number(args.limit) || 50, 500));
    const start = Number.isInteger(args.window) ? 0 : Number.isInteger(args.offset) && Number(args.offset) >= 0 ? Number(args.offset) : 0;
    const exprOf = (tt: Terminal): SQL => (tt.inherit ? inheritedSql(ctx, tt) : tt.added ? sql`(select v.${sql.raw(`"${ADDED_COLUMN[tt.added.type] ?? "valueText"}"`)} from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${c.name} and v."recordId" = ${idCol} and v."defId" = ${tt.added.id} and v.current limit 1)` : valueOf(tt));
    // The kind's own day: a fact of the contract by that name, else the table's own column of that name (a record's createdAt).
    const ownCol = (() => {
      if (!ownDay) return null;
      const t = walk(ctx, c, ownDay, [], n);
      if (typeof t !== "string" && t.alias === "r" && t.column && !t.added) return valueOf(t);
      const col = (c.table as unknown as Record<string, unknown>)[ownDay];
      return col && typeof (col as { name?: unknown }).name === "string" ? colOf("r", nameOf(col)) : null;
    })();
    const keys: Array<{ expr: SQL; dir: "asc" | "desc" }> = sortTerms.length
      ? sortTerms.map(({ s, t }) => ({ expr: exprOf(t as Terminal), dir: s.dir === "desc" ? "desc" : "asc" }))
      : ownCol ? [{ expr: ownCol, dir: "desc" }] : [];
    const order = sql.join([...keys.map((k) => sql`${k.expr} ${sql.raw(k.dir)} nulls last`), sql`${idCol} desc`], sql`, `);
    const picked = rowsOfResult(await db.execute(sql`select ${idCol} as id${keys.length ? sql`, ${sql.join(keys.map((k, i) => sql`${k.expr} as ${ident(`k${i}`)}`), sql`, `)}` : sql``} ${from} where ${where} order by ${order} limit ${pageSize} offset ${start}`));
    const ids = picked.map((r) => Number(r.id));
    const keyOf = new Map(picked.map((r) => [Number(r.id), keys.map((_, i) => { const v = r[`k${i}`]; return v instanceof Date ? v.getTime() : typeof v === "string" && Number.isFinite(Number(v)) ? Number(v) : v; })]));
    // The rows, whole for the fields asked: each a contract fact as stored, or an added field's typed value with its unit and when it was said.
    const byId = new Map<number, Record<string, unknown>>();
    if (ids.length) for (const r of rowsOfResult(await db.execute(sql`select * ${from} where ${inList(idCol, ids)}`))) byId.set(Number(r[nameOf(c.idColumn)]), r);
    // THE FACTS READ THROUGH THEIR SOURCE (defineEntity follows, RC1): each as its source holds it now, over the column written then.
    const followed = Object.entries(c.followed ?? {});
    if (ids.length && followed.length) {
      const through = rowsOfResult(await db.execute(sql`select ${c.idColumn} as id, ${sql.join(followed.map(([, f], i) => sql`${f} as ${ident(`f${i}`)}`), sql`, `)} from ${c.table} where ${inList(c.idColumn, ids)}`));
      for (const t of through) {
        const r = byId.get(Number(t.id));
        if (!r) continue;
        followed.forEach(([k], i) => { const col = c.reads?.[k] ? k : (c.facts[k] as unknown as { column?: { name?: string } }).column?.name; if (col) r[col] = t[`f${i}`]; });
      }
    }
    const addedAsked = selectTerms.flatMap(({ t }) => (typeof t !== "string" && t.added && !t.inherit ? [t.added] : []));
    const addedVals = new Map<string, FieldValue>();
    if (ids.length && addedAsked.length) {
      for (const v of rowsOfResult(await db.execute(sql`select v."recordId", v."defId", v."valueNumber", v."valueUnit", v."valueBasis", v."valueDate", v."valueDatePrecision", v."valueBool", v."valueText", v."valueEnum", v."saidAt" from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${c.name} and v.current and ${inList(sql`v."recordId"`, ids)} and ${inList(sql`v."defId"`, addedAsked.map((d) => d.id))}`))) {
        const d = addedAsked.find((x) => x.id === Number(v.defId))!;
        const col = ADDED_COLUMN[d.type] ?? "valueText";
        addedVals.set(`${v.recordId}:${v.defId}`, { value: addedValue(d.type, v, col), unit: (v.valueUnit as string | null) ?? d.unit, basis: (v.valueBasis as string | null) ?? null, savedAt: v.saidAt ? String(v.saidAt) : null });
      }
    }
    const labelCol = facts.find((f) => f.key === c.labelField)?.column;
    const rows = ids.map((id) => {
      const r = byId.get(id) ?? {};
      const fields: Record<string, FieldValue> = {};
      for (const { k, t } of selectTerms) {
        if (typeof t === "string") continue;
        if (t.added) { fields[k] = addedVals.get(`${id}:${t.added.id}`) ?? { value: null, unit: t.added.unit }; continue; }
        if (t.alias !== "r") continue;
        fields[k] = { value: figure(t.type, r[t.column!] ?? null), ...(t.unitColumn ? { unit: (r[t.unitColumn] as string | null) ?? null } : t.unit ? { unit: t.unit } : {}), ...(t.basisColumn ? { basis: (r[t.basisColumn] as string | null) ?? null } : {}) };
      }
      return { id, kind: kindName, label: String((labelCol ? r[labelCol] : null) ?? `#${id}`), fields: complete ? held(fields) : fields, ...(keys.length ? { _keys: keyOf.get(id) } : {}) };
    });
    // WHAT READING THESE RECORDS TELLS THE CONVERSATION (defineEntity display.onRead: a shortlist read names its spaces' report, Rule 6).
    const onRead = (c.display as { onRead?: (businessId: number, ids: number[]) => Promise<void> } | undefined)?.onRead;
    if (onRead && ids.length) await onRead(ctx.businessId, ids).catch((e: unknown) => console.error(`[query_records] ${c.name}: what its read tells the conversation was not kept: ${(e as Error)?.message ?? e}`));
    // A READ PINNED TO ITS REPORT IS THAT REPORT'S READING (build-1031, the desk 10-30; defineEntity display.readingsByFile): pinned by the
    // query (its readings' file named) or by code (pinnedBy: a read of a shortlist's spaces is of the report that shortlist kept, Rule 6),
    // never by the model otherwise. Each row's facts as its newest reading in those reports states them, and the facts that name a file as
    // that reading's file; a fact that reading does not state is not on its row.
    const rb = (c.display as { readingsByFile?: { kind: string; link: string; file: string; names: Record<string, string>; day?: string; pinnedBy?: (businessId: number, ids: number[]) => Promise<Map<number, number[]> | null> } } | undefined)?.readingsByFile;
    const pin = rb ? (args.where ?? []).find((w) => w?.op === "eq" && w.field === `${rb.kind}:${rb.link}.${rb.file}` && Number.isInteger(Number(w.value))) : undefined;
    const pinned: Map<number, number[]> | null = !rb || !ids.length ? null : pin ? new Map(ids.map((id) => [id, [Number(pin.value)]] as const)) : rb.pinnedBy ? await rb.pinnedBy(ctx.businessId, ids) : null;
    const child = rb && pinned ? ctx.contracts(rb.kind) : undefined;
    // Each row's reading in its pinned report, kept for its other facts below.
    const pinnedReading = new Map<number, Record<string, unknown>>();
    if (rb && pinned && child) {
      const colKey = (k: string) => (child.facts[k] as unknown as { column?: { name?: string } } | undefined)?.column?.name;
      const removedCol = (child as unknown as { removable?: { column: { name: string } } }).removable?.column.name;
      const docs = Array.from(new Set(Array.from(pinned.values()).flat()));
      const readings = docs.length ? rowsOfResult(await db.execute(sql`select * from ${child.table} where ${child.tenantColumn} = ${ctx.businessId} and ${inList(sql.raw(`"${colKey(rb.file)}"`), docs)}
        and ${inList(sql.raw(`"${colKey(rb.link)}"`), ids)}${removedCol ? sql` and ${sql.raw(`"${removedCol}"`)} is null` : sql``} order by ${child.idColumn} desc`)) : [];
      // Each row's newest reading among its own reports: by the reading's own time, then the newer reading.
      const when = (x: Record<string, unknown>) => new Date(String(x[colKey("observedAt") ?? ""])).getTime();
      const readingOf = new Map<number, Record<string, unknown>>();
      for (const x of readings) {
        const id = Number(x[colKey(rb.link)!]);
        if (!(pinned.get(id) ?? []).some((d) => d === Number(x[colKey(rb.file)!]))) continue;
        const had = readingOf.get(id);
        if (!had || when(x) > when(had)) readingOf.set(id, x);
      }
      const dayOf = new Map(docs.length && rb.day ? rowsOfResult(await db.execute(sql`select id, to_char("reportDate", 'YYYY-MM-DD') as d from "businessDocuments" where ${inList(sql`id`, docs)} and "businessId" = ${ctx.businessId}`)).map((r) => [Number(r.id), r.d as string | null] as const) : []);
      const childKeys = new Set(Object.keys(child.facts));
      for (const row of rows) {
        const x = readingOf.get(row.id);
        if (!x) continue;
        pinnedReading.set(row.id, x);
        for (const { k, t } of selectTerms) {
          if (typeof t === "string" || t.alias !== "r" || t.added) continue;
          const from = rb.names[k] ?? (childKeys.has(k) ? k : null);
          if (!from) continue;
          const v = x[colKey(from) ?? ""] ?? null;
          if (v == null || v === "" || (Array.isArray(v) && !v.length)) { if (complete) delete row.fields[k]; else row.fields[k] = { ...row.fields[k], value: null }; continue; }
          row.fields[k] = { ...row.fields[k], value: figure(t.type, v) };
        }
        const day = dayOf.get(Number(x[colKey(rb.file)!])) ?? null;
        if (rb.day && k_in(selected, rb.day)) { if (day) row.fields[rb.day] = { value: day }; else if (complete) delete row.fields[rb.day]; else row.fields[rb.day] = { value: null }; }
      }
    }
    // AN INHERITED FIELD ASKED (N1): each row's own value, else its building's, said as the building's.
    const inheritAsked = selectTerms.flatMap(({ k, t }) => (typeof t !== "string" && t.inherit ? [{ k, t }] : []));
    if (ids.length && inheritAsked.length) {
      for (const { k, t } of inheritAsked) {
        const h = t.inherit!;
        const vals = async (entity: string, defId: number, recIds: number[]) => recIds.length ? new Map(rowsOfResult(await db.execute(sql`select v."recordId", v."valueNumber", v."valueUnit", v."valueBasis", v."valueDate", v."valueDatePrecision", v."valueBool", v."valueText", v."valueEnum", v."saidAt" from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${entity} and v.current and v."defId" = ${defId} and ${inList(sql`v."recordId"`, recIds)}`)).map((v) => [Number(v.recordId), v] as const)) : new Map<number, Record<string, unknown>>();
        const own = h.own ? await vals(t.contract.name, h.own.id, ids) : new Map<number, Record<string, unknown>>();
        const refOf = (id: number) => { const x = byId.get(id)?.[h.refColumn]; return typeof x === "number" ? x : x != null && Number.isFinite(Number(x)) ? Number(x) : null; };
        const theirs = await vals(h.entity, h.def.id, Array.from(new Set(ids.map(refOf).filter((x): x is number => x != null))));
        const col = ADDED_COLUMN[h.def.type] ?? "valueText";
        for (const row of rows) {
          const mine = own.get(row.id), ref = refOf(row.id), b = ref != null ? theirs.get(ref) : undefined;
          const v = mine ?? b;
          row.fields[k] = v ? { value: addedValue(h.def.type, v, col), unit: (v.valueUnit as string | null) ?? h.def.unit, basis: (v.valueBasis as string | null) ?? null, savedAt: v.saidAt ? String(v.saidAt) : null, ...(mine ? {} : { of: h.label }) }
            : { value: null, unit: h.def.unit };
        }
      }
    }
    // ASKED WITH NO SELECT, WHAT ELSE THESE ROWS HOLD (#81): every other fact and added field one of them has a value for, by
    // key with how many: a field not returned is never one not on file. THE SAME WHEN A FIELD SELECTED IS EMPTY ON EVERY ROW
    // (pass 2, N12, trace 4053: "Ceiling height, feet" was selected for file 01's 48 spaces, none holds it, all 48 hold their
    // clear height, and the reply said the report shows no ceiling height for any of them).
    const alsoOnFile: Array<{ field: string; label: string; records: number }> = [];
    const noneHold = args.select?.length && rows.length ? selected.filter((k) => rows.every((r) => (r.fields[k] as { value?: unknown } | undefined)?.value == null)) : [];
    // A FIELD SELECTED THAT NO ROW HOLDS, ON A KIND THAT KEEPS ITS OTHER FACTS (real-run-1031 item 1, run A turn 3): the gradeDoorCount of all
    // 14 Fremont spaces of the Oct 4 report was empty, the read listed "other facts, 14 records" among 39 fields, and the reply said the
    // report lists no roll-up door for any space while one space's other facts say "1 Grade Level Door". Each row then carries its other
    // facts as its file states them (its pinned report's reading, when the read is pinned), so the model reads them; nothing is matched.
    const otherKey = noneHold.length && ids.length ? otherFactsOf(c) : null;
    const otherCol = otherKey && !new Set(selected).has(otherKey) ? facts.find((f) => f.key === otherKey)?.column : undefined;
    const childOtherCol = child && otherKey ? (child.facts[otherKey] as unknown as { column?: { name?: string } } | undefined)?.column?.name : undefined;
    let otherFactsOn: string | undefined;
    // Each other fact once: its raw text only when it says more than its value, and no empty unit or basis (nothing it states is left out).
    const onceEach = (v: unknown): unknown => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, e]) => {
      if (!e || typeof e !== "object" || Array.isArray(e)) return [k, e];
      const o = e as Record<string, unknown>;
      return [k, Object.fromEntries(Object.entries(o).filter(([n, x]) => x != null && !(n === "raw" && String(x) === String(o.value))))];
    })) : v);
    if (otherKey && otherCol) {
      for (const row of rows) {
        const x = pinnedReading.get(row.id);
        const v = x && childOtherCol ? x[childOtherCol] : byId.get(row.id)?.[otherCol];
        if (v != null && !(typeof v === "object" && !Object.keys(v as object).length)) row.fields[otherKey] = { value: onceEach(v) };
      }
      if (rows.some((r) => r.fields[otherKey])) otherFactsOn = `no row holds ${noneHold.join(", ")} in its own field; each row carries its ${otherKey}, every other fact its file states of it, read whole: a fact stated there is on file for that row`;
    }
    if (noneHold.length && ids.length) {
      const shown = new Set([...selected, ...(otherFactsOn && otherKey ? [otherKey] : [])]);
      // A VALUE READ FROM ANOTHER RECORD IS NO COLUMN OF THE TABLE (F4, the realtor's 10-28 turn 19: a round of terms' "party", read through
      // its own SQL, was counted as r."party" and the database refused the whole count, 42703): counted through its SQL, as its rows read it.
      const others = facts.filter((f) => f.column && !shown.has(f.key) && f.key !== c.labelField && !c.reads?.[f.key]);
      if (others.length) {
        const counts = rowsOfResult(await db.execute(sql`select ${sql.join(others.map((f, i) => sql`count(${colOf("r", f.column!)})::int as ${ident(`o${i}`)}`), sql`, `)} ${from} where ${inList(idCol, ids)}`))[0] ?? {};
        others.forEach((f, i) => { const k = Number(counts[`o${i}`] ?? 0); if (k) alsoOnFile.push({ field: f.key, label: f.label, records: k }); });
      }
      const readOthers = Object.entries(c.reads ?? {}).filter(([k]) => !shown.has(k));
      if (readOthers.length) {
        const counts = rowsOfResult(await db.execute(sql`select ${sql.join(readOthers.map(([, r], i) => sql`count(${r.sql})::int as ${ident(`q${i}`)}`), sql`, `)} from ${c.table} where ${inList(c.idColumn, ids)}`))[0] ?? {};
        readOthers.forEach(([k, r], i) => { const n = Number(counts[`q${i}`] ?? 0); if (n) alsoOnFile.push({ field: k, label: r.label, records: n }); });
      }
      const addedOthers = added.filter((d) => !shown.has(d.key));
      if (addedOthers.length) {
        const byDef = new Map(rowsOfResult(await db.execute(sql`select v."defId" as id, count(distinct v."recordId")::int as n from "entityAttributeValues" v where v."businessId" = ${ctx.businessId} and v.entity = ${c.name} and v.current and ${inList(sql`v."recordId"`, ids)} group by v."defId"`)).map((r) => [Number(r.id), Number(r.n)] as const));
        for (const d of addedOthers) { const k = byDef.get(d.id) ?? 0; if (k) alsoOnFile.push({ field: d.key, label: d.label, records: k }); }
      }
    }
    // EMPTY MEANS UNKNOWN (build-1031 Rule 4): the complete read says what a field missing from a row is, in the result itself.
    return { rows, total, pageSize, offset: start, hasMore: start + ids.length < total, ...(complete && rows.length ? { notOnFile: `a field of ${c.name} that a row does not carry is not on file for it` } : {}), unknown, ...(unknownRows.length ? { unknownRows } : {}), ...(leftOut && h ? { leftOut: { records: leftOut, said: h.said } } : {}), ...(alsoOnFile.length ? { alsoOnFile } : {}), ...(noneHold.length ? { noneHold } : {}), ...(otherFactsOn ? { otherFactsOn } : {}) };
  });
}
