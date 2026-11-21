/**
 * NO WAY OUT FOR A FILLED FORM WITH AN EMPTY BLANK (L104, the owner 10-23), a build check over the source ($0, no database):
 *  1. the one door every held send goes out by (heldSend.ts sendDraft) reads the blanks of what it carries before the email and the
 *     text part ways;
 *  2. every writer that opens a document to others (its share written: sharedAt, or a held document released: releaseHeldDocument)
 *     sits in a function that refuses a form with an empty blank (docWork.ts noBlanksLeft);
 *  3. the files that hand a message attachments are the known ones: a new file that sends attachments fails until it is checked
 *     and named here with why.
 * Fails with what it found.
 */
import { readFileSync } from "node:fs";
import { codeGrep } from "./codeGrep.mjs";

const read = (f: string) => readFileSync(f, "utf8");
const fails: string[] = [];

/** The text of the function a line sits in: from the nearest function head above it to the next one below. Source reading only. */
function functionAround(src: string, at: number): { name: string; body: string } {
  const lines = src.split("\n");
  const head = /^(export )?(async )?function (\w+)/; // parse-only: our own source's function heads
  let start = at;
  while (start > 0 && !head.test(lines[start])) start--;
  let end = at + 1;
  while (end < lines.length && !head.test(lines[end])) end++;
  return { name: (lines[start].match(head) ?? [])[3] ?? "(top level)", body: lines.slice(start, end).join("\n") };
}

// 1. The send door.
{
  const src = read("server/verticals/realestate/heldSend.ts");
  const at = src.split("\n").findIndex((l) => l.startsWith("async function sendDraft("));
  if (at < 0) fails.push("heldSend.ts: sendDraft, the one send door, was not found");
  else {
    const body = functionAround(src, at).body;
    const check = body.indexOf("blanksOfDocuments("), split = body.indexOf('draft.channel === "sms"');
    if (check < 0 || split < 0 || check > split) fails.push("heldSend.ts sendDraft: the blanks of what it carries are not read before the email and the text part ways");
  }
}

// 2. Every writer that opens a document to others.
const grep = (pattern: string) => codeGrep(pattern, { E: true, dirs: ["server"] }).split("\n").filter(Boolean);
const openers = [
  ...grep("updateDeliverable\\([^)]*sharedAt"),
  ...grep("^\\s*await releaseHeldDocument\\(|[^n] releaseHeldDocument\\(businessId"),
].filter((l) => !l.startsWith("server/deliverables/publish.ts:")); // the store's own writer, under every door
for (const hit of Array.from(new Set(openers))) {
  const [file, line] = hit.split(":");
  const fn = functionAround(read(file), Number(line) - 1);
  if (fn.body.indexOf("noBlanksLeft(") < 0) fails.push(`${file}:${line} ${fn.name} opens a document to others without docWork.ts noBlanksLeft`);
}
if (!openers.length) fails.push("no writer that opens a document was found: the check's own search no longer matches the code");

// 3. The files that hand a message attachments.
const KNOWN: Record<string, string> = {
  "server/sendgrid.ts": "the email transport itself, under every door",
  "server/sendDoor.ts": "the generic send door: no document of ours is attached there (campaigns, his own emails)",
  "server/verticals/realestate/heldSend.ts": "the held send door, checked in 1",
  "server/emailPerson.ts": "his uploaded files only (getBusinessDocumentOf), never a filled form of ours",
  "server/draftAct.ts": "the email drafts already on file that carry a document (rule 18): their staleness at the hold, and at his yes documentSendChecks.ts carriedAtYes, checked in 4",
  "server/documentSendChecks.ts": "the checks a document's send takes at his yes, for both paths: carriedAtYes reads the staleness (the trade's carriedStale) and the blanks (blanksOfDocuments), checked in 4",
};
const sending = Array.from(new Set(codeGrep("attachments:", { E: true, dirs: ["server"] }).split("\n").filter(Boolean).map((h) => h.split(":")[0])));
for (const f of sending) if (!KNOWN[f]) fails.push(`${f} hands a message attachments and is not a door this check knows: check it reads the blanks (docWork.ts blanksOfDocuments), then name it here`);

// 4. The shared checks at his yes (documentSendChecks.ts), and the paths that take them.
{
  const checks = readFileSync("server/documentSendChecks.ts", "utf8");
  const atYes = checks.slice(checks.indexOf("export async function carriedAtYes("));
  if (checks.indexOf("export async function carriedAtYes(") < 0 || atYes.indexOf("carriedStale") < 0 || atYes.indexOf("blanksOfDocuments(") < 0) fails.push("documentSendChecks.ts carriedAtYes attaches a document without reading its staleness and its blanks at his yes");
  const act = readFileSync("server/draftAct.ts", "utf8");
  const send = act.slice(act.indexOf("async function sendEmailDraft("));
  if (act.indexOf("async function sendEmailDraft(") < 0 || send.indexOf(".carriedAtYes(") < 0) fails.push("draft + act send attaches a document without documentSendChecks.ts carriedAtYes at his yes");
}
if (fails.length) { console.error(`check-blank-sends: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-blank-sends: the send door reads the blanks; ${openers.length} writer(s) that open a document refuse an empty blank; ${sending.length} attachment sender(s), each known`);
