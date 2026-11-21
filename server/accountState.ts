// The account assessor, state before strategy (PLAN-playbook-library.md, P2).
//
// A deterministic scorecard built ONLY from rows we already hold: no LLM calls, no
// billed APIs, no network. The same account always assesses the same, which is the
// whole point, it's what lets Tarrow Realty's plan start with "website + GBP + first
// reviews" while Sound Urrow Work's starts elsewhere, on facts instead of vibes.
// The picker (P3) reads the endpoint shape `{ flags, gaps }` and ranks subgoal cards
// by gap severity (BUILD-BRIEF-playbook-catalog.md).
//
// Pattern (same as fastAnswers.ts): derivation is PURE, `buildFlags` and `deriveGaps`
// take plain data and a clock, and the DB reads live in `assessAccount`. So the
// ranking is unit-testable without a database; see accountState.test.ts.

import {
  getAdStrategiesByBusinessId,
  getBusinessById,
  getCampaignsByBusinessId,
  getCustomersByBusinessId,
  getLatestActivityLogByAction,
  getReviewsByBusinessId,
  getSocialPostsByBusiness,
  getTacticHistoryByBusiness,
  getTasksByBusiness,
} from "./db";
import { appointmentRows } from "./appointmentBook";
import { pageRows } from "./pages";
import { liveOffers } from "./offers";
import { liveBlocks } from "./livePage";
import { soft } from "./_core/soft";
import { averageStars } from "../shared/reviewWords";

// ─── Thresholds, every one named, with the reason it sits where it does ─────────

/** A GEO scan older than this is stale, monthly re-scan is the catalog's own cadence (tactic 40). */
export const GEO_STALE_DAYS = 30;
/** At or below this, AI engines mostly can't find the business, visibility is a problem, not a
 *  tune-up. Inclusive on purpose: a 40 IS the "not found on two of three engines" profile. */
export const GEO_LOW_SCORE = 40;
/** Under ~10 reviews a listing reads unproven; "first 10 reviews" is the seed plan's own bar. */
export const REVIEWS_THIN_BELOW = 10;
/** Under 25 contacts an email campaign can't produce a result worth reading, build the list first. */
export const LIST_THIN_BELOW = 25;
/** A list not mailed in two months is going cold: opens drop and bounces climb from here. */
export const EMAIL_ACTIVE_DAYS = 60;
/** A feed with nothing new in a month reads abandoned, to customers and to the engines that crawl it. */
export const SOCIAL_ACTIVE_DAYS = 30;
/** No appointment created or held in two months means the booking rail isn't in real use. */
export const BOOKING_ACTIVE_DAYS = 60;
/** Below this on-page score, basic SEO signals are failing (seoReadiness passes ~everything at 80+). */
export const WEBSITE_AUDIT_LOW = 60;

// ─── The scorecard ───────────────────────────────────────────────────────────────

export type AccountFlags = {
  hasWebsite: boolean;
  /** Latest run_website_audit score (0-100); null if an audit never ran. */
  websiteAuditScore: number | null;
  /** GEO visibility score (0-100); null if AI search was never scanned. */
  geoScore: number | null;
  /** True when the last scan is older than GEO_STALE_DAYS, or never happened. */
  geoStale: boolean;
  /** The number the owner means: their Google listing count, never understated by a partial sync; null when the listing count is not on file. */
  reviewCount: number | null;
  /** Google listing rating, else the average of synced reviews; null when there's neither. */
  rating: number | null;
  reviewsThin: boolean;
  listSize: number;
  listThin: boolean;
  /** Any campaign actually sent within EMAIL_ACTIVE_DAYS. */
  emailActive: boolean;
  /** Any social post published within SOCIAL_ACTIVE_DAYS. */
  socialActive: boolean;
  /** Any ad strategy exists at all (drafts count, planning is the signal here). */
  adsPlanned: boolean;
  /** Any appointment created or held within BOOKING_ACTIVE_DAYS. */
  bookingActive: boolean;
  micrositesCount: number;
  /** A live offer exists right now (status active and inside its date window). */
  offersActive: boolean;
  onboarded: boolean;

  // ── Saturation, "is this still worth doing", not just "can it run" ──
  // Every rule above is a prerequisite gate; without these a settled account was offered
  // MORE steps than a bare one (17 on Improve SEO), because nothing said "already done".
  /** Catalog rows the crew (or the owner) has finished for this business: tacticKey → ISO
   *  time of the latest done/skipped goal step carrying it. Read by the starter so a tactic
   *  completed inside its own window is not proposed again. */
  completedTactics: Record<string, string>;
  /** The goal that did it (the latest one), so a card can link "see what the crew did". */
  completedTacticGoals: Record<string, number>;
  /** Recurring rows that already have a pending job on the scheduler, the job carries them. */
  scheduledTactics: string[];
  /** ISO time the keyword map was last built (row 7); null when none exists. */
  keywordMapAt: string | null;
  /** Published hosted pages still missing a meta description, an H1 or a target phrase -
   *  what the on-page rewrite (row 9) has left to do. */
  pagesWithOnPageGaps: number;
  /** ISO time of the last website audit; null when never run. */
  websiteAuditAt: string | null;
  /** The Live Page exists, at least one block published (row 3 is done). */
  hasLivePage: boolean;
  /** Google Business Profile connected (rows 14/15 can write; without it they can only report). */
  gmbConnected: boolean;
};

/**
 * Gap severity, in plain words:
 *   3, foundation missing: blocks other strategies from working at all.
 *   2, a core channel is dark: the machinery exists but isn't producing.
 *   1, tune-up: worth doing, never the reason a plan starts.
 */
export type Gap = { key: string; label: string; severity: 1 | 2 | 3; subgoal: string };

// The minimal row shapes the pure builder reads, callers pass real drizzle rows,
// tests pass plain objects (the fastAnswers contract).
export type AccountData = {
  biz: {
    website?: string | null;
    googleRating?: string | number | null;
    googleReviewCount?: number | null;
    geoScore?: number | null;
    geoScoreUpdatedAt?: Date | null;
    onboardingCompletedAt?: Date | null;
    /** When his keyword map was built (businesses.keywordMapAt). */
    keywordMapAt?: Date | string | null;
    /** How many blocks his Live Page holds (livePage.ts liveBlocks). */
    liveBlockCount?: number;
    gmbConnectedAt?: Date | null;
  };
  reviews: Array<{ rating: number | null }>;
  customers: Array<unknown>;
  campaigns: Array<{ status?: string | null; sentAt?: Date | null }>;
  socialPosts: Array<{ status?: string | null; postedAt?: Date | null }>;
  /** Rows may carry the on-page fields; tests pass bare placeholders and get zero gaps. */
  microsites: Array<unknown>;
  appointments: Array<{ createdAt?: Date | null; startsAt?: Date | null }>;
  activeOffers: Array<unknown>;
  adStrategies: Array<unknown>;
  /** Parsed from the latest website-audit activity row by the caller; null = never run. */
  websiteAuditScore: number | null;
  websiteAuditAt?: Date | null;
  /** Finished goal steps by tactic (server/db.ts getTacticHistoryByBusiness). Optional: older tests omit it. */
  tacticHistory?: Array<{ tacticKey: string; status: string; at: Date | string | null; missionId?: number | null }>;
  /** Pending scheduler tasks that carry a tactic key (the recurring jobs). */
  pendingJobs?: Array<{ status?: string | null; tacticKey?: string | null }>;
};

/** Pure: how many published hosted pages still lack what the on-page rewrite fixes. */
export function countOnPageGaps(microsites: Array<unknown>): number {
  let n = 0;
  for (const raw of microsites) {
    const m = raw as { status?: string; metaDescription?: string | null; heroHeadline?: string | null; targetKeyword?: string | null } | null;
    if (!m || typeof m !== "object" || m.status !== "published") continue;
    const meta = (m.metaDescription ?? "").trim();
    if (!meta || meta.length > 170 || !(m.heroHeadline ?? "").trim() || !(m.targetKeyword ?? "").trim()) n++;
  }
  return n;
}

const DAY = 24 * 60 * 60 * 1000;

/** True when `d` is a real past timestamp no more than `days` old at `now`. */
function withinDays(d: Date | string | null | undefined, days: number, now: Date): boolean {
  if (!d) return false;
  const t = new Date(d).getTime();
  if (Number.isNaN(t)) return false;
  const age = now.getTime() - t;
  return age >= 0 && age <= days * DAY;
}

/**
 * The score of the last website audit lives in its activity-log line
 * ("Website audit, 87/100", written by execRunWebsiteAudit), there is no column
 * for it. Parsing that line is the honest read of "what did the last audit say";
 * exported so the format has a test pinning it to the writer.
 */
export function parseWebsiteAuditScore(details: string | null | undefined): number | null {
  const m = /(\d{1,3})\s*\/\s*100/.exec(details ?? "");
  if (!m) return null;
  const score = Number(m[1]);
  return score >= 0 && score <= 100 ? score : null;
}

/** Build the scorecard from plain rows. Pure, the clock comes in as an argument. */
export function buildFlags(data: AccountData, now: Date = new Date()): AccountFlags {
  const { biz } = data;

  const hasWebsite = !!biz.website?.toString().trim();

  // GEO: the score column defaults to 0, so `geoScoreUpdatedAt` is the truth about
  // whether a scan ever ran. Never scanned → null score AND stale.
  const geoScanned = biz.geoScoreUpdatedAt != null;
  const geoScore = geoScanned ? (biz.geoScore ?? null) : null; // Rule 4: a score not on file stays unknown, not 0
  const geoStale = !geoScanned || !withinDays(biz.geoScoreUpdatedAt, GEO_STALE_DAYS, now);

  // Reviews: lead with the listing count the owner means. Our synced rows are a
  // partial working set, reporting them as the total once understated a business's
  // reputation by an order of magnitude (see the fastAnswers "reviews" comment).
  const synced = data.reviews.length;
  const listed = biz.googleReviewCount;
  const reviewCount = listed == null ? null : Math.max(listed, synced); // Rule 4: a listing count not on file is not 0
  const parsedRating = biz.googleRating != null ? Number(biz.googleRating) : NaN;
  const rating = !Number.isNaN(parsedRating) && parsedRating > 0
    ? parsedRating
    : (() => { const a = averageStars(data.reviews); return a == null ? null : Math.round(a * 10) / 10; })();

  const listSize = data.customers.length;

  const emailActive = data.campaigns.some(
    (c) => c.status === "sent" && withinDays(c.sentAt, EMAIL_ACTIVE_DAYS, now),
  );
  const socialActive = data.socialPosts.some(
    (p) => p.status === "posted" && withinDays(p.postedAt, SOCIAL_ACTIVE_DAYS, now),
  );
  // "In use" = a booking was MADE recently (future appointments count via createdAt)
  // or one actually took place recently (covers imports whose createdAt is old).
  const bookingActive = data.appointments.some(
    (a) => withinDays(a.createdAt, BOOKING_ACTIVE_DAYS, now) || withinDays(a.startsAt, BOOKING_ACTIVE_DAYS, now),
  );

  // Saturation facts, the latest finish per tactic wins.
  const completedTactics: Record<string, string> = {};
  const completedTacticGoals: Record<string, number> = {};
  for (const h of data.tacticHistory ?? []) {
    if (!h.at) continue;
    const t = new Date(h.at);
    if (Number.isNaN(t.getTime())) continue;
    const prev = completedTactics[h.tacticKey];
    if (!prev || new Date(prev) < t) {
      completedTactics[h.tacticKey] = t.toISOString();
      if (typeof h.missionId === "number") completedTacticGoals[h.tacticKey] = h.missionId;
      else delete completedTacticGoals[h.tacticKey];
    }
  }
  const scheduledTactics = Array.from(new Set(
    (data.pendingJobs ?? []).filter((j) => j.status === "pending" && j.tacticKey).map((j) => j.tacticKey as string),
  ));
  const keywordMapAt = biz.keywordMapAt ? new Date(biz.keywordMapAt).toISOString() : null;

  return {
    hasWebsite,
    websiteAuditScore: data.websiteAuditScore,
    geoScore,
    geoStale,
    reviewCount,
    rating,
    reviewsThin: reviewCount != null && reviewCount < REVIEWS_THIN_BELOW,
    listSize,
    listThin: listSize < LIST_THIN_BELOW,
    emailActive,
    socialActive,
    adsPlanned: data.adStrategies.length > 0,
    bookingActive,
    micrositesCount: data.microsites.length,
    offersActive: data.activeOffers.length > 0,
    onboarded: biz.onboardingCompletedAt != null,
    completedTactics,
    completedTacticGoals,
    scheduledTactics,
    keywordMapAt,
    pagesWithOnPageGaps: countOnPageGaps(data.microsites),
    websiteAuditAt: data.websiteAuditAt ? new Date(data.websiteAuditAt).toISOString() : null,
    hasLivePage: (biz.liveBlockCount ?? 0) > 0,
    gmbConnected: biz.gmbConnectedAt != null,
  };
}

/** True when `iso` is a real past timestamp no more than `days` old, the saturation test. */
export function doneWithin(iso: string | null | undefined, days: number, now: Date = new Date()): boolean {
  return withinDays(iso, days, now);
}

// ─── The gap rules ───────────────────────────────────────────────────────────────
//
// One ordered table. Rule order IS the stable tiebreak within a severity, it encodes
// "what a consultant fixes first when two things are equally broken" (foundation →
// measurement → channels → tune-ups). deriveGaps evaluates in this order and then
// stable-sorts by severity desc, so the output order never wobbles between runs.
// `subgoal` keys are the catalog's own (PLAYBOOK-CATALOG.md via shared/playbooks).

type GapRule = {
  key: string;
  label: string;
  severity: 1 | 2 | 3;
  subgoal: string;
  when: (f: AccountFlags) => boolean;
};

const GAP_RULES: GapRule[] = [
  // ── Severity 3 · foundation ──
  {
    // Catalog tactic #1: every account gets a website. Without one, SEO, GEO, ads
    // and landing pages all have nowhere to land, it blocks everything else.
    key: "no-website", label: "No website", severity: 3, subgoal: "improve-seo",
    when: (f) => !f.hasWebsite,
  },
  {
    // Zero reviews fails a customer's first trust check, and it usually means the
    // Google Business Profile itself is unclaimed or empty. GBP-first for new accounts.
    key: "no-reviews", label: "No reviews yet, the listing reads unproven", severity: 3, subgoal: "reputation",
    when: (f) => f.reviewCount === 0,
  },
  {
    // Measured and low: AI engines demonstrably can't find the business. That's a
    // visibility failure, not a missing measurement (that case is geo-unmeasured).
    key: "geo-low", label: "AI search can't find the business", severity: 3, subgoal: "win-ai-search",
    when: (f) => f.geoScore != null && f.geoScore <= GEO_LOW_SCORE,
  },

  // ── Severity 2 · dark channels ──
  {
    key: "geo-unmeasured", label: "AI search visibility never measured", severity: 2, subgoal: "win-ai-search",
    when: (f) => f.geoScore == null,
  },
  {
    key: "website-unaudited", label: "Website never audited for SEO signals", severity: 2, subgoal: "improve-seo",
    when: (f) => f.hasWebsite && f.websiteAuditScore == null,
  },
  {
    key: "website-weak", label: "On-page SEO signals failing", severity: 2, subgoal: "improve-seo",
    when: (f) => f.hasWebsite && f.websiteAuditScore != null && f.websiteAuditScore < WEBSITE_AUDIT_LOW,
  },
  {
    // 1..9 reviews: real but thin, review velocity is the fix, not triage.
    key: "reviews-thin", label: "Too few reviews to stand on", severity: 2, subgoal: "reputation",
    when: (f) => f.reviewsThin && f.reviewCount != null && f.reviewCount > 0,
  },
  {
    key: "list-thin", label: "Contact list too small to market to", severity: 2, subgoal: "email-sms",
    when: (f) => f.listThin,
  },
  {
    // Only fires when the list is WORTH mailing, a thin list's fix is list-thin
    // (build it), not "send more email to nobody". The two never stack.
    key: "email-dark", label: "A real list going unmailed", severity: 2, subgoal: "email-sms",
    when: (f) => !f.emailActive && !f.listThin,
  },
  {
    key: "social-dark", label: "Nothing posted in a month", severity: 2, subgoal: "content-social",
    when: (f) => !f.socialActive,
  },
  {
    key: "not-onboarded", label: "Onboarding unfinished, the crew works from a thin profile", severity: 2, subgoal: "operations",
    when: (f) => !f.onboarded,
  },

  // ── Severity 1 · tune-ups ──
  {
    // Stale only when a scan HAS run, never-scanned is geo-unmeasured, not stale.
    key: "geo-stale", label: "AI visibility scan out of date", severity: 1, subgoal: "win-ai-search",
    when: (f) => f.geoScore != null && f.geoStale,
  },
  {
    key: "booking-dark", label: "No recent appointments booked", severity: 1, subgoal: "convert-leads",
    when: (f) => !f.bookingActive,
  },
  {
    // An offer is the incentive win-back and loyalty campaigns run on.
    key: "no-offers", label: "No live offer to bring anyone back with", severity: 1, subgoal: "retain-winback",
    when: (f) => !f.offersActive,
  },
  {
    // Landing pages only matter once there's a main site for them to support.
    key: "no-landing-pages", label: "No landing pages capturing searches", severity: 1, subgoal: "improve-seo",
    when: (f) => f.hasWebsite && f.micrositesCount === 0,
  },
  {
    // Severity 1 on purpose: paid is optional spend, never the reason a plan starts.
    key: "no-ad-plan", label: "No ad plan drafted", severity: 1, subgoal: "paid-ads",
    when: (f) => !f.adsPlanned,
  },
];

/**
 * The ranked "biggest gaps" list. PURE: flags in, gaps out, same answer every time.
 * Ordered by severity desc, then by rule-table position (the fix-first order above).
 */
export function deriveGaps(flags: AccountFlags): Gap[] {
  return GAP_RULES
    .filter((r) => r.when(flags))
    .map((r, i) => ({ rule: r, i }))
    .sort((a, b) => b.rule.severity - a.rule.severity || a.i - b.i)
    .map(({ rule }) => ({ key: rule.key, label: rule.label, severity: rule.severity, subgoal: rule.subgoal }));
}

// ─── The DB-facing entry point ───────────────────────────────────────────────────

/**
 * Assess one account: read the rows we already hold (fail-soft per table, the
 * aggregation contract), build flags, derive gaps. Read-only.
 */
export async function assessAccount(businessId: number): Promise<{ flags: AccountFlags; gaps: Gap[] }> {
  const biz = await getBusinessById(businessId);
  if (!biz) throw new Error(`assessAccount: business ${businessId} not found`);

  const [reviews, customers, campaigns, socialPosts, microsites, appointments, activeOffers, adStrategies, auditLog, tacticHistory, pendingJobs] =
    await Promise.all([
      soft(getReviewsByBusinessId(businessId), [], "assess:reviews"),
      soft(getCustomersByBusinessId(businessId), [], "assess:customers"),
      soft(getCampaignsByBusinessId(businessId), [], "assess:campaigns"),
      soft(getSocialPostsByBusiness(businessId), [], "assess:socialPosts"),
      soft(pageRows(businessId), [], "assess:microsites"),
      soft(appointmentRows(businessId), [], "assess:appointments"),
      soft(liveOffers(businessId), [], "assess:offers"),
      soft(getAdStrategiesByBusinessId(businessId), [], "assess:adStrategies"),
      soft(getLatestActivityLogByAction(businessId, "website_audit_completed"), undefined, "assess:auditLog"),
      soft(getTacticHistoryByBusiness(businessId), [], "assess:tacticHistory"),
      soft(getTasksByBusiness(businessId), [], "assess:pendingJobs"),
    ]);

  const blocks = await liveBlocks(businessId);
  const flags = buildFlags({
    biz: { ...biz, liveBlockCount: blocks.length },
    reviews,
    customers,
    campaigns,
    socialPosts,
    microsites,
    appointments,
    activeOffers,
    adStrategies,
    websiteAuditScore: parseWebsiteAuditScore(auditLog?.details),
    websiteAuditAt: auditLog?.createdAt ?? null,
    tacticHistory,
    pendingJobs: pendingJobs as Array<{ status?: string | null; tacticKey?: string | null }>,
  });

  return { flags, gaps: deriveGaps(flags) };
}
