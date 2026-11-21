/**
 * AN UPLOAD KEEPS ITS WHOLE READING, AND A FIX TO THE SAVE SAVES IT AGAIN WITH NO MODEL CALL (item 11, the owner's yes 10-21).
 * One upload read (its files stood in) and saved; then the rows a save bug would have left (100 El Paseo Real's rent stored as
 * 0.292 a SF a month on the listing and on this file's reading, a tenth of the printed $2.92); then his own word on the other
 * listing in chat. Expected:
 *  - the read keeps its two files, every line and label as the read gave it (made by our code from Claude's workbook since 10-22,
 *    so compared value by value), no program, and the hash of the upload's text;
 *  - a save again from the kept reading, dry run: names rentMonthMin 0.292 -> 2.92, and writes nothing;
 *  - applied: the listing and its reading hold 2.92 again; his 2,100 SF stays (the file's 2,000 kept as a difference);
 *  - no model call is made by either.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { newBusiness, one, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const LABELS = JSON.stringify({ report: "listings", listings: 2, spaces: 2, sale: false, unsure: [], labels: [
  { label: "Address", field: "address" }, { label: "ZIP", field: "zip" }, { label: "City", field: "town" }, { label: "Suite", field: "space" }, { label: "SF", field: "sfMin" },
  { label: "Rent", field: "rentMin", unit: "usd_per_sf_per_month", meanings: { NNN: "NNN", MG: "Modified Gross", "Triple Net": "NNN" } }] });
const ROWS = [
  { page: 1, listing: "1", level: "building", printed: { Address: "100 El Paseo Real", ZIP: "94070", City: "San Carlos" } },
  { page: 1, listing: "1", level: "space", printed: { Suite: "200A", SF: "1,361", Rent: "$2.92/SF/MO NNN" } },
  { page: 1, listing: "2", level: "building", printed: { Address: "659 Broadway", ZIP: "94063", City: "Redwood City" } },
  { page: 1, listing: "2", level: "space", printed: { Suite: "100D", SF: "2,000", Rent: "$2.15/SF/MO MG" } },
].map((l) => JSON.stringify(l)).join("\n");

// OLD UPLOAD PATH (UPLOAD-PLAN, the owner's approval 10-22; removal list item 31): the old read's kept rows.jsonl and labels.json saved again (resaveFromReading, readOfFiles, saveRead). The upload pipeline's own test: u-ocr-resave.test.ts (the pipeline's hand-back kept and saved again with no model call)
describe.skip("item 11: an upload's kept reading, saved again", () => {
  it("keeps the reading, and a save again brings the right values back with no model call", async () => {
    const { bizId } = await newBusiness("i11");
    const up = await upload(bizId, "Retail_Leasing_2026.pdf", await pdf([["1. 100 El Paseo Real 94070 San Carlos", "200A 1,361 $2.92/SF/MO NNN", "2. 659 Broadway 94063", "100D 2,000 $2.15/SF/MO MG"]]), "application/pdf");
    read.forUpload.set(up.id, { rows: ROWS, labels: LABELS, program: "# the program\n" });
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the leasing report");
    await until("the read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);

    // 1. The whole reading kept with the upload.
    const kept = await one<{ rowsFile: string; labelsFile: string; textHash: string; spaces: number; programUploadId: number | null }>(`select "rowsFile", "labelsFile", "textHash", spaces, "programUploadId" from "uploadReadings" where "businessId" = $1 and "uploadId" = $2`, [bizId, up.id]);
    const lines = (t: string) => t.split("\n").map((l) => JSON.parse(l));
    expect([lines(kept.rowsFile), JSON.parse(kept.labelsFile), kept.spaces, kept.programUploadId]).toEqual([lines(ROWS), JSON.parse(LABELS), 2, null]);
    expect(JSON.parse(kept.labelsFile).labels[5].meanings).toEqual({ NNN: "NNN", MG: "Modified Gross", "Triple Net": "NNN" });
    expect(kept.textHash).toBe(createHash("sha256").update(up.text, "utf8").digest("hex"));

    // 2. What a save bug would have left: a tenth of the rent, on the listing and on this file's reading of it.
    const elCamino = await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '100 El Paseo Real'`, [bizId]);
    const broadway = await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '659 Broadway'`, [bizId]);
    await rows(`update listings set "rentMonthMin" = 0.292, "rentMonthMax" = 0.292 where id = $1`, [elCamino.id]);
    await rows(`update "listingHistory" set "rentMonthMin" = 0.292, "rentMonthMax" = 0.292 where "listingId" = $1 and "documentId" = $2`, [elCamino.id, up.id]);
    // His own word on the other listing.
    const his = await tool(bizId, "change_record", { kind: "market_listing", targetId: broadway.id, op: "update", patch: { sfMin: 2100, sfMax: 2100 } }, "659 Broadway 100D is 2,100 SF");
    expect(Number((await one<{ sfMin: number }>(`select "sfMin" from listings where id = $1`, [broadway.id])).sfMin), his.text).toBe(2100);

    const calls = () => read.instructions.length + read.checks.length + read.refused.length;
    const before = calls();
    const { resaveFromReading, resaveLines } = await import("../../server/verticals/realestate/resaveFromReading");
    const { withBusinessScope } = await import("../../server/tenant");

    // 3. Dry run: names the fix, writes nothing.
    const dry = await withBusinessScope(bizId, () => resaveFromReading(bizId, up.id, { apply: false }));
    const said = resaveLines(dry).join("\n");
    expect(said).toContain("dry run, nothing written");
    expect(said).toMatch(/market_listing\.rentMonthMin: 1; e\.g\. #\d+ 0\.292 -> 2\.92/);
    expect(Number((await one<{ r: number }>(`select "rentMonthMin" as r from listings where id = $1`, [elCamino.id])).r)).toBe(0.292);

    // 4. Applied: the right values back; his word stays; no model call.
    const done = await withBusinessScope(bizId, () => resaveFromReading(bizId, up.id, { apply: true }));
    expect(resaveLines(done).join("\n")).toContain("SAVED AGAIN");
    const l = await one<{ a: number; b: number }>(`select "rentMonthMin" as a, "rentMonthMax" as b from listings where id = $1`, [elCamino.id]);
    const h = await one<{ a: number }>(`select "rentMonthMin" as a from "listingHistory" where "listingId" = $1 and "documentId" = $2 and "removedAt" is null`, [elCamino.id, up.id]);
    expect([Number(l.a), Number(l.b), Number(h.a)]).toEqual([2.92, 2.92, 2.92]);
    expect(Number((await one<{ sfMin: number }>(`select "sfMin" from listings where id = $1`, [broadway.id])).sfMin)).toBe(2100);
    expect(calls()).toBe(before);
  });
});
