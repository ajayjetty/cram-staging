/**
 * SCENARIO D, A DEAL FROM START TO TERMS (the owner's order, 10-20): client -> requirements -> listing search -> shortlist ->
 * deal -> structured terms, every relationship and term read back from the database, a term modified, the history kept.
 * Terms: a 10-year term, 9 months free rent, $200,000 TI, two 5-year options, 3% annual escalations. If one fails it is said.
 * The model's calls are the shapes production's model makes today: the client by new_client, the deal by open_deal and a round by
 * save_round (the strict tools, 11-02); settle and a round from a file stay on change_record.
 * Regression tests of FINDINGS AUDIT-1, AUDIT-2, AUDIT-7, T-3 (ranking rows typed and tied by id), T-5, T-6, T-7, T-10.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answerHeld, newBusiness, one, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { aboutOf, jsonl, read } from "./reportStandIn";

let bizId = 0;
let listingId = 0, searchId = 0, clientId = 0, dealId = 0, uploadId = 0;
let opened = "";
const say = (o: { text: string }) => o.text;

/** A save_round call with the lists the strict tool requires, empty unless given. */
const saveRound = (deal: number, figures: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  tool(bizId, "save_round", {
    dealId: deal, side: "theirs", figures, wordTerms: [], dates: [], dropped: [], note: [], status: [],
    ourCommission: [], companyIds: [], then: [], increaseCap: [], ...extra,
  }, "the terms");

describe("D: client, search, shortlist, deal, terms", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("d"));
    const file = await xlsx("Retail", ["Address", "City", "Zip", "Suite", "Available SF", "Rent", "Lease Type", "Space Use", "Listing Company", "Contact"], [
      ["633 Lorimer St", "San Carlos", "94070", "Suite A", 3172, 4.25, "NNN", "Retail", "Harbor Retail Advisors", "Dana Whitlock"],
      ["637 Lorimer St", "San Carlos", "94070", "Suite 100", 2050, 3.75, "NNN", "Retail", "Harbor Retail Advisors", "Dana Whitlock"],
      ["1201 San Carlos Ave", "San Carlos", "94070", "", 9000, 2.1, "NNN", "Retail", "Bayline Partners", "Marco Ruiz"],
    ]);
    const up = await upload(bizId, "retail-export.xlsx", file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    uploadId = up.id;
    // The reader's program writes each row in our field names.
    const retail = { town: "San Carlos", zip: "94070", leaseStructure: "NNN", basis: "NNN", spaceUse: "Retail", uses: ["retail"] };
    read.forUpload.set(up.id, { spaces: jsonl([
      { ...retail, address: "633 Lorimer St", space: "Suite A", sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25, leasingCompany: "Harbor Retail Advisors", contact: "Dana Whitlock" },
      { ...retail, address: "637 Lorimer St", space: "Suite 100", sfMin: 2050, sfMax: 2050, rentMin: 3.75, rentMax: 3.75, leasingCompany: "Harbor Retail Advisors", contact: "Dana Whitlock" },
      { ...retail, address: "1201 San Carlos Ave", sfMin: 9000, sfMax: 9000, rentMin: 2.1, rentMax: 2.1, leasingCompany: "Bayline Partners", contact: "Marco Ruiz" },
    ]), about: aboutOf(3) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "my retail export");
    const l = await until("the export", () => rows<{ id: number; address: string }>(`select id, address from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId]), (r) => r.length === 3);
    listingId = l.find((x) => x.address === "633 Lorimer St")!.id;
  });

  it("D1 the client and its requirements are typed on its search, tied to the client by id", async () => {
    const out = await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Kestrel Bakery" }, sizeMinSf: 2500, sizeMaxSf: 3500,
      areas: ["San Carlos"], uses: ["retail"], kinds: ["retail"], rentValue: 4.5, basis: "nnn", said: "Kestrel Bakery needs 2,500 to 3,500 SF of retail in San Carlos, up to $4.50 NNN",
      // He said NNN: the basis is named stated (#75: a basis not named stated is held back, never kept with the rent).
      stated: ["sizeMinSf", "sizeMaxSf", "areas", "uses", "kinds", "rent", "basis"] } }, "Kestrel Bakery needs 2,500 to 3,500 SF of retail in San Carlos, up to $4.50 NNN");
    const s = await one<Record<string, unknown>>(`select * from searches where "businessId" = $1`, [bizId]);
    searchId = s.id as number; clientId = Number(s.clientContactId);
    const c = await one<{ name: string }>(`select name from customers where id = $1 and "businessId" = $2`, [clientId, bizId]);
    expect(c.name, say(out)).toBe("Kestrel Bakery");
    expect({ min: Number(s.sizeMinSf), max: Number(s.sizeMaxSf), rent: Number(s.rentValue), unit: s.rentUnit, basis: s.rentBasis })
      .toEqual({ min: 2500, max: 3500, rent: 4.5, unit: expect.stringMatching(/month/), basis: "nnn" });
  });

  it("D2 (T-3) the shortlist is kept as rows tied to their listings by id, size and rent typed", async () => {
    // Claude judges what fits from his listings and keeps it as the shortlist (step 6: the ranking tool is gone); the match runs on the search's typed kinds.
    const out = await tool(bizId, "change_record", { kind: "client_search", targetId: searchId, op: "shortlist", patch: { listings: [{ id: listingId, why: "3,172 SF in San Carlos" }], reports: [uploadId] } }, "what fits Kestrel Bakery");
    const r = await rows<Record<string, unknown>>(`select r.* from "searchRankingRows" r join "searchRankings" k on k.id = r."rankingId" where r."businessId" = $1 order by r.position`, [bizId]);
    expect(r.length, say(out)).toBeGreaterThan(0);
    const cols = Object.keys(r[0]);
    expect(cols, "a listing id column on each ranking row").toEqual(expect.arrayContaining(["listingId"]));
    expect(r.some((x) => Number(x.listingId) === listingId)).toBe(true);
    // W5 (build-1031): the ranking keeps the report it was ranked from, by id and name.
    const k = await one<{ files: string; fromDocumentIds: number[] }>(`select files, "fromDocumentIds" from "searchRankings" where "businessId" = $1 and "supersededAt" is null`, [bizId]);
    expect(k).toEqual({ files: "retail-export.xlsx", fromDocumentIds: [uploadId] });
  });

  it("D3 the deal is opened on the listing: client, search, listing and building all by id; the listing gets its building (T-5)", async () => {
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const searchKey = OPEN_DEAL_FACT_NAMES.find((k) => /search/i.test(k));
    if (searchKey) facts[searchKey] = [searchId];
    const out = await tool(bizId, "open_deal", { clientId: [clientId], clientSaid: [], kind: "tenant_rep", listingIds: [listingId], facts }, "They like 633 Lorimer, open a deal");
    opened = say(out);
    const d = await one<Record<string, unknown>>(`select * from deals where "businessId" = $1`, [bizId]);
    dealId = d.id as number;
    const p = await one<{ id: number; address: string }>(`select id, address from properties where id = $1`, [d.propertyId]);
    const parties = await rows<{ contactId: number; role: string }>(`select "contactId", role from "dealParties" where "dealId" = $1 and "removedAt" is null`, [dealId]);
    const s = await one<{ dealId: number | null }>(`select "dealId" from searches where id = $1`, [searchId]);
    const l = await one<{ propertyId: number | null; sfMin: number | null }>(`select "propertyId", "sfMin" from listings where id = $1`, [listingId]);
    // The open copies the suite; the size stays the listing's own, read through marketListingId (the deal's "on it now" line reads it there).
    expect({ kind: d.kind, listing: Number(d.marketListingId), suite: d.suite, address: p.address }, opened)
      .toEqual({ kind: "tenant_rep", listing: listingId, suite: "Suite A", address: "633 Lorimer St" });
    expect(Number(l.sfMin), opened).toBe(3172);
    expect(parties.find((x) => x.role === "tenant")?.contactId).toBe(clientId);
    expect(Number(s.dealId), "the search is tied to its deal by id").toBe(dealId);
    expect(Number(l.propertyId), "T-5: the listing is tied to the building its deal made").toBe(p.id);
  });

  it("D4 (AUDIT-1, T-5) the deal's answer names what is stored, never asks to confirm what is on file", () => {
    expect(opened).not.toMatch(/not said\)|Not kept: address|never say they are on file/i);
    expect(opened).toMatch(new RegExp(`("dealId":${dealId}|#${dealId}\\b)`));
    expect(opened).toMatch(/3,172|Suite A|633 Lorimer/);
  });

  let round = "";
  it("D5 the five terms are each typed: 10 years, 9 months free, $200,000 TI, two 5-year options, 3% a year (AUDIT-7)", async () => {
    const out = await saveRound(dealId, [
      { term: "baseRate", words: "$4.25 NNN", figure: 4.25, unit: "usd_per_sf_month", basis: "nnn", plain: [true], count: [] },
      { term: "term", words: "10 years", figure: 10, unit: "years", basis: "none", plain: [true], count: [] },
      { term: "freeRent", words: "9 months free", figure: 9, unit: "months", basis: "none", plain: [true], count: [] },
      { term: "tiAllowance", words: "$200,000 TI", figure: 200000, unit: "usd", basis: "none", plain: [true], count: [] },
      { term: "optionPeriod", words: "two 5-year options", figure: 5, unit: "years", basis: "none", plain: [true], count: [2] },
      { term: "annualIncrease", words: "3% annual escalations", figure: 3, unit: "percent", basis: "none", plain: [true], count: [] },
    ]);
    round = say(out);
    const t = await one<Record<string, unknown>>(`select * from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [dealId]);
    const fig = (k: string) => ({ value: t[`${k}Value`] == null ? null : Number(t[`${k}Value`]), unit: t[`${k}Unit`] });
    expect({ term: fig("term"), freeRent: fig("freeRent"), ti: fig("tiAllowance"), options: fig("optionPeriod"), increase: fig("annualIncrease"), rate: fig("baseRate"), basis: t.baseRateBasis }, round).toEqual({
      term: { value: 10, unit: "years" }, freeRent: { value: 9, unit: "months" }, ti: { value: 200000, unit: "usd" },
      options: { value: 5, unit: "years" }, increase: { value: 3, unit: "percent" }, rate: { value: 4.25, unit: "usd_per_sf_month" }, basis: expect.stringMatching(/nnn/i),
    });
    expect(String(t.optionPeriod)).toMatch(/two 5-year options/);
  });

  it("D6 the round's answer is read back from what is stored: no term said kept that is not on file", async () => {
    const t = await one<Record<string, unknown>>(`select * from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [dealId]);
    const missing = ["term", "freeRent", "tiAllowance", "optionPeriod", "annualIncrease"].filter((k) => t[`${k}Value`] == null);
    // A term that did not land is said; one that did is never said as missing.
    for (const k of missing) expect(round, `${k} is not on file, and the answer must say so`).toMatch(/not kept|could not|refused|not taken/i);
    expect(missing, round).toEqual([]);
  });

  it("D7 (T-6) a settle at a new rate without the basis said again keeps the basis; the history keeps both rounds", async () => {
    const out = await tool(bizId, "change_record", { kind: "termsRound", op: "settle", patch: { dealId, acceptedOn: "2026-10-20",
      baseRate: "$4.10", baseRateValue: 4.1, baseRateUnit: "usd_per_sf_month" } }, "We settled at $4.10");
    const yes = out.held ? await answerHeld(bizId, "yes") : "";
    const v = await rows<Record<string, unknown>>(`select version, status, "baseRateValue", "baseRateBasis", "termValue", "termUnit" from "dealTerms" where "dealId" = $1 order by version`, [dealId]);
    const last = v[v.length - 1];
    expect(v.length, `${say(out)}\n${yes}`).toBeGreaterThanOrEqual(2);
    expect(Number(last.baseRateValue), `${say(out)}\n${yes}`).toBe(4.1);
    expect(String(last.baseRateBasis ?? ""), "the agreed rate keeps NNN").toMatch(/nnn/i);
    expect({ term: Number(last.termValue), unit: last.termUnit }, "terms not said again carry").toEqual({ term: 10, unit: "years" });
    expect(Number(v[0].baseRateValue), "the earlier round is kept as it was").toBe(4.25);
  });

  it("D8 (T-7) their lease read from a file with quotes for only some terms is taken, not refused whole", async () => {
    const up = await upload(bizId, "kestrel-lease-draft.txt", Buffer.from("Term: Ten (10) years. Base Rent: $4.10 per rentable square foot per month, NNN. Free rent: nine (9) months."), "text/plain");
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "lease" } }, "their draft lease");
    const before = (await rows(`select id from "dealTerms" where "dealId" = $1`, [dealId])).length;
    const out = await tool(bizId, "change_record", { kind: "termsRound", op: "from_file", patch: { dealId, fromFile: up.id, review: true, agreement: true, authoredBy: "them",
      term: "Ten (10) years", termValue: 10, termUnit: "years", baseRate: "$4.10 per rentable square foot per month, NNN", baseRateValue: 4.1, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn",
      freeRent: "nine (9) months", freeRentValue: 9, freeRentUnit: "months",
      quotes: { term: "Term: Ten (10) years.", baseRate: "Base Rent: $4.10 per rentable square foot per month, NNN." } } }, "check their lease against what we agreed");
    expect(say(out)).not.toMatch(/expected string, received undefined/);
    // Their round waits for his yes (the check against the file); on it, the quoted terms are recorded.
    const yes = out.held ? await answerHeld(bizId, "yes") : "";
    const after = (await rows(`select id from "dealTerms" where "dealId" = $1`, [dealId])).length;
    expect(after, `${say(out)}\n${yes}`).toBeGreaterThan(before);
    const t = await one<Record<string, unknown>>(`select * from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [dealId]);
    expect({ term: Number(t.termValue), unit: t.termUnit, rate: Number(t.baseRateValue) }).toEqual({ term: 10, unit: "years", rate: 4.1 });
  });

  it("D9 (step 6) a round goes on the deal Claude names by id, whatever client the conversation is on", async () => {
    // Another client and their own deal, opened after this conversation worked on the first deal.
    const made = await tool(bizId, "new_client", { name: "Halden Aero", kind: "company", company: [], samePerson: [false] }, "Halden Aero");
    const haldenId = Number(made.text.match(/#(\d+)/)?.[1]);
    expect(Number.isInteger(haldenId), made.text).toBe(true);
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const openedOther = await tool(bizId, "open_deal", { clientId: [haldenId], clientSaid: [], kind: "tenant_rep", listingIds: [], facts }, "open a deal for Halden Aero");
    const otherId = Number(openedOther.text.match(/"dealId":(\d+)/)?.[1]);
    expect(Number.isInteger(otherId), openedOther.text).toBe(true);
    // The deal named by its own id is Halden's, never the earlier Kestrel deal the conversation worked on.
    const other = await one<{ id: number; title: string }>(`select id, title from deals where "businessId" = $1 and id = $2`, [bizId, otherId]);
    expect(other.title).toBe("Halden Aero");
    const tenant = await one<{ contactId: number }>(`select "contactId" from "dealParties" where "dealId" = $1 and role = 'tenant' and "removedAt" is null`, [otherId]);
    expect(tenant.contactId).toBe(haldenId);
    const before = (await rows(`select id from "dealTerms" where "dealId" = $1`, [otherId])).length;
    const out = await saveRound(otherId, [
      { term: "baseRate", words: "$1.48 NNN", figure: 1.48, unit: "usd_per_sf_month", basis: "nnn", plain: [true], count: [] },
    ]);
    expect((await rows(`select id from "dealTerms" where "dealId" = $1`, [otherId])).length, say(out)).toBe(before + 1);
    // The input that was the old gate's way through (otherClient) is no field of the round tool: the production argument checker names it.
    const { ROUND_TOOL_CAPABILITIES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const { unknownFields } = await import("../../server/unknownArgs");
    const saveRoundCap = ROUND_TOOL_CAPABILITIES.find((c) => c.name === "save_round");
    expect(saveRoundCap, "save_round capability registered").toBeTruthy();
    const { unknown } = unknownFields((saveRoundCap as unknown as { form: object }).form, { dealId: other.id, otherClient: true });
    expect(unknown).toContain("otherClient");
  });

  it("D10 (T-10) company deals opened on our listing carry its size", async () => {
    const out = await tool(bizId, "change_record", { kind: "deal", op: "open_listing", patch: { kind: "listing_lease", title: "412 Marlowe Court", address: "412 Marlowe Court",
      city: "Menlo Park", spaceSf: 6000, askingValue: 2.6, askingUnit: "per_sf_month", askingBasis: "nnn", asking: "$2.60 NNN", stated: ["address", "city", "spaceSf", "asking"] } }, "Taking on 412 Marlowe Court, 6,000 SF at $2.60 NNN");
    const listing = await one<{ id: number; propertyId: number }>(`select id, "propertyId" from deals where "businessId" = $1 and title = '412 Marlowe Court'`, [bizId]);
    const co = await tool(bizId, "new_client", { name: "Ostrava Biolabs", kind: "company", company: [], samePerson: [false] }, "Ostrava Biolabs");
    const companyId = Number(co.text.match(/#(\d+)/)?.[1]);
    expect(Number.isInteger(companyId), `${say(out)}\n${say(co)}`).toBe(true);
    const off = await tool(bizId, "change_record", { kind: "deal", op: "open_listing", patch: { kind: "listing_lease", propertyId: listing.propertyId, companyId, title: "412 Marlowe Court: Ostrava Biolabs" } }, "Ostrava made an offer on 412 Marlowe");
    const d = await one<{ spaceSf: number | null }>(`select "spaceSf" from deals where "businessId" = $1 and title = '412 Marlowe Court: Ostrava Biolabs'`, [bizId]);
    expect(Number(d.spaceSf), `${say(out)}\n${say(co)}\n${say(off)}`).toBe(6000);
  });
});
