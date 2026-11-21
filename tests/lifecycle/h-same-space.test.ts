/**
 * SCENARIO H, THE SAME SPACE IN TWO FILES THAT PRINT IT DIFFERENTLY (the owner, 10-20, on 36: his spreadsheet's "633-637 Lorimer St"
 * row, with no suite, and his PDF report's "633 Lorimer" were two listings). Matched by code after the read, before the one write,
 * typed comparisons only (sameSpace.ts): the same address, ZIP and suite is the same space; the same address and ZIP with one side
 * printing no suite, and the same size and rent, is the same space; anything else is its own listing, listed in the read's result.
 * The read's own call is given nothing of his listings, and no model call matches. Every assertion is read back from the database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, pdf, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const labels = (listings: number, spaces: number) => JSON.stringify({ report: "listings", listings, spaces, sale: false, program: null, unsure: [], labels: [
  { label: "Address", field: "address" }, { label: "City", field: "town" }, { label: "ZIP", field: "zip" }, { label: "Suite", field: "space" },
  { label: "SF Avail", field: "sfMax", unit: "sq_ft" },
  { label: "Rent", field: "rentMin", unit: "usd_per_sf_per_month", meanings: { NNN: "NNN" } },
] });
const at = (address: string) => ({ Address: address, City: "San Carlos", ZIP: "94070" });
type Live = { id: number; address: string; space: string | null; sfMin: number | null; rentMonthMin: number | null };
let bizId = 0, docId = 0;
let sheet: Live[] = [];
let result: Record<string, unknown> | null = null;
const live = () => rows<Live>(`select id, address, space, "sfMin", "rentMonthMin" from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId]);
const readDone = (after: number) => until("the read", () => rows<{ id: number; status: string; result: Record<string, unknown> | null }>(`select id, status, result from jobs where "businessId" = $1 and kind = 'document' and id > $2 and status in ('done', 'failed') order by id desc limit 1`, [bizId, after]), (r) => r.length > 0, 120_000).then((r) => r[0]);

// OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 25): a report's space matched to one of his listings by size and rent (sameSpace.ts sameSpacesOnFile); the pipeline finds a listing by the identity rule only (identityOf). The upload pipeline's own test: c-retail-report C8 (the same report read again: 0 new, 4 on file)
describe.skip("H: the same space in two files, matched by typed comparisons", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("h"));
    // His spreadsheet: Lorimer with no suite, Elm suite 5, Pine suite 1.
    const s = await upload(bizId, "lorimer.xlsx", await xlsx("S", ["Address", "City", "Zip", "Rent"], [["633-637 Lorimer St", "San Carlos", "94070", 3.75]]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    read.forUpload.set(s.id, { labels: labels(3, 3), rows: [
      { level: "building", printed: at("633-637 Lorimer St") }, { level: "space", printed: { "SF Avail": "975 SF", Rent: "$3.75 NNN" } },
      { level: "building", printed: at("701 Elm St") }, { level: "space", printed: { Suite: "Suite 5", "SF Avail": "1,000 SF", Rent: "$2.50 NNN" } },
      { level: "building", printed: at("900 Pine St") }, { level: "space", printed: { Suite: "Suite 1", "SF Avail": "800 SF", Rent: "$3.00 NNN" } },
    ].map((l) => JSON.stringify(l)).join("\n") });
    await tool(bizId, "change_record", { kind: "upload", targetId: s.id, op: "name", patch: { kind: "market_export" } }, "my sheet");
    const j1 = await readDone(0);
    expect(j1.status).toBe("done");
    sheet = await live();
    // His PDF report: Lorimer suite A at the same size and rent; Lorimer suite B at another size; Elm suite 5 at another size; Pine suite 2.
    const up = await upload(bizId, "Lorimer-report.pdf", await pdf([["1. 633 Lorimer St"]]), "application/pdf");
    docId = up.id;
    read.forUpload.set(docId, { labels: labels(3, 4), rows: [
      { page: 1, listing: "1", level: "building", printed: at("633-637 Lorimer St") },
      { page: 1, listing: "1", level: "space", printed: { Suite: "Suite A", "SF Avail": "975 SF", Rent: "$3.75 NNN" } },
      { page: 1, listing: "1", level: "space", printed: { Suite: "Suite B", "SF Avail": "500 SF", Rent: "$3.75 NNN" } },
      { page: 2, listing: "2", level: "building", printed: at("701 Elm St") },
      { page: 2, listing: "2", level: "space", printed: { Suite: "Suite 5", "SF Avail": "1,200 SF", Rent: "$2.50 NNN" } },
      { page: 3, listing: "3", level: "building", printed: at("900 Pine St") },
      { page: 3, listing: "3", level: "space", printed: { Suite: "Suite 2", "SF Avail": "800 SF", Rent: "$3.00 NNN" } },
    ].map((l) => JSON.stringify(l)).join("\n") });
    await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "the Lorimer report");
    const j2 = await readDone(j1.id);
    expect(j2.status, JSON.stringify(j2.result)).toBe("done");
    result = j2.result;
  });

  const readingOf = async (space: string) => (await rows<{ listingId: number }>(`select "listingId" from "listingHistory" where "businessId" = $1 and "documentId" = $2 and space = $3`, [bizId, docId, space])).map((r) => Number(r.listingId));
  const sheetId = (address: string) => sheet.find((l) => l.address.startsWith(address))!.id;

  it("H1 the read's call is given nothing of his listings, and no model call matches", () => {
    expect(read.given[read.given.length - 1].join(" ")).not.toContain("listings_on_file");
    expect(read.instructions[read.instructions.length - 1]).not.toMatch(/LISTINGS ON FILE|listingId/);
    expect(read.refused).toEqual([]);
  });

  it("H2 one side with no suite, the same size and rent: the same listing, its suite filled", async () => {
    expect(await readingOf("Suite A")).toEqual([sheetId("633-637 Lorimer")]);
    expect((await live()).find((l) => l.id === sheetId("633-637 Lorimer"))!.space).toBe("Suite A");
  });

  it("H3 the same suite at the same address and ZIP: the same listing, though its size differs", async () => {
    expect(await readingOf("Suite 5")).toEqual([sheetId("701 Elm")]);
  });

  it("H4 anything else is its own listing, and listed in the read's result", async () => {
    expect((await readingOf("Suite B"))[0]).not.toBe(sheetId("633-637 Lorimer"));
    expect((await readingOf("Suite 2"))[0]).not.toBe(sheetId("900 Pine"));
    expect((await live()).length).toBe(5);
    expect(result?.matchedOnFile).toBe(2);
    const apart = (result?.keptApart ?? []) as string[];
    expect(apart.length).toBe(2);
    expect(apart.join(" ")).toMatch(/633-637 Lorimer St, Suite B: kept as its own listing/);
    expect(apart.join(" ")).toMatch(/900 Pine St, Suite 2: kept as its own listing/);
  });
});
