/**
 * QUERY_SQL: ONE SELECT OF CLAUDE'S OWN, OVER HIS VIEWS (UPLOAD-PLAN phase 5, the owner's approval 10-22). Claude writes the SQL;
 * the database answers. Migration 0097 made the views (schema "answers": v_suites, v_properties, v_contacts) and the two roles.
 *
 * What keeps it safe is the database, not the prompt:
 *   - THE ACCOUNT WALL. The transaction is scoped to the business from the session (app.business_id), and every table the views
 *     read has its row policy (0003). The views' owner (cram_answers) is no superuser and no table's owner, so the policies
 *     bind it: a view returns only this business's rows.
 *   - THE ROLE. The query runs as cram_reader, which may SELECT the three views and nothing else: no table, no write.
 *   - ONE STATEMENT, EXACTLY AS CHECKED. The SQL becomes one temporary view, sent by the extended protocol (one statement only;
 *     a second is refused by Postgres). Postgres parses it; its own query tree (pg_rewrite) names every relation the query reads,
 *     every function and operator it calls and every type it makes, by id. A relation that is not one of the views, a function
 *     outside the list below, an operator outside pg_catalog or a catalog-name type turns the query back, each named. Then that
 *     same view is read, so what runs is what was checked. (Why the functions are checked: the session's role can be changed back
 *     from inside a SELECT with set_config, and so can the business it is scoped to; neither is on the list.)
 *   - 5 SECONDS AND 500 ROWS. statement_timeout 5 s on the transaction; at most 500 rows come back, and when there are more it is
 *     said, never cut silently.
 *   - NOTHING KEPT. The transaction is always rolled back: the temporary view goes with it, and nothing it did stays.
 * The rows come back with the document and page each suite, building or contact was read from, for the answer to cite.
 * Shared code: it names no trade (each trade's views are described by its own sheet).
 */
import { randomBytes } from "node:crypto";

/** The tool's name. */
export const QUERY_SQL = "query_sql";
/** The role Claude's SQL runs as, and the schema of the views it may read (migration 0097). */
export const READER_ROLE = "cram_reader";
export const ANSWER_SCHEMA = "answers";
/** The plan's query safety (UPLOAD-PLAN phase 5): rows returned at most, and the statement timeout. */
export const ROW_LIMIT = 500;
export const STATEMENT_TIMEOUT = "5s";

/** What a call answers: the rows, or why nothing ran. */
export type SqlAnswer =
  | { refused: string[] }
  | { failed: string }
  | {
      columns: string[];
      rows: Array<Record<string, unknown>>;
      rowCount: number;
      /** True when the query has more than ROW_LIMIT rows: only the first ROW_LIMIT are here. */
      more: boolean;
      /** The row these start from (from 0), and every row the query has (cost-1028: a long answer is given a page at a time). */
      offset: number; total: number;
      /** Where each suite, building and contact in the rows was read from: the document and its page. */
      sources: Source[];
      ms: number;
    };
export type Source = { of: "suite" | "property" | "contact"; id: number; documentId: number | null; document: string | null; page: number | null };

/**
 * THE FUNCTIONS A QUESTION MAY CALL, by name, in pg_catalog only: aggregates, window functions, arithmetic, text, dates, JSON and
 * arrays. Casts between ordinary types and the operators of pg_catalog are allowed as well. Nothing that reads the system, changes
 * a setting, runs SQL from text, sleeps, locks or writes is here.
 */
export const ALLOWED_FUNCTIONS: readonly string[] = [
  // aggregates
  "count", "sum", "avg", "min", "max", "string_agg", "array_agg", "json_agg", "jsonb_agg", "json_object_agg", "jsonb_object_agg",
  "bool_and", "bool_or", "every", "stddev", "stddev_pop", "stddev_samp", "variance", "var_pop", "var_samp",
  "percentile_cont", "percentile_disc", "mode", "corr", "covar_pop", "covar_samp", "regr_slope", "regr_intercept", "regr_r2", "regr_count",
  // window functions
  "row_number", "rank", "dense_rank", "percent_rank", "cume_dist", "ntile", "lag", "lead", "first_value", "last_value", "nth_value",
  // arithmetic
  "abs", "round", "trunc", "floor", "ceil", "ceiling", "sign", "sqrt", "cbrt", "power", "pow", "mod", "div", "exp", "ln", "log", "log10",
  "width_bucket", "num_nulls", "num_nonnulls",
  // text
  "lower", "upper", "initcap", "length", "char_length", "character_length", "octet_length", "substr", "substring", "position", "strpos",
  "btrim", "ltrim", "rtrim", "replace", "translate", "concat", "concat_ws", "split_part", "left", "right", "lpad", "rpad", "repeat",
  "reverse", "starts_with", "overlay", "regexp_replace", "regexp_match", "regexp_matches", "regexp_like", "regexp_count",
  "regexp_split_to_array", "regexp_split_to_table", "to_char", "to_number", "format", "string_to_array", "array_to_string",
  // dates
  "now", "date_trunc", "date_part", "extract", "age", "make_date", "make_interval", "make_timestamp", "make_timestamptz", "to_date",
  "to_timestamp", "date_bin", "justify_days", "justify_hours", "justify_interval", "timezone", "isfinite",
  // JSON
  "jsonb_extract_path", "jsonb_extract_path_text", "json_extract_path", "json_extract_path_text", "jsonb_array_elements",
  "jsonb_array_elements_text", "jsonb_each", "jsonb_each_text", "jsonb_object_keys", "jsonb_typeof", "jsonb_array_length",
  "jsonb_build_object", "jsonb_build_array", "json_build_object", "json_build_array", "to_jsonb", "to_json", "jsonb_strip_nulls",
  "jsonb_path_query", "jsonb_path_query_first", "jsonb_path_exists", "jsonb_path_match", "jsonb_pretty",
  // arrays and series
  "unnest", "array_length", "cardinality", "array_position", "array_positions", "array_remove", "array_append", "array_prepend",
  "array_cat", "array_upper", "array_lower", "generate_series", "generate_subscripts",
  // ranges
  "int4range", "int8range", "numrange", "daterange", "lower_inf", "upper_inf", "isempty",
];

/** The types that name catalog objects (regclass and its kin): a query that makes one reads the catalog by name. */
const CATALOG_NAME_TYPES: readonly string[] = ["regclass", "regproc", "regprocedure", "regoper", "regoperator", "regtype", "regconfig",
  "regdictionary", "regnamespace", "regrole", "regcollation", "pg_node_tree"];

/** The keys of Postgres's serialized query tree whose value is an object's id, by what the id is. */
const TREE_KEYS = {
  relation: ["relid"],
  func: ["funcid", "aggfnoid", "winfnoid", "opfuncid", "tsmhandler", "hashfuncid", "negfuncid"],
  operator: ["opno", "sortop", "eqop"],
  type: ["consttype", "resulttype", "funcresulttype", "aggtype", "wintype", "opresulttype"],
} as const;
type IdKind = keyof typeof TREE_KEYS;

/**
 * Every object id a query tree names, by kind. The tree is Postgres's own machine output (nodeToString), never anyone's words; a
 * key's id is the number after it. A list of operators (a row comparison's `:opnos (o 96 97)`) gives each. An id read where none
 * is meant can only add an object to check, so the read errs toward refusing. Pure.
 */
export function idsInTree(tree: string): Record<IdKind, number[]> {
  const out: Record<IdKind, Set<number>> = { relation: new Set(), func: new Set(), operator: new Set(), type: new Set() };
  const kindOf = new Map<string, IdKind>();
  for (const k of Object.keys(TREE_KEYS) as IdKind[]) for (const key of TREE_KEYS[k]) kindOf.set(key, k);
  const words = tree.split(/[\s(){}]+/); // parse-only: Postgres's serialized query tree, split at its own delimiters
  for (let i = 0; i < words.length - 1; i++) {
    const w = words[i];
    if (w === ":opnos") {
      // ":opnos (o 96 97)": the list's marker "o", then its ids, until the next key.
      for (let j = i + 2; j < words.length && words[j] !== "" && words[j][0] !== ":"; j++) {
        const n = Number(words[j]);
        if (Number.isInteger(n) && n > 0) out.operator.add(n);
      }
      continue;
    }
    if (w[0] !== ":") continue;
    const kind = kindOf.get(w.slice(1));
    if (!kind) continue;
    const n = Number(words[i + 1]);
    if (Number.isInteger(n) && n > 0) out[kind].add(n);
  }
  return { relation: Array.from(out.relation), func: Array.from(out.func), operator: Array.from(out.operator), type: Array.from(out.type) };
}

/** A postgres.js transaction handle, as much of it as is used here. */
type Tx = {
  unsafe: (query: string, args?: unknown[], opts?: Record<string, unknown>) => Promise<Array<Record<string, unknown>> & { columns?: Array<{ name: string }> }>;
};

/** Why a query is turned back: each relation, function, operator and type it names that a question may not use. */
async function refusalsOf(tx: Tx, viewName: string): Promise<string[]> {
  const [own] = await tx.unsafe(`SELECT ev_action::text AS tree, ev_class::int AS self FROM pg_catalog.pg_rewrite WHERE ev_class = $1::regclass`, [`pg_temp.${viewName}`]);
  if (!own) return ["the query could not be checked: Postgres kept no tree for it"];
  const ids = idsInTree(String(own.tree));
  const self = Number(own.self);
  const why: string[] = [];
  if (ids.relation.length) {
    const rels = await tx.unsafe(
      `SELECT c.oid::int AS id, n.nspname AS schema, c.relname AS name, c.relkind::text AS kind FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE c.oid = ANY($1::oid[])`,
      [ids.relation]);
    for (const r of rels) {
      if (Number(r.id) === self) continue;
      if (r.schema === ANSWER_SCHEMA && r.kind === "v") continue;
      why.push(`it reads ${r.schema}.${r.name}; a question reads only the views of schema ${ANSWER_SCHEMA}`);
    }
    if (rels.length < ids.relation.filter((id) => id !== self).length) why.push("it reads a relation that is not one of the views");
    // THE SPACES ON FILE ARE NOT READ BY A QUESTION'S SQL (build-1030 M6, the owner's order 10-30): tonight's matching filtered on the
    // building's size range and let in spaces too small, and the side by side left out the monthly totals. Any view whose definition
    // reads the listings (Postgres's own dependencies, followed through views) is refused; which spaces fit is match, what they cost
    // side by side is compare (match.ts).
    const views = rels.filter((r) => Number(r.id) !== self && r.schema === ANSWER_SCHEMA && r.kind === "v").map((r) => Number(r.id));
    if (views.length) {
      const onListings = await tx.unsafe(
        `WITH RECURSIVE dep(view, rel) AS (
           SELECT r.ev_class, d.refobjid FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_depend d ON d.objid = r.oid AND d.refobjid <> r.ev_class WHERE r.ev_class = ANY($1::oid[])
           UNION SELECT dep.view, d.refobjid FROM dep JOIN pg_catalog.pg_rewrite r ON r.ev_class = dep.rel JOIN pg_catalog.pg_depend d ON d.objid = r.oid AND d.refobjid <> dep.rel)
         SELECT DISTINCT v.relname AS name FROM dep JOIN pg_catalog.pg_class v ON v.oid = dep.view JOIN pg_catalog.pg_class t ON t.oid = dep.rel
           JOIN pg_catalog.pg_namespace tn ON tn.oid = t.relnamespace WHERE tn.nspname = 'public' AND t.relname IN ('listings', 'listingHistory')`,
        [views]);
      for (const v of onListings) why.push(`it reads ${ANSWER_SCHEMA}.${v.name}, which holds the spaces on file; which spaces fit is answered by match, and what they cost side by side by compare`);
    }
  }
  if (ids.func.length) {
    const fns = await tx.unsafe(
      `SELECT p.oid::int AS id, n.nspname AS schema, p.proname AS name,
              EXISTS (SELECT 1 FROM pg_catalog.pg_cast k WHERE k.castfunc = p.oid) AS is_cast,
              EXISTS (SELECT 1 FROM pg_catalog.pg_operator o JOIN pg_catalog.pg_namespace onn ON onn.oid = o.oprnamespace WHERE o.oprcode = p.oid AND onn.nspname = 'pg_catalog') AS is_operator,
              pg_catalog.format_type(p.prorettype, NULL) AS returns
         FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE p.oid = ANY($1::oid[])`,
      [ids.func]);
    for (const f of fns) {
      const named = f.schema === "pg_catalog" && ALLOWED_FUNCTIONS.indexOf(String(f.name)) >= 0;
      const plain = f.schema === "pg_catalog" && (f.is_cast === true || f.is_operator === true) && CATALOG_NAME_TYPES.indexOf(String(f.returns)) < 0;
      if (!named && !plain) why.push(`it calls ${f.schema === "pg_catalog" ? "" : `${f.schema}.`}${f.name}, which a question may not call`);
    }
    if (fns.length < ids.func.length) why.push("it calls a function that is not on file");
  }
  if (ids.operator.length) {
    const ops = await tx.unsafe(
      `SELECT o.oid::int AS id, n.nspname AS schema, o.oprname AS name FROM pg_catalog.pg_operator o JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace WHERE o.oid = ANY($1::oid[])`,
      [ids.operator]);
    for (const o of ops) if (o.schema !== "pg_catalog") why.push(`it uses the operator ${o.schema}.${o.name}, which a question may not use`);
    if (ops.length < ids.operator.length) why.push("it uses an operator that is not on file");
  }
  if (ids.type.length) {
    const types = await tx.unsafe(
      `SELECT t.oid::int AS id, n.nspname AS schema, t.typname AS name FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace WHERE t.oid = ANY($1::oid[])`,
      [ids.type]);
    for (const t of types) if (t.schema === "pg_catalog" && CATALOG_NAME_TYPES.indexOf(String(t.name)) >= 0) why.push(`it makes a ${t.name}, which reads the system catalog`);
  }
  return Array.from(new Set(why));
}

/** The view columns that name a record, and the view that says where it was read from. Our own views' names (0097). */
const RECORD_COLUMNS = [
  { column: "suite_id", of: "suite", view: "v_suites" },
  { column: "property_id", of: "property", view: "v_properties" },
  { column: "contact_id", of: "contact", view: "v_contacts" },
] as const;

/** Where each record in the rows was read from: the document and page, read through the same wall and role. */
async function sourcesOf(tx: Tx, columns: string[], rows: Array<Record<string, unknown>>): Promise<Source[]> {
  const out: Source[] = [];
  for (const rc of RECORD_COLUMNS) {
    if (columns.indexOf(rc.column) < 0) continue;
    const ids = Array.from(new Set(rows.map((r) => Number(r[rc.column])).filter((n) => Number.isInteger(n) && n > 0)));
    if (!ids.length) continue;
    const found = await tx.unsafe(
      `SELECT ${rc.column}::int AS id, document_id::int AS document_id, document_name, source_page::int AS page FROM ${ANSWER_SCHEMA}.${rc.view} WHERE ${rc.column} = ANY($1::int[])`,
      [ids]);
    for (const f of found) out.push({ of: rc.of, id: Number(f.id), documentId: f.document_id == null ? null : Number(f.document_id), document: (f.document_name as string | null) ?? null, page: f.page == null ? null : Number(f.page) });
  }
  return out;
}

/** Thrown to end the transaction with a rollback, carrying what to answer. */
class Answered extends Error { constructor(public readonly answer: SqlAnswer) { super("answered"); } }

/**
 * Run one SELECT of Claude's for one business. `client` is the app's own postgres client (server/db.ts getSql, outside any tenant
 * scope); the transaction scopes itself. Never throws for a bad query: a refusal or a failure is the answer, said plainly.
 */
export async function runQuerySql(client: { begin: (fn: (tx: Tx) => Promise<unknown>) => Promise<unknown> }, businessId: number, text: string, offset = 0): Promise<SqlAnswer> {
  const from = Number.isInteger(offset) && offset > 0 ? offset : 0;
  if (!Number.isInteger(businessId) || businessId <= 0) throw new Error(`Refusing to scope the database to ${JSON.stringify(businessId)}`);
  const query = String(text ?? "").trim();
  if (!query) return { refused: ["no SQL was given: one SELECT over the views"] };
  const t0 = performance.now();
  const viewName = `q_${randomBytes(8).toString("hex")}`;
  try {
    await client.begin(async (tx) => {
      // Our own text: the role, the business (a checked whole number), the timeout and where names are found.
      await tx.unsafe(`SET LOCAL ROLE ${READER_ROLE}; SET LOCAL app.business_id = '${businessId}'; SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'; SET LOCAL search_path = ${ANSWER_SCHEMA}`);
      // One statement only: the extended protocol (simple: false) takes exactly one; a second is an error from Postgres.
      await tx.unsafe(`CREATE TEMP VIEW ${viewName} AS\n${query}\n`, [], { simple: false });
      const refused = await refusalsOf(tx, viewName);
      if (refused.length) throw new Answered({ refused });
      // Our own text: the offset is a checked whole number.
      const got = await tx.unsafe(`SELECT * FROM pg_temp.${viewName} OFFSET ${from} LIMIT ${ROW_LIMIT + 1}`, [], { simple: false });
      const columns = (got.columns ?? []).map((c) => c.name);
      const rows = Array.from(got).slice(0, ROW_LIMIT);
      const more = got.length > ROW_LIMIT;
      // Every row the query has: known from the page unless more lie past it.
      const total = more ? Number((await tx.unsafe(`SELECT count(*)::int AS n FROM pg_temp.${viewName}`, [], { simple: false }))[0]?.n ?? 0) : from + rows.length;
      const sources = await sourcesOf(tx, columns, rows);
      throw new Answered({ columns, rows, rowCount: rows.length, more, offset: from, total, sources, ms: Math.round(performance.now() - t0) });
    });
    return { failed: "the query ended without an answer" };
  } catch (e) {
    if (e instanceof Answered) return e.answer;
    const err = e as { code?: string; message?: string };
    // 57014: Postgres cancelled the statement at the timeout (its own error code, not its words).
    if (err.code === "57014") return { failed: `it ran past the ${STATEMENT_TIMEOUT} limit and was stopped; narrow it with a condition or an aggregate` };
    return { failed: `Postgres turned it back: ${err.message ?? String(e)}` };
  }
}

/** The run for one business on the app's own client, outside any tenant scope (the transaction scopes itself). */
export async function execQuerySql(businessId: number, text: string, offset = 0): Promise<SqlAnswer> {
  const { outsideScope } = await import("../tenant");
  return outsideScope(async () => {
    const { getSql } = await import("../db");
    const client = await getSql();
    if (!client) return { failed: "the database is not available just now" };
    return runQuerySql(client as never, businessId, text, offset);
  });
}

/**
 * AN ANSWER BY SQL, PRINTED BY CODE (plan 11-03, 2.3): one line per row, each column as the view names it, its value as the row holds it;
 * a row's own name column (name, address, title) first. Put in the answer's words (renderRecords.ts printSaid); the rows stay the data.
 * Returns the lines printed ([] outside a chat turn or for no rows).
 */
export async function printSqlRows(out: Extract<SqlAnswer, { rows: unknown[] }>): Promise<string[]> {
  if (!out.rows.length) return [];
  const NAME_COLUMNS = ["name", "title", "address", "tenant_name", "file_name"];
  const nameCol = out.columns.find((c) => NAME_COLUMNS.indexOf(c) >= 0);
  const said = (v: unknown) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "object" ? JSON.stringify(v) : String(v));
  const lines = out.rows.map((r) => {
    const row = r as Record<string, unknown>;
    // parse-only: underscores in a view's own column name, shown as spaces
    const cells = out.columns.filter((c) => c !== nameCol).map((c) => { const v = said(row[c]); return v ? `${c.replace(/_/g, " ")}: ${v}` : ""; }).filter(Boolean);
    return `- ${[nameCol ? said(row[nameCol]) : "", ...cells].filter(Boolean).join(" · ")}`;
  });
  const { printSaid } = await import("../records/renderRecords");
  return printSaid("query_sql", [`${out.rows.length.toLocaleString("en-US")} ${out.rows.length === 1 ? "row" : "rows"}${out.more ? ` of ${out.total.toLocaleString("en-US")}` : ""}:`, ...lines].join("\n"));
}
