/**
 * A FIELD MADE WHILE A READ RUNS IS CHECKED AS IT IS ON FILE; CHECK C COUNTS CELLS NOT READ (pass 2, N5, 10-21: upload #448's import
 * made greaseDuctStatus, one of "Yes", "No", "Unknown", 154 s into the read of #450, whose program named the same key one of "yes",
 * "no", "unknown"; its checks passed against the fields of its start, all 39 suites' values were refused at the save as "not one
 * of Yes, No, Unknown", and check C said nothing). No model: the read's files stood in. Expected:
 *  - the check names each value the field on file does not take; the fixed files land Yes and No on the two suites;
 *  - a read whose program is not fixed keeps those cells as written, and check C names each as "not read".
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const labelsOf = (choices: string[], meanings: Record<string, string>) => JSON.stringify({ report: "listings", listings: 2, spaces: 2, sale: false, unsure: [], labels: [
  { label: "Address", field: "address" }, { label: "ZIP", field: "zip" }, { label: "Suite", field: "space" },
  { label: "Grease duct", field: "greaseDuctStatus", type: "enum", choices, fieldLabel: "Grease duct (yes, no or unknown)", meanings, differentFrom: "a fact of the test's own that no field holds" },
  { label: "Duct size", field: "greaseDuctInches", type: "number", unit: "inches", fieldLabel: "Grease duct size", differentFrom: "a fact of the test's own that no field holds" }] });
const lines = [
  { page: 1, listing: "1", level: "building", printed: { Address: "1160 Midvale Road", ZIP: "94063" } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "A", "Grease duct": "Yes - 12 inch" } },
  { page: 1, listing: "2", level: "building", printed: { Address: "1179 Broadway", ZIP: "94063" } },
  { page: 1, listing: "2", level: "space", printed: { Suite: "B", "Grease duct": "No", "Duct size": "about a foot" } },
].map((l) => JSON.stringify(l)).join("\n");
const own = labelsOf(["yes", "no", "unknown"], { "Yes - 12 inch": "yes", No: "no" });

/** Another import makes the field meanwhile, as #448's did: one of "Yes", "No", "Unknown". */
const madeElsewhere = (bizId: number) => async () => {
  const { withBusinessScope } = await import("../../server/tenant");
  await withBusinessScope(bizId, async () => {
    const { MARKET_LISTING } = await import("../../server/verticals/realestate/entities");
    const { defineCustomField } = await import("../../server/entities/store");
    const made = await defineCustomField(bizId, MARKET_LISTING, { key: "greaseDuctStatus", label: "Grease duct (yes, no or as printed)", type: "enum", choices: ["Yes", "No", "Unknown"], differentFrom: "a fact of the test's own that no field holds" } as never, { said: "import of 01_Retail_Mixed_Rent_Basis.pdf" });
    if (!made.ok) throw new Error(made.refused);
  });
};

async function readOf(label: string, fix: boolean): Promise<{ bizId: number; docId: number }> {
  const { bizId } = await newBusiness(label);
  const up = await upload(bizId, "04_Medical_Restaurant_Specialty.pdf", await pdf([["1. 1160 Midvale Road 94063", "Grease duct Yes - 12 inch", "2. 1179 Broadway 94063", "Grease duct No"]]), "application/pdf");
  read.forUpload.set(up.id, { rows: lines, labels: own, program: "# the program of 450\n" });
  read.meanwhile.set(up.id, madeElsewhere(bizId));
  if (fix) read.fixFor.set(up.id, { rows: lines, labels: labelsOf(["Yes", "No", "Unknown"], { "Yes - 12 inch": "Yes", No: "No" }), program: "# the program of 450, fixed\n" });
  await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the restaurant report");
  await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
  return { bizId, docId: up.id };
}

const held = (bizId: number) => rows<{ address: string; v: string }>(`select l.address, v."valueEnum" as v from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" join listings l on l.id = v."recordId"
  where v."businessId" = $1 and d.key = 'greaseDuctStatus' and v.current order by l.address`, [bizId]);

// OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 8, 19, 27): a field of his made while a read runs, its new choices kept (custom fields, newWordsSaid, check C); the pipeline makes no field. The upload pipeline's own test: u-test1-extras.test.ts
describe.skip("N5: a field made while a read runs", () => {
  it("a read not fixed keeps its new choices on the field (item 10); check C names each cell not read", async () => {
    const { bizId, docId } = await readOf("n5b", false);
    // Never refused for being new: "yes" and "no" are the field's choices now, each kept with where it was first used.
    expect(await held(bizId)).toEqual([{ address: "1160 Midvale Road", v: "yes" }, { address: "1179 Broadway", v: "no" }]);
    const def = (await rows<{ enumValues: string[] }>(`select "enumValues" from "entityAttributeDefs" where "businessId" = $1 and key = 'greaseDuctStatus'`, [bizId]))[0];
    expect(def.enumValues).toEqual(["Yes", "No", "Unknown", "yes", "no"]);
    const words = await rows<{ list: string; value: string; firstKind: string }>(`select list, value, "firstKind" from "vocabularyWords" where "businessId" = $1 order by value`, [bizId]);
    expect(words).toEqual([{ list: "field:market_listing.greaseDuctStatus", value: "no", firstKind: "market_listing" }, { list: "field:market_listing.greaseDuctStatus", value: "yes", firstKind: "market_listing" }]);
    const { readCountsOf, uploadAgainstReading } = await import("../../server/verticals/realestate/uploadAgainstReading");
    const c = await uploadAgainstReading(bizId, docId, await readCountsOf(bizId, docId));
    const notRead = c.mismatches.filter((m) => m.kind === "not read").map((m) => m.said);
    expect(notRead.length, JSON.stringify(c.mismatches)).toBe(1);
    expect(notRead[0]).toContain(`1179 Broadway: Grease duct size "about a foot" kept as written, not read`);
  });
});
