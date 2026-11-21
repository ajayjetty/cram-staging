/**
 * D11: ONLY SAID VALUES, IN COLUMNS (the owner's yes, 10-21; tenancy #42 was given $15,300 a month, $2.55 x 6,000 SF, which
 * nobody said, and the agreed terms as a JSON copy). Expected:
 *  - the agreed rent as the round states it: a rate a square foot as the tenancy's rate with its unit and basis; a figure a month
 *    as its rent a month; nothing multiplied by a size;
 *  - a tenancy put on file with "$2.55 a foot NNN" keeps 2.55 / usd_per_sf_month / nnn, no rent a month, and is shown
 *    "$2.55/SF/mo NNN"; the tenancies table has no signedTerms column.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";
import { rentAgreed } from "../../server/verticals/realestate/entities/dealSigning";
import { rentRateShown, tenancyRentShown } from "../../server/verticals/realestate/rentWords";

describe("D11: the rent as said", () => {
  it("takes the agreed rent as the round states it, multiplying nothing", () => {
    expect(rentAgreed({ baseRateValue: 2.55, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn", premisesValue: 6000, premisesUnit: "sf" })).toEqual({ rentRateValue: 2.55, rentRateUnit: "usd_per_sf_month", rentRateBasis: "nnn" });
    expect(rentAgreed({ baseRateValue: 15300, baseRateUnit: "usd_per_month" })).toEqual({ rentMonthly: 15300 });
    expect(rentAgreed({ baseRateValue: 30, baseRateUnit: "usd_per_sf_year" })).toEqual({ rentRateValue: 30, rentRateUnit: "usd_per_sf_year" });
    expect(rentAgreed({ baseRate: "market" })).toBeNull();
    expect([rentRateShown(2.55, "usd_per_sf_month", "nnn"), tenancyRentShown({ rentMonthly: 4500, rentRateValue: 2.55, rentRateUnit: "usd_per_sf_month" })]).toEqual(["$2.55/SF/mo NNN", "$4,500/mo"]);
  });

  it("keeps a tenancy's rate typed and shows it, with no monthly figure made up", async () => {
    const { bizId } = await newBusiness("d11");
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "88 Kestrel Way", city: "San Carlos" } }, "we manage 88 Kestrel Way");
    const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    const add = await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: b, tenantName: "Bellhaven", unit: "A", rentRateValue: 2.55, rentRateUnit: "usd_per_sf_month", rentRateBasis: "nnn", stated: ["unit", "rentRate"] } }, "Bellhaven signed suite A at $2.55 a foot NNN");
    const t = await one<{ v: string | null; u: string | null; b: string | null; m: string | null }>(`select "rentRateValue"::text as v, "rentRateUnit" as u, "rentRateBasis" as b, "rentMonthly"::text as m from tenancies where "businessId" = $1`, [bizId]);
    expect([Number(t.v), t.u, t.b, t.m], add.text).toEqual([2.55, "usd_per_sf_month", "nnn", null]);
    const view = await tool(bizId, "query_records", { kind: "property", view: "status", targetId: b }, "how is 88 Kestrel Way");
    expect(view.text).toContain("$2.55/SF/mo NNN");
    const cols = (await rows<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'tenancies'`, [])).map((c) => c.column_name);
    expect(cols).not.toContain("signedTerms");
  });
});
