import { describe, expect, it, vi } from "vitest";
import { QUICK_BUTTONS, REASON_BUTTONS, SEARCH_BUTTONS, factsText, printValue } from "../../server/quickReasons";
import { QUICK_QUESTIONS } from "../../server/quickQuestions";

describe("R3 search and reason buttons (catalog v6)", () => {
  it("has v6's 2 search and 15 reason buttons, each in its workflow", () => {
    expect(SEARCH_BUTTONS.map((b) => b.workflow)).toEqual([1, 14]);
    expect(REASON_BUTTONS.map((b) => b.workflow)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 11, 13, 13]);
    expect(new Set(QUICK_BUTTONS.map((b) => b.id)).size).toBe(QUICK_BUTTONS.length);
  });
  it("every search and reason slot the panel shows has a handler here", () => {
    const mine = new Set(QUICK_BUTTONS.map((b) => b.id));
    for (const q of QUICK_QUESTIONS.filter((x: any) => x.kind === "search" || x.kind === "reason")) expect(mine.has(q.id), q.id).toBe(true);
  });
  it("every reason fact read names a real instant question", () => {
    const ids = new Set(QUICK_QUESTIONS.map((q) => q.id));
    for (const b of REASON_BUTTONS) for (const f of b.facts) if ("quick" in f) expect(ids.has(f.quick), `${b.id} -> ${f.quick}`).toBe(true);
  });
  it("prints typed values with unit, leaves empties out", () => {
    expect(printValue({ value: 1.55, unit: "per SF per month", basis: "NNN" })).toBe("1.55 per SF per month NNN");
    expect(printValue(null)).toBeNull();
    expect(printValue(new Date("2026-11-04T10:00:00Z"))).toBe("2026-11-04");
    expect(factsText([{ name: "Deal", heading: true }, { name: "stage", right: "LOI" }])).toBe("## Deal\n- stage: LOI");
  });
  it("a reason answer is one model call on code-printed facts, with no tools", async () => {
    const calls: any[] = [];
    vi.doMock("../../server/_core/llm", () => ({ invokeLLM: async (p: any) => { calls.push(p); return { choices: [{ message: { content: "Judgment." } }] }; } }));
    vi.doMock("../../server/quickQuestions", async (orig) => ({ ...(await orig() as object), answerQuick: async () => ({ title: "What changed this week", rows: [{ name: "Deal saved: Suite 100" }] }) }));
    const { answerReason } = await import("../../server/quickReasons");
    const a = await answerReason(1, "r_blog", [], "America/Los_Angeles");
    expect(a?.text).toBe("Judgment.");
    expect(calls).toHaveLength(1);
    expect(calls[0].tools).toBeUndefined();
    expect(calls[0].messages[1].content).toContain("- Deal saved: Suite 100");
    vi.doUnmock("../../server/_core/llm"); vi.doUnmock("../../server/quickQuestions");
  });
  it("a button with a blank refuses to run before it is filled", async () => {
    const { answerSearch } = await import("../../server/quickReasons");
    await expect(answerSearch(1, "s_notes", { topic: " " })).rejects.toThrow(/fill in/);
  });
});
