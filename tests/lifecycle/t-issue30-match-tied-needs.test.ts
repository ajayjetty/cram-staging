/**
 * ISSUE #30: A MUST-HAVE TIED TO A LISTING FIELD IS JUDGED FROM THE STORED VALUE.
 *
 * A report gives six suites on one made-up street:
 *  - Suite A: 35 parking spaces, a hood (extras.hoodInstalled true), free in 20 days;
 *  - Suite B: 35 parking spaces, no hood (extras.hoodInstalled false), free in 20 days;
 *  - Suite C: 10 parking spaces, a hood, free in 5 days;
 *  - Suite D: 30 parking spaces, no hood, free in 20 days;
 *  - Suite E: 20 parking spaces, a hood, free in 10 days;
 *  - Suite F: parking spaces not stored, no hood, free in 20 days.
 * A user-added field dockLeveler is true on Suite A and false on Suite C (not stored on the rest).
 *
 * Expected:
 *  - the #26 search (at least 30 parking spaces, and a hood) finds only Suite A; the other five are not fits;
 *  - matchFor, judgedOf, verdictsNow and compare give the same verdicts;
 *  - at_least 30: 10 is under (unmet), 30 exactly at (met), 35 over (met);
 *  - at_most 20: 10 is under (met), 20 exactly at (met), 35 over (unmet);
 *  - within_days 10: 5 days is under (met), 10 days exactly at (met), 20 days over (unmet);
 *  - a need tied to the user-added field reads the stored value: Suite A meets it, Suite C misses it;
 *  - a value not stored stays not on file (unverified), never met or missed.
 * The model's reading is stood in; made-up data only.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { customValues, inAccount, newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";
import { daysFromNow } from "../../server/verticals/realestate/moveIn";
import { zoneOf } from "../../server/verticals/realestate/zone";

const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
const w = (x: string) => ({ value: x, raw: x, page: 1 });
/** The day N days after `base`, as the report's YYYY-MM-DD. */
const inDays = (base: Date, n: number) => {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const space = (suite: string, parking: number | null, hood: boolean, available: string) => ({
  page: 1, property_id: w("I30-1"), suite: w(suite), address: w("100 Test Ave"), city: w("San Carlos"), state: w("CA"), zip: w("94070"),
  floor: NS, space_use: w("Retail"), lease_type: w("Direct"),
  sf_min: { value: 2000, unit: "sf", raw: "2,000 SF", page: 1 }, sf_max: { value: 2000, unit: "sf", raw: "2,000 SF", page: 1 },
  rent_min: { value: 3, unit: "usd_per_sf_per_month", basis: "NNN", raw: "$3.00/SF/MO NNN", page: 1 },
  rent_max: { value: 3, unit: "usd_per_sf_per_month", basis: "NNN", raw: "$3.00/SF/MO NNN", page: 1 },
  parking_spaces: parking == null ? NS : { value: parking, unit: "spaces", raw: `${parking} parking spaces`, page: 1 },
  availability: { value: available, precision: "day", raw: `Available ${available}`, page: 1 },
  extras: { hoodInstalled: { value: hood, unit: null, basis: null, raw: hood ? "Hood installed: yes" : "Hood installed: no", page: 1 } },
});
const PROPERTY = { page: 1, property_id: w("I30-1"), name: NS, address: w("100 Test Ave"), city: w("San Carlos"), state: w("CA"), zip: w("94070"),
  property_type: { value: "retail", raw: "Retail", page: 1 }, extras: {} };
const REPORT = { pages: 1, stated_listings: 6, stated_spaces: 6, stated_properties: 1,
  rounds: [{ round: 1, started_at: 1, ended_at: 2, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 6, extracted_properties: 1, failures: 0 }], flagged_pages: [] };

/** The report's suites, free on the day N days after the business's today (day5, day10, day20). */
const putReport = (day5: string, day10: string, day20: string) => {
  modelPart.sandbox = async () => ({ callMs: 10, files: [
    { name: "parser.py", text: "# issue 30\n" },
    { name: "listings.jsonl", text: [
      space("Suite A", 35, true, day20), space("Suite B", 35, false, day20), space("Suite C", 10, true, day5),
      space("Suite D", 30, false, day20), space("Suite E", 20, true, day10), space("Suite F", null, false, day20),
    ].map((x) => JSON.stringify(x)).join("\n") },
    { name: "properties.jsonl", text: JSON.stringify(PROPERTY) },
    { name: "report.json", text: JSON.stringify(REPORT) },
  ] });
};
modelPart.page = async () => { throw new Error("no page fallback in issue 30"); };

type Need = { field: string; test: string; valueNumber: number[]; valueText: string[]; valueYesNo: boolean[]; preferNumber: number[]; class: string; words: string };
const tied = (field: string, test: string, value: number | boolean | string, words: string): Need => ({
  field, test,
  valueNumber: typeof value === "number" ? [value] : [],
  valueText: typeof value === "string" ? [value] : [],
  valueYesNo: typeof value === "boolean" ? [value] : [],
  preferNumber: [], class: "must", words,
});

type Req = { need: string; must: boolean; status: "met" | "unmet" | "unverified"; reason: string };
type Row = { listingId: number; space: string | null; verdict: string; reason: string | null; requirements: Req[]; missed: string[]; unknown: string[]; checkWithBroker: string[]; notOnFile: string[] };
type Result = { fit: Row[]; notOnFile: Row[]; sizeFitsNoRent: Row[]; nearMiss: Row[]; notFit: Row[]; listingsRead: number };
const everyRow = (res: Result): Row[] => [...res.fit, ...res.notOnFile, ...res.sizeFitsNoRent, ...res.nearMiss, ...res.notFit];
const rowOf = (res: Result, id: number): Row => {
  const r = everyRow(res).find((x) => x.listingId === id);
  if (!r) throw new Error(`listing #${id} was not judged`);
  return r;
};
const reqOf = (row: Row, need: string): Req => {
  const r = row.requirements.find((x) => x.need === need);
  if (!r) throw new Error(`need "${need}" not on #${row.listingId}: ${JSON.stringify(row.requirements)}`);
  return r;
};

describe("issue #30: a must-have tied to a listing field is judged from the stored value", () => {
  let bizId = 0;
  let ids: Record<string, number> = {};
  let clientId = 0;
  // One controlled clock for the report's dates and for judging them, set only inside the tests: the upload in beforeAll keeps
  // real timers, so the until helper's deadline still runs, and a run crossing UTC midnight cannot shift the stored days.
  let clock = new Date();

  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(clock); });
  afterEach(() => { vi.useRealTimers(); });

  const saveSearch = async (words: string[], needs: Need[]): Promise<number> => {
    const before = (await one<{ n: number }>(`select count(*)::int n from searches where "businessId" = $1`, [bizId])).n;
    const out = await tool(bizId, "save_search", {
      searchIds: [], clientId: [clientId], clientSaid: [], dealIds: [], newSearch: true,
      useWords: [], kinds: [], towns: [], downtownTowns: [], between: [], bounds: [], moveIn: [],
      namedNeeds: needs, featureNeeds: [], exclusions: [], placeRules: [], representatives: [], dropped: [],
    }, words.join("; "));
    expect(out.refused ?? false, out.text).toBe(false);
    const after = (await one<{ n: number }>(`select count(*)::int n from searches where "businessId" = $1`, [bizId])).n;
    expect(after, out.text).toBe(before + 1);
    const [s] = await rows<{ id: number }>(`select id from searches where "businessId" = $1 order by id desc limit 1`, [bizId]);
    return s.id;
  };

  beforeAll(async () => {
    ({ bizId } = await newBusiness("i30"));
    // The report's days are counted from today on the business's own calendar, the same day the judging counts from.
    clock = new Date();
    const base = daysFromNow(0, "day", clock, await inAccount(bizId, () => zoneOf(bizId)));
    putReport(inDays(base, 5), inDays(base, 10), inDays(base, 20));
    const up = await upload(bizId, "SixSpaces.pdf", await pdf([["100 Test Ave, San Carlos, CA 94070",
      "Suite A 35 parking, hood; Suite B 35 parking, no hood; Suite C 10 parking, hood",
      "Suite D 30 parking, no hood; Suite E 20 parking, hood; Suite F no parking count, no hood"]]), "application/pdf");
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "Here is the report");
    const job = (await until("the read's job", () => rows<{ status: string; error: string | null }>(
      `select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
      (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
    expect(job.status, job.error ?? "").toBe("done");
    const stored = await rows<{ id: number; space: string }>(`select id, space from listings where "businessId" = $1 and "removedAt" is null`, [bizId]);
    ids = Object.fromEntries(stored.map((r) => [r.space, r.id]));
    expect(Object.keys(ids).sort()).toEqual(["Suite A", "Suite B", "Suite C", "Suite D", "Suite E", "Suite F"]);

    // A field the user added to every listing, with a value on Suite A (true) and Suite C (false), none on the others.
    const [dock] = await rows<{ id: number }>(`insert into "entityAttributeDefs" ("businessId", entity, key, label, type) values ($1, 'market_listing', 'dockLeveler', 'Dock leveler', 'boolean') returning id`, [bizId]);
    await rows(`insert into "entityAttributeValues" ("businessId", entity, "recordId", "defId", "valueBool") values ($1, 'market_listing', $2, $3, true), ($1, 'market_listing', $4, $3, false)`, [bizId, ids["Suite A"], dock.id, ids["Suite C"]]);
    expect((await customValues(bizId, "market_listing", ids["Suite A"])).dockLeveler?.valueBool).toBe(true);
    expect((await customValues(bizId, "market_listing", ids["Suite C"])).dockLeveler?.valueBool).toBe(false);

    const nc = await tool(bizId, "new_client", { name: "Harbor Test Client", kind: "company", company: [], samePerson: [false] }, "add Harbor Test Client");
    expect(nc.refused ?? false, nc.text).toBe(false);
    ({ id: clientId } = await one<{ id: number }>(`select id from customers where "businessId" = $1 order by id desc limit 1`, [bizId]));
  }, 300_000);

  it("#26 search: at least 30 parking spaces and a hood finds only Suite A", async () => {
    const searchId = await saveSearch(["Harbor Test Client needs at least 30 parking spaces and a hood"], [
      tied("parkingSpaces", "at_least", 30, "at least 30 parking spaces"),
      tied("extras.hoodInstalled", "match", true, "a hood"),
    ]);
    const { matchFor } = await import("../../server/verticals/realestate/match");
    const res = await inAccount(bizId, () => matchFor(bizId, { searchId }));
    if ("refused" in res) throw new Error(res.refused);
    const rowsById = new Map(everyRow(res as Result).map((r) => [r.listingId, r]));
    expect((res as Result).listingsRead).toBe(6);
    expect((res as Result).fit.map((r) => r.space)).toEqual(["Suite A"]);
    expect((res as Result).notFit.map((r) => r.space).sort()).toEqual(["Suite B", "Suite C", "Suite D", "Suite E", "Suite F"]);

    const a = rowOf(res as Result, ids["Suite A"]);
    expect(a.verdict).toBe("fit");
    expect(a.missed).toEqual([]);
    expect(reqOf(a, "at least 30 parking spaces")).toMatchObject({ status: "met", reason: "35, at least 30" });
    expect(reqOf(a, "a hood")).toMatchObject({ status: "met", reason: "a hood" });

    const c = rowOf(res as Result, ids["Suite C"]);
    expect(c.verdict).toBe("not_fit");
    expect(reqOf(c, "at least 30 parking spaces")).toMatchObject({ status: "unmet", reason: "10, not at least 30" });
    expect(reqOf(c, "a hood")).toMatchObject({ status: "met", reason: "a hood" });

    const b = rowOf(res as Result, ids["Suite B"]);
    expect(b.verdict).toBe("not_fit");
    expect(reqOf(b, "at least 30 parking spaces")).toMatchObject({ status: "met", reason: "35, at least 30" });
    expect(reqOf(b, "a hood")).toMatchObject({ status: "unmet" });

    // The tool path says the same: one fit, Suite A.
    const call = await tool(bizId, "match", { searchId }, "which spaces fit?");
    expect(call.refused ?? false, call.text).toBe(false);
    expect(call.text).toMatch(/1 fit/);
    expect(call.text).toContain(`(#${ids["Suite A"]})`);

    // Every path that judges listings gives the same verdict for each of the six.
    const { judgedOf, verdictsNow, compare } = await import("../../server/verticals/realestate/match");
    const { listingsOfIds } = await import("../../server/verticals/realestate/listingSearch");
    const allIds = Object.values(ids);
    const listed = await inAccount(bizId, () => listingsOfIds(bizId, allIds.map(String)));
    const judged = await inAccount(bizId, () => judgedOf(bizId, searchId, listed.rows.map((r) => ({ id: Number(r.id), fileName: r.fileName, fields: r.fields as never }))));
    expect(judged).not.toBeNull();
    for (const id of allIds) expect(judged!.get(id)?.verdict, `judgedOf #${id}`).toBe(rowsById.get(id)?.verdict);

    const now = await inAccount(bizId, () => verdictsNow(bizId, searchId, allIds));
    if (!Array.isArray(now)) throw new Error(now.refused);
    const said: Record<string, string> = { fit: "fit", not_on_file: "not on file", size_fits_no_rent: "size fits, no rent on file", near_miss: "near miss", not_fit: "not a fit" };
    for (const id of allIds) {
      const line = now.find((l) => l.includes(`(#${id}):`));
      expect(line, `verdictsNow #${id}: ${JSON.stringify(now)}`).toContain(`(#${id}): ${said[rowsById.get(id)!.verdict]}`);
    }

    const cmp = await inAccount(bizId, () => compare(bizId, { listingIds: allIds, searchId }));
    if ("refused" in cmp) throw new Error(cmp.refused);
    const cmpById = new Map((cmp.verdicts ?? []).map((v) => [v.listingId, v.verdict]));
    for (const id of allIds) expect(cmpById.get(id), `compare #${id}`).toBe(rowsById.get(id)?.verdict);
    expect(cmpById.get(ids["Suite A"])).toBe("fit");
    expect(cmpById.get(ids["Suite B"])).toBe("not_fit");
    expect(cmpById.get(ids["Suite C"])).toBe("not_fit");
  });

  it("at_least: under (10) is unmet, exactly at (30) and over (35) are met", async () => {
    const searchId = await saveSearch(["needs at least 30 parking spaces"], [tied("parkingSpaces", "at_least", 30, "at least 30 parking spaces")]);
    const { matchFor } = await import("../../server/verticals/realestate/match");
    const res = await inAccount(bizId, () => matchFor(bizId, { searchId }));
    if ("refused" in res) throw new Error(res.refused);
    const under = rowOf(res as Result, ids["Suite C"]);
    expect(reqOf(under, "at least 30 parking spaces")).toMatchObject({ status: "unmet", reason: "10, not at least 30" });
    expect(under.missed).toContain("at least 30 parking spaces");
    const exact = rowOf(res as Result, ids["Suite D"]);
    expect(reqOf(exact, "at least 30 parking spaces")).toMatchObject({ status: "met", reason: "30, at least 30" });
    expect(exact.missed).not.toContain("at least 30 parking spaces");
    const over = rowOf(res as Result, ids["Suite A"]);
    expect(reqOf(over, "at least 30 parking spaces")).toMatchObject({ status: "met", reason: "35, at least 30" });
    expect(over.missed).not.toContain("at least 30 parking spaces");
  });

  it("at_most: under (10) and exactly at (20) are met, over (35) is unmet", async () => {
    const searchId = await saveSearch(["needs at most 20 parking spaces"], [tied("parkingSpaces", "at_most", 20, "at most 20 parking spaces")]);
    const { matchFor } = await import("../../server/verticals/realestate/match");
    const res = await inAccount(bizId, () => matchFor(bizId, { searchId }));
    if ("refused" in res) throw new Error(res.refused);
    const under = rowOf(res as Result, ids["Suite C"]);
    expect(reqOf(under, "at most 20 parking spaces")).toMatchObject({ status: "met", reason: "10, at most 20" });
    expect(under.missed).not.toContain("at most 20 parking spaces");
    const exact = rowOf(res as Result, ids["Suite E"]);
    expect(reqOf(exact, "at most 20 parking spaces")).toMatchObject({ status: "met", reason: "20, at most 20" });
    expect(exact.missed).not.toContain("at most 20 parking spaces");
    const over = rowOf(res as Result, ids["Suite A"]);
    expect(reqOf(over, "at most 20 parking spaces")).toMatchObject({ status: "unmet", reason: "35, not at most 20" });
    expect(over.missed).toContain("at most 20 parking spaces");
  });

  it("within_days: 5 days and exactly 10 days are met, 20 days is unmet", async () => {
    const searchId = await saveSearch(["available within 10 days"], [tied("availableBy", "within_days", 10, "within 10 days")]);
    const { matchFor } = await import("../../server/verticals/realestate/match");
    const res = await inAccount(bizId, () => matchFor(bizId, { searchId }));
    if ("refused" in res) throw new Error(res.refused);
    const under = rowOf(res as Result, ids["Suite C"]);
    expect(reqOf(under, "within 10 days")).toMatchObject({ status: "met", reason: "5, within 10 days" });
    expect(under.missed).not.toContain("within 10 days");
    const exact = rowOf(res as Result, ids["Suite E"]);
    expect(reqOf(exact, "within 10 days")).toMatchObject({ status: "met", reason: "10, within 10 days" });
    expect(exact.missed).not.toContain("within 10 days");
    const over = rowOf(res as Result, ids["Suite A"]);
    expect(reqOf(over, "within 10 days")).toMatchObject({ status: "unmet", reason: "20, not within 10 days" });
    expect(over.missed).toContain("within 10 days");
  });

  it("a need tied to a user-added field reads the stored value: true is met, false is missed, not stored is not on file", async () => {
    const searchId = await saveSearch(["has a dock leveler"], [tied("dockLeveler", "match", true, "has a dock leveler")]);
    const { matchFor } = await import("../../server/verticals/realestate/match");
    const res = await inAccount(bizId, () => matchFor(bizId, { searchId }));
    if ("refused" in res) throw new Error(res.refused);
    const yes = rowOf(res as Result, ids["Suite A"]);
    expect(reqOf(yes, "has a dock leveler")).toMatchObject({ status: "met", reason: "has a dock leveler" });
    expect(yes.missed).not.toContain("has a dock leveler");
    const no = rowOf(res as Result, ids["Suite C"]);
    expect(reqOf(no, "has a dock leveler")).toMatchObject({ status: "unmet" });
    expect(no.missed).toContain("has a dock leveler");
    const unset = rowOf(res as Result, ids["Suite B"]);
    const req = reqOf(unset, "has a dock leveler");
    expect(req.status).toBe("unverified");
    expect(req.reason).toContain("not on file");
  });

  it("a value not stored stays not on file: never met, never missed", async () => {
    const searchId = await saveSearch(["needs at least 30 parking spaces"], [tied("parkingSpaces", "at_least", 30, "at least 30 parking spaces")]);
    const { matchFor } = await import("../../server/verticals/realestate/match");
    const res = await inAccount(bizId, () => matchFor(bizId, { searchId }));
    if ("refused" in res) throw new Error(res.refused);
    const f = rowOf(res as Result, ids["Suite F"]);
    const req = reqOf(f, "at least 30 parking spaces");
    expect(req.status).toBe("unverified");
    expect(req.reason).toContain("not on file");
    expect(f.missed).not.toContain("at least 30 parking spaces");
    expect(f.unknown).toContain("at least 30 parking spaces");
    expect(f.checkWithBroker).toContain("at least 30 parking spaces");
    expect(f.verdict).toBe("fit");
  });
});
