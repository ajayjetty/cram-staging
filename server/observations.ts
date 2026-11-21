// What the crew NOTICED about this business, without being asked.
//
// The product promise is a crew that reads your business and tells you what needs doing -
// not a chatbot that waits for a well-phrased question and then returns advice. Everything
// in here is the difference between:
//
//   "Focus on improving your local search visibility and gathering more reviews."
//   "ChatGPT and Perplexity can't find you, 3 reviews are sitting unanswered, and the
//    Invisalign offer expired 9 days ago. Want me to start on the reviews?"
//
// Two rules make that possible:
//
//  1. **Detection is deterministic.** Every observation is computed from real rows -
//     counts, dates, statuses. The crew can therefore never notice a problem the business
//     doesn't have, which is the one failure that would destroy trust in the whole idea.
//     The LLM's job is to talk about these, never to invent them.
//  2. **Every observation carries the action that resolves it.** "You have no active
//     offers" is an observation; "want me to build one?" is the product. An observation
//     the owner can't act on in one click is just a nag.

export type ObservationSeverity = "urgent" | "opportunity" | "housekeeping";

export type Observation = {
  /** Stable id, so we can avoid re-raising the same thing every single turn. */
  key: string;
  severity: ObservationSeverity;
  /** What we actually saw, states real numbers, never a vibe. */
  noticed: string;
  /** Why it costs them something. One line. */
  soWhat: string;
  /** The message to send back through the orchestrator if they say yes. */
  fixPrompt: string;
  /** Button label. Imperative, specific. */
  fixLabel: string;
  /** Title when this becomes a step in a plan, a job, not a button. */
  stepTitle: string;
  /** Ranking weight; higher surfaces first. */
  weight: number;
};

export type ObservationInput = {
  business: {
    name: string;
    website?: string | null;
    phone?: string | null;
    knowledgeBase?: string | null;
    geoScore?: number | null;
  };
  reviews: Array<{ id: number; rating: number | null; reviewedAt?: Date | string | null }>;
  /** Review ids that already have an approved/posted response. */
  answeredReviewIds: number[];
  customers: Array<{ email?: string | null }>;
  campaigns: Array<{ status: string; createdAt?: Date | string | null }>;
  socialPosts: Array<{ status: string }>;
  offers: Array<{ endsAt?: Date | string | null }>;
  /** Latest GEO audit, if one has ever run. */
  geo: {
    /** Each engine's standing, a choice of GEO_VISIBILITY (typed columns, step 6). */
    chatgptStanding?: string | null;
    perplexityStanding?: string | null;
    googleAiStanding?: string | null;
  } | null;
  /** Off-platform partner outreach that was drafted but never sent. */
  unsentProposals: number;
  /** Week-over-week channel deltas (Brain B3, server/signals.ts), optional so every
   *  existing caller/test keeps working; absent means "no signal data", not "fine". */
  signals?: Array<{ channel: string; metric: string; thisWeek: number; lastWeek: number; deltaPct: number | null }>;
  /** "Now", passed in so this stays a pure function and the tests stay deterministic. */
  now: Date;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const daysSince = (d: Date | string | null | undefined, now: Date): number | null => {
  if (!d) return null;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? Math.floor((now.getTime() - t) / DAY_MS) : null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "a", "a and b", "a, b and c", joining with " and " gave "ChatGPT and Perplexity and Google AI". */
const listOf = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/**
 * Everything worth telling the owner, best first.
 *
 * Ordered by weight rather than by category: an expired offer that's still being promoted
 * matters more than a missing website field, regardless of which check found it.
 */
export function observeBusiness(input: ObservationInput): Observation[] {
  const out: Observation[] = [];
  const { business: biz, now } = input;

  // ── The channels are talking (Brain B3) ───────────────────────────────────
  // Real performance, not internal absence: a Google-profile views drop is the one
  // number an owner feels in the till two weeks later. Only fires with real volume
  // (baseline ≥ 20/week) and a real swing (≥ 30%), never noise.
  const viewsDrop = (input.signals ?? []).find(d =>
    d.channel === "google_profile" && d.metric === "views" &&
    d.deltaPct !== null && d.deltaPct <= -30 && d.lastWeek >= 20);
  if (viewsDrop) {
    out.push({
      key: "signals:gbp-views-drop",
      severity: "urgent",
      noticed: `Your Google profile views dropped ${Math.abs(viewsDrop.deltaPct!)}% this week (${viewsDrop.lastWeek} → ${viewsDrop.thisWeek}).`,
      soWhat: "Fewer people finding you on Google this week means fewer calls and visits next week.",
      fixPrompt: "my Google profile views dropped. Check my visibility and post a fresh update to my profile",
      fixLabel: "Investigate & refresh",
      stepTitle: "Recover your Google profile visibility",
      weight: 95,
    });
  }

  // ── Reviews sitting unanswered ────────────────────────────────────────────
  // The most visible neglect there is: a public question with no reply from the owner.
  const answered = new Set(input.answeredReviewIds);
  const unanswered = input.reviews.filter((r) => !answered.has(r.id));
  // A review given no stars is not called 3★ or below (rule 3).
  const negativeUnanswered = starred(unanswered).filter((r) => r.rating <= 3);
  if (negativeUnanswered.length) {
    out.push({
      key: "reviews:negative-unanswered",
      severity: "urgent",
      noticed: `${plural(negativeUnanswered.length, "review")} of 3★ or below ${negativeUnanswered.length === 1 ? "has" : "have"} no reply from you.`,
      soWhat: "An unanswered complaint is the first thing a new customer reads, and it's the one you can still change.",
      fixPrompt: "draft replies to my unanswered negative reviews",
      fixLabel: "Draft the replies",
      stepTitle: "Reply to the complaints sitting on your listing",
      weight: 100,
    });
  } else if (unanswered.length >= 3) {
    out.push({
      key: "reviews:unanswered",
      severity: "opportunity",
      noticed: `${plural(unanswered.length, "review")} ${unanswered.length === 1 ? "has" : "have"} no reply.`,
      soWhat: "Replying publicly is the cheapest trust signal you have, and it lifts local ranking.",
      fixPrompt: "draft replies to my unanswered reviews",
      fixLabel: "Draft the replies",
      stepTitle: "Reply to the reviews nobody has answered",
      weight: 60,
    });
  }

  // ── Not findable by AI search ─────────────────────────────────────────────
  const engines = [
    ["ChatGPT", input.geo?.chatgptStanding],
    ["Perplexity", input.geo?.perplexityStanding],
    ["Google AI", input.geo?.googleAiStanding],
  ] as Array<[string, string | null | undefined]>;
  // Each engine's typed standing (geoAuditReports.*Standing): not_found is the choice, no word is read (rule 14).
  const missing = engines.filter(([, v]) => v === "not_found").map(([e]) => e);
  if (missing.length) {
    out.push({
      key: "geo:missing-engines",
      severity: "urgent",
      noticed: `${listOf(missing)} can't find ${biz.name} at all.`,
      soWhat: "More people every month ask an AI for a recommendation instead of scrolling a map.",
      fixPrompt: "help me get found by AI search engines",
      fixLabel: "Fix my AI visibility",
      stepTitle: "Get found when people ask an AI for a recommendation",
      weight: 95,
    });
  } else if (!input.geo) {
    out.push({
      key: "geo:never-audited",
      severity: "housekeeping",
      noticed: "Nobody has checked whether AI search engines can find you.",
      soWhat: "It takes a minute and it's the one channel most local businesses haven't touched.",
      fixPrompt: "run a GEO visibility analysis",
      fixLabel: "Check my visibility",
      stepTitle: "Find out whether AI search can see you",
      weight: 40,
    });
  }

  // ── An offer that has quietly expired ─────────────────────────────────────
  const live = input.offers.filter((o) => !o.endsAt || new Date(o.endsAt).getTime() > now.getTime());
  const expired = input.offers.filter((o) => o.endsAt && new Date(o.endsAt).getTime() <= now.getTime());
  if (!live.length && expired.length) {
    const mostRecent = expired
      .map((o) => daysSince(o.endsAt, now))
      .filter((d): d is number => d != null)
      .sort((a, b) => a - b)[0];
    out.push({
      key: "offers:all-expired",
      severity: "opportunity",
      noticed: `Your last offer ended ${mostRecent === 0 ? "today" : `${plural(mostRecent ?? 0, "day")} ago`}, and nothing has replaced it.`,
      soWhat: "An offer is the reason someone books this week instead of thinking about it.",
      fixPrompt: "create a new offer to bring people in",
      fixLabel: "Build me an offer",
      stepTitle: "Put a live offer back in front of people",
      weight: 70,
    });
  }

  // ── Work drafted and then abandoned ───────────────────────────────────────
  // Not a nag about tidiness, this is work the crew already did that never shipped, so
  // the owner paid for it (in time or tokens) and got nothing.
  const draftCampaigns = input.campaigns.filter((c) => c.status === "draft");
  const staleDrafts = draftCampaigns.filter((c) => (daysSince(c.createdAt, now) ?? 0) >= 3);
  if (staleDrafts.length >= 2) {
    out.push({
      key: "campaigns:stale-drafts",
      severity: "housekeeping",
      noticed: `${plural(staleDrafts.length, "campaign")} ${staleDrafts.length === 1 ? "has" : "have"} been sitting in drafts for days.`,
      soWhat: "They're written and ready, they just never went out.",
      fixPrompt: "show me my draft campaigns so I can send or delete them",
      fixLabel: "Review the drafts",
      stepTitle: "Ship or bin the campaigns sitting in drafts",
      weight: 35,
    });
  }
  const pendingPosts = input.socialPosts.filter((p) => p.status === "draft" || p.status === "pending_approval");
  if (pendingPosts.length >= 3) {
    out.push({
      key: "social:pending",
      severity: "housekeeping",
      noticed: `${plural(pendingPosts.length, "social post")} ${pendingPosts.length === 1 ? "is" : "are"} waiting for your approval.`,
      soWhat: "Nothing posts without your yes, so the account has gone quiet.",
      fixPrompt: "show me the social posts waiting for approval",
      fixLabel: "Review the posts",
      stepTitle: "Clear the posts waiting on your approval",
      weight: 30,
    });
  }
  if (input.unsentProposals >= 1) {
    out.push({
      key: "partners:unsent",
      severity: "opportunity",
      noticed: `${plural(input.unsentProposals, "partnership pitch", "partnership pitches")} ${input.unsentProposals === 1 ? "is" : "are"} written but never sent.`,
      soWhat: "The hard part is done, the business just hasn't heard from you.",
      fixPrompt: "show me my drafted partnership pitches so I can send them",
      fixLabel: "Send the pitches",
      stepTitle: "Send the partnership pitches already written for you",
      weight: 55,
    });
  }

  // ── No way to reach anyone ────────────────────────────────────────────────
  const reachable = input.customers.filter((c) => c.email && c.email.trim()).length;
  if (input.customers.length >= 5 && reachable === 0) {
    out.push({
      key: "customers:no-emails",
      severity: "opportunity",
      noticed: `You have ${plural(input.customers.length, "customer")} on file and no email address for any of them.`,
      soWhat: "Every marketing channel we have except ads needs a way to reach them.",
      fixPrompt: "how do I start collecting customer emails",
      fixLabel: "Help me collect emails",
      stepTitle: "Start capturing customer email addresses",
      weight: 50,
    });
  }

  // ── Profile gaps that block real work ─────────────────────────────────────
  if (!biz.website) {
    out.push({
      key: "profile:no-website",
      severity: "opportunity",
      noticed: "There's no website on your profile.",
      soWhat: "Ads, landing pages and AI search all need somewhere to send people.",
      fixPrompt: "build me a landing page for my business",
      fixLabel: "Build me a page",
      stepTitle: "Get a page worth sending people to",
      weight: 45,
    });
  }
  if (!biz.knowledgeBase || biz.knowledgeBase.trim().length < 40) {
    out.push({
      key: "profile:thin-knowledge",
      severity: "housekeeping",
      noticed: "I know very little about what you actually offer.",
      soWhat: "Everything I write for you is generic until I do, this is the fix for that.",
      fixPrompt: "let's fill in what my business actually offers",
      fixLabel: "Tell the crew about us",
      stepTitle: "Tell the crew what you actually offer",
      weight: 25,
    });
  }

  return out.sort((a, b) => b.weight - a.weight);
}

// ── Loading ─────────────────────────────────────────────────────────────────
// Kept apart from `observeBusiness` so the rules above stay a pure function with real
// tests, and only this thin layer touches the database.

import {
  getReviewsByBusinessId,
  getReviewResponsesByBusinessId,
  getCustomersByBusinessId,
  getCampaignsByBusinessId,
  getSocialPostsByBusiness,
  getGeoAuditReportsByBusinessId,
  getPartnershipsForBusiness,
  getChannelSignalsSince,
} from "./db";
import { offerRows } from "./offers";
import { summarizeSignals } from "./signals";
import { soft } from "./_core/soft";
import { marketPositionFor } from "./marketPosition";
import { demographicsFor, nationalBaseline, describeNeighbourhood } from "./demographics";
import { starred } from "../shared/reviewWords";

/**
 * Read the account and report what stands out.
 *
 * Every source is fail-soft: this runs on the dashboard and in chat turns, so one slow or
 * unhappy table must degrade the list rather than break the page. A missing source simply
 * means we notice less, never that we notice something untrue.
 */
export async function observationsFor(biz: {
  id: number;
  name: string;
  website?: string | null;
  phone?: string | null;
  knowledgeBase?: string | null;
  geoScore?: number | null;
}): Promise<Observation[]> {
  const [reviews, responses, customers, campaigns, posts, offers, geoReports, partnerships] = await Promise.all([
    soft(getReviewsByBusinessId(biz.id), [], "obs:reviews"),
    soft(getReviewResponsesByBusinessId(biz.id), [], "obs:responses"),
    soft(getCustomersByBusinessId(biz.id), [], "obs:customers"),
    soft(getCampaignsByBusinessId(biz.id), [], "obs:campaigns"),
    soft(getSocialPostsByBusiness(biz.id), [], "obs:posts"),
    soft(offerRows(biz.id), [], "obs:offers"),
    soft(getGeoAuditReportsByBusinessId(biz.id), [], "obs:geo"),
    soft(getPartnershipsForBusiness(biz.id), [], "obs:partnerships"),
  ]);

  // How they compare to the businesses around them. This is the half the crew was
  // missing: everything above is what Cram did, this is what the BUSINESS is.
  // Fail-soft and cached for a day, a Places outage costs us a finding, not the page.
  const market = await soft(marketPositionFor(biz as any), null, "obs:market");

  // Channel signals (Brain B3), fourteen days is enough for the week-over-week math.
  const signalRows = await soft(
    getChannelSignalsSince(biz.id, new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)),
    [], "obs:signals",
  );
  const signals = summarizeSignals(signalRows as any);

  // Who actually lives around them. US-only and key-gated, so this is null more often than
  // not, a UK address or a missing CENSUS_API_KEY simply means we say nothing about the
  // neighbourhood rather than guessing at it.
  const [local, national] = await Promise.all([
    soft(demographicsFor((biz as any).address), null, "obs:demographics"),
    soft(nationalBaseline(), null, "obs:national"),
  ]);

  const own = observeBusiness({
    business: biz,
    signals,
    reviews: reviews.map((r) => ({ id: r.id, rating: r.rating, reviewedAt: r.reviewedAt })),
    // Only an approved or posted reply counts as answered, a draft nobody sent is
    // exactly the work this feature exists to surface.
    answeredReviewIds: responses
      .filter((r) => r.status === "approved" || r.status === "posted")
      .map((r) => r.reviewId),
    customers: customers.map((c) => ({ email: c.email })),
    campaigns: campaigns.map((c) => ({ status: c.status, createdAt: c.createdAt })),
    socialPosts: posts.map((p) => ({ status: p.status })),
    offers: offers.map((o) => ({ endsAt: o.endsAt })),
    geo: geoReports[0]
      ? {
          chatgptStanding: geoReports[0].chatgptStanding,
          perplexityStanding: geoReports[0].perplexityStanding,
          googleAiStanding: geoReports[0].googleAiStanding,
        }
      : null,
    // Outreach we drafted for an off-platform partner and never sent.
    unsentProposals: partnerships.filter(
      (p) => !p.partnerBusinessId && !!p.proposalMessage && !p.proposalSentAt && p.status !== "declined",
    ).length,
    now: new Date(),
  });

  // Market findings rank ALONGSIDE the internal ones rather than in a separate section:
  // "you're 1.6★ behind the practices near you" and "2 complaints have no reply" are the
  // same conversation, and splitting them would bury whichever came second.
  const external: Observation[] = (market?.findings ?? []).map((f) => ({
    key: f.key,
    severity: f.severity,
    noticed: f.finding,
    soWhat: f.soWhat,
    fixPrompt: FIX_FOR_MARKET[f.key] ?? "what should I do about this",
    fixLabel: FIX_LABEL_FOR_MARKET[f.key] ?? "Help me fix it",
    stepTitle: STEP_TITLE_FOR_MARKET[f.key] ?? "Close the gap with the businesses near you",
    weight: f.weight,
  }));

  // Neighbourhood notes rank BELOW the operational gaps deliberately. "58% of adults here
  // hold a degree" shapes how you sell; "2 complaints have no reply" is something to do
  // this afternoon. Context should inform the plan, not crowd out the to-do list.
  const neighbourhood: Observation[] = describeNeighbourhood(local, national).map((n, i) => ({
    key: n.key,
    severity: "opportunity" as const,
    noticed: n.text,
    soWhat: n.soWhat,
    fixPrompt: `given that, what should I change about how I market to my area?`,
    fixLabel: "Use this in my marketing",
    stepTitle: "Market to the people who actually live here",
    // Descending within the group so the strongest signal leads, but all below the
    // operational findings, which start at 25.
    weight: 20 - i,
  }));

  return [...own, ...external, ...neighbourhood].sort((a, b) => b.weight - a.weight);
}

/** What the crew can actually DO about each market gap, an observation with no action
 *  attached is just a nag, and these are the ones most likely to sting. */
const FIX_FOR_MARKET: Record<string, string> = {
  "market:rating-below-peers": "help me raise my rating. Ask my happy customers for reviews",
  "market:thin-review-volume": "ask my customers for reviews so I have more of them",
  "market:rating-above-peers": "put my rating front and centre in my marketing",
  "market:no-website": "build me a landing page for my business",
  "market:competitor-edge": "build me a plan to close that gap with the practices near me",
  "market:review-gap-to-leader": "help me close the review gap with the market leader",
  "market:dense-cluster": "how do I stand out from the practices right next to me",
};
const STEP_TITLE_FOR_MARKET: Record<string, string> = {
  "market:rating-below-peers": "Close the rating gap with the practices near you",
  "market:thin-review-volume": "Build up your review count to match the area",
  "market:rating-above-peers": "Start using the fact that you're the best-rated option",
  "market:no-website": "Get a page worth sending people to",
  "market:competitor-edge": "Match what the better-rated places are known for",
  "market:review-gap-to-leader": "Close the review gap with the market leader",
  "market:dense-cluster": "Stand out from the practices on your doorstep",
};
const FIX_LABEL_FOR_MARKET: Record<string, string> = {
  "market:rating-below-peers": "Start fixing my rating",
  "market:thin-review-volume": "Ask for reviews",
  "market:rating-above-peers": "Use it in my marketing",
  "market:no-website": "Build me a page",
  "market:competitor-edge": "Plan how to close it",
  "market:review-gap-to-leader": "Close the review gap",
  "market:dense-cluster": "Help me stand out",
};
