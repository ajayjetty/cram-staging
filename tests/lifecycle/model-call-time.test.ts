/** EVERY MODEL CALL IS ON RECORD WITH ITS SIZE, TIME AND COST, in a chat turn or not (quality check J2; server/_core/usage.ts). */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { newBusiness, rawSql, rows } from "./helpers";

afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("a model call outside a chat turn", () => {
  it("keeps how long it took, beside its tokens and cost", async () => {
    const { bizId } = await newBusiness("call-time");
    // Tests write no usage rows; this one does, into the test database.
    vi.stubEnv("AI_USAGE_OFF", ""); vi.stubEnv("VITEST", ""); vi.stubEnv("NODE_ENV", "development");
    const { invokeClaude } = await import("../../server/_core/claudeClient");
    const { flushUsage } = await import("../../server/_core/usage");
    const { withUsage } = await import("../../server/_core/usageScope");
    const usage = { input_tokens: 120, output_tokens: 8, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const reply = { id: "m", type: "message", role: "assistant", model: "claude-haiku-4-5", content: [{ type: "text", text: "Nine." }], stop_reason: "end_turn", stop_sequence: null, usage };
    // The model's address is this machine: the real library is called, no key is used and nothing leaves.
    const server = createServer((_req, res) => { setTimeout(() => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(reply)); }, 60); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    vi.stubEnv("ANTHROPIC_API_KEY", "made-up-for-this-test");
    try {
      await withUsage({ businessId: bizId, feature: "file_read" }, () => invokeClaude({ model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "How many?" }] } as never));
      await flushUsage();
    } finally { server.close(); }
    const [call, ...more] = await rows<{ ms: number; promptTokens: number; costMicros: number; turnId: string | null }>(`select ms, "promptTokens", "costMicros", "turnId" from "aiUsage" where "businessId" = $1`, [bizId]);
    expect(more).toEqual([]);
    expect(call.turnId).toBeNull();
    expect(call.promptTokens).toBe(120);
    expect(call.costMicros).toBeGreaterThan(0);
    expect(call.ms).toBeGreaterThanOrEqual(55);
    expect(call.ms).toBeLessThan(5000);
  });
});
