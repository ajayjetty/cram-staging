/**
 * WHILE A FILE'S READ RUNS, THE FILE ANSWERS FOR ITSELF (the owner's #79, 10-21, trace 3966: "how many listings and spaces are
 * there in this" while #438 was read was answered "nothing saved yet" from his listings). No model. A report's read row running:
 * the line every later turn carries names the file by its upload #id and says a question about it is answered from the file;
 * the listing kind's line in query_records says the same.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, upload } from "./helpers";

describe("#79: a file being read answers for itself", () => {
  it("the turn's line names the upload and the file path", async () => {
    const { bizId } = await newBusiness("t79");
    const doc = (await upload(bizId, "Retail_Import_Stress.pdf", Buffer.from("a report"), "text/plain")).id;
    const { jobKey } = await import("../../server/jobs");
    const { READ_REPORT_JOB, readsInProgressLine } = await import("../../server/verticals/realestate/marketReportReader");
    const r = { resume: { name: READ_REPORT_JOB, args: { documentId: doc } }, key: jobKey({ name: READ_REPORT_JOB, args: { documentId: doc } }), since: Date.now() };
    await one(`insert into jobs ("businessId", kind, label, status, result, "startedAt") values ($1, 'document', 'Reading Retail_Import_Stress.pdf', 'running', $2::text::jsonb, now()) returning id`, [bizId, JSON.stringify(r)]);
    const { withBusinessScope } = await import("../../server/tenant");
    const line = await withBusinessScope(bizId, () => readsInProgressLine(bizId));
    expect(line).toContain(`(upload #${doc})`);
    expect(line).toContain("is answered from the file itself, read_file with its upload #id, until its listings are saved");
    const kinds = await withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId));
    const { queryRecordsSpec } = await import("../../server/records/queryTool");
    expect(queryRecordsSpec(kinds).function.description).toContain("a file whose read is still running answers for itself");
  });
});
