/**
 * THE ANSWER'S RECORDS IN THE ORDER CLAUDE NAMED THEM (the owner's #84, 10-21, trace 3970: an answer ranked five listings lowest
 * rent first and the panel listed them as stored, $3.41 first). No model. Expected: listings read by ids [$2.10, $2.75, $3.41]
 * come back, and go on the card, in that order; with a sort asked, the sort stands.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("#84: the order Claude named", () => {
  it("rows and card keep the ids' order; a sort asked is kept", async () => {
    const { bizId } = await newBusiness("t84");
    const mk = async (address: string, rent: number) => {
      await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address, zip: "94070", town: "San Carlos", sfMin: 2000, sfMax: 2000, rentMonthMin: rent, rentMonthMax: rent } }, `${address} at $${rent}`);
      return (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2`, [bizId, address])).id;
    };
    const a = await mk("1 Elm St", 3.41), b = await mk("2 Elm St", 2.1), c = await mk("3 Elm St", 2.75);
    const named = [b, c, a];
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { withBusinessScope } = await import("../../server/tenant");
    const { runQueryRecords } = await import("../../server/records/queryTool");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const { result, payload } = await withBusinessScope(bizId, () => withTurnPayload(() => runQueryRecords(bizId, { kind: "market_listing", ids: named, select: ["rentMonthMin"] } as never, kinds, "America/Los_Angeles")));
    expect((JSON.parse(result.text.split("\n")[0]) as { rows: Array<{ id: number }> }).rows.map((r) => r.id)).toEqual(named);
    const card = JSON.stringify(payload.cards?.[0] ?? {});
    expect([card.indexOf("2 Elm St"), card.indexOf("3 Elm St"), card.indexOf("1 Elm St")].every((x, i, xs) => x >= 0 && (i === 0 || x > xs[i - 1]))).toBe(true);
    const sorted = await tool(bizId, "query_records", { kind: "market_listing", ids: named, select: ["rentMonthMin"], sort: [{ field: "rentMonthMin", dir: "desc" }] }, "highest rent first");
    expect((JSON.parse(sorted.text.split("\n")[0]) as { rows: Array<{ id: number }> }).rows.map((r) => r.id)).toEqual([a, c, b]);
  });
});
