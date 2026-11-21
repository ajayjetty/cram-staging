/**
 * HIS LISTINGS THAT ARE THE SAME SPACE, MARKED, NEVER DELETED (the owner's yes, 10-21, #70; listingTwins.ts). No model. Expected,
 * from this test's own data (two files, read a day apart):
 *  - 551 Tailor Way Suite 1, 2,500 SF: the older file's listing (no floor, no contact) and the newer's (floor 1, Direct,
 *    Robert McSorley): one pair; the older kept, taking floor, lease type and contact; the newer marked with it;
 *  - 280 El Paseo Real, 2,548 SF and 2,548 to 7,532 SF: not a pair (the sizes differ);
 *  - after marking: query_records, the listings read and the panel's count leave the marked one out; no row is deleted;
 *  - the newer file read again writes to the kept listing; no new listing is made.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool, upload } from "./helpers";

describe("#70: the same space marked, the older kept", () => {
  it("plans, marks, skips the marked, and writes a new read to the kept", async () => {
    const { bizId } = await newBusiness("t70b");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const at = (r: Record<string, unknown>) => ({ zip: "94070", town: "San Carlos", ...r });
    const put = async (name: string, rs: Array<Record<string, unknown>>, when: string, id?: number) => {
      const doc = id ?? (await upload(bizId, name, Buffer.from(name), "text/plain")).id;
      await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: name }, new Date(when), rs.map((f) => ({ key: identityOf(at(f) as never), fields: at(f) as never }))));
      return doc;
    };
    await put("industrial-a.csv", [{ address: "551 Tailor Way Suite 1", sfMin: 2500, sfMax: 2500, rentMonthMin: 2.1 }, { address: "280 El Paseo Real", sfMin: 2548, sfMax: 2548 }], "2026-10-01T12:00:00Z");
    const newer = [{ address: "551 Tailor Way Suite 1", floor: "1", leaseType: "Direct", sfMin: 2500, sfMax: 2500, rentMonthMin: 2.1, contact: "Robert McSorley" }, { address: "280 El Paseo Real", sfMin: 2548, sfMax: 7532 }];
    const docB = await put("industrial-b.csv", newer, "2026-10-15T12:00:00Z");
    const ids = async (address: string) => (await rows<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2 order by id`, [bizId, address])).map((r) => r.id);
    const [older, younger] = await ids("551 Tailor Way Suite 1");
    expect((await ids("280 El Paseo Real")).length).toBe(2);

    const { twinsPlan, markTwins } = await import("../../server/verticals/realestate/listingTwins");
    const plan = await withBusinessScope(bizId, () => twinsPlan(bizId));
    expect(plan.pairs.map((p) => [p.kept.id, p.marked.id])).toEqual([[older, younger]]);
    expect(plan.pairs[0].fills).toEqual({ floor: "1", leaseType: "Direct", contact: "Robert McSorley" });
    expect([plan.listingsBefore, plan.listingsAfter]).toEqual([4, 3]);
    console.log(`#70 plan: ${plan.pairs.length} pair; listings ${plan.listingsBefore} -> ${plan.listingsAfter}`);

    const done = await withBusinessScope(bizId, () => markTwins(bizId, plan));
    expect(done).toEqual({ filled: 1, marked: 1 });
    const kept = await one<{ floor: string; leaseType: string; contact: string; sameAsId: number | null }>(`select floor, "leaseType", contact, "sameAsId" from listings where id = $1`, [older]);
    expect(kept).toMatchObject({ floor: "1", leaseType: "Direct", contact: "Robert McSorley", sameAsId: null });
    const marked = await one<{ sameAsId: number; sameAsAt: Date | null; removedAt: Date | null }>(`select "sameAsId", "sameAsAt", "removedAt" from listings where id = $1`, [younger]);
    expect([marked.sameAsId, !!marked.sameAsAt, marked.removedAt]).toEqual([older, true, null]);
    expect((await rows(`select id from "listingHistory" where "listingId" = $1 and source = 'chat'`, [older])).length).toBe(1);
    expect((await rows(`select id from listings where "businessId" = $1`, [bizId])).length).toBe(4);

    const q = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing" }, "all my listings")).text.split("\n")[0]) as { rows: Array<{ id: number }>; total: number };
    expect(q.rows.map((r) => r.id)).not.toContain(younger);
    expect(q.total).toBe(3);
    const { marketListings } = await import("../../server/verticals/realestate/marketStore");
    expect((await withBusinessScope(bizId, () => marketListings(bizId))).map((l) => l.id)).not.toContain(younger);
    const { listingsFound } = await import("../../server/verticals/realestate/listingSearch");
    const found = await withBusinessScope(bizId, () => listingsFound(bizId));
    expect("rows" in found && found.rows.map((p) => p.id)).not.toContain(younger);

    await put("industrial-b.csv", newer, "2026-10-20T12:00:00Z", docB);
    expect((await rows(`select id from listings where "businessId" = $1`, [bizId])).length).toBe(4);
    // The newer file's reading of the space, read again, is on the listing kept.
    const onKept = await rows<{ id: number }>(`select id from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "listingId" = $3 and "removedAt" is null`, [bizId, docB, older]);
    expect(onKept.length).toBe(1);
  });
});
