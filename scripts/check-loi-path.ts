/**
 * THE LOI PATH, END TO END, AS THE OWNER'S NORTHWIND TEST NEEDS IT (L127-L137, 10-23). A build check ($0, no database, no model): fails
 * with what it found.
 *  L127 a button that emails a letter names the same person in its label and its sentence (loiWork.ts emailStep), and no button's
 *       sentence sends a letter "to the other side";
 *  L128 a filled letter's email never goes without its PDF (heldSend.ts sendDraft: the held send, the one path since 2.6, attaches it at his yes);
 *  L129 a deal put on its listing gets the listing's broker as the open does; an LOI on a rep deal, nobody named, goes to that broker;
 *  L130 a rep deal's premises line is filled from its own records (generate.ts);
 *  L132 a company's people are put on its deals (open and tie);
 *       and a letter names the company, never its person beside it ("Northwind Dental", not "Northwind Dental and Daniel Rowe"): only the
 *       person's side of a tie (ofCompany false) is left out, so the company itself is never dropped (generate.ts holderNames);
 *  L77  an offer with no basis carries the listing's, said in the reply (L135 reverted by the owner);
 *  L136 the note on figures never names a check (draftTool.ts), and the records a draft is kept with are a source (drafts.ts);
 *  L137 the forms card shows no file name (templateDoor.ts).
 */
import { readFileSync } from "node:fs";
const { emailStep } = await import("../server/verticals/realestate/loiWork");
const { holderNames } = await import("../server/verticals/realestate/generate");

const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
for (const [to, letter] of [["Daniel Rowe", "the newest LOI for Northwind Dental"], [null, "the newest LOI for Northwind Dental"]] as Array<[string | null, string]>) {
  const s = emailStep(letter, to);
  if (to && (s.label.indexOf(to) < 0 || s.say.indexOf(to) < 0)) fails.push(`L127: the button to ${to} does not name them in both its label and its sentence`);
  if (s.say.indexOf(letter) < 0) fails.push("L127: the button's sentence does not name its letter");
  if (!to && (s.label.indexOf(" to ") >= 0 || s.say.indexOf("the other side") >= 0)) fails.push("L127: a button with nobody named names someone");
}
const loi = src("server/verticals/realestate/loiWork.ts"), held = src("server/verticals/realestate/heldSend.ts"), ops = src("server/verticals/realestate/entities/dealOps.ts");
const email = src("server/verticals/realestate/emailWork.ts"), gen = src("server/verticals/realestate/generate.ts"), tool = src("server/draftTool.ts"), drafts = src("server/drafts.ts");
const contactOps = src("server/entities/horizontal/contactOps.ts"), forms = src("server/verticals/realestate/entities/templateDoor.ts"), layer = src("server/oneLayer.ts");
const has = (s: string, x: string, why: string) => { if (s.indexOf(x) < 0) fails.push(why); };
// parse-only: the check reads our own source
if (/to the other side`/.test(loi)) fails.push("L127: an LOI button still sends a letter to \"the other side\"");
has(held, '(draft.kind !== "document" || !!draft.shareOnSend || letterId != null)', "L128: a filled letter's email can go without its PDF");
// L128 since 2.6: a letter's email is a held send (B); at his yes its letter is checked and attached as its PDF (documentSendChecks.ts carriedAtYes).
has(held, ".carriedAtYes(businessId, [letterId], ", "L128: a letter's held email is not checked and attached at his yes");
has(held, "letterAttachments = out.attachments;", "L128: a letter's held email does not carry its PDF");
if (layer.indexOf('"tool":"email_document"') >= 0) fails.push("L128: the prompt's example sends Claude to email_document, which it cannot call"); // parse-only: our own source
has(ops, "also.push(...(await marketBrokerOn(businessId, d.id, m, ctx.reason)));", "L129: a deal put on its listing does not get the listing's broker");
// L129 since 1cb: a letter is email_letter's alone (email_document refuses it as data, by its kind); its recipient is the person passed there.
has(email, 'const letter = letterRefused([String(named.kind)], Number(named.dealId) || deal.id);', "L129: email_document takes a deal's letter instead of handing it to email_letter");
if (email.indexOf("loiDefault") >= 0) fails.push("L129: email_document still picks a letter's recipient (deleted in 1cb)");
has(gen, 'if (!terms.premises && (deal.kind === "tenant_rep" || deal.kind === "buyer_rep"))', "L130: a rep deal's premises are not filled from its records");
has(ops, "await companyPeopleOnDeals(businessId, client.id, { onlyDeal: w.id", "L132: a deal opened for a company does not put its people on it");
has(contactOps, "personTied?.(businessId, person.id", "L132: a person tied to a company is not put on its deals");
{
  const parties = [{ role: "tenant", contactId: 2, isPrimary: true }, { role: "tenant", contactId: 1 }];
  const people = [{ id: 1, name: "Daniel Rowe" }, { id: 2, name: "Northwind Dental" }];
  const named = holderNames(parties, people, "tenant", new Set([1]));
  if (named !== "Northwind Dental") fails.push(`L132: a letter's client with the company's person beside it reads "${named ?? "blank"}", not the company`);
  if (holderNames(parties, people, "tenant") !== "Northwind Dental and Daniel Rowe") fails.push("L132: joint holders with no tie are no longer all named");
}
has(gen, "eqT(contactTies.ofCompany, false)", "L132: a letter leaves out both sides of a company's tie, so its client is blank");
// L77 kept (the owner's word 10-23, L135 reverted): an offer with no basis carries the listing's, and the reply says so.
has(ops, "AN OFFER ON A LISTING CARRIES THE LISTING'S BASIS", "L77: an offer with no basis no longer carries the listing's");
has(ops, "The basis was not said, so it is the listing's:", "L77: the reply does not say the basis came from the listing");
if (tool.indexOf("The number check flagged") >= 0 || tool.indexOf("in none of your records or your profile") >= 0) fails.push("L136: the note on figures names the check");
has(drafts, "...told, ...onRecords]", "L136: the records a draft is kept with are not a source for its figures");
if (forms.indexOf("${t.fileName}") >= 0) fails.push("L137: the forms card shows a file name");
// L146: deals opened before L132 get the company's people by the repair pass (company_people, applied in its order); a party that is a
// person's company is said as the company of its people on the deal page, web and server, by the typed tie (deals.ts companiesAmong).
{
  const rep = src("scripts/rc1/repairs.ts"), router = src("server/verticals/realestate/router.ts"), panel = src("client/src/shell/dealPanel.tsx");
  if (rep.indexOf('"won_space", "company_people"') < 0 || rep.indexOf('if (cls === "company_people")') < 0) fails.push("L146: the repair pass has no company_people class to apply");
  if (router.indexOf("companyOf: companies.get(p.contactId) ?? null") < 0 || panel.indexOf("The company of ${of.join") < 0) fails.push("L146: a company on a deal is shown as a person");
}
// L105 (first gap): a letter for a person with no deal. The company and the space come only from typed ids he named; the person alone
// is the client otherwise; no round, so every term is a named blank; the letter is filed on the person (or the company named), not a deal.
{
  const { contactParties } = await import("../server/verticals/realestate/generate");
  if (JSON.stringify(contactParties({ contactId: 7 })) !== JSON.stringify([{ role: "tenant", contactId: 7, isPrimary: true }])) fails.push("L105: a person's letter with no company named is not theirs alone");
  const withCo = contactParties({ contactId: 7, companyId: 9 });
  if (withCo[0]?.contactId !== 9 || !withCo[0]?.isPrimary || withCo[1]?.contactId !== 7) fails.push("L105: a named company is not the letter's client with its person beside it");
  const fd = src("server/verticals/realestate/capabilities/fillDocument.ts"), lw = src("server/verticals/realestate/loiWork.ts");
  // THE PLAN 11-02 (S7 as the desk ruled it): fill_letter takes a deal or a person with no deal (contactIds), exactly one, checked in code.
  if (lw.indexOf("if ((dealId == null) === (contactId == null))") < 0) fails.push("L105: a letter is not for exactly one of a deal or a person with no deal");
  void fd;
  if (gen.indexOf("input.forContact ? Promise.resolve(contactParties(input.forContact) as never)") < 0 || gen.indexOf("const round = input.forContact ? null") < 0) fails.push("L105: a letter with no deal reads a deal's parties or round");
  if (lw.indexOf("...(found.dealId ? { dealId: found.dealId } : { contactId: order.forContact!.contactId }), templateId: tpl.id,") < 0) fails.push("L105: a letter with no deal is not filed on the person, or a deal's letter not on its deal");
}
// L147: a form's count is what his records fill now, by the fill run dry; never the blanks merely placed on a field.
if (forms.indexOf("formFillsNow(businessId, t.id)") < 0 || forms.indexOf("of ${ph.length} blanks fill from a deal") >= 0) fails.push("L147: the forms card counts placed blanks, not what the records fill");
if (src("client/src/shell/YourForms.tsx").indexOf("of ${total} blanks fill from a deal") >= 0 || src("server/verticals/realestate/templatesRouter.ts").indexOf("fillsNow: await formFillsNow(biz.id, t.id)") < 0) fails.push("L147: the Forms screen counts placed blanks, not what the records fill");
if (fails.length) { console.error(`check-loi-path: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-loi-path: the LOI path holds: buttons say what they send, the letter goes as its PDF to the person named or the listing broker, its premises filled, the company's people on its deal, no basis from the listing, figures said plainly, no file names");
