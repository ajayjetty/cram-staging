/**
 * SCENARIO B, MULTIPLE REPORTS (the owner's order, 10-20): the same listing comes from two reports, the second with extra facts,
 * blanks and one conflict; then a third says the hood was removed. Nothing is lost, the new is added, conflicts are traceable
 * (before, given, source), no duplicate is made, and the order the files came in does not flip a stored value.
 * Regression tests of FINDINGS T-7 (a blank in a re-read cleared the owner's "Hood installed: yes") and T-8 (typed columns
 * rebuilt from the newest reading, empties included, so 633 Lorimer's opex flipped with upload order). Rule 4: the same space
 * from a report and from a spreadsheet is one listing, whatever its contact text.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { customValues, newBusiness, one, pdf, rows, tool, until, upload, xlsx } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { jsonl, read } from "./reportStandIn";

const BUILDING = { ref: "b1", address: "633 Lorimer St", city: "San Carlos", state: "CA", postcode: "94070" };
const HOOD = { key: "hoodInstalled", label: "Hood installed", type: "boolean" };
const TRAP = { key: "greaseTrapInstalled", label: "Grease trap installed", type: "boolean" };
const base = { listing: "1", page: 1, pages: [1], address: "633 Lorimer St", city: "San Carlos", postcode: "94070", building: "b1", space: "Suite A",
  sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25, leaseStructure: "NNN", basis: "NNN", leasingCompany: "Harbor Retail Advisors", contact: "Dana Whitlock" };
const about = (fields: unknown[]) => JSON.stringify({ report: "listings", listings: 1, spaces: 1, buildings: [BUILDING], fields, unsure: [] });

type Job = { id: number; status: string; result: Record<string, unknown> | null; error: string | null };
async function readPdf(bizId: number, name: string, line: Record<string, unknown>, fields: unknown[]): Promise<{ docId: number; job: Job }> {
  const up = await upload(bizId, name, await pdf([[`${name}`, "1. 633 Lorimer St, San Carlos, CA 94070", `Suite A 3,172 SF $4.25/SF/MO NNN ${Date.now()}`]]), "application/pdf");
  const before = (await rows<{ id: number }>(`select coalesce(max(id), 0) id from jobs where "businessId" = $1`, [bizId]))[0].id;
  read.queue.push({ spaces: jsonl([line]), about: about(fields) });
  await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, `here's ${name}`);
  const job = await until(`the read of ${name}`, () => rows<Job>(`select id, status, result, error from jobs where "businessId" = $1 and kind = 'document' and id > $2 order by id desc limit 1`, [bizId, before]),
    (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000).then((r) => r[0]);
  return { docId: up.id, job };
}
const live = (bizId: number) => rows<Record<string, unknown> & { id: number }>(`select * from listings where "businessId" = $1 and "removedAt" is null order by id`, [bizId]);

describe("B: the same listing from two reports, then a third", () => {
  let bizId = 0, listingId = 0;
  let rr2: { docId: number; job: Job }, rr3: { docId: number; job: Job };

  beforeAll(async () => {
    ({ bizId } = await newBusiness("b"));
    // RR2: hood yes, parking 600, no CAM printed.
    rr2 = await readPdf(bizId, "RetailReport2.pdf", { ...base, parking: 600, custom: { hoodInstalled: true } }, [HOOD]);
    // RR3: CAM 1.45 (new), no hood printed (blank), parking 580 (a conflict), a grease trap (new field).
    rr3 = await readPdf(bizId, "RetailReport3.pdf", { ...base, opex: 1.45, parking: 580, custom: { greaseTrapInstalled: true } }, [TRAP]);
    listingId = (await live(bizId))[0]?.id ?? 0;
  });

  it("B1 both reads finished; one listing, not two", async () => {
    expect([rr2.job.status, rr3.job.status], `${rr2.job.error ?? ""} ${rr3.job.error ?? ""}`).toEqual(["done", "done"]);
    expect((await live(bizId)).length).toBe(1);
    expect(rr3.job.result?.listingsMade).toBe(0);
    expect(rr3.job.result?.listingsUpdated).toBe(1);
  });

  it("B2 nothing lost: the newer report's parking is current (the owner's decision, 10-22); RR2's hood stays; RR3's CAM and grease trap are added", async () => {
    const l = await one<Record<string, unknown>>(`select * from listings where id = $1`, [listingId]);
    expect(Number(l.opexMonth)).toBe(1.45);
    expect(Number(l.parkingSpaces), "the newer report wins (RR3, uploaded after RR2)").toBe(580);
    // His facts no fixed column holds are the listing's extras now, kept by key (the owner, 10-22).
    const x = l.extras as Record<string, { value: unknown }>;
    expect(x.hoodInstalled?.value, "T-7: a report that states no hood never clears it").toBe(true);
    expect(x.greaseTrapInstalled?.value).toBe(true);
  });

  it("B3 the conflict is traceable: the listing has the newer report's 580 from RR3; RR2's 600 stays on its own reading", async () => {
    const l = await one<{ parkingSpaces: number; lastDocumentId: number }>(`select "parkingSpaces", "lastDocumentId" from listings where id = $1`, [listingId]);
    expect({ parking: Number(l.parkingSpaces), from: Number(l.lastDocumentId) }).toEqual({ parking: 580, from: rr3.docId });
    const h = await one<{ parkingSpaces: number }>(`select "parkingSpaces" from "listingHistory" where "businessId" = $1 and "documentId" = $2`, [bizId, rr2.docId]);
    expect(Number(h.parkingSpaces)).toBe(600);
  });

  it("B4 each report's own reading is kept with its own values (provenance)", async () => {
    const h = await rows<{ documentId: number; opexMonth: number | null; parkingSpaces: number | null }>(`select "documentId", "opexMonth", "parkingSpaces" from "listingHistory" where "businessId" = $1 and "removedAt" is null order by "documentId"`, [bizId]);
    expect(h.map((r) => [Number(r.documentId), r.opexMonth == null ? null : Number(r.opexMonth), Number(r.parkingSpaces)])).toEqual([[rr2.docId, null, 600], [rr3.docId, 1.45, 580]]);
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8): a report's later claim on his field made from a report, noted beside the value on file (custom fields); the extras keep each key's value on file, the report's own reading keeps its own. The upload pipeline's own test: b-two-reports B2, B4
  it.skip("B5 import C, the hood removed: the new assertion is recorded, the earlier value and its source kept", async () => {
    const rr4 = await readPdf(bizId, "RetailReport4.pdf", { ...base, custom: { hoodInstalled: false } }, [HOOD]);
    expect(rr4.job.status, rr4.job.error ?? "").toBe("done");
    const v = await customValues(bizId, "market_listing", listingId);
    const all = await rows<{ valueBool: boolean | null; current: boolean }>(`select v."valueBool", v.current from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where v."businessId" = $1 and v."recordId" = $2 and d.key = 'hoodInstalled' order by v.id`, [bizId, listingId]);
    const noted = await rows<{ patch: unknown; before: unknown; said: string | null }>(`select patch, before, said from "recordChanges" where "businessId" = $1 and op = 'differs' and said like '%RetailReport4%'`, [bizId]);
    // The conflict policy: the value on file stays (true) and the report's false is kept as its own noted claim, with its source.
    const hoodClaims = noted.filter((r) => JSON.stringify(r.patch).includes("hoodInstalled") && JSON.stringify(r.patch).includes("false"));
    expect({ current: v.hoodInstalled?.valueBool, claims: hoodClaims.length, kept: all.some((r) => r.valueBool === true) }).toEqual({ current: true, claims: 1, kept: true });
  });

  // OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 6, 8): his chat correction of a field made from a report (set_field hoodInstalled); an upload's extra is not a field of his until chat moves over (UPLOAD-PLAN concern 5). The upload pipeline's own test: none yet: chat writes are untouched
  it.skip("B6 the owner's correction still works: he says it was removed, and that is what is on file", async () => {
    const out = await tool(bizId, "change_record", { kind: "market_listing", targetId: listingId, op: "set_field", patch: { key: "hoodInstalled", value: false, provenance: "stated" } }, "the hood at 633 Lorimer Suite A was taken out");
    const v = await customValues(bizId, "market_listing", listingId);
    expect(v.hoodInstalled?.valueBool, out.text).toBe(false);
  });

  it("B7 (T-8) RR3 first, then RR2: the newer (RR2) is current, and a value it does not state (CAM 1.45) is kept from RR3", async () => {
    const { bizId: b } = await newBusiness("b7");
    await readPdf(b, "RetailReport3.pdf", { ...base, opex: 1.45, parking: 580 }, []);
    await readPdf(b, "RetailReport2.pdf", { ...base, parking: 600, custom: { hoodInstalled: true } }, [HOOD]);
    const l = await live(b);
    expect(l.length).toBe(1);
    expect(Number(l[0].opexMonth)).toBe(1.45);
    expect(Number(l[0].parkingSpaces), "the newer report wins (the owner's decision, 10-22)").toBe(600);
  });

  it("B8 (Rule 4) the same space from his spreadsheet is the same listing, though the contact is written another way", async () => {
    const file = await xlsx("Availability", ["Address", "City", "Zip", "Suite", "Available SF", "Rent", "Lease Type", "Listing Company", "Contact"],
      [["633 Lorimer St", "San Carlos", "94070", "Suite A", 3172, 4.25, "NNN", "Harbor Retail Advisors", "Dana Whitlock, Harbor Retail"]]);
    const up = await upload(bizId, "lorimer-export.xlsx", file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    read.forUpload.set(up.id, { spaces: jsonl([{ address: "633 Lorimer St", town: "San Carlos", zip: "94070", space: "Suite A", sfMin: 3172, sfMax: 3172, rentMin: 4.25, rentMax: 4.25,
      leaseStructure: "NNN", basis: "NNN", leasingCompany: "Harbor Retail Advisors", contact: "Dana Whitlock, Harbor Retail" }]), about: JSON.stringify({ report: "listings", listings: 1, spaces: 1, buildings: [], fields: [] }) });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the export with Lorimer");
    await until("the export's import", () => rows(`select id from "listingHistory" where "businessId" = $1 and "documentId" = $2`, [bizId, up.id]), (r) => r.length > 0);
    const l = await live(bizId);
    expect(l.map((x) => `${x.address}|${x.space}`), "one listing for 633 Lorimer Suite A").toEqual(["633 Lorimer St|Suite A"]);
  });
});
