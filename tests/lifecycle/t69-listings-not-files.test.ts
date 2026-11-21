/**
 * HIS LISTINGS ARE LISTINGS, NOT FILES (the owner, 10-21, #69 and #68: "If I ask, it should do it against all listings, which has
 * nothing to do with files"). No model. Expected, written from this test's own data:
 *  - upload A states 633 Lorimer St and 12 Elm St; upload B, read later, states 633 Lorimer St and 99 Oak Ave; 410 Quarry Rd was
 *    said in chat. A question with no file named finds all four.
 *  - "from upload A" (listing_snapshot:listingId.documentId = A) finds 633 Lorimer and 12 Elm: Lorimer too, though B is its
 *    newest file (its lastDocumentId is B). From B: 633 Lorimer and 99 Oak.
 *  - describe offers that filter by its path, with 3 listings holding a file; query_records' description says the rule.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool, upload } from "./helpers";

const data = (t: string) => JSON.parse(t.split("\n")[0]) as { rows?: Array<{ id: number }>; catalog?: Array<{ field: string; records: number }> };

describe("#69/#68: listings are read as listings; one file's by its upload #id", () => {
  it("all listings without a file named; a file's every listing by its upload", async () => {
    const { bizId } = await newBusiness("t69");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const at = (r: Record<string, unknown>) => ({ zip: "94070", town: "San Carlos", ...r });
    const importFile = async (name: string, rs: Array<Record<string, unknown>>, when: Date) => {
      const doc = (await upload(bizId, name, Buffer.from(name), "text/plain")).id;
      await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: name }, when, rs.map((f) => ({ key: identityOf(at(f) as never), fields: at(f) as never }))));
      return doc;
    };
    const a = await importFile("retail-a.csv", [{ address: "633 Lorimer St", sfMin: 3172, sfMax: 3172 }, { address: "12 Elm St", sfMin: 1200, sfMax: 1200 }], new Date("2026-10-01T12:00:00Z"));
    const b = await importFile("retail-b.csv", [{ address: "633 Lorimer St", sfMin: 3172, sfMax: 3172 }, { address: "99 Oak Ave", sfMin: 900, sfMax: 900 }], new Date("2026-10-15T12:00:00Z"));
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "410 Quarry Rd", zip: "94070", town: "San Carlos", sfMin: 2750, sfMax: 2750 } }, "2,750 SF at 410 Quarry Rd");
    const id = async (address: string) => (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = $2`, [bizId, address])).id;
    const [lorimer, elm, oak, quarry] = [await id("633 Lorimer St"), await id("12 Elm St"), await id("99 Oak Ave"), await id("410 Quarry Rd")];
    expect((await one<{ d: number }>(`select "lastDocumentId" as d from listings where id = $1`, [lorimer])).d).toBe(b);

    const ids = async (where: unknown[]) => {
      const t0 = performance.now();
      const out = data((await tool(bizId, "query_records", { kind: "market_listing", where, limit: 50 }, "listings")).text);
      return { ids: (out.rows ?? []).map((r) => r.id).sort((x, y) => x - y), ms: Math.round(performance.now() - t0) };
    };
    const sorted = (xs: number[]) => xs.slice().sort((x, y) => x - y);
    expect((await ids([])).ids).toEqual(sorted([lorimer, elm, oak, quarry]));
    const fromA = await ids([{ field: "listing_snapshot:listingId.documentId", op: "eq", value: a }]);
    expect(fromA.ids).toEqual(sorted([lorimer, elm]));
    const fromB = await ids([{ field: "listing_snapshot:listingId.documentId", op: "eq", value: b }]);
    expect(fromB.ids).toEqual(sorted([lorimer, oak]));
    console.log(`#68 from upload: A ${fromA.ms} ms, B ${fromB.ms} ms`);

    const described = data((await tool(bizId, "query_records", { kind: "market_listing", describe: true }, "what fields")).text);
    expect(described.catalog?.find((f) => f.field === "listing_snapshot:listingId.documentId")?.records).toBe(3);
    const { queryRecordsSpec } = await import("../../server/records/queryTool");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    expect(queryRecordsSpec(kinds).function.description).toContain("A question about listings covers all the user's saved listings");
  });
});
