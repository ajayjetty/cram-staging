/**
 * A CLIENT'S NEED WITH A FIGURE IS A TYPED REQUIREMENT ON A LISTING FIELD; A BASIS HE DID NOT SAY STAYS UNSAID (the owner's #74
 * and #75, 10-21; traces 3963 and 3964, Harbor Kitchen Group). No model: the calls as Claude made them. Expected, from this
 * test's own data:
 *  - needs [{"need":"at least 400A electrical service","class":"must"},{"need":"grease duct","class":"must"}], tied to no field and
 *    not declared inNoField: refused, nothing saved, the reason naming powerAmps;
 *  - the same needs typed (powerAmps at_least 400; greaseDuctInches present) are kept typed: read back from searchFeatureNeeds;
 *  - "maximum monthly base rent is now $15,000" with basis gross not named stated: the budget kept, its basis none, held back;
 *    with basis named stated it is kept;
 *  - query_records powerAmps >= 400 with includeUnknown finds 900A, and names 12 Elm St (no power on file) as unknown.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("#74/#75: typed needs, and no basis he did not say", () => {
  it("refuses needs no field holds; keeps them typed; holds back an unsaid basis; unknowns named", async () => {
    const { bizId } = await newBusiness("t74");
    const mk = async (address: string, sf: number) => {
      await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address, zip: "94070", town: "San Carlos", sfMin: sf, sfMax: sf } }, `${address} has ${sf} SF`);
      return (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2`, [bizId, address])).id;
    };
    const [l900, elm, pine] = [await mk("900A Meridian Ave", 2180), await mk("12 Elm St", 2400), await mk("7 Pine St", 2600)];
    await tool(bizId, "change_record", { kind: "market_listing", op: "add_field", patch: { key: "powerAmps", label: "Power (amps)", type: "integer", unit: "amps", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "power in amps");
    await tool(bizId, "change_record", { kind: "market_listing", op: "add_field", patch: { key: "greaseDuctInches", label: "Grease duct", type: "number", unit: "ft", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "grease duct");
    const set = (id: number, key: string, value: number) => tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key, value, provenance: "stated" } }, `${key} ${value}`);
    await set(l900, "powerAmps", 400); await set(l900, "greaseDuctInches", 12); await set(pine, "powerAmps", 200);

    const who = { client: { name: "Harbor Kitchen Group" }, sizeMinSf: 2000, sizeMaxSf: 3500, areas: ["San Carlos"] };
    const loose = await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { ...who, needs: [{ need: "at least 400A electrical service", class: "must" }, { need: "grease duct", class: "must" }], stated: ["sizeMinSf", "sizeMaxSf", "areas"] } }, "Harbor Kitchen Group needs 2,000 to 3,500 SF in San Carlos, at least 400A electrical service and a grease duct");
    expect(loose.text).toContain("tied to no field of the user's listings");
    expect(loose.text).toContain("powerAmps (a figure)");
    expect((await rows(`select id from searches where "businessId" = $1`, [bizId])).length).toBe(0);

    const typed = await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { ...who,
      needs: [{ need: "electrical service", class: "must", field: "powerAmps", test: "at_least", value: 400 }, { need: "grease duct", class: "must", field: "greaseDuctInches", test: "present" }],
      stated: ["sizeMinSf", "sizeMaxSf", "areas"] } }, "Harbor Kitchen Group needs 2,000 to 3,500 SF in San Carlos, at least 400A electrical service and a grease duct");
    const s = await one<{ id: number }>(`select id from searches where "businessId" = $1`, [bizId]);
    expect(s, typed.text).toBeTruthy();
    const needs = await rows<{ field: string; test: string; valueNumber: number | null; class: string }>(`select field, test, "valueNumber", class from "searchFeatureNeeds" where "businessId" = $1 and "searchId" = $2 and "removedAt" is null order by position`, [bizId, s.id]);
    expect(needs.map((n) => [n.field, n.test, n.valueNumber == null ? null : Number(n.valueNumber), n.class])).toEqual([["powerAmps", "at_least", 400, "must"], ["greaseDuctInches", "present", null, "must"]]);

    const unsaid = await tool(bizId, "change_record", { kind: "client_search", targetId: s.id, op: "add", patch: { budgetValue: 15000, basis: "gross", stated: ["budgetValue"], said: "maximum monthly base rent is now $15,000" } }, "maximum monthly base rent is now $15,000");
    const b1 = await one<{ budgetValue: number | null; budgetBasis: string | null }>(`select "budgetValue", "budgetBasis" from searches where id = $1`, [s.id]);
    expect([Number(b1.budgetValue), b1.budgetBasis], unsaid.text).toEqual([15000, null]);
    expect(unsaid.text).toContain("lease basis");
    await tool(bizId, "change_record", { kind: "client_search", targetId: s.id, op: "add", patch: { budgetValue: 15000, basis: "gross", stated: ["budgetValue", "basis"], said: "$15,000 a month gross" } }, "$15,000 a month gross");
    expect((await one<{ budgetBasis: string | null }>(`select "budgetBasis" from searches where id = $1`, [s.id])).budgetBasis).toBe("gross");

    const found = await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "powerAmps", op: "gte", value: 400 }], includeUnknown: true }, "which fit Harbor Kitchen's power");
    const first = JSON.parse(found.text.split("\n")[0]) as { rows: Array<{ id: number }> } & Record<string, unknown>;
    expect(first.rows.map((r) => r.id)).toEqual([l900]);
    expect(JSON.stringify(first), JSON.stringify(first)).toContain(String(elm));
    expect(JSON.stringify(first.rows)).not.toContain(`"id":${pine}`);
  });
});
