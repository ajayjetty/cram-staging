/**
 * How a paid campaign's LAUNCH reads to the owner.
 *
 * Modelled on `socialStatus.ts`, for the same reason it exists: a card that says nothing
 * while something is mid-flight looks broken, and a card that says "failed" without the
 * reason is a dead end. `adStrategies.launchError` already holds the provider's own words -
 * this is what makes sure they reach a human instead of a log.
 *
 * NOTE the two `status` columns on a strategy and don't confuse them: `status` is the
 * plan's own lifecycle (draft | live | archived), `launchStatus` tracks the REAL campaign
 * in the owner's ad account. Only the second one involves money.
 */

const LABELS: Record<string, string> = {
  draft: "Draft",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  launching: "Launching…",
  // "Live" would be a lie, and an expensive one: we create every campaign PAUSED, so it
  // exists in the ad account and is spending NOTHING until the owner switches it on.
  live: "In your ad account, paused",
  failed: "Launch failed",
  paused: "Paused",
};

export const launchStatusLabel = (status?: string | null): string => LABELS[status ?? ""] ?? "Draft";

export function launchStatusColor(status?: string | null): string {
  return {
    // Launching borrows the "in progress" blue rather than amber, nothing is wrong yet.
    launching: "text-blue-600 border-blue-300 bg-blue-50 dark:bg-blue-900/20",
    live: "text-green-600 border-green-300 bg-green-50 dark:bg-green-900/20",
    failed: "text-red-600 border-red-300 bg-red-50 dark:bg-red-900/20",
    paused: "text-orange-600 border-orange-300 bg-orange-50 dark:bg-orange-900/20",
    approved: "text-emerald-600 border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20",
  }[status ?? ""] ?? "text-gray-600 border-gray-300 bg-gray-50 dark:bg-gray-900/20";
}

/** True while a launch is actually in flight at the provider. */
export const isLaunching = (status?: string | null): boolean => status === "launching";

/** Already in the ad account, launching again would create a SECOND paid campaign. */
export const hasLaunched = (status?: string | null): boolean => status === "live" || status === "paused";

/** Only an approved plan can launch, and only once. `failed` is deliberately retryable. */
export const canLaunch = (status?: string | null): boolean => status === "approved" || status === "failed";

/**
 * Poll interval while a launch is in flight.
 *
 * The create walks campaign → ad set → creative → ad upstream and can take a few seconds,
 * so without this the owner watches a stale card and reloads to find out what happened.
 */
export function refetchWhileLaunching(strategies: Array<{ launchStatus?: string | null }> | undefined): number | false {
  return strategies?.some((s) => isLaunching(s.launchStatus)) ? 5_000 : false;
}
