/**
 * A QUERY THE MODEL WRITES RUNS WITH A ROLE THAT CAN ONLY READ ITS OWN ACCOUNT'S VIEWS.
 *
 * The app's own door (query_sql) refuses a write, and the database refuses it again: the checks below go past the door and
 * run as the reader role itself, so what is proven is the role, not the parser.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const asReader = async <T>(bizId: number, query: string): Promise<T> => rawSql().begin(async (tx) => {
  await tx.unsafe(`SET LOCAL ROLE cram_reader; SET LOCAL app.business_id = '${bizId}'; SET LOCAL statement_timeout = '5s'`);
  return tx.unsafe(query);
}) as Promise<T>;

describe("the model's query role", () => {
  it("cannot write, cannot read a table, and sees only its own account", async () => {
    const { execQuerySql } = await import("../../server/answers/querySql");
    const a = await newBusiness("reader-a");
    const b = await newBusiness("reader-b");
    const ca = await one<{ id: number }>(`insert into customers ("businessId", name) values ($1, 'Odessa Lark') returning id`, [a.bizId]);
    const cb = await one<{ id: number }>(`insert into customers ("businessId", name) values ($1, 'Corin Wade') returning id`, [b.bizId]);

    // The database itself refuses, with the app's door out of the way.
    await expect(asReader(a.bizId, `update customers set name = 'taken' where id = ${ca.id}`)).rejects.toThrow(/permission denied/);
    await expect(asReader(a.bizId, `delete from customers where id = ${ca.id}`)).rejects.toThrow(/permission denied/);
    await expect(asReader(a.bizId, `insert into customers ("businessId", name) values (${a.bizId}, 'planted')`)).rejects.toThrow(/permission denied/);
    await expect(asReader(a.bizId, `select * from customers`)).rejects.toThrow(/permission denied/);
    await expect(asReader(a.bizId, `select * from users`)).rejects.toThrow(/permission denied/);

    // Its own view: its own contact, and not the other account's, even when asked for by id.
    const mine = await asReader<Array<{ contact_id: number }>>(a.bizId, `select contact_id from answers.v_contacts`);
    expect(mine.map((r) => r.contact_id)).toContain(ca.id);
    expect(mine.map((r) => r.contact_id)).not.toContain(cb.id);
    expect(await asReader<unknown[]>(a.bizId, `select contact_id from answers.v_contacts where contact_id = ${cb.id}`)).toHaveLength(0);

    // The time limit is set on the reader's transaction. (The in-process test database does not enforce it, so this proves the setting.)
    const limit = await rawSql().begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE cram_reader; SET LOCAL statement_timeout = '5s'`);
      return tx.unsafe(`show statement_timeout`);
    }) as unknown as Array<{ statement_timeout: string }>;
    expect(limit[0].statement_timeout).toBe("5s");
    expect((await import("../../server/answers/querySql")).STATEMENT_TIMEOUT).toBe("5s");

    // And the app's own door refuses a write as well, leaving the row as it was.
    const out = await execQuerySql(a.bizId, `update answers.v_contacts set name = 'taken'`);
    expect("rows" in out).toBe(false);
    expect((await rows<{ name: string }>(`select name from customers where id = $1`, [ca.id]))[0].name).toBe("Odessa Lark");
  });
});
