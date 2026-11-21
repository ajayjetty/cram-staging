/**
 * SCENARIO E, A FRESH CONVERSATION (the owner's order, 10-20): everything written in the first conversation is read back in a new
 * one from the database alone. The first conversation's calls write a listing (with his fields), a client's search, a deal on the
 * listing and a round of terms. Then every app module is thrown away (vi.resetModules: no in-memory list, cache or turn state
 * survives) and the second conversation asks with query_records only, as the model does. Each fact, id,
 * relationship and figure it is given is compared with the rows in the database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { aboutOf, jsonl, read } from "./reportStandIn";

let bizId = 0, listingId = 0, dealId = 0, searchId = 0, clientId = 0, propertyId = 0;

describe("E: a fresh conversation reads everything back from the database", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("e"));
    const file = await xlsx("Retail", ["Address", "City", "Zip", "Suite", "Available SF", "Rent", "Lease Type", "Parking", "Hood"], [
      ["633 Lorimer St", "San Carlos", "94070", "Suite A", 3172, 4.25, "NNN", 600, "Yes"],
      ["637 Lorimer St", "San Carlos", "94070", "Suite 100", 2050, 3.75, "NNN", 120, ""],
    ]);
    const up = await upload(bizId, "lorimer.xlsx", file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // The reader's program writes each row in our field names, the hood as his field.
    const lorimer = { town: "San Carlos", zip: "94070", leaseStructure: "NNN", basis: "NNN" };
    read.forUpload.set(up.id, { spaces: jsonl([
      { ...lorimer, address: "633 Lorimer St", space: "Suite A", sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25, parkingSpaces: 600, custom: { hoodInstalled: true } },
      { ...lorimer, address: "637 Lorimer St", space: "Suite 100", sfMin: 2050, sfMax: 2050, rentMin: 3.75, rentMax: 3.75, parkingSpaces: 120 },
    ]), about: aboutOf(2, [{ key: "hoodInstalled", label: "Hood installed", type: "boolean" }]) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the Lorimer export");
    const l = await until("the export", () => rows<{ id: number; address: string }>(`select id, address from listings where "businessId" = $1 order by id`, [bizId]), (r) => r.length === 2);
    listingId = l.find((x) => x.address === "633 Lorimer St")!.id;
    await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Wrenfield Coffee" }, sizeMinSf: 2500, sizeMaxSf: 3500, areas: ["San Carlos"],
      uses: ["retail"], said: "Wrenfield Coffee wants 2,500 to 3,500 SF in San Carlos", stated: ["sizeMinSf", "sizeMaxSf", "areas", "uses"] } }, "Wrenfield Coffee wants 2,500 to 3,500 SF in San Carlos");
    const s = await one<{ id: number; clientContactId: number }>(`select id, "clientContactId" from searches where "businessId" = $1`, [bizId]);
    searchId = s.id; clientId = Number(s.clientContactId);
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Wrenfield Coffee at 633 Lorimer St", clientId, searchId, marketListingId: listingId } }, "open a deal for Wrenfield on 633 Lorimer");
    const d = await one<{ id: number; propertyId: number }>(`select id, "propertyId" from deals where "businessId" = $1`, [bizId]);
    dealId = d.id; propertyId = Number(d.propertyId);
    await tool(bizId, "change_record", { kind: "termsRound", op: "propose", patch: { dealId, authoredBy: "us", baseRate: "$4.00 NNN", baseRateValue: 4, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn",
      term: "10 years", termValue: 10, termUnit: "years", freeRent: "9 months", freeRentValue: 9, freeRentUnit: "months" } }, "we offered $4.00 NNN, 10 years, 9 months free");
    // THE NEW CONVERSATION: no module of the first survives.
    vi.resetModules();
  });

  // The one read's answer: its rows as data, the first line; what it says beside them after.
  const data = (t: string) => JSON.parse(t.split("\n")[0]) as { rows?: Array<{ id: number; label: string; fields: Record<string, { value: unknown; unit?: string | null; basis?: string | null }> }>; groups?: Array<{ value: number }>; total?: number };

  it("E1 the listing, by its id, with its typed facts and his field, as on file", async () => {
    const l = await one<Record<string, unknown>>(`select * from listings where id = $1`, [listingId]);
    const out = await tool(bizId, "query_records", { kind: "market_listing", text: "633 Lorimer", select: ["sfMin", "rentMonthMin", "rentMin", "leaseBasis", "parkingSpaces"] }, "what do we have at 633 Lorimer?");
    const r = data(out.text).rows!;
    expect(r.map((x) => x.id)).toEqual([listingId]);
    expect(r[0].fields.sfMin.value).toBe(3172);
    expect(r[0].fields.rentMin.value).toBe(4.25);
    expect(String(r[0].fields.leaseBasis.value)).toMatch(/NNN/i);
    expect(r[0].fields.parkingSpaces.value).toBe(Number(l.parkingSpaces));
    // His hood is an extra of the listing now (the upload pipeline makes no field: the owner, 10-22), typed by its entry.
    expect((l.extras as Record<string, { value: unknown }>).hoodInstalled.value).toBe(true);
  });

  it("E2 the deal with its client, listing and building, each by its id", async () => {
    const out = await tool(bizId, "query_records", { kind: "deal", text: "Wrenfield", select: ["title", "marketListingId", "propertyId"] }, "where are we with Wrenfield?");
    expect(data(out.text).rows!.map((x) => x.id)).toContain(dealId);
    const d = await one<Record<string, unknown>>(`select * from deals where id = $1`, [dealId]);
    expect(Number(d.marketListingId)).toBe(listingId);
    const p = await one<{ address: string }>(`select address from properties where id = $1`, [propertyId]);
    const b = await tool(bizId, "query_records", { kind: "property", ids: [propertyId], select: ["address"] }, "its building");
    expect(data(b.text).rows![0].fields.address.value).toBe(p.address);
    const parties = await rows<{ contactId: number; role: string }>(`select "contactId", role from "dealParties" where "dealId" = $1 and "removedAt" is null`, [dealId]);
    expect(parties.find((x) => x.role === "tenant")?.contactId).toBe(clientId);
  });

  it("E3 the round's terms, each figure with its unit and basis, as stored", async () => {
    const t = await one<Record<string, unknown>>(`select * from "dealTerms" where "dealId" = $1 order by version desc limit 1`, [dealId]);
    const out = await tool(bizId, "query_records", { kind: "termsRound", where: [{ field: "dealId", op: "eq", value: dealId }], select: ["baseRate", "term", "freeRent"] }, "what did we offer Wrenfield?");
    expect(Number(t.baseRateValue)).toBe(4);
    const f = data(out.text).rows![0].fields;
    expect(f.baseRate.value).toBe(4);
    expect(String(f.baseRate.basis)).toMatch(/NNN/i);
    expect(f.term).toMatchObject({ value: 10, unit: "years" });
    expect(f.freeRent).toMatchObject({ value: 9, unit: "months" });
  });

  it("E4 a count and a sum by the one read equal the database's own", async () => {
    const db = await one<{ n: number; sf: number }>(`select count(*)::int n, sum("sfMin")::int sf from listings where "businessId" = $1 and "removedAt" is null and town = 'San Carlos'`, [bizId]);
    const n = await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "town", op: "in", value: ["San Carlos"] }], aggregate: { measure: "count" } }, "how many listings in San Carlos?");
    expect(data(n.text).groups![0].value).toBe(db.n);
    const sum = await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "town", op: "in", value: ["San Carlos"] }], aggregate: { measure: "sum", field: "sfMin" } }, "total SF on the market in San Carlos");
    expect(data(sum.text).groups![0].value).toBe(db.sf);
  });

  it("E5 the client's search, by its client, with its needs as typed", async () => {
    const out = await tool(bizId, "query_records", { kind: "client_search", ids: [searchId], select: ["sizeMinSf", "sizeMaxSf"] }, "what is Wrenfield looking for?");
    const r = data(out.text).rows!;
    expect(r.map((x) => x.id)).toEqual([searchId]);
    expect(r[0].fields.sizeMinSf.value).toBe(2500);
    expect(r[0].fields.sizeMaxSf.value).toBe(3500);
  });

  it("E6 another account sees none of it (the tenant wall)", async () => {
    const { bizId: other } = await newBusiness("e-other");
    const out = await tool(other, "query_records", { kind: "market_listing", text: "633 Lorimer" }, "633 Lorimer?");
    expect(data(out.text).rows).toEqual([]);
    const d = await tool(other, "query_records", { kind: "deal", ids: [dealId] }, "Wrenfield?");
    expect(data(d.text).rows).toEqual([]);
  });
});
