/**
 * STEP 2, A LISTING BELONGS TO THE LISTING (the owner, 10-21: "listing belongs to listing, not a document"; "listing can be
 * updated"). One write path for his words and his files (listingsTable.ts writeListingRows). Expected values are written here
 * from the data this test states, never from another path:
 *  - made from chat: 410 Quarry Rd, 94070, San Carlos, 2,750 SF, "Available now"; its reading's source chat, no file.
 *  - updated from chat: 3,000 SF largest; a second chat reading.
 *  - a file's listing (633 Lorimer St, 3,172 SF, leasing company Pacific Retail) updated from chat to "Available Dec 1": written.
 *  - the chat listing in a later file (availability "Available Jan 2027", leasing company Bay Brokers): the file fills only what
 *    is empty (leasing company Bay Brokers), never his word (availability stays "Available now"), the difference recorded.
 *  - an unrelated file (12 Elm St) leaves both in place.
 *  - made from chat and in no file: found by query_records as every listing is.
 *  - the first file read again without 633 Lorimer: the listing stays his (not taken off, still found), with notInFileId that file.
 *  - query_records: available now and largest at least 3,000 SF finds 410 Quarry Rd only.
 */
import { describe, expect, it } from "vitest";
import { answerHeld, newBusiness, one, rows, tool, upload } from "./helpers";

const data = (t: string) => JSON.parse(t.split("\n")[0]) as { rows?: Array<{ id: number; fields: Record<string, { value: unknown }> }>; refused?: string[] };

describe("step 2: a listing from chat and from files, one write path", () => {
  it("made, updated, filled by a file without writing over his word, kept when a file drops it, found", async () => {
    const { bizId } = await newBusiness("s2-lc");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const fileRows = (rs: Array<Record<string, unknown>>) => rs.map((f) => ({ key: identityOf(f as never), fields: f as never }));
    const importFile = async (name: string, rs: Array<Record<string, unknown>>, id?: number) => {
      const doc = id ?? (await upload(bizId, name, Buffer.from(name), "text/plain")).id;
      await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: name }, new Date(), fileRows(rs)));
      return doc;
    };

    // 1. Made from chat.
    const made = await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "410 Quarry Rd", zip: "94070", town: "San Carlos", sfMin: 2750, sfMax: 2750, availability: "Available now" } }, "there's 2,750 SF at 410 Quarry Rd in San Carlos, available now");
    const quarry = await one<{ id: number; sfMin: number; sfMax: number; availability: string; town: string; removedAt: Date | null }>(`select id, "sfMin", "sfMax", availability, town, "removedAt" from listings where "businessId" = $1 and address = '410 Quarry Rd'`, [bizId]);
    expect(quarry, made.text).toMatchObject({ sfMin: 2750, sfMax: 2750, availability: "Available now", town: "San Carlos", removedAt: null });
    const r1 = await rows<{ source: string; documentId: number | null; changeKey: string | null }>(`select source, "documentId", "changeKey" from "listingHistory" where "businessId" = $1 and "listingId" = $2`, [bizId, quarry.id]);
    expect(r1).toHaveLength(1);
    expect(r1[0]).toMatchObject({ source: "chat", documentId: null });
    expect(r1[0].changeKey).toBeTruthy();
    // His listing whatever its source: one stated in chat, in no file, is found as every listing is.
    const chatOnly = data((await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "address", op: "contains", value: "410 Quarry" }] }, "the Quarry listing")).text);
    expect(chatOnly.rows?.map((r) => r.id)).toEqual([quarry.id]);

    // 2. Updated from chat.
    // A correction waits for his yes, as every correction of a listing does; on his yes it is written.
    const held = await tool(bizId, "change_record", { kind: "market_listing", targetId: quarry.id, op: "update", patch: { sfMax: 3000 } }, "it goes up to 3,000 SF");
    expect(held.held, held.text).toBe(true);
    await answerHeld(bizId, "yes");
    expect((await one<{ sfMax: number }>(`select "sfMax" from listings where id = $1`, [quarry.id])).sfMax).toBe(3000);
    expect((await rows(`select id from "listingHistory" where "listingId" = $1 and source = 'chat'`, [quarry.id])).length).toBe(2);

    // 3. A file's listing, updated from chat.
    const fileA = await importFile("export-a.csv", [{ address: "633 Lorimer St", zip: "94070", town: "San Carlos", sfMin: 3172, sfMax: 3172, availability: "Available now", leasingCompany: "Pacific Retail" }]);
    const lorimer = await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '633 Lorimer St'`, [bizId]);
    await tool(bizId, "change_record", { kind: "market_listing", targetId: lorimer.id, op: "update", patch: { availability: "Available Dec 1" } }, "633 Lorimer is available Dec 1 now");
    await answerHeld(bizId, "yes");
    expect((await one<{ availability: string }>(`select availability from listings where id = $1`, [lorimer.id])).availability).toBe("Available Dec 1");

    // 4. The chat listing in a later file: fills what is empty, never his word; the difference is on the record of changes.
    await importFile("export-b.csv", [{ address: "410 Quarry Rd", zip: "94070", town: "San Carlos", sfMin: 2750, sfMax: 3000, availability: "Available Jan 2027", leasingCompany: "Bay Brokers" }]);
    const q2 = await one<{ availability: string; leasingCompany: string; files: number }>(`select availability, "leasingCompany", files from listings where id = $1`, [quarry.id]);
    expect(q2).toMatchObject({ availability: "Available now", leasingCompany: "Bay Brokers", files: 1 });
    expect((await rows(`select id from listings where "businessId" = $1 and address = '410 Quarry Rd'`, [bizId])).length).toBe(1);
    const noted = await rows<{ patch: unknown }>(`select patch from "recordChanges" where "businessId" = $1 and "recordId" = $2 and op = 'differs' and status = 'noted'`, [bizId, quarry.id]);
    expect(JSON.stringify(noted)).toContain("Available Jan 2027");

    // 5. An unrelated file leaves both in place.
    await importFile("export-c.csv", [{ address: "12 Elm St", zip: "94070", town: "San Carlos", sfMin: 1200, sfMax: 1200 }]);
    const live = await rows<{ address: string }>(`select address from listings where "businessId" = $1 and "removedAt" is null order by address`, [bizId]);
    expect(live.map((l) => l.address)).toEqual(["12 Elm St", "410 Quarry Rd", "633 Lorimer St"]);

    // 6. The first file read again without 633 Lorimer: the listing stays his, with the fact that file no longer lists it.
    await importFile("export-a.csv", [{ address: "99 Oak Ave", zip: "94070", town: "San Carlos", sfMin: 900, sfMax: 900 }], fileA);
    const l2 = await one<{ removedAt: Date | null; notInFileId: number | null; notInFileAt: Date | null; availability: string }>(`select "removedAt", "notInFileId", "notInFileAt", availability from listings where id = $1`, [lorimer.id]);
    expect(l2).toMatchObject({ removedAt: null, notInFileId: fileA, availability: "Available Dec 1" });
    expect(l2.notInFileAt).toBeTruthy();
    // Still found: no file taking it off makes it vanish from his listings.
    const dropped = data((await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "address", op: "contains", value: "633 Lorimer" }] }, "633 Lorimer")).text);
    expect(dropped.rows?.map((r) => r.id)).toEqual([lorimer.id]);

    // 7. Found by a typed filter.
    const found = data((await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "availability", op: "contains", value: "Available now" }, { field: "sfMax", op: "gte", value: 3000 }] }, "what's available now at 3,000 SF or more")).text);
    expect(found.rows?.map((r) => r.id)).toEqual([quarry.id]);
  });
});
