// What the document list reads for each document's blanks, address and building, before and after the fix of
// documentParts.ts DOCUMENT_HEADLINES (a part's own id was compared where the document's id was meant).
import { describe, expect, it } from "vitest";
import { newBusiness, rows } from "./helpers";

describe("document headlines read each document's own parts", () => {
  it("blanks and address from the document's own rows", async () => {
    const { bizId } = await newBusiness("hl");
    // Part ids moved away from the document ids, so a part's own id never equals its document's.
    await rows(`select setval(pg_get_serial_sequence('"deliverablePapers"', 'id'), 5000)`);
    await rows(`select setval(pg_get_serial_sequence('"deliverableFlyers"', 'id'), 6000)`);
    const a = (await rows<{ id: number }>(`insert into deliverables ("businessId", kind, title, slug) values ($1, 'loi', 'Letter A', $2) returning id`, [bizId, `hl-a-${bizId}`]))[0].id;
    const b = (await rows<{ id: number }>(`insert into deliverables ("businessId", kind, title, slug) values ($1, 'flyer', 'Flyer B', $2) returning id`, [bizId, `hl-b-${bizId}`]))[0].id;
    await rows(`insert into "deliverablePapers" ("businessId", "deliverableId", blanks) values ($1, $2, $3)`, [bizId, a, ["Date", "Tenant"]]);
    await rows(`insert into "deliverableFlyers" ("businessId", "deliverableId", address, "propertyName") values ($1, $2, '633 Lorimer St', 'Lorimer Center')`, [bizId, b]);
    const { DOCUMENT_HEADLINES } = await import("../../server/verticals/realestate/entities/documentParts");
    const { withBusinessScope } = await import("../../server/tenant");
    const got = (await withBusinessScope(bizId, () => DOCUMENT_HEADLINES.rows(bizId))) as Array<{ id: number; blanks: string[] | null; address: string | null; propertyName: string | null }>;
    const out = got.map((r) => ({ id: r.id === a ? "Letter A" : "Flyer B", blanks: r.blanks, address: r.address, propertyName: r.propertyName }));
    console.log("HEADLINES", JSON.stringify(out));
    expect(out).toEqual([{ id: "Flyer B", blanks: null, address: "633 Lorimer St", propertyName: "Lorimer Center" }, { id: "Letter A", blanks: ["Date", "Tenant"], address: null, propertyName: null }]);
  });
});
