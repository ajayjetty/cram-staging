/**
 * A RENT'S BASIS IS SAID ONCE ON THE CARD (pass 2, N13, 10-21, chatMessages #25861: every one of 551 rows read "$2.92/SF/mo Modified
 * Gross · Modified Gross"; the rent's cell says its basis, and the basis asked beside it was a cell of its own). No model.
 * Expected: rows asked with the rent and its basis read the basis once; no column of the basis alone.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, tool } from "./helpers";

describe("N13: the basis on a listing's card", () => {
  it("is said once, inside the rent", async () => {
    const { bizId } = await newBusiness("n13");
    const made = await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "100 El Paseo Real", zip: "94070", town: "San Carlos", space: "200A", sfMin: 1361, sfMax: 1361, rentMonthMin: 2.92, rentMonthMax: 2.92, leaseBasis: "Modified Gross" } }, "100 El Paseo Real 200A, 1,361 SF at $2.92 MG");
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { withBusinessScope } = await import("../../server/tenant");
    const { runQueryRecords } = await import("../../server/records/queryTool");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const { payload } = await withBusinessScope(bizId, () => withTurnPayload(async () => {
      await runQueryRecords(bizId, { kind: "market_listing", select: ["town", "space", "sfMin", "rentMonthMin", "leaseBasis"] } as never, kinds, "America/Los_Angeles");
    }));
    const card = (payload.cards ?? [])[0] as { rows?: Array<{ meta?: string }>; table?: { columns: Array<{ label: string }> } } | undefined;
    const meta = card?.rows?.[0]?.meta ?? "";
    expect(meta, `${made.text}\n${JSON.stringify(card)}`).toContain("$2.92/SF/mo Modified Gross");
    expect(meta.split("Modified Gross").length - 1, meta).toBe(1);
  });
});
