/**
 * Review velocity, catalog rows 31 (velocity as a ranking signal) and 89 (velocity
 * monitoring), the readout card, on a weekly job.
 *
 * WHAT WE ADOPTED. Google local and the AI engines now treat review CADENCE as a trust
 * signal distinct from the total, five a week every week beats fifty in a push
 * (Birdeye, Local Dominator; see DESIGN-tactic-outputs.md §E3). So the number that
 * matters is this week's count against the business's own recent pace, and whether the
 * pace is slipping before the total makes it obvious.
 *
 * ⚠️ Every tile is counted from the `reviews` table the Reputation page prints. The
 * "market" context is the median TOTAL review count of the rivals the last competitor read
 * cached, a count, not a velocity: Places returns five reviews per rival, which is not
 * enough to compute anyone else's weekly pace honestly, so the card says "total" and never
 * pretends otherwise. With no cached read, the tile is simply absent.
 */
import { backgroundWriteFailed } from "../notRead";
import { reviewAskOnlyIfSomebody } from "../reviewAsk";
import { getReviewsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { addTurnCard } from "../_core/turnPayload";
import type { ReadoutCard } from "../../shared/cards";
import { averageStars } from "../../shared/reviewWords";

export type VelocityBiz = { id: number; name: string; googleReviewCount?: number | null; gmbConnectedAt?: Date | string | null };
/** Where the reviews on file come from: none arrive from Google until its profile is connected. */
export type ReviewSource = { connected: boolean; googleCount?: number | null };
type ReviewRow = { rating: number | null; reviewedAt?: Date | string | null; createdAt: Date | string };

const WEEK = 7 * 86_400_000;

const at = (r: ReviewRow): number => {
  const d = r.reviewedAt ? new Date(r.reviewedAt) : new Date(r.createdAt);
  return isNaN(d.getTime()) ? new Date(r.createdAt).getTime() : d.getTime();
};

export type Velocity = {
  thisWeek: number;
  /** Average per week over the four weeks BEFORE this one. */
  weeklyAverage: number;
  lastWeek: number;
  ratingThisWeek: number | null;
  /** Weeks in a row (ending this week) with at least one review. */
  streak: number;
  total: number;
};

/** Pure: the counts. Exported for tests. */
export function computeVelocity(rows: ReviewRow[], now = Date.now()): Velocity {
  const inWeek = (k: number) => rows.filter((r) => { const t = at(r); return t > now - (k + 1) * WEEK && t <= now - k * WEEK; });
  const thisWeek = inWeek(0);
  const prior = [1, 2, 3, 4].map((k) => inWeek(k).length);
  const weeklyAverage = Math.round((prior.reduce((a, b) => a + b, 0) / 4) * 10) / 10;
  // Reviews given no stars are left out of the week's average (rule 3).
  const weekAvg = averageStars(thisWeek);
  const ratingThisWeek = weekAvg == null ? null : Math.round(weekAvg * 10) / 10;
  let streak = 0;
  for (let k = 0; k < 52; k++) { if (inWeek(k).length > 0) streak++; else break; }
  return { thisWeek: thisWeek.length, weeklyAverage, lastWeek: prior[0], ratingThisWeek, streak, total: rows.length };
}

/** Pure: the readout card and the step result. Exported for tests. */
export function velocityCard(biz: { name: string }, v: Velocity, marketMedianTotal: number | null, source?: ReviewSource): { card: ReadoutCard; result: string } {
  const pace = v.weeklyAverage === 0
    ? (v.thisWeek > 0 ? "good" : "gap")
    : v.thisWeek >= v.weeklyAverage ? "good" : v.thisWeek === 0 ? "gap" : "warn";
  const tiles: ReadoutCard["tiles"] = [
    { value: String(v.thisWeek), label: "Reviews this week", sub: `${v.lastWeek} last week`, tone: pace as ReadoutCard["tiles"][number]["tone"] },
    { value: v.weeklyAverage.toString(), label: "Your weekly pace", sub: "average of the 4 weeks before", tone: "plain" },
    { value: v.ratingThisWeek != null ? `${v.ratingThisWeek}★` : "n/a", label: "Rating this week", sub: v.ratingThisWeek != null ? "of the new ones" : "no new reviews to rate", tone: v.ratingThisWeek != null && v.ratingThisWeek < 4 ? "warn" : "plain" },
    { value: `${v.streak} wk`, label: "Streak", sub: v.streak > 0 ? "weeks in a row with a review" : "no review this week", tone: v.streak >= 4 ? "good" : "plain" },
  ];
  if (marketMedianTotal != null) tiles.push({ value: String(marketMedianTotal), label: "Market median (total)", sub: `you have ${v.total} on file`, tone: v.total >= marketMedianTotal ? "good" : "gap" });

  let line: string;
  let action: { label: string; prompt: string };
  if (v.total === 0 && source && !source.connected) {
    // NONE ON FILE IS NOT NONE ON GOOGLE (New feature 24). With the profile not connected no
    // review arrives here, and "no reviews in five weeks" read as the business having none.
    line = `No reviews are on file here: the Google profile isn't connected, so this is not the count on Google${source.googleCount != null ? ` (Google showed ${source.googleCount} when the account was set up)` : ""}. What Google and Yelp show now can be looked up on the web.`;
    action = { label: "Connect the Google profile", prompt: "Connect my Google Business Profile." };
  } else if (v.thisWeek === 0 && v.weeklyAverage > 0) {
    line = `No review this week, against your pace of ${v.weeklyAverage} a week. Cadence is the signal the engines read, a quiet week shows before the total does.`;
    action = { label: "Ask this week's customers for a review", prompt: "Ask my recent customers for a Google review." };
  } else if (v.thisWeek === 0) {
    line = `No reviews in the last five weeks. The engines read cadence, not just the total, one a week, every week, is the target.`;
    action = { label: "Ask recent customers for a review", prompt: "Ask my recent customers for a Google review." };
  } else if (v.thisWeek < v.weeklyAverage) {
    line = `${v.thisWeek} this week, under your ${v.weeklyAverage}-a-week pace. Slipping a little, not stopped, keep the asks going out.`;
    action = { label: "Keep the asks going", prompt: "Ask my recent customers for a Google review." };
  } else {
    line = `${v.thisWeek} this week, on or above your ${v.weeklyAverage}-a-week pace${v.streak >= 4 ? `, ${v.streak} weeks running` : ""}. That steadiness is what moves local ranking.`;
    action = { label: "Reply to the new reviews", prompt: "Draft replies to my most recent reviews." };
  }
  const card: ReadoutCard = { kind: "readout", title: `Review velocity: ${v.thisWeek} this week, pace ${v.weeklyAverage}/wk`, tiles, line, actions: [action], agent: "reputation" };
  const result = [
    card.title + ".",
    line,
    ...(marketMedianTotal != null ? [`Rivals' median total: ${marketMedianTotal}; you have ${v.total} on file.`] : []),
  ].join("\n");
  return { card, result };
}

export async function execReviewVelocityCheck(
  biz: VelocityBiz,
  userId: number,
  opts?: { marketMedianTotal?: number | null },
): Promise<string> {
  const rows = (await getReviewsByBusinessId(biz.id)) as ReviewRow[];
  const v = computeVelocity(rows);
  const { card, result } = velocityCard(biz, v, opts?.marketMedianTotal ?? null, { connected: !!biz.gmbConnectedAt, googleCount: biz.googleReviewCount ?? null });
  // The review-request button only when somebody can be asked (Bug 260).
  await reviewAskOnlyIfSomebody(biz.id, card);
  // In a turn the card rides on Claude's reply; outside one it is on Today, never in his chat (Bug 394).
  if (!addTurnCard(card)) await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "reputation",
    content: result, metadata: { kind: "crew_answer", cards: [card] },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "review_velocity_checked",
    details: `Review velocity: ${v.thisWeek} this week, pace ${v.weeklyAverage}/wk, streak ${v.streak}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (review_velocity_checked)", e));
  return result;
}
