/**
 * WHAT WE DID THIS WEEK, BY KIND (New feature 22): campaigns, emails, texts, reviews, social and
 * search, each with what was done and what came of it, from the records alone. It lives in the
 * Today place on the web and on the phone (both read `mobile.today`), and Claude reads the same
 * list for "what did we do this week" (the business door's view week, entities/horizontal/businessViews.ts). Nothing is estimated: what the records do not say (who
 * replied, what a post reached) is not claimed.
 */
import { getGeoAuditReportsByBusinessId, getReviewsByBusinessId, getSocialPostsByBusiness } from "./db";
import { sentLog, type SentRow } from "./sentLog";
import { opensTracked } from "./emailTracking";
import { averageStars, NO_STARS } from "../shared/reviewWords";

export type WeekKindKey = "campaigns" | "emails" | "texts" | "reviews" | "social" | "search" | "records";
export type WeekKind = { key: WeekKindKey; label: string; done: number; lines: string[]; cameOf: string | null };
export type WeekByKind = { days: number; since: string; kinds: WeekKind[] };

type ReviewIn = { rating: number | null; createdAt: Date | string; reviewedAt?: Date | string | null };
type PostIn = { platform: string; status: string; postedAt?: Date | string | null; updatedAt?: Date | string | null; content?: string | null };
type ReportIn = { geoScore: number; createdAt: Date | string };

const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : NaN);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The week, from what the records hold. Pure. */
export function weekFrom(
  sent: SentRow[], reviews: ReviewIn[], posts: PostIn[], reports: ReportIn[], nowMs = Date.now(), days = 7,
  /** Whether opens can reach us at all (emailTracking.ts): without it an unopened send is not "0 opens". */
  tracked = true,
): WeekByKind {
  const from = nowMs - days * 86_400_000;
  const inWeek = (ms: number) => Number.isFinite(ms) && ms >= from && ms <= nowMs;
  const went = sent.filter((r) => r.state !== "held" && inWeek(t(r.at)));
  const of = (k: SentRow["kind"]) => went.filter((r) => r.kind === k);

  const campaigns = of("campaign");
  const opened = campaigns.filter((r) => r.state === "opened").length;
  const campaignNames = Array.from(new Set(campaigns.map((r) => r.what)));
  const emails = of("email");
  const texts = of("text");
  const asks = of("review request");
  const replies = of("review reply");
  const newReviews = reviews.filter((r) => inWeek(t(r.reviewedAt ?? r.createdAt)));
  // Reviews given no stars are left out of the average (rule 3).
  const avg = averageStars(newReviews);
  const postedPosts = posts.filter((p) => p.status === "posted" && inWeek(t(p.postedAt)));
  // Waiting for the owner to post by hand: when it became ready, as the row last changed.
  const handPosts = posts.filter((p) => p.status === "manual_required" && inWeek(t(p.postedAt ?? p.updatedAt)));
  const runs = reports.filter((r) => inWeek(t(r.createdAt))).sort((a, b) => t(b.createdAt) - t(a.createdAt));
  const before = reports.filter((r) => t(r.createdAt) < (runs.length ? t(runs[runs.length - 1].createdAt) : from))
    .sort((a, b) => t(b.createdAt) - t(a.createdAt))[0];

  const kinds: WeekKind[] = [
    {
      key: "campaigns", label: "Campaigns", done: campaignNames.length,
      lines: campaignNames.map((n) => `${n}: ${plural(campaigns.filter((r) => r.what === n).length, "person", "people")}`),
      cameOf: campaigns.length
        ? tracked ? `${plural(opened, "open")} of ${campaigns.length} sent. Replies are not read yet.` : `${campaigns.length} sent. Opens and replies are not tracked yet.`
        : null,
    },
    { key: "emails", label: "Emails", done: emails.length, lines: emails.map((r) => `${r.what} to ${r.to.name}`), cameOf: null },
    { key: "texts", label: "Texts", done: texts.length, lines: texts.map((r) => `${r.what} to ${r.to.name}`), cameOf: null },
    {
      key: "reviews", label: "Reviews", done: asks.length + replies.length,
      lines: [
        ...(asks.length ? [`${plural(asks.length, "review request")} sent`] : []),
        ...(replies.length ? [`${plural(replies.length, "reply", "replies")} to reviews posted`] : []),
      ],
      cameOf: newReviews.length ? `${plural(newReviews.length, "new review")}, ${avg == null ? `${NO_STARS}.` : `averaging ${avg.toFixed(1)} stars.`}` : asks.length ? "No new reviews in yet." : null,
    },
    {
      key: "social", label: "Social", done: postedPosts.length + handPosts.length,
      lines: [
        ...postedPosts.map((p) => `Posted on ${p.platform}`),
        ...(handPosts.length ? [`${plural(handPosts.length, "post")} ready for you to post by hand`] : []),
      ],
      cameOf: null,
    },
    {
      key: "search", label: "Search and AI answers", done: runs.length,
      lines: runs.length ? [`${plural(runs.length, "visibility check")} run`] : [],
      cameOf: runs.length ? `Score ${runs[0].geoScore}${before ? `, ${runs[0].geoScore >= before.geoScore ? "up" : "down"} from ${before.geoScore}` : ""}.` : null,
    },
  ];
  return { days, since: new Date(from).toISOString(), kinds };
}

export async function weekByKind(businessId: number, days = 7, sent?: SentRow[]): Promise<WeekByKind> {
  const [rows, reviews, posts, reports] = await Promise.all([
    sent ? Promise.resolve(sent) : sentLog(businessId, { sinceDays: days }),
    getReviewsByBusinessId(businessId),
    getSocialPostsByBusiness(businessId),
    getGeoAuditReportsByBusinessId(businessId),
  ]);
  return weekFrom(rows, reviews as never, posts as never, reports as never, Date.now(), days, opensTracked());
}

/**
 * THE WEEK WITH HIS OWN RECORDS, for the Today tab on the web and the phone (the test lane's Flow 6, 10-15: the tab
 * said "Nothing went out in the last 7 days" with a deal closed Oct 12). His records' lines for the same days as one more
 * kind, "Your own records", from the one reader the business door's week and changed views read (changedLines,
 * entities/horizontal/businessViews.ts: every kind by its own made or changed time, and the trade's lines), so the tab and
 * chat say the same records (L93, 10-23: the tab read the trade's lines alone, and left out contacts added, documents
 * drafted, reminders set). A read that fails is said on it, never shown as nothing. A week with no lines gets the week as before.
 */
export async function weekWithRecords(businessId: number, days = 7, sent?: SentRow[]): Promise<WeekByKind> {
  const week = await weekByKind(businessId, days, sent);
  let lines: string[];
  try { lines = await (await import("./entities/horizontal/businessViews")).changedLines(businessId, new Date(Date.now() - days * 86_400_000), null); }
  catch (e) {
    console.error(`[week] biz=${businessId}: his records' days could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { ...week, kinds: [...week.kinds, { key: "records", label: "Your own records", done: 0, lines: [], cameOf: "What happened in your own records these days could not be read just now." }] };
  }
  if (!lines.length) return week;
  return { ...week, kinds: [...week.kinds, { key: "records", label: "Your own records", done: lines.length, lines, cameOf: null }] };
}

/** The week as words, for "what did we do this week". */
export function weekText(w: WeekByKind): string {
  const active = w.kinds.filter((k) => k.done || k.cameOf);
  if (!active.length) return `Nothing went out in the last ${w.days} days: no campaigns, emails, texts, review requests, posts or visibility checks.`;
  return [`**The last ${w.days} days, by kind:**`, ...active.map((k) =>
    `- **${k.label}** (${k.done}): ${[k.lines.join("; "), k.cameOf].filter(Boolean).join(" ")}`)].join("\n");
}
