/**
 * Google Ads API, payload builders (PURE; no network, no credentials).
 *
 * Maps our stored ad strategy → Campaign Budget → Campaign → Ad Group → Responsive
 * Search Ads, plus the proximity (radius) location criterion. Campaigns are created
 * **PAUSED**; the owner enables them in Google Ads.
 *
 * Money is in MICROS (1 unit = 1,000,000 micros) and geo points are in MICRO-DEGREES -
 * two classic footguns, centralized here and covered by tests.
 */
import {
  dollarsToMicros, degreesToMicros, dateInDays,
  type LaunchContext,
} from "./types";
import { splitDailyBudget, GOOGLE_AGE_BRACKETS, CREATIVE_LIMITS, type GoogleAgeBracket } from "../adPlatformSpecs";
import { platformsOf } from "./metaPayloads";
import { wholeAtLaunch } from "../adCopy";
import { googleAssetsGoing } from "../googleAssetsGoing";

/** Our goal → Google's advertising channel. Search for intent; Display for awareness. */
export function googleChannel(goal?: string | null): "SEARCH" | "DISPLAY" {
  return goal === "awareness" ? "DISPLAY" : "SEARCH";
}

/**
 * Google's share of the owner's ONE daily budget.
 *
 * Previously the full `budgetDaily` went to Google AND the full amount to Meta, so a
 * strategy on both platforms spent double what the owner was shown.
 *
 * ⚠️ Worth knowing separately: Google may spend up to 2× this on any single day
 * (balancing across the month, capped at 30.4× monthly). That's Google's pacing, not a
 * bug, the UI and checklist state the ceiling so a heavy day doesn't look like one.
 */
export function googleDailyShare(ctx: LaunchContext): number {
  // Rule 4 (BUILD-1031): a daily budget not on file is never 25; no payload is built on it, and the launch refuses first.
  const total = ctx.strategy.budgetDaily;
  if (total == null) throw new Error("This plan's daily budget is not set: set it, then launch it. Nothing was sent.");
  const share = splitDailyBudget(total, platformsOf(ctx.strategy)).google;
  return share > 0 ? share : total; // google-only (or unknown) → the whole budget
}

export function buildGoogleCampaignBudget(ctx: LaunchContext) {
  return {
    name: `${ctx.strategy.name}, Budget`,
    amountMicros: String(dollarsToMicros(googleDailyShare(ctx))), // DAILY, in micros
    deliveryMethod: "STANDARD",
    explicitlyShared: false,
  };
}

export function buildGoogleCampaign(ctx: LaunchContext, budgetResourceName: string) {
  const days = ctx.strategy.durationDays ?? null; // Rule 4: a duration not on file sets no end date, not 14 days
  return {
    name: ctx.strategy.name,
    status: "PAUSED", // never auto-spend
    advertisingChannelType: googleChannel(ctx.strategy.goal),
    campaignBudget: budgetResourceName,
    startDate: dateInDays(0).replace(/-/g, ""), // Google wants YYYYMMDD // parse-only: date digits for an API
    ...(days != null ? { endDate: dateInDays(days).replace(/-/g, "") } : {}), // parse-only: date digits for an API
    networkSettings: {
      targetGoogleSearch: true,
      targetSearchNetwork: true,
      targetContentNetwork: googleChannel(ctx.strategy.goal) === "DISPLAY",
      targetPartnerSearchNetwork: false,
    },
    manualCpc: { enhancedCpcEnabled: true },
  };
}

/** Radius targeting: Google's ProximityInfo takes MICRO-degrees + miles. */
export function buildGoogleProximityCriterion(ctx: LaunchContext, campaignResourceName: string) {
  if (ctx.geo.lat == null || ctx.geo.lng == null) return null; // no geocode → owner sets it
  return {
    campaign: campaignResourceName,
    proximity: {
      geoPoint: {
        latitudeInMicroDegrees: degreesToMicros(ctx.geo.lat),
        longitudeInMicroDegrees: degreesToMicros(ctx.geo.lng),
      },
      radius: ctx.geo.radiusMiles,
      radiusUnits: "MILES",
    },
  };
}

export function buildGoogleAdGroup(ctx: LaunchContext, campaignResourceName: string) {
  return {
    name: `${ctx.strategy.name}, Ad Group`,
    campaign: campaignResourceName,
    status: "ENABLED", // the CAMPAIGN is what's paused
    type: googleChannel(ctx.strategy.goal) === "DISPLAY" ? "DISPLAY_STANDARD" : "SEARCH_STANDARD",
    cpcBidMicros: String(dollarsToMicros(1)), // $1 default max CPC, owner tunes it
  };
}

/** Search keywords become ad-group keyword criteria (BROAD; owner can tighten). */
export function buildGoogleKeywords(ctx: LaunchContext, adGroupResourceName: string) {
  const a = (ctx.strategy.audience ?? {}) as Record<string, any>;
  const kws: string[] = Array.isArray(a.keywords) ? a.keywords : [];
  return kws.map((k) => ({
    adGroup: adGroupResourceName,
    status: "ENABLED",
    keyword: { text: k, matchType: "BROAD" },
  }));
}

/** The ad's copy, checked before anything is created in his Google account (the review, 10-05). Throws what is short. */
export function checkGoogleAdCopy(ctx: LaunchContext): void {
  buildGoogleAdGroupAd(ctx, "<check>");
}

/** Responsive Search Ad, Google wants headlines[] + descriptions[] and picks combos.
 *  Limits are real: headline ≤30 chars, description ≤90. Over one, nothing is sent and the launch says which line
 *  (wholeAtLaunch): copy is never cut after his yes (the owner's rule 1, 10-13). */
export function buildGoogleAdGroupAd(ctx: LaunchContext, adGroupResourceName: string) {
  // The lines that go are the ones the plan said go, before his yes (googleAssetsGoing): Google takes at most 15
  // headlines and 4 descriptions, all different. Nothing is padded with made-up copy (the owner, 10-05): an ad short of
  // Google's minimum is not sent, and the error says what is short.
  const going = googleAssetsGoing(ctx.strategy.creatives);
  const minH = CREATIVE_LIMITS.google.headline.minCount, minD = CREATIVE_LIMITS.google.description.minCount;
  if (going.headlines.go.length < minH || going.descriptions.go.length < minD)
    throw new Error(`Google needs at least ${minH} different headlines and ${minD} different descriptions; this ad has ${going.headlines.go.length} and ${going.descriptions.go.length}. Nothing was sent: write more for it first.`);
  const heads = going.headlines.go.map((h) => wholeAtLaunch(h, CREATIVE_LIMITS.google.headline.max, "headline", "Google"));
  const bodies = going.descriptions.go.map((d) => wholeAtLaunch(d, CREATIVE_LIMITS.google.description.max, "description", "Google"));

  return {
    adGroup: adGroupResourceName,
    status: "PAUSED",
    ad: {
      finalUrls: [ctx.landingUrl],
      responsiveSearchAd: {
        headlines: heads.map((text) => ({ text })),
        descriptions: bodies.map((text) => ({ text })),
      },
    },
  };
}

/** The whole request set, in the order Google requires. */
export function buildGoogleLaunchPlan(ctx: LaunchContext) {
  return {
    campaignBudget: buildGoogleCampaignBudget(ctx),
    campaign: buildGoogleCampaign(ctx, "<budget_resource_name>"),
    proximity: buildGoogleProximityCriterion(ctx, "<campaign_resource_name>"),
    adGroup: buildGoogleAdGroup(ctx, "<campaign_resource_name>"),
    keywords: buildGoogleKeywords(ctx, "<ad_group_resource_name>"),
    adGroupAd: buildGoogleAdGroupAd(ctx, "<ad_group_resource_name>"),
  };
}
