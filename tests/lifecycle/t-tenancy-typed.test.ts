/**
 * A TENANCY'S DAYS AND RENT LIVE IN THEIR TYPED COLUMNS ONLY (the owner's yes, 10-21: "the fix is to remove them so the typed
 * column is the only place a value lives"; Wexford Optics had leaseEnd "next June" with leaseEndOn null). No model: the calls
 * as Claude makes them. Expected:
 *  - an add with leaseStartOn 2026-11-01, rentMonthly 4500 and the end said vaguely ("next June", a word field the form no longer
 *    has): the tenancy is on file with its typed start and rent, no end, and the reply says the end was not taken, so it is asked;
 *  - the building's summary says the lease from its typed day ("November 1, 2026") and its rent ("$4,500/mo");
 *  - the tenancies table holds no column for the words.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("tenancy: typed days and rent only", () => {
  it("typed values kept; a vague day not taken; read back from the typed columns", async () => {
    const { bizId } = await newBusiness("ttyp");
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "500 Wexford Way", city: "San Carlos" } }, "we manage 500 Wexford Way");
    const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    const add = await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: b, tenantName: "Wexford Optics", unit: "100", leaseStartOn: "2026-11-01", leaseEnd: "next June", rentMonthly: 4500, stated: ["unit", "leaseStartOn", "rentMonthly"] } }, "Wexford Optics moves into 100 on November 1, lease to next June, $4,500 a month");
    const t = await one<{ startOn: string | null; endOn: string | null; rent: string | null }>(`select "leaseStartOn"::text as "startOn", "leaseEndOn"::text as "endOn", "rentMonthly"::text as rent from tenancies where "businessId" = $1`, [bizId]);
    expect([t.startOn, t.endOn, Number(t.rent)], add.text).toEqual(["2026-11-01", null, 4500]);
    expect(add.text).toContain("Not kept, because it was not given in a form it takes: lease end");
    const cols = (await rows<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'tenancies'`, [])).map((c) => c.column_name);
    expect(cols).not.toContain("leaseStart");
    expect(cols).not.toContain("leaseEnd");
    expect(cols).not.toContain("rent");
    const view = await tool(bizId, "query_records", { kind: "property", view: "status", targetId: b }, "how is 500 Wexford Way");
    expect(view.text).toContain("November 1, 2026");
    expect(view.text).toContain("$4,500/mo");
  });
});
