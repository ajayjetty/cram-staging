/**
 * THE PER-PAGE FALLBACK (the owner's decision 6 and change 4, 10-22), the model's part stood in: the parser's report flags page 2;
 * page 2 is read again on its own, given the property context already found (its ID, address, contact); its rows replace the
 * parser's rows of page 2 and are marked as from the fallback; the run names the page. A fallback page that gives no line fails
 * the job with its page, and nothing of the document is stored.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const w = (x: string, page: number) => ({ value: x, raw: x, page });
const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const suite = (s: string, page: number, sf: number) => ({ page, property_id: w("FB-1", page), suite: w(s, page), address: w("12 Fallback Rd", page), city: w("Belmont", page), state: NS, zip: NS, floor: NS, space_use: NS, lease_type: NS,
  sf_min: { value: sf, unit: "sf", raw: `${sf} SF`, page }, sf_max: { value: sf, unit: "sf", raw: `${sf} SF`, page }, rent_min: { ...NS }, rent_max: { ...NS }, availability: { ...NS, precision: null },
  contact_name: w("Lee Park", page), contact_company: NS, contact_phone: NS, contact_email: NS, extras: {} });
const PROPERTY = { page: 1, property_id: w("FB-1", 1), name: NS, address: w("12 Fallback Rd", 1), city: w("Belmont", 1), state: NS, zip: NS, property_type: NS, building_sf: NS, year_built: NS,
  contact_name: w("Lee Park", 1), contact_company: NS, contact_phone: NS, contact_email: NS, extras: {} };
const report = (flagged: number[]) => ({ pages: 2, stated_listings: 1, stated_spaces: 3, stated_properties: 1, rounds: [
  { round: 1, started_at: 100, ended_at: 110, unparsed_lines: 4, pages_with_zero_rows: [], extracted_spaces: 2, extracted_properties: 1, failures: 5 },
  { round: 2, started_at: 110, ended_at: 125, unparsed_lines: 4, pages_with_zero_rows: [], extracted_spaces: 2, extracted_properties: 1, failures: 5 }], flagged_pages: flagged });
let pageAnswer = "";
const pagePrompts: string[] = [];
modelPart.sandbox = async () => ({ callMs: 30_000, files: [{ name: "parser.py", text: "# fb\n" }, { name: "listings.jsonl", text: [suite("Suite 1", 1, 900), suite("Suite 2 (misread)", 2, 1)].map((x) => JSON.stringify(x)).join("\n") },
  { name: "properties.jsonl", text: JSON.stringify(PROPERTY) }, { name: "report.json", text: JSON.stringify(report([2])) }] });
modelPart.page = async ({ instruction }) => { pagePrompts.push(instruction); return pageAnswer; };

async function readOnce(label: string) {
  const { bizId } = await newBusiness(label);
  const up = await upload(bizId, `${label}.pdf`, await pdf([["FB-1 12 Fallback Rd, Belmont", "Suite 1 900 SF"], ["Suite 2 1,450 SF", "Suite 3 2,000 SF"]]), "application/pdf");
  await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "Here is the report");
  const job = (await until("the read's job", () => rows<{ status: string; error: string | null }>(`select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
    (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
  return { bizId, docId: up.id, job };
}

describe("U9: the per-page fallback", () => {
  it("reads page 2 again with the property context, its rows replacing the parser's, marked", async () => {
    pageAnswer = [{ kind: "suite", ...suite("Suite 2", 2, 1450) }, { kind: "suite", ...suite("Suite 3", 2, 2000) }].map((x) => JSON.stringify(x)).join("\n");
    const { bizId, docId, job } = await readOnce("u9a");
    expect(job.status, job.error ?? "").toBe("done");
    expect(pagePrompts[0]).toMatch(/Page 2 of/);
    expect(pagePrompts[0]).toMatch(/property FB-1 at 12 Fallback Rd, contact Lee Park/);
    const h = await rows<{ space: string; sfMin: number; fromFallback: boolean | null }>(`select space, "sfMin", "fromFallback" from "listingHistory" where "businessId" = $1 and "documentId" = $2 order by space`, [bizId, docId]);
    expect(h).toEqual([{ space: "Suite 1", sfMin: 900, fromFallback: false }, { space: "Suite 2", sfMin: 1450, fromFallback: true }, { space: "Suite 3", sfMin: 2000, fromFallback: true }]);
    const run = await until("the run", () => rows<{ fallback_pages: number[]; rounds: number; fix_rounds_ms: number[]; parser_ms: number; flags: string[]; check_ms: number | null }>(`select fallback_pages, rounds, fix_rounds_ms, parser_ms, flags, check_ms from extraction_runs where business_id = $1 and doc_id = $2`, [bizId, docId]), (x) => x.length > 0 && x[0].check_ms != null);
    expect(run[0].fallback_pages).toEqual([2]);
    expect(run[0].rounds).toBe(2);
    // The second round did not reduce the failures (the progress rule stopped the loop): its time is a fix round's.
    expect(run[0].fix_rounds_ms).toEqual([15000]);
    expect(run[0].parser_ms).toBe(15000);
    expect(run[0].flags.some((f) => f.includes("page 2 read one at a time"))).toBe(true);
  });
  it("a fallback page that gives no line keeps the parser's rows of that page, flagged; no check refuses the file (the owner, 10-22)", async () => {
    pageAnswer = "I could not read this page.";
    const { bizId, docId, job } = await readOnce("u9b");
    expect(job.status, job.error ?? "").toBe("done");
    const h = await rows<{ space: string; fromFallback: boolean | null }>(`select space, "fromFallback" from "listingHistory" where "businessId" = $1 and "documentId" = $2 order by space`, [bizId, docId]);
    expect(h).toEqual([{ space: "Suite 1", fromFallback: false }, { space: "Suite 2 (misread)", fromFallback: false }]);
    const run = await until("the run", () => rows<{ flags: string[]; check_ms: number | null }>(`select flags, check_ms from extraction_runs where business_id = $1 and doc_id = $2`, [bizId, docId]), (x) => x.length > 0 && x[0].check_ms != null);
    expect(run[0].flags.some((f) => f.includes("page 2") && f.includes("the parser's rows of page 2 are kept"))).toBe(true);
  });
});
