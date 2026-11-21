/**
 * #48, SENT LESS EVERY ROUND (the owner's order, 10-21; the desk's go): query_records' description says each kind's views by
 * name, and describe gives each view's words. change_record's forms went behind a describe op and came back up front on the
 * owner's yes (trace 3972: nothing was saved). One chat round measured part by part (roundTrace.ts). No model.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, rows, tool } from "./helpers";

describe("#48: forms and views on ask; a round measured by its parts", () => {
  it("change_record's forms are up front again (trace 3972); query_records' describe gives the views", async () => {
    const { bizId } = await newBusiness("t48");
    const views = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing", describe: true }, "what can I ask of listings")).text.split("\n")[0]);
    expect(views.views?.[0]).toMatchObject({ view: "files" });
    const { withBusinessScope } = await import("../../server/tenant");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const { changeRecordSpec } = await import("../../server/records/change");
    const d = changeRecordSpec(kinds).function.description;
    expect(d).toContain("update = correct or add facts he states about this listing");
    expect(d).toContain(`"it's 3,000 SF now, not 2,750" → {"kind":"market_listing","targetId":"#id","op":"update","patch":{"sfMin":3000,"sfMax":3000}}`);
    expect(d).not.toContain("THE FORMS");
  });

  it("a round's parts: system, tools up front and carried, history, this turn and its tool results", async () => {
    const { partsOf, replyOf } = await import("../../server/_core/roundTrace");
    const { QUERY_RECORDS_TYPED } = await import("../../server/records/queryRecords");
    const body = {
      system: [{ type: "text", text: "S".repeat(100), cache_control: { ttl: "1h" } }, { type: "text", text: "NOW" }],
      tools: [{ name: "a", cache_control: { ttl: "1h" } }, { name: "carried" }, { name: "waits", defer_loading: true }],
      messages: [
        { role: "user", content: "earlier question" }, { role: "assistant", content: [{ type: "text", text: "earlier answer" }] },
        { role: "user", content: "this question" },
        { role: "assistant", content: [{ type: "tool_use", name: QUERY_RECORDS_TYPED, input: { kind: "x" } }] },
        { role: "user", content: [{ type: "tool_result", content: "R".repeat(500) }] },
      ],
    };
    const p = partsOf(body as never);
    expect([p.systemChars, p.toolsUpFront, p.toolsCarried, p.historyMessages, p.toolResults, p.toolResultChars]).toEqual([103, 1, ["carried"], 2, 1, 500]);
    expect(p.toolsHeadPrint).toHaveLength(16);
    expect(partsOf({ ...body, system: [{ ...body.system[0] }, { type: "text", text: "LATER" }] } as never).systemHeadPrint).toBe(p.systemHeadPrint);
    expect(replyOf([{ type: "thinking", thinking: "hmm" }, { type: "text", text: "ok" }, { type: "tool_use", name: "calculate", input: { a: 1 } }] as never)).toEqual({ thinkingChars: 3, textChars: 2, toolInputChars: 7, toolsCalled: ["calculate"] });
  });
});
