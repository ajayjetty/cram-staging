/**
 * A LEASE READ ONTO A TENANT KEEPS ITS DAYS, AND ITS RENEWAL-OPTION REMINDER KEEPS ITS WHOLE "MADE FROM" (the bridge's Flow 4
 * step 2, 10-22). No model: the calls as Claude makes them. Before the fix:
 *  - lease_terms on a tenant with no start or end on file ended "Nothing was changed: leaseEnd is not on the tenancy's form",
 *    because it wrote the text copies leaseStart/leaseEnd beside the typed days (d9f7a0683 took them off the form);
 *  - the renewal-option notice reminder was dropped, "made from (said): Too big: expected string to have <=255 characters",
 *    because its "made from" carries the lease's whole clause.
 * Expected now:
 *  - migration 0094 widens tasks.madeFromSaid from varchar(255) to text, keeping a value that was there;
 *  - the tenant has leaseStartOn 2026-12-01 and leaseEndOn 2031-11-30, read back from the table;
 *  - the option-notice reminder is on file for 2031-05-31 with its "made from" whole: the lease's 600+ character clause in it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool, upload } from "./helpers";

const CLAUSE = "Tenant shall have one (1) option to renew the Term of this Lease for an additional period of five (5) years (the \"Option Term\"), "
  + "upon all of the terms and conditions of this Lease, except that the Base Rent for the first year of the Option Term shall be ninety-five "
  + "percent (95%) of the then Fair Market Rent for comparable space in comparable buildings in the City of San Carlos, as determined under "
  + "Section 39.4 below. Tenant shall exercise the option, if at all, by delivering written notice of exercise to Landlord not earlier than "
  + "twelve (12) months and not later than six (6) months before the expiration of the initial Term, provided that at the time of such notice "
  + "and at the commencement of the Option Term Tenant is not in default under this Lease beyond any applicable notice and cure period, and "
  + "Tenant has not assigned this Lease or sublet more than fifty percent (50%) of the Premises.";

describe("lease read: typed days only, the option reminder kept whole", () => {
  it("0094 widens tasks.madeFromSaid to text and keeps what was there", async () => {
    // The column as production has it before 0094, with a value in it.
    await rows(`alter table tasks alter column "madeFromSaid" type varchar(255)`);
    const { bizId } = await newBusiness("m94");
    const t = await one<{ id: number }>(`insert into tasks ("businessId", title, "madeFromSaid") values ($1, 'kept as it is', 'the lease of A: "short words"') returning id`, [bizId]);
    for (const s of readFileSync("drizzle/migrations/0094_task_made_from_whole.sql", "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("--"))) await rows(s);
    // Run twice: unchanged.
    for (const s of readFileSync("drizzle/migrations/0094_task_made_from_whole.sql", "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("--"))) await rows(s);
    const col = await one<{ data_type: string; character_maximum_length: number | null }>(`select data_type, character_maximum_length from information_schema.columns where table_name = 'tasks' and column_name = 'madeFromSaid'`);
    expect(col).toEqual({ data_type: "text", character_maximum_length: null });
    expect((await one<{ s: string }>(`select "madeFromSaid" as s from tasks where id = $1`, [t.id])).s).toBe('the lease of A: "short words"');
  });

  it("a lease read onto a tenant with no days on file keeps them; the option reminder is made with its whole clause", async () => {
    expect(CLAUSE.length).toBeGreaterThan(600);
    const { bizId } = await newBusiness("lease");
    await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "640 Harbor Way", city: "San Carlos" } }, "we manage 640 Harbor Way");
    const b = (await one<{ id: number }>(`select id from properties where "businessId" = $1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "tenancy", op: "add", patch: { propertyId: b, tenantName: "Fixture Labs", unit: "200", stated: ["unit"] } }, "Fixture Labs is in suite 200 at 640 Harbor Way");
    const tenancy = await one<{ id: number; startOn: string | null; endOn: string | null }>(`select id, "leaseStartOn"::text as "startOn", "leaseEndOn"::text as "endOn" from tenancies where "businessId" = $1`, [bizId]);
    expect([tenancy.startOn, tenancy.endOn]).toEqual([null, null]);

    const text = [
      "OFFICE LEASE",
      "The Term shall commence on December 1, 2026 (the \"Commencement Date\") and expire on November 30, 2031.",
      "Base Rent: $4,500.00 per month from December 1, 2026.",
      CLAUSE,
    ].join("\n\n");
    const file = await upload(bizId, "Fixture Labs lease.txt", Buffer.from(text, "utf8"), "text/plain");
    const out = await tool(bizId, "lease_terms", {
      tenancyId: tenancy.id, uploadId: file.id, signed: true,
      start: { value: "December 1, 2026", quote: "The Term shall commence on December 1, 2026", on: "2026-12-01" },
      end: { value: "November 30, 2031", quote: "expire on November 30, 2031", on: "2031-11-30" },
      rentSteps: [{ from: "December 1, 2026", fromOn: "2026-12-01", value: "$4,500.00 per month", quote: "Base Rent: $4,500.00 per month from December 1, 2026.", amount: 4500, per: "month" }],
      options: [{ kind: "renew", value: "one 5-year option to renew at 95% of Fair Market Rent", quote: CLAUSE, noticeBy: "2031-05-31" }],
    }, "read the Fixture Labs lease");
    console.log(`lease_terms said:\n${out.text}`);
    expect(out.text).not.toContain("is not on the tenancy's form");
    expect(out.text).not.toContain("Too big");

    const after = await one<{ startOn: string | null; endOn: string | null; rent: string | null }>(`select "leaseStartOn"::text as "startOn", "leaseEndOn"::text as "endOn", "rentMonthly"::text as rent from tenancies where id = $1`, [tenancy.id]);
    console.log(`tenancy #${tenancy.id} after: ${JSON.stringify(after)}`);
    expect([after.startOn, after.endOn, Number(after.rent)]).toEqual(["2026-12-01", "2031-11-30", 4500]);

    const reminders = await rows<{ term: string; aboutDay: string; said: string; title: string }>(`select "madeFromTerm" as term, "aboutDay"::text as "aboutDay", "madeFromSaid" as said, title from tasks where "businessId" = $1 and "tenancyId" = $2 order by "aboutDay"`, [bizId, tenancy.id]);
    console.log(`reminders: ${JSON.stringify(reminders.map((r) => ({ term: r.term, aboutDay: r.aboutDay, saidLength: r.said?.length })))}`);
    const option = reminders.find((r) => r.term === "optionNotice");
    expect(option?.aboutDay).toBe("2031-05-31");
    expect(option!.said.length).toBeGreaterThan(600);
    expect(option!.said).toContain(CLAUSE);
    expect(reminders.find((r) => r.term === "leaseEnd")?.aboutDay).toBe("2031-11-30");
  });
});
