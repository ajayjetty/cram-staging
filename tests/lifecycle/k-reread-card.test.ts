/**
 * SCENARIO K, A REPORT READ AGAIN SAYS NOTHING IS DONE BEFORE IT IS (the owner's re-read of SouthPR, 10-20, #24: the reply's card
 * read "report · Done" and opened an empty panel titled "report", while the read was cut and saved nothing). The op only starts the
 * read: it has no change card of its own, and the read's own state is the Reports panel's, file by file (reportBatch.ts). Read
 * from the turn's own cards and the jobs table.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
// Put back for the next file when the pool shares one process (threads): only this file's reader call is live.
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { read } from "./reportStandIn";

const files = () => ({ labels: JSON.stringify({ report: "listings", listings: 1, spaces: 1, sale: false, program: null, unsure: [], labels: [
  { label: "Address", field: "address" }, { label: "ZIP", field: "zip" }, { label: "SF Avail", field: "sfMax", unit: "sq_ft" }] }),
  rows: JSON.stringify({ page: 1, listing: "1", level: "space", printed: { Address: "1942 Tansy St", ZIP: "94545", "SF Avail": "10,000 SF" } }) });
let bizId = 0;
let cards: Array<{ kind: string; title: string }> = [];
let said = "";

describe("K: a report read again has no Done card of its own", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("k"));
    const up = await upload(bizId, "SouthPR.pdf", await pdf([["1. 1942 Tansy St"]]), "application/pdf");
    read.forUpload.set(up.id, files());
    await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the Hayward report");
    await until("the first read", () => rows(`select id from jobs where "businessId" = $1 and kind = 'document' and status in ('done', 'failed')`, [bizId]), (r) => r.length > 0, 120_000);
    read.forUpload.set(up.id, files());
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const { payload, result } = await withTurnPayload(() => tool(bizId, "change_record", { kind: "market_listing", op: "reread_report", patch: { fileId: up.id } }, "read SouthPR again"));
    cards = (payload.cards ?? []) as unknown as typeof cards;
    said = result.text;
  });

  it("K1 the reply carries no change card saying Done; it says the read is starting", () => {
    expect(cards.filter((c) => c.kind === "diff")).toEqual([]);
    expect(said).toContain("again now, whole");
  });

  it("K2 the read's own state is on its job rows, which the Reports panel reads", async () => {
    // Made by the watcher's first look, a moment after the reply (reportBatch.ts watchSentFiles).
    const batch = await until("the Reports panel's row", () => rows<{ id: number }>(`select id from jobs where "businessId" = $1 and result->'resume'->>'name' = 'report_batch'`, [bizId]), (r) => r.length > 0, 30_000);
    expect(batch.length).toBeGreaterThan(0);
  });
});
