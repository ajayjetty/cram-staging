/**
 * BUG 3 (the bridge's F4/02, 10-22): lease_terms was not all-or-nothing. Its first call answered "Nothing was changed" yet had
 * already made four Today reminders (tasks #12-15): the reminders were written, each on its own, before the tenancy's write,
 * and that write was refused. Expected now: a lease_terms call's reminders and its terms commit together or not at all.
 *  - the tenancy's write refused (forced): no reminder, no day, no rent, no lease record left behind;
 *  - a reminder's write failing (forced, the second one): the same, nothing kept, and the reply says nothing was changed;
 *  - the same call with nothing forced: the terms and every reminder kept together.
 */
import { describe, expect, it, vi } from "vitest";
import { newBusiness, one, rows, tool, upload } from "./helpers";

const failTask = { on: false, calls: 0 };
vi.mock("../../server/taskStore", async (o) => {
  const real = await o<typeof import("../../server/taskStore")>();
  return { ...real, createTask: async (...a: Parameters<typeof real.createTask>) => {
    if (failTask.on && ++failTask.calls === 2) throw new Error("forced: the second reminder's write failed");
    return real.createTask(...a);
  } };
});

const LEASE = [
  "OFFICE LEASE",
  "The Term shall commence on December 1, 2026 (the \"Commencement Date\") and expire on November 30, 2031.",
  "Base Rent: $4,500.00 per month from December 1, 2026.",
  "Tenant shall have one (1) option to renew for five (5) years by written notice not later than six (6) months before the expiration of the Term.",
].join("\n\n");
const ARGS = (tenancyId: number, uploadId: number) => ({
  tenancyId, uploadId, signed: true,
  start: { value: "December 1, 2026", quote: "The Term shall commence on December 1, 2026", on: "2026-12-01" },
  end: { value: "November 30, 2031", quote: "expire on November 30, 2031", on: "2031-11-30" },
  rentSteps: [{ from: "December 1, 2026", fromOn: "2026-12-01", value: "$4,500.00 per month", quote: "Base Rent: $4,500.00 per month from December 1, 2026.", amount: 4500, per: "month" }],
  options: [{ kind: "renew", value: "one 5-year option to renew", quote: "Tenant shall have one (1) option to renew for five (5) years", noticeBy: "2031-05-31" }],
});

async function tenantWithLease(label: string) {
  const { bizId } = await newBusiness(label);
  await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "640 Harbor Way", city: "San Carlos" } }, "we manage 640 Harbor Way");
  const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
  await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: b, tenantName: "Lumen Fold Studio", unit: "200", stated: ["unit"] } }, "Lumen Fold Studio is in suite 200");
  const tenancyId = (await one<{ id: number }>(`select id from tenancies where "businessId" = $1`, [bizId])).id;
  const file = await upload(bizId, "Lumen Fold lease.txt", Buffer.from(LEASE, "utf8"), "text/plain");
  return { bizId, tenancyId, uploadId: file.id };
}
const left = async (bizId: number, tenancyId: number) => ({
  reminders: (await rows(`select id from tasks where "businessId" = $1 and "tenancyId" = $2`, [bizId, tenancyId])).length,
  tenancy: await one<{ startOn: string | null; endOn: string | null; rent: string | null }>(`select "leaseStartOn"::text as "startOn", "leaseEndOn"::text as "endOn", "rentMonthly"::text as rent from tenancies where id = $1`, [tenancyId]),
});

describe("BUG 3: a lease_terms call keeps its terms and its reminders together or not at all", () => {
  it("the tenancy's write refused: no reminder left behind", async () => {
    const { bizId, tenancyId, uploadId } = await tenantWithLease("b3r");
    const { TENANCY_STORE } = await import("../../server/verticals/realestate/entities");
    const spy = vi.spyOn(TENANCY_STORE, "update").mockResolvedValueOnce({ ok: false, refused: "Nothing was changed: forced refusal of the tenancy's write." } as never);
    let text = "";
    try { text = (await tool(bizId, "lease_terms", ARGS(tenancyId, uploadId), "read the Lumen Fold lease")).text; } catch (e) { text = `threw: ${(e as Error).message}`; }
    spy.mockRestore();
    const after = await left(bizId, tenancyId);
    console.log(`refused call said:\n${text}\nleft behind: ${JSON.stringify(after)}`);
    expect(text).toContain("forced refusal");
    expect(after).toEqual({ reminders: 0, tenancy: { startOn: null, endOn: null, rent: null } });
  });

  it("a reminder's write failing: nothing kept, said as nothing changed", async () => {
    const { bizId, tenancyId, uploadId } = await tenantWithLease("b3t");
    failTask.on = true; failTask.calls = 0;
    let text = "";
    try { text = (await tool(bizId, "lease_terms", ARGS(tenancyId, uploadId), "read the Lumen Fold lease")).text; } finally { failTask.on = false; }
    const after = await left(bizId, tenancyId);
    console.log(`failed-reminder call said:\n${text}\nleft behind: ${JSON.stringify(after)}`);
    expect(text).toContain("Nothing was changed: no term and no reminder was written");
    expect(after).toEqual({ reminders: 0, tenancy: { startOn: null, endOn: null, rent: null } });
  });

  it("nothing forced: the terms and the reminders kept together", async () => {
    const { bizId, tenancyId, uploadId } = await tenantWithLease("b3ok");
    const out = await tool(bizId, "lease_terms", ARGS(tenancyId, uploadId), "read the Lumen Fold lease");
    const after = await left(bizId, tenancyId);
    console.log(`call said:\n${out.text}\nkept: ${JSON.stringify(after)}`);
    expect(after.tenancy).toEqual({ startOn: "2026-12-01", endOn: "2031-11-30", rent: "4500.00" });
    expect(after.reminders).toBeGreaterThanOrEqual(2);
  });
});
