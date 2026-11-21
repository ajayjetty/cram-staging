/**
 * CREDENTIALS NEVER REACH THE MODEL, AND FACTS KEPT BY THEIR DOORS ARE NEVER SET BY IT (build-1031, the desk's rulings 10-30; check-rule
 * changes, recorded as such).
 *
 * 1. A column a contract declares `secret` (a token, a key, a password) is no fact of any contract on its table, so it is never in
 *    query_records, a form or a change line; and no answers kind view reads it or adds it (kindViewColumns.ts, generated).
 * 2. A fact a contract declares `keptByDoors` is in neither its create form nor its update form, the forms change_record gives the model.
 *
 * Each finding is listed; any finding fails the build. Reads the registry only: no database, no model call.
 */
import { getTableName } from "drizzle-orm";

const { allContracts } = await import("../server/entities/registry");
const { KIND_VIEW_COLUMNS, KIND_VIEW_READS } = await import("../server/answers/kindViewColumns");
const { KIND_VIEWS } = await import("./kindViewsAll");

type Loose = {
  name: string; table: unknown; secret?: unknown[]; keptByDoors?: Record<string, string>;
  bindings: () => Array<{ column: unknown }>; fields: Record<string, { fact: string }>;
  createSchema: { shape: Record<string, unknown> }; updateSchema: { shape: Record<string, unknown> };
};
const contracts = (await allContracts()) as unknown as Loose[];
const nameOf = (col: unknown) => (col as { name?: string } | undefined)?.name;
const found: string[] = [];

// 1. Secret columns, by table.
const secretBy = new Map<string, Set<string>>();
for (const c of contracts) for (const col of c.secret ?? []) {
  const t = getTableName(c.table as never);
  (secretBy.get(t) ?? secretBy.set(t, new Set()).get(t)!).add(nameOf(col)!);
}
for (const c of contracts) {
  const secret = secretBy.get(getTableName(c.table as never));
  if (!secret) continue;
  for (const b of c.bindings()) if (secret.has(nameOf(b.column)!)) found.push(`secret ${getTableName(c.table as never)}.${nameOf(b.column)} is a fact of ${c.name}`);
}
for (const k of KIND_VIEWS) {
  const t = getTableName(k.contract().table as never);
  const secret = secretBy.get(t);
  if (!secret) continue;
  for (const col of [...(KIND_VIEW_READS[k.view] ?? []), ...(KIND_VIEW_COLUMNS[k.view] ?? []).map((x) => x.column)]) {
    if (secret.has(col)) found.push(`secret ${t}.${col} is read by the view ${k.view}`);
  }
}

// 2. Facts kept by their doors, against the model's forms.
let kept = 0;
for (const c of contracts) {
  for (const fact of Object.keys(c.keptByDoors ?? {})) {
    kept++;
    const fields = Object.entries(c.fields).filter(([, d]) => d.fact === fact).map(([n]) => n);
    for (const f of fields) {
      if (f in c.createSchema.shape) found.push(`${c.name}.${fact} is kept by its doors, and the create form takes ${f}`);
      if (f in c.updateSchema.shape) found.push(`${c.name}.${fact} is kept by its doors, and the update form takes ${f}`);
    }
  }
}

for (const f of found) console.log(`  ${f}`);
console.log(`secret-and-kept: ${[...secretBy.values()].reduce((n, s) => n + s.size, 0)} secret column(s), ${kept} fact(s) kept by their doors; ${found.length} finding(s) (0 before a release)`);
process.exit(found.length ? 1 : 0);
