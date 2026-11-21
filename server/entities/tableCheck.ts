/**
 * EVERY TABLE HAS A DEFINITION (spec 4.6, 10-19): each table drizzle/schema.ts exports is a record kind with a contract in
 * the registry, or a system table listed in systemTables.ts. A table that is neither is missing, and the startup check
 * (scripts/boot-check.ts, scripts/contract-check.mjs) fails on it. Also checked, from each contract's own declarations: its
 * table is in the schema, a system table has no contract (it is one or the other), every listed system table exists, and
 * every fact's column is of its type (defineEntity.ts bindings, facts.ts COLUMN_TYPES).
 *
 * Read from the schema module and the contracts themselves, never from any file's words. Pure: no database.
 */
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "../../drizzle/schema";
import type { EntityContract } from "./defineEntity";
import { SYSTEM_TABLES } from "./systemTables";

export type TableCheck = {
  /** Every table the schema exports, by its export name. */
  tables: string[];
  /** The tables with a business column. */
  businessTables: string[];
  /** Contracts loaded, and the tables they cover. */
  contracts: number;
  withContract: string[];
  system: string[];
  /** Neither a contract's nor a system table: must be none. */
  missing: string[];
  /** Listed as system and covered by a contract too, or listed and not in the schema: must be none. */
  systemWithContract: string[];
  systemNotInSchema: string[];
  /** A contract whose table is not one the schema exports: must be none. */
  contractOffSchema: string[];
  /** A fact whose column is not of its type ("contract.field: column is X, wants Y"): must be none. */
  badBindings: string[];
  /** Every jsonb column, table.column, and whether its table is a record kind's. */
  jsonColumns: Array<{ column: string; record: boolean }>;
};

/** Every table the schema exports, by export name. */
export function schemaTables(): Array<{ name: string; table: PgTable }> {
  return Object.entries(schema).filter(([, v]) => is(v, PgTable)).map(([name, v]) => ({ name, table: v as PgTable }));
}

export function checkTables(contracts: EntityContract[]): TableCheck {
  const all = schemaTables();
  // By the table's SQL name (unique in the database), so a contract loaded through another module instance still matches.
  const byTable = new Map<string, string>(all.map((t) => [getTableName(t.table), t.name]));
  const covered = new Set<string>();
  const contractOffSchema: string[] = [];
  const badBindings: string[] = [];
  for (const c of contracts) {
    const name = byTable.get(getTableName(c.table));
    if (name) covered.add(name); else contractOffSchema.push(`${c.name} (${getTableName(c.table)})`);
    for (const b of c.bindings()) {
      const type = (b.column as unknown as { columnType?: string }).columnType ?? "?";
      if (!new Set(b.types).has(type)) badBindings.push(`${c.name}.${b.field}: column is ${type}, wants ${b.types.join(" or ")}`);
    }
  }
  const names = all.map((t) => t.name);
  const system = names.filter((n) => n in SYSTEM_TABLES);
  const jsonColumns: TableCheck["jsonColumns"] = [];
  for (const t of all) {
    for (const [key, col] of Object.entries(getTableColumns(t.table))) {
      if ((col as unknown as { columnType?: string }).columnType === "PgJsonb") jsonColumns.push({ column: `${t.name}.${key}`, record: covered.has(t.name) });
    }
  }
  return {
    tables: names,
    businessTables: all.filter((t) => "businessId" in getTableColumns(t.table)).map((t) => t.name),
    contracts: contracts.length,
    withContract: names.filter((n) => covered.has(n)),
    system,
    missing: names.filter((n) => !covered.has(n) && !(n in SYSTEM_TABLES)),
    systemWithContract: system.filter((n) => covered.has(n)),
    systemNotInSchema: Object.keys(SYSTEM_TABLES).filter((n) => !new Set(names).has(n)),
    contractOffSchema,
    badBindings,
    jsonColumns,
  };
}

/** The check's failures, each said; none: it passes. */
export function tableCheckFailures(r: TableCheck): string[] {
  return [
    ...r.missing.map((n) => `table ${n} has no contract and is no listed system table`),
    ...r.systemWithContract.map((n) => `table ${n} is listed as a system table and has a contract`),
    ...r.systemNotInSchema.map((n) => `system table ${n} is not in the schema`),
    ...r.contractOffSchema.map((n) => `contract ${n} is on a table the schema does not export`),
    ...r.badBindings.map((b) => `column type: ${b}`),
  ];
}

/** One line for the startup output. */
export function tableCheckLine(r: TableCheck): string {
  return `${r.tables.length} tables (${r.businessTables.length} with a business column), ${r.contracts} contracts on ${r.withContract.length} tables, ${r.system.length} system tables, missing ${r.missing.length}`;
}

/**
 * EVERY COLUMN OF A RECORD'S TABLE, AS ITS CONTRACT DECLARES IT (build-1031 Rule 1B and 1D: "the registry declares every record kind,
 * field and required link once"): a fact; or a column the contract names for another part, its removal mark (removable), its version,
 * its scope, a listed-out mark, its identity (upsert.by), a column it derives from its facts (create.derive), a column kept and read
 * by nothing (unread); or the row's own bookkeeping (id, its business, when made and changed). By SQL column name. Pure.
 */
export function columnsDeclared(c: EntityContract): Map<string, string> {
  const x = c as unknown as {
    unread?: unknown[]; secret?: unknown[]; body?: unknown[]; removable?: { column: unknown }; version?: unknown; scope?: { column: unknown };
    listed?: { empty?: unknown[]; notTrue?: unknown[] }; upsert?: { by: string }; create?: { derive?: (f: Record<string, unknown>) => Record<string, unknown> };
  };
  const out = new Map<string, string>();
  const nameOf = (col: unknown) => (col as { name?: string } | undefined)?.name;
  const put = (col: unknown, how: string) => { const n = nameOf(col); if (n && !out.has(n)) out.set(n, how); };
  for (const b of c.bindings()) put(b.column, "fact");
  for (const k of ["id", "businessId", "createdAt", "updatedAt"]) out.set(k, out.get(k) ?? "bookkeeping");
  // Its id and its tenant by their role (the feature lane, 10-30; a check-rule change): a tenant column named otherwise is declared too.
  put((c as unknown as { idColumn?: unknown }).idColumn, "its id");
  put((c as unknown as { tenantColumn?: unknown }).tenantColumn, "its tenant");
  for (const col of x.unread ?? []) put(col, "kept, read by nothing");
  for (const col of x.secret ?? []) put(col, "a credential, never a fact or a read");
  for (const col of x.body ?? []) put(col, "the record's own body, read whole by its readers");
  if (x.removable) put(x.removable.column, "its removal mark");
  if (x.version) put(x.version, "its version");
  if (x.scope) put(x.scope.column, "its scope");
  for (const col of [...(x.listed?.empty ?? []), ...(x.listed?.notTrue ?? [])]) put(col, "listed out by it");
  const cols = getTableColumns(c.table as never) as Record<string, unknown>;
  if (x.upsert?.by) put(cols[x.upsert.by], "its identity");
  try { for (const k of Object.keys(x.create?.derive?.({}) ?? {})) put(cols[k], "derived from its facts"); } catch { /* a derive that needs facts given: its columns are named by a fact or above */ }
  return out;
}

/** The columns of record tables no contract declares, table.column: must be none (Rule 1D). Pure. */
export function undeclaredColumns(contracts: EntityContract[]): string[] {
  const byTable = new Map<string, Map<string, string>>();
  for (const c of contracts) {
    const t = getTableName(c.table);
    const had = byTable.get(t) ?? new Map<string, string>();
    for (const [k, v] of Array.from(columnsDeclared(c))) if (!had.has(k)) had.set(k, v);
    byTable.set(t, had);
  }
  const out: string[] = [];
  for (const { table } of schemaTables()) {
    const t = getTableName(table);
    const declared = byTable.get(t);
    if (!declared) continue;
    for (const col of Object.values(getTableColumns(table))) { const n = (col as unknown as { name: string }).name; if (!declared.has(n)) out.push(`${t}.${n}`); }
  }
  return out;
}
