/**
 * D8: A REPAIR IS LOGGED WITH WHAT WAS SAID (the owner's yes, 10-21; trace 3998: "Wexford says the roof over 210 is leaking, log it"
 * was not logged until how it came in and how urgent were given). No model: the call as Claude makes it. Expected:
 *  - logged with the issue and the unit, how it came in and how urgent none on file, and the reply says so ("how urgent not said",
 *    "in a way not said"); nothing asked first;
 *  - said, they are kept as said.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("D8: a repair logged with what was said", () => {
  it("logs without how it came in or how urgent, and keeps them when said", async () => {
    const { bizId } = await newBusiness("d8");
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "560 Quarry Lane", city: "San Carlos" } }, "we manage 560 Quarry Lane");
    const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    const out = await tool(bizId, "change_record", { kind: "repair", op: "log", patch: { propertyId: b, unit: "210", issue: "roof leaking", stated: ["unit", "issue"] } }, "Wexford says the roof over 210 is leaking, log it");
    const r = await rows<{ via: string | null; urgency: string | null; issue: string }>(`select via, urgency, issue from repairs where "businessId" = $1`, [bizId]);
    expect(r, out.text).toEqual([{ via: null, urgency: null, issue: "roof leaking" }]);
    expect(out.text).toContain("how urgent not said");
    expect(out.text).toContain("in a way not said");
    const again = await tool(bizId, "change_record", { kind: "repair", op: "log", patch: { propertyId: b, unit: "120", issue: "no heat", via: "call", urgency: "emergency", trade: "hvac", stated: ["unit", "issue", "via", "urgency", "trade"] } }, "Brindle called, no heat in 120, urgent");
    const r2 = await rows<{ via: string | null; urgency: string | null }>(`select via, urgency from repairs where "businessId" = $1 order by id`, [bizId]);
    expect(r2[1], again.text).toEqual({ via: "call", urgency: "emergency" });
  });
});
