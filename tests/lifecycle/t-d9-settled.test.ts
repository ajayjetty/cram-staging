/**
 * D9 AND D10: "WE SETTLED AT" IS HIS YES, AND THE AGREED ROUND CARRIES ITS DAY (the owner's yes, 10-21; deal #394 had no agreed round
 * after "We settled at $1.85, five years, three months free", so the letter could not be drafted next; Bellhaven's round #1847 read
 * accepted with no day). No model: the calls as Claude makes them. Expected:
 *  - settle runs at once: nothing held; the round is accepted, its day the day it was recorded when he gives none, his day when he
 *    gives it; the reply says it is agreed, not that it waits.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("D9/D10: settled is agreed, with its day", () => {
  it("records the agreed round at once, with its day", async () => {
    const { bizId } = await newBusiness("d9");
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Ravenwood Studio", stated: ["name"] } }, "Ravenwood Studio");
    const client = await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Ravenwood Studio'`, [bizId]);
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Ravenwood at 88 Kestrel Way", clientId: client.id, address: "88 Kestrel Way", city: "San Carlos", stated: ["address", "city"] } }, "open a deal for Ravenwood at 88 Kestrel");
    const dealId = (await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "termsRound", op: "propose", patch: { dealId, authoredBy: "them", baseRate: "$1.95 NNN", baseRateValue: 1.95, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn" } }, "they asked 1.95 NNN");
    const out = await tool(bizId, "change_record", { kind: "termsRound", op: "settle", patch: { dealId, baseRate: "$1.85", baseRateValue: 1.85, baseRateUnit: "usd_per_sf_month", term: "five years", termValue: 5, termUnit: "years", freeRent: "three months free", freeRentValue: 3, freeRentUnit: "months" } }, "We settled at $1.85, five years, three months free");
    expect(out.held ?? false, out.text).toBe(false);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    const v = await rows<{ status: string; acceptedOn: string | null; rate: string }>(`select status, "acceptedOn"::text as "acceptedOn", "baseRateValue"::text as rate from "dealTerms" where "dealId" = $1 order by version`, [dealId]);
    expect(v[v.length - 1], out.text).toEqual({ status: "accepted", acceptedOn: today, rate: "1.85" });
    const given = await tool(bizId, "change_record", { kind: "termsRound", op: "settle", patch: { dealId, acceptedOn: "2026-10-18", baseRate: "$1.80", baseRateValue: 1.8, baseRateUnit: "usd_per_sf_month" } }, "actually we agreed 1.80 on the 18th");
    const v2 = await rows<{ acceptedOn: string | null }>(`select "acceptedOn"::text as "acceptedOn" from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [dealId]);
    expect(v2[0].acceptedOn, given.text).toBe("2026-10-18");
  });
});
