/**
 * What Meta and Google ACTUALLY require, one place, so the UI, the payload builders
 * and the launch checklist can't disagree about it.
 *
 * Everything here was checked against the platforms' own 2026 documentation rather than
 * inferred. Where the two products genuinely differ (and they differ more than you'd
 * expect), that difference is modelled instead of averaged away, averaging is how you
 * end up with a checklist that reads plausibly and is wrong in both consoles.
 *
 * Sources: Meta Ads Manager budget/targeting docs; Google Ads demographic targeting,
 * responsive search ad specs, and budget pacing rules.
 */

export type AdPlatformKey = "meta" | "google";

// ─── Budget ──────────────────────────────────────────────────────────────────

/**
 * Minimum daily spend each platform will actually accept.
 *
 * Meta: $1/day buys impressions, but anything optimising for clicks/conversions, which
 * is every goal we generate, needs $5/day. We use the number that matches what we
 * actually build, not the headline minimum.
 *
 * Google: no hard floor for Search, but a budget too small to win a single click is
 * worse than no campaign. $5 is the practical floor and matches the API's Demand Gen
 * minimum introduced April 2026.
 */
export const MIN_DAILY_BUDGET: Record<AdPlatformKey, number> = { meta: 5, google: 5 };

/**
 * ⚠️ Google may spend up to 2× the daily budget on any single day, balancing out across
 * the month (capped at 30.4× daily per month). Meta paces to the daily number.
 *
 * So "daily × days" understates Google's worst-case day. We show the honest ceiling
 * rather than a figure the owner's card statement will contradict.
 */
export const DAILY_OVERSPEND_MULTIPLIER: Record<AdPlatformKey, number> = { meta: 1, google: 2 };

/** Google's monthly cap is 30.4 × the daily budget, whatever the month length. */
export const GOOGLE_MONTHLY_MULTIPLIER = 30.4;

/**
 * Split ONE budget across the platforms an owner chose.
 *
 * THE BUG THIS EXISTS FOR: the same `budgetDaily` was handed to every platform adapter
 * unchanged. A strategy showing "$50/day" and launched on both Meta and Google actually
 * spent $100/day, the owner was told one number and charged double. Nothing in the UI
 * or the checklist hinted at it.
 *
 * An even split is the honest default: the owner sets a total they're comfortable
 * spending, and that total is what leaves their card.
 */
export function splitDailyBudget(totalDaily: number, platforms: AdPlatformKey[]): Record<AdPlatformKey, number> {
  const out = { meta: 0, google: 0 } as Record<AdPlatformKey, number>;
  const active = platforms.filter((p) => p === "meta" || p === "google");
  if (!active.length || totalDaily <= 0) return out;
  const share = Math.floor((totalDaily / active.length) * 100) / 100;
  for (const p of active) out[p] = share;
  return out;
}

/**
 * The smallest total that still clears every chosen platform's floor after splitting.
 *
 * `perPlatformMin` is the CONNECTED AD ACCOUNT's own floor, in its own currency, and it
 * wins when we have it. `MIN_DAILY_BUDGET` above is dollars; a real linked account
 * reported `minimumDailyBudget: 95.81` in INR, so comparing an INR budget against "5"
 * would call ₹6/day healthy when it is 1/16th of what Meta will deliver on.
 */
export function minTotalDailyBudget(platforms: AdPlatformKey[], perPlatformMin?: number | null): number {
  const active = platforms.filter((p) => p === "meta" || p === "google");
  const usable = typeof perPlatformMin === "number" && Number.isFinite(perPlatformMin) && perPlatformMin > 0
    ? perPlatformMin
    : null;
  const floor = (p: AdPlatformKey) => usable ?? MIN_DAILY_BUDGET[p];
  if (!active.length) return floor("meta");
  // Cents, not binary-float noise: 95.81 × 2 is 191.62000000000003 unrounded.
  return Math.round(active.reduce((sum, p) => sum + floor(p), 0) * 100) / 100;
}

/**
 * What the owner should actually expect to be charged.
 *
 * `max` accounts for Google's 2× daily pacing, so a bigger-than-expected day doesn't
 * read as a billing error.
 */
export function projectedSpend(totalDaily: number, days: number, platforms: AdPlatformKey[]): {
  perDay: number; expected: number; max: number; monthlyCap: number | null;
} {
  const split = splitDailyBudget(totalDaily, platforms);
  const active = platforms.filter((p) => p === "meta" || p === "google");
  const maxDay = active.reduce((sum, p) => sum + split[p] * DAILY_OVERSPEND_MULTIPLIER[p], 0);
  return {
    perDay: totalDaily,
    expected: Math.round(totalDaily * days),
    max: Math.round(maxDay * days),
    // Only Google publishes a monthly cap; it's the number that actually bounds spend.
    // parse-only: a typed platform enum
    monthlyCap: active.includes("google") ? Math.round(split.google * GOOGLE_MONTHLY_MULTIPLIER) : null,
  };
}

// ─── Age ─────────────────────────────────────────────────────────────────────

/**
 * The two platforms model age COMPLETELY differently, and flattening that is why the
 * team called our age targeting vague:
 *
 *   Meta  , a continuous min/max range, 18 to 65+ (13+ exists but not for the goals
 *            we build). You can ask for 27–41 and Meta honours it.
 *   Google, FIXED buckets only: 18-24, 25-34, 35-44, 45-54, 55-64, 65+, Unknown.
 *            There is no such thing as 27–41; you select whole brackets.
 *
 * So we offer bracket-shaped choices, which map exactly onto Google and convert cleanly
 * to Meta's min/max. Previously age was a free-text box, Google ignored it entirely, and
 * anything the regex didn't understand silently became 18–65, the widest, most
 * expensive audience, chosen by accident.
 */
export const GOOGLE_AGE_BRACKETS = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"] as const;
export type GoogleAgeBracket = (typeof GOOGLE_AGE_BRACKETS)[number];

const BRACKET_BOUNDS: Record<GoogleAgeBracket, [number, number]> = {
  "18-24": [18, 24], "25-34": [25, 34], "35-44": [35, 44],
  "45-54": [45, 54], "55-64": [55, 64], "65+": [65, 65],
};

/** Selected brackets → Meta's continuous min/max. Empty = Meta's full adult range. */
export function bracketsToMetaRange(brackets: string[]): { min: number; max: number } {
  const valid = brackets.filter((b): b is GoogleAgeBracket => b in BRACKET_BOUNDS);
  if (!valid.length) return { min: 18, max: 65 };
  return {
    min: Math.min(...valid.map((b) => BRACKET_BOUNDS[b][0])),
    max: Math.max(...valid.map((b) => BRACKET_BOUNDS[b][1])),
  };
}

/** Owner-facing summary of an age selection. */
export function describeAge(brackets: string[]): string {
  const valid = brackets.filter((b): b is GoogleAgeBracket => b in BRACKET_BOUNDS);
  if (!valid.length) return "All adults (18+)";
  if (valid.length === GOOGLE_AGE_BRACKETS.length) return "All adults (18+)";
  // parse-only: typed age-bracket enums
  const ordered = GOOGLE_AGE_BRACKETS.filter((b) => valid.includes(b));
  return ordered.join(", ");
}

// ─── Creative limits ─────────────────────────────────────────────────────────

/**
 * Hard limits the platforms enforce. Copy that exceeds these is truncated or rejected
 * at upload, better to show the owner the limit than to have Google silently cut their
 * headline mid-word.
 */
export const CREATIVE_LIMITS = {
  google: {
    headline: { max: 30, minCount: 3, maxCount: 15 },
    description: { max: 90, minCount: 2, maxCount: 4 },
  },
  meta: {
    // Meta truncates rather than rejects; these are the display thresholds where copy
    // starts getting cut in feed.
    headline: { max: 40, minCount: 1, maxCount: 5 },
    primaryText: { max: 125, minCount: 1, maxCount: 5 },
    description: { max: 30, minCount: 0, maxCount: 5 },
  },
} as const;

// ─── Location ────────────────────────────────────────────────────────────────

/**
 * Radius bounds each platform accepts. Meta works in miles or km (1–50 mi); Google's
 * radius targeting allows a wider range but small radii starve a Search campaign of
 * volume.
 */
export const RADIUS_MILES = { min: 1, max: 50, metaSpecialCategoryMin: 15 } as const;

/**
 * Categories where BOTH platforms restrict targeting by law (housing, employment,
 * credit, and in Meta's case a minimum 15-mile radius plus a forced 18–65 age range).
 * We don't currently generate these, but a dentist advertising "jobs" would trip it -
 * so the checklist names it rather than letting the owner discover it at review.
 */
export const SPECIAL_AD_CATEGORIES = ["HOUSING", "EMPLOYMENT", "CREDIT", "ISSUES_ELECTIONS_POLITICS"] as const;
