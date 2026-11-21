/**
 * A SEND ASKED WITH A DOCUMENT IS KEPT AND HELD, NEVER LOST AND NEVER SENT (FIX3, the desk 10-31: "fill it ... and send it to Daniel" in one
 * message; the fill completes in a job after the turn, so the send was never made). The rule, over every instance it covers:
 *   1. every capability that takes a send with its work (`sendTo` in its form) declares how it is held (`sendAfter`), and none declares it
 *      without taking one;
 *   2. THE PLAN 11-02 (ORDER row 9): a document's send is email_letter's or email_document's once it is made; no tool takes a send with
 *      its work any more (fill_document's sendTo is gone), so none declares sendAfter;
 *   3. every place a document is filed (insertDeliverable outside its own store) notes it made (noteDocumentMade), so the email carries the
 *      document the work filed, by #id;
 *   4. the job row keeps the send in typed columns (0217), in the journal and the schema.
 * A miss fails the build. $0, no database, no model.
 */
// parse-only: this check reads our own source and migration files for the calls it counts; it never decides what runs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fails: string[] = [];
const { DOCUMENT_KINDS } = await import("../server/verticals/realestate/capabilities/fillDocument");
const { HORIZONTAL_CAPABILITIES } = await import("../server/capabilities/horizontal");
const { allModules } = await import("../server/verticals/registry");

// 1. sendTo in the form <=> sendAfter declared.
const caps = [...HORIZONTAL_CAPABILITIES, ...allModules().flatMap((m) => m.capabilities ?? [])];
for (const c of caps) {
  const takes = "sendTo" in (c.form.shape ?? {});
  if (takes && !c.sendAfter) fails.push(`${c.name}: takes sendTo but declares no sendAfter (the send would be lost)`);
  if (!takes && c.sendAfter) fails.push(`${c.name}: declares sendAfter but its form takes no sendTo`);
}
// 2. No tool takes a send with its work (ORDER row 9): the send is email_letter's or email_document's.
for (const c of caps) if ("sendTo" in (c.form.shape ?? {}) || c.sendAfter) fails.push(`${c.name}: takes a send with its work (a send is email_letter's or email_document's once the document is made)`);
const kinds = [...DOCUMENT_KINDS] as string[];

// 3. Every filer notes the document made.
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p); } };
walk(fileURLToPath(new URL("../server", import.meta.url)));
let filers = 0;
for (const f of files) {
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    if (!/\binsertDeliverable\(/.test(l) || /function insertDeliverable/.test(l) || /^\s*(\/\/|\*)/.test(l)) return;
    filers += 1;
    if (!lines.slice(i, i + 12).some((x) => /noteDocumentMade\(/.test(x))) fails.push(`${f.split("/server/")[1]}:${i + 1}: files a document and does not note it made`);
  });
}

// 4. The typed columns, journal and schema.
const journal = readFileSync(new URL("../drizzle/migrations/meta/_journal.json", import.meta.url), "utf8");
if (!journal.includes("0217_job_send_after")) fails.push("0217_job_send_after is not in the journal");
const { jobs } = await import("../drizzle/schema");
for (const col of ["sendToContactId", "sendNote", "sendDocumentId", "sendStatus", "sendHeldStepId", "sendHeldTaskId"]) if (!(col in jobs)) fails.push(`jobs.${col} is not in the schema`);

console.log(`send-after: ${caps.length} capabilities, ${kinds.length} document kinds, ${filers} filer(s); ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
