/**
 * Meta Marketing API, payload builders (PURE; no network, no credentials).
 *
 * Maps our stored ad strategy → the exact request bodies Meta expects for
 * Campaign → Ad Set → Ad Creative → Ad. Every campaign is created **PAUSED** so the
 * owner can eyeball it in Ads Manager before a penny is spent.
 *
 * The radius targeting is the bit worth getting right: Meta takes
 * `targeting.geo_locations.custom_locations = [{ latitude, longitude, radius, distance_unit }]`
 *, the same lat/lng our `resolveGeoTarget` produces for Google's ProximityInfo.
 */
import {
  dollarsToCents, dateInDays,
  type LaunchContext, type LaunchCreative,
} from "./types";
import { bracketsToMetaRange, splitDailyBudget, type AdPlatformKey } from "../adPlatformSpecs";

/**
 * Meta's share of the owner's ONE daily budget.
 *
 * `platformsOf` reads the strategy's chosen surfaces (meta_feed, google_search, …) and
 * collapses them to the two billing platforms, so a strategy running on both splits the
 * budget rather than doubling it.
 */
export function platformsOf(strategy: { platforms?: unknown }): AdPlatformKey[] {
  const raw = Array.isArray(strategy.platforms) ? (strategy.platforms as string[]) : [];
  const out = new Set<AdPlatformKey>();
  for (const p of raw) {
    if (p.startsWith("google")) out.add("google");
    if (p.startsWith("meta") || p.startsWith("instagram")) out.add("meta");
  }
  // A strategy with no recognisable surfaces still has to bill somewhere; treat it as
  // the platform being launched rather than silently spending nothing.
  return out.size ? Array.from(out) : [];
}

export function metaDailyShare(ctx: LaunchContext): number {
  // Rule 4 (BUILD-1031): a daily budget not on file is never 25; no payload is built on it, and the launch refuses first.
  const total = ctx.strategy.budgetDaily;
  if (total == null) throw new Error("This plan's daily budget is not set: set it, then launch it. Nothing was sent.");
  const platforms = platformsOf(ctx.strategy);
  const share = splitDailyBudget(total, platforms).meta;
  return share > 0 ? share : total; // meta-only (or unknown) → the whole budget
}

/** Our goal → Meta's ODAX objective. */
export const META_OBJECTIVE: Record<string, string> = {
  foot_traffic: "OUTCOME_TRAFFIC",
  leads: "OUTCOME_LEADS",
  event: "OUTCOME_ENGAGEMENT",
  awareness: "OUTCOME_AWARENESS",
};
export const metaObjective = (goal?: string | null) => META_OBJECTIVE[goal ?? ""] ?? "OUTCOME_TRAFFIC";

/** Objective → the optimization goal Meta will bid toward. */
const OPTIMIZATION_GOAL: Record<string, string> = {
  OUTCOME_TRAFFIC: "LINK_CLICKS",
  OUTCOME_LEADS: "LEAD_GENERATION",
  OUTCOME_ENGAGEMENT: "POST_ENGAGEMENT",
  OUTCOME_AWARENESS: "REACH",
};

/** "all" → omit (Meta treats absent as all); male → [1]; female → [2]. */
export function metaGenders(gender?: string | null): number[] | undefined {
  const g = String(gender ?? "all").toLowerCase();
  if (g === "male") return [1];
  if (g === "female") return [2];
  return undefined;
}

/** Only the creatives that belong on Meta surfaces. */
export const metaCreatives = (creatives: LaunchCreative[]): LaunchCreative[] =>
  creatives.filter((c) => (c.platform ?? "meta_feed").startsWith("meta") || (c.platform ?? "").startsWith("instagram"));

export function buildMetaCampaign(ctx: LaunchContext) {
  return {
    name: ctx.strategy.name,
    objective: metaObjective(ctx.strategy.goal),
    status: "PAUSED", // never auto-spend, owner turns it on
    special_ad_categories: [] as string[], // set by the owner in Ads Manager if their vertical needs it
  };
}

export function buildMetaAdSet(ctx: LaunchContext, campaignId: string) {
  const a = (ctx.strategy.audience ?? {}) as Record<string, any>;
  // Age comes from bracket selections now (they map exactly onto Google, and cleanly
  // onto Meta's continuous range). Legacy free-text rows are migrated on read so an
  // existing strategy keeps its audience instead of silently widening to 18-65.
  const brackets: string[] = Array.isArray(a.ageBrackets) ? a.ageBrackets : [];
  const { min, max } = bracketsToMetaRange(brackets);
  const objective = metaObjective(ctx.strategy.goal);
  const days = ctx.strategy.durationDays ?? null; // Rule 4: a duration not on file sets no end date, not 14 days

  const targeting: Record<string, unknown> = {
    age_min: min,
    age_max: max,
    // Radius targeting, a pin + a mile radius, straight from resolveGeoTarget.
    geo_locations: ctx.geo.lat != null && ctx.geo.lng != null
      ? {
        custom_locations: [{
          latitude: ctx.geo.lat,
          longitude: ctx.geo.lng,
          radius: ctx.geo.radiusMiles,
          distance_unit: "mile",
        }],
      }
      // No geocode → let the owner set the location in Ads Manager rather than guess.
      : {},
  };
  const genders = metaGenders(a.gender);
  if (genders) targeting.genders = genders;
  if (Array.isArray(a.interests) && a.interests.length) {
    // Interest NAMES; Meta needs interest IDs from its Targeting Search API, so we pass
    // them through for the owner/Ads Manager to resolve (documented in the handoff too).
    targeting.flexible_spec = [{ interests: a.interests.map((name: string) => ({ name })) }];
  }

  return {
    name: `${ctx.strategy.name}, Ad Set`,
    campaign_id: campaignId,
    // META'S SHARE of the owner's daily budget, not the whole thing. Sending the full
    // amount to every platform meant a "$50/day" strategy launched on Meta AND Google
    // actually spent $100/day, the owner was quoted one number and charged double.
    daily_budget: String(dollarsToCents(metaDailyShare(ctx))), // Meta wants CENTS as a string
    billing_event: "IMPRESSIONS",
    optimization_goal: OPTIMIZATION_GOAL[objective] ?? "LINK_CLICKS",
    start_time: dateInDays(0),
    ...(days != null ? { end_time: dateInDays(days) } : {}),
    targeting,
    status: "PAUSED",
  };
}

export function buildMetaAdCreative(ctx: LaunchContext, c: LaunchCreative, i: number) {
  return {
    name: `${ctx.strategy.name}, Creative ${i + 1}`,
    object_story_spec: {
      page_id: ctx.pageId ?? null, // the owner's Facebook Page (picked at connect time)
      link_data: {
        link: ctx.landingUrl,
        message: c.primaryText ?? "",
        name: c.headline ?? "",
        description: c.description ?? "",
        call_to_action: { type: "LEARN_MORE", value: { link: ctx.landingUrl } },
      },
    },
  };
}

export function buildMetaAd(ctx: LaunchContext, adsetId: string, creativeId: string, i: number) {
  return {
    name: `${ctx.strategy.name}, Ad ${i + 1}`,
    adset_id: adsetId,
    creative: { creative_id: creativeId },
    status: "PAUSED",
  };
}

/** The whole request set, in the order Meta requires. Used by the adapter AND by the
 *  dry-run (so the payloads can be inspected/tested long before any key exists). */
export function buildMetaLaunchPlan(ctx: LaunchContext) {
  const creatives = metaCreatives((Array.isArray(ctx.strategy.creatives) ? ctx.strategy.creatives : []) as LaunchCreative[]);
  return {
    campaign: buildMetaCampaign(ctx),
    // adset/ads reference ids Meta only returns at create time, the adapter threads the
    // real ids through; here we use placeholders so the shape is fully inspectable.
    adSet: buildMetaAdSet(ctx, "<campaign_id>"),
    creatives: creatives.map((c, i) => buildMetaAdCreative(ctx, c, i)),
    ads: creatives.map((_, i) => buildMetaAd(ctx, "<adset_id>", `<creative_id_${i}>`, i)),
  };
}
