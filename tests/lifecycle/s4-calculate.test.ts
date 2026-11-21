/**
 * STEP 4, CALCULATE (the owner's order 10-21): the one model-facing calculation tool; Claude names every input. Expected figures
 * are worked by hand here from the figures the test saves, never from running the old tools:
 *  - a round's rent over its term: $4.25 NNN, 10 years, 9 months free, 3,172 SF passed: 4.25 x (120 - 9) / 120 = 3.93125, so
 *    $3.93 over the term; 4.25 x 3,172 x 111 = 1,496,391.
 *  - a triple-net year at 2200 Alder, 2026, 12 months: estimated 450 + 170 + 300 = 920 a month = 11,040; billed 5,700 + 2,040 +
 *    3,900 = 11,640; under-collected by 600; Fixture Labs 40% owes 240, Brindle Co 60% owes 360.
 *  - nothing chosen for him: no year or no months, nothing reconciled; no round, nothing worked out.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

let bizId = 0, alder = 0, roundId = 0;
const calc = async (input: Record<string, unknown>) => (await tool(bizId, "calculate", input, "work it out")).text;

describe("step 4: calculate", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("s4"));
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "2200 Alder Way", city: "Redwood City", buildingSf: 10000 } }, "we manage 2200 Alder Way");
    alder = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: alder, tenantName: "Fixture Labs", unit: "110", rentMonthly: 5000, stated: ["unit", "rentMonthly"] } }, "Fixture Labs is in 110, $5,000 a month");
    await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: alder, tenantName: "Brindle Co", unit: "120", rentMonthly: 7500, stated: ["unit", "rentMonthly"] } }, "Brindle Co is in 120, $7,500 a month");
    const ts = await rows<{ id: number; tenantName: string }>(`select id, "tenantName" from tenancies where "businessId" = $1`, [bizId]);
    const fixture = ts.find((t) => t.tenantName === "Fixture Labs")!.id, brindle = ts.find((t) => t.tenantName === "Brindle Co")!.id;
    await tool(bizId, "change_record", { kind: "nnnEntry", op: "record", patch: { propertyId: alder, kind: "estimate", year: 2026, charges: [{ category: "taxes", amount: 450 }, { category: "insurance", amount: 170 }, { category: "common area maintenance", amount: 300 }] } }, "the 2026 estimates: taxes 450, insurance 170, CAM 300 a month");
    await tool(bizId, "change_record", { kind: "nnnEntry", op: "record", patch: { propertyId: alder, kind: "actual", year: 2026, charges: [{ category: "taxes", amount: 5700 }, { category: "insurance", amount: 2040 }, { category: "common area maintenance", amount: 3900 }] } }, "the 2026 bills: taxes 5,700, insurance 2,040, CAM 3,900");
    await tool(bizId, "change_record", { kind: "nnnEntry", op: "share", patch: { propertyId: alder, shares: [{ unit: "110", tenancyId: fixture, percent: 40 }, { unit: "120", tenancyId: brindle, percent: 60 }] } }, "110 is 40 percent, 120 is 60 percent");
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Kestrel Bakery", stated: ["name"] } }, "Kestrel Bakery");
    const kestrel = (await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Kestrel Bakery'`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Kestrel at 633 Lorimer", clientId: kestrel, address: "633 Lorimer St", city: "San Carlos" } }, "open a deal for Kestrel");
    const deal = (await one<{ id: number }>(`select id from deals where "businessId" = $1 and title = 'Kestrel at 633 Lorimer'`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "termsRound", op: "propose", patch: { dealId: deal, authoredBy: "them",
      baseRate: "$4.25 NNN", baseRateValue: 4.25, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn",
      term: "10 years", termValue: 10, termUnit: "years", freeRent: "9 months free", freeRentValue: 9, freeRentUnit: "months" } }, "Landlord: $4.25 NNN, 10 years, 9 months free");
    roundId = (await one<{ id: number }>(`select id from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [deal])).id;
  });

  it("a round's rent over its term, with the size he gave", async () => {
    const out = await calc({ calculation: "deal_over_term", roundId, sizeSf: 3172 });
    expect(out).toContain("$3.93 over the whole term");
    expect(out).toContain("= $1,496,391");
    expect(out).toContain("(the size given)");
  });

  it("no size on the round and none given: the rent over the term is named as not worked out", async () => {
    const out = await calc({ calculation: "deal_over_term", roundId });
    expect(out).toContain("$3.93 over the whole term");
    expect(out).toContain("no size in SF on the round, and none was given");
  });

  it("a triple-net year, by category and by share", async () => {
    const out = await calc({ calculation: "nnn_reconciliation", propertyId: alder, year: 2026, months: 12 });
    expect(out).toMatch(/under-collected by \$600/);
    expect(out).toMatch(/\$240/);
    expect(out).toMatch(/\$360/);
  });

  it("nothing is chosen for him: no year, no months, no round", async () => {
    expect(await calc({ calculation: "nnn_reconciliation", propertyId: alder, months: 12 })).toMatch(/Nothing was reconciled .*the year/);
    expect(await calc({ calculation: "nnn_reconciliation", propertyId: alder, year: 2026 })).toMatch(/Nothing was reconciled .*the months billed/);
    expect(await calc({ calculation: "deal_over_term" })).toMatch(/Which round\? Nothing was worked out/);
  });
});
