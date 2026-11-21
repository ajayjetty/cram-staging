/**
 * EMAIL A DEAL'S LETTER, IN ONE CALL: THE DRAFT AND ITS HELD SEND (B3, the owner's build-1030; inv-1029 (a): he asked seven times since 10-24
 * to email the LOI to <person> and never received one. Six requests ended at a draft and the model never called act; the one act was
 * refused on blanks. Tonight it said "the app normally won't send a letter with blanks", which was false for his own client).
 *
 * Code does every step from records, by typed ids; no word of his is read:
 *  - the letter: the one he names (documentId), else the deal's newest letter of intent or purchase offer by #id;
 *  - who it goes to: the contact he names (toContactId), with the email address on file; none on file is refused, said why;
 *  - the email: its subject and words made here (the letter's kind and the deal; the blanks still empty, by name), with a line of his own
 *    when he said one (note, verbatim); an open email already carrying the letter is revised, never a second one;
 *  - the send: held for his yes in the same call, through the one hold every send takes (act send: its checks, what he is shown, the
 *    waiting item his yes runs). To his own client's side a letter with blanks goes stamped DRAFT (draftAct.ts toOwnSideOnly); to anyone
 *    else it is held with its blanks named, and on his yes goes as shown, each blank printed as a line (the desk's ruling 11-02 (2)). A send that cannot be held is refused with why, and the refusal is kept on the draft's record of
 *    actions (draftActions, outcome failed), so where it stands is on file: held, sent (act's own record), or refused and why.
 */
import { optionalRead } from "../../notRead";
import { resultText } from "../../sendResult";
import type { CapabilityCtx, SendAsked, SendHeld } from "../../capabilities/define";

/** The letters a deal's email carries: his letter of intent and his purchase offer (the deal's own paper, loiWork.ts paperOf). */
import { LETTER_KINDS } from "./documentKinds";

/** A stored title as he reads it: a dash between its parts said as a comma (rule 9). Pure. */
const noDash = (t: string) => t.replace(/\s*[–—]\s*/g, ", "); // parse-only: dash punctuation of our own stored title

/**
 * Where the send stands, typed: held for his yes (heldId, the waiting item); not held, with why (the draft is kept and the refusal is on its
 * record of actions); or refused before anything was drafted, with why. The key runner compares these fields, never the words.
 */
/**
 * A send's answer split for its two readers (2.6 S1): his words (no "(#<id>)", no "Nothing is held:" lead, a dash in a stored title said as a
 * comma) and the result's data line as it came (sendResult.ts resultLine: the one JSON line after the answer). Our own text only. Pure.
 */
export function splitRefusal(text: string): { forOwner: string; forModel: string } {
  // parse-only: our own result line (sendResult.ts), a line of its own that starts our JSON object
  const lines = text.split("\n");
  const data = lines.filter((l) => l.startsWith('{"data":'));
  // parse-only: our own lead, #id form and stored titles' dashes
  const forOwner = noDash(lines.filter((l) => !l.startsWith('{"data":')).join("\n").replace(/^\s*Nothing (is held|was done):\s*/, "").replace(/\s*\(#\d+\)/g, "").replace(/\s+/g, " ").trim());
  return { forOwner, forModel: data.join("\n") };
}

export type EmailLetterStatus = "held" | "not_held" | "refused" | "waiting";
export type EmailLetterOut = {
  status: EmailLetterStatus; said: string; refused?: string;
  dealId: number | null; documentId?: number;
  /** The task his yes answers: the held send's own (heldSends, the one path). */ heldTaskId?: number;
  to?: { contactId: number; name: string; email: string };
};

export async function emailLetter(ctx: CapabilityCtx, input: { dealId?: number; documentId?: number; toContactId?: number; note?: string }): Promise<EmailLetterOut> {
  const businessId = ctx.biz.id;
  const dealId = Number(input.dealId), toId = Number(input.toContactId);
  if (!Number.isInteger(dealId) || dealId <= 0) return { status: "refused", dealId: null, said: "", refused: "Nothing was drafted: which deal's letter (dealId) was not given." };
  if (!Number.isInteger(toId) || toId <= 0) return { status: "refused", dealId, said: "", refused: "Nothing was drafted: who it goes to (toContactId, a contact by #id) was not given. Ask him who, by name." };
  const { getDeal } = await import("./deals");
  const deal = await getDeal(businessId, dealId);
  if (!deal) return { status: "refused", dealId, said: "", refused: `Nothing was drafted: deal #${dealId} is not on file.` };

  // THE LETTER BEING MADE NOW IS THE ONE IT CARRIES (2.7 G1): with the letter's job for this deal queued in this turn or still running, the send
  // is kept on that job and held for his yes when the letter is filed, by its #id; never an earlier letter in its place.
  if (input.documentId == null) {
    const { sendWaitsForDocument, LETTER_JOBS } = await import("./sendWaits");
    const waits = await sendWaitsForDocument(businessId, { dealId }, LETTER_JOBS, { toContactId: toId, note: input.note ?? null });
    if (waits) {
      const { recordName } = await import("../../stepActions");
      const who = (await recordName(businessId, { type: "contact", id: toId })) ?? "them";
      return { status: "waiting", dealId, said: `The letter for ${noDash(deal.title)} is being made now. The email to ${who} carries it, and is held for your yes as soon as it is made. Nothing has gone out.` };
    }
  }
  // The letter: named, else the deal's newest by #id, saved (ready) only: a draft, failed or held letter is never the one it carries.
  const { getDeliverablesByBusinessId } = await import("../../db");
  const docs = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; kind: string; status: string; title: string; dealId?: number | null; templateId?: number | null }>)
    .filter((d) => d.dealId === dealId && LETTER_KINDS.has(d.kind) && d.status === "ready");
  const named = input.documentId != null ? docs.find((d) => d.id === Number(input.documentId)) : null;
  if (input.documentId != null && !named) return { status: "refused", dealId, said: "", refused: `Nothing was drafted: document #${input.documentId} is not a letter on ${noDash(deal.title)}.` };
  const letter = named ?? docs.sort((a, b) => b.id - a.id)[0];
  if (!letter) return { status: "refused", dealId, said: "", refused: resultText(`Nothing was drafted: no saved letter is on file for ${noDash(deal.title)}.`, { held: false, why: "no_ready_letter", dealId }, [{ job: "fill_letter", ids: { dealId } }]) };

  // Who it goes to, with the address on file.
  const { recordName } = await import("../../stepActions");
  const { getCustomerById } = await import("../../db");
  const person = (await getCustomerById(toId)) as { id: number; businessId: number; email?: string | null } | null;
  const name = person && person.businessId === businessId ? await recordName(businessId, { type: "contact", id: toId }) : null;
  if (!person || person.businessId !== businessId || !name) return { status: "refused", dealId, said: "", refused: `Nothing was drafted: contact #${toId} is not on file.` };
  if (!String(person.email ?? "").trim()) return { status: "refused", dealId, said: "", refused: `Nothing was drafted: ${name} has no email address on file. Ask him for it, then email the letter again.` };

  const to = { contactId: toId, name, email: String(person.email).trim() };
  // The email's words, from the records: the paper as its form calls itself (FIX4 D, loiWork.ts paperOfLetter).
  const { paperOfLetter } = await import("./loiWork");
  const own = await paperOfLetter(businessId, letter, deal.kind);
  const paper = own.one;
  const { valuesOf } = await import("./documentValues");
  // ITS BLANKS STILL EMPTY, AS THE FORM NAMES THEM (FIX4 D, the owner's yes 11-01: "Proposal valid until", not "Offer expires"): the
  // letter's own list of what is still blank (paper.blanks, kept by the fill under the form's labels: blankNames.ts namesOnList).
  const blanks = ((await valuesOf(businessId, letter.id, ["paper"])).paper?.blanks ?? []).map((b) => String(b).trim()).filter(Boolean);
  const subject = `${own.title}: ${noDash(deal.title)}`;
  const content = [
    "Hi {customer_name},",
    `Attached is the ${paper} for ${noDash(deal.title)}.${blanks.length ? ` It is a draft; still blank: ${blanks.join("; ")}.` : ""}`,
    ...(String(input.note ?? "").trim() ? [String(input.note).trim()] : []),
    ctx.biz.name,
  ].join("\n\n");

  // THE ONE PATH (2.6, DECISIONS 1x, 1af): the letter's email is a held send (heldSends, kind document) with these words, its letter by
  // its typed #id; at his yes it takes the one check both send paths take (documentSendChecks.ts). No draft is made, and act sends nothing.
  // Out of date now: nothing is held, said why (the same check at his yes holds it then too).
  const { staleOfCarried } = await import("../../documentSendChecks");
  const stale = await staleOfCarried(businessId, [letter.id]);
  if (stale) return { status: "not_held", dealId, documentId: letter.id, to, said: `The email to ${name} with the ${paper} cannot wait for your yes yet: ${noDash(stale)}`, refused: noDash(stale) };
  // ONE EMAIL PER LETTER AND PERSON: an earlier one of this letter to this address, still waiting, is withdrawn as it is replaced (marked, kept).
  const { heldRowsOf, insertHeldTask, withdrawHeldOn } = await import("./heldSendStore");
  const earlier = (await heldRowsOf(businessId, { status: ["held"], dealId })).filter((r) => r.documentId === letter.id && r.draft.to === to.email);
  if (earlier.length) await withdrawHeldOn(businessId, Array.from(new Set(earlier.map((r) => r.taskId))));
  const first = name.split(" ")[0];
  const body = content.split("{customer_name}").join(first); // parse-only: our own placeholder in our own words
  const doc = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; slug?: string | null }>).find((d) => d.id === letter.id);
  const { absoluteUrl } = await import("./cardText");
  const { heldDraftsBlock } = await import("./heldSend");
  const { zoneOf } = await import("./zone");
  const draft: import("./heldSend").HeldDraft = {
    id: `letter-${letter.id}-${Date.now().toString(36)}`,
    kind: "document",
    title: `${own.title} to ${name}`,
    description: `The ${paper} on ${noDash(deal.title)}, emailed to ${name}`,
    channel: "email",
    to: to.email,
    subject,
    body,
    recipients: [{ id: toId, name, email: to.email }],
    held: true,
    // parse-only: file extension
    ...(doc?.slug ? { attachment: { url: absoluteUrl(`/d/${doc.slug}.pdf?download=1`), filename: `${own.title.replace(/[^\w.-]+/g, "-")}.pdf` } } : {}),
    attachedFor: { dealId, documentId: letter.id },
  };
  // WHO IT IS FROM, SAID ONCE BEFORE HIS FIRST EMAIL GOES (L133, server/senderCheck.ts), on what he approves, as the draft-and-act hold said it.
  const senderAsk = await (await import("../../senderCheck")).senderAtHold(businessId).catch((e) => optionalRead("senderAtHold (an empty answer is used in its place)", e) ?? "");
  const heldTaskId = await insertHeldTask(businessId, {
    title: `Email: ${paper} to ${name}`,
    description: [`Deal: ${noDash(deal.title)}`, `Document: ${own.title} (#${letter.id})`, `To: ${name} (${to.email})`, ...(senderAsk ? ["", senderAsk] : []), "", heldDraftsBlock([draft], "Email drafted", await zoneOf(businessId))].join("\n"),
    recordKind: "documentEmail", documentId: letter.id, documentTitle: own.title.slice(0, 512), toName: name.slice(0, 255), toEmail: to.email,
    dealId, dealTitle: deal.title,
  }, [draft]).catch((e: unknown) => { console.error(`[email_letter] biz=${businessId} deal #${dealId}: the held email could not be written: ${(e as Error)?.message}`); return null; });
  if (heldTaskId == null) return { status: "not_held", dealId, documentId: letter.id, to, said: `The email to ${name} with the ${paper} could not be held just now; nothing is waiting. Asking again tries again.`, refused: "the hold could not be saved" };
  const { keepHeldDocument, logHeldDocumentNotKept } = await import("./heldDocuments");
  await keepHeldDocument(businessId, heldTaskId, letter.id).catch((e) => logHeldDocumentNotKept(businessId, heldTaskId, letter.id, e));
  return { status: "held", dealId, documentId: letter.id, to, said: `The email to ${name} (${person.email}) with the ${paper} is drafted, and its send waits for your yes. Nothing has gone out.${blanks.length ? ` Still blank on it, printed as lines: ${blanks.join("; ")}.` : ""}${senderAsk ? ` ${senderAsk}` : ""}`, heldTaskId };
}

/**
 * A SEND ASKED IN THE SAME MESSAGE AS THE DOCUMENT (FIX3, the desk 10-31: "fill it ... and send it to <their contact>"; the fill is done in a job
 * after the turn, so the send was never made). Called with the document the work just filed, by #id, and who it goes to by contact #id,
 * both typed: a letter goes as emailLetter holds it (drafted, its send held for his yes; with blanks, to his own client's side, stamped
 * DRAFT); any other document as email_document holds it (its held message, read back by the document's #id). Nothing is ever sent here.
 */
export async function holdSendAfter(ctx: CapabilityCtx, send: SendAsked, documentId: number): Promise<SendHeld> {
  const businessId = ctx.biz.id;
  const { getDeliverablesByBusinessId } = await import("../../db");
  const doc = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; kind: string; title: string; dealId?: number | null }>).find((d) => d.id === documentId);
  if (!doc) return { status: "refused", documentId, said: `Nothing was held: document #${documentId} is not on file.`, line: "The email was not drafted or held: the document made could not be read back. Nothing was sent." };
  const note = String(send.note ?? "").trim();
  // What he reads of it, from the typed outcome (rule 9: no #id, no note to Claude): held, by whom and with what; else the hold's own reason.
  const { recordName } = await import("../../stepActions");
  const who = await recordName(businessId, { type: "contact", id: send.toContactId });
  const heldLine = `The email${who ? ` to ${who}` : ""} with ${noDash(doc.title)} is drafted and held for your yes. Nothing has gone out.`;
  const notLine = (said: string) => `The email was not held: ${splitRefusal(said).forOwner} Nothing was sent.`;
  if (LETTER_KINDS.has(doc.kind) && doc.dealId != null) {
    const out = await emailLetter(ctx, { dealId: doc.dealId, documentId, toContactId: send.toContactId, ...(note ? { note } : {}) });
    const said = out.status === "refused" ? (out.refused ?? "") : out.said;
    // Called with the document the job filed, by #id, so it never waits again (sendWaits.ts is skipped for a named letter).
    return { status: out.status === "waiting" ? "not_held" : out.status, documentId, ...(out.heldTaskId ? { heldTaskId: out.heldTaskId } : {}), said, line: out.status === "held" ? heldLine : notLine(out.refused ?? said) };
  }
  // Any other document: the one email_document hold, then its held message read back by the document's #id (held since this call).
  const since = new Date();
  const { execEmailDocument } = await import("./emailWork");
  const said = await execEmailDocument(ctx.biz as never, { documentId, toContactId: send.toContactId, ...(doc.dealId != null ? { dealId: doc.dealId } : {}), ...(note ? { note } : {}) }, ctx.said);
  const { getDb } = await import("../../db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { heldSends } = await import("../../../drizzle/schema");
  const { and, eq, gte, desc } = await import("drizzle-orm");
  const [row] = await db.select({ taskId: heldSends.taskId }).from(heldSends)
    .where(and(eq(heldSends.businessId, businessId), eq(heldSends.documentId, documentId), eq(heldSends.status, "held"), gte(heldSends.heldAt, since)))
    .orderBy(desc(heldSends.id)).limit(1);
  return row ? { status: "held", documentId, heldTaskId: row.taskId, said, line: heldLine } : { status: "not_held", documentId, said, line: notLine(said) };
}

/**
 * THE SAME WORK, CALLED BY THE KEY RUNNER (R3: `await fn(36, input)`, no model): the business by #id, the input typed; returns the typed
 * result. Held outside a conversation, so no conversation's "yes" answers it; it waits on Today.
 */
export async function emailLetterFor(businessId: number, input: { dealId: number; toContactId: number; documentId?: number; note?: string }): Promise<EmailLetterOut> {
  const { getBusinessById } = await import("../../db");
  const biz = (await getBusinessById(businessId)) as { id: number; name: string } | null;
  if (!biz) return { status: "refused", dealId: input.dealId ?? null, said: "", refused: `business #${businessId} is not on file` };
  return emailLetter({ biz: { id: biz.id, name: biz.name }, said: "", claudeCall: false }, input);
}
