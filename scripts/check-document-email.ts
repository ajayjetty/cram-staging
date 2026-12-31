/**
 * A DOCUMENT'S EMAIL IS A HELD SEND, ITS ONE PATH (the owner's MASTER 11-03, line 11: "send: one path only, held → his yes → provider →
 * delivery recorded"; line 46: "2.6 One send path: email_letter (and its general form for other documents) … draft/act refuse a document
 * attachment in code (then delete that path)"; DECISIONS 1cb, superseding his 10-22 rule that kept email_document off; live chat 141:
 * "Email the Northwind Dental LOI" was drafted with no letter, no recipient, and its five blanks from the night before). A build check ($0,
 * no database, no model): fails with what it found.
 *  1. email_document is the email area's job (the router's email area), holding on path B (execEmailDocument holds a heldSends row through
 *     insertHeldTask), and a letter is refused to email_letter, as data (1cb);
 *  2. the turn keeps the documents it read or made by #id; a new draft carries no document (plan 11-03, item 2.6: a document's email
 *     is a held send, B, alone; path C, a draft carrying a document, is deleted, carries_document and the draft's carried checks 0);
 *  3. the checks at his yes (documentSendChecks.ts carriedAtYes, both paths): a carried letter out of date is refused before the blank
 *     check; act send of a draft already on file (rule 18) attaches each as its PDF; the hold says so; the sender is asked (L133).
 * Not covered: which tool the model picks (proved by a real-model turn only); an email for a document the turn never read or made.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const tp = await import("../server/_core/turnPayload");
const { allModules } = await import("../server/verticals/registry");
const { capabilitiesFor } = await import("../server/capabilities/registry");
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const re = allModules().find((m: { id: string }) => m.id === "realestate") as Record<string, unknown> | undefined;
const caps = re ? capabilitiesFor(re as never) : [];
const emailDoc = caps.find((c) => c.name === "email_document") as { offered?: boolean } | undefined;
if (!emailDoc || emailDoc.offered === false) fails.push("email_document is not offered to Claude: a non-letter document has no send (1cb)");
{
  const jobs = await import("../server/router/jobs").catch(() => null);
  if (!jobs) fails.push("there is no router (server/router/jobs.ts): email_document is no job");
  else if (jobs.TOOL_AREA.email_document !== "email") fails.push("email_document is not a job of the email area (1cb)");
  const docs = src("server/verticals/realestate/capabilities/documents.ts"), work = src("server/verticals/realestate/emailWork.ts");
  if (docs.indexOf("claudeCall") >= 0) fails.push("email_document still turns Claude's call away (its cut-off guard, deleted in 1cb)");
  const run = work.slice(work.indexOf("export async function execEmailDocument("));
  if (run.indexOf("insertHeldTask(") < 0) fails.push("email_document does not hold its send as a heldSends row (path B)");
  if (work.indexOf('refused: "letter"') < 0 || work.indexOf("email_letter") < 0 && work.indexOf("OWN_SEND_JOB") < 0) fails.push("email_document does not refuse a letter to email_letter as data");
}
const draftTool = src("server/draftTool.ts"), layer = src("server/oneLayer.ts"), act = src("server/draftAct.ts");
if (draftTool.indexOf("email_document {") >= 0 || layer.indexOf('"tool":"email_document"') >= 0) fails.push("Claude is still pointed to email_document");
const kept = await tp.withTurnPayload(async () => { tp.noteDocumentsRead([1481]); tp.noteDocumentsRead([1481, 1482]); return tp.documentsReadThisTurn(); });
if (JSON.stringify(kept.result) !== "[1481,1482]") fails.push(`the turn does not keep the documents it read by #id: ${JSON.stringify(kept.result)}`);
if (tp.documentsReadThisTurn().length) fails.push("documents read are kept outside a turn");
// Path C is deleted (item 2.6, rule 21): a new draft takes no document and carries none.
if (draftTool.indexOf("carries_document") >= 0 || src("server/capabilities/horizontal/drafts.ts").indexOf("carries_document") >= 0) fails.push("a new draft still says whether it carries a document (path C, deleted in 2.6)");
if (src("server/records/queryTool.ts").indexOf('if (kind.kind === "document") (await import("../_core/turnPayload")).noteDocumentsRead(ids);') < 0) fails.push("a read of documents does not note them by #id");
if (src("server/verticals/realestate/documentValues.ts").indexOf("noteDocumentsRead([row.id])") < 0) fails.push("a document made this turn is not noted by #id");
const checks = src("server/documentSendChecks.ts"), atYes = checks.slice(checks.indexOf("export async function carriedAtYes("));
const stale = atYes.indexOf("mod?.carriedStale ? await mod.carriedStale(businessId, id)"), blanks = atYes.indexOf("const empty = await blanksOfDocuments(businessId, documentIds);");
if (checks.indexOf("export async function carriedAtYes(") < 0 || stale < 0 || blanks < 0 || stale > blanks || act.indexOf(".carriedAtYes(") < 0) fails.push("act does not refuse an out-of-date letter before its blank check");
if (act.indexOf("...(attachments.length ? { attachments } : {})") < 0) fails.push("act send does not attach the carried documents' PDFs");
if (act.indexOf("goes with it ${asPdf.has(x.kind) ? \"attached as its PDF\" : \"as its link\"}") < 0) fails.push("the hold does not say what goes attached");
if (act.indexOf("senderAtHold(businessId)") < 0) fails.push("act's hold does not ask who it is signed as");
// The draft's own carried checks went with path C (item 2.6): a new draft carries no document, so its result reads none.
if (draftTool.indexOf("carriedStale") >= 0 || draftTool.indexOf("carriedNow") >= 0) fails.push("the draft's own result still reads a carried document (path C, deleted in 2.6)");
// The re-filled letter is what the waiting email carries (relinked, the old link on the record of changes). ITS ADDRESSEE IS THE DEAR/TO
// LINE AS IT PRINTED (the owner's order BUILD-1030, B2; this replaces 10-24's "the Dear line from the email's named recipient"): the email
// is never read for it, the letter's record keeps the printed line, and open_loi reads it. A place on his form with no field is Claude's.
{
  const loi = src("server/verticals/realestate/loiWork.ts");
  if (loi.indexOf("await relinkCarryingEmails(biz.id, deal.id, letterId, await emailsCarryingLettersOf(biz.id, deal.id)") < 0 || loi.indexOf('op: "relink"') < 0) fails.push("a re-filled letter is not what the waiting email carries");
  if (loi.indexOf("carrying.map((e) => e.to)") >= 0) fails.push("the Dear line is taken from the waiting email (B2: the printed line is the one addressee)");
  // RULE 5 (BUILD-1031): the addressee has one home, the printed Dear/To field; the paper's old addressedTo is written and read by nothing.
  if (loi.indexOf("addressedTo: printedTo") >= 0) fails.push("the letter's paper still keeps a second copy of its addressee (Rule 5: the printed field is its one home)");
  if (loi.indexOf("const dear = fields.find((f) => f.name === BLANK_NAME.$recipientName.name") < 0) fails.push("open_loi does not read the printed Dear/To line");
  if (loi.indexOf("paper?.addressedTo") >= 0) fails.push("open_loi reads the paper's old addressedTo (Rule 5: the printed field is its one home)");
  // Said where his form's map is placed (blankAsk.ts mapToConfirmAsk), the one place since path C's draft note went (item 2.6).
  if (src("server/verticals/realestate/blankAsk.ts").indexOf("a line printing his own name is $agentName (his name from Settings)") < 0) fails.push("Claude is not told to place a form's own name line on his name from Settings");
}
// D4's map holds every place the form leaves, and Claude places each before he confirms (his name line on his name from Settings);
// a place left as written is put to Claude too; the lines left as written are read from the form as the fill left it.
{
  const gen = src("server/verticals/realestate/generate.ts"), ask = src("server/verticals/realestate/blankAsk.ts"), loi2 = src("server/verticals/realestate/loiWork.ts");
  if (gen.indexOf("const unplaced = mapConfirmed ? [] : placesToName(bytes, placeholders, OPTIONAL_BLANK)") < 0 || gen.indexOf("...(p.field === OPTIONAL_BLANK && p.fillKind !== \"by_hand\" && p.fillKind !== \"signing\" ? { toPlace: p.token, linkedNow:") < 0) fails.push("D4's map leaves out the places with no field, or the places left as written (only a place he fills by hand or one left for signing is placed; 1dn)");
  // As data (plan 11-03, item 2.5): the places with no field yet, and link_form_blanks on the form as the next step, before the map is shown.
  if (ask.indexOf('{ made: false, ask: "link_blanks", formId: opts.formId, toPlace:') < 0) fails.push("Claude is not asked to place the form's places before he confirms the map");
  if (loi2.indexOf("optionalLinesLeft(((tplNow ?? tpl).placeholders") < 0) fails.push("the lines left as written are read from the form as loaded before the fill");
}
// FINDING (c): his yes confirms exactly the map he was shown. The proposal is kept (typed rows) before the map ask is thrown or
// returned; his yes takes it as the map; a confirm that places differently is refused. The old order (the throw before the write) fails.
{
  const gen = src("server/verticals/realestate/generate.ts"), loi3 = src("server/verticals/realestate/loiWork.ts");
  const keep = gen.indexOf(".keepProposedMap(businessId, input.templateId, placeholders, loginColumn());\n    throw new MapNotConfirmed(mapToConfirmAsk(");
  if (keep < 0) fails.push("the map ask is thrown without keeping the map shown (the old order: throw before the write)");
  // His yes to every form's map is link_form_blanks confirmed true (plan 11-03, item 2.5, 1aa: the fill's own mapConfirmed, blanks and
  // its confirm inside the fill are deleted for every form); the proposal it confirms is marked promoted there.
  if (gen.indexOf("mapConfirmed: input.mapConfirmed") >= 0 || gen.indexOf("The map you just confirmed is not the one he was shown") >= 0) fails.push("the fill still takes his yes to a map itself (deleted in 2.5: link_form_blanks is the one way)");
  if (src("server/verticals/realestate/formLinks.ts").indexOf("if (input.confirmed) await markProposalPromoted(biz.id, tpl.id)") < 0) fails.push("the confirmed proposal is not marked promoted");
  const ask = loi3.indexOf("keepProposedMap(biz.id, tpl.id, out.mapProposal, loginColumn())"), shown = loi3.indexOf("return mapToConfirmAsk(`your ${tpl.name}`, out.mapToConfirm, { formId: tpl.id });");
  if (ask < 0 || shown < 0 || ask > shown) fails.push("the map shown in the turn's ask is not kept before it is shown");
  const { mapSignature, mapDifference } = await import("../server/verticals/realestate/generate");
  const shownMap = [{ token: "Sam Arden", label: "Sam Arden", field: "$agentName", everyPlace: true }], asWritten = [{ token: "Sam Arden", label: "Sam Arden", field: "optional" }];
  if (mapSignature(shownMap) === mapSignature(asWritten) || mapDifference(shownMap as never, asWritten as never).indexOf("$agentName") < 0) fails.push("a confirm that places a line differently is not told apart from the map shown");
}
// The map he confirms shows each line as it prints and any header copy not filled (the owner 10-24, findings (a) and (b)).
{
  const { mapToConfirmAsk } = await import("../server/verticals/realestate/blankAsk");
  const said = mapToConfirmAsk("his form", [{ place: "date or delivery", fills: "Rent commencement", prints: "shall commence upon rent starts 60 days after delivery." },
    { place: "Date", fills: "Date", prints: "October 24, 2026", headerNotFilled: "the date in the page header" }], { formId: 1 });
  if (said.indexOf('printing: "shall commence upon rent starts 60 days after delivery."') < 0) fails.push("the map does not show a term's line as it prints");
  if (said.indexOf("the date in the page header is NOT filled") < 0) fails.push("the map does not say a header copy is not filled");
  // In plain words, never the header's own text with Word's field codes (rule 9: "Page PAGE2 Date").
  const gen5 = src("server/verticals/realestate/generate.ts");
  if (gen5.indexOf("headerNotFilled: headerSaid") < 0 || gen5.indexOf("headerNotFilled: headLine") >= 0) fails.push("the map says the header copy by its raw text, field codes and all");
  if (src("server/verticals/realestate/generate.ts").indexOf("mapToConfirm: mapAsItPrints(mapToConfirm, placeholdersShown, values, filled.buffer)") < 0) fails.push("the map shown is not read from the letter as it prints");
}
// No repeated drafts (LOI fix 1, the owner 10-25): a new email carrying a document an open email already carries is turned back with
// that draft's #id; a revision never is (so emails left open before 10-25 never block one); read by typed links.
{
  const door = src("server/drafts.ts");
  const at = door.indexOf('if (kind === "email" && !previous) {'), open = door.indexOf("await openEmailsCarrying(businessId, carried, null)"), made = door.indexOf("const draft = await inOneTransaction(businessId");
  if (at < 0 || open < 0 || open < at || made < open) fails.push("a second new email for a document an open email carries is not turned back before it is saved");
  if (door.indexOf('const links = await draftLinksBy(businessId, { documentId: documentIds });') < 0 || door.indexOf('await draftsAmong(businessId, links.map((l) => l.draftId), "email", ["draft", "flagged", "held"])') < 0) fails.push("open emails carrying a document are not read by typed links and status");
}
// One suite wording on every letter path (the owner 10-25: the no-deal letter read "Premises: 100A, 3,050 square feet", the deal letter
// "Suite 100A"): the premises' suite goes through suiteSaid on the listing path and the rep path (which the no-deal letter takes).
{
  const gen6 = src("server/verticals/realestate/generate.ts");
  const { suiteSaid } = await import("../server/verticals/realestate/deals");
  if (suiteSaid("100A") !== "Suite 100A" || suiteSaid("Suite 100A") !== "Suite 100A") fails.push(`a suite does not print as "Suite 100A" from both stored forms: ${suiteSaid("100A")} / ${suiteSaid("Suite 100A")}`);
  if (gen6.indexOf('const suiteLine = suiteSaid(String(f.suite ?? ""));') < 0 || gen6.indexOf('const suite = suiteSaid(String(deal.suite ?? ""));') < 0) fails.push("a letter's premises print the suite as stored, not through suiteSaid");
}
if (typeof re?.carriedStale !== "function" || typeof re?.documentAttachment !== "function" || !Array.isArray(re?.pdfKinds)) fails.push("the brokerage does not give act its stale check, its PDF and its PDF kinds");
if (fails.length) { console.error(`check-document-email: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-document-email: a new draft carries no document (2.6: a document's email is a held send); at his yes an out-of-date letter is refused before its blanks; it goes as its PDF; email_document is the email area's job on path B, a letter refused to email_letter");
