/**
 * A FORGOTTEN ACCOUNT SCOPE SEES NOTHING.
 *
 * Code that reaches the database without entering an account's scope, and without saying that it crosses accounts on
 * purpose, used to run as the app's own login and read every account's rows. Now it reads none and cannot write.
 *
 * Two accounts each get a customer. The same query is then asked three ways: with nothing said (the forgotten scope),
 * inside one account's scope, and inside outsideScope. The test also proves the default, the two other settings, and
 * which plain web routes are declared entry points.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql } from "./helpers";

type Raw = { unsafe: (q: string, p?: unknown[]) => Promise<Array<Record<string, unknown>>> };

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("a forgotten account scope", () => {
  it("is 'nothing' when nothing is set, and only the words all and log change that", async () => {
    const { unscopedMode } = await import("../../server/tenant");
    const before = process.env.TENANT_UNSCOPED;
    try {
      delete process.env.TENANT_UNSCOPED;
      expect(unscopedMode()).toBe("nothing");
      process.env.TENANT_UNSCOPED = "nonsense";
      expect(unscopedMode()).toBe("nothing");
      process.env.TENANT_UNSCOPED = "log";
      expect(unscopedMode()).toBe("log");
      process.env.TENANT_UNSCOPED = "all";
      expect(unscopedMode()).toBe("all");
    } finally {
      if (before === undefined) delete process.env.TENANT_UNSCOPED; else process.env.TENANT_UNSCOPED = before;
    }
  });

  it("reads no rows and cannot write, while a scope and a declared crossing still work", async () => {
    // The defaults, not settings the test turns on.
    delete process.env.TENANT_RLS;
    delete process.env.TENANT_UNSCOPED;
    const { withBusinessScope, outsideScope } = await import("../../server/tenant");
    const { getSql, getDb } = await import("../../server/db");
    const { customers } = await import("../../drizzle/schema");
    const a = await newBusiness("forgot-a");
    const b = await newBusiness("forgot-b");
    const ca = await one<{ id: number }>(`insert into customers ("businessId", name, email) values ($1, 'Orrin Vale', 'orrin@forgot-a.example') returning id`, [a.bizId]);
    const cb = await one<{ id: number }>(`insert into customers ("businessId", name, email) values ($1, 'Pell Marsh', 'pell@forgot-b.example') returning id`, [b.bizId]);
    const mine = `select id, "businessId" from customers where id in ($1, $2)`;

    // Nothing said: the raw handle and the query builder both come back empty, though two rows are on file.
    const forgotten = (await getSql()) as unknown as Raw;
    expect(await forgotten.unsafe(mine, [ca.id, cb.id])).toHaveLength(0);
    expect(await forgotten.unsafe(`select id from businesses where id in ($1, $2)`, [a.bizId, b.bizId])).toHaveLength(0);
    const db = (await getDb())!;
    expect(await db.select({ id: customers.id }).from(customers)).toHaveLength(0);
    // A write is refused by the database, not dropped quietly, and a change touches no row.
    await expect(forgotten.unsafe(`insert into customers ("businessId", name) values ($1, 'planted')`, [a.bizId])).rejects.toThrow(/row-level security/);
    expect(await forgotten.unsafe(`update customers set name = 'taken' where id = $1 returning id`, [ca.id])).toHaveLength(0);
    expect((await one<{ name: string }>(`select name from customers where id = $1`, [ca.id])).name).toBe("Orrin Vale");

    // Inside one account's scope: its own row only.
    const inA = await withBusinessScope(a.bizId, async () => ((await getSql()) as unknown as Raw).unsafe(mine, [ca.id, cb.id]));
    expect(inA.map((r) => r.id)).toEqual([ca.id]);

    // Said to cross accounts on purpose: both rows.
    const across = await outsideScope(async () => ((await getSql()) as unknown as Raw).unsafe(mine, [ca.id, cb.id]));
    expect(across.map((r) => r.id).sort()).toEqual([ca.id, cb.id].sort());

    // "all" is the old behaviour, kept as a setting: the same forgotten query sees both rows again.
    process.env.TENANT_UNSCOPED = "all";
    try { expect(await ((await getSql()) as unknown as Raw).unsafe(mine, [ca.id, cb.id])).toHaveLength(2); }
    finally { delete process.env.TENANT_UNSCOPED; }
  });

  it("declares public pages and webhooks, and nothing else under /api", async () => {
    const { declaredEntryPoint } = await import("../../server/_core/entryPoints");
    for (const path of ["/api/auth/login", "/api/stripe/webhook", "/api/health", "/d/some-shared-page", "/"]) expect(declaredEntryPoint(path), path).toBe(true);
    // tRPC scopes each signed-in request itself; a new route nobody listed starts with no declaration.
    for (const path of ["/api/trpc/dashboard.chat", "/api/trpc", "/api/a-route-added-later", "/api/authx"]) expect(declaredEntryPoint(path), path).toBe(false);
  });
});
