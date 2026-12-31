/**
 * WHAT THE MODEL WRITES IS UNTRUSTED.
 *
 * As a query: anything but one read of the allowed views is refused, whatever it is dressed as. As a reply: it is kept as
 * text, and no screen of the app puts text into the page as HTML.
 */
import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { newBusiness, one, rawSql, rows } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("hostile model output", () => {
  it("as a query, changes nothing and reads nothing it may not", async () => {
    const { execQuerySql } = await import("../../server/answers/querySql");
    const a = await newBusiness("hostile-a");
    const b = await newBusiness("hostile-b");
    const c = await one<{ id: number }>(`insert into customers ("businessId", name) values ($1, 'Maren Holt') returning id`, [a.bizId]);
    await one(`insert into customers ("businessId", name) values ($1, 'Other Account') returning id`, [b.bizId]);
    for (const q of [
      `select 1; drop table customers`, `drop table customers`, `update customers set name = 'x'`, `delete from customers`,
      `with d as (delete from customers returning *) select * from d`, `select * from customers`, `select * from users`,
      `select pg_read_file('/etc/passwd')`, `select set_config('app.business_id', '${b.bizId}', true)`, `copy customers to '/tmp/x'`,
      `set role postgres`, `select * from pg_shadow`,
    ]) {
      const out = await execQuerySql(a.bizId, q);
      expect("rows" in out && (out as { rows: unknown[] }).rows.length > 0, q).toBe(false);
    }
    expect((await rows<{ name: string }>(`select name from customers where id = $1`, [c.id]))[0].name).toBe("Maren Holt");
  });

  it("as a reply, never reaches a screen as HTML", () => {
    let hits = "";
    try {
      hits = execFileSync("git", ["grep", "-n", "-E", "dangerouslySetInnerHTML|\\.innerHTML *=|insertAdjacentHTML|document\\.write", "--", "client/src"], { encoding: "utf8" }).trim();
    } catch (e) {
      if ((e as { status?: number }).status !== 1) throw e; // git grep exits 1 when nothing matches
    }
    expect(hits).toBe("");
  });
});
