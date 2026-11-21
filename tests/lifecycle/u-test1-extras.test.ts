/**
 * TEST 1 OF THE OWNER'S ADDITIONS (10-22): one listing with three extras keys no field names and one value not of its type (the
 * rent "Call"), through the upload pipeline's job on a laptop database. Expected: saved; the 3 extras present, typed by their entry;
 * the rent none with its raw "Call" and a flag; 0 rows in the custom-field tables; 0 refusals. The model's part stood in.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const w = (x: string) => ({ value: x, raw: x, page: 1 });
const SUITE = {
  page: 1, property_id: w("T1-001"), suite: w("Suite 120"), address: w("410 Test Way"), city: w("San Carlos"), state: w("CA"), zip: w("94070"),
  floor: NS, space_use: w("Retail"), lease_type: w("Direct"),
  sf_min: { value: 1850, unit: "sf", raw: "1,850 SF", page: 1 }, sf_max: { value: 1850, unit: "sf", raw: "1,850 SF", page: 1 },
  // The bad typed value: Claude's parser put the printed word where a figure goes.
  rent_min: { value: "Call", unit: null, basis: "NNN", raw: "Call", page: 1 }, rent_max: { value: "Call", unit: null, basis: "NNN", raw: "Call", page: 1 },
  availability: { value: "now", precision: "day", raw: "Available now", page: 1 },
  contact_name: w("Riley Moss"), contact_company: w("Testbed Realty"), contact_phone: w("(650) 555-0199"), contact_email: { value: "riley@testbed.example", raw: "riley@testbed.example", page: 1 },
  extras: {
    hvac: { value: 7.5, unit: "tons", basis: null, raw: "7.5 tons HVAC", page: 1 },
    grease_interceptor: { value: true, unit: null, basis: null, raw: "Grease interceptor: yes", page: 1 },
    patio_area: { value: 400, unit: "sf", basis: null, raw: "400 SF patio", page: 1 },
  },
};
const PROPERTY = { page: 1, property_id: w("T1-001"), name: NS, address: w("410 Test Way"), city: w("San Carlos"), state: w("CA"), zip: w("94070"),
  property_type: { value: "retail", raw: "Retail", page: 1 }, building_sf: { value: 9200, unit: "sf", raw: "9,200 SF", page: 1 }, year_built: { value: 1988, raw: "1988", page: 1 },
  contact_name: w("Riley Moss"), contact_company: w("Testbed Realty"), contact_phone: w("(650) 555-0199"), contact_email: { value: "riley@testbed.example", raw: "riley@testbed.example", page: 1 }, extras: {} };
const REPORT = { pages: 1, stated_listings: 1, stated_spaces: 1, stated_properties: 1, rounds: [{ round: 1, started_at: 1, ended_at: 2, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 1, extracted_properties: 1, failures: 0 }], flagged_pages: [] };

modelPart.sandbox = async () => ({ callMs: 10, files: [{ name: "parser.py", text: "# test 1\n" }, { name: "listings.jsonl", text: JSON.stringify(SUITE) }, { name: "properties.jsonl", text: JSON.stringify(PROPERTY) }, { name: "report.json", text: JSON.stringify(REPORT) }] });
modelPart.page = async () => { throw new Error("no page fallback in test 1"); };

describe("TEST 1: three unknown extras keys and a rent of \"Call\"", () => {
  let bizId = 0, docId = 0;
  let job: { status: string; error: string | null; result: Record<string, unknown> | null };
  beforeAll(async () => {
    ({ bizId } = await newBusiness("t1"));
    const up = await upload(bizId, "Test1.pdf", await pdf([["T1-001  410 Test Way, San Carlos, CA 94070", "Suite 120  1,850 SF  Call  NNN  Available now", "7.5 tons HVAC; Grease interceptor: yes; 400 SF patio", "Riley Moss, Testbed Realty, (650) 555-0199, riley@testbed.example"]]), "application/pdf");
    docId = up.id;
    await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "Here is the report");
    job = (await until("the read's job", () => rows<typeof job>(`select status, error, result from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
      (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
  }, 300_000);

  it("is saved, with no refusal", () => {
    expect(job.status, job.error ?? "").toBe("done");
    expect(job.result?.notStored).toBeUndefined();
  });
  it("keeps the 3 extras, typed by their entries, on the suite and its observation", async () => {
    for (const t of ["listings", "\"listingHistory\""]) {
      const r = await one<{ extras: Record<string, { value: unknown; unit: string | null; raw: string }> }>(`select extras from ${t} where "businessId" = $1`, [bizId]);
      expect(Object.keys(r.extras).sort()).toEqual(["grease_interceptor", "hvac", "patio_area"]);
      expect(r.extras.hvac).toMatchObject({ value: 7.5, unit: "tons", raw: "7.5 tons HVAC" });
      expect(r.extras.grease_interceptor.value).toBe(true);
      expect(r.extras.patio_area).toMatchObject({ value: 400, unit: "sf" });
    }
  });
  it("stores the rent as none with its raw \"Call\", flagged", async () => {
    const r = await one<Record<string, unknown>>(`select "rentMin", "rentMax", "rentMonthMin", "rentRaw", "leaseBasis", pipeline from listings where "businessId" = $1`, [bizId]);
    expect(r).toMatchObject({ rentMin: null, rentMax: null, rentMonthMin: null, rentRaw: "Call", leaseBasis: "NNN", pipeline: "upload_v2" });
    const run = await until("the run's checks", () => rows<{ flags: string[] | null; check_ms: number | null }>(`select flags, check_ms from extraction_runs where business_id = $1 and doc_id = $2`, [bizId, docId]), (x) => x.length > 0 && x[0].check_ms != null);
    const flags = run[0].flags ?? [];
    console.log(`[TEST 1] flags: ${JSON.stringify(flags)}`);
    expect(flags.some((f) => f.includes("rent_min") && f.includes("\"Call\""))).toBe(true);
  });
  it("writes nothing to the custom-field tables", async () => {
    const d = await one<{ n: number }>(`select count(*)::int n from "entityAttributeDefs" where "businessId" = $1`, [bizId]);
    const v = await one<{ n: number }>(`select count(*)::int n from "entityAttributeValues" where "businessId" = $1`, [bizId]);
    console.log(`[TEST 1] custom-field rows: defs ${d.n}, values ${v.n}`);
    expect(d.n + v.n).toBe(0);
  });
});
