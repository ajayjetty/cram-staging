/**
 * THE SPEND CAP STOPS THE CHAT AT THE CAP.
 *
 * An account's model spending for the period is summed from its usage rows. Under the cap, a turn may run. At the cap,
 * the turn is stopped before it spends anything and the owner is told in plain words. With the cap set to alert only,
 * the turn runs. The cap is per account: another account's spending does not count.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql, rows, inAccount } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const KEYS = ["MODEL_CAP_USD", "MODEL_CAP_MODE", "MODEL_CAP_PERIOD", "MODEL_CAP_SCOPE"] as const;

describe("the spend cap", () => {
  it("lets a turn run under the cap and stops it at the cap", async () => {
    const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    try {
      process.env.MODEL_CAP_USD = "5";
      delete process.env.MODEL_CAP_MODE; delete process.env.MODEL_CAP_PERIOD; delete process.env.MODEL_CAP_SCOPE;
      const { turnAllowed, capState } = await import("../../server/modelCredit");
      const a = await newBusiness("cap-a"), b = await newBusiness("cap-b");
      const spend = (bizId: number, usd: number) => rows(`insert into "aiUsage" ("businessId", feature, model, "costMicros") values ($1, 'chat', 'a-model', $2)`, [bizId, Math.round(usd * 1_000_000)]);

      await spend(a.bizId, 2);
      expect(await inAccount(a.bizId, () => turnAllowed({ id: a.bizId, name: a.name }))).toEqual({ allowed: true });
      const under = await capState(a.bizId);
      expect(under?.over).toBe(false);

      // Another account's spending is its own.
      await spend(b.bizId, 50);
      expect(await inAccount(a.bizId, () => turnAllowed({ id: a.bizId, name: a.name }))).toEqual({ allowed: true });

      // The standing is read at most once a minute for an account, so the account at its cap is one not asked about yet.
      const c = await newBusiness("cap-c");
      await spend(c.bizId, 2); await spend(c.bizId, 3.5);
      const at = await inAccount(c.bizId, () => capState(c.bizId));
      expect(at?.over).toBe(true);
      const stopped = await inAccount(c.bizId, () => turnAllowed({ id: c.bizId, name: c.name }));
      expect(stopped.allowed).toBe(false);
      expect((stopped as { reply: string }).reply).toContain("limit");

      // Alert only: the team is told, the turn runs.
      process.env.MODEL_CAP_MODE = "alert";
      expect((await inAccount(c.bizId, () => turnAllowed({ id: c.bizId, name: c.name }))).allowed).toBe(true);
    } finally {
      for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    }
  });
});
