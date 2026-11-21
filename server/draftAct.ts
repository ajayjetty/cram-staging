/**
 * A DRAFT'S REAL-WORLD ACTION, ON HIS YES ONLY (the owner's spec 10-22, HORIZONTAL-ONE-WAY: act {draft_id, action}). The act
 * capability is held for his yes like every send (band 3, the existing waiting items: chatRouter.ts saves it, his "yes" through
 * answer_changes or his tap on Approve runs it); this is what then runs, and every run is logged on draftActions: who approved it,
 * when, what went out, the result.
 *
 * What each kind of draft can have done to it, by its kind: a page is published at its own address. A kind with no action here
 * yet is said so, plainly, and nothing is held for it.
 *
 * Before anything is held (actRefusal and actNote, registered with the act capability, read at the hold): the draft must be this business's, the newest version of its line,
 * and the action one its kind has; the note he is shown says what goes, whole, with its figures as they read now and any flag.
 * Shared code: it names no trade.
 */
import { optionalRead } from "./notRead";
import { ENV } from "./_core/env";
import { loginColumn } from "./_core/loginScope";
import { bindingsOf, draftOf, flagsOf, logDraftAction, markDraft, recipientsOf, type DraftRow } from "./drafts";
import { readBound } from "./draftValues";
import { DRAFT_ACTIONS, type DraftActionName } from "./entities/horizontal/draft";
import { linesWithFigures } from "./draftWords";

/** The actions each kind of draft has, as built. */
const ACTIONS_OF: Record<string, readonly DraftActionName[]> = {
  page: ["publish"],
  document: ["publish"],
  post: ["post"],
  email: ["send"],
};

/** A page's address, whole. */
export const pageLink = (slug: string | null | undefined): string => (slug ? `${ENV.appUrl}/s/${slug}` : "");

/** What a kind's action is called on his list. Pure. */
const ACTION_WORDS: Record<string, string> = { publish: "published", send: "sent", post: "posted", schedule: "scheduled" };

/** Why this action cannot be held on this draft, or null when it can. */
export async function actRefusal(businessId: number, draftId: number, action: string): Promise<string | null> {
  if ((DRAFT_ACTIONS as readonly string[]).indexOf(action) < 0) return `Nothing is held: the action is send, post, publish or schedule.`;
  const d = await draftOf(businessId, draftId);
  if (!d) return `Nothing is held: there is no draft #${draftId}.`;
  if (d.status === "superseded") return `Nothing is held: draft #${d.id} was replaced by a newer version; act on the newest one.`;
  if (d.status === "erased") return `Nothing is held: draft #${d.id} used something he told and then deleted, so its words were erased. Draft it again without it.`;
  // The entries of his knowledge it uses, as they stand now: one deleted, made private or marked since stops it (knowledge.ts).
  {
    const { entriesOfDraft, quotedEntries } = await import("./knowledge");
    const q = await quotedEntries(businessId, await entriesOfDraft(businessId, d.id));
    if ("refused" in q) return `Nothing is held: ${q.refused}`;
  }
  const can = ACTIONS_OF[d.kind] ?? [];
  if (can.indexOf(action as DraftActionName) < 0) {
    return can.length
      ? `Nothing is held: a ${d.kind} is ${can.map((a) => ACTION_WORDS[a]).join(" or ")}, not ${ACTION_WORDS[action] ?? action}.`
      : `Nothing is held: a ${d.kind} cannot be ${ACTION_WORDS[action] ?? action} from here yet.`;
  }
  if ((d.kind === "page" || d.kind === "document") && action === "publish" && d.publishedAt != null) return `Nothing is held: this version of the ${d.kind} is already published at ${pageLink(d.slug)}.`;
  if (d.kind === "email") {
    if (d.status === "done") return "Nothing is held: this email was sent already.";
    // A review ask carrying his review link (our own token) while his Google listing is not connected: read now, whenever it was drafted.
    const { getBusinessById } = await import("./db");
    const b = (await getBusinessById(businessId)) as { googlePlaceId?: string | null } | null;
    // Rule 4: a review site not on file is not taken as Google.
    const linkOnFile = d.reviewSite === "google" && !!String(b?.googlePlaceId ?? "").trim();
    if (d.purpose === "review_ask" && !linkOnFile && d.content.indexOf("[REVIEW_LINK]") >= 0) return `Nothing is held: this review ask carries a review link, and none is on file (${d.reviewSite ? "his Google listing is not connected" : "its review site is not on file"}). Draft it again without the link, or have him connect his Google listing.`;
    // A draft may wait for its recipient and subject; a send needs both (the owner's rule, F7/10).
    const to = await recipientsOf(businessId, d.id);
    if (!to.length) return "Nothing is held: this email has no one to go to yet. Draft it again with revises and to (a contact by #id, or the address he gives), then send.";
    if (!String(d.title ?? "").trim()) return "Nothing is held: this email has no subject yet. Draft it again with revises and title, then send.";
    const missing = to.filter((r) => !r.email);
    if (missing.length) return `Nothing is held: ${missing.map((r) => r.name ?? "a contact").join(", ")} ${missing.length === 1 ? "has" : "have"} no email address on file. Ask him for ${missing.length === 1 ? "it" : "them"}, then draft the email again with the address.`;
    // A FILLED FORM GOES WITH NO BLANK EMPTY (the owner, 10-23, L104): each document it carries, its blanks as the fill wrote them
    // (the trade's own read, typed); one still blank holds the send, each blank named, until he fills them and sends again.
    // A FILLED LETTER IT CARRIES THAT IS OUT OF DATE IS MADE AGAIN FIRST (the owner 10-24): filled before its terms changed, or with
    // blanks his records now fill (the trade's own read, typed: loiWork.ts letterStale). Said with the call that makes it again.
    // The one check both send paths take (documentSendChecks.ts, 2.6).
    const stale = await (await import("./documentSendChecks")).staleOfCarried(businessId, await carriedIds(businessId, d.id));
    if (stale) return `Nothing is held: ${stale}`;
    const empty = await blanksOfCarried(businessId, d.id);
    // A DRAFT TO HIS OWN CLIENT MAY GO WITH BLANKS (L172, the owner's LOI retest 10-26): every recipient on his client's side of each
    // document's deal (the trade's typed read); it goes stamped DRAFT, on his yes.
    // TO THE OTHER SIDE, A LETTER WITH BLANKS IS HELD, ITS BLANKS NAMED IN WHAT HE APPROVES (the desk's ruling 11-02 (2), plan step 6): never
    // refused; on his yes it goes as shown, each blank printed as a line (actNote names them; the send below opens it with them).
    if (empty.length) return null;
  }
  return null;
}

/** The documents an email draft carries, by #id (draftLinks.documentId). */
async function carriedIds(businessId: number, draftId: number): Promise<number[]> {
  const { draftLinksBy } = await import("./drafts");
  return (await draftLinksBy(businessId, { draftId: [draftId] })).filter((r) => r.documentId != null).map((r) => Number(r.documentId));
}
/** This business's trade module, for its own doors. */
async function tradeOf(businessId: number) {
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  return moduleById(await moduleForBusiness(businessId));
}

/** The documents an email draft carries whose blanks are still empty: the one check both send paths take (documentSendChecks.ts, 2.6). */
async function blanksOfCarried(businessId: number, draftId: number): Promise<Array<{ title: string; blanks: string[] }>> {
  return (await import("./documentSendChecks")).blanksOfDocuments(businessId, await carriedIds(businessId, draftId));
}

/** What a held action on a draft is called, in his words: "An email to Avery Garcia: <subject>", "The page <title> to publish". */
export async function actTitle(businessId: number, draftId: number, action: string): Promise<string> {
  const d = await draftOf(businessId, draftId);
  if (!d) return "";
  if (d.kind === "email") {
    const to = await recipientsOf(businessId, d.id);
    const who = to.length === 1 ? (to[0].name ?? to[0].email ?? "one person") : `${to.length} people`;
    return `An email to ${who}: "${String(d.title ?? "").slice(0, 60)}"`;
  }
  if (d.kind === "page" || d.kind === "document") return `The ${d.kind} "${String(d.title ?? "").slice(0, 60)}" to publish`;
  if (d.kind === "post") { const { platformName } = await import("./entities/horizontal/pageViews"); return `A ${platformName(d.platform)} post to put up`; }
  return `Your ${d.kind} to be ${ACTION_WORDS[action] ?? action}`;
}

/** The draft waits for his yes: marked held (it moves on when its action runs). A draft no longer on file is left. */
export async function markHeld(businessId: number, draftId: number): Promise<void> {
  const d = await draftOf(businessId, draftId);
  if (d && (d.status === "draft" || d.status === "flagged")) await markDraft(businessId, d.id, { status: "held" });
}

/** What he is shown before his yes: what goes, whole, its figures as they read now, any flag, and what of his knowledge it uses. */
export async function actNote(businessId: number, draftId: number, action: string): Promise<string> {
  const note0 = await actNoteOnly(businessId, draftId, action);
  if (!note0) return note0;
  // An email: who it is signed as, said once before his first one (L133, server/senderCheck.ts); "" once confirmed.
  const senderAsk = action === "send" ? await (await import("./senderCheck")).senderAtHold(businessId).catch((e) => optionalRead("senderAtHold (an empty answer is used in its place)", e) ?? "") : "";
  // What goes with it, said before his yes: each document it carries by its title, as its PDF attached or as its link (the trade's
  // own door decides which kind goes how; the PDF itself is made when it goes).
  const d0 = await draftOf(businessId, draftId);
  const carried = d0?.kind === "email" && action === "send" ? await carriedIds(businessId, draftId) : [];
  let withDocs = "";
  if (carried.length) {
    const { getDeliverablesByBusinessId } = await import("./db");
    const all = await getDeliverablesByBusinessId(businessId);
    const asPdf = new Set((await tradeOf(businessId))?.pdfKinds ?? []);
    withDocs = carried.map((id) => all.find((x) => x.id === id) as { id: number; kind: string; title: string | null } | undefined).filter((x): x is { id: number; kind: string; title: string | null } => !!x)
      .map((x) => `"${x.title ?? "the document"}" goes with it ${asPdf.has(x.kind) ? "attached as its PDF" : "as its link"}.`).join(" ");
  }
  // ITS EMPTY BLANKS, NAMED BEFORE HIS YES (the desk's ruling 11-02 (2)): each document it carries with a line still blank, by the form's own
  // labels; to his own client it goes stamped DRAFT, to anyone else as shown, the blanks printed as lines.
  const empty = carried.length ? await blanksOfCarried(businessId, draftId) : [];
  const blankLine = empty.length ? empty.map((e) => `"${e.title}" goes with ${e.blanks.length === 1 ? "1 line" : `${e.blanks.length} lines`} left blank, printed as lines: ${e.blanks.join("; ")}.`).join(" ") : "";
  const note1 = [note0, withDocs, blankLine].filter(Boolean).join("\n");
  const note = senderAsk ? `${note1}\n${senderAsk}` : note1;
  const { entriesOfDraft, quotedEntries } = await import("./knowledge");
  const q = await quotedEntries(businessId, await entriesOfDraft(businessId, draftId));
  if ("refused" in q || !q.entries.length) return note;
  const onYes = q.entries.filter((e) => e.usage !== "publishable");
  return `${note}\nIt uses what you told me: ${q.entries.map((e) => e.summary).join("; ")}.${onYes.length ? ` Your yes approves ${onYes.length === 1 ? "that" : "those"} for public use as well.` : ""}`;
}

async function actNoteOnly(businessId: number, draftId: number, action: string): Promise<string> {
  const d = await draftOf(businessId, draftId);
  if (!d) return "";
  const flags = await flagsOf(businessId, [d.id]);
  // Said in his words: a figure as written, or how many bound figures have no value on file (never a marker's name).
  const notRead = flags.filter((f) => f.reason === "not_read").map((f) => `${f.figure} (not in the records read for it)`);
  const missing = flags.filter((f) => f.reason === "not_on_file").length;
  // A review link with none on file is refused at the hold, so it is never shown here.
  const flagged = [...notRead, ...(missing ? [`${missing} figure${missing === 1 ? "" : "s"} not on file`] : [])];
  const flagLine = flagged.length ? `\nFlagged when it was drafted: ${flagged.join("; ")}.` : "";
  if (d.kind === "document" && action === "publish") return `Open the document "${d.title ?? "your document"}" at ${pageLink(d.slug)} to anyone with the link.${flagLine}`;
  if (d.kind === "page" && action === "publish") {
    const { values } = await readBound(businessId, await bindingsOf(businessId, d.id));
    const lines = linesWithFigures(d.content, values);
    return `Publish the page "${d.title ?? "your page"}" at ${pageLink(d.slug)}, where anyone can open it.${lines.length ? `\nOn it now: ${lines.join("; ")}.` : ""}${flagLine}`;
  }
  if (d.kind === "email" && action === "send") {
    const to = await recipientsOf(businessId, d.id);
    const named = to.map((r) => (r.name ? `${r.name} (${r.email})` : String(r.email)));
    // Said as he reads it: each person's first name stands where the words greet them.
    return `Send this email to ${named.join(", ")}.\nSubject: ${d.title ?? ""}\n${d.content.split("{customer_name}").join("(their first name)").split("[REVIEW_LINK]").join("(the link to your review page)")}${flagLine}`;
  }
  if (d.kind === "post" && action === "post") {
    const { platformName } = await import("./entities/horizontal/pageViews");
    return `Post this on ${platformName(d.platform)}${d.imageUrl ? ", with its picture" : ""}: "${d.content}"${flagLine}`;
  }
  return `${d.title ?? `Your ${d.kind}`} to be ${ACTION_WORDS[action] ?? action}.${flagLine}`;
}


/**
 * RUN THE ACTION, ON HIS YES (the act capability's run, approved): checked again as at the hold (a newer version since, a
 * page published since), run, and logged. Returns what was done in his words, or why nothing was.
 */
export async function runDraftAction(businessId: number, draftId: number, action: string, ctx: { heldTaskId?: number; said?: string }): Promise<{ text: string } | { refused: string }> {
  const out = await runDraftActionOnce(businessId, draftId, action, ctx);
  // HIS YES TO THE DRAFT IS HIS YES TO THE ENTRIES IT QUOTES (the owner's knowledge feed, 10-22): once it went, each internal entry it
  // used is approved for public use, with who and when.
  if ("text" in out) {
    const { approveQuoted } = await import("./knowledge");
    const n = await approveQuoted(businessId, draftId, loginColumn());
    if (n) return { text: `${out.text} ${n === 1 ? "What you told me that it uses is" : `The ${n} things you told me that it uses are`} now approved for public use.` };
  }
  return out;
}

async function runDraftActionOnce(businessId: number, draftId: number, action: string, ctx: { heldTaskId?: number; said?: string }): Promise<{ text: string } | { refused: string }> {
  const why = await actRefusal(businessId, draftId, action);
  if (why) return { refused: why.split("Nothing is held").join("Nothing was done") };
  const d = (await draftOf(businessId, draftId)) as DraftRow;
  const approvedAt = new Date();
  const approvedBy = loginColumn();
  if ((d.kind === "page" || d.kind === "document") && action === "publish") {
    const link = pageLink(d.slug);
    try {
      await markDraft(businessId, d.id, { status: "done", publishedAt: approvedAt.toISOString() }, ctx.said ?? "");
    } catch (e) {
      const failed = (e as Error)?.message?.split("\n")[0] ?? String(e);
      await logDraftAction(businessId, { draftId: d.id, action, heldTaskId: ctx.heldTaskId ?? null, approvedBy, approvedAt, wentOut: link, outcome: "failed", result: failed });
      return { refused: `The page could not be published: ${failed}. It is still a draft.` };
    }
    await logDraftAction(businessId, { draftId: d.id, action, heldTaskId: ctx.heldTaskId ?? null, approvedBy, approvedAt, wentOut: link, outcome: "done", result: `published at ${link}` });
    return { text: `Published. "${d.title ?? "Your page"}" is live at ${link}.` };
  }
  if (d.kind === "post" && action === "post") {
    // The post goes through the one posting path every post goes through (socialPublish.ts execPostSocial): it is made a post of
    // his account's list, then queued for the connected account, or said not connected.
    const { makePost } = await import("./posts");
    const { execPostSocial } = await import("./socialPublish");
    const { getBusinessById } = await import("./db");
    const wentOut = `${d.platform}: ${d.content}${d.imageUrl ? `\n[picture] ${d.imageUrl}` : ""}`;
    let result: string;
    let went = false;
    try {
      const post = await makePost(businessId, { platform: d.platform as never, content: d.content, imageUrl: d.imageUrl, imagePending: false, status: "draft", requestedBy: `draft #${d.id}`, draftId: d.id }, { op: "from_draft" });
      const biz = await getBusinessById(businessId);
      result = await execPostSocial(biz as never, approvedBy ?? 0, { postId: post.id });
      // What the post's own row says now, typed, never the sender's words: posted, or queued for its time, is done.
      const { getSocialPostsByBusiness } = await import("./db");
      const now = (await getSocialPostsByBusiness(businessId)).find((p) => p.id === post.id);
      went = now?.status === "posted" || now?.status === "queued" || now?.status === "approved";
    } catch (e) {
      const failed = (e as Error)?.message?.split("\n")[0] ?? String(e);
      await logDraftAction(businessId, { draftId: d.id, action, heldTaskId: ctx.heldTaskId ?? null, approvedBy, approvedAt, wentOut, outcome: "failed", result: failed });
      return { refused: `The post could not be posted: ${failed}. It is still a draft.` };
    }
    if (went) await markDraft(businessId, d.id, { status: "done" }, ctx.said ?? "");
    await logDraftAction(businessId, { draftId: d.id, action, heldTaskId: ctx.heldTaskId ?? null, approvedBy, approvedAt, wentOut, outcome: went ? "done" : "failed", result });
    return { text: result };
  }
  if (d.kind === "email" && action === "send") return sendEmailDraft(businessId, d, { heldTaskId: ctx.heldTaskId, said: ctx.said, approvedBy, approvedAt });
  return { refused: `Nothing was done: a ${d.kind} cannot be ${ACTION_WORDS[action] ?? action} from here yet.` };
}

/**
 * AN EMAIL DRAFT SENT, ON HIS YES, THROUGH THE ONE SEND DOOR EVERY EMAIL TO HIS CONTACTS GOES BY (sendDoor.ts: his yes typed, the
 * opted-out left out, the duplicate check): a message to one person as one email; a message to several, or a campaign, as a campaign
 * (campaignSend.ts: opens tracked, its recipients kept); a review ask with his review page's link for each, each ask kept as a review
 * request. A document it carries is opened as it goes (the trade's releaseOnSend). Logged on draftActions.
 */
async function sendEmailDraft(businessId: number, d: DraftRow, ctx: { heldTaskId?: number; said?: string; approvedBy: number | null; approvedAt: Date }): Promise<{ text: string } | { refused: string }> {
  const { getBusinessById } = await import("./db");
  const biz = (await getBusinessById(businessId)) as { id: number; name: string; email?: string | null } & Record<string, unknown>;
  const to = await recipientsOf(businessId, d.id);
  const subject = String(d.title ?? "").trim();
  const wentOut = `To: ${to.map((r) => `${r.name ?? ""} <${r.email}>`).join(", ")}\nSubject: ${subject}\n${d.content}`;
  const log = (outcome: "done" | "failed", result: string) => logDraftAction(businessId, { draftId: d.id, action: "send", heldTaskId: ctx.heldTaskId ?? null, approvedBy: ctx.approvedBy, approvedAt: ctx.approvedAt, wentOut, outcome, result });
  if (ctx.heldTaskId == null && ctx.approvedBy == null) return { refused: "Nothing was sent: it goes only on his yes." };
  const approval = ctx.heldTaskId != null ? { by: "held_yes" as const, stepId: ctx.heldTaskId } : { by: "pressed" as const, userId: ctx.approvedBy as number };
  // THE DOCUMENTS IT CARRIES, AT HIS YES TOO (check-blank-sends), BY THE ONE CHECK BOTH SEND PATHS TAKE (documentSendChecks.ts, 2.6,
  // DECISIONS 1af): out of date, nothing goes; to his own client with a blank empty, stamped DRAFT; else opened for them and sent as shown,
  // each blank printed as a line; each as its PDF.
  const carriedOut = await (await import("./documentSendChecks")).carriedAtYes(businessId, await carriedIds(businessId, d.id), to.map((r) => r.contactId), ctx.approvedBy ?? 0); // rule4-ok: the approving login id from the request context
  if ("why" in carriedOut) { await log("failed", carriedOut.failed); return { refused: `Nothing was sent: ${carriedOut.why}` }; }
  const { attachments } = carriedOut;
  const { personalizeEmail } = await import("./mail");
  const recipients = to.map((r) => ({ to: String(r.email), name: r.name, contactId: r.contactId }));
  const replyTo = String(biz.email ?? "").trim() || undefined;
  const purpose = d.purpose; // Rule 4: a purpose not on file is not taken as "message"; it matches no named purpose
  let sent = 0;
  let said: string;
  if (purpose === "review_ask") {
    const { reviewPageUrl } = await import("./reviewLinks");
    const { sendToContacts } = await import("./sendDoor");
    const link = reviewPageUrl(businessId, d.reviewSite);
    const r = await sendToContacts(biz as never, { approval, channel: "email", to: recipients, compose: { subject, text: (x) => personalizeEmail(d.content, x.name).split("[REVIEW_LINK]").join(link) }, ...(replyTo ? { replyTo } : {}) });
    if (r.refused || r.notConfigured) { const why = r.refused ?? "email cannot be sent just now, for a reason on our side"; await log("failed", why); return { refused: `Nothing was sent: ${why}.` }; }
    // Each ask that went, kept as a review request (its velocity and follow-ups read them), through the request's store.
    const { REVIEW_REQUEST_STORE } = await import("./entities/horizontal/reviewStores");
    for (const t of r.tries) {
      if (t.skipped || t.contactId == null) continue;
      const who = to.find((x) => x.contactId === t.contactId);
      await REVIEW_REQUEST_STORE.create(businessId, { contactId: t.contactId, ...(who?.name ? { name: who.name } : {}), email: t.to, ...(d.reviewSite ? { platform: d.reviewSite } : {}), reviewUrl: link, status: t.success ? "sent" : "failed" }, { op: "ask", ...(t.messageId ? { columns: { sendgridMessageId: t.messageId } } : {}) });
    }
    sent = r.sent;
    said = `Sent ${r.sent} review ask${r.sent === 1 ? "" : "s"}${r.failed ? `; ${r.failed} could not go` : ""}${r.leftOut ? `; ${r.leftOut} left out (they asked for no email)` : ""}.`;
  } else if (!attachments.length && (purpose === "campaign" || recipients.length > 1)) {
    const { sendCampaign } = await import("./campaignSend");
    const r = await sendCampaign(biz as never, { campaign: { make: { name: subject, channel: "email", words: d.content } }, approval, channel: "email", to: recipients, compose: { subject, text: (x) => personalizeEmail(d.content, x.name) } });
    if (r.refused || r.notConfigured) { const why = r.refused ?? "email cannot be sent just now, for a reason on our side"; await log("failed", why); return { refused: `Nothing was sent: ${why}.` }; }
    sent = r.sent;
    said = `Sent to ${r.sent} of ${recipients.length}${r.failed ? `; ${r.failed} could not go` : ""}${r.leftOut ? `; ${r.leftOut} left out (they asked for no email)` : ""}.`;
  } else {
    const { sendToContacts } = await import("./sendDoor");
    const r = await sendToContacts(biz as never, { approval, channel: "email", to: recipients, compose: { subject, text: (x) => personalizeEmail(d.content, x.name), ...(attachments.length ? { attachments } : {}) }, ...(replyTo ? { replyTo } : {}) });
    if (r.refused || r.notConfigured) { const why = r.refused ?? "email cannot be sent just now, for a reason on our side"; await log("failed", why); return { refused: `Nothing was sent: ${why}.` }; }
    const t = r.tries[0];
    sent = r.sent;
    said = t?.success ? `Sent to ${to[0].name ? `${to[0].name} (${to[0].email})` : to[0].email}: "${subject}".${replyTo ? ` Replies go to ${replyTo}.` : ""}` : `It could not go to ${to[0].email}: ${t?.error ?? "the mail service refused it"}.`;
  }
  if (sent > 0) await markDraft(businessId, d.id, { status: "done" }, ctx.said ?? "");
  await log(sent > 0 ? "done" : "failed", said);
  return sent > 0 ? { text: said } : { refused: said };
}

