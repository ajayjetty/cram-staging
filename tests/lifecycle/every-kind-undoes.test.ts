/**
 * UNDO PUTS EVERY KIND BACK AS IT WAS (task 35). For every record kind in the registry, so a kind added later is held too: a row is made,
 * each of its facts is changed through the kind's own store, and the change is undone by its number. The row is then compared with how
 * it stood, column by column (its time and version counters aside).
 *  - An undo that says it put a change back leaves the row exactly as it was. This never fails quietly: it is the assertion.
 *  - An undo may refuse, in words, to put back an old value today's rules refuse ("Nothing was changed"): honest, and counted apart.
 *  - The number of kinds with at least one fact proven may only go up (FLOOR).
 * UNDO_OUT=<file> writes one line per kind, to see them.
 */
import { afterAll, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows } from "./helpers";
import { appendFileSync, writeFileSync } from "node:fs";

/** Kinds with at least one fact proven to undo, measured 2026-12-08. */
const FLOOR = 188;

afterAll(async () => { await rawSql().end({ timeout: 2 }); });
const OUT = process.env.UNDO_OUT;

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

it("an undo that says it put a change back leaves every kind's row as it was", async () => {
  if (OUT) writeFileSync(OUT, "");
  const untrue: string[] = [];
  let proven = 0;
  const { allContracts } = await import("../../server/entities/registry");
  const { getTableName } = await import("drizzle-orm");
  const { storeOf } = await import("../../server/entities/store");
  const { withBusinessScope } = await import("../../server/tenant");
  const { recordsFor } = await import("../../server/verticalModule");
  const { undoLast } = await import("../../server/records/change");
  const { bizId } = await newBusiness("every-kind");
  const sql = rawSql();
  for (const c of (await allContracts()) as any[]) {
    const table = getTableName(c.table);
    const say = (s: string) => { if (OUT) appendFileSync(OUT, `${c.name}: ${s}\n`); };
    try {
      let id = bizId;
      if (table !== "businesses") {
        const give: Record<string, unknown> = {};
        // A column a fact of the kind holds takes a value its own form accepts: the first of its choices, a whole number from 1.
        const factOf = new Map((Object.values(c.fields) as any[]).map((f) => [f.column.name, f]));
        for (const k of await columns(table)) {
          if (!k.needs || k.name === c.idColumn.name) continue;
          // Its choices when it has a list of them (a union's options are forms, not values, and are left out).
          const options = ((factOf.get(k.name)?.schema?.options ?? factOf.get(k.name)?.schema?._def?.innerType?.options ?? []) as unknown[]).filter((o) => typeof o === "string" || typeof o === "number");
          const kind = String(factOf.get(k.name)?.kind ?? "");
          give[k.name] = k.name.endsWith("Precision") ? "day" : options?.length ? options[0] : /date|day/i.test(kind) && /char|text/.test(k.type) ? "2026-01-05" : await value(k);
        }
        // A key the store derives from the address (addressKey, streetKey) is seeded as that address, as the store would write it.
        if (typeof give.address === "string") for (const k of ["addressKey", "streetKey"]) if (k in give) give[k] = give.address;
        give[c.tenantColumn.name] = bizId;
        if (c.scope) give[c.scope.column.name] = c.scope.values[0];
        const names = Object.keys(give);
        id = await sql.begin(async (tx) => {
          // Made-up rows that point at nothing: the database's own links are not checked for this one insert.
          await tx.unsafe(`set local session_replication_role = replica`);
          const r = await tx.unsafe(`insert into "${table}" (${names.map((x) => `"${x}"`).join(",")}) values (${names.map((_, i) => `$${i + 1}`).join(",")}) returning "${c.idColumn.name}" as id`, names.map((k) => give[k]) as never[]);
          return Number(r[0].id);
        });
      }
      const row = () => one<Record<string, unknown>>(`select * from "${table}" where "${c.idColumn.name}" = $1`, [id]);
      let done = 0, refused = "";
      const bad: string[] = [];
      for (const [field, f] of Object.entries(c.fields) as Array<[string, any]>) {
        // A link to another record is not tried: an id made up here could be another test's record, in another account.
        if (f.kind === "ref" || c.facts[f.fact]?.kind === "ref") continue;
        const tries: unknown[] = [`Changed ${field}`, 7, 12.5, true, false, "2026-03-04", "2026-03-04T09:00:00.000Z", ["one"], ...((f.schema?.options ?? f.schema?._def?.innerType?.options ?? []) as unknown[]).filter((o) => typeof o === "string" || typeof o === "number")];
        let step = "read";
        try { for (const v of tries) {
          step = `read before ${JSON.stringify(v)}`;
          const before = await row();
          const w: any = await withBusinessScope(bizId, () => storeOf(c).update(bizId, id, { [field]: v }, { domain: true, said: "change it" } as never))
            .catch((e: Error) => ({ ok: false, refused: `threw ${e.message.split("\n")[0].slice(0, 120)}` }));
          if (!w.ok) { refused = w.refused ?? "missing"; continue; }
          step = `read after ${JSON.stringify(v)}`;
          const changed = await row();
          if (JSON.stringify(changed[f.column.name]) === JSON.stringify(before[f.column.name])) continue;
          const [line] = await rows<{ id: number }>(`select id from "recordChanges" where "businessId" = $1 and "recordId" = $2 and kind = $3 and "undoesId" is null order by id desc limit 1`, [bizId, id, c.changeKind]);
          if (!line) { bad.push(`${field}: no line on the record of changes`); break; }
          const text = await withBusinessScope(bizId, async () => undoLast(bizId, await recordsFor(bizId), line.id)).catch((e: Error) => `threw ${e.message.split("\n")[0]}`);
          const after = await row();
          const off = Object.keys(before).filter((k) => !/^(updatedAt|version|factsVersion)$/.test(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
          if (off.length && !text.startsWith("Nothing was changed")) untrue.push(`${c.name}.${field}: said "${text.slice(0, 80)}" but ${off.join(", ")} differ`);
          if (off.length) bad.push(`${field}: ${off.map((k) => `${k} ${JSON.stringify(before[k])} -> ${JSON.stringify(after[k])}`).join(", ").slice(0, 160)} [${text.slice(0, 140)}]`);
          else done++;
          break;
        } } catch (e) { throw new Error(`${field} at ${step}: ${(e as Error).message}`); }
      }
      if (done) proven++;
      say(`${bad.length ? "BAD" : done ? "ok" : "NONE"} ${done} undone of ${Object.keys(c.fields).length}${bad.length ? `; ${bad.length} not: ${bad.slice(0, 4).join(" | ")}` : ""}${!done && !bad.length ? ` refused: ${refused.slice(0, 200)}` : ""}`);
    } catch (e) { say(`SEED ${(e as Error).message.split("\n")[0].slice(0, 200)}`); }
  }
  expect(untrue).toEqual([]);
  expect(proven).toBeGreaterThanOrEqual(FLOOR);
}, 1_800_000);
