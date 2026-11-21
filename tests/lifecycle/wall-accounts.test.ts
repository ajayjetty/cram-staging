/**
 * THE WALL BETWEEN ACCOUNTS: ONE ACCOUNT CANNOT READ OR CHANGE ANOTHER'S ROWS.
 *
 * Two accounts are made, each with a customer of its own. Working as one account, the test then tries to read, change,
 * remove and plant rows in the other, by a hand-written query with no WHERE clause, by a query that names the other
 * account outright, and through the app's own read tool. The database itself has to refuse every one.
 *
 * It also proves the default: a server started with no TENANT_RLS setting has the wall up.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("the wall between accounts", () => {
  it("is on when nothing is set, and only the word off turns it off", async () => {
    const { tenantMode } = await import("../../server/tenant");
    const before = process.env.TENANT_RLS;
    try {
      delete process.env.TENANT_RLS;
      expect(tenantMode()).toBe("on");
      process.env.TENANT_RLS = "";
      expect(tenantMode()).toBe("on");
      process.env.TENANT_RLS = "nonsense";
      expect(tenantMode()).toBe("on");
      process.env.TENANT_RLS = "audit";
      expect(tenantMode()).toBe("audit");
      process.env.TENANT_RLS = "off";
      expect(tenantMode()).toBe("off");
    } finally {
      if (before === undefined) delete process.env.TENANT_RLS; else process.env.TENANT_RLS = before;
    }
  });

  it("one account cannot read, change, remove or plant another account's rows", async () => {
    // The default, not a setting the test turns on: the proof is for a server that set nothing.
    delete process.env.TENANT_RLS;
    const { withBusinessScope } = await import("../../server/tenant");
    const { getSql } = await import("../../server/db");
    const a = await newBusiness("wall-a");
    const b = await newBusiness("wall-b");
    const secretA = `Quillon Marrowby ${a.bizId}`;
    const nameB = `Tessaly Ondine ${b.bizId}`;
    const ca = await one<{ id: number }>(`insert into customers ("businessId", name, email) values ($1, $2, 'quillon@wall-a.example') returning id`, [a.bizId, secretA]);
    const cb = await one<{ id: number }>(`insert into customers ("businessId", name, email) values ($1, $2, 'tessaly@wall-b.example') returning id`, [b.bizId, nameB]);

    await withBusinessScope(b.bizId, async () => {
      const sql = (await getSql()) as unknown as { unsafe: (q: string, p?: unknown[]) => Promise<Array<Record<string, unknown>>> };
      // No WHERE clause at all: only B's own rows come back.
      const all = await sql.unsafe(`select id, "businessId", name from customers`);
      expect(all.length).toBeGreaterThan(0);
      expect(all.every((r) => r.businessId === b.bizId)).toBe(true);
      expect(all.some((r) => r.id === cb.id)).toBe(true);
      // Naming the other account outright returns nothing.
      expect(await sql.unsafe(`select id from customers where "businessId" = $1`, [a.bizId])).toHaveLength(0);
      expect(await sql.unsafe(`select id from customers where id = $1`, [ca.id])).toHaveLength(0);
      // The other account's own row in the accounts table is out of reach too.
      expect(await sql.unsafe(`select id from businesses where id = $1`, [a.bizId])).toHaveLength(0);
      // A change or a removal aimed at the other account's row touches no row.
      expect(await sql.unsafe(`update customers set name = 'taken' where id = $1 returning id`, [ca.id])).toHaveLength(0);
      expect(await sql.unsafe(`delete from customers where id = $1 returning id`, [ca.id])).toHaveLength(0);
    });
    // Planting a row in the other account is refused by the database.
    await expect(withBusinessScope(b.bizId, async () => {
      const sql = (await getSql()) as unknown as { unsafe: (q: string, p?: unknown[]) => Promise<unknown[]> };
      return sql.unsafe(`insert into customers ("businessId", name) values ($1, 'planted') returning id`, [a.bizId]);
    })).rejects.toThrow();

    // Read back outside the app: A's row is exactly as it was, and nothing was planted.
    expect((await one<{ name: string }>(`select name from customers where id = $1`, [ca.id])).name).toBe(secretA);
    expect(await rows(`select id from customers where "businessId" = $1 and name = 'planted'`, [a.bizId])).toHaveLength(0);

    // Through the app's own read tool, as a chat turn calls it: B sees its own customer and never A's.
    const seenByB = await tool(b.bizId, "query_records", { kind: "contact" });
    expect(seenByB.text).toContain("Tessaly Ondine");
    expect(seenByB.text).not.toContain("Quillon Marrowby");
    const seenByA = await tool(a.bizId, "query_records", { kind: "contact" });
    expect(seenByA.text).toContain("Quillon Marrowby");
    expect(seenByA.text).not.toContain("Tessaly Ondine");
  });

  it("every table that holds an account's rows has the wall on it", async () => {
    // Tables with a businessId column and no row rules: a new table added without its policy shows up here.
    const open = await rows<{ table: string }>(`
      select c.relname as "table"
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'businessId' and not a.attisdropped
      where c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)
      order by 1`);
    expect(open.map((r) => r.table)).toEqual(KNOWN_OPEN);
  });
});

/**
 * Tables with an account column that have no row rules today. Each one is listed in KNOWN_ISSUES.md. This list may only
 * get shorter: a table added here needs a reason in that file.
 */
const KNOWN_OPEN: string[] = [];
