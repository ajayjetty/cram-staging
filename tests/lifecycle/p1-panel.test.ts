/**
 * THE RIGHT PANEL SHOWS WHAT IS HAPPENING, FROM THE STORED ROWS (the owner's top priority, 10-21). No model, no file is really
 * read: the read's own job rows are written as the reader writes them, and the listings as the reader saves them. Expected:
 *  - chat 5 sent report A; while A's read row runs, chat 5's panel says A is reading ("reading the pages", nothing saved yet);
 *    chat 6, which sent report B, never shows A, and chat 5 never shows B.
 *  - A's listings saved (two spaces at two addresses) and its read row ended: A is saved with 2 spaces in 2 listings, counted
 *    from the stored listings, and the chat's panel is finished.
 *  - report C sent later in chat 5, its read row failed with a reason that speaks of internals: C is not saved; the panel's words
 *    say what was kept and never the stored reason.
 *  - report D, its read row ended without its finish (cut): never "done", said as not saved.
 *  - a job started in chat 9 still names chat 9 after it ends (jobs.ts finishOwn keeps the thread).
 *  - the card of naming a file as a market report carries that file to follow (upload op name readsFiles); its line follows the
 *    stored reads: "Reading" while it reads, "Saved: 2 listings, 2 spaces" after.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { newBusiness, one, rows, until, upload } from "./helpers";

let bizId = 0;
const docs: Record<string, number> = {};
const asBiz = async <T,>(fn: () => Promise<T>): Promise<T> => (await import("../../server/tenant")).withBusinessScope(bizId, fn);
const view = async (thread: number) => asBiz(async () => (await import("../../server/verticals/realestate/reportBatch")).chatReadsView(bizId, thread));

async function readRow(documentId: number, status: string, result: Record<string, unknown>, error?: string) {
  const { jobKey } = await import("../../server/jobs");
  const { READ_REPORT_JOB } = await import("../../server/verticals/realestate/marketReportReader");
  const key = jobKey({ name: READ_REPORT_JOB, args: { documentId } });
  const r = { resume: { name: READ_REPORT_JOB, args: { documentId } }, key, ...result };
  return (await one<{ id: number }>(`insert into jobs ("businessId", kind, label, status, result, error, "startedAt", "finishedAt") values ($1, 'document', $2, $3, $4::text::jsonb, $5, now(), ${status === "running" ? "null" : "now()"}) returning id`,
    [bizId, `Reading file ${documentId}`, status, JSON.stringify(r), error ?? null])).id;
}
const batchRow = async (thread: number, ids: number[], status: string) => (await one<{ id: number }>(
  `insert into jobs ("businessId", kind, label, status, result, "startedAt", "threadId") values ($1, 'document', 'Watching the reads', $2, $3::text::jsonb, now(), $4) returning id`,
  [bizId, status, JSON.stringify({ batch: "report_batch", thread, documentIds: ids }), thread])).id;

describe("the right panel: this chat's files, from the stored rows", () => {
  beforeAll(async () => {
    ({ bizId } = await newBusiness("p1"));
    for (const n of ["A", "B", "C", "D"]) docs[n] = (await upload(bizId, `Report-${n}.pdf`, Buffer.from(`report ${n}`), "text/plain")).id;
    await rows(`update "businessDocuments" set kind = 'market_export' where id = any($1)`, [Object.values(docs)]);
  });

  it("a running read is Reading on its own chat's panel, and on no other chat's", async () => {
    await batchRow(5, [docs.A], "running");
    await batchRow(6, [docs.B], "done");
    await readRow(docs.A, "running", { since: Date.now() });
    const five = await view(5);
    expect(five?.files.map((f) => [f.fileName, f.state, f.stage, f.saved])).toEqual([["Report-A.pdf", "reading", "reading the pages", 0]]);
    expect(five?.finished).toBe(false);
    const six = await view(6);
    expect(six?.files.map((f) => f.fileName) ?? []).not.toContain("Report-A.pdf");
  });

  it("saved: the counts are read back from the stored listings", async () => {
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const r = [{ address: "410 Quarry Rd", zip: "94070", town: "San Carlos", sfMin: 2750, sfMax: 2750 }, { address: "12 Elm St", zip: "94070", town: "San Carlos", sfMin: 1200, sfMax: 1200 }];
    await asBiz(() => writeFileRows(bizId, { id: docs.A, fileName: "Report-A.pdf" }, new Date(), r.map((f) => ({ key: identityOf(f as never), fields: f as never }))));
    await rows(`update jobs set status = 'done', "finishedAt" = now(), result = result || '{"finished": true, "spaces": 99}'::jsonb where "businessId" = $1 and result->'resume'->'args'->>'documentId' = $2`, [bizId, String(docs.A)]);
    await rows(`update jobs set status = 'done', "finishedAt" = now() where "businessId" = $1 and result->>'batch' = 'report_batch' and result->>'thread' = '5'`, [bizId]);
    const five = await view(5);
    const a = five!.files.find((f) => f.documentId === docs.A)!;
    // 99 is the read row's own count: the panel says what the listings rows hold.
    expect([a.state, a.saved, a.listings]).toEqual(["done", 2, 2]);
    expect(five!.finished).toBe(true);
    const { savedSaid } = await import("../../client/src/shell/reportReads");
    expect(savedSaid(a as never)).toBe("Saved: 2 listings, 2 spaces");
  });

  it("not saved: what was kept, never the stored reason", async () => {
    await batchRow(5, [docs.C, docs.D], "done");
    await readRow(docs.C, "failed", {}, "the report could not be put in Claude's sandbox: upload refused");
    await readRow(docs.D, "done", { spacesSoFar: 0 });
    const five = await view(5);
    const c = five!.files.find((f) => f.documentId === docs.C)!;
    const d = five!.files.find((f) => f.documentId === docs.D)!;
    expect([c.state, d.state]).toEqual(["failed", "failed"]);
    const { notSavedSaid, readsPanel } = await import("../../client/src/shell/reportReads");
    expect(notSavedSaid(c as never)).toBe("Not saved: the read stopped before the end; nothing from it was stored. Send it again to read it again.");
    const panel = readsPanel(five as never);
    expect(JSON.stringify(panel)).not.toMatch(/sandbox|Claude/);
    expect(panel.rows!.find((r) => r.name === "Report-D.pdf")!.right).toBe("Not saved");
    // Newest batch first: C and D, then A.
    expect(five!.files.map((f) => f.fileName)).toEqual(["Report-C.pdf", "Report-D.pdf", "Report-A.pdf"]);
  });

  it("a job keeps its chat when it ends", async () => {
    const { runInBackground } = await import("../../server/jobs");
    const { withThread } = await import("../../server/_core/threadScope");
    const h = await asBiz(() => withThread(9, () => runInBackground(bizId, "document", "A small job", async () => ({ message: "done", result: { made: 1 } }))));
    // The chat a job belongs to is its own threadId column (tracker 21-25 T5), not a key in result.
    const row = await until("the job's end", () => one<{ status: string; thread: string | null; made: string | null }>(`select status, "threadId"::text as thread, result->>'made' as made from jobs where id = $1`, [h.id]), (r) => r.status === "done", 30_000);
    expect([row.thread, row.made]).toEqual(["9", "1"]);
  });

  it("a deal, its round, its person and its lead open the deal on the right", async () => {
    const { recordsFor } = await import("../../server/verticalModule");
    const kinds = await asBiz(() => recordsFor(bizId));
    const opens = (kind: string, row: { id: number; fields: Record<string, unknown> }) => kinds.find((k) => k.kind === kind)?.opens?.({ label: "", ...row });
    expect(opens("deal", { id: 7, fields: {} })).toEqual({ deal: 7 });
    expect(opens("termsRound", { id: 3, fields: { dealId: 7 } })).toEqual({ deal: 7 });
    expect(opens("deal_party", { id: 4, fields: { dealId: 7 } })).toEqual({ deal: 7 });
    expect(opens("lead", { id: 5, fields: { dealId: 7 } })).toEqual({ deal: 7 });
  });

  it("running work says which chat it belongs to", async () => {
    await readRow(docs.B, "running", { since: Date.now(), thread: 6 });
    const r = await rows<{ thread: number }>(`select coalesce((result->>'thread')::int, 0) as thread from jobs where "businessId" = $1 and status = 'running' and result->'resume'->'args'->>'documentId' = $2`, [bizId, String(docs.B)]);
    expect(r.map((x) => Number(x.thread))).toEqual([6]);
    await rows(`update jobs set status = 'done', "finishedAt" = now() where "businessId" = $1 and result->'resume'->'args'->>'documentId' = $2`, [bizId, String(docs.B)]);
  });

  it("the card of naming a market report follows that file's stored read", async () => {
    const { recordsFor } = await import("../../server/verticalModule");
    const kinds = await asBiz(() => recordsFor(bizId));
    const name = kinds.find((k) => k.kind === "upload")!.ops.name;
    expect(name.readsFiles?.({ id: docs.A, label: "Report-A.pdf", fields: {} }, { kind: "market_export" })).toEqual([docs.A]);
    expect(name.readsFiles?.({ id: docs.A, label: "Report-A.pdf", fields: {} }, { kind: "rent_roll" })).toEqual([]);
    const { readsLineOf } = await import("../../client/src/shell/chatReads");
    const five = await view(5);
    expect(readsLineOf([docs.A], five as never)).toBe("Saved: 2 listings, 2 spaces");
    expect(readsLineOf([docs.C], five as never)).toBe("Not saved");
    expect(readsLineOf([docs.A], { ...five!, files: five!.files.map((f) => (f.documentId === docs.A ? { ...f, state: "reading" } : f)) } as never)).toBe("Reading");
  });
});
