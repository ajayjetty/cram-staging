/**
 * A DRAFT TO HIS OWN CLIENT GOES WITH ITS BLANKS; THE OTHER SIDE'S COPY GOES ON HIS YES TO THE HOLD THAT NAMED THEM (the desk's ruling 11-02
 * (2), plan step 6; before it, the owner's order 10-29: it waited for every blank). The owner's order 10-29, the acceptance's LOI end
 * to end: the draft to his own client was refused on its blanks, because the letter was released for its readers, with its own blank check,
 * before the own-client rule was reached). A build check ($0, no database, no model), on the send's own order (draftAct.ts execSend): first
 * whether it goes only to his own side (typed: toOwnSideOnly, who is on the deal on our side), then the blanks, and the letter is released
 * for its readers only when the letter itself goes (not a DRAFT copy). Fails with what it found.
 * Not covered: who is on the deal on our side is the deal's own record; the run on a copy (the acceptance's loi item) shows the whole path.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
// The checks moved, unchanged, to documentSendChecks.ts carriedAtYes (plan 11-03, item 2.6): both send paths take them there.
const read = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const docChecks = read("server/documentSendChecks.ts");
const s = docChecks.slice(docChecks.indexOf("export async function carriedAtYes("));
const at = (needle: string) => s.indexOf(needle);
const own = at("const asDraft = empty.length > 0 && await toOwnSideOnly(businessId, documentIds, contactIds);");
const blanks = at("const blanksShown = empty.length > 0 && !asDraft;");
const release = at("const open = mod?.releaseOnSend ? await mod.releaseOnSend(businessId, id, approvedBy, { blanksShown }) : true;");
const guard = at("if (!asDraft) {\n    for (const id of documentIds) {");
if (own < 0 || blanks < 0 || release < 0 || guard < 0) fails.push("the send does not decide own client, then blanks, then release the letter only when it goes");
else if (!(own < blanks && blanks < guard && guard < release)) fails.push("the letter is released, with its own blank check, before the send knows it goes to his own client as a draft");
if ((s.match(/releaseOnSend\(/g) ?? []).length !== 1) fails.push("the letter is released for its readers in more than one place in the send");
for (const f of ["server/draftAct.ts", "server/verticals/realestate/heldSend.ts"]) {
  const t = readFileSync(f, "utf8");
  if (t.indexOf(".carriedAtYes(") < 0) fails.push(`${f} sends a document without documentSendChecks.ts carriedAtYes`);
  // heldSend.ts's own releaseOnSend after a send is a shared document's (shareOnSend), not the letter's.
  if (f === "server/draftAct.ts" && /releaseOnSend\(/.test(t)) fails.push(`${f} releases the letter for its readers outside carriedAtYes`);
}
if (fails.length) { console.error(`check-loiown-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-loiown-1029: a send knows it goes to his own client before the blanks; a DRAFT copy is not released; the other side's copy goes on his yes, its blanks as shown in the hold");
process.exit(0);
