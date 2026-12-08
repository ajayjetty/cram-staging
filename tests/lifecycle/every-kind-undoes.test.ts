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
import { changeTries, seedRecord } from "./anyRecord";
import { appendFileSync, writeFileSync } from "node:fs";

/** Kinds with at least one fact proven to undo, measured 2026-12-08. */
const FLOOR = 188;

afterAll(async () => { await rawSql().end({ timeout: 2 }); });
const OUT = process.env.UNDO_OUT;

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
  for (const c of (await allContracts()) as any[]) {
    const table = getTableName(c.table);
    const say = (s: string) => { if (OUT) appendFileSync(OUT, `${c.name}: ${s}\n`); };
    try {
      const id = await seedRecord(c, bizId, table);
      const row = () => one<Record<string, unknown>>(`select * from "${table}" where "${c.idColumn.name}" = $1`, [id]);
      let done = 0, refused = "";
      const bad: string[] = [];
      for (const [field, f] of Object.entries(c.fields) as Array<[string, any]>) {
        const tries = changeTries(c, field, f);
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
