/**
 * THE CARD OF A QUERY READS THE RECORDS IT FOUND, NOT EVERY RECORD (the owner's #72, 10-21: query_records with address contains
 * "Meridian" took 4,219 ms, lastFileName 9,354 ms; measured: the SQL is milliseconds, the card read every listing of the
 * account). No model. Expected, from this test's own data (1,500 listings at $1.50/SF/mo, two at $0.10 far below the rest):
 *  - the card's facts for the ids found are exactly those rows, each as the whole read makes it, the doubtful marks the same;
 *  - query_records address contains "1203 Industrial" puts that one listing on the card, and a doubtful one keeps its mark;
 *  - the time of both reads is printed, before (every listing) and after (the ids found).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, tool, upload } from "./helpers";

describe("#72: the card reads only the records found", () => {
  it("the same facts and marks for the ids found, read in milliseconds", async () => {
    const { bizId } = await newBusiness("t72");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const doc = (await upload(bizId, "big.csv", Buffer.from("big"), "text/plain")).id;
    const rs = Array.from({ length: 1500 }, (_, i) => ({ address: `${100 + i} Industrial Rd`, zip: "94070", town: "San Carlos", sfMin: 1000 + i, sfMax: 1000 + i, rentMonthMin: i === 1103 || i === 7 ? 0.1 : 1.5 }));
    await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: "big.csv" }, new Date(), rs.map((r) => ({ key: identityOf(r as never), fields: r as never }))));
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const q = kinds.find((k) => k.kind === "market_listing")!.query!;
    const pick = async (address: string) => (await withBusinessScope(bizId, () => q.facts(bizId))).find((f) => f.address === address)!;
    const ids = [Number((await pick("1203 Foundry Rd")).id), Number((await pick("107 Foundry Rd")).id), Number((await pick("500 Foundry Rd")).id)];

    let t = performance.now();
    const all = await withBusinessScope(bizId, () => q.facts(bizId));
    const before = performance.now() - t;
    t = performance.now();
    const found = await withBusinessScope(bizId, () => q.facts(bizId, ids));
    const after = performance.now() - t;
    console.log(`#72 card read: every listing (${all.length}) ${Math.round(before)} ms; the ${found.length} found ${Math.round(after)} ms`);
    const byId = (fs: typeof all) => new Map(fs.map((f) => [Number(f.id), f] as const));
    const whole = byId(all);
    expect(found.map((f) => Number(f.id)).sort()).toEqual(ids.slice().sort());
    for (const f of found) expect(f).toEqual(whole.get(Number(f.id)));
    expect(found.filter((f) => f.rentDoubtful === "yes").map((f) => f.address).sort()).toEqual(["107 Foundry Rd", "1203 Foundry Rd"]);

    const out = await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "address", op: "contains", value: "1203 Industrial" }] }, "the 1203 Industrial listing");
    expect(out.text).toContain("all 1 are on the card");
    expect(out.text).toContain("A rent marked doubtful");
  }, 120_000);
});
