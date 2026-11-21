/**
 * D16: A LEASE RECORDED OPENS ITS MOVE-IN; A NOTICE BEFORE THE LEASE STARTS IS RECORDED (the owner's yes, 10-21; trace 4009: the
 * notice was refused, so the move-out and the deposit could not be recorded; the move-in opened only at step 4). No model: the
 * calls as Claude makes them. Expected:
 *  - a tenant added on a lease that starts after today has their move-in open in the same call, said in the reply;
 *  - their notice is recorded, the unit's turn opens with the day they are out, and the reply says the lease has not started.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("D16: a lease recorded and a notice before it starts", () => {
  it("opens the move-in, and records the notice with its turn", async () => {
    const { bizId } = await newBusiness("d16");
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "1450 Harrow Road", city: "Redwood City" } }, "we manage 1450 Harrow Road");
    const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    const start = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const out = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
    const add = await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: b, tenantName: "Lumen Fold", unit: "200", leaseStartOn: start, rentMonthly: 6200, stated: ["unit", "leaseStartOn", "rentMonthly"] } }, `Lumen Fold signed for 200 starting ${start} at $6,200 a month`);
    expect(add.text).toContain("The move-in for **Lumen Fold**");
    const t = (await one<{ id: number }>(`select id from tenancies where "businessId" = $1`, [bizId])).id;
    const notice = await tool(bizId, "change_record", { kind: "tenancy", targetId: t, op: "give_notice", patch: { moveOutOn: out } }, `Lumen Fold gave notice, out ${out}`);
    expect(notice.text).toContain("has given notice at");
    expect(notice.text).toContain("lease on file has not started yet");
    expect(notice.refused ?? false, notice.text).toBe(false);
  });
});
