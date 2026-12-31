/**
 * NO CHECK REJECTS A WHOLE FILE (the owner, 10-22, after the golden run's warm pass: Peninsula_Retail_Pass4_133pages.pdf failed
 * at 61.5 s on "report.json: rounds.0: Unrecognized key: count_mismatches"). The hand-back below carries keys none of ours reads
 * (a round's count_mismatches, a report note, a value's confidence), a round with a key missing, and a line that is not JSON.
 * Expected: saved; every good suite stored; each key not read, each missing key and the line not read named on extraction_runs.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const w = (x: string) => ({ value: x, raw: x, page: 1 });
const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const suite = (s: string, sf: number) => ({ page: 1, property_id: w("L-1"), suite: w(s), address: w("50 Loose Ln"), city: w("San Carlos"), state: NS, zip: NS, floor: NS, space_use: NS, lease_type: NS,
  sf_min: { value: sf, unit: "sf", raw: `${sf} SF`, page: 1, confidence: 0.9 }, sf_max: { value: sf, unit: "sf", raw: `${sf} SF`, page: 1 },
  rent_min: { value: 2.5, unit: "usd_per_sf_per_month", basis: "NNN", raw: "$2.50 NNN", page: 1 }, rent_max: { value: 2.5, unit: "usd_per_sf_per_month", basis: "NNN", raw: "$2.50 NNN", page: 1 },
  availability: { value: "now", precision: "day", raw: "Now", page: 1 }, contact_name: NS, contact_company: NS, contact_phone: NS, contact_email: NS, extras: {} });
const REPORT = { pages: 1, stated_listings: 1, stated_spaces: 2, stated_properties: 1, notes: "two suites, one line garbled",
  rounds: [{ round: 1, started_at: 10, ended_at: 20, unparsed_lines: 1, pages_with_zero_rows: [], extracted_spaces: 2, extracted_properties: 1, failures: 1, count_mismatches: 0 },
    { round: 2, started_at: 20, ended_at: 30, pages_with_zero_rows: [], extracted_spaces: 2, extracted_properties: 1, failures: 1, count_mismatches: 0 }],
  flagged_pages: [] };
modelPart.sandbox = async () => ({ callMs: 40, files: [{ name: "parser.py", text: "# loose\n" },
  { name: "listings.jsonl", text: [JSON.stringify(suite("Suite 1", 1000)), "{not json at all", JSON.stringify(suite("Suite 2", 2000))].join("\n") },
  { name: "properties.jsonl", text: "" }, { name: "report.json", text: JSON.stringify(REPORT) }] });
modelPart.page = async () => { throw new Error("no page fallback in this test"); };

describe("U10: keys none of ours reads, a missing key and a line not read: the file is saved, each named", () => {
  let bizId = 0, docId = 0;
  let job: { status: string; error: string | null };
  beforeAll(async () => {
    ({ bizId } = await newBusiness("u10"));
    const up = await upload(bizId, "Loose.pdf", await pdf([["L-1 50 Loose Ln, San Carlos", "Suite 1 1,000 SF $2.50 NNN", "Suite 2 2,000 SF $2.50 NNN"]]), "application/pdf");
    docId = up.id;
    await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "the report");
    job = (await until("the read's job", () => rows<typeof job>(`select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
      (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
  }, 300_000);

  it("saves the file and both good suites", async () => {
    expect(job.status, job.error ?? "").toBe("done");
    const l = await rows<{ space: string; sfMin: number }>(`select space, "sfMin" from listings where "businessId" = $1 order by space`, [bizId]);
    expect(l).toEqual([{ space: "Suite 1", sfMin: 1000 }, { space: "Suite 2", sfMin: 2000 }]);
  });
  it("names on the run every key not read, the key missing and the line not read", async () => {
    const run = (await until("the run's checks", () => rows<{ status: string; flags: string[]; rounds: number; unparsed_lines: number | null; check_ms: number | null }>(`select status, flags, rounds, unparsed_lines, check_ms from extraction_runs where business_id = $1 and doc_id = $2`, [bizId, docId]), (r) => r.length > 0 && r[0].check_ms != null))[0];
    console.log(`[U10] flags: ${JSON.stringify(run.flags)}`);
    expect(run.status).toBe("saved");
    expect(run.rounds).toBe(2);
    // The run keeps the best round's count: round 1 counted the one garbled line. Round 2 omits the key and is named in the flags below.
    expect(run.unparsed_lines).toBe(1);
    const all = run.flags.join("\n");
    expect(all).toMatch(/report\.json round 1 carried keys not read: count_mismatches = 0/);
    expect(all).toMatch(/report\.json carried keys not read: notes = "two suites, one line garbled"/);
    expect(all).toMatch(/report\.json round 2: "unparsed_lines" is not given; taken as none/);
    expect(all).toMatch(/sf_min also carried confidence = 0\.9; not read/);
    expect(all).toMatch(/listings\.jsonl line 2 is not whole JSON; it could not be read, so nothing of it is stored/);
  });
});
