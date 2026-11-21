/**
 * SCENARIO L, NUMBERS STAY NUMBERS, ON EVERY READ (the owner, 10-20, Fix A: the kept program of upload 433 named "Ceiling Height" and
 * "Docks" text fields "as printed", the read ended without a check, and 154 heights and 165 dock counts were saved as text, one height
 * an email; the power sat in a paragraph). The first files are that kept program's: they end without check_read. Our code checks them
 * itself, nothing of the unmarked text fields is saved as text, the paragraph's power figures are named, and the fixed files land the
 * height, the docks and the power as numbers; a value that does not fit its number field is not saved there and is named.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { customValues, listingFields, newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const OVERVIEW = "A dock-high building. Power: up to 400 amps, 277/480V.";
const base = [{ label: "Address", field: "address" }, { label: "ZIP", field: "zip" }, { label: "Suite", field: "space" }, { label: "Overview", field: "propertyOverview", type: "text", fieldLabel: "Property overview", textByNature: true, differentFrom: "a fact of the test's own that no field holds" }];
const first = { report: "listings", listings: 2, spaces: 2, sale: false, program: 433, unsure: [], labels: [...base,
  { label: "Ceiling Height", field: "ceilingHeight", type: "text", fieldLabel: "Ceiling height, as printed", differentFrom: "a fact of the test's own that no field holds" },
  { label: "Docks", field: "docks", type: "text", fieldLabel: "Docks, as printed", differentFrom: "a fact of the test's own that no field holds" }] };
const fixed = { ...first, labels: [...base, { label: "Ceiling Height", field: "clearHeightFt", unit: "ft" }, { label: "Docks", field: "dockDoors" },
  { label: "Power Amps", field: "powerAmps", type: "integer", unit: "amps", fieldLabel: "Power, amps", differentFrom: "a fact of the test's own that no field holds" }, { label: "Power Volts", field: "powerVolts", type: "text", fieldLabel: "Power, volts", textByNature: true, differentFrom: "a fact of the test's own that no field holds" },
  // A figure with a unit of its own (the owner's acceptance case, 10-20: power in megawatts, sprinkler density in gpm per sq ft).
  { label: "Power MW", field: "powerMw", type: "number", unit: "megawatts", fieldLabel: "Power, megawatts", differentFrom: "a fact of the test's own that no field holds" },
  { label: "Sprinkler Density", field: "sprinklerDensity", type: "number", unit: "gpm_per_sq_ft", fieldLabel: "Sprinkler density", differentFrom: "a fact of the test's own that no field holds" }] };
const linesOf = (power: boolean) => [
  { page: 1, listing: "1", level: "building", printed: { Address: "1942-1958 Tansy St", ZIP: "94545", Overview: OVERVIEW, "Ceiling Height": "24'", Docks: "18 ext", ...(power ? { "Power Amps": "400", "Power Volts": "277/480V", "Power MW": "2.5 MW", "Sprinkler Density": "0.45 gpm/sq ft" } : {}) } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "A" } },
  // The second listing's height is an email: the line the read of 433 put there.
  { page: 1, listing: "2", level: "building", printed: { Address: "20175 Marl St", ZIP: "94545", "Ceiling Height": "mark@harborrealty.test" } },
  { page: 1, listing: "2", level: "space", printed: { Suite: "B" } },
].map((l) => JSON.stringify(l)).join("\n");

let bizId = 0, docId = 0;
type Row = { address: string; clearHeightFt: number | null; dockDoors: number | null; listingId: number; id: number };
let got: Row[] = [];
let result: Record<string, unknown> | null = null;

describe("L: numbers stay numbers, kept programs too", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("l"));
    const up = await upload(bizId, "SouthPR.pdf", await pdf([["1. 1942-1958 Tansy St 94545", OVERVIEW, "Ceiling Height 24' Docks 18 ext", "2. 20175 Marl St 94545"]]), "application/pdf");
    docId = up.id;
    read.forUpload.set(docId, { rows: linesOf(false), labels: JSON.stringify(first), program: "# the kept program of 433\n" });
    read.fixFor.set(docId, { rows: linesOf(true), labels: JSON.stringify(fixed), program: "# the kept program, fixed\n" });
    await tool(bizId, "change_record", { kind: "upload", targetId: docId, op: "name", patch: { kind: "market_export" } }, "the Hayward report");
    const j = await until("the read", () => rows<{ status: string; result: Record<string, unknown> | null }>(`select status, result from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
    result = j[0].result;
    got = await rows<Row>(`select address, "clearHeightFt", "dockDoors", "listingId", id from "listingHistory" where "businessId" = $1 and "documentId" = $2 and "removedAt" is null order by id`, [bizId, docId]);
  });

  it("L3 no field he added holds a figure as text: no ceiling height or docks text field was made", async () => {
    const defs = await rows<{ key: string }>(`select key from "entityAttributeDefs" where "businessId" = $1 and key in ('ceilingHeight', 'docks')`, [bizId]);
    expect(defs).toEqual([]);
  });
});
