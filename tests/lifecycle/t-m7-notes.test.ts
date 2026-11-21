/**
 * M7: A REPORT'S NOTE IS NO FACT OF A LISTING (the owner's yes, 10-21: "Keep facts only"; #437's leasingCompanyNote on all 29
 * suites). Expected:
 *  - the read: a text field with the same words on every space is not kept as a field and is named; one that differs is kept;
 *  - on file: notesPlan finds the note on every listing and a field the caller names; applyNotes takes both off (rows kept, not
 *    current); a field that differs and is not named stays.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, inAccount } from "./helpers";
import { spacesOfRead } from "../../server/verticals/realestate/reportSpaces";
import { applyNotes, notesPlan } from "../../server/verticals/realestate/noteFields";

const NOTE = "Contact may represent other properties in this report. A repeated person is not a new person.";

describe("M7: notes are not fields", () => {
  it("the read keeps no field that says the same on every space", () => {
    const about = { labels: [{ label: "Address", field: "address" }, { label: "Suite", field: "space" }, { label: "Note", field: "leasingCompanyNote", type: "text", textByNature: true, differentFrom: "a fact of the test's own that no field holds" }, { label: "Zoning", field: "zoning", type: "text", textByNature: true, differentFrom: "a fact of the test's own that no field holds" }] };
    const read = spacesOfRead([
      { listing: "1", page: 1, printed: { Address: "88 Juniper Sq", Suite: "A", Note: NOTE, Zoning: "retail-only" } },
      { listing: "1", page: 1, printed: { Address: "88 Juniper Sq", Suite: "B", Note: NOTE, Zoning: "C-2" } },
    ], about, []);
    if (!("rows" in read)) throw new Error(JSON.stringify(read));
    expect(read.rows.map((r) => [r.cells["custom:leasingCompanyNote"], r.cells["custom:zoning"]])).toEqual([[undefined, "retail-only"], [undefined, "C-2"]]);
    expect(read.notTaken.some((n) => n.includes("says the same on every listing"))).toBe(true);
  });

  it("takes a note and a named paragraph off an upload's listings on file", async () => {
    const { bizId } = await newBusiness("m7");
    const doc = await one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText") values ($1, 'Novel.pdf', 'text') returning id`, [bizId]);
    const def = (key: string) => one<{ id: number }>(`insert into "entityAttributeDefs" ("businessId", entity, key, label, type) values ($1, 'market_listing', $2, $3, 'text') returning id`, [bizId, key, key]);
    const note = await def("leasingCompanyNote"), overview = await def("propertyOverview"), zoning = await def("zoning");
    const ids: number[] = [];
    for (const s of ["A", "B"]) {
      const l = await one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, space, fields, "firstSeenAt", "lastSeenAt") values ($1, $2, '88 Juniper Sq', $3, '{}', now(), now()) returning id`, [bizId, `88 Juniper Sq#${s}`, s]);
      ids.push(l.id);
      await rows(`insert into "listingHistory" ("businessId", "propertyKey", "documentId", "fileName", "observedAt", fields, address, "listingId") values ($1, $2, $3, 'Novel.pdf', now(), '{}', '88 Juniper Sq', $4)`, [bizId, `k${s}`, doc.id, l.id]);
      for (const [d, text] of [[note.id, NOTE], [overview.id, `Overview of suite ${s}`], [zoning.id, s === "A" ? "retail-only" : "C-2"]] as const)
        await rows(`insert into "entityAttributeValues" ("businessId", entity, "recordId", "defId", "valueText") values ($1, 'market_listing', $2, $3, $4)`, [bizId, l.id, d, text]);
    }
    const plan = await inAccount(bizId, () => notesPlan(bizId, doc.id, ["propertyOverview"]));
    expect(plan.fields.map((f) => [f.key, f.why]).sort()).toEqual([["leasingCompanyNote", "the same on every listing"], ["propertyOverview", "named"]]);
    expect(await inAccount(bizId, () => applyNotes(bizId, plan))).toBe(4);
    const now = await rows<{ key: string }>(`select d.key from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where v."businessId" = $1 and v.current order by v.id`, [bizId]);
    expect(now.map((r) => r.key)).toEqual(["zoning", "zoning"]);
    expect((await rows(`select id from "entityAttributeValues" where "businessId" = $1`, [bizId])).length).toBe(6);
  });
});
