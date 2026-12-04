/** A PAID TEST RUN CANNOT PASS ITS LIMIT: the model call is refused before it goes (server/_core/usage.ts). */
import { afterEach, describe, expect, it } from "vitest";

afterEach(() => { delete process.env.MODEL_SPEND_LIMIT_USD; delete process.env.MODEL_SPEND_RESERVE_USD; });

describe("the spend limit", () => {
  it("refuses a call that could pass it, and is off when unset", async () => {
    const { recordUsage, spendLimitRefusal, spentThisProcessUsd } = await import("../../server/_core/usage");
    expect(spendLimitRefusal()).toBeNull();
    recordUsage("claude-haiku-4-5", 0, 0, 0, { ms: 0, costUsd: 1 });
    const spent = spentThisProcessUsd();
    process.env.MODEL_SPEND_RESERVE_USD = "0.05";
    process.env.MODEL_SPEND_LIMIT_USD = String(spent + 0.06);
    expect(spendLimitRefusal()).toBeNull();
    process.env.MODEL_SPEND_LIMIT_USD = String(spent + 0.04);
    expect(spendLimitRefusal()).toMatch(/spend limit/);
  });
});
