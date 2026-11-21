/**
 * A ROUND OF REPEATS DOES NOT END THE TURN; A REPEAT GETS ITS EARLIER RESULT BACK, WHOLE (the owner's yes, 10-21, trace 3972: R3
 * repeated R1's call, it was dropped, the turn went to its answer and nothing was saved). No model: the rounds scripted in its
 * place. R1 reads listings, R2 asks the same again, R3 answers. Expected: R3 is asked (the turn went on, no answer round in its
 * place), and R2's repeat came back with R1's result as it came, marked as the result it already had.
 */
import { describe, expect, it, vi } from "vitest";

const calls: Array<{ purpose?: string; messages: Array<{ role: string; content?: unknown; tool_call_id?: string }> }> = [];
vi.mock("../../server/_core/llm", async (o) => {
  const real = await o<Record<string, unknown>>();
  const { QUERY_RECORDS_TYPED } = await import("../../server/records/queryRecords");
  const call = (id: string) => ({ id, type: "function", function: { name: QUERY_RECORDS_TYPED, arguments: JSON.stringify({ kind: "market_listing", where: [{ field: "town", op: "eq", value: "San Carlos" }] }) } });
  return {
    ...real,
    invokeLLM: async (p: { purpose?: string; messages: Array<{ role: string; content?: unknown }> }) => {
      calls.push({ purpose: p.purpose, messages: p.messages as never });
      const decide = calls.filter((c) => c.purpose === "decide").length;
      if (p.purpose === "decide" && decide <= 2) return { choices: [{ message: { content: "", tool_calls: [call(`c${decide}`)] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
      return { choices: [{ message: { content: 'Three spaces fit.\n<note>{"did":[],"cannot":null,"keep":[],"next":[],"shown":[]}</note>' }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
    },
  };
});

describe("3972 B: repeats go on", () => {
  it("the repeat carries R1's result; the turn is not ended by it", async () => {
    const { newBusiness } = await import("./helpers");
    const { bizId } = await newBusiness("t3972");
    const { runToolLoop } = await import("../../server/chatRouter");
    const { moduleById } = await import("../../server/verticals/registry");
    const { withBusinessScope } = await import("../../server/tenant");
    let ran = 0;
    await withBusinessScope(bizId, () => runToolLoop({
      biz: { id: bizId, name: "t3972" }, module: moduleById("realestate") as never, message: "save their requirements and recommend the three best", dryRun: true,
      run: async () => { ran++; return { text: `{"rows":[{"id":7,"label":"633 Lorimer St"}],"total":1} ROWS-OF-R1` }; },
    } as never));
    expect(ran).toBe(1);
    expect(calls.filter((c) => c.purpose === "decide").length).toBe(3);
    expect(calls.some((c) => c.purpose === "answer")).toBe(false);
    const r3 = calls.filter((c) => c.purpose === "decide")[2].messages;
    const repeat = r3.find((m) => m.role === "tool" && m.tool_call_id === "c2");
    expect(String(repeat?.content)).toContain("so not run again. Its result, as it came then:");
    expect(String(repeat?.content)).toContain("ROWS-OF-R1");
  });
});
