// W1's first run of the new query_records on a throwaway database: the catalog, typed conditions, the whole query
// turned back for one bad condition, an added field, and the two link paths (suite -> building -> owner; client -> search -> deal).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { aboutOf, jsonl } from "./reportStandIn";
import { newBusiness, one, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

let bizId = 0, listing633 = 0;
const q = async (args: Record<string, unknown>) => {
  const { recordsFor } = await import("../../server/verticalModule");
  const { execQueryRecordsTyped } = await import("../../server/records/queryRecords");
  const { withBusinessScope } = await import("../../server/tenant");
  return withBusinessScope(bizId, async () => execQueryRecordsTyped(bizId, args as never, await recordsFor(bizId)));
};
const ids = (o: unknown) => ((o as { rows?: Array<{ id: number }> }).rows ?? []).map((r) => r.id);

describe("W1 smoke: query_records", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("w1"));
    const up = await upload(bizId, "retail.xlsx", await xlsx("Retail", ["Address"], [["633 Lorimer St"]]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const r = { town: "San Carlos", zip: "94070", leaseStructure: "NNN", basis: "NNN", spaceUse: "Retail" };
    read.forUpload.set(up.id, { spaces: jsonl([
      { ...r, address: "633 Lorimer St", space: "Suite A", sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25 },
      { ...r, address: "637 Lorimer St", space: "Suite 100", sfMin: 2050, sfMax: 2050, rentMin: 3.75, rentMax: 3.75 },
      { ...r, address: "1201 San Carlos Ave", sfMin: 9000, sfMax: 9000 },
    ]), about: aboutOf(3) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "my export");
    const l = await until("the export", () => rows<{ id: number; address: string }>(`select id, address from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId]), (x) => x.length === 3);
    listing633 = l.find((x) => x.address === "633 Lorimer St")!.id;
    await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Kestrel Bakery" }, sizeMinSf: 2500, sizeMaxSf: 3500, areas: ["San Carlos"], stated: ["sizeMinSf", "sizeMaxSf", "areas"], said: "2,500 to 3,500 SF in San Carlos" } }, "new client");
    const s = await one<{ id: number; clientContactId: number }>(`select id, "clientContactId" from searches where "businessId" = $1`, [bizId]);
    // A deal is opened by the strict open_deal tool (change_record no longer takes op open_deal), tied to the search and the listing.
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const searchKey = OPEN_DEAL_FACT_NAMES.find((k) => /search/i.test(k));
    expect(searchKey, OPEN_DEAL_FACT_NAMES.join(",")).toBeTruthy();
    facts[searchKey!] = [s.id];
    console.log("DEAL", (await tool(bizId, "open_deal", { clientId: [s.clientContactId], clientSaid: [], kind: "tenant_rep", listingIds: [listing633], facts }, "open a deal")).text.slice(0, 200));
    const p = await one<{ propertyId: number }>(`select "propertyId" from listings where id = $1`, [listing633]);
    console.log("OWNER", (await tool(bizId, "change_record", { kind: "property", targetId: p.propertyId, op: "owner", patch: { owner: "Linnet Row Holdings" } }, "Linnet owns it")).text.slice(0, 200));
    console.log("FIELD", (await tool(bizId, "change_record", { kind: "market_listing", targetId: listing633, op: "set_field", patch: { key: "powerAmps", label: "power", type: "integer", unit: "amps", value: 400, provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "400 amps")).text.slice(0, 200));
  });

  it("describe lists the contract fields with their counts", async () => {
    const o = await q({ kind: "market_listing", describe: true }) as { catalog: Array<{ field: string; records: number; added?: boolean }> };
    console.log("CATALOG", JSON.stringify(o).slice(0, 600));
    expect(o.catalog.find((f) => f.field === "sfMax")?.records).toBe(3);
    // powerAmps is a column of the listing contract now (migration 0110), not a field added in chat.
    expect(o.catalog.find((f) => f.field === "powerAmps")).toMatchObject({ records: 1 });
    expect(o.catalog.find((f) => f.field === "powerAmps")?.added).toBeFalsy();
  });

  it("a typed condition", async () => {
    const o = await q({ kind: "market_listing", where: [{ field: "sfMax", op: "gte", value: 3000 }], select: ["address", "sfMax", "rentMonthMin"], sort: [{ field: "sfMax", dir: "desc" }] });
    console.log("GTE", JSON.stringify(o).slice(0, 800));
    expect(ids(o).length).toBe(2);
  });

  it("one bad condition turns back the whole query, each reason named", async () => {
    const o = await q({ kind: "market_listing", where: [{ field: "nope", op: "eq", value: 1 }, { field: "sfMax", op: "contains", value: "x" }, { field: "sfMax", op: "gte", value: 3000 }] });
    console.log("REFUSED", JSON.stringify(o));
    expect((o as { refused: string[] }).refused.length).toBeGreaterThanOrEqual(2);
  });

  it("an added field, typed; a different unit refused", async () => {
    const o = await q({ kind: "market_listing", where: [{ field: "powerAmps", op: "gte", value: 300, unit: "amps" }], select: ["address", "powerAmps"] });
    console.log("ADDED", JSON.stringify(o).slice(0, 600));
    expect(ids(o)).toEqual([listing633]);
    const bad = await q({ kind: "market_listing", where: [{ field: "powerAmps", op: "gte", value: 300, unit: "volts" }] });
    expect((bad as { refused: string[] }).refused.length).toBe(1);
  });

  it("suite -> building -> owner, through the links", async () => {
    // A name is the contact's identity field, so it is compared whole with eq (contains is refused on an identity).
    const o = await q({ kind: "market_listing", where: [{ field: "propertyId.ownerContactId.name", op: "eq", value: "Linnet Row Holdings" }], select: ["address", "space"] });
    console.log("LINK1", JSON.stringify(o).slice(0, 600));
    expect(ids(o)).toEqual([listing633]);
  });

  it("client -> requirement -> deal, through the links", async () => {
    const o = await q({ kind: "deal", where: [{ field: "client_search:dealId.clientContactId.name", op: "eq", value: "Kestrel Bakery" }], select: ["title"] });
    console.log("LINK2", JSON.stringify(o).slice(0, 600));
    expect(ids(o).length).toBe(1);
  });
});
