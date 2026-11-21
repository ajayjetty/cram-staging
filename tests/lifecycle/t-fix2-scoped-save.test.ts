/**
 * FIX 2, THE SAVE READS WHAT IS ON FILE AT THE FILE'S BUILDINGS, NOT THE WHOLE ACCOUNT (the owner's go, 10-21). No model. Expected,
 * from this test's own data (two files, read two weeks apart):
 *  - file A: 12 Elm St Suite 100 (2,000 SF), 900 Cedar St (5,000 SF), 200 Birch Ave Suite 2 (1,500 SF): three listings;
 *  - file B: 12 Elm St Suite 100 again, a space printed "200 Birch Avenue Unit 2" that Claude named as the Birch listing by its
 *    id, and 77 Oak Rd: Elm's reading on A's Elm listing, the named space on the Birch listing, Oak a new listing: four in all;
 *  - what the save reads for file B (onFileAt): Elm's listing and readings (its building), Birch's (named by id); never Cedar's;
 *  - the save's rules (matcherOf) give each row of B the same key on the whole account and on onFileAt's candidates.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, upload } from "./helpers";

describe("fix 2: the save at the file's buildings", () => {
  it("writes each row where the rules say, reading only what can be its listing", async () => {
    const { bizId } = await newBusiness("fix2");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows, onFileAt, matcherOf } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const { marketReadings, marketListings } = await import("../../server/verticals/realestate/marketStore");
    const at = (r: Record<string, unknown>) => ({ zip: "94070", town: "San Carlos", ...r });
    const rowsOf = (rs: Array<Record<string, unknown>>, named: Record<number, number> = {}) =>
      rs.map((f, i) => ({ key: identityOf(at(f) as never), fields: at(f) as never, ...(named[i] ? { listingId: named[i] } : {}) }));
    const put = async (name: string, rs: ReturnType<typeof rowsOf>, when: string) => {
      const doc = (await upload(bizId, name, Buffer.from(name), "text/plain")).id;
      await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: name }, new Date(when), rs));
      return doc;
    };
    await put("report-a.pdf", rowsOf([{ address: "12 Elm St Suite 100", sfMin: 2000, sfMax: 2000 }, { address: "900 Cedar St", sfMin: 5000, sfMax: 5000 }, { address: "200 Birch Ave Suite 2", sfMin: 1500, sfMax: 1500 }]), "2026-10-01T12:00:00Z");
    const idOf = async (address: string) => (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2`, [bizId, address])).id;
    const [elm, cedar, birch] = [await idOf("12 Elm St Suite 100"), await idOf("900 Cedar St"), await idOf("200 Birch Ave Suite 2")];

    const b = rowsOf([{ address: "12 Elm St Suite 100", sfMin: 2000, sfMax: 2000 }, { address: "200 Birch Avenue Unit 2", sfMin: 1500, sfMax: 1500 }, { address: "77 Oak Rd", sfMin: 3000, sfMax: 3000 }], { 1: birch });
    const onFile = await withBusinessScope(bizId, () => onFileAt(bizId, b, []));
    expect(onFile.listings.map((l) => l.id).sort()).toEqual([elm, birch].sort());
    expect(onFile.live.map((r) => String(r.fields.address)).sort()).toEqual(["12 Elm St Suite 100", "200 Birch Ave Suite 2"]);
    const whole = await withBusinessScope(bizId, async () => ({ live: await marketReadings(bizId), listings: await marketListings(bizId, { withRemoved: true, withMarked: true }) }));
    const keysBy = (o: typeof onFile) => { const m = matcherOf(o.live, new Map(), o.listings); return b.map((r) => m.resolve(r).key); };
    expect(keysBy(onFile)).toEqual(keysBy(whole));
    console.log(`fix 2: file B read ${onFile.live.length} readings and ${onFile.listings.length} listings of ${whole.live.length} and ${whole.listings.length} on file; keys the same`);

    const docB = await put("report-b.pdf", b, "2026-10-15T12:00:00Z");
    expect((await rows(`select id from listings where "businessId" = $1`, [bizId])).length).toBe(4);
    const onListing = async (address: string) => (await one<{ listingId: number }>(`select "listingId" from "listingHistory" where "businessId" = $1 and "documentId" = $2 and address = $3`, [bizId, docB, address])).listingId;
    expect(await onListing("12 Elm St Suite 100")).toBe(elm);
    expect(await onListing("200 Birch Avenue Unit 2")).toBe(birch);
    expect([elm, cedar, birch]).not.toContain(await onListing("77 Oak Rd"));
  });
});
