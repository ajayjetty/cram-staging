/**
 * THE ONE DOOR A MESSAGE TO HIS CONTACTS GOES OUT BY (G3.7, 10-17; the owner's rule 6: nothing goes out without his yes).
 *
 * Every email or text from his business to his contacts in bulk or by a pick of his (a campaign, from every screen and
 * tool, through campaignSend.ts; a review request, from the Reputation page, from chat and from a schedule), and every
 * message to a person that goes on a yes of its own kind (the text back to a caller his line missed, the assistant's
 * emailed answer to someone who wrote to his inbox, the trade's drafts held for his yes) is this function. It is the only file that hands such a message to the email or text provider (entities/retiredLegacy.test.ts
 * holds it), and before anything goes it:
 *  - takes his yes, typed (SendApproval): a send with no yes, or a yes that says nothing, sends nothing;
 *  - reads who has opted out through the contact's store (optOuts.ts optedOut), strictly, and leaves every one of them
 *    out, whoever picked the list (a failed read sends nothing: it is never "nobody has");
 *  - never texts more than one person at a time (ONE_TEXT_AT_A_TIME).
 * Each try is handed back, with the contact it was for, for the caller's own record of it.
 *
 * Shared code: it names no trade. Nothing here reads his words.
 */
import { logOptOutsNotRead, optedOut, OPT_OUTS_NOT_READ } from "./optOuts";
import { customerTexterForTests, ONE_TEXT_AT_A_TIME, tooManyToText } from "./customerText";

/**
 * HIS YES, TYPED. Which yes it is decides nothing about who it goes to; it is the proof that he asked:
 *  - pressed: he pressed Send on a screen (a signed-in request: his user #id);
 *  - said: his own sentence in chat asked for it (the words he said, never empty);
 *  - scheduled: he scheduled it (the schedule's task #id);
 *  - held_yes: his yes to a step held for it (the held step's #id);
 *  - enrolled: he enrolled the contact in a sequence of touches (the enrolment's #id): each touch goes on it;
 *  - booked: an appointment on his book, booked by him or by the customer on his booking page (the appointment's #id):
 *    its confirmations and reminders go on it;
 *  - called_in: a caller rang his line, which he connected to us, and hung up before a word (the call's own id): the one
 *    text back to that caller goes on it (G3.14c);
 *  - wrote_in: someone wrote to his inbox, which he forwards to us (the received email's own id): the assistant's one
 *    answer to that email goes on it (G3.14c).
 */
export type SendApproval =
  | { by: "pressed"; userId: number }
  | { by: "said"; said: string }
  | { by: "scheduled"; taskId: number }
  | { by: "held_yes"; stepId: number | string }
  | { by: "enrolled"; enrolmentId: number }
  | { by: "booked"; appointmentId: number }
  | { by: "called_in"; callSid: string }
  | { by: "wrote_in"; emailId: string };

/** One person it goes to: an address or a number, their name for the greeting, and their contact #id when they are one. */
export type Recipient = { to: string; name?: string | null; contactId?: number | null };

/** The words as they go to each person. */
export type Composed = { subject?: string; text: (r: Recipient) => string; html?: (r: Recipient) => string; /** No branded shell (a plain note). */ plain?: boolean;
  /** His files, sent as the files themselves (an email only). */ attachments?: Array<{ filename: string; content: Buffer }> };

export type SendTry = { to: string; contactId: number | null; success: boolean; skipped?: boolean; already?: boolean; error?: string; messageId?: string; sid?: string;
  /** Nothing was TRIED: the provider's duplicate check could not be made. */ unchecked?: true;
  /** It did not go for a reason on OUR side (our credentials, our account): never said to him as the reason. */ ourSide?: string;
  /** The provider's call threw (a timeout, a gateway error): it may have gone; a caller that retries later waits. */ threw?: true;
  /** A text held by the duplicate check: which key held it ("also": the send's own key; "occasion": the other). */ heldBy?: "also" | "occasion";
  /** A text the provider has refused so often that it is not tried again. */ refusedOut?: true;
  /** With `skipped`: the same send was started by another caller a moment ago and is going now (not gone, not failed). */ going?: true };

export type DoorResult = {
  /** Refused before anything went: the words say why. Nothing was sent. */
  refused?: string;
  /** Who has opted out could not be read: nothing was sent. */
  notRead?: true;
  /** The provider for this channel is not set up on our side: nothing was tried. */
  notConfigured?: boolean;
  sent: number;
  failed: number;
  /** Left out because they had opted out. */
  leftOut: number;
  /** Each try, in order. */
  tries: SendTry[];
};

export type SendingBiz = { id: number; name: string; email?: string | null; logoUrl?: string | null; brandColorPrimary?: string | null; brandColorSecondary?: string | null; address?: string | null };

/** Why his yes does not stand, in his words; null when it does. Pure. */
export function approvalRefused(a: SendApproval | null | undefined): string | null {
  if (!a || typeof a !== "object") return "Nothing was sent: it goes only on your yes.";
  switch (a.by) {
    case "pressed": return Number.isInteger(a.userId) && a.userId > 0 ? null : "Nothing was sent: it goes only when you press Send.";
    case "said": return typeof a.said === "string" && a.said.trim() ? null : "Nothing was sent: it goes only when you ask for it in the conversation.";
    case "scheduled": return Number.isInteger(a.taskId) && a.taskId > 0 ? null : "Nothing was sent: no schedule of yours asked for it.";
    case "held_yes": return String(a.stepId ?? "").trim() ? null : "Nothing was sent: it goes only on your yes to it.";
    case "enrolled": return Number.isInteger(a.enrolmentId) && a.enrolmentId > 0 ? null : "Nothing was sent: nobody was enrolled for it.";
    case "booked": return Number.isInteger(a.appointmentId) && a.appointmentId > 0 ? null : "Nothing was sent: no appointment on your book asked for it.";
    // AN AUTOMATIC REPLY IS NOT A YES. A call that rang or an email that arrived is not the owner saying "send this": the text back
    // to a missed caller and the assistant's answer to an inbound email are refused here, whatever id they carry. The caller keeps
    // the words as a draft for the owner, who sends them with a yes of his own (pressed, said or held_yes).
    case "called_in": return "Nothing was sent: a reply to a missed call goes only on your yes.";
    case "wrote_in": return "Nothing was sent: a reply to an email in your inbox goes only on your yes.";
    default: return "Nothing was sent: it goes only on your yes.";
  }
}

/** Whether only the account's owner may approve a send on this install (SEND_APPROVERS=owner). Unset: any signed-in person of the account. */
export function onlyOwnerApproves(): boolean {
  return (process.env.SEND_APPROVERS ?? "").trim().toLowerCase() === "owner";
}

/**
 * Why this person's yes does not stand, when only the owner may approve; null when it does. The person is the one who
 * pressed (the approval's own user), or the signed-in person of the chat turn. A send nobody is there for (a schedule, a
 * booking's confirmation, an enrolled sequence) was allowed when it was set up and is not asked again here.
 */
export async function approverRefused(businessId: number, a: SendApproval): Promise<string | null> {
  if (!onlyOwnerApproves()) return null;
  if (a.by !== "pressed" && a.by !== "said" && a.by !== "held_yes") return null;
  let userId: number | undefined = a.by === "pressed" ? a.userId : undefined;
  if (userId == null) userId = (await import("./_core/turnPayload")).turnUserId();
  if (userId == null) return null;
  try {
    const { getBusinessById } = await import("./db");
    const { roleOnAccount } = await import("./people");
    const biz = await getBusinessById(businessId);
    if (!biz) return "Nothing was sent: the account could not be read just now.";
    const role = await roleOnAccount(userId, biz as never);
    return role === "owner" ? null : "Nothing was sent: on this account only the owner can approve a send. Ask the owner to say yes to it.";
  } catch (e) {
    console.error(`[send door] biz=${businessId}: who may approve could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return "Nothing was sent: who may approve a send could not be read just now.";
  }
}

const none = (refused?: string, leftOut = 0): DoorResult => ({ ...(refused ? { refused } : {}), sent: 0, failed: 0, leftOut, tries: [] });

/**
 * SEND TO HIS CONTACTS. `approval`: his yes. `to`: who it goes to, already picked by the caller; the opted-out are taken
 * out here, and an address or a number given twice goes once. `compose`: the words for each person.
 */
export async function sendToContacts(biz: SendingBiz, opts: {
  approval: SendApproval;
  channel: "email" | "sms";
  to: Recipient[];
  compose: Composed;
  /** A text's occasion, for the provider's duplicate check (twilio.ts sendSms). */
  occasion?: string;
  /** A second key of the text's own, claimed first beside its occasion (twilio.ts sendSms `also`: a held draft's id). */
  occasionAlso?: string;
  /** An email's own headers (an answer's In-Reply-To and Auto-Submitted). */
  headers?: Record<string, string>;
  /** An email's occasion, for the mailer's duplicate check (mail.ts sendEmail). */
  emailOccasion?: string;
  /** The address a reply reaches, when it is not the business's own. */
  replyTo?: string;
  /** Sent as the business's own address and name, when its domain is verified (vicSales.ts senderFor). */
  from?: { email?: string; name?: string };
}): Promise<DoorResult> {
  const why = approvalRefused(opts.approval);
  if (why) return none(why);

  // WHO MAY SAY YES (SEND_APPROVERS=owner): on an install set that way, only the account's owner approves a send. A member's
  // press, or a member's sentence in chat, sends nothing and says who can. A failed read of the role sends nothing either.
  const notTheirs = await approverRefused(biz.id, opts.approval);
  if (notTheirs) return none(notTheirs);

  // WHO IT IS SIGNED AS, ASKED ONCE (L133, the owner's choice 10-23): an email on his own yes goes only once he has seen the name and reply
  // address it goes out under (server/senderCheck.ts, the one rule). A send nobody is there to answer for (an answer to his inbox, a call's
  // follow-up, a booking's confirmation, an enrolled sequence, a scheduled send) is not stopped by it.
  if (opts.channel === "email" && (opts.approval.by === "pressed" || opts.approval.by === "said" || opts.approval.by === "held_yes")) {
    const s = await (await import("./senderCheck")).senderAtSend(biz.id).catch((e: unknown) => ({ go: false as const, reason: `who it is from could not be read just now (${(e as Error)?.message?.split("\n")[0] ?? "a read failed"}); try again` }));
    if (!s.go) return none(`Nothing was sent: ${s.reason}.`);
  }

  // THE OPTED-OUT ARE LEFT OUT, whoever picked the list; a failed read sends nothing.
  let stopped: Awaited<ReturnType<typeof optedOut>>;
  try { stopped = await optedOut(biz.id); } catch (e) {
    logOptOutsNotRead("a send to his contacts", biz.id, e);
    return { ...none(`Nothing was sent: ${OPT_OUTS_NOT_READ}.`), notRead: true };
  }
  const seen = new Set<string>();
  const going: Recipient[] = [];
  let leftOut = 0;
  for (const r of opts.to) {
    const to = String(r.to ?? "").trim();
    if (!to) continue;
    const key = opts.channel === "email" ? to.toLowerCase() : to;
    if (seen.has(key)) continue;
    seen.add(key);
    if (opts.channel === "email" ? stopped.hasEmail(to) : stopped.hasLine(to)) { leftOut++; continue; }
    going.push({ ...r, to });
  }
  if (!going.length) {
    return none(leftOut ? `Nothing was sent: ${leftOut === 1 ? "the one person it was for has" : `all ${leftOut} it was for have`} asked not to be contacted.` : "Nothing was sent: nobody was picked to send it to.", leftOut);
  }
  // Never a blast: a text to more than one phone sends nothing.
  if (opts.channel === "sms" && tooManyToText(going.length)) return none(`Nothing was sent. ${ONE_TEXT_AT_A_TIME}`, leftOut);

  const { isEmailConfigured, emailBrandFromBusiness } = await import("./mail");
  const { isTwilioConfigured, sendSms } = await import("./twilio");
  // A test's own stand-in for the text provider (customerText.ts setCustomerTexterForTests).
  const texterForTests = customerTexterForTests();
  if (!(opts.channel === "email" ? isEmailConfigured() : texterForTests != null || isTwilioConfigured())) return { ...none(undefined, leftOut), notConfigured: true };

  const tries: SendTry[] = [];
  let sent = 0, failed = 0;
  for (const r of going) {
    const contactId = r.contactId ?? null;
    type Res = { success: boolean; error?: string; messageId?: string; sid?: string; skipped?: boolean; already?: boolean; unchecked?: boolean; ourSide?: string; threw?: true; heldBy?: "also" | "occasion"; refusedOut?: boolean };
    const res: Res = opts.channel === "email"
      ? await sendEmail({
        to: r.to, subject: opts.compose.subject ?? "", text: opts.compose.text(r), ...(opts.compose.html ? { html: opts.compose.html(r) } : {}), ...(opts.compose.attachments?.length ? { attachments: opts.compose.attachments } : {}),
        businessId: biz.id, fromName: opts.from?.name ?? (biz.name || undefined), ...(opts.from?.email ? { fromEmail: opts.from.email } : {}), replyTo: opts.replyTo ?? biz.email ?? undefined /* rule4-ok: the send's option; the business contact email is its Reply-To by design */,
        ...(opts.emailOccasion ? { occasion: opts.emailOccasion } : {}), ...(opts.headers ? { headers: opts.headers } : {}),
        ...(opts.compose.plain ? {} : { brand: emailBrandFromBusiness(biz) }),
      }).catch((e: unknown) => ({ success: false, error: (e as Error)?.message ?? String(e), threw: true as const }))
      : await (texterForTests ? texterForTests(r.to, opts.compose.text(r), biz.id) : !(await isLiveApp()) ? Promise.resolve({ success: false, error: NOT_LIVE_TEXT }) : sendSms(r.to, opts.compose.text(r), biz.id, opts.occasion, opts.occasionAlso)).catch((e: unknown) => ({ success: false, error: (e as Error)?.message ?? String(e), threw: true as const }));
    tries.push({ to: r.to, contactId, success: !!res.success && !res.skipped, skipped: res.skipped, already: res.already, error: res.error, messageId: res.messageId, ...(res.sid ? { sid: res.sid } : {}), ...(res.unchecked ? { unchecked: true as const } : {}), ...(res.ourSide ? { ourSide: res.ourSide } : {}), ...(res.threw ? { threw: true as const } : {}), ...(res.heldBy ? { heldBy: res.heldBy } : {}), ...(res.refusedOut ? { refusedOut: true as const } : {}), ...(res.skipped && res.success && !res.already ? { going: true as const } : {}) });
    if (res.success && !res.skipped) sent++; else if (!res.skipped) failed++;
  }
  return { sent, failed, leftOut, tries };
}

/**
 * OUR OWN MAIL, NOT HIS BUSINESS WRITING TO ANYONE (DECISIONS 1dj): Cram's notices to its own team, and to the owner
 * himself about his own account (his reminders, his briefing, a reply to his support message). Its recipient is typed and
 * turned into an address here, never passed in, so it cannot reach any of his contacts; it needs no yes of his (rule 6 is
 * about his outbound). Each kind, and the address it has always gone to:
 *  - team:               our inbox, support@example.com (the outage notice, the credit alert, the support inbox notice)
 *  - team_support_email: the SUPPORT_EMAIL setting, else our inbox (mail.ts supportReplyTo: the website enquiry notices)
 *  - team_escalation:    the support escalation setting, else our sender address (a visitor asking for a human)
 *  - staff:              one of our own logins, by its user #id (a support message's team notice)
 *  - owner:              the business owner's inbox (mail.ts ownerInbox: Settings email, else his login's)
 *  - owner_support_reply: the same, unless the SUPPORT_REPLY_NOTIFY_TO setting redirects it or says "off" (support.ts)
 */
export type OwnMailTo =
  | { kind: "team" }
  | { kind: "team_support_email" }
  | { kind: "team_escalation" }
  | { kind: "staff"; userId: number }
  | { kind: "owner"; businessId: number }
  | { kind: "owner_support_reply"; businessId: number };

export const TEAM_INBOX = (process.env.SUPPORT_EMAIL ?? "").trim() || "support@example.com";

/** Live is this server's place being production (place.ts placeOf); every other place is not live and sends only to the owner's inbox. */
export async function isLiveApp(): Promise<boolean> {
  return (await import("./_core/place")).PLACE === "production";
}
/** A text from an app that is not live: a text cannot reach the owner's inbox, so it does not go. */
export const NOT_LIVE_TEXT = "Nothing was texted: this app is not the live app, and it sends only to the owner's inbox.";

/** The address an OwnMailTo reaches, read by code; null when there is none (nothing is sent). Throws when it cannot be read. */
export async function ownMailAddress(to: OwnMailTo): Promise<string | null> {
  const { ENV } = await import("./_core/env");
  const { supportReplyTo, ownerInbox } = await import("./mail");
  switch (to.kind) {
    case "team": return TEAM_INBOX;
    case "team_support_email": return supportReplyTo();
    case "team_escalation": return ENV.supportEscalationEmail || ENV.sendgridFromEmail || null;
    case "staff": {
      const { getUserById } = await import("./db");
      return ((await getUserById(to.userId)) as { email?: string | null } | undefined)?.email?.trim() || null;
    }
    case "owner":
    case "owner_support_reply": {
      const { getBusinessById, getUserById } = await import("./db");
      const biz = await getBusinessById(to.businessId);
      const owner = biz ? await getUserById(biz.userId) : undefined;
      const inbox = ownerInbox(biz, owner);
      if (to.kind === "owner") return inbox;
      const override = process.env.SUPPORT_REPLY_NOTIFY_TO?.trim();
      if (!override) return inbox;
      return override.toLowerCase() === "off" ? null : override;
    }
  }
}

/** Send one of our own mails (above). The mail is everything but its address. */
export async function sendOwnMail(to: OwnMailTo, mail: Omit<import("./mail").SendEmailOptions, "to">): Promise<Awaited<ReturnType<typeof sendEmail>>> {
  const address = await ownMailAddress(to);
  if (!address) return { success: false, error: "there is no address on file for it" };
  return sendEmail({ ...mail, to: address });
}

/**
 * THE PROVIDER CALL (Resend), PRIVATE TO THIS DOOR (MASTER "11-03 night, 7" item 2; DECISIONS 1di, 1dj): moved here from
 * mail.ts unchanged, so no other file can hand an email to the provider. sendToContacts and sendOwnMail are its only callers.
 * Returns { success: true, messageId } on success or { success: false, error } on failure.
 */
let saidUnset = false;
async function sendEmail(
  opts: import("./mail").SendEmailOptions
): Promise<{
  success: boolean; messageId?: string; error?: string;
  /**
   * Nothing was sent NOW: the ledger already holds this exact send. `success` is true only when
   * the one it holds went, or is being sent right now by another caller (Bug 169); otherwise
   * false, with the reason in `error`.
   */
  skipped?: boolean;
  /** With `skipped`: the send the ledger holds did go out. False when that earlier try failed or never finished. */
  already?: boolean;
  /** Nothing was TRIED: the ledger could not be checked, so whether this went before is unknown. */
  unchecked?: boolean;
  /** It did not go for a reason on OUR side (our key, our sending domain, our rate): the detail, for our team and never for the owner. */
  ourSide?: string;
}> {
  const { ENV } = await import("./_core/env");
  const { claimSend, settleSend, skippedOutcome } = await import("./sendLedger");
  const { senderFor } = await import("./sendingDomain");
  const { optionalRead } = await import("./notRead");
  const { renderBrandedEmail, claimedBody, statusIsRefusal, refusalIsAboutUs, EMAIL_CANNOT_GO, EMAIL_NO_ANSWER } = await import("./mail");
  // NO SETTING'S NAME IN AN ERROR A CALLER MAY SHOW (Bug 192). These read "Resend not
  // configured, RESEND_API_KEY missing" and "RESEND_FROM_EMAIL not set", and callers put the
  // error in the owner's reply. Which setting is missing is in the start-up check's own log
  // (settings.ts); here it is said as what it is to him.
  if (!ENV.resendApiKey || !ENV.resendFromEmail) {
    const which = !ENV.resendApiKey ? "RESEND_API_KEY is not set" : "RESEND_FROM_EMAIL is not set";
    // In the log once, not on every send: which setting it is.
    if (!saidUnset) { saidUnset = true; console.error(`[Resend] email cannot be sent: ${which}`); }
    return { success: false, error: EMAIL_CANNOT_GO, ourSide: which };
  }

  // SEND GUARD (the owner's order 11-04): an app that is not live sends only to the owner's inbox. Every email through this door goes
  // to TEAM_INBOX unless this server's place is production; the person it was for is named in the subject.
  if (!(await isLiveApp())) opts = { ...opts, to: TEAM_INBOX, subject: `[not live, for ${opts.to}] ${opts.subject}` };

  // Resend wants the From as "Name <email@verified-domain>". A business that has
  // verified its own domain sends as itself; everyone else sends as the platform.
  const fromName = opts.fromName ?? "Cram"; // rule4-ok: a function option, the platform sends as itself
  // An explicit fromEmail wins (it only ever comes from senderFor already); otherwise
  // the business decides; otherwise the platform sends.
  const sender = !opts.fromEmail && opts.businessId ? await senderFor(opts.businessId, opts.fromName) : null;
  const fromAddress = opts.fromEmail || sender?.fromEmail || ENV.resendFromEmail;
  const from = `${fromName} <${fromAddress}>`;
  // Replies go to the address the caller named (the Settings business email), else to
  // the verified own-domain address, else to our sender. Never silently to us when the
  // business has somewhere better.
  const replyTo = opts.replyTo ?? sender?.replyTo ?? fromAddress;
  const html = opts.html
    ?? (opts.brand ? renderBrandedEmail(opts.brand, opts.text)
      : `<div style="font-family:sans-serif;max-width:600px;margin:0 auto">${opts.text.replace(/\n/g, "<br>")}</div>`); // parse-only: whitespace and line breaks

  // Deliverability: a real List-Unsubscribe header. Gmail/Outlook surface a
  // native "Unsubscribe" control and reward its presence in spam scoring, far
  // stronger than a "reply STOP" line in the body. Unsubscribe requests route to
  // the business's reply-to (or our verified sender when it has none).
  const unsubscribeTo = replyTo;

  // CLAIM BEFORE SENDING. Same guarantee as the SMS path: a retried loop, a retried job
  // or a timed-out request tried again must not put a second copy of this email in front
  // of a real person. The claim is a unique-index insert, so two racing callers cannot
  // both win. A send with no businessId (an operational alert) is not deduplicated.
  const claim = opts.businessId === undefined
    ? null
    : await claimSend(opts.businessId, "email", opts.to, claimedBody(opts));
  if (claim && !claim.ok) {
    if (claim.reason === "already-sent") {
      // Said as sent only when the one the ledger holds went, or is going right now (Bug 169).
      const told = skippedOutcome(claim, "email");
      console.log(`[Resend] Skipped a duplicate to ${opts.to}: ${told.ok ? "this exact email already went out, or is going" : "the earlier try did not go or never heard back"}`);
      return { success: told.ok, error: told.why, skipped: true, already: claim.went };
    }
    // "I cannot tell whether this already went out" is not a reason to send it again.
    console.error(`[Resend] No ledger, refusing to send to ${opts.to} rather than risk a duplicate`);
    return { success: false, error: "could not check whether this was already sent", unchecked: true };
  }

  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      // Given up on after thirty seconds: a request that hangs is a try that never heard back
      // (its key stays held), and must not outlast what "being sent right now" means (IN_FLIGHT_MS).
      signal: AbortSignal.timeout(30_000),
      headers: {
        authorization: `Bearer ${ENV.resendApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: opts.to,
        subject: opts.subject,
        text: opts.text,
        html,
        reply_to: replyTo,
        ...(opts.attachments?.length
          ? { attachments: opts.attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })) }
          : {}),
        headers: {
          "List-Unsubscribe": `<mailto:${unsubscribeTo}?subject=unsubscribe>`,
          ...(opts.headers ?? {}),
        },
      }),
    });
    // The send is judged by the status below; a body that cannot be read only loses the provider's id or words.
    const data = ((await resp.json().catch((e) => optionalRead("the email provider's reply body", e))) ?? {}) as { id?: string; message?: string; name?: string };
    if (!resp.ok) {
      const error = data?.message || data?.name || `HTTP ${resp.status}`;
      console.error(`[Resend] Failed to send to ${opts.to}: ${error}`);
      // A REFUSAL IS A 4xx (Bug 166): the provider read the request and did not take it, so
      // the same words may be tried again. A 5xx, or a 408, is not an answer about the
      // message: a gateway error can come back after the email was accepted behind it. Then
      // the try is left as it is (held), like a timeout.
      // A 401, a 403 or a 429 is about us (our key, our sending domain, too many at once), not
      // about this message: freed to be tried again, and not counted toward the cap of refusals.
      if (claim?.ok && statusIsRefusal(resp.status)) await settleSend(claim.id, { sent: false, countIt: !refusalIsAboutUs(resp.status) });
      // A REFUSAL ABOUT US IS NOT SHOWN TO HIM IN THE PROVIDER'S WORDS (Bug 192's reader). A
      // revoked key or an unverified sending domain came back as the provider's own sentence,
      // naming the provider and its dashboard, in his reply. He reads what it is to him; the
      // provider's words go to the log above and, through `ourSide`, to our team.
      if (refusalIsAboutUs(resp.status)) return { success: false, error: EMAIL_CANNOT_GO, ourSide: `the email provider answered ${resp.status}: ${String(error)}` };
      // A gateway error or a timeout is no answer about the message (Bug 272): said as that, not in the provider's words.
      if (!statusIsRefusal(resp.status)) return { success: false, error: EMAIL_NO_ANSWER };
      return { success: false, error: String(error) };
    }
    console.log(`[Resend] Email sent to ${opts.to}, id: ${data?.id ?? "n/a"}`);
    if (claim?.ok) await settleSend(claim.id, { sent: true, providerId: data?.id });
    return { success: true, messageId: data?.id };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[Resend] Failed to send to ${opts.to}:`, error);
    // NO ANSWER IS NOT A REFUSAL (Bug 166). A timeout or a dropped connection may have left the
    // email accepted on their side, so this try is not marked "failed": its key stays held and
    // the same words are not sent again. Only a refusal the provider stated (above) frees a key.
    // HE READS WHAT IT IS TO HIM, NOT THE LIBRARY'S WORDS (Bug 272): "fetch failed" reached his
    // reply. The library's words stay in the log above.
    return { success: false, error: EMAIL_NO_ANSWER };
  }
}

