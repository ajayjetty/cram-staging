/**
 * SCENARIO G, A REPORT AS CLAUDE'S PROGRAM PRINTS IT (the owner's live read of RetailReport3 on 10-20, upload 431: 108 spaces were
 * stored as 173). Each fault of that read, made again here from printed rows and labels shaped as that read's program wrote them
 * (made-up listings): a building line whose paragraphs hold line breaks, a listing's asking range beside its spaces' own rents, a
 * lease word of two parts beside a rent that states none, and a field whose name is longer than 60 characters. Every assertion is
 * read back from the database. Also: the call is given the file's own text before its instruction.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { customValues, listingFields, newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const LONG = "Available size, smallest space to total available space in the building, as printed";
const lines = [
  { page: 1, listing: "1", level: "building", printed: { Address: "500 Elm St", City: "San Carlos", ZIP: "94070", "Asking Rent": "$2.95 - 3.50/SF/month",
    "Leasing Company": "Harbor Retail Advisors", "Leasing Company Broker": "Dana Whitlock", "Leasing Company Broker Phone": "650-555-0101",
    "Property Overview": "A corner building on Elm.\nTwo retail suites, one with a patio.\nParking behind the building.", "Available Size": "1,200 - 3,400 SF",
    "Leasing Highlights": "• Corner signage\n• New storefront\n• Walk to the train" } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "Suite A", "SF Avail": "1,200 SF", Rent: "$2.95 NNN" } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "Suite B", "SF Avail": "2,200 SF", Rent: "$3.50 NNN" } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "Suite C", "SF Avail": "800 SF" } },
  { page: 2, listing: "2", level: "building", printed: { Address: "510 Elm St", City: "San Carlos", ZIP: "94070", "Service Type": "Triple Net, TBD",
    "Leasing Company": "Bayline Partners", "Leasing Company Broker": "Marco Ruiz", "Leasing Company Broker Phone": "650-555-0144" } },
  { page: 2, listing: "2", level: "space", printed: { Suite: "Suite 1", "SF Avail": "900 SF", Rent: "Not Disclosed" } },
];
const labels = { report: "listings", listings: 2, spaces: 4, sale: false, program: null, unsure: [], labels: [
  { label: "Address", field: "address" }, { label: "City", field: "town" }, { label: "ZIP", field: "zip" }, { label: "Suite", field: "space" },
  { label: "SF Avail", field: "sfMax", unit: "sq_ft" },
  { label: "Asking Rent", field: "rentMin", unit: "usd_per_sf_per_month" },
  { label: "Rent", field: "rentMin", unit: "usd_per_sf_per_month", meanings: { NNN: "NNN", "Not Disclosed": "not stated" } },
  { label: "Service Type", field: "leaseStructure", meanings: { "Triple Net": "NNN", TBD: "not stated" } },
  { label: "Leasing Company", field: "leasingCompany" }, { label: "Leasing Company Broker", field: "contact" }, { label: "Leasing Company Broker Phone", field: "contactPhone" },
  { label: "Property Overview", field: "propertyOverview", type: "text", fieldLabel: "Property overview", textByNature: true, differentFrom: "a fact of the test's own that no field holds" },
  { label: "Leasing Highlights", field: "leasingHighlights", type: "text", fieldLabel: LONG, textByNature: true, differentFrom: "a fact of the test's own that no field holds" },
  // A size range named a text field with no mark that it is text by nature: kept as written, never saved as text (Fix A).
  { label: "Available Size", field: "availableSizeRange", type: "text", fieldLabel: "Available size", differentFrom: "a fact of the test's own that no field holds" },
] };

let bizId = 0, docId = 0;
type Space = { id: number; listingId: number; space: string | null; reportListing: string | null; contact: string | null; contactPhone: string | null; leasingCompany: string | null;
  rentMonthMin: number | null; rentMonthMax: number | null; leaseStructure: string | null; leaseBasis: string | null };
let spaces: Space[] = [];

// OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 1-6, 9-11, 21): Claude's printed rows converted by our code (readingOfSheet, spacesOfRead, listingsOfFile: figures, ranges and bases read from printed values). The upload pipeline's own test: u-upload-v2.test.ts (typed hand-back)
describe.skip("G: a report as Claude's program prints it", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("g"));
    const up = await upload(bizId, "Retail-Elm.pdf", await pdf([["1. 500 Elm St"], ["2. 510 Elm St"]]), "application/pdf");
    docId = up.id;
    read.forUpload.set(docId, { rows: lines.map((l) => JSON.stringify(l)).join("\n"), labels: JSON.stringify(labels) });
    await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "the Elm report");
    await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
    spaces = await rows<Space>(`select id, "listingId", space, "sfMin", "sfMax", "reportListing", contact, "contactPhone", "leasingCompany", "rentMonthMin", "rentMonthMax", "leaseStructure", "leaseBasis"
      from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null order by id`, [bizId, docId]);
  });

  it("G1 a building line's paragraphs with line breaks are no rows of their own: 3 spaces, not more", () => {
    expect(spaces.map((s) => `${s.reportListing}|${s.space}`)).toEqual(["1|Suite A", "1|Suite B", "1|Suite C", "2|Suite 1"]);
  });

  it("G2 the listing's company, broker and phone are on every one of its spaces", () => {
    for (const s of spaces) expect({ c: !!s.leasingCompany, b: !!s.contact, p: !!s.contactPhone }, `${s.reportListing} ${s.space}`).toEqual({ c: true, b: true, p: true });
  });

  it("G3 each space keeps its own rent; the listing's asking range is kept on it as written", async () => {
    const a = spaces.find((s) => s.space === "Suite A")!, b = spaces.find((s) => s.space === "Suite B")!;
    expect([Number(a.rentMonthMin), Number(a.rentMonthMax), Number(b.rentMonthMin), Number(b.rentMonthMax)]).toEqual([2.95, 2.95, 3.5, 3.5]);
    const cells = await rows<{ heading: string; cell: string }>(`select heading, cell from "listingCells" where "historyId" = $1 and "removedAt" is null and heading = 'Asking Rent'`, [a.id]);
    expect(cells.map((c) => c.cell)).toEqual(["$2.95 - 3.50/SF/month"]);
  });

  it("G4 a space that states no rent takes no lease structure from its listing's line, which keeps it as written (#22)", async () => {
    const s = spaces.find((x) => x.reportListing === "2")!;
    expect({ word: s.leaseStructure, basis: s.leaseBasis, rent: s.rentMonthMin }).toEqual({ word: null, basis: null, rent: null });
    const cells = await rows<{ cell: string }>(`select cell from "listingCells" where "historyId" = $1 and "removedAt" is null and heading = 'Service Type'`, [s.id]);
    expect(cells.map((c) => c.cell)).toEqual(["Triple Net, TBD"]);
  });

  it("G5 a field whose name is longer than 60 characters is kept, its name whole; the paragraphs are kept whole too; a figure named a text field is kept as written, never saved as text", async () => {
    const defs = await rows<{ key: string; label: string }>(`select key, label from "entityAttributeDefs" where "businessId" = $1 and key in ('availableSizeRange', 'leasingHighlights', 'propertyOverview') order by key`, [bizId]);
    expect(defs).toEqual([{ key: "leasingHighlights", label: LONG }, { key: "propertyOverview", label: "Property overview" }]);
    const v = await listingFields(bizId, spaces[0].listingId);
    expect(v.propertyOverview?.valueText).toBe("A corner building on Elm.\nTwo retail suites, one with a patio.\nParking behind the building.");
    expect(v.availableSizeRange).toBeUndefined();
    const cells = await rows<{ cell: string }>(`select cell from "listingCells" where "historyId" = $1 and "removedAt" is null and heading = 'Available Size'`, [spaces[0].id]);
    expect(cells.map((c) => c.cell)).toEqual(["1,200 - 3,400 SF"]);
  });

  it("G7 a size named by its largest end only is both ends: every space's smallest and largest size are its own", () => {
    expect(spaces.map((s) => [s.space, Number((s as unknown as { sfMin: number }).sfMin), Number((s as unknown as { sfMax: number }).sfMax)]))
      .toEqual([["Suite A", 1200, 1200], ["Suite B", 2200, 2200], ["Suite C", 800, 800], ["Suite 1", 900, 900]]);
  });

  it("G8 a space that prints no rent has none: its listing's asking range is the listing's, never the space's", () => {
    const c = spaces.find((s) => s.space === "Suite C")!;
    expect({ min: c.rentMonthMin, max: c.rentMonthMax }).toEqual({ min: null, max: null });
  });

  it("G6 the read's call was given the file's own text in its sandbox, beside the file", () => {
    expect(read.textGiven[read.textGiven.length - 1]).toBe(true);
  });
});

describe.skip("G (sheet): a spreadsheet as Claude's program prints it, no listing numbers", () => {
  let biz = 0, doc = 0;
  type Row = { address: string; sfMin: number | null; sfMax: number | null; rentMonthMin: number | null; contact: string | null; opexMonth: number | null };
  let got: Row[] = [];
  beforeAll(async () => {
    ({ bizId: biz } = await newBusiness("gs"));
    const up = await upload(biz, "Retail-sheet.xlsx", await (await import("./helpers")).xlsx("S", ["Address"], [["1185 Lorimer St"]]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    doc = up.id;
    // Each row as the read of Retail-458locations.xlsx wrote it (10-20): its building line, then its space line, neither numbered.
    const sheetLines = [
      { level: "building", printed: { Address: "1185 Lorimer St", Postcode: "94070", "Leasing Contact 1": "Ana Ruiz", CAM: "$1.45/sf estimated" } },
      { level: "space", printed: { "Min Avail Size SF": "975", "Max Avail Size SF": "975", "Rent/SF/month Min": "4.5", "Rent/SF/month Max": "4.5" } },
      { level: "building", printed: { Address: "552-560 El Paseo Real", Postcode: "94070", "Leasing Contact 1": "Bo Lee" } },
      { level: "space", printed: { "Min Avail Size SF": "1,320", "Max Avail Size SF": "2,756" } },
    ];
    const sheetLabels = { report: "listings", listings: 2, spaces: 2, sale: false, program: null, unsure: [], labels: [
      { label: "Address", field: "address" }, { label: "Postcode", field: "zip" }, { label: "Leasing Contact 1", field: "contact" },
      { label: "Min Avail Size SF", field: "sfMin", unit: "sq_ft" }, { label: "Max Avail Size SF", field: "sfMax", unit: "sq_ft" },
      { label: "Rent/SF/month Min", field: "rentMin", unit: "usd_per_sf_per_month" }, { label: "Rent/SF/month Max", field: "rentMax", unit: "usd_per_sf_per_month" },
      { label: "CAM", field: "opexMonth", unit: "usd_per_sf_per_month" },
    ] };
    read.forUpload.set(doc, { rows: sheetLines.map((l) => JSON.stringify(l)).join("\n"), labels: JSON.stringify(sheetLabels) });
    await tool(biz, "change_record", { kind: "upload", targetId: doc, op: "name", patch: { kind: "market_export" } }, "the sheet");
    await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and status in ('done', 'failed')`, [biz]), (r) => r.length > 0, 120_000);
    got = await rows<Row>(`select address, "sfMin", "sfMax", "rentMonthMin", contact, "opexMonth" from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null order by id`, [biz, doc]);
  });

  it("G9 each unnumbered space line belongs to the building line before it: 2 spaces, each with its address, sizes and contact", () => {
    expect(got.map((r) => [r.address, Number(r.sfMin), Number(r.sfMax), r.contact])).toEqual([["1185 Lorimer St", 975, 975, "Ana Ruiz"], ["552-560 El Paseo Real", 1320, 2756, "Bo Lee"]]);
    expect(Number(got[0].rentMonthMin)).toBe(4.5);
    expect(got[1].rentMonthMin, "a row that prints no rent has none").toBeNull();
  });

  it("G10 a paragraph's CAM handed back under its own label is the listing's operating cost per SF per month", () => {
    expect(Number(got[0].opexMonth)).toBe(1.45);
  });
});

describe.skip("G (basis): a listing's lease structure on its spaces", () => {
  let biz = 0;
  type Row = { space: string; leaseStructure: string | null; leaseBasis: string | null; rentMonthMin: number | null };
  let got: Row[] = [];
  beforeAll(async () => {
    ({ bizId: biz } = await newBusiness("gb"));
    const up = await upload(biz, "Industrial-Blvd.pdf", await pdf([["1. 25509 Foundry Blvd"]]), "application/pdf");
    // As the read of SouthPR wrote it (10-20): the listing's service type once, a space with no rent, a space with its own.
    read.forUpload.set(up.id, { rows: [
      { page: 1, listing: "1", level: "building", printed: { Address: "25509 Foundry Blvd", ZIP: "94545", "Service Type": "Triple Net, TBD" } },
      { page: 1, listing: "1", level: "space", printed: { Suite: "Suite 100", "SF Avail": "1,000 SF", Rent: "Not Disclosed" } },
      { page: 1, listing: "1", level: "space", printed: { Suite: "Suite 200", "SF Avail": "2,000 SF", Rent: "$3.10" } },
    ].map((l) => JSON.stringify(l)).join("\n"), labels: JSON.stringify({ report: "listings", listings: 1, spaces: 2, sale: false, program: null, unsure: [], labels: [
      { label: "Address", field: "address" }, { label: "ZIP", field: "zip" }, { label: "Suite", field: "space" }, { label: "SF Avail", field: "sfMax", unit: "sq_ft" },
      { label: "Rent", field: "rentMin", unit: "usd_per_sf_per_month", meanings: { "Not Disclosed": "not stated" } },
      { label: "Service Type", field: "leaseStructure", meanings: { "Triple Net": "NNN", TBD: "not stated" } },
    ] }) });
    await tool(biz, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the Industrial Blvd report");
    await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and status in ('done', 'failed')`, [biz]), (r) => r.length > 0, 120_000);
    got = await rows<Row>(`select space, "leaseStructure", "leaseBasis", "rentMonthMin" from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null order by id`, [biz, up.id]);
  });

  it("G11 the space with no rent takes no basis; the space with its own rent takes the listing's, a word of two parts by its parts' basis", () => {
    expect(got.map((r) => [r.space, r.leaseStructure, r.leaseBasis, r.rentMonthMin == null ? null : Number(r.rentMonthMin)]))
      .toEqual([["Suite 100", null, null, null], ["Suite 200", "Triple Net, TBD", "NNN", 3.1]]);
  });
});
