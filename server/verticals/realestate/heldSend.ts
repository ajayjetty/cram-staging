/**
 * The yes. Where a HELD draft stops being a draft.
 *
 * Tenant ops v1 drafted a vendor dispatch and held it: the exact texts were shown, a
 * pending-confirmation-shaped record was written onto the repair, and nothing could
 * send, because raising the shared confirmation modal needs server/routers.ts and that
 * file was out of that lane. Its own report named this as the gap. This file closes it
 * from INSIDE the module, without touching the router.
 *
 * THE APPROVAL IS THE OWNER'S WORDS. There is no button and no timer. A held draft
 * fires only when Claude, reading the owner's yes, calls approve_send, and only for the
 * item that yes resolves to. Several held and nothing naming one is
 * an ASK, never a guess, the failure this whole lane exists to avoid is a text going
 * to the wrong vendor about the wrong building.
 *
 * TWO GATES BEFORE ANY BYTE LEAVES.
 *
 *   1. The arming switch. liveSendPosture() reads TENANT_OPS_LIVE_SEND and NOTHING else:
 *      on/1/true arms the lane, and every other value, including unset, leaves it
 *      disarmed no matter what NODE_ENV says. Deliberate: Twilio credentials are real on
 *      a developer machine and in staging, so a posture that followed NODE_ENV would
 *      mean the first box somebody set to production started texting people. Staging
 *      turns this on when it means it.
 *   2. The provider. SMS needs all three Twilio credentials; email needs Resend. A draft
 *      whose transport is not configured is NOT recorded as sent, and the owner is told
 *      which credential is missing rather than being left to assume it went.
 *
 * And one refusal that is not a gate but a rule: a draft whose body still carries the
 * unresolved-link marker (rentLink.ts) can never be fired. Texting a tenant a payment
 * link that is a placeholder is worse than not texting at all.
 *
 * THE TRANSPORT IS A SEAM. Everything outbound goes through `transport`, which defaults
 * to the one send door (server/sendDoor.ts sendToContacts), his yes to the draft typed as held_yes.
 * Tests replace it with setHeldTransport() and assert the arguments, so the suite proves
 * what WOULD go to whom without a byte leaving the machine.
 *
 * WHERE A HOLD LIVES. In its own row (heldSendStore.ts), keyed to the record it belongs to
 * (the repair request's own task, the rent link's task), with a readable block on that
 * record's log for a human. A yes reads the row by its id and marks it; nothing parses the log.
 */
import { isTwilioConfigured } from "../../twilio";
import { LETTER_KINDS } from "./documentKinds";
import { sendToContacts } from "../../sendDoor";
import { stampIn } from "./zone";
import { dayOccasion } from "../../sendLedger";
import { cannotSendWords, tellTeamCannotSend } from "../../sendTrouble";
import { getBusinessById } from "../../db";
import { ENV } from "../../_core/env";
import { backgroundWriteFailed } from "../../notRead";

/** A send that stopped for a moment: still held, and the same approve_send tries it again (a fact for Claude). */
/** Why a held email did not go when the business itself could not be read (the desk, 10-10). */
export const PROFILE_NOT_READ = "your business's name and reply address could not be read just now, so it was not sent; it is still held";
/** Said when a text of ours is not sent because the business's day could not be read. */
export const ZONE_NOT_READ = "your business's time zone could not be read just now, so whether this text already went today could not be checked and it was not sent; it is still held";
/** Said with a reason it did not go (2.6 S1): it is still held, and his yes again tries it again. In his words, no tool named. */
const again = (when = ""): string => ` It is still held, and your yes again tries it${when}.`;

// ── The held draft ──────────────────────────────────────────────────────────────

/**
 * The send_review_requests shape (kind / title / description / recipients) plus what it
 * takes to actually fire: the channel, the address and the words.
 *
 * Kept as its own row, each part typed (heldSendStore.ts draftFacts and draftOf): that is what the approval
 * fires. The readable line on the task is a log for a human and is never read back.
 */
export type HeldDraft = {
  id: string;
  kind: "dispatch_vendor" | "tenant_ack" | "rent_link" | "document" | "tenant_text" | "prospect_message" | "broker_check" | "offer_reply" | "appointment_message";
  title: string;
  description: string;
  channel: "sms" | "email";
  to: string;
  body: string;
  /** For an email: the subject line. SMS has none. */
  subject?: string;
  recipients: Array<{ id: number; name: string; email: string; phone?: string }>;
  held: true;
  /** Where a reply should land: the business's own address, never ours. */
  replyTo?: string;
  /** A file to send with it, fetched at fire time from our own document route. */
  attachment?: { url: string; filename: string };
  /** The deal and the document an attachment is (Improvement 92): read again and checked at the yes. */
  attachedFor?: { dealId: number; documentId: number };
  /**
   * A SURVEY ONLY HE CAN SEE, RELEASED BY THIS SEND (the desk, 10-14): as the email really goes, after his yes, it is
   * released in the name of the owner who asked for it (`by`). Its PDF is made here from the record, never fetched
   * from its link, so nothing opens the link before the send.
   */
  shareOnSend?: { documentId: number; by: number };
  /**
   * Drafted AFTER its record was closed, on purpose: the "it is done" message to the tenant.
   * A closed record's other drafts are never fired (a vendor is not texted about a leak fixed
   * last week); one marked this way still waits for the owner's yes.
   */
  afterClose?: boolean;
  /**
   * The words are the OWNER'S OWN (text_tenant: his sentence, checked against what he said). A
   * text he writes himself is never held by the day (Bug 170, the desk's rule): saying the same
   * thing to the same tenant twice in a day sends both. Only this very draft cannot go twice.
   */
  ownWords?: boolean;
  /**
   * What a message to a company on a listing RESTS ON (New feature 70): the deal it was written
   * from and a mark of how that deal stood, or the signing that closed it. Read again at the
   * moment of sending: a round added, removed or corrected, a company changed, a signing undone
   * or a deal archived since then, by any door, and the message is not sent (listingOffers.ts).
   */
  rests?: { dealId: number; stamp: string; winnerId?: number };
  /**
   * A prospect's "no longer available" (Bug 299): the vacancy and the prospect it was written for.
   * Read again at the moment of sending: the space is still let to someone else and the prospect
   * is still on it and not the one who signed, or it does not go (leasing.ts noLongerStands).
   */
  taken?: { vacancyId: number; prospectId: number };
  /**
   * The appointment a confirmation or a reminder was written for, and the time it names
   * (Improvement 70). Read again at the moment of sending: an appointment moved, cancelled or
   * past since then, by any door, and the message is not sent; once it goes, the appointment
   * records that the customer was told (server/appointmentHold.ts).
   */
  appointment?: { id: number; startsAt: string; which: "confirmation" | "reminder" };
};

/** A body carrying this has no real link in it yet and may never be sent. */
export const UNRESOLVED_LINK_MARKER = "[PAYMENT LINK NOT GENERATED";

// ── The readable log on the record ──────────────────────────────────────────────
//
// A held draft is its own row (heldSendStore.ts): that row is what a yes fires and marks. What is written onto the
// task's description is a log a human reads, and nothing reads it back.

/** The readable line a human reads on the task row. */
function readableLine(d: HeldDraft): string {
  return `To ${d.recipients[0]?.name ?? d.to} (${d.channel.toUpperCase()} ${d.to}): "${d.body}"`;
}

/**
 * What gets appended to the record's log when drafts are held. `heading` names what was drafted so a record with a
 * dispatch AND a rent link on it reads honestly rather than as two identical blocks. `tz`: the business's zone, for
 * the stamp (zone.ts stampIn).
 */
export function heldDraftsBlock(drafts: HeldDraft[], heading: string, tz: string): string {
  return [
    // dash-ok: a record block starts with this mark, as every block on a record's log does
    `${heading} ${stampIn(tz)}: HELD for approval, nothing sent:`,
    ...drafts.map(readableLine),
  ].join("\n");
}

/**
 * What gets appended to the log once the owner says yes and the transport has answered. What went is said only of
 * what a provider confirmed; rounds the yes retired are said as superseded, never as sent.
 */
export function sentBlock(results: SendOutcome[], said: string, tz: string, superseded: HeldDraft[] = []): string {
  const lines = results.map((r) =>
    r.sent
      ? `${r.draft.channel.toUpperCase()} to ${r.draft.recipients[0]?.name ?? r.draft.to} ${r.draft.to}: ${r.already ? `already sent${r.note === ALREADY_TODAY ? " today" : ""}, not sent again` : `sent${r.ref ? ` (${r.ref})` : ""}${r.note ? `, ${r.note}` : ""}`}`
      : `${r.draft.channel.toUpperCase()} to ${r.draft.recipients[0]?.name ?? r.draft.to} ${r.draft.to}, NOT sent: ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ r.reason ?? "unknown"}`);
  return [
    // dash-ok: a record block starts with this mark, as every block on a record's log does
    `Approved by the owner in chat ${stampIn(tz)}: "${(said ?? "").replace(/\s+/g, " ").trim()}"`, // parse-only: whitespace tidy of the quote kept on the log
    ...lines,
    ...(superseded.length ? [`${superseded.length} earlier draft(s) on this record were superseded by that round, not sent.`] : []),
  ].join("\n");
}

// ── The arming switch ───────────────────────────────────────────────────────────

export type SendPosture = { armed: boolean; why: string; needs: string[] };

/**
 * May this server actually send, and what would it take.
 *
 * EXPLICIT, AND ONLY EXPLICIT. Nothing but TENANT_OPS_LIVE_SEND being switched on arms
 * this lane, not NODE_ENV, not the presence of credentials, not a deploy. That is a
 * deliberate choice and not caution for its own sake: the credentials are REAL on a
 * developer machine and in staging, the eval fixtures text plausible-looking numbers,
 * and a posture that followed NODE_ENV would mean the first environment somebody set to
 * production started texting people. A lane that has never sent anything gets one
 * switch, thrown on purpose, by someone who meant it.
 *
 * Read at CALL time, never at import time, so a test (and a staging restart) can change
 * it without reloading the module.
 */
export function liveSendPosture(): SendPosture {
  const flag = (process.env.TENANT_OPS_LIVE_SEND ?? "").trim().toLowerCase();
  const needs: string[] = [];
  if (!isTwilioConfigured()) needs.push("TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER (for texts)");
  if (!ENV.resendApiKey) needs.push("RESEND_API_KEY (for emails)");
  if (flag === "1" || flag === "true" || flag === "on") {
    return { armed: true, why: "TENANT_OPS_LIVE_SEND is on", needs };
  }
  return {
    armed: false,
    why: flag
      ? "TENANT_OPS_LIVE_SEND is switched off on this server"
      : "TENANT_OPS_LIVE_SEND is not set on this server, so the lane is not armed to send",
    needs,
  };
}

// ── The transport seam ──────────────────────────────────────────────────────────

export type HeldTransport = {
  /**
   * `once`: the business and the day this yes was given. The same words to the same number on
   * the same business day go once (Bug 170): a second yes, or a yes given again because the
   * first one's "sent" note failed to save, texted the tenant or the vendor twice.
   */
  sms: (to: string, body: string, once?: { businessId: number; occasion: string; /** The draft's own key, claimed beside the day (Bug 199). */ also?: string }) => Promise<{ success: boolean; sid?: string; error?: string; skipped?: boolean; already?: boolean; heldBy?: "also" | "occasion"; refusedOut?: boolean; /** A reason on our side, for our team (Bug 192). */ ourSide?: string }>;
  email: (opts: {
    businessId: number; to: string; subject: string; text: string;
    /** The held draft's own id: the yes this send goes on. */
    draftId: string;
    /** The business's own name: an email sent for it goes under its name, never ours (Bug 133). */
    fromName?: string;
    replyTo?: string; attachments?: Array<{ filename: string; content: Buffer }>;
    /** What makes this send its own, to the mailer's duplicate check (an appointment's reminders read the same). */
    occasion?: string;
  }) => Promise<{ success: boolean; messageId?: string; error?: string; skipped?: boolean; already?: boolean; ourSide?: string }>;
};

/**
 * THE ONE SEND DOOR (G3.14c, rule 6): every held draft goes by server/sendDoor.ts sendToContacts, his yes to it typed as
 * the yes to that very draft (held_yes, the draft's id); the door leaves out anyone who asked not to be contacted. Its one
 * try is handed back in this seam's shape. Nothing in this module reaches a provider.
 */
type DoorOut = Awaited<ReturnType<typeof sendToContacts>>;
function tryOf(out: DoorOut): { success: boolean; sid?: string; messageId?: string; error?: string; skipped?: boolean; already?: boolean; heldBy?: "also" | "occasion"; refusedOut?: boolean; ourSide?: string } {
  const t = out.tries[0];
  if (!t) return { success: false, error: out.refused ?? (out.notConfigured ? "it could not be sent just now, for a reason on our side" : "it was not sent") };
  return { success: t.success || (!!t.skipped && (!!t.already || !!t.going)), ...(t.sid ? { sid: t.sid } : {}), ...(t.messageId ? { messageId: t.messageId } : {}), ...(t.error ? { error: t.error } : {}), ...(t.skipped ? { skipped: true } : {}), ...(t.already ? { already: true } : {}), ...(t.heldBy ? { heldBy: t.heldBy } : {}), ...(t.refusedOut ? { refusedOut: true } : {}), ...(t.ourSide ? { ourSide: t.ourSide } : {}) };
}
const REAL_TRANSPORT: HeldTransport = {
  sms: async (to, body, once) => {
    if (!once) return { success: false, error: "it could not be sent just now, for a reason on our side" };
    return tryOf(await sendToContacts({ id: once.businessId, name: "" }, {
      approval: { by: "held_yes", stepId: once.also ?? once.occasion }, channel: "sms", to: [{ to }],
      compose: { text: () => body, plain: true }, occasion: once.occasion, ...(once.also ? { occasionAlso: once.also } : {}),
    }));
  },
  email: async (opts) => tryOf(await sendToContacts({ id: opts.businessId, name: opts.fromName ?? "" }, {
    approval: { by: "held_yes", stepId: opts.draftId }, channel: "email", to: [{ to: opts.to }],
    compose: { subject: opts.subject, text: () => opts.text, plain: true, ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) },
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}), ...(opts.occasion ? { emailOccasion: opts.occasion } : {}),
  })),
};

/**
 * The attachment, fetched from our own document route at fire time. A route that
 * answers with anything but a PDF (the renderer off, the file gone) means no
 * attachment and the link in the note still stands; the email is never held up for it.
 */
async function fetchAttachment(a: { url: string; filename: string } | undefined): Promise<Array<{ filename: string; content: Buffer }>> {
  if (!a) return [];
  try {
    const r = await fetch(a.url, { redirect: "follow" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("pdf")) return []; // parse-only: a MIME type
    const bytes = Buffer.from(await r.arrayBuffer());
    return bytes.length ? [{ filename: a.filename, content: bytes }] : [];
  } catch {
    return [];
  }
}

/** The PDF of a survey only he can see, made from its record for this send (public.surveyPdfForSend); none when it cannot be. */
async function heldSurveyPdf(businessId: number, draft: HeldDraft): Promise<Array<{ filename: string; content: Buffer }>> {
  if (!draft.attachment || !draft.shareOnSend) return [];
  try {
    const bytes = await (await import("./public")).surveyPdfForSend(businessId, draft.shareOnSend.documentId);
    return bytes?.length ? [{ filename: draft.attachment.filename, content: bytes }] : [];
  } catch (e) {
    console.error(`[heldSend] biz=${businessId}: the PDF of survey #${draft.shareOnSend.documentId} could not be made:`, (e as Error)?.message);
    return [];
  }
}

/** Said when a letter only he can open is approved with nobody signed in behind the yes. */
export const LETTER_NEEDS_HIM = "the letter only you can open goes with it only on your own yes, and nobody was signed in behind this one, so nothing was sent. It is still waiting: send it yourself from your chat or the Sent page and it goes with the letter";

/**
 * The document our own attachment link names (/d/<slug>.pdf, the link this module writes), when it is one only he can
 * open until sent (docWork.letterHeldUntilSent): its id. Null when it is not; "not read" when it could not be looked up.
 */
async function heldLetterOfLink(businessId: number, url: string): Promise<number | null | "not read"> {
  const doc = await deliverableOfLink(businessId, url);
  if (doc == null || doc === "not read") return doc;
  try {
    const { heldUntilSentNow } = await import("./docWork");
    return (await heldUntilSentNow(doc, "its email")) ? doc.id : null;
  } catch (e) {
    console.error(`[heldSend] biz=${businessId}: the document of an attachment could not be read:`, (e as Error)?.message);
    return "not read";
  }
}
/** The letters a deal's email carries (email_letter): his letter of intent and his purchase offer, by their stored kind. */

/** The held send's document when it is one of his letters, by its #id and its own row's kind; null when it is another document. */
async function heldLetterId(businessId: number, documentId: number): Promise<number | null | "not read"> {
  try {
    const { getDeliverablesByBusinessId } = await import("../../db");
    const d = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; kind: string }>).find((x) => x.id === documentId);
    return d && LETTER_KINDS.has(d.kind) ? d.id : null;
  } catch (e) {
    console.error(`[heldSend] biz=${businessId}: the kind of document #${documentId} could not be read:`, (e as Error)?.message);
    return "not read";
  }
}

/** This account's document an attachment is, by its own link (/d/<slug>, ours): its id; null when it is none (L104). */
async function documentOfLink(businessId: number, url: string): Promise<number | null | "not read"> {
  const doc = await deliverableOfLink(businessId, url);
  return doc == null || doc === "not read" ? doc : doc.id;
}
async function deliverableOfLink(businessId: number, url: string) {
  let slug = "";
  try { slug = decodeURIComponent(new URL(url).pathname.replace(/^\/d\//, "").replace(/\.pdf$/, "")); } catch { return null; } // parse-only: a file name's extension
  if (!slug || slug.includes("/")) return null; // parse-only: a URL path's slash
  try {
    const doc = (await (await import("../../db")).getDeliverableBySlug(slug)) ?? undefined;
    return doc && doc.businessId === businessId ? doc : null;
  } catch (e) {
    console.error(`[heldSend] biz=${businessId}: the document of an attachment could not be read:`, (e as Error)?.message);
    return "not read" as const;
  }
}

/** The signed-in owner behind this turn, when he is this account's; undefined otherwise. */
async function ownerInTurn(businessId: number): Promise<number | undefined> {
  const { turnUserId } = await import("../../_core/turnPayload");
  const userId = turnUserId();
  if (!userId) return undefined;
  const biz = await (await import("../../db")).getBusinessByUserId(userId).catch((e: unknown) => {
    // Fails closed: with no owner known behind the turn, a letter only he can open is held, never sent.
    console.error(`[heldSend] biz=${businessId}: the signed-in owner could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  return biz?.id === businessId ? userId : undefined;
}

let transport: HeldTransport = REAL_TRANSPORT;

/** Said of a text that had already gone to this number today: after "sent", in the record and in the reply. */
export const ALREADY_TODAY = "it had already gone to this number today, so it was not sent a second time";
/** The same for a message that goes once, with no day in it: an email, or a text in his own words. */
export const ALREADY_GONE = "it had already gone, so it was not sent a second time";

export type SendOutcome = {
  draft: HeldDraft;
  sent: boolean;
  /** The provider's own id, when it went. */
  ref?: string;
  /** Why it did not, in words the owner can act on. */
  reason?: string;
  /** Something true about a send that went: it went without its PDF. */
  note?: string;
  /** Nothing was sent NOW: this same text had already gone to this number today (Bug 170). The draft is done all the same. */
  already?: boolean;
  /** An earlier try of this very message never heard back from the provider, so it is not tried again: it will never go from here. */
  stuck?: boolean;
};

/**
 * A SEND STOPPED BY OUR OWN SERVER'S SETTINGS (Bug 192). The reason he read was the setting's
 * own name ("TENANT_OPS_LIVE_SEND is not set on this server"). He is told it could not go, that
 * it is still held, and that our team has been told (only when it has: sendTrouble.ts). The
 * setting's name goes to our team and the log.
 */
async function ourSide(businessId: number, kind: string, detail: string): Promise<string> {
  const told = await tellTeamCannotSend(kind, `A yes to send a held message sent nothing: ${detail}. The owner was told it is still held.`, businessId);
  return `it could not be sent just now, ${cannotSendWords(told, "held")}`;
}

/**
 * Fire one held draft. Every refusal is named; nothing is ever reported as sent that the
 * transport did not confirm.
 */
export async function sendHeldDraft(businessId: number, draft: HeldDraft, /** Who pressed Send, signed in on this account (the Sent page); else the owner behind this turn. */ by?: number): Promise<SendOutcome> {
  // An appointment's message goes only while the appointment still stands at the time it names
  // (Improvement 70): checked here, at the one place every send passes. A check that cannot
  // be made sends nothing. Once it went, the appointment records that the customer was told.
  if (draft.appointment) {
    const ref = draft.appointment;
    const hold = await import("../../appointmentHold");
    const no = await hold.heldAppointmentStands(businessId, ref)
      .catch((e: unknown) => {
        console.error(`[heldSend] biz=${businessId}: appointment #${ref.id} could not be checked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return { why: `I could not check the appointment just now, so it was not sent.${again()}`, final: false };
      });
    if (no) {
      // It can never go (the appointment is gone, off, moved or past): retired, so it does not
      // stay on his list as waiting for good.
      // Only the messages that name THIS time: one written for the appointment's present time stays.
      if (no.final) await import("./appointmentHold").then((m) => m.withdrawAppointmentMessages(businessId, ref.id, `${no.why}.`, { startsAt: ref.startsAt })).catch((e) => backgroundWriteFailed("retiring an appointment's messages that can no longer go", e));
      return { draft, sent: false, reason: no.why };
    }
    const out = await sendDraft(businessId, draft, by);
    // A TRY THAT NEVER HEARD BACK IS NOT LEFT WAITING (the second read, 10-01). It is never tried
    // again, he cannot reword it, and while it waited it stood in for every reminder that came
    // due: the customer heard nothing more. Retired, so the next reminder is drafted when it is
    // due, and he is told the way to send them the time himself.
    if (out.stuck) {
      // True of a try that never heard back AND of one the provider kept refusing: it did not go through.
      const why = "an earlier try of this message did not go through (it may or may not have reached them), and it will not be tried again";
      // This draft alone: an email on the same record that can still go is not retired with a stuck text.
      await import("./appointmentHold").then((m) => m.withdrawAppointmentMessages(businessId, ref.id, `${why}.`, { draftId: draft.id })).catch((e) => backgroundWriteFailed("retiring a stuck appointment message", e));
      const who = draft.recipients[0]?.name ?? "them";
      // The way that works for this channel: "remind" is a text; by email it is asked for as email.
      const channel = draft.channel === "email" ? "email" : "text";
      // In his words (2.6 S1): what can be done instead, by the channel that works; the reminder itself is the appointment's own (its job).
      return { ...out, reason: `${why}. It is no longer waiting. A reminder can send ${who} the time by ${channel} instead, on your yes` };
    }
    if (out.sent && !out.already) await hold.heldAppointmentSent(businessId, ref).catch((e: unknown) => console.error(`[held send] appointment #${ref.id} went but could not be stamped as told:`, (e as Error)?.message));
    return out;
  }
  return sendDraft(businessId, draft, by);
}

async function sendDraft(businessId: number, draft: HeldDraft, by?: number): Promise<SendOutcome> {
  if (draft.body.includes(UNRESOLVED_LINK_MARKER)) { // parse-only: our own written unresolved-link marker
    return { draft, sent: false, reason: "the payment link in it is still a placeholder. Give me the real link first" };
  }
  // A message to a company on a listing goes only while what it rests on still stands (New
  // feature 70): checked HERE, at the one place every send passes, so no door that changes a
  // deal has to remember to withdraw it. A check that cannot be made sends nothing.
  if (draft.taken) {
    const why = await import("./leasingRules").then((m) => m.noLongerStands(businessId, draft.taken!))
      .catch((e: unknown) => { console.error(`[heldSend] biz=${businessId}: whether the space is still taken could not be checked: ${(e as Error)?.message}`); return `I could not check that the space is still taken just now, so it was not sent.${again()}`; });
    if (why) return { draft, sent: false, reason: why };
  }
  if (draft.rests) {
    const why = await import("./listingOffers").then((m) => m.stillStands(businessId, draft))
      .catch((e: unknown) => { console.error(`[heldSend] biz=${businessId}: whether it still stands could not be checked: ${(e as Error)?.message}`); return `I could not check that it is still true just now, so it was not sent.${again()}`; });
    if (why) return { draft, sent: false, reason: why };
  }
  // A DEAL'S LETTER HELD BY email_letter (2.6, DECISIONS 1af: the one path): its letter by its typed #id, its kind read from its own row.
  // It takes the one check both send paths take at his yes (documentSendChecks.ts): out of date, nothing goes; to his own side with a blank
  // empty, stamped DRAFT; to anyone else as he approved it, each blank printed as a line. Every other document keeps the rule below.
  const letterId = draft.kind === "document" && draft.attachedFor ? await heldLetterId(businessId, draft.attachedFor.documentId) : null;
  if (letterId === "not read") return { draft, sent: false, reason: `whether its letter can go with it could not be read just now, so nothing was sent.${again()}` };
  // A FILLED FORM GOES WITH NO BLANK EMPTY (L104, the owner 10-23), checked HERE, where every held send goes out (his yes on the web,
  // the phone or in chat; an email or a text): each document it carries, by its typed id or its own link, its blanks as the fill wrote
  // them. One empty: nothing goes, each blank named. A check that cannot be made sends nothing.
  if (letterId == null) {
    const ids = [draft.attachedFor?.documentId, draft.shareOnSend?.documentId].filter((x): x is number => x != null);
    const linked = draft.attachment ? await documentOfLink(businessId, draft.attachment.url) : null;
    const docWork = await import("./docWork");
    const empty = linked === "not read" ? null : (ids.length || linked != null)
      ? await docWork.blanksOfDocuments(businessId, linked != null ? [...ids, linked] : ids).catch((e: unknown) => { console.error(`[heldSend] biz=${businessId}: the blanks of its document could not be read: ${(e as Error)?.message}`); return null; })
      : [];
    if (empty == null) return { draft, sent: false, reason: `whether its document still has empty blanks could not be read just now, so nothing was sent.${again()}` };
    if (empty.length) return { draft, sent: false, reason: `${docWork.blanksSaid(empty)} Nothing was sent` };
  }
  // THE SWITCH IS THE TENANT LANE'S. A text to a tenant or a dispatch to a vendor fires
  // only where TENANT_OPS_LIVE_SEND is on: that lane had never sent anything and got one
  // switch, thrown on purpose. A document email (kind "document") is a different act:
  // the owner read the letter, the address is on the deal's record, and they said send.
  // It needs Resend configured and nothing else; production has it, and the owner found
  // "not armed" standing between his yes and the landlord's broker.
  // AN APPOINTMENT'S MESSAGE IS NOT UNDER THAT SWITCH EITHER (Improvement 70, its read of 10-01).
  // A booking's confirmation and reminders went at once before they were held, with no switch;
  // held, they need his yes and nothing else. Under the switch (which is off on the live app
  // while the tenant lane is tested) his yes could never send one, and a client he booked
  // would hear nothing at all. One word puts them under it: add the kind to the test below.
  // Only one that carries its appointment: the wrapper above has then checked that it still stands.
  if (draft.kind !== "document" && !(draft.kind === "appointment_message" && draft.appointment)) {
    const posture = liveSendPosture();
    if (!posture.armed) return { draft, sent: false, reason: await ourSide(businessId, "not-armed", `${posture.why}${posture.needs.length ? `; also missing: ${posture.needs.join(" and ")}` : ""}`) };
  }

  if (draft.channel === "sms") {
    if (!isTwilioConfigured()) {
      return { draft, sent: false, reason: await ourSide(businessId, "no-text-provider", "Twilio is not configured here (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER)") };
    }
    // OUR words (a template, or Claude's draft): claimed under the business's own day, so the
    // same text to the same number goes once that day (Bug 170), AND under the draft itself, so
    // this draft never goes twice on any day (Bug 199): a first try that never heard back was
    // claimed for its day only, and the next day's yes sent a second copy. HIS OWN words
    // (ownWords): never held by the day; claimed under the draft alone.
    // A READ OF THE BUSINESS THAT FAILS SENDS NOTHING (the build lane's sweep, 10-10; the desk's rule: a check that cannot
    // be made stops the send). It sent under our own day, so near midnight the once-a-day check ran on the wrong day
    // and a second copy could go on his same day. It stays held; his yes, said or tapped again, tries it again.
    let zone: string | null | undefined = null;
    if (!draft.ownWords) {
      try { zone = ((await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined)?.timezone; }
      catch (e) {
        console.error(`[heldSend] biz=${businessId}: the business's time zone could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return { draft, sent: false, reason: `${ZONE_NOT_READ}${again()}` };
      }
    }
    const own = `held draft ${draft.id}`;
    const once = draft.ownWords ? { businessId, occasion: own } : { businessId, occasion: dayOccasion(zone), also: own };
    const r: { success: boolean; sid?: string; error?: string; skipped?: boolean; already?: boolean; heldBy?: "also" | "occasion"; refusedOut?: boolean; ourSide?: string } =
      await transport.sms(draft.to, draft.body, once).catch((e: unknown) => {
        // A throw from the texter is the library's words: to the log, never to him (Bug 272).
        console.error(`[heldSend] text to ${draft.to} threw:`, e instanceof Error ? e.message : e);
        return { success: false, error: "it could not be sent just now, for a reason on our side" };
      });
    // Which claim stopped it: this very draft (tried before), or the same words to this number today.
    const byDraft = !!draft.ownWords || r.heldBy === "also";
    // IT HAD ALREADY GONE. Nothing is sent a second time, and the draft is done: left waiting,
    // a yes tomorrow would send the second copy this stops today.
    if (r.skipped && r.already) return { draft, sent: true, already: true, note: byDraft ? ALREADY_GONE : ALREADY_TODAY };
    if (r.success && !r.skipped) return { draft, sent: true, ...(r.sid ? { ref: r.sid } : {}) };
    // Held by the duplicate check without having gone. Each case in words he can act on: a
    // text of ours cannot be reworded by him, so "change the wording" is never the advice here.
    if (r.skipped && r.success) return { draft, sent: false, reason: `the same text was started a moment ago and has not finished.${again(" once it is clear it did not arrive")}` };
    // Refused so often that it is not tried again: said as that, never as "got no answer" (found by review, 10-01).
    if (r.skipped && r.refusedOut) return { draft, sent: false, reason: "the text provider has refused this same text ten times, so it was not tried again. Check the number it goes to; then ask me to draft it again" };
    // Stuck only when THIS draft was tried and never heard back. Held by the day's rule (the same
    // words went to this number today under another draft), it can still go tomorrow.
    if (r.skipped) return { draft, sent: false, ...(byDraft ? { stuck: true } : {}), reason: draft.ownWords
      ? "an earlier try of this text got no answer from the text provider, so it may or may not have gone, and it was not sent again. Check with them, or say the text again and it is drafted afresh"
      : byDraft
        // This draft was tried and never heard back: it is not tried again on any day (Bug 199).
        ? "an earlier try of this text got no answer from the text provider, so it may or may not have gone, and it will not be sent again. Check with them; if it did not arrive, ask me to draft it again"
        : "an earlier try of this same text today got no answer from the text provider, so it may or may not have gone, and it was not sent again. Check with them before sending it tomorrow" };
    // The provider refused it for a reason about US (our credentials, our account): his words, and our team is told.
    if (r.ourSide) return { draft, sent: false, reason: await ourSide(businessId, "text-provider-refused-us", r.ourSide) };
    return { draft, sent: false, reason: r.error ?? "the text failed to go" };
  }

  if (!ENV.resendApiKey || !ENV.resendFromEmail) {
    return { draft, sent: false, reason: await ourSide(businessId, "no-email-provider", `email is not configured here (${!ENV.resendApiKey ? "RESEND_API_KEY" : "RESEND_FROM_EMAIL"})`) };
  }
  // THE ATTACHMENT IS THIS DEAL'S (Improvement 92): its own words are read again at the yes, and a
  // document naming another deal's people or address does not go. A check that cannot be made sends nothing.
  if (draft.attachedFor) {
    const why = await import("./attachmentCheck").then((m) => m.attachmentNotThisDeal(businessId, draft.attachedFor!))
      .catch((e: unknown) => { console.error(`[heldSend] biz=${businessId}: the attachment could not be checked: ${(e as Error)?.message}`); return `I could not check the attachment just now, so it was not sent.${again()}`; });
    if (why) return { draft, sent: false, reason: why };
  }
  // A LETTER ONLY HE CAN OPEN NEVER GOES WITHOUT ITSELF (the desk, 10-15): held with no owner behind the turn that drafted
  // it, its link opens for no one, so the owner who says yes now is the one it opens for. With nobody signed in behind
  // this yes, nothing goes, and it is said why.
  // THE LETTER, BY THE ONE CHECK (documentSendChecks.ts): opened for them and made into its PDF there, never fetched by its link.
  let letterAttachments: Array<{ filename: string; content: Buffer }> | null = null;
  if (letterId != null) {
    const who = by ?? (await ownerInTurn(businessId));
    if (!who) return { draft, sent: false, reason: LETTER_NEEDS_HIM };
    const out = await (await import("../../documentSendChecks")).carriedAtYes(businessId, [letterId], draft.recipients.map((r) => (r.id ? r.id : null)), who)
      .catch((e: unknown) => { console.error(`[heldSend] biz=${businessId}: letter #${letterId} could not be checked at his yes: ${(e as Error)?.message}`); return null; });
    if (!out) return { draft, sent: false, reason: `whether its letter can go with it could not be read just now, so nothing was sent.${again()}` };
    if ("why" in out) return { draft, sent: false, reason: out.why };
    letterAttachments = out.attachments;
  }
  if (letterId == null && !draft.shareOnSend && draft.attachment) {
    const held = await heldLetterOfLink(businessId, draft.attachment.url);
    if (held === "not read") return { draft, sent: false, reason: `whether its letter can go with it could not be read just now, so nothing was sent.${again()}` };
    if (held) {
      const who = by ?? (await ownerInTurn(businessId));
      if (!who) return { draft, sent: false, reason: LETTER_NEEDS_HIM };
      draft = { ...draft, shareOnSend: { documentId: held, by: who } };
    }
  }
  const attachments = letterAttachments ?? (draft.shareOnSend ? await heldSurveyPdf(businessId, draft) : await fetchAttachment(draft.attachment));
  // A MESSAGE WHOSE POINT IS ITS FILE DOES NOT GO WITHOUT IT (the review, 10-01). A deal's
  // document email carries the link in its words, so it still goes when the PDF cannot be
  // fetched. A notice or an offer on his own form says "attached" and carries no link: sent
  // without the PDF it would be on file as sent and the tenant would have nothing.
  // A FILLED LETTER IS THE EMAIL'S POINT (L128, the owner 10-23): an LOI, a form or a packet he sends (shareOnSend) never goes without its
  // own PDF, link or no link; it waits, and that is said.
  if (draft.attachment && !attachments.length && (draft.kind !== "document" || !!draft.shareOnSend || letterId != null)) {
    return { draft, sent: false, reason: `the PDF could not be attached just now, so it was not sent; the document is worth opening to check it.${again()}` };
  }
  // Sent FOR the business: under its name, with replies to it (the draft's own reply address,
  // else the business's email from Settings). It went out as "Cram" with replies to our
  // sender (Bug 133).
  //
  // A READ OF THE BUSINESS THAT FAILS SENDS NOTHING (the desk's decision, 10-10, his to reverse; it reverses the
  // choice made with Bug 133, "a read that fails still sends"). That choice sent the email under no name, with
  // replies landing at our sender and not his: the very thing Bug 133 was. An email that waits is better than
  // one that goes out like that. It stays held; his yes, said or tapped again, tries it again.
  let biz: { name?: string | null; email?: string | null } | null | undefined;
  try { biz = (await getBusinessById(businessId)) as { name?: string | null; email?: string | null } | null | undefined; }
  catch (e) {
    console.error(`[heldSend] biz=${businessId}: the business's name and reply address could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    biz = null;
  }
  if (!biz) return { draft, sent: false, reason: `${PROFILE_NOT_READ}${again()}` };
  const replyTo = draft.replyTo || (biz?.email ?? "").trim() || undefined;
  const r: { success: boolean; messageId?: string; error?: string; ourSide?: string } = await transport.email({
    businessId, draftId: draft.id, to: draft.to, subject: draft.subject ?? draft.title, text: draft.body,
    ...(biz?.name ? { fromName: biz.name } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(attachments.length ? { attachments } : {}),
    // EACH HELD MESSAGE OF AN APPOINTMENT IS ITS OWN SEND (the read of 10-01). An appointment's
    // reminders read the same, and the mailer sends the same words to one address once: the
    // second reminder he approved was refused as "already gone". Named by its own draft, as the
    // scheduler names each rung, so each goes once and none goes twice.
    ...(draft.appointment ? { occasion: `held draft ${draft.id}` } : {}),
  }).catch((e: unknown) => {
    // A throw from the mailer is the library's words: to the log, never to him (Bug 272).
    console.error(`[heldSend] email to ${draft.to} threw:`, e instanceof Error ? e.message : e);
    return { success: false, error: "it could not be sent just now, for a reason on our side" };
  });
  // A PDF that could not be fetched does not hold the email up (its link is in the message), but
  // it is SAID: the email used to go without it and the reply read as if the PDF had gone too.
  const noPdf = draft.attachment && !attachments.length ? "without its PDF, which could not be fetched; the link in the message still opens the document" : "";
  // The same email had already gone to this address (the mailer sends the same words to one
  // address once): not said as "Emailed" again, and the draft is done (Bug 170's reader).
  const skip = r as { skipped?: boolean; already?: boolean };
  // The survey only he could see is released as its email goes (the desk, 10-14); never before, never if it did not go.
  const went = (skip.skipped && skip.already) || (r.success && !skip.skipped);
  const notShared = went && draft.shareOnSend && !(await import("./docWork").then((m) => m.releaseOnSend(businessId, draft.shareOnSend!.documentId, draft.shareOnSend!.by)).catch((e: unknown) => {
    console.error(`[heldSend] biz=${businessId}: survey #${draft.shareOnSend!.documentId} went by email but could not be released:`, (e as Error)?.message);
    return false;
  }))
    ? "its link still opens only for you, as it could not be opened for them just now"
    : "";
  if (skip.skipped && skip.already) return { draft, sent: true, already: true, note: [ALREADY_GONE, notShared].filter(Boolean).join("; ") };
  if (skip.skipped && r.success) return { draft, sent: false, reason: `the same email was started a moment ago and has not finished.${again(" once it is clear it did not arrive")}` };
  // Held by the duplicate check without having gone: an earlier try that never heard back.
  if (skip.skipped && !r.success) return { draft, sent: false, stuck: true, reason: r.error ?? "an earlier try of this email got no answer from the mail provider, so it was not sent again" };
  if (!r.success && r.ourSide) return { draft, sent: false, reason: await ourSide(businessId, "email-provider-refused-us", r.ourSide) };
  return r.success
    ? { draft, sent: true, ...(r.messageId ? { ref: r.messageId } : {}), ...(noPdf || notShared ? { note: [noPdf, notShared].filter(Boolean).join("; ") } : {}) }
    : { draft, sent: false, reason: r.error ?? "the email failed to go" };
}

/** One line per outcome, in the owner's words: what went, to whom, or why it did not. */
export function outcomeLines(results: SendOutcome[]): string[] {
  return results.map((r) => {
    const who = r.draft.recipients[0]?.name ?? r.draft.to;
    const how = r.draft.channel === "sms" ? "Texted" : "Emailed";
    return r.sent
      ? r.already
        ? `- ${who} at ${r.draft.to}: this same ${r.draft.channel === "sms" ? "text" : "email"} had already gone${r.note === ALREADY_TODAY ? " today" : ""}, so it was not sent a second time. It is no longer waiting.`
        : `- ${how} ${who} at ${r.draft.to}${r.ref ? ` (${r.ref})` : ""}${r.note ? `, ${r.note}` : ""}.`
      // A reason that ends its own sentence (the send door's words) is not stopped twice (phase 5, 10-18: "contacted..").
      : `- NOT sent to ${who} at ${r.draft.to}: ${(/* rule4-ok: the words said in place of a name not on file, never stored as a value */ r.reason ?? "the reason is not on record").replace(/\.+$/, "")}.`; // parse-only: a full stop at the end of our own sentence
  });
}
