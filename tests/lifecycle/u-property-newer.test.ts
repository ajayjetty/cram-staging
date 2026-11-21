/**
 * THE NEWER REPORT WINS, FOR A SUITE AND ITS BUILDING (the owner's decision, 10-22). 841 Lorimer Street, Redwood City, is PR-26058 in
 * Realistic 2026 and PR4-30044 in Peninsula Pass 4; in the cold golden run the building carried PR4-30044 though Realistic was the
 * newer upload, because its save ended last.
 *  - two reports saved in either order: one building and one suite, their current values from the newer (its own date, else its
 *    upload time); the older only adds its reading;
 *  - a value he stated in chat (the suite's parking) or edited by hand (the building's year built) survives a newer report, which
 *    adds its reading and a flag;
 *  - a report's own date beats a later upload time.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { answerHeld, newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const w = (x: string) => ({ value: x, raw: x, page: 1 });
const n = (x: number, unit: string | null = null) => ({ value: x, unit, raw: String(x), page: 1 });
const ADDRESS = "841 Lorimer Street";
type Doc = ReturnType<typeof doc>;
/** One report of the building: its property ID, its year built, its zoning, and Suite 5's rent, parking and availability. */
const doc = (pid: string, year: number, rent: number, parking: number, zoning: string, reportDate: string | null = null, more: Record<string, unknown> = {}) => ({
  property: { page: 1, property_id: w(pid), name: NS, address: w(ADDRESS), city: w("Redwood City"), state: w("CA"), zip: NS, property_type: NS, building_sf: NS, year_built: n(year),
    contact_name: NS, contact_company: NS, contact_phone: NS, contact_email: NS, extras: { zoning: { value: zoning, unit: null, basis: null, raw: zoning, page: 1 }, ...more } },
  suite: { page: 1, property_id: w(pid), suite: w("Suite 5"), address: w(ADDRESS), city: w("Redwood City"), state: NS, zip: NS, floor: NS, space_use: NS, lease_type: NS,
    sf_min: n(1500, "sf"), sf_max: n(1500, "sf"), rent_min: { value: rent, unit: "usd_per_sf_per_month", basis: "NNN", raw: `$${rent}/SF/MO NNN`, page: 1 }, rent_max: { value: rent, unit: "usd_per_sf_per_month", basis: "NNN", raw: `$${rent}/SF/MO NNN`, page: 1 },
    parking_spaces: n(parking), availability: { ...NS, precision: null }, contact_name: NS, contact_company: NS, contact_phone: NS, contact_email: NS, extras: {} },
  report: { pages: 1, report_date: reportDate, stated_listings: 1, stated_spaces: 1, stated_properties: 1, rounds: [{ round: 1, started_at: 1, ended_at: 2, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 1, extracted_properties: 1, failures: 0 }], flagged_pages: [] },
});
const PASS4 = doc("PR4-30044", 1971, 3.1, 40, "Commercial", null, { ev_charging_stalls: { value: 1, unit: null, basis: null, raw: "1", page: 1 } });
const REALISTIC = doc("PR-26058", 1972, 3.4, 50, "Commercial Retail");
const OLDER_AT = "2026-10-21T22:36:00Z", NEWER_AT = "2026-10-22T09:00:00Z";

const handBack = new Map<number, Doc>();
modelPart.sandbox = async ({ docId }) => {
  const d = handBack.get(docId)!;
  return { callMs: 5, files: [{ name: "parser.py", text: `# ${docId}\n` }, { name: "listings.jsonl", text: JSON.stringify(d.suite) }, { name: "properties.jsonl", text: JSON.stringify(d.property) }, { name: "report.json", text: JSON.stringify(d.report) }] };
};
modelPart.page = async () => { throw new Error("no page fallback in this test"); };

async function readOne(bizId: number, name: string, d: Doc, uploadedAt: string): Promise<number> {
  const up = await upload(bizId, name, await pdf([[`${name} ${ADDRESS}, Redwood City`]]), "application/pdf");
  await rows(`update "businessDocuments" set "createdAt" = $1 where id = $2`, [uploadedAt, up.id]);
  handBack.set(up.id, d);
  const before = (await rows<{ m: number | null }>(`select max(id) m from jobs where "businessId" = $1`, [bizId]))[0]?.m ?? 0;
  await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, `here is ${name}`);
  const job = (await until(`the read of ${name}`, () => rows<{ status: string; error: string | null }>(`select status, error from jobs where "businessId" = $1 and kind = 'document' and id > $2 and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId, before]),
    (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
  expect(job.status, job.error ?? "").toBe("done");
  return up.id;
}
type B = { n: number; id: number; sourcePropertyId: string; sourceDocumentId: number; yearBuilt: number; extras: Record<string, { value: unknown }> };
const building = (bizId: number) => one<B>(`select count(*) over ()::int n, id, "sourcePropertyId", "sourceDocumentId", "yearBuilt", extras from properties where "businessId" = $1 and "removedAt" is null`, [bizId]);
type S = { n: number; id: number; rentMonthMin: number; parkingSpaces: number; lastDocumentId: number };
const suite = (bizId: number) => one<S>(`select count(*) over ()::int n, id, "rentMonthMin", "parkingSpaces", "lastDocumentId" from listings where "businessId" = $1 and "removedAt" is null`, [bizId]);
const flagsOf = async (bizId: number, docId: number) => (await until("the run's checks", () => rows<{ flags: string[]; check_ms: number | null }>(`select flags, check_ms from extraction_runs where business_id = $1 and doc_id = $2 order by id desc limit 1`, [bizId, docId]), (r) => r.length > 0 && r[0].check_ms != null))[0].flags;

describe("U11: the newer report wins for a suite and its building; his values always stay", () => {
  for (const order of ["older first", "newer first"] as const) {
    it(`${order}: one building and one suite, their values from the newer report; the older only adds its reading`, async () => {
      const { bizId } = await newBusiness(`u11-${order.split(" ")[0]}`);
      const steps = [["Peninsula_Retail_Pass4_133pages.pdf", PASS4, OLDER_AT], ["Retail_Leasing_Stress_Realistic_2026.pdf", REALISTIC, NEWER_AT]] as const;
      const ids: Record<string, number> = {};
      for (const [name, d, at] of order === "older first" ? steps : [steps[1], steps[0]]) ids[name] = await readOne(bizId, name, d, at);
      const newer = ids["Retail_Leasing_Stress_Realistic_2026.pdf"];
      const b = await building(bizId);
      expect({ n: b.n, pid: b.sourcePropertyId, from: b.sourceDocumentId, year: b.yearBuilt }).toEqual({ n: 1, pid: "PR-26058", from: newer, year: 1972 });
      // Extras by key: the newer's value of a key both state; a key only the older states is added.
      expect(b.extras.zoning.value).toBe("Commercial Retail");
      expect(b.extras.ev_charging_stalls.value).toBe(1);
      const s = await suite(bizId);
      expect({ n: s.n, rent: s.rentMonthMin, parking: s.parkingSpaces, from: s.lastDocumentId }).toEqual({ n: 1, rent: 3.4, parking: 50, from: newer });
      // The day each one's current state is as of: the newer report's.
      const asOf = await one<{ l: number; p: number }>(`select extract(epoch from (select "sourceAsOf" from listings where "businessId" = $1))::float8 * 1000 as l, extract(epoch from (select "sourceAsOf" from properties where "businessId" = $1))::float8 * 1000 as p`, [bizId]);
      expect([Number(asOf.l), Number(asOf.p)]).toEqual([Date.parse(NEWER_AT), Date.parse(NEWER_AT)]);
      // Both readings kept, each with its own values; and each kept hand-back.
      const h = await rows<{ documentId: number; rentMonthMin: number; parkingSpaces: number }>(`select "documentId", "rentMonthMin", "parkingSpaces" from "listingHistory" where "businessId" = $1 and "removedAt" is null order by "documentId"`, [bizId]);
      expect(Object.fromEntries(h.map((x) => [x.documentId, [x.rentMonthMin, x.parkingSpaces]]))).toEqual({ [ids["Peninsula_Retail_Pass4_133pages.pdf"]]: [3.1, 40], [newer]: [3.4, 50] });
      const kept = await rows<{ uploadId: number }>(`select "uploadId" from "uploadReadings" where "businessId" = $1 and format = 'jsonl'`, [bizId]);
      expect(kept.map((x) => x.uploadId).sort()).toEqual(Object.values(ids).sort());
    });
  }

  it.skip("a value he stated in chat and one he edited by hand survive a newer report, which adds its reading and a flag", async () => {
    const { bizId } = await newBusiness("u11-his");
    await readOne(bizId, "Peninsula_Retail_Pass4_133pages.pdf", PASS4, OLDER_AT);
    const s0 = await suite(bizId), b0 = await building(bizId);
    // He says the suite has 44 parking spaces (chat), and corrects the building's year built to 1980 (a hand edit of the building).
    const said = await tool(bizId, "change_record", { kind: "market_listing", targetId: s0.id, op: "update", patch: { parkingSpaces: 44, stated: ["parkingSpaces"] } }, "Suite 5 at 841 Lorimer has 44 parking spaces");
    const edit = await tool(bizId, "change_record", { kind: "property", targetId: b0.id, op: "update", patch: { yearBuilt: 1980, stated: ["yearBuilt"] } }, "841 Lorimer was built in 1980");
    // A change to a building's facts waits for his yes; he gives it.
    if (edit.held) await answerHeld(bizId, "yes");
    expect(Number((await suite(bizId)).parkingSpaces), said.text).toBe(44);
    expect(Number((await building(bizId)).yearBuilt), edit.text).toBe(1980);
    const newer = await readOne(bizId, "Retail_Leasing_Stress_Realistic_2026.pdf", REALISTIC, NEWER_AT);
    const s = await suite(bizId), b = await building(bizId);
    // His values stay; the newer report's other values are the current ones.
    expect({ parking: s.parkingSpaces, rent: s.rentMonthMin }).toEqual({ parking: 44, rent: 3.4 });
    expect({ year: b.yearBuilt, pid: b.sourcePropertyId }).toEqual({ year: 1980, pid: "PR-26058" });
    // The newer report's reading keeps what it says, and the run names each value of his it disagrees with.
    const r = await one<{ parkingSpaces: number }>(`select "parkingSpaces" from "listingHistory" where "businessId" = $1 and "documentId" = $2`, [bizId, newer]);
    expect(r.parkingSpaces).toBe(50);
    const flags = (await flagsOf(bizId, newer)).join("\n");
    expect(flags, flags).toMatch(/parking spaces stays as he gave it \(44\); the report says 50/);
    expect(flags, flags).toMatch(/year built stays as he gave it \(1980\); the report says 1972/);
  });

  it("a report's own date beats a later upload time", async () => {
    const { bizId } = await newBusiness("u11-dated");
    // Pass 4 is uploaded later, but it says it is as of a day before Realistic's upload: Realistic is the newer.
    const dated = { ...PASS4, report: { ...PASS4.report, report_date: "2026-09-30" } };
    await readOne(bizId, "Retail_Leasing_Stress_Realistic_2026.pdf", REALISTIC, "2026-10-21T09:00:00Z");
    await readOne(bizId, "Peninsula_Retail_Pass4_133pages.pdf", dated, "2026-10-22T09:00:00Z");
    expect((await building(bizId)).sourcePropertyId).toBe("PR-26058");
    expect((await building(bizId)).yearBuilt).toBe(1972);
    expect((await suite(bizId)).rentMonthMin).toBe(3.4);
    const r = await one<{ observedAt: string }>(`select ("observedAt" at time zone 'UTC')::date::text as "observedAt" from "listingHistory" where "businessId" = $1 and "rentMonthMin" = 3.1`, [bizId]);
    expect(r.observedAt).toBe("2026-09-30");
  });
});
