/**
 * HIS RENT AND BASIS ARE THE LISTING'S QUOTE AND WORDS TOO (pass 2, N6, 10-21: after his "3.05 NNN" on #221977, the rent per SF a
 * month and the basis changed, while the rent as quoted stayed 2.92 and the lease structure "Modified Gross"; client pages, tours
 * and property files print those). No model. Expected: after his update the quote is 3.05 a month and the words NNN.
 */
import { describe, expect, it } from "vitest";
import { answerHeld, newBusiness, one, tool } from "./helpers";

describe("N6: his rent on a listing", () => {
  it("is its quote and its words too", async () => {
    const { bizId } = await newBusiness("n6");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "100 El Paseo Real", zip: "94070", town: "San Carlos", space: "200A", sfMin: 1361, sfMax: 1361, rentMonthMin: 2.92, rentMonthMax: 2.92, leaseBasis: "Modified Gross", leaseStructure: "Modified Gross" } }, "200A at $2.92 Modified Gross");
    const id = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    const out = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "update", patch: { rentMonthMin: 3.05, rentMonthMax: 3.05, leaseBasis: "NNN" } }, "200A is $3.05 NNN now");
    if (out.held) await answerHeld(bizId, "yes");
    const l = await one<{ rentMonthMin: number; rentMin: number; rentMax: number; rentUnit: string; leaseBasis: string; leaseStructure: string }>(
      `select "rentMonthMin", "rentMin", "rentMax", "rentUnit", "leaseBasis", "leaseStructure" from listings where id = $1`, [id]);
    expect({ ...l, rentMonthMin: Number(l.rentMonthMin), rentMin: Number(l.rentMin), rentMax: Number(l.rentMax) }, out.text)
      .toEqual({ rentMonthMin: 3.05, rentMin: 3.05, rentMax: 3.05, rentUnit: "month", leaseBasis: "NNN", leaseStructure: "NNN" });
  });
});
