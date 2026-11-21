/**
 * A DEAL'S LETTER IS EMAILED IN ONE CALL, BY THE ONE SEND PATH (B3, the owner's build-1030; 2.6 B1, DECISIONS 1x, 1af: the held send). A build
 * check ($0, no database, no model): fails with what it found.
 *  - email_letter is one of the brokerage's tools, typed: the deal and the person by #id, an optional letter and a line of his words;
 *  - its work writes the email from the records (the letter as its form calls itself, the deal, the blanks still empty as the form names them:
 *    FIX4 D, the owner's yes 11-01) and holds it as a held send (heldSends, kind document, its letter by #id) in the same call: never a draft
 *    and act (2.6 path C, deleted); an earlier one of the same letter to the same address is withdrawn as it is replaced;
 *  - out of date at the hold: not held, said why, by the one check both send paths take (documentSendChecks.ts);
 *  - no person, no address on file, no saved letter: refused, said why, as data (2.7 G1: no_ready_letter, next fill_letter); nothing invented;
 *  - a letter being made for the deal (its job queued in this turn or running) keeps the send, held when the letter is filed (2.7 G1).
 * Not covered: the send on his yes (heldSend.ts sendHeldDraft with documentSendChecks.ts carriedAtYes; its letter check reads his stored form).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { REAL_ESTATE_CAPABILITIES } = await import("../server/verticals/realestate/capabilities");
const cap = REAL_ESTATE_CAPABILITIES.find((c) => c.name === "email_letter") as unknown as { input?: Record<string, unknown>; offered?: boolean; tier?: string } | undefined;
if (!cap) fails.push("email_letter is not one of the brokerage's tools");
else {
  for (const k of ["dealId", "toContactId", "documentId", "note"]) if (!cap.input || !(k in cap.input)) fails.push(`email_letter takes no ${k}`);
  if (cap.offered === false) fails.push("email_letter is not offered to Claude");
}
const w = readFileSync("server/verticals/realestate/emailLetter.ts", "utf8");
const order = ["staleOfCarried(businessId, [letter.id])", "withdrawHeldOn(businessId", "senderAtHold(businessId)", "insertHeldTask(businessId, {", "keepHeldDocument(businessId, heldTaskId, letter.id)"];
let at = -1;
for (const s of order) { const i = w.indexOf(s); if (i < 0 || i < at) fails.push(`the send is not held in order: ${s}`); at = Math.max(at, i); }
// THE ONE PATH (2.6 B1): the letter goes as a held send of kind document carrying its letter by #id; no draft is made and act sends nothing.
if (w.indexOf('kind: "document",') < 0 || w.indexOf("attachedFor: { dealId, documentId: letter.id }") < 0) fails.push("the letter is not held as a held send carrying its letter by #id");
for (const old of ["execDraft(", "ACT_TOOL", "saveHeldStep("]) if (w.indexOf(old) >= 0) fails.push(`email_letter still holds by draft and act: ${old}`);
// FIX4 D (the owner's yes 11-01; check-rule change): the blanks as the form names them, the letter's own list (paper.blanks), not field names.
if (w.indexOf('["paper"])).paper?.blanks') < 0) fails.push("the blanks are not named as the form names them (the letter's paper.blanks)");
for (const s of ["(toContactId, a contact by #id) was not given", "has no email address on file", "no saved letter is on file for", "why: \"no_ready_letter\""]) if (w.indexOf(s) < 0) fails.push(`no refusal for: ${s}`);
// A refusal reaches him in his words (rule 9): no #id, no lead, no dash from a stored title; the result's data line apart (2.6 S1).
const { splitRefusal } = await import("../server/verticals/realestate/emailLetter");
const sp = splitRefusal(`Nothing is held: "Letter of intent: Northwind Dental \u2013 915 Lorimer Street Suite 100A" (#1488) is out of date: your records now fill a blank it left: Rent starts.\n{"data":{"held":false,"why":"out_of_date"},"next":[{"job":"fill_letter","ids":{"dealId":422}}]}`);
if (sp.forOwner !== '"Letter of intent: Northwind Dental, 915 Lorimer Street Suite 100A" is out of date: your records now fill a blank it left: Rent starts.' || !sp.forModel.includes("fill_letter")) fails.push(`a refusal reaches him as: ${sp.forOwner}`);
if (w.indexOf("said: `The email to ${name} with the ${paper} cannot wait for your yes yet: ${noDash(stale)}`") < 0) fails.push("an out-of-date letter is not said at the hold");
if (fails.length) { console.error(`check-b3-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-b3-1030: email_letter writes a deal's letter email from the records and holds it as a held send for his yes in one call (the one send path); one out of date is not held, said why");
process.exit(0);
