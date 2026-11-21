/**
 * A BLANK PART NEVER DIFFERS (the owner's #70, 10-21; the desk's read-only run on 36, twins36.txt: 741 addresses held more than
 * one listing). Typed comparisons only (sameSpace.ts rule 3), no model. Expected, from the rows of 36 as the run printed them:
 *  - 551 Tailor Way Suite 1, 94070, 2,500 SF: on file with floor and lease type blank (#121218, an older key with no reading);
 *    the sheet's row with floor 1 and lease type Direct is that listing;
 *  - 633-637 Lorimer St, 3,172 SF at $4.25: lease type Direct on one side only: the same listing;
 *  - kept apart: a different size (280 El Paseo 2,548 against 2,548 to 7,532), a floor stated differently on both, a listing
 *    with no size on file, and two rows of one file that both fit one listing.
 */
import { describe, expect, it } from "vitest";

describe("#70: a part one side leaves blank never differs", () => {
  it("matches what agrees wherever both state it; keeps apart what differs", async () => {
    const { sameSpacesOnFile } = await import("../../server/verticals/realestate/sameSpace");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const listing = (id: number, f: Record<string, unknown>) => ({ id, propertyKey: `${String(f.address).toLowerCase()}|${f.zip}`, fields: f });
    const onFile = [
      listing(121218, { address: "551 Tailor Way Suite 1", zip: "94070", sfMin: 2500, sfMax: 2500, rentMonthMin: 2.1 }),
      listing(2, { address: "633-637 Lorimer St", zip: "94070", sfMin: 3172, sfMax: 3172, rentMonthMin: 4.25 }),
      listing(3, { address: "280 El Paseo Real", zip: "94070", sfMin: 2548, sfMax: 7532 }),
      listing(4, { address: "12 Elm St", zip: "94070", floor: "2", sfMin: 1200, sfMax: 1200 }),
      listing(5, { address: "99 Oak Ave", zip: "94070" }),
      listing(6, { address: "7 Pine St", zip: "94070", sfMin: 900, sfMax: 900 }),
    ];
    const row = (f: Record<string, unknown>) => ({ fields: { zip: "94070", ...f } });
    const rows = [
      row({ address: "551 Tailor Way Suite 1", floor: "1", leaseType: "Direct", sfMin: 2500, sfMax: 2500, rentMonthMin: 2.1 }),
      row({ address: "633-637 Lorimer St", leaseType: "Direct", sfMin: 3172, sfMax: 3172, rentMonthMin: 4.25 }),
      row({ address: "280 El Paseo Real", sfMin: 2548, sfMax: 2548, rentMonthMin: 2.75 }),
      row({ address: "12 Elm St", floor: "3", sfMin: 1200, sfMax: 1200 }),
      row({ address: "99 Oak Ave", sfMin: 900, sfMax: 900 }),
      row({ address: "7 Pine St", floor: "1", sfMin: 900, sfMax: 900 }),
      row({ address: "7 Pine St", floor: "2", sfMin: 900, sfMax: 900 }),
    ];
    for (const r of rows) expect(identityOf(r.fields)).not.toBe(identityOf(onFile.find((l) => l.fields.address === r.fields.address)!.fields));
    const m = sameSpacesOnFile(rows, onFile, new Set());
    expect(m.listingIds).toEqual([121218, 2, null, null, null, null, null]);
    expect(m.keptApart.join("\n")).toContain("7 Pine St, no suite: kept as its own listing, because 2 spaces of this file match his listing #6");
  });
});
