/**
 * The human-in-the-loop queue as a plain function: things the crew prepared that are
 * waiting on the OWNER to act, drafts to approve, replies to review, unhappy reviews
 * needing a response.
 *
 * Extracted from `dashboard.getPendingActions` (server/routers.ts) so the Daily Briefing
 * can render the same "needs your yes" list the Cockpit card shows, without importing the
 * 9k-line router. The router now delegates here; the logic and the returned shape are
 * unchanged, if you edit this, both surfaces move together, which is the point.
 */
import {
  getCampaignsByBusinessId,
  getReviewResponsesByBusinessId,
  getReviewsByBusinessId,
  getSocialPostsByBusiness,
} from "./db";
import { soft } from "./_core/soft";
import { namePossessive } from "../shared/possessive";
import { starred } from "../shared/reviewWords";

export type PendingActionItem = { key: string; icon: string; label: string; link: string };

/**
 * The one thing worth doing first, named concretely.
 *
 * WHY THIS EXISTS
 *
 * The card said: 3 review replies to approve, 54 campaign drafts to review, 64 social posts
 * to approve. A hundred and twenty-one decisions, in no order, with no way in. An owner
 * with ten spare minutes cannot start on that, so they close the tab, and the work the
 * crew did sits there proving nothing.
 *
 * A count is a chore. One decision, already chosen, with the actual name and date in it, is
 * something a person can finish before their coffee goes cold.
 *
 * The ordering is the same one the list already used (unanswered complaint first, then
 * replies waiting, then things ready to publish, then drafts), this only makes the winner
 * legible. Nothing is hidden: `restCount` says exactly what is being held back.
 */
export type TopPick = {
  key: string;
  /** Names the real thing, "Lena left you 3 stars on 24 August", not "1 unhappy review". */
  headline: string;
  /** Why this one beats the rest. One line, no hedging. */
  why: string;
  cta: string;
  link: string;
};

export type PendingActions = {
  items: PendingActionItem[];
  count: number;
  /** Null when there is genuinely nothing waiting. */
  topPick: TopPick | null;
  /** How many other things are waiting behind it. */
  restCount: number;
};

export async function pendingActionsForBusiness(businessId: number): Promise<PendingActions> {
  const [campaigns, posts, responses, reviews] = await Promise.all([
    soft(getCampaignsByBusinessId(businessId), [], "campaigns"),
    soft(getSocialPostsByBusiness(businessId), [], "posts"),
    soft(getReviewResponsesByBusinessId(businessId), [], "reviewResponses"),
    soft(getReviewsByBusinessId(businessId), [], "reviews"),
  ]);
  const respondedIds = new Set(responses.map((r) => r.reviewId));
  const reviewReplies = responses.filter((r) => r.status === "draft").length;
  const campaignDrafts = campaigns.filter((c) => c.status === "draft").length;
  const postDrafts = posts.filter((p) => p.status === "draft").length;
  const manualPosts = posts.filter((p) => p.status === "manual_required").length;
  // A review given no stars is not called unhappy by its stars (rule 3).
  const unhappyUnanswered = starred(reviews).filter((r) => r.rating <= 3 && !respondedIds.has(r.id)).length;

  const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
  const items: PendingActionItem[] = [];
  if (unhappyUnanswered) items.push({ key: "unhappy", icon: "alert", label: `${n(unhappyUnanswered, "unhappy review needs", "unhappy reviews need")} a reply`, link: "/reputation" });
  if (reviewReplies) items.push({ key: "review_replies", icon: "star", label: `${n(reviewReplies, "review reply", "review replies")} to approve`, link: "/reputation" });
  if (campaignDrafts) items.push({ key: "campaign_drafts", icon: "megaphone", label: `${n(campaignDrafts, "campaign draft", "campaign drafts")} to review`, link: "/marketer" });
  if (postDrafts) items.push({ key: "post_drafts", icon: "share", label: `${n(postDrafts, "social post", "social posts")} to approve`, link: "/social-media" });
  if (manualPosts) items.push({ key: "manual_posts", icon: "share", label: `${n(manualPosts, "post ready", "posts ready")} to publish`, link: "/social-media" });

  return { items, count: items.length, ...pickOne(reviews, responses, respondedIds, posts, items) };
}

/** The oldest first, a complaint that has sat longest is the one doing the most damage. */
function oldest<T extends { createdAt?: Date | string | null }>(rows: T[]): T | undefined {
  return [...rows].sort((a, b) => {
    const at = a.createdAt ? new Date(a.createdAt as string).getTime() : 0;
    const bt = b.createdAt ? new Date(b.createdAt as string).getTime() : 0;
    return at - bt;
  })[0];
}

const day = (d: unknown): string => {
  if (!d) return "";
  const t = new Date(d as string);
  return Number.isNaN(t.getTime())
    ? ""
    : ` on ${t.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
};

export function pickOne(
  reviews: Array<{ id: number; rating: number | null; reviewerName?: string | null; createdAt?: Date | string | null }>,
  responses: Array<{ reviewId: number; status: string }>,
  respondedIds: Set<number>,
  posts: Array<{ id: number; platform: string; status: string }>,
  items: PendingActionItem[],
): { topPick: TopPick | null; restCount: number } {
  const rest = (key: string) => Math.max(0, items.filter((i) => i.key !== key).length);

  // 1. A complaint nobody answered. Public, time-sensitive, and the first thing a stranger
  //    reads, nothing else waiting is worth more than this.
  const unhappy = oldest(starred(reviews).filter((r) => r.rating <= 3 && !respondedIds.has(r.id)));
  if (unhappy) {
    const who = (unhappy.reviewerName ?? "").trim() || "Someone";
    return {
      topPick: {
        key: "unhappy",
        headline: `${who} left you ${unhappy.rating} star${unhappy.rating === 1 ? "" : "s"}${day(unhappy.createdAt)}, with no reply.`,
        why: "An unanswered complaint is the first thing a new customer reads, and it is the one you can still change.",
        cta: "Write a reply",
        link: `/reputation?focus=${unhappy.id}`,
      },
      restCount: rest("unhappy"),
    };
  }

  // 2. A reply already written, waiting on a yes. The work is done; only the decision is not.
  const draftReply = responses.find((r) => r.status === "draft");
  if (draftReply) {
    const review = reviews.find((r) => r.id === draftReply.reviewId);
    const who = (review?.reviewerName ?? "").trim();
    return {
      topPick: {
        key: "review_replies",
        headline: who
          ? `A reply to ${namePossessive(who)} ${review?.rating ?? ""}-star review is written and waiting for you.`
          : "A review reply is written and waiting for you.",
        why: "It takes one read to approve, and replied-to reviews are what a stranger sees you doing.",
        cta: "Read it",
        link: `/reputation?focus=${draftReply.reviewId}`,
      },
      restCount: rest("review_replies"),
    };
  }

  // 3. Something finished that only needs publishing.
  const ready = posts.find((p) => p.status === "manual_required");
  if (ready) {
    return {
      topPick: {
        key: "manual_posts",
        headline: `A ${ready.platform} post is finished and ready to publish.`,
        why: "It is done. It just needs you to put it out.",
        cta: "Publish it",
        link: `/social-media?focus=${ready.id}`,
      },
      restCount: rest("manual_posts"),
    };
  }

  // 4. Nothing urgent. Offer the newest draft rather than the whole pile, so there is still
  //    a way in, but this is the point where "the rest can wait" is genuinely true.
  const draft = posts.filter((p) => p.status === "draft").slice(-1)[0];
  if (draft) {
    return {
      topPick: {
        key: "post_drafts",
        headline: `Your newest ${draft.platform} post is drafted and unapproved.`,
        why: "Nothing here is urgent. This is just the freshest one.",
        cta: "Take a look",
        link: `/social-media?focus=${draft.id}`,
      },
      restCount: rest("post_drafts"),
    };
  }

  return { topPick: null, restCount: 0 };
}
