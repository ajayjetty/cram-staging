/**
 * Units on upload (issue #26, was "the save stores them in the field's unit" in t-gap3-units).
 *
 * The reading step hands sizes in square feet and heights in feet, and the save stores them in their columns as given; a
 * rent per year is stored per month. A height given in metres is never stored as if it were feet, and its printed words are
 * kept. The model's reading is stood in; made-up data only.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const w = (x: string) => ({ value: x, raw: x, page: 1 });
const SUITE_A = {
  page: 1, property_id: w("P1"), suite: w("Suite A"), address: w("310 Test Rd"), city: w("Hayward"), state: w("CA"), zip: w("94545"),
  space_use: w("Warehouse"), sf_min: { value: 2000, unit: "sf", raw: "2,000 SF", page: 1 }, sf_max: { value: 2000, unit: "sf", raw: "2,000 SF", page: 1 },
  rent_min: { value: 36, unit: "usd_per_sf_per_year", basis: "NNN", raw: "$36.00/SF/YR NNN", page: 1 },
  rent_max: { value: 36, unit: "usd_per_sf_per_year", basis: "NNN", raw: "$36.00/SF/YR NNN", page: 1 },
  clear_height: { value: 18, unit: "ft", raw: "18 ft", page: 1 },
  availability: { value: "now", precision: "day", raw: "Available now", page: 1 },
  extras: {},
};
const SUITE_B = {
  page: 1, property_id: w("P1"), suite: w("Suite B"), address: w("310 Test Rd"), city: w("Hayward"), state: w("CA"), zip: w("94545"),
  space_use: w("Warehouse"), sf_min: { value: 1000, unit: "sf", raw: "1,000 SF", page: 1 }, sf_max: { value: 1000, unit: "sf", raw: "1,000 SF", page: 1 },
  clear_height: { value: 7.3, unit: "m", raw: "7.3 m", page: 1 },
  availability: { value: "now", precision: "day", raw: "Available now", page: 1 },
  extras: {},
};
const PROPERTY = { page: 1, property_id: w("P1"), name: NS, address: w("310 Test Rd"), city: w("Hayward"), state: w("CA"), zip: w("94545"), property_type: { value: "warehouse", raw: "Warehouse", page: 1 }, extras: {} };
const REPORT = { pages: 1, stated_listings: 2, stated_spaces: 2, stated_properties: 1, rounds: [{ round: 1, started_at: 1, ended_at: 2, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 2, extracted_properties: 1, failures: 0 }], flagged_pages: [] };

describe("units on upload (issue #26)", () => {
  it("stores sq ft and ft as given, a yearly rent per month, and never stores metres as feet", async () => {
    const { bizId } = await newBusiness("g3u");
    modelPart.sandbox = async () => ({ callMs: 10, files: [
      { name: "parser.py", text: "# units\n" },
      { name: "listings.jsonl", text: [SUITE_A, SUITE_B].map((s) => JSON.stringify(s)).join("\n") },
      { name: "properties.jsonl", text: JSON.stringify(PROPERTY) },
      { name: "report.json", text: JSON.stringify(REPORT) },
    ] });
    modelPart.page = async () => { throw new Error("no page fallback in units test"); };
    const up = await upload(bizId, "HaywardUnits.pdf", await pdf([["310 Test Rd, Hayward, CA 94545", "Suite A 2,000 SF $36.00/SF/YR NNN 18 ft clear; Suite B 1,000 SF 7.3 m clear"]]), "application/pdf");
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the report");
    const job = (await until("the read's job", () => rows<{ status: string; error: string | null }>(
      `select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
      (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
    expect(job.status, job.error ?? "").toBe("done");

    const stored = await rows<{ space: string; sfMin: number | null; clearHeightFt: number | null; rentMonthMin: number | null; rentQuoteUnit: string | null; rentRaw: string | null; extras: Record<string, { value: unknown; raw?: string }> | null }>(
      `select space, "sfMin", "clearHeightFt", "rentMonthMin", "rentQuoteUnit", "rentRaw", extras from listings where "businessId" = $1 and "removedAt" is null order by space`, [bizId]);
    expect(stored.map((r) => r.space)).toEqual(["Suite A", "Suite B"]);
    const a = stored[0], b = stored[1];
    expect(Number(a.sfMin), "a size in sf is stored as given").toBe(2000);
    expect(Number(a.clearHeightFt), "a height in ft is stored as given").toBe(18);
    expect(Number(a.rentMonthMin), "a rent per year is stored per month ($36/SF/yr is $3/SF/mo)").toBe(3);
    expect(a.rentQuoteUnit).toBe("usd_per_sf_per_year");
    expect(a.rentRaw).toBe("$36.00/SF/YR NNN");

    expect(b.clearHeightFt, "a height given in metres is never stored as feet").toBeNull();
    const raw = b.extras?.clear_height;
    expect(raw?.raw, "its printed words are kept").toBe("7.3 m");
    expect(raw?.value).toBeNull();
  });
});
