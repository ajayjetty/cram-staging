/**
 * B6 (issue #26): correcting in chat a fact that came from a file.
 *
 * The uploaded report says the hood is installed, so it is kept in listings.extras (no column of its own). The owner then
 * says in chat that it was removed. Expected: listings.extras holds false, the record of changes keeps the value before it
 * (true to false), and no second field is made for the same fact. The model's reading is stood in; made-up data only.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const w = (x: string) => ({ value: x, raw: x, page: 1 });
const SUITE = {
  page: 1, property_id: w("P1"), suite: w("Suite A"), address: w("220 Test Way"), city: w("San Carlos"), state: w("CA"), zip: w("94070"),
  space_use: w("Retail"),
  sf_min: { value: 1800, unit: "sf", raw: "1,800 SF", page: 1 }, sf_max: { value: 1800, unit: "sf", raw: "1,800 SF", page: 1 },
  availability: { value: "now", precision: "day", raw: "Available now", page: 1 },
  extras: { hoodInstalled: { value: true, unit: null, basis: null, raw: "Hood installed: yes", page: 1 } },
};
const PROPERTY = { page: 1, property_id: w("P1"), name: NS, address: w("220 Test Way"), city: w("San Carlos"), state: w("CA"), zip: w("94070"), property_type: { value: "retail", raw: "Retail", page: 1 }, extras: {} };
const REPORT = { pages: 1, stated_listings: 1, stated_spaces: 1, stated_properties: 1, rounds: [{ round: 1, started_at: 1, ended_at: 2, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 1, extracted_properties: 1, failures: 0 }], flagged_pages: [] };

describe("B6: a fact that came from an uploaded file is corrected in chat", () => {
  it("updates listings.extras, keeps the value before it on the record of changes, and makes no second field", async () => {
    const { bizId } = await newBusiness("b6");
    modelPart.sandbox = async () => ({ callMs: 10, files: [
      { name: "parser.py", text: "# b6\n" },
      { name: "listings.jsonl", text: JSON.stringify(SUITE) },
      { name: "properties.jsonl", text: JSON.stringify(PROPERTY) },
      { name: "report.json", text: JSON.stringify(REPORT) },
    ] });
    modelPart.page = async () => { throw new Error("no page fallback in B6"); };
    const up = await upload(bizId, "HoodReport.pdf", await pdf([["220 Test Way, San Carlos, CA 94070", "Suite A 1,800 SF, hood installed"]]), "application/pdf");
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "Here is the report");
    const job = (await until("the read's job", () => rows<{ status: string; error: string | null }>(
      `select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
      (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
    expect(job.status, job.error ?? "").toBe("done");

    const listing = await one<{ id: number; extras: Record<string, { value: unknown }> }>(`select id, extras from listings where "businessId" = $1 and "removedAt" is null`, [bizId]);
    expect(listing.extras.hoodInstalled?.value).toBe(true);

    const out = await tool(bizId, "change_record", { kind: "market_listing", targetId: listing.id, op: "set_field", patch: { key: "hoodInstalled", value: false, provenance: "stated" } }, "the hood was taken out");
    expect(out.text, out.text).not.toMatch(/Nothing was changed|Not kept|refused/i);

    const after = await one<{ extras: Record<string, { value: unknown }> }>(`select extras from listings where id = $1`, [listing.id]);
    expect(after.extras.hoodInstalled?.value).toBe(false);

    const lines = await rows<{ before: { extras?: Record<string, { value?: unknown }> }; after: { extras?: Record<string, { value?: unknown }> } }>(
      `select before, after from "recordChanges" where "businessId" = $1 and kind = 'market_listing' and "recordId" = $2 and patch ? 'extras' order by id`, [bizId, listing.id]);
    expect(lines.length, out.text).toBeGreaterThan(0);
    const last = lines[lines.length - 1];
    expect([last.before.extras?.hoodInstalled?.value, last.after.extras?.hoodInstalled?.value]).toEqual([true, false]);

    const defs = await rows(`select key from "entityAttributeDefs" where "businessId" = $1 and entity = 'market_listing' and key = 'hoodInstalled' and "retiredAt" is null`, [bizId]);
    expect(defs, "no second field is made for the same fact").toHaveLength(0);
    const custom = await rows(`select v.id from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where v."businessId" = $1 and d.key = 'hoodInstalled'`, [bizId]);
    expect(custom).toHaveLength(0);
  });
});
