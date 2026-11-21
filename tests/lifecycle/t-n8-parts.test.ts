/**
 * EACH PART UNDER ITS OWN LABEL; A PROPERTY TYPE IS A FACT OF EACH LISTING (pass 2, N8, 10-21: file 01 kept "410 El Paseo Real,
 * San Carlos" as the address and "Suite 100A" as the suite; the property type, Retail on every listing, was kept on none of 126
 * rows, and #450's program named it "a note of the report's" in the words of our own check). No model. Expected:
 *  - the read's instruction (10-22: the job and our fields only) names our fields with what each holds, the town and spaceUse among them;
 *  - a property type the same on every listing, named spaceUse, is kept on each;
 *  - the check's words on a text field the same on every listing name spaceUse for a property type or use.
 */
import { describe, expect, it } from "vitest";
import { sheetInstruction, spacesOfRead } from "../../server/verticals/realestate/reportSpaces";

describe("N8: each part under its own label", () => {
  it("the read's instruction gives Claude the job and our fields, each with what it holds (10-22: its own words on parts are gone)", () => {
    const said = sheetInstruction(448, "01_Retail_Mixed_Rent_Basis.pdf", "upload-448.pdf", "PDF", []);
    expect(said).toContain("YOUR JOB: extract every listing in it into a spreadsheet");
    expect(said).toContain("address (text): The listing's address, as the file writes it.");
    expect(said).toContain("town (text): The listing's town.");
    expect(said).toContain("spaceUse (text): The file's space-use word, as written.");
    expect(said).not.toContain("EACH PART UNDER ITS OWN LABEL");
  });

  it("a property type the same on every listing is kept as each one's use", () => {
    const about = { labels: [{ label: "Address", field: "address" }, { label: "City", field: "town" }, { label: "Suite", field: "space" }, { label: "Property type", field: "spaceUse", meanings: { Retail: ["retail"] } },
      { label: "Type note", field: "propertyTypeNote", type: "text", textByNature: true, differentFrom: "a fact of the test's own that no field holds" }] };
    const read = spacesOfRead([
      { listing: "1", page: 1, level: "building", printed: { Address: "410 El Paseo Real", City: "San Carlos", "Property type": "Retail" } },
      { listing: "1", page: 1, level: "space", printed: { Suite: "100A", "Type note": "Retail" } },
      { listing: "2", page: 1, level: "building", printed: { Address: "100 El Paseo Real", City: "San Carlos", "Property type": "Retail" } },
      { listing: "2", page: 1, level: "space", printed: { Suite: "200A", "Type note": "Retail" } },
    ], about, []);
    if (!("rows" in read)) throw new Error(JSON.stringify(read));
    expect(read.rows.map((r) => r.cells.spaceUse)).toEqual(["Retail", "Retail"]);
    expect(read.notTaken.find((n) => n.includes("says the same on every listing")), JSON.stringify({ notTaken: read.notTaken, cells: read.rows.map((r) => r.cells) })).toContain("When it IS a fact of each listing (a property type or use), name our field for it: spaceUse");
  });
});
