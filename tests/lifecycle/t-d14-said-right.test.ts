/**
 * D14: WHAT IS SAID BACK MATCHES WHAT IS ON FILE (the owner's yes, 10-21). No model: the calls as Claude makes them. Expected:
 *  - a search opened with "flex" reads it back ("- Use: flex"), so the reply never says flex was not saved (trace 3977);
 *  - a tenant added with no contact linked says the contact it made ("is in your contacts now (contact #N)"), so the reply never
 *    says they are not a contact (trace 3992).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("D14: said as it is on file", () => {
  it("reads the use back, and says the contact a tenant add made", async () => {
    const { bizId } = await newBusiness("d14");
    const search = await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Ravenwood Pottery" }, uses: ["flex"], areas: ["San Carlos", "Redwood City"], rentValue: 1.75, basis: "nnn",
      said: "about 5,000 sf of flex in San Carlos or Redwood City, up to $1.75 NNN", stated: ["uses", "areas", "rent", "basis"] } }, "New client Ravenwood Pottery, about 5,000 sf of flex in San Carlos or Redwood City, up to $1.75 NNN");
    expect(search.text).toContain("- Use: flex");
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "560 Quarry Lane", city: "San Carlos" } }, "we manage 560 Quarry Lane");
    const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    const add = await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: b, tenantName: "Wexford Optics", unit: "210", rentMonthly: 3800, stated: ["unit", "rentMonthly"] } }, "Add Wexford Optics as a tenant in 210 at $3,800 a month");
    const c = await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Wexford Optics'`, [bizId]);
    expect(add.text).toContain(`Wexford Optics is in your contacts now (contact #${c.id})`);
  });
});
