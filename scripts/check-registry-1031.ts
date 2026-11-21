/**
 * ONE REGISTRY (BUILD-1031 RULE 1D): the build fails when
 *   1. a column of a record's table is bound to no fact of its contract and not declared unread by it (id, businessId, createdAt and updatedAt are every row's own and
 *      apart; a system table is listed in systemTables.ts and has no record kind);
 *   2. a kind the brief links (Rule 1C: a task to its search or deal or client, a document to its client or deal, a client search to its
 *      client, a space to its building) declares no required link, so a write can skip it: a link is required when its contract's
 *      create requires one of its references (a `fact.ref`);
 *   3. (with a laptop copy, DATABASE_URL) a view the model reads by SQL leaves out a field of the record it reads (scripts/inventory-1031.ts
 *      counts them per view). A field its contract never shows (display.hide: a key the database makes, the record's own machinery) is
 *      not a field a view must show, and is not counted; nor is a fact declared a copy of another record's (Rule 5 copyOf). A view that reads another view (answers_hand) is followed to its tables.
 *      A kind view counts against its own kind only; a relation view counts each record it reads whose id it does not carry.
 * Each count may not grow past scripts/checks-1031-baseline.json and must reach 0 before a release; the release lane lowers the baseline
 * as each lane's merge brings it down. Pure for 1 and 2: the schema and the contracts in this process, no database.
 *   npx tsx scripts/check-registry-1031.ts
 */
import { readFileSync } from "node:fs";
import { getTableColumns, getTableName } from "drizzle-orm";
import { schemaTables } from "../server/entities/tableCheck";

const { allContracts } = await import("../server/entities/registry");
const contracts = await allContracts();
const BOOK = new Set(["id", "businessId", "createdAt", "updatedAt"]);

// The columns of facts a contract never shows (display.hide), per table: not counted against a view (3).
const hidden = new Map<string, Set<string>>();
for (const c of contracts) {
  // and the facts it declares a copy of another record's (Rule 5 copyOf): their home is the one a view must show
  const facts = (c as unknown as { facts: Record<string, { copyOf?: string }> }).facts;
  const hide = [...Object.keys((c as unknown as { display?: { hide?: Record<string, string> } }).display?.hide ?? {}), ...Object.entries(facts).filter(([, f]) => f.copyOf).map(([k]) => k)];
  const cols = new Map(c.bindings().map((b) => [b.field, (b.column as unknown as { name: string }).name]));
  const s = hidden.get(getTableName(c.table)) ?? new Set<string>();
  for (const h of hide) { const col = cols.get(h); if (col) s.add(col); }
  hidden.set(getTableName(c.table), s);
}
// 1. Columns bound to no fact.
const bound = new Map<string, Set<string>>();
const unreadOf = new Map<string, Set<string>>(); // declared unread: counted as declared for 1, never as a field a view must show (3)
for (const c of contracts) {
  const t = getTableName(c.table);
  const s = bound.get(t) ?? new Set<string>();
  for (const b of c.bindings()) s.add((b.column as unknown as { name: string }).name);
  // A column its contract declares unread (kept on file and read by nothing: a retired second store, Rule 1B's own way, tableCheck.ts
  // columnsDeclared) is declared, not unbound. It is every column of the table its contract's readColumns leaves out.
  const read = new Set(Object.values(c.readColumns).map((col) => (col as unknown as { name?: string }).name).filter(Boolean) as string[]);
  const u = unreadOf.get(t) ?? new Set<string>();
  // Its removal mark and its version (removable.column, version) are parts the contract names, declared as tableCheck.ts columnsDeclared
  // reads them (the build lane's ask, 10-30).
  const parts = c as unknown as { removable?: { column?: { name?: string } }; version?: { name?: string }; body?: Array<{ name?: string }>; secret?: Array<{ name?: string }> };
  // Its secrets (secret: [column]: a token, a key; never a fact, held by check-secret-and-kept-1031): declared, as body is.
  for (const col of parts.secret ?? []) if (col?.name) u.add(col.name);
  for (const col of [parts.removable?.column?.name, parts.version?.name]) if (col) u.add(col);
  // Its id and its tenant by their role, as tableCheck.ts columnsDeclared counts them (bl-1031c 9ff939c0b).
  const roles = c as unknown as { idColumn?: { name?: string }; tenantColumn?: { name?: string } };
  for (const col of [roles.idColumn?.name, roles.tenantColumn?.name]) if (col) u.add(col);
  // Its body (body: [column]: a document's rendered page, an upload's whole text), read whole by its own readers, never a fact, a
  // filter or a change line (the desk's ruling 10-30, Rule 1B): declared, as unread is.
  for (const col of parts.body ?? []) if (col?.name) u.add(col.name);
  for (const col of Object.values(getTableColumns(c.table)).map((x) => (x as unknown as { name: string }).name)) if (!read.has(col)) u.add(col);
  unreadOf.set(t, u);
  bound.set(t, s);
}
const unbound: string[] = [];
for (const { table } of schemaTables()) {
  const t = getTableName(table);
  if (!bound.has(t)) continue;
  for (const col of Object.values(getTableColumns(table)).map((c) => (c as unknown as { name: string }).name)) if (!BOOK.has(col) && !bound.get(t)!.has(col) && !unreadOf.get(t)?.has(col)) unbound.push(`${t}.${col}`);
}

// 2. The linked kinds of Rule 1C, each with a required link among its references.
// A task's links are held by their own check (scripts/check-task-links-1031.ts: every task create site that holds a search, deal, contact,
// tenancy or building passes it; the desk's option (a)): the task is answered there while that check is in the build line.
const taskByItsCheck = (await import("node:fs")).readFileSync("package.json", "utf8").includes("check-task-links-1031");
const LINKED = ["document", "client_search", "market_listing", ...(taskByItsCheck ? [] : ["task"])];
const noRequiredLink: string[] = [];
for (const name of LINKED) {
  const c = contracts.find((x) => x.name === name);
  if (!c) { noRequiredLink.push(`${name}: no such kind`); continue; }
  const facts = (c as unknown as { facts: Record<string, { kind?: string; to?: string }> }).facts;
  const refs = Object.entries(facts).filter(([, f]) => f.kind === "ref").map(([k]) => k);
  const spec = c as unknown as { create?: { required?: string[] }; links?: { required?: string[][] } };
  const required = new Set([...(spec.create?.required ?? []), ...(spec.links?.required ?? []).flat()]);
  if (!refs.some((r) => required.has(r))) noRequiredLink.push(`${name}: references ${refs.join(", ") || "none"}; none required on create`);
}

// 3. Views the model reads, on a laptop copy only.
let viewsMissing: number | null = null;
const U = process.env.DATABASE_URL ?? "";
// parse-only: the database address, to read only a laptop copy
if (/^postgres:\/\/[^@]+@localhost:55433\/rc1023_livecopy[a-z0-9_]*$/.test(U)) {
  const postgres = (await import("postgres")).default;
  const sql = postgres(U, { max: 1, prepare: false });
  // A view may read another view (the generated kind views read their hand SQL kept in answers_hand): each answers view is followed
  // through every view it reads to the tables underneath, and counted against those tables' facts.
  const rows = await sql.begin("isolation level repeatable read read only", (q: any) => q`select u.view_schema||'.'||u.view_name v, u.table_schema||'.'||u.table_name t, u.column_name c from information_schema.view_column_usage u`) as Array<{ v: string; t: string; c: string }>;
  const viewCols = await sql.begin("isolation level repeatable read read only", (q: any) => q`select table_schema||'.'||table_name v, column_name c from information_schema.columns where table_schema = 'answers'`) as Array<{ v: string; c: string }>;
  await sql.end();
  const reads = new Map<string, Array<{ t: string; c: string }>>();
  for (const r of rows) (reads.get(r.v) ?? reads.set(r.v, []).get(r.v)!).push({ t: r.t, c: r.c });
  const base = (v: string, seen = new Set<string>()): Map<string, Set<string>> => {
    const out = new Map<string, Set<string>>();
    if (seen.has(v)) return out;
    seen.add(v);
    for (const { t, c } of reads.get(v) ?? []) {
      if (reads.has(t)) { for (const [bt, cs] of base(t, seen)) { const s = out.get(bt) ?? new Set<string>(); for (const x of cs) s.add(x); out.set(bt, s); } }
      else { const s = out.get(t) ?? new Set<string>(); s.add(c); out.set(t, s); }
    }
    return out;
  };
  // EACH VIEW AGAINST ITS OWN ROW KIND (the desk's ruling 10-30: relation views carry ids, each kind has one complete read): a kind view
  // must show every field of its own kind; a relation view must carry the id of each record it reads. The kind of each kind view is the
  // table its generator spec names (the build lane's 0202/0205).
  const ROW_KIND: Record<string, string> = { "answers.v_suites": "listings", "answers.v_properties": "properties", "answers.v_contacts": "customers", "answers.v_tenancies": "tenancies" };
  // A VIEW DECLARED AGGREGATE (kindViews.ts AGGREGATE_VIEWS, the desk's ruling (b) 10-30; a check-rule change): linked by its own key, so
  // it is held to carrying each key column it declares instead of the id of each record it reads.
  const { AGGREGATE_VIEWS } = await import("../server/answers/kindViews");
  const colsOf = (v: string) => new Set(viewCols.filter((r) => r.v === v).map((r) => r.c));
  viewsMissing = 0;
  for (const v of [...reads.keys()].filter((v) => v.startsWith("answers."))) {
    const agg = AGGREGATE_VIEWS[v];
    if (agg) { const has = colsOf(v); const lacking = agg.key.filter((k) => !has.has(k)); viewsMissing += lacking.length; if (process.env.SHOW) for (const k of lacking) console.log(`  ${v} is declared aggregate but has no key column ${k}`); continue; }
    const own = ROW_KIND[v];
    for (const [t, used] of base(v)) {
      const name = t.slice(t.indexOf(".") + 1);
      if (own) { if (name === own) { const miss = [...(bound.get(name) ?? [])].filter((c) => !used.has(c) && !hidden.get(name)?.has(c)); viewsMissing += miss.length; if (process.env.SHOW) for (const c of miss) console.log(`  ${v} leaves out ${name}.${c}`); } }
      else if (bound.has(name) && !used.has("id")) { viewsMissing += 1; if (process.env.SHOW) console.log(`  ${v} reads ${name} without its id`); }
    }
  }
}

const B = JSON.parse(readFileSync("scripts/checks-1031-baseline.json", "utf8")) as Record<string, number>;
const rows: Array<[string, number | null, number]> = [
  ["registry.unbound-columns", unbound.length, B["registry.unbound-columns"] ?? 0],
  ["registry.linked-kinds-without-required-link", noRequiredLink.length, B["registry.linked-kinds-without-required-link"] ?? 0],
  ["registry.view-fields-missing", viewsMissing, B["registry.view-fields-missing"] ?? 0],
];
for (const [k, n, b] of rows) console.log(`${k}: ${n == null ? "not read (no laptop copy given)" : n} (baseline ${b}; 0 before a release)`);
for (const x of noRequiredLink) console.log(`  ${x}`);
if (process.env.SHOW) for (const x of unbound) console.log(`  unbound ${x}`);
process.exit(rows.some(([, n, b]) => n != null && n > b) ? 1 : 0);
