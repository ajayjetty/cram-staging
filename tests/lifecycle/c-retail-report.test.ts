/**
 * SCENARIO C, THE RETAIL REPORT (the owner's order, 10-20), with the model's lines stood in (reportStandIn.ts). The real-model run
 * on RetailReport3.pdf is the owner's and is PENDING; this proves the save path from Claude's two files to the database.
 * Path: a real PDF -> the app's extractor (pages) -> change_record upload name market_export (the model's call) -> the read job ->
 * spacesOfRead -> the buildings -> writeReportRows -> listings, buildings, his fields, the cells kept as written.
 * Property and space counts, leasing contacts, suite sizes, rents, CAM, parking, availability, incentives and source references
 * are each read back from the database. Also the regression tests of FINDINGS T-2, T-3, T-9 (production read of RetailReport3).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { customValues, newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { jsonl, read } from "./reportStandIn";

/** The report's own text, two pages: what a broker's retail availability report prints. */
const PAGES = [
  ["Peninsula Retail Availability, October 2026", "1. 633 Lorimer St, San Carlos, CA 94070  (Lorimer Commons)",
    "Suite A  3,172 SF  $4.25/SF/MO NNN  CAM $1.45/SF/MO  Available now  Hood installed", "Suite B  1,400 SF  Negotiable  Available in 30 days",
    "Parking: 600 spaces shared. Three months free rent; TI allowance $25/SF.", "Leasing: Harbor Retail Advisors, Dana Whitlock, 650-555-0101"],
  ["2. 637 Lorimer St, San Carlos, CA 94070", "Suite 100  2,050 SF  $3.75/SF/MO NNN  CAM $1.45/SF/MO  Available 2027-02-01",
    "Leasing: Harbor Retail Advisors, Dana Whitlock, 650-555-0101",
    "3. 1201 San Carlos Ave, San Carlos, CA 94070", "5,000 SF  $2.95/SF/MO Modified Gross  Parking: Call  Available now",
    "Leasing: Bayline Partners, Marco Ruiz, 650-555-0144"],
];
const BUILDINGS = [
  { ref: "b1", name: "Lorimer Commons", address: "633 Lorimer St", city: "San Carlos", state: "CA", postcode: "94070" },
  { ref: "b2", address: "637 Lorimer St", city: "San Carlos", state: "CA", postcode: "94070" },
  { ref: "b3", address: "1201 San Carlos Ave", city: "San Carlos", state: "CA", postcode: "94070" },
];
const FIELDS = [
  { key: "hoodInstalled", label: "Hood installed", type: "boolean" },
  { key: "freeRentMonths", label: "Free rent", type: "number", unit: "months" },
  { key: "tiAllowancePerSf", label: "TI allowance per SF", type: "money", unit: "usd_per_sf" },
  { key: "availableInDays", label: "Available in days", type: "integer", unit: "days" },
];
const harbor = { leasingCompany: "Harbor Retail Advisors", contact: "Dana Whitlock", contactPhone: "650-555-0101" };
/** Claude's spaces.jsonl for the report, one line per space, in our column names (reportSpaces.ts spacesInstruction). */
const SPACES = [
  { listing: "1", page: 1, pages: [1], address: "633 Lorimer St", city: "San Carlos", postcode: "94070", building: "b1", space: "Suite A", sfMin: 3172, sfMax: 3172,
    rentMin: 4.25, rentMax: 4.25, rentPrinted: "$4.25/SF/MO NNN", leaseStructure: "NNN", basis: "NNN", opex: 1.45, availability: "Available now", availableOn: "now",
    parking: 600, ...harbor, custom: { hoodInstalled: true, freeRentMonths: 3, tiAllowancePerSf: 25 } },
  { listing: "1", page: 1, pages: [1], address: "633 Lorimer St", city: "San Carlos", postcode: "94070", building: "b1", space: "Suite B", sfMin: 1400, sfMax: 1400,
    rentPrinted: "Negotiable", availability: "Available in 30 days", parking: 600, ...harbor, custom: { freeRentMonths: 3, tiAllowancePerSf: 25, availableInDays: 30 } },
  { listing: "2", page: 2, pages: [2], address: "637 Lorimer St", city: "San Carlos", postcode: "94070", building: "b2", space: "Suite 100", sfMin: 2050, sfMax: 2050,
    rentMin: 3.75, rentMax: 3.75, rentPrinted: "$3.75/SF/MO NNN", leaseStructure: "NNN", basis: "NNN", opex: 1.45, availability: "Available 2027-02-01", availableOn: "2027-02-01", ...harbor },
  { listing: "3", page: 2, pages: [2], address: "1201 San Carlos Ave", city: "San Carlos", postcode: "94070", building: "b3", sfMin: 5000, sfMax: 5000,
    rentMin: 2.95, rentMax: 2.95, rentPrinted: "$2.95/SF/MO Modified Gross", leaseStructure: "Modified Gross", basis: "Modified Gross", parking: "Call",
    availability: "Available now", availableOn: "now", leasingCompany: "Bayline Partners", contact: "Marco Ruiz", contactPhone: "650-555-0144" },
];
const ABOUT = { report: "listings", listings: 3, spaces: 4, sale: false, buildings: BUILDINGS, fields: FIELDS, unsure: [] };

let bizId = 0;
let docId = 0;
type Job = { id: number; status: string; result: Record<string, unknown> | null; error: string | null };
let job: Job;
let ms = 0;
type L = Record<string, unknown> & { id: number; address: string; space: string | null };
let byKey: Map<string, L>;

async function readJobDone(after = 0): Promise<Job> {
  return until("the report read's job", () => rows<Job>(`select id, status, result, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and id > $2 order by id desc limit 1`, [bizId, after]),
    (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000).then((r) => r[0]);
}
const listingsNow = () => rows<L>(`select *, "availableBy"::text as "availableBy" from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId]);

describe("C: the retail report, read by the stand-in lines and saved by the app", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("c"));
    const up = await upload(bizId, "RetailReport-Oct.pdf", await pdf(PAGES), "application/pdf");
    docId = up.id;
    expect(up.text).toMatch(/-- 1 of 2 --/);
    read.queue.push({ spaces: jsonl(SPACES), about: JSON.stringify(ABOUT), program: "# the stand-in's program for C" });
    const t0 = Date.now();
    const named = await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "Here's the new retail report");
    expect(named.text).toMatch(/named market_export/);
    job = await readJobDone();
    ms = Date.now() - t0;
    byKey = new Map((await listingsNow()).map((l) => [`${l.address}|${l.space ?? ""}`, l]));
  });

  it("C0 the read finished; its result counts 3 listings and 4 spaces, all new; stage times kept", () => {
    expect(job.status, job.error ?? "").toBe("done");
    const r = job.result ?? {};
    expect({ listings: r.listings, spaces: r.spaces, spacesRead: r.spacesRead, listingsMade: r.listingsMade, listingsUpdated: r.listingsUpdated })
      .toEqual({ listings: 3, spaces: 4, spacesRead: 4, listingsMade: 4, listingsUpdated: 0 });
    // The upload pipeline's phases (uploadV2/job.ts), each timed.
    expect(Object.keys((r.stagesMs ?? {}) as object)).toEqual(expect.arrayContaining(["text", "parser", "fixRounds", "fallback", "save", "total"]));
    expect(r.pipeline).toBe("upload_v2");
    console.log(`[C timing] naming to finished read ${ms} ms; stages ${JSON.stringify(r.stagesMs)} (the model's own time is the owner's real run)`);
    expect(read.refused, "no other model call was made").toEqual([]);
  });

  it("C1 four spaces stored, one row each, each from this report with its page and listing number", async () => {
    expect([...byKey.keys()].sort()).toEqual(["1201 San Carlos Ave|", "633 Lorimer St|Suite A", "633 Lorimer St|Suite B", "637 Lorimer St|Suite 100"]);
    for (const l of byKey.values()) {
      expect(Number(l.lastDocumentId)).toBe(docId);
      expect(l.reportListing).toMatch(/^[123]$/);
      expect(l.reportPage).toMatch(/^[12]$/);
    }
    expect(byKey.get("637 Lorimer St|Suite 100")!.reportPage).toBe("2");
  });

  it("C2 suite sizes, rents per SF per month with basis, CAM, parking, availability: each typed on its own space", async () => {
    const a = byKey.get("633 Lorimer St|Suite A")!, b = byKey.get("633 Lorimer St|Suite B")!, c = byKey.get("637 Lorimer St|Suite 100")!, d = byKey.get("1201 San Carlos Ave|")!;
    const typed = (l: L) => ({ sf: Number(l.sfMin), rent: l.rentMonthMin == null ? null : Number(l.rentMonthMin), unit: l.rentUnit, basis: l.leaseBasis,
      opex: l.opexMonth == null ? null : Number(l.opexMonth), parking: l.parkingSpaces == null ? null : Number(l.parkingSpaces), availableBy: l.availableBy == null ? null : String(l.availableBy).slice(0, 10) });
    expect(typed(a)).toMatchObject({ sf: 3172, rent: 4.25, unit: "month", basis: "NNN", opex: 1.45, parking: 600 });
    // "Negotiable": no rent, never a neighbour's (633 Suite A's 4.25).
    expect(typed(b)).toMatchObject({ sf: 1400, rent: null, parking: 600 });
    expect(typed(c)).toMatchObject({ sf: 2050, rent: 3.75, unit: "month", basis: "NNN", opex: 1.45, availableBy: "2027-02-01" });
    expect(typed(d)).toMatchObject({ sf: 5000, rent: 2.95, basis: "Modified Gross", opex: null });
  });

  it("C3 leasing contacts on every space of their listing", async () => {
    for (const k of ["633 Lorimer St|Suite A", "633 Lorimer St|Suite B", "637 Lorimer St|Suite 100"]) {
      expect(byKey.get(k)).toMatchObject({ leasingCompany: "Harbor Retail Advisors", contact: "Dana Whitlock", contactPhone: "650-555-0101" });
    }
    expect(byKey.get("1201 San Carlos Ave|")).toMatchObject({ leasingCompany: "Bayline Partners", contact: "Marco Ruiz", contactPhone: "650-555-0144" });
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8, 12): his fields made from a report's columns (fieldsForColumns, customValueOf); a fact no fixed column holds is an extra now, typed by its entry, and no custom field is made. The upload pipeline's own test: u-test1-extras.test.ts (three unknown extras keys)
  it.skip("C4 incentives and the hood are his typed fields with units; unknown is no value, never false", async () => {
    const a = await customValues(bizId, "market_listing", byKey.get("633 Lorimer St|Suite A")!.id);
    expect(a.hoodInstalled?.valueBool).toBe(true);
    expect({ v: Number(a.freeRentMonths?.valueNumber), unit: a.freeRentMonths?.defUnit }).toEqual({ v: 3, unit: "months" });
    expect({ v: Number(a.tiAllowancePerSf?.valueNumber), unit: a.tiAllowancePerSf?.valueUnit ?? a.tiAllowancePerSf?.defUnit }).toEqual({ v: 25, unit: "usd_per_sf" });
    // No total a month the report does not print (N2): none worked out by our code; it is worked out when asked (calculate).
    expect(a.totalRentMonthly, "no total a month is stored that the report does not print").toBeUndefined();
    const b = await customValues(bizId, "market_listing", byKey.get("633 Lorimer St|Suite B")!.id);
    expect(Number(b.availableInDays?.valueNumber)).toBe(30);
    expect(b.hoodInstalled, "the report states no hood for Suite B: no value, not false").toBeUndefined();
    const c = await customValues(bizId, "market_listing", byKey.get("637 Lorimer St|Suite 100")!.id);
    expect(c.hoodInstalled).toBeUndefined();
    expect(c.freeRentMonths, "637's facts never take 633's incentives").toBeUndefined();
  });

  it("C5 633 and 637 Lorimer are two buildings with their own addresses; every space tied to its own by id; no building made twice (T-3)", async () => {
    const props = await rows<{ id: number; name: string | null; address: string; city: string | null }>(`select id, name, address, city from properties where "businessId" = $1 and "removedAt" is null order by id`, [bizId]);
    expect(props.map((p) => p.address).sort()).toEqual(["1201 San Carlos Ave", "633 Lorimer St", "637 Lorimer St"]);
    const idOf = new Map(props.map((p) => [p.address, p.id]));
    expect(Number(byKey.get("633 Lorimer St|Suite A")!.propertyId)).toBe(idOf.get("633 Lorimer St"));
    expect(Number(byKey.get("633 Lorimer St|Suite B")!.propertyId)).toBe(idOf.get("633 Lorimer St"));
    expect(Number(byKey.get("637 Lorimer St|Suite 100")!.propertyId)).toBe(idOf.get("637 Lorimer St"));
    // A building is not a suite: the building's own row holds no suite.
    for (const p of props) expect(p.address).not.toMatch(/suite/i);
    expect(props.find((p) => p.address === "633 Lorimer St")!.name).toBe("Lorimer Commons");
  });

  it("C6 a malformed figure (parking \"Call\") is no number: stored as none, its raw kept among the extras, flagged on the run (the owner, 10-22)", async () => {
    const d = byKey.get("1201 San Carlos Ave|")!;
    expect(d.parkingSpaces).toBeNull();
    const [l] = await rows<{ extras: Record<string, { value: unknown; raw: string }> }>(`select extras from listings where id = $1`, [d.id]);
    expect(l.extras.parking_spaces).toMatchObject({ value: null, raw: "Call" });
    const cells = await rows(`select id from "listingCells" where "businessId" = $1 and "listingId" = $2 and cell = 'Call'`, [bizId, d.id]);
    expect(cells.length, "no cell kept as written: the value is typed or none").toBe(0);
    const [run] = await rows<{ flags: string[] }>(`select flags from extraction_runs where business_id = $1 and doc_id = $2 order by id limit 1`, [bizId, docId]);
    expect(run.flags.some((f) => f.includes("parking_spaces") && f.includes("Call"))).toBe(true);
  });

  it("C7 (T-9) the rent as printed is kept typed, and the pages a listing is on are kept, or named; never dropped in silence", async () => {
    const a = byKey.get("633 Lorimer St|Suite A")!;
    // "$4.25/SF/MO NNN": its figure, unit and basis in their typed columns, the one place it lives (0086: no text copy).
    const [rent] = await rows<{ rentMonthMin: number; rentUnit: string; leaseStructure: string }>(`select "rentMonthMin", "rentUnit", "leaseStructure" from listings where id = $1`, [a.id]);
    expect(rent).toEqual({ rentMonthMin: 4.25, rentUnit: "month", leaseStructure: "NNN" });
    const onFile = JSON.stringify(await rows(`select l.fields, (select json_agg(c.*) from "listingCells" c where c."listingId" = l.id) cells from listings l where l.id = $1`, [a.id]));
    const named = JSON.stringify(job.result?.notTaken ?? []);
    expect(onFile.includes("\"pages\"") || named.includes("pages") || a.reportPage === "1", "pages kept or named").toBe(true);
  });

  it("C8 (T-2) the same report read again updates its four spaces: 0 new, 4 on file, no duplicate", async () => {
    read.queue.push({ spaces: jsonl(SPACES), about: JSON.stringify(ABOUT), program: "# the stand-in's program for C" });
    const out = await tool(bizId, "change_record", { kind: "market_listing", op: "reread_report", patch: { fileId: docId } }, "read the retail report again");
    const again = await readJobDone(job.id);
    expect(again.status, `${out.text}\n${again.error ?? ""}`).toBe("done");
    expect({ made: again.result?.listingsMade, updated: again.result?.listingsUpdated, back: again.result?.listingsBack }).toEqual({ made: 0, updated: 4, back: 0 });
    expect((await listingsNow()).length).toBe(4);
    const props = await rows(`select id from properties where "businessId" = $1 and "removedAt" is null`, [bizId]);
    expect(props.length, "buildings not made twice by a second read").toBe(3);
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8): a fact of ours handed under his fields (custom) mapped to its column by the old save (onFileColumns); the hand-back names opex as its own typed field. The upload pipeline's own test: c-retail-report C2 (opex 1.45 on its column)
  it.skip("C9 (T-9) opex handed under custom is kept as the opex figure or named, never silently lost", async () => {
    const { bizId: b2 } = await newBusiness("c9");
    const up = await upload(b2, "Lorimer-only.pdf", await pdf([PAGES[0]]), "application/pdf");
    const line = { ...SPACES[0], opex: undefined, custom: { hoodInstalled: true, opex: 1.45 } };
    read.queue.push({ spaces: jsonl([line]), about: JSON.stringify({ ...ABOUT, listings: 1, spaces: 1, buildings: [BUILDINGS[0]] }) });
    await tool(b2, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "another report");
    const j = await until("the read", () => rows<Job>(`select id, status, result, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [b2]), (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000).then((r) => r[0]);
    const l = await one<{ opexMonth: number | null }>(`select "opexMonth" from listings where "businessId" = $1`, [b2]);
    const named = JSON.stringify(j.result?.notTaken ?? []);
    expect(l.opexMonth != null ? Number(l.opexMonth) : named.includes("opex") ? "named" : "lost").not.toBe("lost");
    expect(l.opexMonth == null ? null : Number(l.opexMonth), `the CAM of 1.45 is a typed column of the listing; result notTaken: ${named}`).toBe(1.45);
  });

  it("C10 the next PDF's read is given the report and its text, and asked for a parser of its layout (the upload pipeline, 10-22)", async () => {
    const kept = await one<{ readCode: string | null }>(`select "readCode" from "businessDocuments" where id = $1`, [docId]);
    expect(kept.readCode, "no program is kept on the upload").toBeNull();
    const up = await upload(bizId, "RetailReport-Nov.pdf", await pdf(PAGES), "application/pdf");
    read.queue.push({ spaces: jsonl(SPACES), about: JSON.stringify(ABOUT) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the November report");
    const j = await readJobDone(job.id);
    expect(j.status, j.error ?? "").toBe("done");
    const said = read.instructions[read.instructions.length - 1];
    // The pipeline's prompt (uploadV2/prompt.ts, the owner's approval 10-22): a parser for the layout, reusable by the cache.
    expect(said).toContain("write a Python parser for this document's layout");
    expect(said).toContain("It must work on another document of the same layout");
    expect(said).toContain("THE LOOP");
    expect(said).toContain("A ROUND THAT DOES NOT IMPROVE does not end the loop");
    expect(read.given[read.given.length - 1]).toEqual(expect.arrayContaining([`upload-${up.id}.pdf`, "RetailReport-Nov.pdf.txt"]));
  });
});
