/**
 * WHAT WAITS FOR HIS YES IS SAID AS WAITING; THE CARD SHOWS THE FEW THE ANSWER NAMES (the owner's #76, 10-21, trace 3964: 900A was
 * "confirmed 400A/450A" with the 450A change held and 400 on file; the card showed all 65 San Carlos listings under three
 * recommended). No model. Expected:
 *  - 2,450 SF held on 900A over his own 2,180 (since 10-21 only a change over his word is held): query_records' rows say 2180,
 *    and beside them "Waiting for the user's yes, NOT on file: change #..";
 *  - two reads of listings in one turn, all three then one by its id: one card, the last, with that one.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("#76: held is waiting; the card is the last read", () => {
  it("names the held change beside the row; one card a kind, the last", async () => {
    const { bizId } = await newBusiness("t76");
    for (const [address, sf] of [["900A Meridian Ave", 2180], ["906B Meridian Ave", 3460], ["280 El Paseo Real", 2548]] as const) {
      await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address, zip: "94070", town: "San Carlos", sfMin: sf, sfMax: sf } }, `${address} ${sf} SF`);
    }
    const id900 = (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '900A Meridian Ave'`, [bizId])).id;
    // His own word on file (he said 2,180 SF making it in chat), then a change over it: held for his yes since 10-21, shown beside the row.
    const held = await tool(bizId, "change_record", { kind: "market_listing", targetId: id900, op: "update", patch: { sfMin: 2450, sfMax: 2450 } }, "900A has 2,450 SF now");
    expect(held.held, held.text).toBe(true);
    const q = (await tool(bizId, "query_records", { kind: "market_listing", ids: [id900], select: ["sfMin"] }, "what's on 900A")).text;
    expect(q, q).toMatch(/"sfMin":(\{"value":)?2180\b/);
    expect(q).toContain("Waiting for the user's yes, NOT on file: change #");
    expect(q).toContain("2450");

    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { withBusinessScope } = await import("../../server/tenant");
    const { runQueryRecords } = await import("../../server/records/queryTool");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const { payload } = await withBusinessScope(bizId, () => withTurnPayload(async () => {
      await runQueryRecords(bizId, { kind: "market_listing", where: [{ field: "town", op: "eq", value: "San Carlos" }] } as never, kinds, "America/Los_Angeles");
      await runQueryRecords(bizId, { kind: "market_listing", ids: [id900] } as never, kinds, "America/Los_Angeles");
    }));
    const cards = (payload.cards ?? []) as Array<{ rows?: unknown[] }>;
    expect(cards.length).toBe(1);
    expect(JSON.stringify(cards[0])).toContain("900A Meridian Ave");
    expect(JSON.stringify(cards[0])).not.toContain("906B Meridian Ave");
  });
});
