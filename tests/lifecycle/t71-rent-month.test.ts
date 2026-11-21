/**
 * A LISTING'S RENT A MONTH COMES FROM CALCULATE, TO THE CENT (the owner's #71, 10-21: 902 Center's rent said as $6,854, its
 * exact figure $6,855.60, a sum Claude made itself). No model. Expected, from this test's own data:
 *  - 902 Center St, 3,116 SF at $2.20/SF/mo: $6,855.20 a month;
 *  - 12 Elm St, 1,200 to 2,400 SF at $1.50 to $1.75: $1,800.00 to $4,200.00 a month;
 *  - 99 Oak Ave, no rent on file: named, not worked out; an id that is no listing: named.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool, upload } from "./helpers";

describe("#71: a listing's rent a month, worked out by calculate", () => {
  it("size times rent per SF a month, to the cent; what is missing named", async () => {
    const { bizId } = await newBusiness("t71");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const doc = (await upload(bizId, "export.csv", Buffer.from("export"), "text/plain")).id;
    const rs = [
      { address: "902 Center St", zip: "94070", town: "San Carlos", sfMin: 3116, sfMax: 3116, rentMonthMin: 2.2, rentMonthMax: 2.2 },
      { address: "12 Elm St", zip: "94070", town: "San Carlos", sfMin: 1200, sfMax: 2400, rentMonthMin: 1.5, rentMonthMax: 1.75 },
      { address: "99 Oak Ave", zip: "94070", town: "San Carlos", sfMin: 900, sfMax: 900 },
    ];
    await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: "export.csv" }, new Date(), rs.map((f) => ({ key: identityOf(f as never), fields: f as never }))));
    const id = async (a: string) => (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2`, [bizId, a])).id;
    const [center, elm, oak] = [await id("902 Center St"), await id("12 Elm St"), await id("99 Oak Ave")];
    const out = await tool(bizId, "calculate", { calculation: "listing_rent_month", listingIds: [center, elm, oak, 999999] }, "what's the monthly rent on these");
    expect(out.text).toContain(`**902 Center St** (#${center}): $6,855.20 a month (3,116 SF at $2.20/SF/mo)`);
    expect(out.text).toContain(`**12 Elm St** (#${elm}): $1,800.00 to $4,200.00 a month (1,200 SF at $1.50/SF/mo to 2,400 SF at $1.75/SF/mo)`);
    expect(out.text).toContain(`**99 Oak Ave** (#${oak}): not worked out, no rent per SF a month on file.`);
    expect(out.text).toContain("Not among the user's listings on file: #999999.");
    expect(out.text).not.toMatch(/—/);
  });
});
