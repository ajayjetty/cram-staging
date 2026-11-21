/**
 * A RENT'S BASIS AS CLAUDE NAMED IT, THE WORDS TAKEN WHOLE (the owner's #83, 10-21: upload #438 printed NNN for 26 spaces,
 * Industrial Gross 29, Full Service 26, Modified Gross 21, not stated 6; only the 26 NNN were saved). No model: Claude's two
 * files as the reader takes them (labels with the rent's meanings, and its rows). Expected, from this test's own data:
 *  - "$3.10/SF/MO Industrial Gross" -> Industrial Gross; "$2.95/SF/MO NNN" -> NNN; "$4.00/SF/MO Full Service" -> Full Service;
 *    "$2.20/SF/MO Modified Gross" -> Modified Gross; "Negotiable" (Claude: not stated) -> no basis, nothing invented;
 *  - every basis Claude named for the rent is on the file's map (columns.meanings.leaseStructure), the ones no row used too.
 */
import { describe, expect, it } from "vitest";

describe("#83: the basis taken whole", () => {
  it("each printed basis as Claude named it; not stated stays none; the map keeps them all", async () => {
    const { spacesOfRead, namedIn } = await import("../../server/verticals/realestate/reportSpaces");
    const meanings = { NNN: "NNN", "Industrial Gross": "Industrial Gross", "Full Service": "Full Service", "Modified Gross": "Modified Gross", "Triple Net": "NNN", Negotiable: "not stated" };
    expect(namedIn("$3.10/SF/MO Industrial Gross", meanings)).toEqual({ word: "Industrial Gross", meaning: "Industrial Gross" });
    expect(namedIn("$2.95/SF/MO NNN", meanings)).toEqual({ word: "NNN", meaning: "NNN" });
    expect(namedIn("Call for rate", meanings)).toBeNull();
    const about = { report: "listings", listings: 5, spaces: 5, sale: false, program: null, unsure: [], labels: [
      { label: "Address", field: "address" }, { label: "City", field: "town" }, { label: "Size", field: "sfMax", unit: "sq_ft" },
      { label: "Rent", field: "rentMin", unit: "usd_per_sf_per_month", meanings },
    ] };
    const rent = ["$3.10/SF/MO Industrial Gross", "$2.95/SF/MO NNN", "$4.00/SF/MO Full Service", "$2.20/SF/MO Modified Gross", "Negotiable"];
    const given = rent.map((r, i) => ({ listing: String(i + 1), page: 1, printed: { Address: `${100 + i} Lorimer St`, City: "San Carlos", Size: "2,000", Rent: r } }));
    const out = spacesOfRead(given, about, []);
    if (!("rows" in out)) throw new Error(JSON.stringify(out));
    const words = out.rows.map((r) => r.cells.leaseStructure ?? null);
    const basisOf = (w: string | null) => (w ? (out.columns.meanings?.leaseStructure as Record<string, unknown> | undefined)?.[w] ?? null : null);
    expect(words.map(basisOf)).toEqual(["Industrial Gross", "NNN", "Full Service", "Modified Gross", null]);
    expect(Object.keys(out.columns.meanings?.leaseStructure ?? {}).sort()).toEqual(["Full Service", "Industrial Gross", "Modified Gross", "NNN", "Triple Net"]);
  });
});
