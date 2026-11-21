/**
 * The gaps EVERY business has, whatever trade it is in.
 *
 * Horizontal is the front of the house: getting customers, growing customers, managing
 * customer communications. It belongs to every business always, so these four signals are
 * read for a brokerage and a plumber alike and neither one gets a special case:
 *
 *   campaigns     , drafted and never sent
 *   review velocity- how long since a review was asked for
 *   tasks         , past the date the owner themselves set
 *   open enquiries, somebody got in touch and never made it into the contact book
 *
 * SPLIT IN TWO ON PURPOSE. `readHorizontalSignals` does the SQL and nothing else;
 * `horizontalGaps` turns rows into gaps and touches no database. That is what makes the
 * numbers testable: a test hands it rows and fails if the sentence says a different
 * figure than the rows support. A finder that reads and reasons in one function can only
 * be checked against a live account, which is how a wrong number survives.
 *
 * NOTHING HERE INVENTS WORK. Every threshold below is a stated, defensible number of days
 * with the reason written next to it, and a business with no customers is not nagged
 * about campaigns it has nobody to send.
 */
import { gte, isNotNull, lt } from "drizzle-orm";
import { inList } from "./inList";
import { campaigns, customers, leads, reviewRequests, reviewResponses, reviews, tasks } from "../drizzle/schema";
import { getDb } from "./db";
import { CAMPAIGN } from "./entities/horizontal/campaign";
import { CONTACT } from "./entities/horizontal/contact";
import { ENQUIRY } from "./entities/horizontal/enquiries";
import { REVIEW, REVIEW_REPLY, REVIEW_REQUEST } from "./entities/horizontal/reviews";
import { TASK } from "./entities/horizontal/task";
import { rowsOf } from "./entities/store";

type Campaign = typeof campaigns.$inferSelect;
import { wallClockToUtc, shownZone } from "./timezone";
import { assertCounted, daysBetween, type Gap } from "./gaps";
import { forClaude } from "./whichOne";
import { namePossessive } from "../shared/possessive";
import { sameValue } from "../shared/sameValue";

/**
 * How long a channel may stay quiet before it is worth mentioning.
 *
 * Both are deliberately long. A gap that fires every fortnight is a subscription to being
 * told off, and the owner stops reading the whole list because of it.
 */
export const QUIET_DAYS = {
  /** Asking for reviews is a monthly rhythm in every trade we have seen. */
  reviewRequests: 35,
};

/** How far back an enquiry still counts as live work rather than history. */
export const ENQUIRY_WINDOW_DAYS = 14;

/** Exactly the rows the gaps are computed from. Nothing derived, nothing summarised. */
export type HorizontalSignals = {
  /** Campaigns written and never sent. Named, because the owner picks one. */
  draftedCampaigns: Array<{ id: number; title: string }>;
  /** Replies to reviews, written and never approved. */
  draftedReviewReplies: number;
  /** Whose review the newest of those replies is to (Improvement 129: the button names it). */
  newestReplyFor?: string | null;
  /** When the most recent review request went out. Null means not once, ever. */
  lastReviewRequestAtMs: number | null;
  /** Review asks held and waiting for his yes under Waiting for you (Flow 6, 10-15). Absent: not read. */
  reviewAsksWaiting?: number;
  /** When the most recent campaign went out. Null means not once, ever. */
  lastCampaignSentAtMs: number | null;
  /** Still open, and the date the owner set has passed. */
  /** `lateDays`: for a reminder about a day, the whole days since that day ended on his calendar (daysApart); a task with a time he set has none and is counted from that time. */
  overdueTasks: Array<{ id: number; title: string; dueAtMs: number; lateDays?: number }>;
  /** Still open, with a time he set later today (the test lane's T7 40, 10-13: a call due at 10:00 today was not seen at 9). */
  dueLaterToday?: Array<{ id: number; title: string; dueAtMs: number }>;
  /** His time zone, for the times said. */
  zone?: string;
  /** Reminders already showing for a day that has not come yet (the task's aboutDay): said as coming up, never as past due. */
  comingTasks?: Array<{ id: number; title: string; /** The day it is about, YYYY-MM-DD. */ on: string; /** Whole days from today to that day on his calendar; 0 is today. */ inDays: number }>;
  /** Somebody enquired inside the window and is not in the contact book. */
  strandedEnquiries: Array<{ id: number; who: string; atMs: number }>;
  /** How many contacts exist at all. Nothing about reaching customers is a gap without them. */
  customerCount: number;
  /** The contacts on the list a review request can reach (an email, not opted out), by id: for whoever narrows them to the ones a trade asks. */
  contactIds?: number[];
  /**
   * How many of the contacts this business's trade asks for a review (Bug 229). Absent: the
   * trade has no rule and every contact may be asked.
   */
  reviewable?: number;
  /** Reviews received in the last 60 days with no reply drafted (Improvement 128), newest first. */
  unrepliedReviews?: Array<{ reviewer: string | null; rating: number | null }>;
  /** A website draft waiting to be published (Improvement 128). */
  websiteWaiting?: boolean;
  /** Outreach drafted and not sent (Improvement 128). */
  /** Each drafted outreach by its id and what it is for (the kind of company and the place, from its record). */
  draftedOutreach?: Array<{ id: number; about: string }>;
  /** Customers who texted back and have not been answered (Improvement 128). */
  textsWaiting?: string[];
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * Rows in, gaps out. No clock of its own, no database, no I/O: `nowMs` is passed so the
 * same rows produce the same gaps in a test as they do at half past four on a Friday.
 */
export function horizontalGaps(s: HorizontalSignals, nowMs: number): Gap[] {
  const out: Gap[] = [];

  // ── Blocked on the owner ────────────────────────────────────────────────────
  // Each of these is finished work that cannot move without a yes. That is the
  // definition of blocked and the reason they outrank everything below.

  if (s.draftedCampaigns.length) {
    const n = s.draftedCampaigns.length;
    out.push({
      key: "campaign_drafted_not_sent",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "campaign is", "campaigns are")} written and ${plural(n, "has", "have")} never gone out:`,
      names: s.draftedCampaigns.map((c) => c.title),
      next: { tool: "send_campaign", say: forClaude(`send_campaign with campaignId ${s.draftedCampaigns[0].id} shows him who it goes to before anything is sent.`), press: `Send the campaign "${s.draftedCampaigns[0].title}"`.slice(0, 180), label: "Send the campaign" },
    });
  }

  if (s.draftedReviewReplies > 0) {
    const n = s.draftedReviewReplies;
    out.push({
      key: "review_reply_awaiting_approval",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "reply to a review is", "replies to reviews are")} drafted and waiting for your approval.`,
      // The reviewer's name belongs to the reviewer, not on a summary line. The count is
      // the gap; the approval screen is where the words are read.
      names: [],
      next: { tool: "approve_review_response", say: forClaude("approve_review_response with no responseId lists the drafted replies by #id; with responseId it posts that one."), press: s.newestReplyFor ? `Post the reply to ${namePossessive(s.newestReplyFor)} review` : "Post the review replies", label: "Post review replies" },
    });
  }

  // ── Waiting on him, from the records (Improvement 128): each with its own button. ──
  if (s.draftedOutreach?.length) {
    const n = s.draftedOutreach.length;
    const first = s.draftedOutreach[0];
    out.push({
      key: "outreach_drafted_not_sent", priority: "blocked", count: n,
      said: `${n} ${plural(n, "outreach is", "outreaches are")} written and not sent:`,
      names: s.draftedOutreach.map((o) => o.about),
      next: { tool: "send_outreach", say: forClaude(`send_outreach with outreachId ${first.id} holds it for his yes.`), press: `Send the outreach to ${first.about}`, label: "Send the outreach" },
    });
  }
  if (s.websiteWaiting) {
    out.push({
      key: "website_draft_waiting", priority: "blocked", count: 1,
      said: "Your website has changes in a draft that are not live yet.",
      names: [],
      next: { tool: "publish_content", say: forClaude("publish_content with kind website puts the draft live on his yes."), press: "Publish my website", label: "Publish the website" },
    });
  }
  if (s.textsWaiting?.length) {
    const n = s.textsWaiting.length;
    out.push({
      key: "customer_text_waiting", priority: "blocked", count: n,
      said: `${n} ${plural(n, "customer has", "customers have")} texted back and ${plural(n, "is", "are")} waiting for an answer:`,
      names: s.textsWaiting,
      next: { tool: "text_customer", say: forClaude("text_customer with contactId (or to, the whole name exactly as on file) and his message holds the text for his yes; the words are his."), press: `Text ${s.textsWaiting[0]} back`, label: "Answer the text" },
    });
  }
  if (s.unrepliedReviews?.length) {
    const n = s.unrepliedReviews.length;
    const first = s.unrepliedReviews[0];
    const whose = first.reviewer ? `${namePossessive(first.reviewer)} review` : "the newest review";
    out.push({
      key: "review_no_reply", priority: "aging", count: n,
      said: `${n} ${plural(n, "review has", "reviews have")} no reply yet.`,
      names: [],
      next: { tool: "draft_review_response", say: forClaude(`draft_review_response${first.reviewer ? ` with reviewerName "${first.reviewer}"` : ""} drafts a reply for his approval; nothing is posted.`), press: `Draft a reply to ${whose}`, label: "Reply to the review" },
    });
  }

  if (s.strandedEnquiries.length) {
    const n = s.strandedEnquiries.length;
    out.push({
      key: "enquiry_not_in_contacts",
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "enquiry", "enquiries")} from the last ${ENQUIRY_WINDOW_DAYS} days ${plural(n, "is", "are")} not in your contacts yet:`,
      names: s.strandedEnquiries.map((e) => e.who),
      next: { tool: "missed_inquiry_digest", say: forClaude("missed_inquiry_digest reads each one with what it wanted."), press: "What did I miss?", label: "What I missed" },
    });
  }

  // ── Past due ────────────────────────────────────────────────────────────────

  if (s.overdueTasks.length) {
    const n = s.overdueTasks.length;
    // The oldest one carries the sentence, because "two days late" and "eleven weeks
    // late" are different problems and an average of the two describes neither.
    const late = Math.max(...s.overdueTasks.map((t) => t.lateDays ?? daysBetween(t.dueAtMs, nowMs)));
    out.push({
      key: "task_past_due",
      priority: "overdue",
      count: n,
      // LATE BY HOURS IS SAID AS THAT, WITH ITS TIME (the test lane's night run on stable-2026-10-13-69, T7 Q40: "past the date
      // you set, the oldest by 0 days" for a call set for 10:00 AM that day, and its time never said).
      said: late === 0
        ? `${n} ${plural(n, "task is", "tasks are")} past the time you set today:`
        : `${n} ${plural(n, "task is", "tasks are")} past the date you set, the oldest by ${late} ${plural(late, "day", "days")}:`,
      names: s.overdueTasks.map((t) => (late === 0 ? `${t.title} (${new Date(t.dueAtMs).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...shownZone(s.zone) })})` : t.title)),
      // Nothing can finish somebody's task for them, and pretending otherwise would be
      // the kind of button that does not do what it says. The move is named instead.
      next: { tool: null, say: "They are in your task list." },
    });
  }

  // DUE LATER TODAY, AT THE TIME HE SET: not late, and not left out (the test lane's T7 40, 10-13).
  if (s.dueLaterToday?.length) {
    const n = s.dueLaterToday.length;
    out.push({
      key: "task_due_today",
      // Under "Waiting on you": his to do today, not late and not gone quiet.
      priority: "blocked",
      count: n,
      said: `${n} ${plural(n, "task is", "tasks are")} due later today:`,
      names: s.dueLaterToday.map((t) => `${t.title} (${new Date(t.dueAtMs).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...shownZone(s.zone) })})`),
      next: { tool: null, say: "They are in your task list." },
    });
  }

  // A REMINDER THAT IS SHOWING FOR A DAY STILL TO COME IS NOT LATE (the realtor's briefing, 10-09: a rent date of
  // November 1 was reported "overdue by 3 days", because the day its reminder began to show was read as a deadline).
  if (s.comingTasks?.length) {
    const n = s.comingTasks.length;
    // DAYS ARE COUNTED ON HIS OWN CALENDAR (the test lane's date table, 10-09: on October 9 in his evening a day of
    // November 1 was said as "in 21 days"; it is 23. The day was read as midnight UTC and the count rounded down,
    // 2 short in his evening and 1 by day.) Whole days between two calendar days in his time zone, worked out
    // where the rows are read.
    const inDays = Math.min(...s.comingTasks.map((t) => t.inDays));
    out.push({
      key: "dated_reminder_coming",
      priority: "aging",
      count: n,
      said: `${n} dated ${plural(n, "reminder is", "reminders are")} showing for a day still to come, the nearest ${inDays === 0 ? "today" : `in ${inDays} ${plural(inDays, "day", "days")}`}; nothing on ${plural(n, "it", "them")} is late:`,
      names: s.comingTasks.map((t) => t.title),
      next: { tool: null, say: "They are in your task list." },
    });
  }

  // ── Gone quiet ──────────────────────────────────────────────────────────────
  // Only for a business that has somebody to reach. An account with no contacts is not
  // behind on anything; it has not started, and saying otherwise is inventing work.

  // WHO CAN BE ASKED FOR A REVIEW IS THE TRADE'S TO SAY (Bug 229). On a brokerage the count was
  // every contact: "you have 1 contact on file", and the one contact was a tenant behind on rent.
  // With a trade's rule only its own clients are counted, and with none of them there is no gap.
  const askable = s.reviewable ?? s.customerCount;
  if (s.customerCount > 0 && askable > 0) {
    const quietReviews = s.lastReviewRequestAtMs === null ? null : daysBetween(s.lastReviewRequestAtMs, nowMs);
    const have = s.reviewable === undefined
      ? `${askable} ${plural(askable, "contact", "contacts")} on file`
      : `${askable} ${plural(askable, "contact", "contacts")} you can ask`;
    // A HELD ASK IS WAITING, AND SAID SO (the test lane's Flow 6, 10-15: "No review has ever been asked for" sat beside
    // two held asks): his yes is what is missing, not an ask.
    const waiting = s.reviewAsksWaiting ?? 0;
    if (waiting > 0 && (quietReviews === null || quietReviews >= QUIET_DAYS.reviewRequests)) {
      out.push({
        key: "review_requests_quiet",
        priority: "blocked",
        count: waiting,
        said: `${waiting === 1 ? "A review ask is" : `${waiting} review asks are`} waiting for your yes${quietReviews === null ? "; none has been sent yet" : `; the last one went out ${quietReviews} days ago`}.`,
        names: [],
        next: { tool: null, say: `${waiting === 1 ? "It is" : "They are"} under Waiting for you.` },
      });
    } else if (quietReviews === null || quietReviews >= QUIET_DAYS.reviewRequests) {
      out.push({
        key: "review_requests_quiet",
        priority: "aging",
        count: askable,
        said: quietReviews === null
          ? `No review has ever been asked for, and you have ${have}.`
          : `No review has been asked for in ${quietReviews} days. You have ${have}.`,
        names: [],
        // say-ok: review_requests_quiet, left as it is by the owner's word
        next: { tool: "send_review_requests", say: `Say "send review requests" and I will show you the list before anything goes.`, press: "Send review requests", label: "Ask for reviews" },
      });
    }
  }

  // NO "NOTHING HAS GONE OUT TO YOUR CONTACTS" (Flow 3, row 11). "What do I need to do today" was
  // answered with a marketing nudge he had not asked for, which the thread's rule forbids. A
  // campaign he wrote and never sent is still his own work waiting (campaign_drafted_not_sent).

  return out.map(assertCounted);
}

/** What was read, in plain words, so an empty answer can say what it looked at. */
export const HORIZONTAL_CHECKED = [
  "your campaigns", "your review requests", "your task list", "your enquiries",
];

const ms = (d: Date | string | null | undefined): number | null => {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  return Number.isFinite(t) ? t : null;
};

/** Normalised for comparison: an address or a digits-only phone. */
const key = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  return /@/.test(s) ? s : s.replace(/\D/g, "") || null; // parse-only: digits of a phone
};

/**
 * THE SQL. Every figure in this feature starts here and nowhere else.
 *
 * Seven reads, each scoped to the business, run ONE AT A TIME.
 *
 * ⚠️ They were a Promise.all and that took the whole feature down on the first real
 * probe: the session pooler is capped at 15 clients, the dev server already holds five,
 * and seven of these plus the trade's own four opened more than the pool has. Every
 * reply came back "I could not read your records", correctly, which is the one good
 * thing about it, but correctly wrong. These are small indexed reads and the latency of
 * doing them in turn is not worth a connection storm.
 *
 * A database that is unreachable returns null rather than throwing, and the caller says
 * so out loud. It must never be reported as "nothing is outstanding": a false absence is
 * the one class of lie every other guard in this product misses.
 */
/** Whole days from one calendar day to another, both YYYY-MM-DD (negative when `to` is the earlier). Pure. */
export function daysApart(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86_400_000);
}

export async function readHorizontalSignals(businessId: number, nowMs: number): Promise<HorizontalSignals | null> {
  if (!(await getDb())) return null;
  const since = new Date(nowMs - ENQUIRY_WINDOW_DAYS * 86_400_000);
  // Today on his own calendar: the account's time zone, or the one every account without one is read in (timezone.ts).
  const { safeZone } = await import("./timezone");
  // A read that fails is thrown, never "today" on another zone's calendar (the build lane, row N11, 10-11): its caller says
  // the list could not be read.
  const zone = safeZone(((await (await import("./db")).getBusinessById(businessId)) as { timezone?: string | null } | null)?.timezone);
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: zone });

  // Each read through its record kind's contract (the store the chat reads), in turn.
  const everyDraft = await rowsOf<Campaign>(CAMPAIGN, businessId, { status: ["draft", "approved"] });
  // A CAMPAIGN WHOSE SEND IS HELD FOR HIS YES IS NAMED ONCE, AMONG THE HELD THINGS (the desk, 10-10, from the test
  // lane's run): it was also counted here as written and never gone out, so one campaign read as two things.
  const { heldStepsWaiting } = await import("./heldSteps");
  const heldSends = new Set((await heldStepsWaiting(businessId))
    .filter((h) => h.step.tool === "send_campaign").map((h) => Number((h.step.args as { campaignId?: unknown } | null)?.campaignId)).filter(Number.isFinite));
  const drafted = everyDraft.filter((c) => !heldSends.has(c.id));

  // The replies waiting for his yes, newest first: how many, and whose review the newest is for.
  const draftReplies = await rowsOf<typeof reviewResponses.$inferSelect>(REVIEW_REPLY, businessId, { status: ["draft"] });

  const lastReq = (await rowsOf<typeof reviewRequests.$inferSelect>(REVIEW_REQUEST, businessId))
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime()).map((r) => ({ at: r.sentAt }));

  const lastSent = (await rowsOf<Campaign>(CAMPAIGN, businessId, { status: ["sent"] }, { where: [isNotNull(campaigns.sentAt)] }))
    .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime()).map((c) => ({ at: c.sentAt }));

  const due = (await rowsOf<typeof tasks.$inferSelect>(TASK, businessId, { status: ["pending", "in_progress"], notStated: ["removedAt"] }, {
    // To the end of his today: one due later today is read too, and said as due today, not late.
    where: [isNotNull(tasks.dueAt), lt(tasks.dueAt, wallClockToUtc(+today.slice(0, 4), +today.slice(5, 7), +today.slice(8, 10) + 1, 0, 0, zone))],
  })).sort((a, b) => a.dueAt!.getTime() - b.dueAt!.getTime());

  // gte(), not a raw sql fragment: a Date interpolated into a template is handed to the driver untyped and refused.
  const recentLeads = (await rowsOf<typeof leads.$inferSelect>(ENQUIRY, businessId, {}, { where: [gte(leads.createdAt, since)] }))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const contacts = await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId);
  // On the list: someone he took off it is not counted as a contact he has.
  const onList = contacts.filter((c) => !c.deletedAt);

  const known = new Set<string>();
  for (const c of contacts) {
    const e = key(c.email); if (e) known.add(e);
    const p = key(c.phone); if (p) known.add(p);
  }

  // Improvement 128: reviews with no reply, a website draft waiting, outreach drafted, customers' texts waiting. A sample is
  // no customer's review and is never offered for a reply (G3.9: left out by its typed column).
  const recentReviews = (await rowsOf<typeof reviews.$inferSelect>(REVIEW, businessId, { sample: false }, { where: [gte(reviews.createdAt, new Date(nowMs - 60 * 86_400_000))] }))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) // every one in the window
    .map((r) => ({ id: r.id, reviewer: r.reviewerName, rating: r.rating, at: r.createdAt }));
  const answered = recentReviews.length
    ? new Set((await rowsOf<typeof reviewResponses.$inferSelect>(REVIEW_REPLY, businessId, { reviewId: recentReviews.map((r) => r.id) })).map((r) => r.reviewId))
    : new Set<number>();
  const outreach = (await rowsOf<typeof tasks.$inferSelect>(TASK, businessId, { status: ["pending"], recordKind: ["outreach"], notStated: ["removedAt"] }))
    .flatMap((r) => (r.outreachKind ? [{ id: r.id, about: `${r.outreachKind}${r.outreachPlace ? `, ${r.outreachPlace}` : ""}` }] : []));
  let websiteWaiting = false;
  try {
    const { getBusinessById } = await import("./db");
    const { readStore } = await import("./siteBuilder");
    const biz = await getBusinessById(businessId);
    const store = biz ? readStore(biz as never) : null;
    websiteWaiting = !!store?.draft && (!store.live || !sameValue(store.live, store.draft));
  } catch { /* not read: not said */ }
  const textsWaiting = await (await import("./customerText")).textsWaitingFor(businessId);
  // Held review asks, from the rows Today lists under Waiting for you; unread is thrown like every read here, never counted as none.
  const reviewAsksWaiting = await (await import("./heldSteps")).heldStepsWaiting(businessId)
    .then((w) => w.filter((x) => x.step.tool === "send_review_requests").length);

  // The newest waiting reply whose review is on file, and that review's reviewer.
  const draftReviews = draftReplies.length
    ? new Map((await rowsOf<typeof reviews.$inferSelect>(REVIEW, businessId, {}, { where: [inList(reviews.id, draftReplies.map((r) => r.reviewId))] })).map((r) => [r.id, r] as const))
    : new Map<number, typeof reviews.$inferSelect>();
  const newestReply = draftReplies.flatMap((r) => { const v = draftReviews.get(r.reviewId); return v ? [{ who: v.reviewerName }] : []; });

  return {
    newestReplyFor: newestReply[0]?.who ?? null,
    unrepliedReviews: recentReviews.filter((r) => !answered.has(r.id)).map((r) => ({ reviewer: r.reviewer, rating: r.rating })),
    websiteWaiting,
    draftedOutreach: outreach,
    textsWaiting,
    draftedCampaigns: drafted.map((c) => ({ id: c.id, title: c.title })),
    draftedReviewReplies: draftReplies.length,
    zone,
    lastReviewRequestAtMs: ms(lastReq[0]?.at),
    ...(reviewAsksWaiting === undefined ? {} : { reviewAsksWaiting }),
    lastCampaignSentAtMs: ms(lastSent[0]?.at),
    // A reminder made from a dated record is late from the day it is ABOUT, not from the day it began to show; and
    // only once that day has ENDED on his own calendar (the test lane, 10-09: read as midnight UTC, a reminder was
    // late from 5 PM Pacific the day before its day). A task with a time he set is late from that time, as before.
    overdueTasks: due
      .map((t) => {
        const on = t.aboutDay;
        return on
          ? { id: t.id, title: t.title, dueAtMs: on < today ? Date.parse(`${on}T12:00:00Z`) : 0, lateDays: daysApart(on, today) }
          : { id: t.id, title: t.title, dueAtMs: (ms(t.dueAt) ?? 0) <= nowMs ? ms(t.dueAt) ?? 0 : 0 };
      })
      .filter((t) => t.dueAtMs > 0),
    dueLaterToday: due
      .filter((t) => !t.aboutDay && (ms(t.dueAt) ?? 0) > nowMs)
      .map((t) => ({ id: t.id, title: t.title, dueAtMs: ms(t.dueAt)! })),
    comingTasks: due
      .flatMap((t) => { const on = t.aboutDay; return on && on >= today ? [{ id: t.id, title: t.title, on, inDays: daysApart(today, on) }] : []; }),
    strandedEnquiries: recentLeads
      .filter((l) => {
        const e = key(l.email);
        const p = key(l.phone);
        // In the book by either address counts as picked up. Neither on file means we
        // cannot tell, so it is NOT reported: an unprovable gap is an invented one.
        if (!e && !p) return false;
        return !(e && known.has(e)) && !(p && known.has(p));
      })
      .map((l) => ({
        id: l.id,
        who: (l.name ?? "").trim() || l.email || l.phone || `enquiry #${l.id}`,
        atMs: ms(l.createdAt) ?? nowMs,
      })),
    customerCount: onList.length,
    // Who a review request can reach: on the list, with an email, not opted out of email. The
    // count said "1 contact you can ask" of a client with no email, and pressing it found nobody
    // (the review of Bug 229, 10-01).
    contactIds: onList.filter((c) => !!key(c.email) && c.optInEmail !== false).map((c) => c.id),
  };
}
