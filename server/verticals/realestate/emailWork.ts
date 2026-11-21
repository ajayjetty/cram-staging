/**
 * "Send the LOI to the landlord's broker." A document, to a person on the deal, held.
 *
 * `send_loi` hands the owner a link; it never emails anyone. The sentence a broker says
 * is "send it to their email", and until tonight that had nowhere to go: the address is
 * on the deal's record (Block 1 put it there), the letter is on file, and nothing joined
 * them. This door does. It reads the recipient off the deal's people by role or by name,
 * takes the newest ready document of the kind asked for, writes a short cover note with
 * the PDF link, and HOLDS the email on a record the same way the tenant-ops lane holds a
 * dispatch. "Send it" fires it through `approve_send`; the Sent shelf's Send button fires
 * it the same way. Nothing here sends.
 *
 * ## What it refuses, and says
 *
 * A person with no email on file: named, with the sentence that fixes it. A document
 * that is still a draft with blanks: named, with "redo" as the way out. A recipient it
 * cannot pick (two co-brokers, nobody on the other side): asks. A note the owner did
 * not say: dropped, never invented. No regex in this file.
 */
import { optionalRead } from "../../notRead";
import { namedExactly } from "../../resolver";
import { keepHeldDocument, logHeldDocumentNotKept } from "./heldDocuments";
import { bothSidesFor, bothSidesLine } from "./peopleSides";
import { zoneOf } from "./zone";
import { outOfDateDocuments, type OutOfDate } from "./documentSources";
import type { OutboundCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import { getBusinessById, getCustomersByBusinessId, insertFeedItem } from "../../db";
import { looksLikeEmail } from "../../people";
import { ENV } from "../../_core/env";
import { absoluteUrl, replyWithCard } from "./cardText";
import { dealOfCall } from "./dealWork";
import { getDeal, partiesWithNames } from "./deals";
import { wroteOnDeal } from "./lastList";
import { documentChoices, readDealId, saidDealId } from "./dealChoice";
import { deliverableHeadlines } from "./deliverablesRead";
import { singularFor, storedKeysFor } from "./documentKinds";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { insertHeldTask } from "./heldSendStore";
import { LISTING_ROLES, dealsOnListing } from "./listingDeals";
import { listingName } from "./listingOffers";
import { sayForBlank } from "./blankNames";
import { resultLine, resultText, type NextStep } from "../../sendResult";
import { documentSendStep, OWN_SEND_JOB } from "./documentSend";
import { couldNotRead, backgroundWriteFailed } from "../../notRead";
import { PACKAGE_HELD, PACKAGE_KIND } from "./listingPackage";

/**
 * A MARKETING PACKAGE STILL HELD IS NOT EMAILED (the desk on stable-2026-10-15-29): it is filed under a confidentiality hold,
 * released only by his own release, never by a send. Said plainly and nothing is held. By its stored kind and status.
 */
/**
 * A DEAL'S LETTER IS NOT EMAILED HERE (plan 11-03, batch A; DECISIONS 1cb): email_letter alone emails it (2.6 B1; rule 21). Refused as
 * data with that job, by the document's typed kind (documentSend.ts OWN_SEND_JOB); null for every other document. Pure.
 */
function letterRefused(kinds: readonly string[], dealId: number | null | undefined): string | null {
  const own = kinds.map((k) => OWN_SEND_JOB[k]).find(Boolean);
  if (!own) return null;
  return resultText("Nothing was held here: a letter goes by its own email.", { held: false, refused: "letter" }, [{ job: own, ...(dealId ? { ids: { dealId } } : {}) }]);
}

function packageHeld(d: { id: number; kind: string; status?: string | null; title?: string | null }): string | null {
  if (String(d.kind) !== PACKAGE_KIND || d.status !== "needs_owner") return null;
  return resultText(`**${d.title ?? "The marketing package"}** is still held: ${PACKAGE_HELD} Nothing was held or sent.`, { held: false, why: "document_private", documentId: d.id },
    [{ job: "change_a_record", kind: "document", ids: { documentId: d.id }, args: { op: "release" } }, documentSendStep(d, { documentId: d.id })]);
}
import { namePossessive } from "../../../shared/possessive";

type Biz = { id: number; name: string };
export type EmailDocumentArgs = { deal?: string; dealId?: number | string; documentId?: number | string; toContactId?: number | string; toRole?: string; document?: string; to?: string; note?: string;
  /** A file he uploaded, by its file id: it goes as itself, attached, held for his yes (Flow 5, 10-15). */
  fileId?: number | string };

const when = (d: Date | string | null | undefined): string => {
  const x = d ? new Date(d) : null;
  return x && !Number.isNaN(x.getTime()) ? x.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
};

/**
 * A document of his on no deal, emailed by its #id to the contact or address he gives, held for his yes; null when the
 * document is on a deal (the deal's own path takes it). Who it goes to is never taken from a deal it is not on.
 */
async function emailDocumentOnNoDeal(biz: Biz, args: EmailDocumentArgs): Promise<string | null> {
  const id = readDealId(args.documentId);
  let docs: Awaited<ReturnType<typeof deliverableHeadlines>>;
  try { docs = await deliverableHeadlines(biz.id); }
  catch { return "Your documents could not be read just now, so nothing was held. Try again in a moment."; }
  const doc = docs.find((d) => d.id === id);
  // parse-only: an id as typed (#12) read as a number
  if (!doc) return `There is no document #${String(args.documentId).replace(/^#/, "").trim()} on file. Nothing was held.`;
  const letter = letterRefused([String(doc.kind)], doc.dealId ? Number(doc.dealId) : null);
  if (letter) return letter;
  if (doc.dealId) return null;
  const pkgHeld = packageHeld(doc as never);
  if (pkgHeld) return pkgHeld;
  // A survey only he can see is held to send like a ready one; the send itself releases it (the desk, 10-14).
  const share = doc.status === "needs_owner" || String(doc.kind) === "loi" || String(doc.kind) === "packet" || String(doc.kind) === "form" || String(doc.kind) === "availability_survey" ? await shareOnSend(biz.id, doc.id) : null;
  if (typeof share === "string") return share;
  if ((doc.status !== "ready" && !share) || doc.blanks?.length) return notReadyToSend(biz.id, doc, "document", doc.title ?? "it");
  // Who: the contact Claude named by #id, else the address he gave; neither is asked.
  let name = "", email = "", contactId = 0;
  // parse-only: an id as typed (#12) read as a number
  const idRaw = String(args.toContactId ?? "").trim().replace(/^#/, "");
  if (idRaw) {
    let people: Array<{ id: number; name: string | null; email: string | null }>;
    try { people = (await getCustomersByBusinessId(biz.id)) as never; }
    catch { return "Your contacts could not be read just now, so nothing was held. Try again in a moment."; }
    const c = people.find((p) => p.id === Number(idRaw));
    if (!c) return `There is no contact #${idRaw}. Nothing was held.`;
    if (!c.email) return `**${c.name ?? "That contact"}** has no email on file, so nothing was held. Nothing was sent.`;
    name = c.name ?? c.email; email = c.email; contactId = c.id;
  } else if (looksLikeEmail((args.to ?? "").trim())) {
    email = args.to!.trim(); name = email;
  } else {
    return resultText(`Who gets **${doc.title}**? Nothing is held yet.`, { held: false, why: "no_recipient", documentId: doc.id }, [documentSendStep(doc as { kind?: string | null }, { documentId: doc.id })]);
  }
  // The reply-to on the email: a failed read throws and nothing is held (never an email held without it).
  const business = await getBusinessById(biz.id);
  const replyTo = (business?.email ?? "").trim() || undefined;
  const first = name.split(" ")[0];
  const link = absoluteUrl(`/d/${doc.slug}.pdf`);
  const noteKept = (args.note ?? "").trim();
  // parse-only: an email address (has an @), machine data
  const body = [first.includes("@") ? "Hello," : `Hi ${first},`, "", `Please find "${doc.title}" here: ${link}`, ...(noteKept ? ["", noteKept] : []), "", `${biz.name}`].join("\n");
  const draft: HeldDraft = {
    id: `email-${doc.id}-${Date.now().toString(36)}`,
    kind: "document", title: `${doc.title} to ${name}`, description: `${doc.title}, emailed to ${name}`,
    channel: "email", to: email, subject: String(doc.title ?? "A document"), body,
    recipients: [{ id: contactId, name, email }], held: true,
    ...(replyTo ? { replyTo } : {}),
    // parse-only: file extension or MIME type
    attachment: { url: absoluteUrl(`/d/${doc.slug}.pdf?download=1`), filename: `${String(doc.title ?? "document").replace(/[^\w.-]+/g, "-")}.pdf` },
    ...(share ? { shareOnSend: { documentId: doc.id, by: share.by } } : {}),
  };
  const taskId = await insertHeldTask(biz.id, {
    title: `Email: ${doc.title} to ${name}`,
    description: [`Document: ${doc.title} (#${doc.id}, made ${when(doc.createdAt)})`, `To: ${name} (${email})`, "", heldDraftsBlock([draft], "Email drafted", await zoneOf(biz.id))].join("\n"),
    recordKind: "documentEmail", documentId: doc.id, documentTitle: String(doc.title ?? "").slice(0, 512) || null, toName: name.slice(0, 255), toEmail: email,
  }, [draft]).catch((e: unknown) => { console.error(`[email_document] biz=${biz.id}: the held email could not be written: ${(e as Error)?.message}`); return null; });
  if (taskId == null) return "I could not hold that email just now. Try again in a moment; nothing was sent.";
  { const tid = taskId; await keepHeldDocument(biz.id, tid, doc.id).catch((e) => logHeldDocumentNotKept(biz.id, tid, doc.id, e)); }
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    // say-ok: a feed item he reads, about a send held for his yes
    content: `✉️ Holding ${doc.title}, addressed to ${name}. Nothing sent until you say so.`,
    metadata: { link: "/app/library/sent", cta: "See what is held", taskId },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const card: OutboundCard = { kind: "outbound", state: "held", title: `${doc.title} to ${name}`, what: "Email", to: [{ name, detail: email }], total: 1, preview: body } as never;
  // What they will read, quoted, as the deal's own email says it: the card and the words carry the same facts (cardText.ts).
  // Who it is signed as, said once before his first email (L133, senderCheck.ts), as the deal's own hold says it: a document on no deal
  // (an owner statement, a flyer) is held on the same one path, so his first yes sends it (2.6, one path; the gate's D1 run, 11-03).
  const senderAsk = await (await import("../../senderCheck")).senderAtHold(biz.id).catch((e) => optionalRead("senderAtHold (an empty answer is used in its place)", e) ?? "");
  const lines = [`**${doc.title} is held for your yes, to ${name}${name === email ? "" : ` (${email})`}.** Nothing has been sent.`, ...(senderAsk ? ["", senderAsk] : []), "", "What they will read:", body.split("\n").map((l) => `> ${l}`).join("\n")];
  return replyWithCard(card, lines) ?? lines.join("\n");
}

/**
 * HIS UPLOAD, EMAILED TO SOMEONE ON THE DEAL (Flow 5, 10-15): held as the one email with an attachment every send is held
 * as (email_person's hold, with its checks of the file and the address), so his yes sends exactly it, with the file.
 */
async function emailUploadOnDeal(biz: Biz, deal: { id: number; title: string; side?: string | null }, fileId: number | null, args: EmailDocumentArgs, said: string): Promise<string> {
  const { getBusinessDocumentOf } = await import("../../db");
  // A failed read is never "there is no file #N".
  let file: { id: number; fileName: string } | undefined;
  try { file = fileId ? ((await getBusinessDocumentOf(biz.id, fileId)) as { id: number; fileName: string } | undefined) : undefined; } catch (e) {
    console.error(`[email_document] biz=${biz.id}: file #${fileId} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead(`your file #${fileId}`);
  }
  // parse-only: an id as typed (#12) read as a number
  if (!file) return resultText(`There is no file #${String(args.fileId ?? "").replace(/^#/, "").trim()} of yours. Nothing was held.`, { held: false, why: "file_not_on_file" }, [{ job: "read_file" }]);
  // Who is on the deal: a failed read throws, never "nobody on the deal".
  const parties = (await partiesWithNames(biz.id, deal.id)) as Party[];
  const pick = pickRecipient(args, parties);
  if (!pick.ok) return pick.why;
  const name = "party" in pick ? (pick.party.name ?? "them") : pick.name;
  const email = "party" in pick ? pick.party.email : pick.email;
  if (!email) {
    return resultText(`**${name}** is on **${deal.title}** but has no email on file, so nothing was held and ${file.fileName} is not attached to anything. Nothing was sent.`, { held: false, why: "no_email_on_file", fileId: file.id, dealId: deal.id },
      [{ job: "change_a_record", kind: "contact", args: { op: "update", fact: "email" } }, documentSendStep(null, { fileId: file.id, dealId: deal.id })]);
  }
  const first = name.split(" ")[0];
  const noteKept = (args.note ?? "").trim();
  // parse-only: an email address (has an @), machine data
  const body = [first.includes("@") ? "Hello," : `Hi ${first},`, "", `Attached is ${file.fileName}.`, ...(noteKept ? ["", noteKept] : []), "", `${biz.name}`].join("\n");
  // email_person's checks of the address and the file are registered where it lives.
  await import("../../emailPerson");
  const { HOLD_CHECK_FAILED, holdArgsFor, holdNoteFor, holdRefusalFor } = await import("../../holdNotes");
  const { saveHeldStep } = await import("../../heldSteps");
  const settled = await holdArgsFor("email_person", biz.id, { to: email, subject: file.fileName, body, attach: [file.id] }, said);
  const checks = await holdRefusalFor("email_person", biz.id, settled, said);
  if (checks.refused) return checks.refused;
  // A send check that could not run holds, said (the desk's ruling 10-30), never quietly.
  const failedSaid = checks.failed ? HOLD_CHECK_FAILED : "";
  const shown = [await holdNoteFor("email_person", biz.id, settled, said), failedSaid].filter(Boolean).join("\n\n");
  const id = await saveHeldStep(biz.id, { tool: "email_person", args: settled, said, why: `his file emailed on ${deal.title}`, shown });
  if (!id) return "I could not hold that email just now. Try again in a moment; nothing was sent.";
  wroteOnDeal(biz.id, deal.id);
  return [`**${file.fileName} is held for your yes, to ${name} (${email}), attached.** Nothing has been sent.`, ...(failedSaid ? ["", failedSaid] : []), "", "What they will read:", body.split("\n").map((l) => `> ${l}`).join("\n")].join("\n");
}

type Party = { contactId: number; role: string; name: string | null; email: string | null };

/**
 * Who it goes to (Improvement 33, group 4): a person ON THIS DEAL named by their contact #id
 * (toContactId), the one holder of a role Claude names (toRole), or an address the owner said. With nobody named the
 * deal's people are listed (step 6, the owner's order 10-21: the other side of the table is never taken). A role word list and a
 * name matched by a piece of it (a first name, a substring) are gone: they picked the person.
 * Anything else lists the deal's people with their ids, and nothing is held.
 */
function pickRecipient(args: { to?: string; toContactId?: unknown; toRole?: string }, parties: Party[]):
  | { ok: true; party: Party }
  | { ok: true; email: string; name: string }
  | { ok: false; why: string } {
  const list = (lead: string) => [lead, ...parties.map((p) => `- #${p.contactId} ${p.name ?? "unnamed"} (${p.role.split("_").join(" ")}${p.email ? `, ${p.email}` : ", no email on file"})`)].join("\n");
  const want = (args.to ?? "").trim().toLowerCase();
  // parse-only: an email address (has an @), machine data
  if (want.includes("@")) {
    // The address Claude typed; the email waits for his yes, which shows it (the owner, 10-05).
    return { ok: true, email: want, name: want };
  }
  if (args.toContactId != null && String(args.toContactId).trim()) {
    // parse-only: an id as typed (#12) read as a number
    const id = Number(String(args.toContactId).trim().replace(/^#/, ""));
    const party = parties.find((p) => p.contactId === id);
    // parse-only: an id as typed (#12) read as a number
    return party ? { ok: true, party } : { ok: false, why: list(`Contact #${String(args.toContactId).replace(/^#/, "").trim()} is not on this deal, so nothing was held. On it:`) };
  }
  const role = (args.toRole ?? "").trim().toLowerCase();
  if (role) {
    const holders = parties.filter((p) => p.role === role);
    if (!holders.length) return { ok: false, why: resultText(`Nobody is on the deal as the ${role.split("_").join(" ")}. Nothing was held.`, { held: false, why: "no_party_in_role", role },
      [{ job: "change_a_record", kind: "deal_party", args: { op: "add", role } }, documentSendStep()]) };
    if (holders.length === 1) return { ok: true, party: holders[0] }; // party-pick-ok: its only holder
    return { ok: false, why: list(`${holders.length} people are on the deal as ${role.split("_").join(" ")}. Which one? Pass their id:`) };
  }
  // A name only lists the deal's people, each with their id (G3.13: no write takes a name for a reference).
  if (want) return { ok: false, why: list(`Which person on the deal is "${args.to}"? Nothing is held yet; pass their id:`) };
  return {
    ok: false,
    why: parties.some((p) => p.email)
      ? list("Who should it go to? Nothing is held yet; pass their id:")
      : resultText("Nobody on the deal has an email on file yet. Nothing was held.", { held: false, why: "no_party_with_email" }, [{ job: "change_a_record", kind: "deal_party", args: { op: "add" } }, documentSendStep()]),
  };
}

/**
 * A LETTER WITH BLANKS DOES NOT GO OUT (the owner's rule, 09-26; Improvement 2).
 *
 * "Just email it" on a letter with blanks got the same paragraph every time it was asked.
 * The first time, the rule is said once, each blank is named with what goes in it, and the
 * way out is one sentence that fills them all. Asked again soon after about the same
 * document, the answer is one short line: the owner heard the rule already.
 */
const TOLD_MS = 30 * 60_000;
const told = new Map<string, number>();

export function notReadyToSend(
  businessId: number, d: { id: number; blanks?: string[] | null; status?: string | null }, word: string, dealTitle: string,
  nowMs = Date.now(),
): string {
  const blanks = (d.blanks ?? []).map(String).filter(Boolean);
  const key = `${businessId}:${d.id}`;
  const again = nowMs - (told.get(key) ?? -Infinity) < TOLD_MS;
  told.set(key, nowMs);
  // HELD FOR HIS LOOK, NOT A DRAFT (item 73, 10-05: a flyer just made answered "still a draft ... redo
  // once the terms are in", with no blanks and the terms on file). The gate held it; his release lets it go.
  if (!blanks.length && d.status === "needs_owner") {
    // say-ok: confidentiality hold (held for his look because it repeats something private)
    return `The ${word} on **${dealTitle}** is held for your look first: it repeats something private, or a line in it was flagged. Open it, and say "release the ${word}" when it can go; then say "email it" and the email is held for your send. Nothing was sent.`;
  }
  if (!blanks.length) {
    return again
      ? resultText("Still a draft, so it stays here. Nothing was sent.", { held: false, why: "document_draft" }, [documentSendStep(null, { documentId: d.id })])
      : resultText(`The ${word} on **${dealTitle}** is still a draft, so nothing was held or sent.`, { held: false, why: "document_draft" }, [documentSendStep(null, { documentId: d.id })]);
  }
  const names = blanks;
  if (again) {
    return resultText(`Still ${blanks.length} blank${blanks.length === 1 ? "" : "s"} (${names.join(", ")}), so it stays here. Nothing was sent.`, { held: false, why: "blanks_left", blanks: names }, [documentSendStep(null, { documentId: d.id })]);
  }
  return [
    `A letter with blanks does not go out, so I have not sent the ${word} on **${dealTitle}**. ${blanks.length === 1 ? "One blank is" : `${blanks.length} blanks are`} left:`,
    ...names.map((b) => `- ${sayForBlank(b) ? `${b}: ${sayForBlank(b)}` : b}`),
    resultLine({ held: false, why: "blanks_left", blanks: names }, [documentSendStep(null, { documentId: d.id })]),
  ].join("\n");
}

/**
 * A survey only he can see, asked to be emailed: who asked (the owner behind this turn), so the email is held as for a
 * ready one and the send itself releases it (heldSend). Null when it is not such a survey; the line to say when there
 * is no owner behind the turn.
 */
async function shareOnSend(businessId: number, id: number): Promise<{ by: number } | string | null> {
  const { sharedBySend } = await import("./docWork");
  const got = await sharedBySend(businessId, id);
  return got === "not his" ? "A document only you can see is sent or shared only by you, in your own chat. Nothing was held or sent." : got;
}

/** The documents chat can make, by stored key, and the tool that makes each one. */
const MAKE_IN_CHAT: Array<[string, (dealId: number) => NextStep]> = [
  ["listing_report", (id) => ({ job: "listing_report", ids: { dealId: id } })],
  ["flyer", (id) => ({ job: "make_flyer", ids: { dealId: id } })],
  ["loi", (id) => ({ job: "fill_letter", ids: { dealId: id } })],
  ["addendum", (id) => ({ job: "fill_document", ids: { dealId: id }, args: { document: "addendum" } })],
  ["purchase_offer", (id) => ({ job: "fill_letter", ids: { dealId: id } })],
  ["availability_survey", () => ({ job: "survey_for_search" })],
];

/** On the held email's card and in its lines when the out-of-date check could not be made (the desk, 10-10). */
export const STALE_NOT_CHECKED = "Whether it is out of date could not be checked just now, so it may be. The held email carries this one as it stands";
/** Said in place of a hold on a listing's deal when the deals on the listing could not be read (the desk, 10-10). */
export const LISTING_DEALS_NOT_READ = "The deals on this listing could not be read just now, so nothing was held to be emailed. Nothing was sent.";
/** Said in place of a hold when the both-sides guard could not be read (the desk, 10-10). */
export const BOTH_SIDES_NOT_READ = "Whether you are on both sides of this building could not be read just now, so nothing was held to be emailed. Nothing was sent.";

export async function execEmailDocument(biz: Biz, args: EmailDocumentArgs, said = ""): Promise<string> {
  // A DOCUMENT ON NO DEAL, BY ITS ID (the realtor's #3432/#3434: a PDF made in chat, filed in his documents, and a flyer
  // made from a file, could not be emailed: only a deal's own documents were ever found). Named by its #id, with no deal.
  if (saidDealId(args.documentId) && args.dealId == null && !args.deal?.trim()) {
    const onNoDeal = await emailDocumentOnNoDeal(biz, args);
    if (onNoDeal !== null) return onNoDeal;
  }
  const found = await dealOfCall(biz.id, args.deal, undefined, args.dealId);
  if ("ask" in found) return found.ask;
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return "I could not find that deal on the record.";
  // THE DOCUMENT BEING MADE NOW IS THE ONE IT CARRIES (2.7 G1): naming no document, with a document job for this deal queued in this turn or
  // still running, the send is kept on that job and held for his yes when its document is filed, by its #id; never an earlier one instead.
  const toWaiting = Number(String(args.toContactId ?? "").trim().replace(/^#/, "")); // parse-only: our own #id form
  if (!saidDealId(args.documentId) && Number.isInteger(toWaiting) && toWaiting > 0) {
    const { sendWaitsForDocument, DOCUMENT_JOBS } = await import("./sendWaits");
    const waits = await sendWaitsForDocument(biz.id, { dealId: deal.id }, DOCUMENT_JOBS, { toContactId: toWaiting, note: args.note ?? null });
    if (waits) return resultText(`The document for **${deal.title}** is being made now. The email carries it, and is held for your yes as soon as it is made. Nothing has gone out.`, { held: false, waiting: true, on: waits === "queued" ? "the_job_this_message_started" : "a_running_job", dealId: deal.id });
  }
  // THE GUARD (Improvement 7): on both sides of one building, nothing goes until both
  // parties' consent is recorded.
  //
  // THE GUARD NOT READ IS NOT THE GUARD PASSED (the desk, 10-10). The read was softened here and inside the
  // reader, so when it failed the firm read as on one side only and the document was held to be emailed. Now
  // nothing is held: he is told the check could not be made.
  let both: Awaited<ReturnType<typeof bothSidesFor>>;
  try { both = await bothSidesFor(biz.id, deal.id); }
  catch (e) {
    console.error(`[email_document] biz=${biz.id}: whether the firm is on both sides of deal #${namePossessive(deal.id)} building could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return resultText(BOTH_SIDES_NOT_READ, { held: false, why: "check_not_made", check: "both_sides" }, [documentSendStep()]);
  }
  if (both && !both.consented) {
    // The line ends in its note for Claude; the fact goes before that paragraph.
    const [fact, ...note] = bothSidesLine(deal.title, deal.side ?? "", both).split("\n\n");
    return [`${fact} Nothing was held or sent.`, ...note].join("\n\n");
  }

  // A FILE HE UPLOADED GOES AS ITSELF, ATTACHED, HELD FOR HIS YES LIKE EVERY SEND (the test lane's Flow 5, 10-15: his own
  // survey could not be emailed from here). By its typed file id; the deal's own party gets it, as for a document made here.
  if (saidDealId(args.fileId)) return emailUploadOnDeal(biz, deal, readDealId(args.fileId), args, said);

  // The document: the newest READY one of the kind asked for, on this deal.
  const keys = args.document ? storedKeysFor(args.document) : [];
  if (args.document && !keys.length) return `I do not know a document called "${args.document}". Letters of intent, addenda, packets of forms, surveys, offers, statements and flyers I can send.`;
  // An activity report is the LISTING's document, filed on the listing's first deal: asked for
  // from any company's deal on that listing, it is found (New feature 71).
  const listingRoles = LISTING_ROLES[deal.kind];
  //
  // THE DEALS ON THE LISTING, UNREADABLE, ARE NOT "NO OTHER DEAL" (the desk, 10-10). Who an activity report may go
  // to is decided from them: softened, a failed read showed no company on the listing, so the rule that keeps the
  // report from a company could not see one. Nothing is held on a read that failed.
  let onListing: Awaited<ReturnType<typeof dealsOnListing>> = [];
  if (listingRoles) {
    try { onListing = await dealsOnListing(biz.id, deal.kind, [deal.propertyId], deal.suite, deal.id, true); }
    catch (e) {
      console.error(`[email_document] biz=${biz.id}: the deals on the listing of deal #${deal.id} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return resultText(LISTING_DEALS_NOT_READ, { held: false, why: "check_not_made", check: "listing_deals" }, [documentSendStep()]);
    }
  }
  const listingIds = new Set(onListing.map((d) => String(d.id)));
  const every = await deliverableHeadlines(biz.id);
  // THE DOCUMENT CLAUDE NAMED BY ITS ID, MADE FOR THE DEAL'S OWN SEARCH (the bridge run 10-22, F5/05): a survey made for a
  // client's search before the deal was opened from it carries the search's id, not the deal's. It is this deal's when that
  // search is tied to this deal (searches.dealId, set at open_deal). Read by typed ids: the named document's searchId, then
  // that one search's dealId.
  const namedId = saidDealId(args.documentId) ? readDealId(args.documentId) : null;
  const namedDoc = namedId == null ? undefined : every.find((d) => d.id === namedId);
  const ofDealsSearch = namedDoc && namedDoc.searchId != null && String(namedDoc.dealId ?? "") !== String(deal.id)
    ? (await (await import("./scoreWork")).searchById(biz.id, namedDoc.searchId))?.dealId === deal.id
    : false;
  const docs = every
    .filter((d) => String(d.dealId ?? "") === String(deal.id) || (String(d.kind) === "listing_report" && listingIds.has(String(d.dealId ?? ""))) || (ofDealsSearch && d.id === namedId))
    // parse-only: membership in a typed list of ids, keys or enum values
    .filter((d) => !keys.length || keys.includes(String(d.kind)))
    // A replaced document is never offered for a send (the realtor's #3539); named by its id, it is said below.
    .filter((d) => d.status !== "superseded" || (saidDealId(args.documentId) && d.id === readDealId(args.documentId)))
    .sort((a, b) => b.id - a.id);
  // Asked by kind for letters only (no other kind with it): refused before any is listed (1cb).
  const lettersOnly = keys.length && keys.every((k) => !!OWN_SEND_JOB[k]) ? letterRefused(keys, deal.id) : null;
  if (lettersOnly) return lettersOnly;
  const word = keys.length ? singularFor(args.document!) : "document";
  if (!docs.length) {
    // Say only what chat can really make (bug C, 09-29): "say 'draft the property flyer' and
    // I will make one" was promised when nothing in chat could make one.
    // parse-only: membership in a typed list of ids, keys or enum values
    const make = MAKE_IN_CHAT.find(([k]) => keys.includes(k))?.[1];
    // A FILE HE UPLOADED IS NOT ONE MADE HERE (the test lane's Flow 5, 10-14: "email the survey" with his own survey PDF
    // on file was told there is none, twice): said as made here, and the way his own file goes is given every time.
    // A file he uploaded goes as itself (email_document with its fileId); one made here is made by its own job first.
    const upload: NextStep = { ...documentSendStep(null, { dealId: deal.id }), args: { fileId: "from_his_files" } };
    return make
      ? resultText(`No ${word} made here is on file for **${deal.title}**. Nothing was sent.`, { held: false, why: "no_document_made", dealId: deal.id, documentKinds: keys }, [make(deal.id), upload])
      : resultText(`No ${word} made here is on file for **${deal.title}**${keys.length ? "" : ", and I could not tell which document you mean"}. Nothing was sent.`, { held: false, why: "no_document_made", dealId: deal.id, documentKinds: keys }, [upload]);
  }
  // THE DOCUMENT CLAUDE NAMED BY ITS ID, on this deal only (Improvement 33, group 3): a document
  // goes to its own deal's parties. Without an id the deal's documents are listed, and nothing
  // is held: the newest of the kind was taken for being newest.
  // By its id only (step 6, the owner's order 10-21): the only one of its kind on the deal is not taken by itself.
  if (!saidDealId(args.documentId)) {
    return documentChoices(biz.id, docs, `Which ${word} on **${deal.title}**? Nothing is held yet; pass its id.`);
  }
  const named = docs.find((d) => d.id === readDealId(args.documentId));
  // parse-only: an id as typed (#12) read as a number
  if (!named) return `There is no ${word} #${String(args.documentId).replace(/^#/, "").trim()} on **${deal.title}**. Nothing was held.\n${await documentChoices(biz.id, docs)}`;
  const letter = letterRefused([String(named.kind)], Number(named.dealId) || deal.id);
  if (letter) return letter;
  if (named.status === "superseded") return resultText(`**${named.title}** is replaced by a newer one, so nothing was held. Nothing was sent.`, { held: false, why: "document_replaced", documentId: named.id, replacedBy: Number(named.supersededBy) }, [documentSendStep({ kind: String(named.kind) }, { documentId: Number(named.supersededBy) })]);
  const pkgHeld = packageHeld(named as never);
  if (pkgHeld) return pkgHeld;
  const isReport = String(named.kind) === "listing_report";
  // A report still private has not been published: that is the way out, not a redo (it was told it was "still a draft").
  if (isReport && named.status === "needs_owner") {
    return resultText("The activity report is still private: it is not published, so no email was held for it. Nothing was sent.", { held: false, why: "document_private", documentId: named.id },
      [{ job: "change_a_record", kind: "document", ids: { documentId: named.id }, args: { op: "release" } }, documentSendStep({ kind: String(named.kind) }, { documentId: named.id })]);
  }
  // A survey only he can see is held to send like a ready one; the send itself releases it (the desk, 10-14).
  const share = named.status === "needs_owner" || String(named.kind) === "loi" || String(named.kind) === "packet" || String(named.kind) === "form" || String(named.kind) === "availability_survey" ? await shareOnSend(biz.id, named.id) : null;
  if (typeof share === "string") return share;
  const ready = (named.status === "ready" || share) && !(named.blanks?.length) ? named : null;
  if (!ready) return notReadyToSend(biz.id, named, word, deal.title);
  // Held all the same, but said first: the records it was made from moved on (Improvement 6).
  //
  // THE CHECK THAT COULD NOT BE MADE IS SAID TOO (the desk, 10-10). Softened, a failed check came back as "not
  // out of date", and a letter behind its deal's terms was held for his yes as if it were fine. It is still
  // held, and the hold says the check could not be made and that the document may be out of date.
  let staleChecked = true;
  const stale = (await outOfDateDocuments(biz.id, [ready.id], true).catch((e: unknown) => {
    staleChecked = false;
    console.error(`[email_document] biz=${biz.id}: whether document #${ready.id} is out of date could not be checked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return new Map<number, OutOfDate>();
  })).get(ready.id) ?? null;

  // The person. Read strictly: who may have an activity report is decided from it (fails closed by throwing).
  const parties = (await partiesWithNames(biz.id, deal.id)) as Party[];
  /**
   * AN ACTIVITY REPORT GOES TO OUR OWN CLIENT AND TO NOBODY ELSE (New feature 71). It holds every
   * company's terms and every other enquirer's name. The first cut refused the tenant and let
   * everyone else through: a company's co-broker, its attorney, an address he typed that was a
   * company's second address or a prospect's, a company whose deal had since been archived, a
   * tenant after the deal's kind was changed (two reads, 10-01). So this is a list of who MAY
   * have it, not of who may not: the landlord or seller on this deal, by role, by id, by whole
   * name, or by their own address on file. Anyone else is refused, and he is told how to send
   * it himself.
   */
  let pick: ReturnType<typeof pickRecipient>;
  let restsOn: { dealId: number; stamp: string } | null = null;
  if (isReport) {
    // A deal that is no longer a listing has no landlord or seller of ours to send it to: the
    // guard was read from the deal's kind TODAY, so a changed kind switched it off and the
    // report went to anyone (the third read, 10-01).
    if (!listingRoles) return `**${deal.title}** is no longer a listing, and an activity report goes to the landlord or seller of a listing only. Nothing was held. To give it to someone, send them its link yourself.`;
    // The LISTING's own landlord: the party with that role on the deal the report is filed on,
    // who is not a company on any deal of the listing. Read from the listing, not from
    // whichever deal he asked from (a landlord corrected on one deal only, or a company put on
    // a sibling deal as a landlord, got it).
    const filedOn = Number(named.dealId) || deal.id;
    const onFiled = filedOn === deal.id ? parties : ((await partiesWithNames(biz.id, filedOn)) as Party[]);
    const companies = new Set(onListing.flatMap((d) => d.other.map((o) => o.contactId)));
    const ours = onFiled.filter((p) => p.role === listingRoles.ours && !companies.has(p.contactId));
    const role = (args.toRole ?? "").trim().toLowerCase();
    // parse-only: an id as typed (#12) read as a number
    const idRaw = String(args.toContactId ?? "").trim().replace(/^#/, "");
    const to = (args.to ?? "").trim();
    const only = `The activity report holds every company's terms on this listing and who else enquired, so it goes to the ${listingRoles.ours} only${ours.length ? ` (${ours.map((p) => `${p.name ?? "unnamed"}${p.email ? `, ${p.email}` : ", no email on file"}`).join("; ")})` : ""}. Nothing was held. To give it to someone else, send them its link yourself.`;
    if (!ours.length) return resultText(`Nobody is on this listing as the ${listingRoles.ours}, so there is nobody the activity report can go to. Nothing was held.`, { held: false, why: "no_party_in_role", role: listingRoles.ours, dealId: filedOn },
      [{ job: "change_a_record", kind: "deal_party", ids: { dealId: filedOn }, args: { op: "add", role: listingRoles.ours } }, documentSendStep({ kind: String(named.kind) }, { documentId: named.id, dealId: filedOn })]);
    const chosen = idRaw ? ours.filter((p) => String(p.contactId) === idRaw)
      : role ? (role === listingRoles.ours ? ours : [])
        // An address Claude typed goes only to the listing's own party on file with it; never checked against his sentence (the owner, 10-05).
        // parse-only: an email address (has an @), machine data
        : to.includes("@") ? ours.filter((p) => (p.email ?? "").trim().toLowerCase() === to.toLowerCase()) // resolver-ok: an email address, case aside (the contact identity rule, 10-23), not a name
          : to ? namedExactly(ours, (p) => p.name, to)
            : [];
    // Nobody named: the listing's own people are listed, never one taken (step 6).
    if (!idRaw && !role && !to) return [`Who should the activity report go to? Nothing is held yet; pass their id:`, ...ours.map((p) => `- #${p.contactId} ${p.name ?? "unnamed"}${p.email ? `, ${p.email}` : ", no email on file"}`)].join("\n");
    if (!chosen.length) return only;
    if (chosen.length > 1) return [`${chosen.length} people are on this listing as the ${listingRoles.ours}. Which one? Nothing is held yet; pass their id:`, ...chosen.map((p) => `- #${p.contactId} ${p.name ?? "unnamed"}${p.email ? `, ${p.email}` : ", no email on file"}`)].join("\n");
    pick = { ok: true, party: chosen[0] };
    // Checked again at the moment it is sent (heldSend.ts): still published, still the listing's landlord at this address.
    restsOn = { dealId: filedOn, stamp: `report:${named.id}:${chosen[0].contactId}` };
  } else {
    // A letter is never here (letterRefused above, 1cb): its listing broker is email_letter's own pick (emailLetter.ts).
    pick = pickRecipient(args, parties);
  }
  if (!pick.ok) return pick.why;
  // What the document is about, in the email's own words: the listing, never one company's deal on it.
  const aboutTitle = isReport && onListing.length ? listingName(onListing) || deal.title : deal.title;
  const name = "party" in pick ? (pick.party.name ?? "them") : pick.name;
  const email = "party" in pick ? pick.party.email : pick.email;
  if (!email) {
    return resultText(`**${name}** is on **${deal.title}** as the ${"party" in pick ? pick.party.role.split("_").join(" ") : "recipient"} but has no email on file, so nothing was held. Nothing was sent.`, { held: false, why: "no_email_on_file", dealId: deal.id },
      [{ job: "change_a_record", kind: "contact", args: { op: "update", fact: "email" } }, documentSendStep(named ? { kind: String(named.kind) } : null, { dealId: deal.id, ...(named ? { documentId: named.id } : {}) })]);
  }

  // Replies land with the business, never with us. The profile's email, when it has one.
  // Unreadable, that is said on the card, never "add your email under Settings" (the build lane's sweep, 10-10): the
  // reply address is read again when it goes, and an email whose business cannot be read then does not go.
  let profileRead = true;
  const business = await getBusinessById(biz.id).catch((e: unknown) => {
    profileRead = false;
    console.error(`[email_document] biz=${biz.id}: the business's reply address could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return undefined;
  });
  const replyTo = (business?.email ?? "").trim() || undefined;
  const fromAddress = ENV.resendFromEmail || "our sending address";

  // The note Claude typed; the email waits for his yes, which shows it.
  const noteKept = (args.note ?? "").trim();
  const first = name.split(" ")[0];
  const link = absoluteUrl(`/d/${ready.slug}.pdf`);
  const body = [
    // No name on file means no name in the greeting: "Hi someone@example.com," (09-29).
    // parse-only: an email address (has an @), machine data
    first.includes("@") ? "Hello," : `Hi ${first},`,
    "",
    `Please find the ${word} for ${aboutTitle} here: ${link}`,
    ...(noteKept ? ["", noteKept] : []),
    "",
    `${biz.name}`,
  ].join("\n");
  const draft: HeldDraft = {
    id: `email-${ready.id}-${Date.now().toString(36)}`,
    kind: "document",
    title: `${ready.title} to ${name}`,
    description: `The ${word} on ${aboutTitle}, emailed to ${name}`,
    channel: "email",
    to: email,
    subject: ready.title,
    body,
    recipients: [{ id: "party" in pick ? pick.party.contactId : 0, name, email }],
    held: true,
    ...(replyTo ? { replyTo } : {}),
    ...(restsOn ? { rests: restsOn } : {}),
    // parse-only: file extension or MIME type
    attachment: { url: absoluteUrl(`/d/${ready.slug}.pdf?download=1`), filename: `${ready.title.replace(/[^\w.-]+/g, "-")}.pdf` },
    // Checked against this deal at his yes (Improvement 92).
    attachedFor: { dealId: deal.id, documentId: ready.id },
    ...(share ? { shareOnSend: { documentId: ready.id, by: share.by } } : {}),
  };

  // The answer names the deal it wrote on (Bug 622): marked as the write is made (whichDealWritten.ts).
  wroteOnDeal(biz.id, deal.id);
  const taskId = await insertHeldTask(biz.id, {
    title: `Email: ${word} to ${name}`,
    description: [
      `Deal: ${deal.title}`,
      `Document: ${ready.title} (#${ready.id}, made ${when(ready.createdAt)})`,
      `To: ${name} (${email})`,
      "",
      heldDraftsBlock([draft], "Email drafted", await zoneOf(biz.id)),
    ].join("\n"),
    recordKind: "documentEmail", documentId: ready.id, documentTitle: ready.title.slice(0, 512), toName: name.slice(0, 255), toEmail: email,
    dealId: deal.id, dealTitle: deal.title,
  }, [draft]).catch((e: unknown) => { console.error(`[email_document] biz=${biz.id} deal #${deal.id}: the held email could not be written: ${(e as Error)?.message}`); return null; });
  if (taskId == null) return `I could not hold that email just now. Try again in a moment; nothing was sent.`;
  { const tid = taskId; await keepHeldDocument(biz.id, tid, ready.id).catch((e) => logHeldDocumentNotKept(biz.id, tid, ready.id, e)); }

  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    // say-ok: a feed item he reads, about a send held for his yes
    content: `✉️ Holding the ${word} for ${deal.title}, addressed to ${name}. Nothing sent until you say so.`,
    metadata: { link: "/app/library/sent", cta: "See what is held", taskId },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

  const card: OutboundCard = {
    kind: "outbound",
    state: "held",
    title: `${ready.title} to ${name}`,
    what: "Email",
    to: [{ name, detail: `${email}${"party" in pick ? `, the ${pick.party.role.split("_").join(" ")} on ${deal.title}` : ""}` }],
    total: 1,
    preview: body,
    worthALook: [
      ...(stale ? [`It is out of date: ${stale.why} The held email carries this one as it stands`] : []),
      ...(staleChecked ? [] : [STALE_NOT_CHECKED]),
      `${email} is ${"party" in pick ? `the address on the deal's record for ${name}` : "the address you said"}`,
      `The PDF is the one made ${when(ready.createdAt)}, attached; a newer round needs a redo first`,
      `It goes from ${fromAddress}${replyTo ? `, and a reply lands at ${replyTo}` : !profileRead ? `; your reply address could not be read just now, and it is read again when it goes` : `; add your email under Settings so replies reach you`}`,
    ],
    // say-ok: held send waiting for his yes (outbound protection)
    note: `Say "send it" and it goes. Nothing has been sent.`,
    agent: agentTypeFor("task_captured"),
  };
  // Who it goes to, with their address and their role on this deal (Improvement 33, group 4):
  // the one line the owner reads before "send it".
  const senderAsk = await (await import("../../senderCheck")).senderAtHold(biz.id).catch((e) => optionalRead("senderAtHold (an empty answer is used in its place)", e) ?? "");
  const onDeal = "party" in pick ? `, ${pick.party.role === "co_broker" ? "the other side's broker" : `the ${pick.party.role.split("_").join(" ")}`} on this deal` : `, an address you said`;
  const lines = [
    // say-ok: held send waiting for his yes (outbound protection)
    `**Holding the ${word} #${ready.id} for ${deal.title}** as #${taskId}, to **${name}**, ${email}${onDeal}. Say "send it" and it goes; nothing has been sent.`,
    // Who it is signed as, said once before his first email (L133, server/senderCheck.ts); "" once confirmed.
    ...(senderAsk ? ["", senderAsk] : []),
    "",
    `What they will read:`,
    body.split("\n").map((l) => `> ${l}`).join("\n"),
    "",
    ...card.worthALook!.map((w) => `- ${w}`),
    // Its state as data (2.6 S1): out of date, or not checked; the card's lines above say it to him.
    "", resultLine({ held: true, outOfDate: !!stale, outOfDateChecked: staleChecked }),
  ];
  return replyWithCard(card, lines) ?? lines.join("\n");
}
