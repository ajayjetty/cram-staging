/**
 * F7/01: EVERY NEW FACT OF A SPREADSHEET READ IS A TYPED FIELD, ON ITS RECORD (the owner, 10-19: any new fact becomes a typed field;
 * the bridge run of 10-22: power, parking ratio, zoning, frontage and email were named "none" and kept as words on every suite, 3x
 * per building; check B said "2495 kept as words"). No model: the stand-in hands over listings.xlsx (a Listings sheet and a
 * Properties sheet, as Retail_Leasing_Stress_Realistic_2026.pdf's read wrote it) and columns.json as Claude now names it. Expected:
 *  - the instruction asks for each column's record and a new field for a fact none of ours holds, never "none";
 *  - power, parking ratio, frontage (number, with their units) and zoning (text by nature), which Claude names the property's, are
 *    fields of his buildings, each value typed on the building once, and on no suite;
 *  - the email is the listing's own contact email (0095), typed as an address on each suite, no field of his;
 *  - each suite reads its building's power (N1): "at least 300 amps" finds the second building's three suites;
 *  - check B finds no value kept as words; with the same columns named "none" (the read before), it finds the frontage on every
 *    suite, and the read names each "none" column.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";
import { valuesAsWords } from "../../server/typedValuesCheck";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const PROPERTIES = [
  { listing: "PR-26001", Address: "100 El Paseo Real", City: "San Carlos", State: "CA", Parking: "2.0 / 1,000 SF", Zoning: "Commercial Retail", Frontage: "55 ft", Power: "200 A", "Leasing Contact": "Morgan Lee", Phone: "(650) 555-1000", Email: "leasing001@example.com" },
  { listing: "PR-26002", Address: "113 California Drive", City: "Redwood City", State: "CA", Parking: "3.1 / 1,000 SF", Zoning: "Neighborhood Commercial", Frontage: "58 ft", Power: "400 A", "Leasing Contact": "Taylor Kim", Phone: "(650) 555-1001", Email: "leasing002@example.com" },
];
const SUITES = [
  ["PR-26001", "100A", "950", "$2.15"], ["PR-26001", "200A", "1,361", "$2.92"], ["PR-26001", "300A", "1,772", "$3.69"],
  ["PR-26002", "100B", "1,087", "$4.24"], ["PR-26002", "200B", "1,498", "$3.10"], ["PR-26002", "300B", "1,909", "$2.75"],
];
const LINES = [
  ...PROPERTIES.flatMap(({ listing, ...printed }) => [
    { listing, level: "building", printed },
    ...SUITES.filter((s) => s[0] === listing).map(([, Suite, area, rent]) => ({ listing, level: "space", printed: { Suite, "Area SF": area, "Ask $/SF/MO": rent } })),
  ]),
];
const OURS = [{ label: "Address", field: "address" }, { label: "City", field: "town" }, { label: "State", field: "state" }, { label: "Suite", field: "space" },
  { label: "Area SF", field: "sfMin" }, { label: "Ask $/SF/MO", field: "rentMin", unit: "usd_per_sf_per_month" }, { label: "Leasing Contact", field: "contact" }, { label: "Phone", field: "contactPhone" }, { label: "Email", field: "contactEmail" }];
/** The new fields as Claude names them now: each with its record, type, unit and one line of what it holds. */
const NEW = [
  { label: "Parking", record: "property", field: "parkingRatio", fieldLabel: "Parking ratio", type: "number", unit: "spaces_per_1000_sf", differentFrom: "parking spaces per 1,000 SF of building, a ratio; parkingSpaces is a count of spaces", meanings: { "2.0 / 1,000 SF": 2, "3.1 / 1,000 SF": 3.1 } },
  { label: "Zoning", record: "property", field: "zoningClass", fieldLabel: "Zoning", type: "text", textByNature: true, differentFrom: "the zoning class of the parcel, words; no field holds zoning" },
  { label: "Frontage", record: "property", field: "frontageFt", fieldLabel: "Street frontage", type: "number", unit: "ft", differentFrom: "the building's street frontage in feet; clearHeightFt is a height" },
  { label: "Power", record: "property", field: "powerAmps", fieldLabel: "Power", type: "number", unit: "amps", differentFrom: "the electrical service in amps; no field holds power" },
];

async function readIt(label: string, labels: unknown[]): Promise<number> {
  const { bizId } = await newBusiness(label);
  const up = await upload(bizId, "Retail_Leasing_Stress_Realistic_2026.pdf", await pdf([["PR-26001 100 El Paseo Real, San Carlos", "PR-26002 113 California Drive, Redwood City"]]), "application/pdf");
  read.forUpload.set(up.id, { rows: LINES.map((l) => JSON.stringify(l)).join("\n"), labels: JSON.stringify({ report: "listings", listings: 2, spaces: 6, sale: false, labels }) });
  await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the retail report");
  await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
  return bizId;
}

// OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8, 24): a new fact made a typed field of his listings or buildings at read time (defineCustomField); a fact no fixed column holds is an extra now. The upload pipeline's own test: u-test1-extras.test.ts
describe.skip("F7/01: a new fact is a typed field on its record", () => {
  it("the instruction asks for each column's record and a new field, never none", () => {
    return import("../../server/verticals/realestate/reportSpaces").then(({ sheetInstruction }) => {
      const s = sheetInstruction(1, "r.pdf", "r.pdf", "PDF", []);
      expect(s).toContain(`"record":"space" or "property"`);
      expect(s).toContain(`a NEW field for a fact none holds`);
      expect(s).not.toContain(`or "none"`);
    });
  });

  it("stores power, parking, zoning and frontage on each building once, typed, and the email on each suite", async () => {
    const bizId = await readIt("f701", [...OURS, ...NEW]);
    const listings = await rows<{ id: number; space: string; propertyId: number; contactEmail: string | null }>(`select id, space, "propertyId", "contactEmail" from listings where "businessId" = $1 order by space`, [bizId]);
    expect(listings.length).toBe(6);
    const buildings = await rows<{ id: number; address: string }>(`select id, address from properties where "businessId" = $1 order by address`, [bizId]);
    expect(buildings.map((b) => b.address)).toEqual(["100 El Paseo Real", "113 California Drive"]);

    const defs = await rows<{ entity: string; key: string; type: string; unit: string | null }>(`select entity, key, type, unit from "entityAttributeDefs" where "businessId" = $1 order by entity, key`, [bizId]);
    expect(defs).toEqual([
      { entity: "property", key: "frontageFt", type: "number", unit: "ft" },
      { entity: "property", key: "parkingRatio", type: "number", unit: "spaces_per_1000_sf" },
      { entity: "property", key: "powerAmps", type: "number", unit: "amps" },
      { entity: "property", key: "zoningClass", type: "text", unit: null },
    ]);
    const values = await rows<{ entity: string; recordId: number; key: string; n: string | null; unit: string | null; text: string | null }>(`select v.entity, v."recordId", d.key, v."valueNumber" as n, v."valueUnit" as unit, v."valueText" as text
      from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where v."businessId" = $1 and v.current order by v.entity, v."recordId", d.key`, [bizId]);
    const onBuilding = (id: number) => Object.fromEntries(values.filter((v) => v.entity === "property" && v.recordId === id).map((v) => [v.key, v.n != null ? [Number(v.n), v.unit] : v.text]));
    expect(onBuilding(buildings[0].id)).toEqual({ frontageFt: [55, "ft"], parkingRatio: [2, "spaces_per_1000_sf"], powerAmps: [200, "amps"], zoningClass: "Commercial Retail" });
    expect(onBuilding(buildings[1].id)).toEqual({ frontageFt: [58, "ft"], parkingRatio: [3.1, "spaces_per_1000_sf"], powerAmps: [400, "amps"], zoningClass: "Neighborhood Commercial" });
    // Once per building: no suite holds a building fact; each holds its contact's email in the listing's own column (0095).
    const onSuites = values.filter((v) => v.entity === "market_listing");
    expect(onSuites).toEqual([]);
    expect(listings.map((l) => [l.space, l.contactEmail])).toEqual([
      ["100A", "leasing001@example.com"], ["100B", "leasing002@example.com"], ["200A", "leasing001@example.com"],
      ["200B", "leasing002@example.com"], ["300A", "leasing001@example.com"], ["300B", "leasing002@example.com"],
    ]);
    const asWords = await rows<{ heading: string }>(`select distinct heading from "listingCells" where "businessId" = $1 and "removedAt" is null and heading in ('Parking', 'Zoning', 'Frontage', 'Power', 'Email')`, [bizId]);
    expect(asWords).toEqual([]);

    // Each suite reads its building's power (N1).
    const found = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "powerAmps", op: "gte", value: 300 }], select: ["space", "powerAmps"], sort: [{ field: "space", dir: "asc" }] }, "spaces with at least 300 amps")).text.split("\n")[0]);
    expect(found.rows.map((r: { fields: { space: { value: unknown }; powerAmps: { value: number; of?: string } } }) => [r.fields.space.value, r.fields.powerAmps.value, r.fields.powerAmps.of])).toEqual([["100B", 400, "the building"], ["200B", 400, "the building"], ["300B", 400, "the building"]]);

    const b = await valuesAsWords(bizId);
    console.log(`[F7/01 after] check B: ${b.length} kept as words`);
    expect(b).toEqual([]);
  });

  it("before: the same columns named none are kept as words on every suite, and named", async () => {
    const bizId = await readIt("f701b", [...OURS, ...NEW.map((l) => ({ label: l.label, field: "none" }))]);
    expect((await rows(`select id from "entityAttributeDefs" where "businessId" = $1`, [bizId])).length).toBe(0);
    const b = await valuesAsWords(bizId);
    console.log(`[F7/01 before] check B: ${b.length} kept as words\n  ${b.map((v) => `${v.entity} #${v.recordId} ${v.field}: "${v.value}" is ${v.kind}`).join("\n  ")}`);
    expect(b.length).toBeGreaterThan(0);
    expect(b.every((v) => v.entity === "listingCell" && /^5[58] ft$/.test(v.value))).toBe(true);
    const job = await one<{ result: { notTaken?: string[] } }>(`select result from jobs where "businessId" = $1 and kind = 'document' order by id desc limit 1`, [bizId]);
    const said = JSON.stringify(job.result);
    for (const l of NEW) expect(said).toContain(`the label \\"${l.label}\\" is named no field`);
  });
});
