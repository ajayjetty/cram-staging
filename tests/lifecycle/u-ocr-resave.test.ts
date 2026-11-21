/**
 * THE UPLOAD PIPELINE'S PHASE 8 AND ITS KEPT HAND-BACK (10-22), the model's part stood in:
 *  - a PDF with no text layer: its pages OCR'd first in the read (pages.jsonl), kept in source_pages as "ocr", the run's text
 *    method "ocr", the read flagged as lower accuracy, no layout cached for it; then the same save;
 *  - the hand-back kept with the upload (uploadReadings, format jsonl), and the document saved again from it with no model call.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const w = (x: string, page = 1) => ({ value: x, raw: x, page });
const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const suite = (s: string, sf: number, rent: number) => ({ page: 2, property_id: w("OCR-1", 2), suite: w(s, 2), address: w("77 Scan Ave", 2), city: w("San Mateo", 2), state: w("CA", 2), zip: w("94401", 2),
  floor: NS, space_use: NS, lease_type: NS, sf_min: { value: sf, unit: "sf", raw: `${sf} SF`, page: 2 }, sf_max: { value: sf, unit: "sf", raw: `${sf} SF`, page: 2 },
  rent_min: { value: rent, unit: "usd_per_sf_per_month", basis: "NNN", raw: `$${rent}/SF/MO NNN`, page: 2 }, rent_max: { value: rent, unit: "usd_per_sf_per_month", basis: "NNN", raw: `$${rent}/SF/MO NNN`, page: 2 },
  availability: { value: "2027-01-01", precision: "quarter", raw: "Q1 2027", page: 2 }, contact_name: w("Sam Ortiz", 2), contact_company: NS, contact_phone: NS, contact_email: NS, extras: {} });
const PROPERTY = { page: 2, property_id: w("OCR-1", 2), name: NS, address: w("77 Scan Ave", 2), city: w("San Mateo", 2), state: w("CA", 2), zip: w("94401", 2), property_type: NS, building_sf: NS, year_built: NS,
  contact_name: w("Sam Ortiz", 2), contact_company: NS, contact_phone: NS, contact_email: NS, extras: {} };
const REPORT = { pages: 2, stated_listings: 1, stated_spaces: 2, stated_properties: 1, rounds: [{ round: 1, started_at: 1, ended_at: 2, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 2, extracted_properties: 1, failures: 0 }], flagged_pages: [] };
const given: Array<{ instruction: string }> = [];
modelPart.sandbox = async ({ instruction }) => {
  given.push({ instruction });
  return { callMs: 5, files: [{ name: "parser.py", text: "# ocr\n" }, { name: "listings.jsonl", text: [suite("Suite A", 1200, 3.1), suite("Suite B", 2400, 2.9)].map((x) => JSON.stringify(x)).join("\n") },
    { name: "properties.jsonl", text: JSON.stringify(PROPERTY) }, { name: "report.json", text: JSON.stringify(REPORT) },
    { name: "pages.jsonl", text: [{ page: 1, text: "SCANNED AVAILABILITY REPORT" }, { page: 2, text: "77 Scan Ave, San Mateo CA 94401\nSuite A 1,200 SF $3.10/SF/MO NNN Q1 2027\nSuite B 2,400 SF $2.90/SF/MO NNN Q1 2027" }].map((x) => JSON.stringify(x)).join("\n") }] };
};
modelPart.page = async () => { throw new Error("no page fallback in this test"); };

/** A two-page PDF with no text on it: a scan, as far as a text layer goes. */
async function scanPdf(): Promise<Buffer> {
  const { PDFDocument, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) { const p = doc.addPage([612, 792]); p.drawRectangle({ x: 40, y: 600, width: 500, height: 120, color: rgb(0.2, 0.2, 0.2) }); }
  return Buffer.from(await doc.save());
}

describe("U8: a scan OCR'd first, then the same pipeline; the hand-back kept and saved again for free", () => {
  let bizId = 0, docId = 0;
  let job: { status: string; error: string | null };
  beforeAll(async () => {
    ({ bizId } = await newBusiness("u8"));
    const up = await upload(bizId, "Scanned_Report.pdf", await scanPdf(), "application/pdf");
    docId = up.id;
    await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "Here is the scan");
    job = (await until("the read's job", () => rows<typeof job>(`select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
      (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
  }, 300_000);

  it("is told to OCR first, and saves both suites", async () => {
    expect(job.status, job.error ?? "").toBe("done");
    expect(given[0].instruction).toMatch(/THE DOCUMENT HAS NO TEXT LAYER/);
    expect(given[0].instruction).toMatch(/pages\.jsonl/);
    const n = await one<{ n: number }>(`select count(*)::int n from listings where "businessId" = $1 and pipeline = 'upload_v2'`, [bizId]);
    expect(n.n).toBe(2);
    const q = await one<{ availableBy: string; availablePrecision: string }>(`select "availableBy"::text as "availableBy", "availablePrecision" from listings where "businessId" = $1 and space = 'Suite A'`, [bizId]);
    expect(q).toEqual({ availableBy: "2027-01-01", availablePrecision: "quarter" });
  });
  it("keeps the OCR text as each page's, marks the run ocr and lower accuracy, and caches no layout for it", async () => {
    const p = await rows<{ page_no: number; method: string; text: string }>(`select page_no, method, text from source_pages where business_id = $1 and doc_id = $2 order by page_no`, [bizId, docId]);
    expect(p.map((x) => x.method)).toEqual(["ocr", "ocr"]);
    expect(p[1].text).toMatch(/Suite B/);
    const run = await until("the run's checks", () => rows<{ text_method: string; flags: string[]; fingerprint: string | null; check_ms: number | null }>(`select text_method, flags, fingerprint, check_ms from extraction_runs where business_id = $1 and doc_id = $2`, [bizId, docId]), (x) => x.length > 0 && x[0].check_ms != null);
    expect(run[0].text_method).toBe("ocr");
    expect(run[0].fingerprint).toBeNull();
    expect(run[0].flags.some((f) => f.includes("read by OCR"))).toBe(true);
  });
  it("keeps the hand-back with the upload and saves it again with no model call", async () => {
    const kept = await one<{ format: string; spaces: number }>(`select format, spaces from "uploadReadings" where "businessId" = $1 and "uploadId" = $2`, [bizId, docId]);
    expect(kept).toEqual({ format: "jsonl", spaces: 2 });
    const calls = given.length;
    const { withBusinessScope } = await import("../../server/tenant");
    const again = await withBusinessScope(bizId, async () => (await import("../../server/verticals/realestate/uploadV2/keep")).resaveV2(bizId, docId));
    expect(again).toEqual({ suitesStored: 2, propertiesStored: 1 });
    expect(given.length).toBe(calls);
    const n = await one<{ n: number }>(`select count(*)::int n from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null`, [bizId, docId]);
    expect(n.n).toBe(2);
  });
});
