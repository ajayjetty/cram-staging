/**
 * What left the building. One reading across everything that sends.
 *
 * "What have I sent and what haven't I?" had no single answer: campaign sends live in
 * one table with their opens, review requests in another, texts and emails from the
 * crew in the send ledger, and the drafts waiting for a yes inside a trade's own
 * records. Each answered its own question and none answered the owner's. This reads
 * them all and hands back one list, newest first, each row saying what it was, who it
 * reached, and whether it is held, sent, opened or failed.
 *
 * Opens are known where the provider reports them (campaign emails, through the Resend
 * webhook). Everywhere else "sent" is the most that can be said, and the reply says so
 * rather than implying a text was read.
 *
 * Horizontal: every business sends. A trade's held drafts come through its module's
 * `heldSends` hook, so this file never reaches into a vertical.
 */
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { inList } from "./inList";
import { aiTasks, campaignSends, campaigns, customers, reviewRequests, reviewResponses, reviews, sentMessages } from "../drizzle/schema";
import { getDb } from "./db";
import { CAMPAIGN } from "./entities/horizontal/campaign";
import { CONTACT } from "./entities/horizontal/contact";
import { REVIEW, REVIEW_REPLY, REVIEW_REQUEST } from "./entities/horizontal/reviews";
import { rowsOf } from "./entities/store";
import { heldGoes, heldStepOf, heldTitle, withCampaignSubjects } from "./heldSteps";
import { heldSendsFor } from "./verticalModule";
import { namePossessive } from "../shared/possessive";

export type SentKind = "campaign" | "review request" | "review reply" | "text" | "email" | "held";
export type SentState = "held" | "sent" | "opened" | "failed";
export type SentRow = {
  id: string;
  kind: SentKind;
  /** What it was, in the owner's words: the campaign's title, "Review request (Google)", the draft's title. */
  what: string;
  to: { name: string; detail?: string };
  state: SentState;
  at: Date;
  note?: string;
  /** A step held for his yes (not a draft of another kind): shown the same plain way as its card on Today. */
  heldStep?: boolean;
  /** What a held step needs before it can go (its typed toProblem: no address yet); shown in Approve's place. */
  needs?: string;
};

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * `notRead`: called once for each of this log's own reads that fails, with what it was (the desk, 10-10). Each read
 * here is softened so one failed read does not lose the others; a caller that states "nothing is waiting" or
 * "nothing went out" from this log passes `notRead` and says so instead when a read failed. A working read
 * returns exactly what it did, and a caller that passes nothing gets exactly what it got.
 */
export async function sentLog(businessId: number, opts: { sinceDays?: number | null; notRead?: (what: string) => void } = {}): Promise<SentRow[]> {
  const db = await getDb();
  if (!db) { opts.notRead?.("the database"); return []; }
  const lost = (what: string) => (e: unknown): never[] => { console.error(`[sent log] biz=${businessId}: ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); opts.notRead?.(what); return []; };
  const since = opts.sinceDays ? new Date(Date.now() - opts.sinceDays * 86_400_000) : null;
  const out: SentRow[] = [];

  // Campaign emails, with what the provider reported back.
  // Each send's campaign and contact read through their contracts, by the ids the sends carry.
  const sends = await db.select().from(campaignSends)
    .where(since ? and(eq(campaignSends.businessId, businessId), gte(campaignSends.sentAt, since)) : eq(campaignSends.businessId, businessId))
    .orderBy(desc(campaignSends.sentAt))
    .catch(lost("campaign emails"));
  const campaignIds = Array.from(new Set(sends.map((r) => r.campaignId)));
  const contactIds = Array.from(new Set(sends.map((r) => r.customerId).filter((id): id is number => id != null)));
  const [campaignRows, contactRows] = await Promise.all([
    campaignIds.length ? rowsOf<typeof campaigns.$inferSelect>(CAMPAIGN, businessId, {}, { where: [inList(campaigns.id, campaignIds)] }).catch(lost("campaign emails")) : [],
    contactIds.length ? rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [inList(customers.id, contactIds)] }).catch(lost("campaign emails")) : [],
  ]);
  const titleOf = new Map(campaignRows.map((c) => [c.id, c.title] as const));
  const nameOf = new Map(contactRows.map((c) => [c.id, c.name] as const));
  const cs = sends.map((r) => ({ ...r, title: titleOf.get(r.campaignId) ?? null, name: (r.customerId != null ? nameOf.get(r.customerId) : null) ?? null }));
  const seen = new Set<string>();
  for (const r of cs) {
    seen.add(`${r.email.toLowerCase()}|${dayKey(r.sentAt)}`);
    out.push({
      id: `campaign-${r.id}`, kind: "campaign", what: r.title ?? "Campaign",
      to: { name: r.name ?? r.email, detail: r.name ? r.email : undefined },
      state: r.status === "failed" || r.bouncedAt ? "failed" : r.openedAt ? "opened" : "sent",
      at: r.sentAt,
      note: r.bouncedAt ? "bounced" : r.openedAt ? `opened ${r.openCount === 1 ? "once" : `${r.openCount} times`}` : undefined,
    });
  }

  // Review requests.
  const rr = await rowsOf<typeof reviewRequests.$inferSelect>(REVIEW_REQUEST, businessId, since ? { sentAtMin: since.toISOString() } : {})
    .catch(lost("review requests"));
  for (const r of rr) {
    seen.add(`${r.customerEmail.toLowerCase()}|${dayKey(r.sentAt)}`);
    const status = String(r.status);
    out.push({
      id: `review-${r.id}`, kind: "review request", what: `Review request (${r.platform ?? "site not on file"})`,
      // rule4-ok: the same person's own email shown when their name is not on file
      to: { name: r.customerName ?? r.customerEmail, detail: r.customerName ? r.customerEmail : undefined },
      state: status === "failed" || status === "bounced" ? "failed" : status === "opened" || status === "clicked" || status === "reviewed" ? "opened" : "sent",
      at: r.sentAt,
      note: status !== "sent" ? status : undefined,
    });
  }

  // A claim older than this with no outcome is a try that never heard back.
  const unanswered = (r: { status: string; createdAt: Date | string | null }): boolean =>
    r.status === "claimed" && !!r.createdAt && Date.now() - new Date(r.createdAt).getTime() > 5 * 60_000;
  // Texts and emails the crew sent through the ledger: reminders, dispatches, links.
  // The ledger keeps the recipient coarse and no body, so a row here says only that
  // something went to this address then. A row already counted above (a review request
  // that also passed through the ledger) is skipped by recipient and day.
  const sm = await db.select().from(sentMessages)
    .where(since ? and(eq(sentMessages.businessId, businessId), gte(sentMessages.createdAt, since)) : eq(sentMessages.businessId, businessId))
    .orderBy(desc(sentMessages.createdAt))
    .catch(lost("texts and emails sent"));
  for (const r of sm) {
    const to = (r.recipient ?? "").trim();
    if (to && seen.has(`${to.toLowerCase()}|${dayKey(r.createdAt)}`)) continue;
    out.push({
      id: `ledger-${r.id}`, kind: r.channel === "sms" ? "text" : "email",
      what: r.channel === "sms" ? "Text" : "Email",
      to: { name: to || "unknown" },
      // "refused": the provider answered and did not take it (Bug 166). A row still "claimed"
      // after a few minutes is a try that never heard back: it is not shown as sent.
      state: r.status === "failed" || r.status === "refused" || unanswered(r) ? "failed" : "sent",
      at: r.createdAt,
      note: r.status === "refused" ? "refused by the provider" : unanswered(r) ? "no answer from the provider; it may have gone" : r.status === "claimed" ? "in flight" : undefined,
    });
  }

  // Review replies: drafted ones wait for a yes beside the held emails; posted ones went.
  // Each reply with its review, both read through their contracts.
  const replies = await rowsOf<typeof reviewResponses.$inferSelect>(REVIEW_REPLY, businessId).catch(lost("review replies"));
  const reviewIds = Array.from(new Set(replies.map((r) => r.reviewId)));
  const reviewRows = reviewIds.length
    ? await rowsOf<typeof reviews.$inferSelect>(REVIEW, businessId, {}, { where: [inList(reviews.id, reviewIds)] }).catch(lost("review replies"))
    : [];
  const reviewOf = new Map(reviewRows.map((r) => [r.id, r] as const));
  const rr2 = replies.map((r) => {
    const review = reviewOf.get(r.reviewId);
    return {
      id: r.id, status: r.status, draft: r.draftContent, createdAt: r.createdAt, updatedAt: r.updatedAt, postedAt: r.postedAt, approvedAt: r.approvedAt,
      reviewer: review?.reviewerName ?? null, rating: review?.rating ?? null, platform: review?.platform ?? null,
    };
  });
  // A reply marked posted with no day of his yes was marked by the old path (deleted 10-17) without going to Google: it is
  // said as approved (shared/reviewWords.ts replyStateSaid). Every reply Google took since carries the day of his yes.
  for (const r of rr2) {
    const status = String(r.status);
    if (status === "rejected") continue;
    const at = r.postedAt ?? r.updatedAt ?? r.createdAt;
    if (since && status !== "draft" && at < since) continue;
    const what = `Reply to ${namePossessive(r.reviewer ?? "a customer")} ${r.rating != null ? `${r.rating}-star review` : "review (rating not on file)" /* Rule 4 */}`;
    const preview = r.draft;
    if (status === "draft") {
      out.push({ id: `reply-${r.id}`, kind: "review reply", what, to: { name: r.reviewer ?? "a customer", detail: String(r.platform ?? "google") }, state: "held", at: r.createdAt, note: preview });
    } else {
      out.push({ id: `reply-${r.id}`, kind: "review reply", what, to: { name: r.reviewer ?? "a customer", detail: String(r.platform ?? "google") }, state: "sent", at, note: status === "posted" && r.approvedAt ? "posted on Google" : "approved; paste it on Google" });
    }
  }

  // Steps the chat held for his yes, and drafted Google listing posts waiting for his approval
  // (Bug 350): "what is waiting on me to approve" said nothing was held while they waited.
  const waiting = await db.select({ id: aiTasks.id, status: aiTasks.status, title: aiTasks.title, description: aiTasks.description, payload: aiTasks.payload, createdAt: aiTasks.createdAt })
    // Only the two statuses this reads, every row of them (bug 5): it read the newest 200 tasks of ANY status, so on a
    // busy account a step held before the newest 200 tasks was on no list at all.
    .from(aiTasks).where(and(eq(aiTasks.businessId, businessId), inArray(aiTasks.status, ["awaiting_approval", "pending"]))).orderBy(desc(aiTasks.id)).catch(lost("steps held for his yes"));
  // A held campaign's card carries its subject, read from the campaign when the card is made (heldSteps.ts).
  const heldOf = new Map<number, NonNullable<ReturnType<typeof heldStepOf>>>();
  for (const t of waiting) { const s = String(t.status) === "awaiting_approval" ? heldStepOf(t.payload) : null; if (s) heldOf.set(t.id, s); }
  const namedSteps = await withCampaignSubjects(businessId, Array.from(heldOf.values()));
  Array.from(heldOf.keys()).forEach((id, i) => heldOf.set(id, namedSteps[i]));
  for (const t of waiting) {
    const step = heldOf.get(t.id) ?? null;
    const post = String(t.status) === "pending" && (t.payload as { gbpPost?: boolean } | null)?.gbpPost === true;
    if (!step && !post) continue;
    // A held step's words are the plain ones its card on Today has (heldSteps.ts heldGoes), never its arguments.
    const note = (step ? heldGoes(step) : t.description ?? "").trim();
    out.push({
      id: `waiting-${t.id}`, kind: "held", what: step ? heldTitle(step.tool, step.args, step.said, step.fromFile) : t.title,
      to: { name: post ? "your Google listing" : "the people it names" }, state: "held", at: new Date(t.createdAt as unknown as string),
      // Whole: a cut dropped "Attached: <file>" off a long held email (rule 1, the build lane 10-15).
      ...(note ? { note } : {}),
      ...(step ? { heldStep: true } : {}),
      ...(step && String((step.args as { toProblem?: unknown }).toProblem ?? "").trim() ? { needs: String((step.args as { toProblem?: unknown }).toProblem).trim() } : {}),
    });
  }

  // What is waiting for a yes, from the trade's own records.
  const held = await heldSendsFor(businessId, () => opts.notRead?.("messages held for his yes"));
  for (const h of held) out.push({ id: `held-${h.id}`, kind: "held", what: h.what, to: h.to, state: "held", at: h.at, note: h.note });

  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}
