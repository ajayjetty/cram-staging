/**
 * The growth loop, goals → strategy → prioritized opportunities → tasks → analytics → back.
 * See docs/GROWTH-LOOP-IMPLEMENTATION.md.
 *
 * This module owns everything EXCEPT the ranking itself (that's growthBrain.ts) and
 * the tRPC surface (routers.ts). Specifically:
 *
 *  - `deriveOpportunities`, the derivation that used to live inline in
 *    `dashboard.getOpportunities`. Moved here so BOTH the request path and the
 *    background scheduler can run it. (It lives here rather than in routers.ts
 *    because scheduler.ts already imports routers.ts; importing the other way
 *    would close an import cycle.)
 *  - `syncOpportunities`, upsert the derived set, close out what disappeared.
 *  - `buildOpportunityBoard`, what the Opportunities page renders, persisted
 *    scores merged in; when persistence is off or fails the derived list is shown, so the page can never
 *    regress below today's behaviour.
 *  - `captureOpportunityOutcomes`, the loop-back leg: a finished task stamps its
 *    opportunity with what it produced.
 *  - `runGrowthLoopTick`, the whole cycle on the scheduler's 60s tick, bounded.
 *
 * GOAL LINEAGE is the part with no prior art in this repo. Before this, an
 * opportunity's "goal" was a hard-coded display string ("Protect reputation") with
 * no connection to anything. Now every opportunity resolves a `goalKey` from the
 * business's OWN goal vocabulary, `businesses.goalKeys` when the owner set them,
 * otherwise the vertical's goals from server/verticals.ts (a coworking space gets
 * "fill seats"/"book more tours", a dental practice "book more patients"). That key
 * is stamped on the opportunity AND on the task it spawns, so work traces back to
 * the goal it serves and the brain can rank by goal fit.
 *
 * Multi-tenancy: every query here takes a businessId. There is no cross-tenant read.
 */
import { withBusinessScope } from "./tenant";
import { optionalRead } from "./notRead";
import {
  getActiveStrategy,
  getBusinessesByIds,
  getCallLogsByBusinessId,
  getCampaignSendsByBusinessId,
  getCampaignsByBusinessId,
  getCustomersByBusinessId,
  getMessagesForPartnerships,
  getOpportunitiesByBusinessId,
  getPartnershipsForBusiness,
  getRecentOpportunityOutcomes,
  getReviewResponsesByBusinessId,
  getReviewsByBusinessId,
  getSocialPostsByBusiness,
  getStrategyItems,
  getUncreditedLineageTasks,
  insertFeedItem,
  resolveUnseenOpportunities,
  setOpportunityScores,
  updateOpportunity,
  upsertOpportunities,
} from "./db";
import { appointmentRows } from "./appointmentBook";
import { pageRows } from "./pages";
import { liveOffers } from "./offers";
import { writeTask } from "./taskStore";
import type { Opportunity } from "../drizzle/schema";
import { soft } from "./_core/soft";
import { resolveVertical } from "./verticals";
import { starred } from "../shared/reviewWords";
import {
  applyRankings,
  growthBrainEnabled,
  growthLoopEnabled,
  heuristicScore,
  rankOpportunities,
  type RankableOpportunity,
} from "./growthBrain";

// ─── Goal vocabulary + lineage ───────────────────────────────────────────────

/** The intent an opportunity serves. Bridges "what this is" → "which goal it advances". */
export type GoalIntent = "reputation" | "acquire" | "retain" | "convert" | "visibility" | "community";

/**
 * The goal vocabulary for a business: the owner's own selected goals first (they
 * chose those words), then the vertical's, deduped. Never empty, `verticals.ts`
 * always resolves a profile.
 */
export function goalVocabulary(biz: { industry?: string | null; vertical?: string | null; name?: string | null; goalKeys?: string[] | null }): string[] {
  // `businesses.goalKeys`, a typed list of the keys he picked (0045).
  const raw = biz.goalKeys ?? [];
  const owner = raw
    .filter((g): g is string => typeof g === "string" && g.trim().length > 0)
    // Onboarding may store slugs ("more_customers"); render them as words.
    // parse-only: a stored slug's separators shown as spaces
    .map((g) => g.trim().replace(/[_-]+/g, " ").toLowerCase());
  const vertical = resolveVertical(biz).goals;
  const seen = new Set<string>();
  return [...owner, ...vertical].filter((g) => (seen.has(g) ? false : (seen.add(g), true)));
}

/**
 * The goal an opportunity serves, from its typed intent: one phrase per intent, built from the
 * vertical's audience. The owner's goal words are never read to pick one (rule 14, 10-16).
 */
export function resolveGoalKey(
  biz: { industry?: string | null; vertical?: string | null; name?: string | null; goalKeys?: string[] | null },
  intent: GoalIntent,
): string {
  const v = resolveVertical(biz);
  const canonical: Record<GoalIntent, string> = {
    reputation: "grow reviews",
    acquire: `get more ${v.audience}`,
    retain: `bring back past ${v.audience}`,
    convert: "convert more leads",
    visibility: "get found online",
    community: "grow the community",
  };
  return canonical[intent];
}

/** Title-case the first letter only, goal keys are phrases, not headlines. */
export function goalLabel(goalKey: string): string {
  return goalKey ? goalKey.charAt(0).toUpperCase() + goalKey.slice(1) : "";
}

/**
 * Opportunity `tool` → the `strategyItems.tool` vocabulary, for play lineage.
 * The strategy tool names map to themselves so callers that already speak that
 * vocabulary (the orchestrator's action map) can pass it straight through.
 */
const TOOL_TO_STRATEGY_TOOL: Record<string, string> = {
  email: "campaigns",
  sms: "campaigns",
  social: "social",
  reviews: "reviews",
  reviewRequests: "reviewRequests",
  microsite: "microsite",
  reception: "receptionist",
  geo: "geo",
  ads: "ads",
  campaigns: "campaigns",
  receptionist: "receptionist",
};

/** First open Game Plan play this opportunity would advance, or null. */
export function matchStrategyItem(
  tool: string | null | undefined,
  plays: Array<{ id: number; tool: string | null; status: string }>,
): number | null {
  const want = tool ? TOOL_TO_STRATEGY_TOOL[tool] : undefined;
  if (!want) return null;
  const hit = plays.find((p) => p.tool === want && p.status !== "done" && p.status !== "dismissed");
  return hit?.id ?? null;
}

/**
 * The play an opportunity advances.
 *
 * An opportunity that IS a play already knows its own id, matching it by tool
 * instead would point two different plays at whichever one happens to share a tool
 * and come first, which is what a live run against the Demo account actually did.
 * Everything else falls back to the tool match.
 */
export function resolveStrategyItemId(
  sourceRef: OppRef | null | undefined,
  tool: string | null | undefined,
  plays: Array<{ id: number; tool: string | null; status: string }>,
): number | null {
  if (sourceRef?.kind === "strategyItem" && sourceRef.id != null) return sourceRef.id;
  return matchStrategyItem(tool, plays);
}

/**
 * WHAT A DERIVED OPPORTUNITY WAS READ FROM: the kind of record, its #id, the #ids of several, how many. Kept on the row as
 * typed columns (opportunities.refKind, refId, refIds, refCount; step 6, 10-19), never one JSON value.
 */
export type OppRef = { kind: string; id?: number; ids?: number[]; count?: number };

/** A derived opportunity's ref as the row's typed columns. Pure. */
export function refColumns(r: OppRef): { refKind: string; refId: number | null; refIds: number[] | null; refCount: number | null } {
  return { refKind: r.kind, refId: r.id ?? null, refIds: r.ids?.length ? r.ids : null, refCount: r.count ?? null };
}

// ─── Derivation ──────────────────────────────────────────────────────────────

/** The owner-facing shape the Opportunities page renders. */
export type BoardOpp = {
  id: string; // display id, the persisted row id once it has one
  oppId: number | null; // persisted opportunities.id, or null in derive-only mode
  title: string;
  desc: string;
  goal: string; // display label for goalKey
  tool: string;
  value: string;
  link: string;
  state: string;
  reason?: string;
  /**
   * The loop, made visible. Without these the learning leg runs entirely in the dark:
   * an owner approves something, it completes, the outcome is recorded and fed back
   * into ranking, and nothing ever tells them any of that happened. `outcome` is the
   * plain-English result; `actedAt` is when they said yes, so the card can say
   * "you approved this 3 days ago → 12 replies sent".
   */
  outcome?: string;
  actedAt?: string;
  resolvedAt?: string;
};

/** A derived opportunity, before it's been persisted or scored. */
export type DerivedOpp = {
  type: string;
  /** Deterministic identity within a business, this is what makes a row durable. */
  sourceKey: string;
  sourceRef: OppRef;
  title: string;
  desc: string;
  goalKey: string;
  goalDisplay: string; // "" for retrospective/done cards, matching the existing UI
  /** Null: a play whose tool is not on file (Rule 4). */
  tool: string | null;
  value: string;
  link: string;
  state: string;
  count: number;
  ageDays: number;
  /** Retrospective summary ("Answered 12 calls"), shown, never persisted or ranked. */
  retrospective?: boolean;
};

export type DerivationResult = {
  derived: DerivedOpp[];
  hero: { name: string; goal: string; needsCount: number; oppCount: number };
  /** True only when EVERY source read succeeded, gates the auto-resolve sweep. */
  clean: boolean;
  plays: Array<{ id: number; title: string; description: string | null; tool: string | null; status: string }>;
  strategySummary: string | null;
};

type DeriveBusiness = {
  id: number;
  name: string;
  industry?: string | null;
  vertical?: string | null;
  googleRating?: string | null;
  goalKeys?: string[] | null;
};

/**
 * Derive the business's opportunities from its REAL current state. Pure read, no
 * writes, no LLM. This is the same logic the Opportunities page has always used,
 * now emitting stable identities + goal lineage alongside the display text.
 *
 * Every read is fail-soft: this feeds the post-login home page, and under a bare
 * Promise.all ONE dropped pooler connection blanked all 13 sections (see
 * server/_core/soft.ts). `clean` reports whether anything degraded, because a
 * degraded read looks exactly like "that work no longer exists" to the caller -
 * and acting on that would invent outcomes that never happened.
 */
export async function deriveOpportunities(biz: DeriveBusiness): Promise<DerivationResult> {
  const failed = new Set<string>();
  // soft() swallows the rejection (by design), so tap the promise BEFORE it to
  // record which source degraded, then hand the same promise to soft().
  const track = <T>(p: Promise<T>, empty: T, label: string): Promise<T> =>
    soft(
      p.catch((e) => {
        failed.add(label);
        throw e;
      }),
      empty,
      label,
    );

  const [campaigns, posts, responses, reviews, customers, calls, appts, offers, partners, strategy, plays, sites, sends] =
    await Promise.all([
      track(getCampaignsByBusinessId(biz.id), [], "campaigns"),
      track(getSocialPostsByBusiness(biz.id), [], "posts"),
      track(getReviewResponsesByBusinessId(biz.id), [], "reviewResponses"),
      track(getReviewsByBusinessId(biz.id), [], "reviews"),
      track(getCustomersByBusinessId(biz.id), [], "customers"),
      track(getCallLogsByBusinessId(biz.id), [], "calls"),
      track(appointmentRows(biz.id), [], "appointments"),
      track(liveOffers(biz.id), [], "offers"),
      track(getPartnershipsForBusiness(biz.id), [], "partnerships"),
      track(getActiveStrategy(biz.id), undefined, "strategy"),
      track(getStrategyItems(biz.id), [], "strategyItems"),
      track(pageRows(biz.id), [], "microsites"),
      track(getCampaignSendsByBusinessId(biz.id), [], "campaignSends"),
    ]);

  const now = Date.now();
  const within = (d: unknown, days: number) => !!d && now - new Date(d as string).getTime() <= days * 864e5;
  const ageOf = (d: unknown): number => (d ? Math.max(0, Math.round((now - new Date(d as string).getTime()) / 864e5)) : 0);
  const oldest = (ds: unknown[]): number => ds.reduce<number>((m, d) => Math.max(m, ageOf(d)), 0);
  const respondedIds = new Set(responses.map((r) => r.reviewId));
  const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;

  const goalFor = (intent: GoalIntent) => resolveGoalKey(biz, intent);

  const out: DerivedOpp[] = [];
  const add = (o: Omit<DerivedOpp, "goalDisplay" | "count" | "ageDays"> & { count?: number; ageDays?: number; goalDisplay?: string }) => {
    out.push({
      ...o,
      count: o.count ?? 1,
      ageDays: o.ageDays ?? 0,
      goalDisplay: o.goalDisplay ?? goalLabel(o.goalKey),
    });
  };

  // ── NEEDS YOUR YES (available, awaiting a human approval) ──
  // One card per unhappy review, carrying that review's id, so approving drafts the reply
  // for THAT review (draft_review_response drafts only for the reviewId it is passed).
  // A review given no stars is not called unhappy by its stars (rule 3).
  const unhappy = starred(reviews).filter((r) => r.rating <= 3 && !respondedIds.has(r.id));
  for (const r of unhappy)
    add({
      type: "review_reply",
      sourceKey: `review_reply:review:${r.id}`,
      sourceRef: { kind: "review", id: r.id },
      title: r.reviewerName ? `Reply to ${r.reviewerName}'s ${r.rating}-star review` : `Reply to a ${r.rating}-star review`,
      desc: "Your crew can draft a warm reply that owns the issue and wins the customer back.",
      goalKey: goalFor("reputation"),
      tool: "reviews",
      value: biz.googleRating ? `Holds your ${biz.googleRating}★` : "",
      link: "/reputation",
      state: "available",
      ageDays: oldest([r.createdAt]),
    });

  const draftReplies = responses.filter((r) => r.status === "draft");
  if (draftReplies.length)
    add({
      type: "review_reply_approve",
      sourceKey: "review_reply_approve:agg",
      sourceRef: { kind: "reviewResponse", ids: draftReplies.map((r) => r.id), count: draftReplies.length },
      title: `${n(draftReplies.length, "review reply", "review replies")} to approve`,
      desc: "Drafted responses to recent reviews are ready. Approve to post.",
      goalKey: goalFor("reputation"),
      tool: "reviews",
      value: "",
      link: "/reputation",
      state: "available",
      count: draftReplies.length,
      ageDays: oldest(draftReplies.map((r) => r.createdAt)),
    });

  const draftCamp = campaigns.filter((c) => c.status === "draft");
  // WHO THE DRAFTS REACH, ONLY WHEN KNOWN (D15): one draft's own audience, counted as its send counts it; none known, no figure.
  const reach = draftCamp.length === 1
    ? await (await import("./campaignHold")).campaignReach(biz.id, draftCamp[0] as { id: number; segmentId?: number | null }).catch((e: unknown) => { console.error(`[growth loop] biz=${biz.id} who campaign #${draftCamp[0].id} reaches was not read: ${(e as Error)?.message}`); return null; })
    : null;
  if (draftCamp.length)
    add({
      type: "send_campaign",
      sourceKey: "send_campaign:agg",
      sourceRef: { kind: "campaign", ids: draftCamp.map((c) => c.id), count: draftCamp.length },
      title: `Send ${n(draftCamp.length, "campaign", "campaigns")}`,
      desc: draftCamp[0]?.title ? `"${draftCamp[0].title}" is written and ready to go out.` : "Written and ready to send.",
      goalKey: goalFor("acquire"),
      tool: "email",
      value: reach != null ? `${reach} ${reach === 1 ? "person" : "people"}` : "",
      link: "/marketer",
      state: "available",
      count: draftCamp.length,
      ageDays: oldest(draftCamp.map((c) => c.createdAt)),
    });

  const draftPosts = posts.filter((p) => p.status === "draft" || p.status === "manual_required");
  if (draftPosts.length)
    add({
      type: "approve_posts",
      sourceKey: "approve_posts:agg",
      sourceRef: { kind: "socialPost", ids: draftPosts.map((p) => p.id), count: draftPosts.length },
      title: `Approve ${n(draftPosts.length, "social post", "social posts")}`,
      desc: "This week's posts are drafted with images and ready to schedule.",
      goalKey: goalFor("visibility"),
      tool: "social",
      value: `${draftPosts.length} queued`,
      link: "/social-media",
      state: "available",
      count: draftPosts.length,
      ageDays: oldest(draftPosts.map((p) => p.createdAt)),
    });

  const lapsed = customers.filter((c) => c.persona === "lapsed");
  if (lapsed.length)
    add({
      type: "win_back",
      sourceKey: "win_back:agg",
      sourceRef: { kind: "customer", count: lapsed.length },
      title: `Win back ${n(lapsed.length, "lapsed customer", "lapsed customers")}`,
      desc: "They drifted off. Your crew wrote a friendly come-back message with an incentive.",
      goalKey: goalFor("retain"),
      tool: "sms",
      value: `${lapsed.length} warm leads`,
      link: "/contacts",
      state: "available",
      count: lapsed.length,
    });

  // ── Email follow-ups (from real open/click data, docs/email-tracking §3.5) ──
  // Two distinct plays per sent campaign: nudge the people who opened but didn't act,
  // and re-approach the ones who never opened with a different subject. Only surfaced
  // once a campaign has actually been tracked (≥5 sends), so a 2-person test send
  // doesn't clutter the list. Approving builds a DRAFT, never an auto-send.
  const sendsByCampaign = new Map<number, typeof sends>();
  for (const s of sends) {
    if (s.status !== "sent") continue;
    const arr = sendsByCampaign.get(s.campaignId) ?? [];
    arr.push(s);
    sendsByCampaign.set(s.campaignId, arr);
  }
  // Every sent campaign that qualifies (10-19: only the 3 newest sent were looked at).
  for (const c of campaigns.filter((c) => c.status === "sent")) {
    const rows = sendsByCampaign.get(c.id) ?? [];
    if (rows.length < 5) continue; // too small to draw a conclusion from
    // "Opened but didn't act" = engaged with the email but never clicked through.
    const warm = rows.filter((r) => r.openedAt && !r.clickedAt).length;
    const cold = rows.filter((r) => !r.openedAt).length;
    if (warm >= 3)
      add({
        type: "followup_opened",
        sourceKey: `followup_opened:campaign:${c.id}`,
        sourceRef: { kind: "campaign", id: c.id, count: warm },
        title: `Follow up with ${n(warm, "person who opened", "people who opened")} "${c.title}"`,
        desc: "They read it but didn't click through. A short nudge to the same people usually converts a few.",
        goalKey: goalFor("convert"),
        tool: "email",
        value: `${warm} warm`,
        link: `/marketer?followUp=${c.id}&audience=opened`,
        state: "available",
        count: warm,
      });
    if (cold >= 3)
      add({
        type: "followup_unopened",
        sourceKey: `followup_unopened:campaign:${c.id}`,
        sourceRef: { kind: "campaign", id: c.id, count: cold },
        title: `${n(cold, "person never opened", "people never opened")} "${c.title}"`,
        desc: "The subject line probably didn't land. Your crew can rewrite it and re-send to just these people.",
        goalKey: goalFor("convert"),
        tool: "email",
        value: `${cold} unopened`,
        link: `/marketer?followUp=${c.id}&audience=not_opened`,
        state: "available",
        count: cold,
      });
  }

  // Catch-it nudge: pages now auto-publish, so prompt the owner to review the fresh ones (last 7d).
  // Rule 4: a page whose publish date is not on file is left out, never dated by when it was made.
  for (const s of sites.filter((s) => s.status === "published" && within(s.publishedAt, 7)))
    add({
      type: "microsite_review",
      sourceKey: `microsite_review:microsite:${s.id}`,
      sourceRef: { kind: "microsite", id: s.id },
      title: `Review your new landing page: ${s.title}`,
      desc: "It just went live on a Google-ready URL. Take a look, tweak the copy or take it down if it's not right.",
      goalKey: goalFor("visibility"),
      tool: "microsite",
      value: "just published",
      link: `/microsites?focus=${s.id}`,
      state: "available",
    });
  for (const s of sites.filter((s) => s.status === "draft"))
    add({
      type: "microsite_publish",
      sourceKey: `microsite_publish:microsite:${s.id}`,
      sourceRef: { kind: "microsite", id: s.id },
      title: `Publish your landing page: ${s.title}`,
      desc: "Drafted and ready. Publish to put it live on a Google-ready URL.",
      goalKey: goalFor("visibility"),
      tool: "microsite",
      value: "",
      link: `/microsites?focus=${s.id}`,
      state: "available",
      ageDays: ageOf(s.createdAt),
    });

  // ── IN MOTION (running now, no action needed) ──
  for (const o of offers)
    add({
      type: "offer_live",
      sourceKey: `offer_live:offer:${o.id}`,
      sourceRef: { kind: "offer", id: o.id },
      title: `Offer live: ${o.title}`,
      desc: "Promoted in your marketing and mentioned by reception while active.",
      goalKey: goalFor("convert"),
      tool: "offer",
      value: "live",
      link: "/offers",
      state: "in_progress",
    });
  for (const c of campaigns.filter((c) => c.status === "scheduled"))
    add({
      type: "campaign_scheduled",
      sourceKey: `campaign_scheduled:campaign:${c.id}`,
      sourceRef: { kind: "campaign", id: c.id },
      title: `Scheduled: ${c.title}`,
      desc: "Queued to send at its scheduled time.",
      goalKey: goalFor("acquire"),
      tool: "email",
      value: "scheduled",
      link: "/marketer",
      state: "in_progress",
    });
  // ── Co-marketing ────────────────────────────────────────────────────────────
  // An ON-platform partner has partnerName = null (their name lives on their own
  // business row), so reading p.partnerName alone renders "Co-marketing with null".
  // Resolve real names once, up front.
  const otherIdOf = (p: (typeof partners)[number]) =>
    p.partnerBusinessId ? (p.businessId === biz.id ? p.partnerBusinessId : p.businessId) : null;
  // ONE query for every counterpart, this runs on every dashboard load, so a
  // per-partner lookup would hammer a 5-connection pool.
  const partnerNameById = new Map<number, string>(
    (await track(getBusinessesByIds(partners.map(otherIdOf).filter((n): n is number => n != null)), [], "partnerBusinesses"))
      .map((b) => [b.id, b.name] as [number, string]),
  );
  const partnerLabel = (p: (typeof partners)[number]) => {
    const otherId = otherIdOf(p);
    return (otherId ? partnerNameById.get(otherId) : null) || p.partnerName || "a local partner";
  };

  // Unread thread messages, one query for every partnership.
  const partnerMsgs = await track(
    getMessagesForPartnerships(partners.filter((p) => p.partnerBusinessId).map((p) => p.id)),
    [], "partnershipMessages",
  );
  const unreadByPartnership = new Map<number, number>();
  for (const p of partners) {
    const lastRead = p.businessId === biz.id ? p.initiatorLastReadAt : p.partnerLastReadAt;
    const count = partnerMsgs.filter((m) =>
      m.partnershipId === p.id && m.senderBusinessId !== biz.id &&
      (!lastRead || new Date(m.createdAt) > new Date(lastRead))).length;
    if (count > 0) unreadByPartnership.set(p.id, count);
  }

  // NEEDS YOUR YES, someone is waiting on the owner.
  for (const p of partners) {
    if (p.status === "active" || p.status === "declined") continue;
    const iAmInitiator = p.businessId === biz.id;
    const iConfirmed = !!(iAmInitiator ? p.initiatorConfirmedAt : p.partnerConfirmedAt);
    const label = partnerLabel(p);

    // They proposed to YOU and you haven't answered.
    if (!iAmInitiator && p.proposalSentAt && !iConfirmed)
      add({
        type: "partnership_proposal_in",
        sourceKey: `partnership_proposal_in:partnership:${p.id}`,
        sourceRef: { kind: "partnership", id: p.id },
        title: `${label} wants to co-market with you`,
        desc: "Read their proposal, discuss any changes, then confirm if you want to team up.",
        goalKey: goalFor("community"),
        tool: "co-marketing",
        value: "proposal",
        link: "/co-marketing",
        state: "available",
        ageDays: ageOf(p.proposalSentAt),
      });

    // You drafted a pitch but never actually reached out, it does nothing sitting there.
    if (iAmInitiator && p.proposalMessage && !p.proposalSentAt)
      add({
        type: "partnership_draft_unsent",
        sourceKey: `partnership_draft_unsent:partnership:${p.id}`,
        sourceRef: { kind: "partnership", id: p.id },
        title: p.partnerBusinessId ? `Send your proposal to ${label}` : `Reach out to ${label}`,
        desc: "The pitch is drafted and waiting. It does nothing until it reaches them.",
        goalKey: goalFor("community"),
        tool: "co-marketing",
        value: "draft",
        link: "/co-marketing",
        state: "available",
        ageDays: ageOf(p.createdAt),
      });
  }

  // Unread replies, whether or not the partnership is official yet.
  for (const [pid, count] of Array.from(unreadByPartnership.entries())) {
    const p = partners.find((x) => x.id === pid);
    if (!p) continue;
    add({
      type: "partnership_unread",
      sourceKey: `partnership_unread:partnership:${pid}`,
      sourceRef: { kind: "partnership", id: pid },
      title: `${n(count, "new message", "new messages")} from ${partnerLabel(p)}`,
      desc: "They replied about your co-marketing partnership.",
      goalKey: goalFor("community"),
      tool: "co-marketing",
      value: String(count),
      link: "/co-marketing",
      state: "available",
      count,
    });
  }

  for (const p of partners.filter((p) => p.status === "active"))
    add({
      type: "partnership_active",
      sourceKey: `partnership_active:partnership:${p.id}`,
      sourceRef: { kind: "partnership", id: p.id },
      title: `Co-marketing with ${partnerLabel(p)}`,
      desc: "A cross-promotion is live. Their customers meet yours and vice-versa.",
      goalKey: goalFor("community"),
      tool: "co-marketing",
      value: "active",
      link: "/co-marketing",
      state: "in_progress",
    });

  // ── DONE (recently, last 45d, so it isn't empty on a quiet week) ──
  // Retrospective SUMMARIES, not units of work: they have no lifecycle, nothing to
  // approve and no outcome to capture, so they're rendered but never persisted or
  // ranked. Persisting them would create rows that can never resolve and would
  // pollute the brain's input with things nobody can act on.
  const doneCard = (type: string, title: string, desc: string, tool: string, link: string, intent: GoalIntent) =>
    add({
      type,
      sourceKey: `${type}:agg`,
      sourceRef: { kind: "summary" },
      title,
      desc,
      goalKey: goalFor(intent),
      goalDisplay: "", // the existing UI shows no goal badge on "done" cards
      tool,
      value: "",
      link,
      state: "done",
      retrospective: true,
    });
  const recentCalls = calls.filter((c) => within(c.createdAt, 45)).length;
  if (recentCalls) doneCard("done_calls", `Answered ${n(recentCalls, "call", "calls")}`, "Every caller logged to your contacts. Nothing slipped.", "reception", "/receptionist", "convert");
  // Rule 4: a post whose posted date is not on file is left out of the count (never dated by when it was made), and said.
  const recentPosts = posts.filter((p) => p.status === "posted" && within(p.postedAt, 45)).length;
  const undatedPosts = posts.filter((p) => p.status === "posted" && p.postedAt == null).length;
  if (recentPosts) doneCard("done_posts", `Published ${n(recentPosts, "social post", "social posts")}`, `On brand, on schedule.${undatedPosts ? ` Not counted: ${n(undatedPosts, "post", "posts")} with no posted date on file.` : ""}`, "social", "/social-media", "visibility");
  // parse-only: checks a typed status enum
  const recentAppts = appts.filter((a) => ["completed", "confirmed"].includes(a.status ?? "") && within(a.createdAt, 45)).length;
  if (recentAppts) doneCard("done_appointments", `Booked ${n(recentAppts, "appointment", "appointments")}`, "Confirmed and reminded automatically.", "reception", "/appointments", "convert");
  const postedReplies = responses.filter((r) => r.status === "posted" || r.status === "approved").length;
  if (postedReplies) doneCard("done_reviews", `Replied to ${n(postedReplies, "review", "reviews")}`, "Thoughtful responses posted for you.", "reviews", "/reputation", "reputation");

  // ── WHAT'S NEXT (the Game Plan, strategic moves the owner hasn't started) ──
  for (const p of plays)
    add({
      type: "play",
      sourceKey: `play:strategyItem:${p.id}`,
      sourceRef: { kind: "strategyItem", id: p.id },
      title: p.title,
      desc: p.description ?? "",
      goalKey: goalFor(playIntent(p.tool)),
      goalDisplay: p.title, // the plan's own wording is the most meaningful label here
      tool: p.tool, // Rule 4: a play whose tool is not on file stays unknown
      value: "",
      link: "/assistant",
      state: "next",
      ageDays: ageOf(p.createdAt),
    });

  const needsCount = out.filter((o) => o.state === "available").length;
  return {
    derived: out,
    hero: {
      name: biz.name,
      goal: strategy?.summary ?? "not on file", // Rule 4: never a play's description in its place
      needsCount,
      oppCount: needsCount + out.filter((o) => o.state === "in_progress" || o.state === "next").length,
    },
    clean: failed.size === 0,
    plays: plays.map((p) => ({ id: p.id, title: p.title, description: p.description, tool: p.tool, status: p.status })),
    strategySummary: strategy?.summary ?? null,
  };
}

/** Which goal a Game Plan play serves, inferred from the tool it uses. */
function playIntent(tool: string | null | undefined): GoalIntent {
  switch (tool) {
    case "reviews":
    case "reviewRequests":
      return "reputation";
    case "geo":
    case "microsite":
    case "social":
      return "visibility";
    case "receptionist":
      return "convert";
    default:
      return "acquire";
  }
}

// ─── Persistence ─────────────────────────────────────────────────────────────

/**
 * Upsert the derived set and close out anything that stopped being real.
 *
 * Returns the stored rows keyed by sourceKey. Any failure returns null so the
 * caller can fall back to pure derive-on-read, persistence is an enhancement,
 * never a dependency of the page rendering.
 */
export async function syncOpportunities(
  businessId: number,
  derived: DerivedOpp[],
  opts: { clean: boolean; plays: Array<{ id: number; tool: string | null; status: string }> },
): Promise<Map<string, Opportunity> | null> {
  try {
    // Retrospective summaries are display-only, see deriveOpportunities.
    const persistable = derived.filter((d) => !d.retrospective);
    // Timestamp taken BEFORE the write so the sweep below can distinguish "row we
    // just refreshed" from "row this derivation didn't produce".
    const cutoff = new Date(Date.now() - 1000);

    await upsertOpportunities(
      businessId,
      persistable.map((d) => ({
        businessId,
        type: d.type,
        sourceKey: d.sourceKey,
        ...refColumns(d.sourceRef),
        title: d.title.slice(0, 512),
        description: d.desc,
        tool: d.tool?.slice(0, 48) ?? null,
        value: d.value.slice(0, 160),
        link: d.link, // a text column: the whole address
        state: d.state,
        goalKey: d.goalKey.slice(0, 120),
        strategyItemId: resolveStrategyItemId(d.sourceRef, d.tool, opts.plays),
      })),
    );

    // Only sweep after a CLEAN derivation: a degraded read makes real work look
    // like it vanished, and we'd record an outcome that never happened.
    if (opts.clean) {
      await resolveUnseenOpportunities(businessId, cutoff).catch((e) => {
        console.error("[growthLoop] sweep failed:", (e as Error)?.message);
        return 0;
      });
    }

    const stored = await getOpportunitiesByBusinessId(businessId);
    return new Map(stored.map((o) => [o.sourceKey, o]));
  } catch (err) {
    console.error("[growthLoop] syncOpportunities failed (falling back to derive-on-read):", (err as Error)?.message ?? err);
    return null;
  }
}

// ─── The board (what the page renders) ───────────────────────────────────────

export type OpportunityBoard = {
  hero: { name: string; goal: string; needsCount: number; oppCount: number } | null;
  needs: BoardOpp[];
  motion: BoardOpp[];
  done: BoardOpp[];
  next: BoardOpp[];
};

/**
 * Build the Opportunities page payload.
 *
 * With the loop ON: derive → upsert → read back → sort each bucket by the brain's
 * score. With it OFF (or if any part of persistence fails): the derived list, in
 * derivation order, byte-for-byte today's behaviour. That is deliberate
 * and load-bearing: this is the post-login home, and it must never render worse
 * than it did before the loop existed.
 */
export async function buildOpportunityBoard(biz: DeriveBusiness): Promise<OpportunityBoard> {
  const { derived, hero, clean, plays } = await deriveOpportunities(biz);

  let stored: Map<string, Opportunity> | null = null;
  if (growthLoopEnabled()) {
    stored = await syncOpportunities(biz.id, derived, { clean, plays });
  }

  // A stored row that the owner already approved outranks the derivation's view of
  // it: the campaign is still a draft, but the owner has said yes, so it belongs in
  // "In motion", not back in "Needs your yes".
  const stateOf = (d: DerivedOpp): string => {
    const row = stored?.get(d.sourceKey);
    return row && row.state !== "available" ? row.state : d.state;
  };
  // A row the brain hasn't reached yet still gets a sensible place via the
  // deterministic baseline, so a freshly-persisted board isn't in arbitrary order.
  const scoreOf = (d: DerivedOpp): number => stored?.get(d.sourceKey)?.score ?? heuristicScore(d);

  let seq = 0;
  const toBoard = (d: DerivedOpp): BoardOpp => {
    const row = stored?.get(d.sourceKey);
    return {
      id: row ? `opp_${row.id}` : `opp_${++seq}`,
      oppId: row?.id ?? null,
      title: row?.title ?? d.title,
      desc: row?.description ?? d.desc,
      goal: d.goalDisplay,
      tool: d.tool ?? "not on file",
      value: d.value,
      link: row?.link ?? d.link,
      state: stateOf(d),
      reason: row?.reason ?? undefined,
      // Only meaningful once the loop has actually closed on this row.
      outcome: row?.outcomeStatus ? describeOutcome(row) : undefined,
      actedAt: row?.actedAt ? new Date(row.actedAt).toISOString() : undefined,
      resolvedAt: row?.resolvedAt ? new Date(row.resolvedAt).toISOString() : undefined,
    };
  };

  // Sort by score, then by derivation order, a stable, explainable ordering even
  // when every score is the default 0 (nothing has been ranked yet).
  //
  // With no stored rows (loop off, or persistence degraded) we keep the ORIGINAL
  // derivation order untouched. That's what makes the flag a clean switch: off is
  // provably the pre-loop page, not "the pre-loop page plus a re-sort".
  const ordered = !stored
    ? derived
    : derived
        .map((d, idx) => ({ d, idx }))
        .sort((a, b) => scoreOf(b.d) - scoreOf(a.d) || a.idx - b.idx)
        .map(({ d }) => d);

  const bucket = (state: string) => ordered.filter((d) => stateOf(d) === state).map(toBoard);

  const needs = bucket("available");
  const motion = bucket("in_progress");
  const next = bucket("next");
  // Recount from the FINAL buckets, not the derivation: approving something moves it
  // out of "needs your yes", and the hero counter has to agree with the list under it.
  return {
    hero: { ...hero, needsCount: needs.length, oppCount: needs.length + motion.length + next.length },
    needs,
    motion,
    done: bucket("done"),
    next,
  };
}

// ─── Ranking pass ────────────────────────────────────────────────────────────

/**
 * How long a set of scores stays fresh. Goals, the plan and the analytics the brain
 * reads all drift slowly, so a daily re-rank keeps rankings honest without paying to
 * re-derive an unchanged answer.
 */
export const RANK_REFRESH_MS = 20 * 60 * 60 * 1000; // 20h, under a day, so it lands at varying times

/**
 * Should we spend an LLM call on this business right now?
 *
 * The loop's scheduler reaches every business every few minutes, and ranking used to
 * run unconditionally on each pass: 29 businesses ≈ 4,300 LLM calls a day, almost all
 * of them re-deriving an identical answer for data nobody had touched, including
 * overnight with no one logged in.
 *
 * Two things genuinely justify the spend:
 *   1. NEW WORK APPEARED, an open opportunity has never been scored. It would
 *      otherwise sort last (or arbitrarily) and the page would look wrong.
 *   2. THE SCORES ARE STALE, older than RANK_REFRESH_MS, so goal/plan/outcome changes
 *      eventually get reflected even when the opportunity set itself is static.
 *
 * Anything else is a no-op. Exported so the decision is directly testable rather than
 * inferred from call counts.
 */
export function shouldRank(
  open: Array<{ score?: number | null; scoredAt?: Date | string | null }>,
  now = Date.now(),
): { rank: boolean; why: "new-work" | "stale" | "up-to-date" } {
  if (open.length === 0) return { rank: false, why: "up-to-date" };
  if (open.some((o) => o.score == null)) return { rank: true, why: "new-work" };
  let newest = 0;
  for (const o of open) {
    const t = o.scoredAt ? new Date(o.scoredAt).getTime() : 0;
    if (t > newest) newest = t;
  }
  // No timestamp at all = scored before this column existed; treat as stale once.
  if (!newest || now - newest > RANK_REFRESH_MS) return { rank: true, why: "stale" };
  return { rank: false, why: "up-to-date" };
}

/**
 * Score the business's open opportunities and write the scores back. Safe to call
 * repeatedly; no-ops when the loop is off, there's nothing open, or nothing has
 * changed since the last ranking (see `shouldRank`).
 */
export async function rankBusinessOpportunities(
  biz: DeriveBusiness,
  opts: { analytics?: string | null; force?: boolean } = {},
): Promise<number> {
  if (!growthLoopEnabled()) return 0;
  try {
    const [stored, outcomes, plays, strategy] = await Promise.all([
      soft(getOpportunitiesByBusinessId(biz.id), [], "opportunities"),
      soft(getRecentOpportunityOutcomes(biz.id), [], "opportunityOutcomes"),
      soft(getStrategyItems(biz.id), [], "strategyItems"),
      soft(getActiveStrategy(biz.id), undefined, "strategy"),
    ]);
    const open = stored.filter((o) => o.state === "available" || o.state === "next" || o.state === "in_progress");
    if (open.length === 0) return 0;

    // Don't pay to re-derive an answer nothing has invalidated. `force` exists for an
    // explicit owner-triggered re-rank; the scheduler never sets it.
    const verdict = shouldRank(open as Array<{ score?: number | null; scoredAt?: Date | string | null }>);
    if (!opts.force && !verdict.rank) return 0;

    const rankable: RankableOpportunity[] = open.map((o) => ({
      sourceKey: o.sourceKey,
      type: o.type,
      title: o.title,
      goalKey: o.goalKey,
      tool: o.tool,
      value: o.value,
      state: o.state,
      count: o.refCount != null && o.refCount > 0 ? o.refCount : 1,
      ageDays: Math.max(0, Math.round((Date.now() - new Date(o.createdAt).getTime()) / 864e5)),
    }));

    const rankings = growthBrainEnabled()
      ? await rankOpportunities(
          {
            businessName: biz.name,
            goals: goalVocabulary(biz),
            strategySummary: strategy?.summary ?? null,
            plays: plays.filter((p) => p.status !== "done" && p.status !== "dismissed").map((p) => ({ title: p.title, tool: p.tool, status: p.status })),
            analytics: opts.analytics ?? null,
            outcomes: outcomes.map((o) => ({ type: o.type, title: o.title, outcome: describeOutcome(o) })),
          },
          rankable,
        )
      : new Map();

    const scored = applyRankings(rankable, rankings);
    const byKey = new Map(open.map((o) => [o.sourceKey, o.id]));
    await setOpportunityScores(
      biz.id,
      scored
        .map((s) => ({ id: byKey.get(s.sourceKey), score: s.score, reason: s.reason }))
        .filter((s): s is { id: number; score: number; reason: string | null } => typeof s.id === "number"),
    );
    return scored.length;
  } catch (err) {
    // The direct error goes to the owner's feed, and no scores are recorded: the ranking call
    // comes before the write, so a failed call writes nothing (the owner, 10-05).
    const why = String((err as Error)?.message ?? err);
    console.error("[growthLoop] ranking pass failed:", why);
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "system",
      content: `Ranking your opportunities failed: ${why}`,
      metadata: { source: "growth_ranking", link: "/opportunities", cta: "See opportunities" },
    } as never).catch((e: any) => console.error("[growthLoop] feed note failed:", e?.message));
    return 0;
  }
}

/** One-line human summary of a stored outcome (its typed columns), for the brain's history block. */
export function describeOutcome(o: { outcomeStatus?: string | null; outcomeDetail?: string | null }): string {
  const status = o.outcomeStatus || "not on file"; // Rule 4: an outcome not on file is never said as completed
  const detail = o.outcomeDetail ? `: ${o.outcomeDetail}` : "";
  return `${status}${detail}`;
}

// ─── Loop back: capture outcomes ─────────────────────────────────────────────

/**
 * The learning leg. Walks tasks that carry `opportunityId` and have finished, and
 * stamps both sides: the task gets its outcome, the opportunity gets the same
 * outcome plus `resolvedAt`. That's what the brain reads next time it ranks.
 *
 * Idempotent, `getUncreditedLineageTasks` only returns tasks with a null outcome,
 * so a task is credited exactly once.
 */
export async function captureOpportunityOutcomes(businessId: number): Promise<number> {
  let credited = 0;
  try {
    const finished = await getUncreditedLineageTasks(businessId);
    for (const task of finished) {
      const status = task.status === "done" ? "completed" as const : "escalated" as const;
      const detail = task.status === "done" ? `Task "${task.title}" completed.` : `Task "${task.title}" needed a human and was escalated.`;
      const at = new Date();
      // What it came to, on the task's typed columns (step 6), through the task's store.
      await writeTask(businessId, task.id, { outcomeStatus: status, outcomeDetail: detail, outcomeAt: at }, { op: "credit" });
      if (task.opportunityId) {
        await updateOpportunity(task.opportunityId, businessId, {
          outcomeStatus: status, outcomeDetail: detail, outcomeTaskId: task.id, outcomeGoalKey: task.goalKey ?? null, outcomeVia: null, outcomeAction: null, outcomeAt: at,
          state: task.status === "done" ? "done" : "available",
          resolvedAt: task.status === "done" ? new Date() : null,
        }).catch((e) => console.error("[growthLoop] outcome stamp failed:", (e as Error)?.message));
      }
      credited++;
    }
  } catch (err) {
    console.error("[growthLoop] captureOpportunityOutcomes failed:", (err as Error)?.message ?? err);
  }
  return credited;
}

/**
 * What the crew can actually GO AND DO when the owner approves an opportunity.
 *
 * Approving used to spawn a task with no `scheduledAction`, which meant the executor
 * (`runDueScheduledActions`) had nothing to run: the task sat "pending" forever and the
 * opportunity sat "In motion" forever. Approving was a bookmark, not a work order.
 *
 * ⚠️ THE SAFETY RULE, and why so few declare one (a capability's `forOpportunity`):
 * approving means "prepare this for me", NEVER "send it". Every action here produces a
 * DRAFT or a REPORT that the owner still reviews (the declaration check refuses an outbound one). Actions that put something in front
 * of a customer, send_campaign, send_review_requests, approve_review_response (which
 * posts publicly), publishing a page, are deliberately ABSENT. Those keep their
 * existing human-in-the-loop gate, and their opportunities still behave as they do
 * today: approving records the decision and takes the owner to the tool.
 *
 * An opportunity type that isn't here is not broken, it just has no safe automation,
 * and gets the old navigate-and-record behaviour.
 */
export async function autoActionFor(
  type: string,
  sourceRef: { id: number | null },
): Promise<{ action: string; args: Record<string, unknown> } | null> {
  // Each is its declaration's `forOpportunity` (server/capabilities/define.ts): an unanswered unhappy review drafts a reply
  // to THAT review (posting it still needs a human yes); "how visible are we?" runs the AI search check. A declaration
  // check refuses an outbound one.
  const { HORIZONTAL_CAPABILITIES } = await import("./capabilities/horizontal");
  const cap = HORIZONTAL_CAPABILITIES.find((c) => c.forOpportunity?.type === type);
  return cap?.forOpportunity ? { action: cap.name, args: cap.forOpportunity.args(sourceRef) } : null;
}

/**
 * The command bar's half of the loop back.
 *
 * When the owner says "send that campaign" in chat, the work happens through the
 * orchestrator, not through the Opportunities page, but it still finishes the same
 * opportunity, and the brain should learn from it. This is the growth-loop
 * counterpart to `completePlayForAction` (which advances the Game Plan play);
 * it lives here rather than beside it because server/businessContext.ts belongs to
 * another workstream. Best-effort and silent on failure, it must never affect the
 * owner's reply.
 */
export async function recordActionOutcome(businessId: number, action: string, detail: string): Promise<void> {
  if (!growthLoopEnabled()) return;
  // Which open opportunity types this action finishes: its declaration's `resolves` (server/capabilities/define.ts). Most
  // actions CREATE work rather than finish it; everything not declared is still caught by the disappearance sweep in
  // syncOpportunities; this carries the real detail ("emailed 42 customers") instead of "no longer present".
  const { anyCapability } = await import("./capabilities/registry");
  const types = anyCapability(action)?.resolves;
  if (!types?.length) return;
  try {
    const stored = await getOpportunitiesByBusinessId(businessId);
    // parse-only: checks a typed opportunity-type enum
    const open = stored.filter((o) => types.includes(o.type) && o.state !== "done" && !o.resolvedAt);
    for (const o of open) {
      await updateOpportunity(o.id, businessId, {
        state: "done",
        resolvedAt: new Date(),
        outcomeStatus: "completed",
        // parse-only: collapses whitespace
        outcomeDetail: detail.replace(/\s+/g, " ").trim() || `Completed via ${action}.`,
        outcomeTaskId: null,
        outcomeGoalKey: null,
        outcomeVia: "orchestrator",
        outcomeAction: action.slice(0, 64),
        outcomeAt: new Date(),
      });
    }
  } catch (err) {
    console.error("[growthLoop] recordActionOutcome failed:", (err as Error)?.message ?? err);
  }
}

// ─── The driver ──────────────────────────────────────────────────────────────

/**
 * One business's full cycle: refresh + persist opportunities → rank them → capture
 * outcomes from finished work. Called by the scheduler; safe to call on demand.
 *
 * NOTE on "advance in-progress tasks": the doc lists that as a separate loop step,
 * but the scheduler ALREADY does it, `runDueScheduledActions()` is the first thing
 * in tick() and is exactly that mechanism (a task carrying a `scheduledAction`
 * executes when due). Adding a second advancement path would race it, so the loop
 * deliberately does not have one; it feeds that existing engine instead by spawning
 * tasks with lineage.
 */
/**
 * One business's pass through the loop.
 *
 * `rank` defaults FALSE for the scheduler. Deriving, syncing and crediting outcomes are
 * pure database work and cost nothing, so they're worth doing in the background for any
 * active account. RANKING costs an LLM call, and paying for it on a timer means paying
 * to re-order a page nobody has open, including overnight. So the ranking is triggered
 * by someone actually opening the Opportunities page instead (see `dashboard.
 * getOpportunities`), which makes the spend proportional to people, not to rows.
 */
export async function runGrowthLoopForBusiness(
  biz: DeriveBusiness,
  opts: { analytics?: string | null; rank?: boolean } = {},
): Promise<{ derived: number; ranked: number; credited: number }> {
  const { derived, clean, plays } = await deriveOpportunities(biz);
  await syncOpportunities(biz.id, derived, { clean, plays });
  const ranked = opts.rank ? await rankBusinessOpportunities(biz, opts) : 0;
  const credited = await captureOpportunityOutcomes(biz.id);
  return { derived: derived.length, ranked, credited };
}

/** How many businesses one tick will process. Bounded so a large account list can
 *  never turn the 60s tick into a runaway job (each business costs ~14 reads + at
 *  most one small LLM call). The cursor rotates, so every business is reached. */
export const LOOP_BUSINESSES_PER_TICK = 3;
let cursor = 0;

/** Round-robin slice of the business list for this tick. Exported for testing. */
export function selectLoopBatch<T>(all: T[], start: number, size: number): { batch: T[]; next: number } {
  if (all.length === 0) return { batch: [], next: 0 };
  const batch: T[] = [];
  for (let i = 0; i < Math.min(size, all.length); i++) batch.push(all[(start + i) % all.length]);
  return { batch, next: (start + batch.length) % all.length };
}

/**
 * The scheduler's entry point. No-op unless GROWTH_LOOP=on.
 * Errors are contained per business so one bad account can't stall the tick.
 */
export async function runGrowthLoopTick(
  loadBusinesses: () => Promise<DeriveBusiness[]>,
  buildAnalytics?: (biz: DeriveBusiness) => Promise<string | null>,
): Promise<number> {
  if (!growthLoopEnabled()) return 0;
  let processed = 0;
  try {
    const all = await loadBusinesses();
    const { batch, next } = selectLoopBatch(all, cursor, LOOP_BUSINESSES_PER_TICK);
    cursor = next;
    for (const biz of batch) await withBusinessScope(biz.id, async () => {
      try {
        const analytics = buildAnalytics ? (await buildAnalytics(biz).catch((e) => optionalRead(`the analytics summary for the growth loop (business ${biz.id})`, e))) ?? null : null;
        const r = await runGrowthLoopForBusiness(biz, { analytics });
        processed++;
        if (r.ranked || r.credited) {
          console.log(`[GrowthLoop] biz #${biz.id}: ${r.derived} derived, ${r.ranked} ranked, ${r.credited} outcome(s) captured.`);
        }
      } catch (err) {
        console.error(`[GrowthLoop] business #${biz.id} failed:`, (err as Error)?.message ?? err);
      }
    });
  } catch (err) {
    console.error("[GrowthLoop] tick failed:", (err as Error)?.message ?? err);
  }
  return processed;
}
