/**
 * ONE RECORD OF ANY KIND IN THE REGISTRY, MADE AND CHANGED AS A TEST NEEDS (test code only): `seedRecord` makes a row of a contract's
 * table with a value of its own type in every column that must have one, and `changeTries` names the values a fact is offered, one by
 * one, until its store takes one. Shared by the tests that run over every kind (every-kind-undoes, stale-write-refused).
 */
import { one, rawSql, rows } from "./helpers";

type Column = { name: string; type: string; udt: string; needs: boolean };
const columns = (table: string) => rows<Column>(`select column_name as name, data_type as type, udt_name as udt, (is_nullable = 'NO' and column_default is null) as needs from information_schema.columns where table_name = $1`, [table]);
let n = 0;
/** A made-up value of a column's own type, for a column that must have one. */
async function value(c: Column): Promise<unknown> {
  n++;
  if (c.type === "USER-DEFINED") return (await one<{ v: string }>(`select e.enumlabel as v from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = $1 order by e.enumsortorder limit 1`, [c.udt])).v;
  if (/int|numeric|double|real/.test(c.type)) return n;
  if (c.type === "boolean") return false;
  if (c.type === "date") return "2026-01-05";
  if (/timestamp/.test(c.type)) return "2026-01-05T10:00:00Z";
  if (/^time/.test(c.type)) return "10:00:00";
  if (/json/.test(c.type)) return {};
  if (c.type === "ARRAY") return [];
  return `made up ${n}`;
}

/** A fact's own list of choices, when it has one (a union's options are forms, not values, and are left out). */
const choicesOf = (f: any): unknown[] => ((f?.schema?.options ?? f?.schema?._def?.innerType?.options ?? []) as unknown[]).filter((o) => typeof o === "string" || typeof o === "number");

/** A new row of the contract's table in this business (the account's own row for a kind kept on the accounts table); its #id. */
export async function seedRecord(c: any, bizId: number, table: string): Promise<number> {
  if (table === "businesses") return bizId;
  const give: Record<string, unknown> = {};
  // A column a fact of the kind holds takes a value its own form accepts: the first of its choices, a day for a day.
  const factOf = new Map((Object.values(c.fields) as any[]).map((f) => [f.column.name, f]));
  for (const k of await columns(table)) {
    if (!k.needs || k.name === c.idColumn.name) continue;
    const options = choicesOf(factOf.get(k.name));
    const kind = String(factOf.get(k.name)?.kind ?? "");
    give[k.name] = k.name.endsWith("Precision") ? "day" : options.length ? options[0] : /date|day/i.test(kind) && /char|text/.test(k.type) ? "2026-01-05" : await value(k);
  }
  // A key the store derives from the address (addressKey, streetKey) is seeded as that address, as the store would write it.
  if (typeof give.address === "string") for (const k of ["addressKey", "streetKey"]) if (k in give) give[k] = give.address;
  give[c.tenantColumn.name] = bizId;
  if (c.scope) give[c.scope.column.name] = c.scope.values[0];
  const names = Object.keys(give);
  return rawSql().begin(async (tx) => {
    // Made-up rows that point at nothing: the database's own links are not checked for this one insert.
    await tx.unsafe(`set local session_replication_role = replica`);
    const r = await tx.unsafe(`insert into "${table}" (${names.map((x) => `"${x}"`).join(",")}) values (${names.map((_, i) => `$${i + 1}`).join(",")}) returning "${c.idColumn.name}" as id`, names.map((k) => give[k]) as never[]);
    return Number(r[0].id);
  });
}

/** The values a fact is offered, in order, until its store takes one. A link to another record is offered none: an id made up here could be another test's record, in another account. */
export function changeTries(c: any, field: string, f: any): unknown[] {
  if (f.kind === "ref" || c.facts[f.fact]?.kind === "ref") return [];
  return [`Changed ${field}`, 7, 12.5, true, false, "2026-03-04", "2026-03-04T09:00:00.000Z", ["one"], ...choicesOf(f)];
}
