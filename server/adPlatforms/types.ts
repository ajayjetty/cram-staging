/**
 * Paid Ads, the platform seam.
 *
 * One interface, two implementations (Meta, Google). Everything above this layer
 * (routers, orchestrator, UI) talks only to `AdPlatformAdapter`, so swapping or adding
 * a platform never leaks upward.
 *
 * The payload BUILDERS are deliberately pure functions living beside each adapter:
 * they map our stored strategy → the exact request bodies each platform expects, which
 * means the hard part is unit-testable with zero credentials, months before the
 * founder's Meta/Google app review lands. See docs/paid-ads-implementation.md §10.
 */
import type { GeoTarget } from "../ads";

export type AdPlatform = "meta" | "google";

export type LaunchCreative = {
  platform?: string; headline?: string; primaryText?: string; description?: string;
  /**
   * The ad's picture, and the reason a launch stopped failing.
   *
   * A real Meta launch came back "imageUrl or video is required. Nothing was spent." -
   * Meta will not run a link ad without media, and creatives carried copy only. The owner
   * now attaches one per creative (a social-post image, a Brand Kit photo, or a generated
   * one) and `connectorLaunch` sends it. Absent is still LEGITIMATE: every plan written
   * before this feature has none, so readers must treat it as missing, not as broken.
   */
  imageUrl?: string;
  /**
   * A Brand Kit VIDEO, kept in its OWN field so it can never be used as a still image.
   * `businesses.brandPhotoUrls` is a flat untyped array of photos AND videos distinguished
   * only by extension; a `.mp4` that leaks into an image slot is a broken image
   * everywhere it renders (see `brandImagePool`). Meta surfaces only, a Google
   * responsive search ad is text.
   */
  videoUrl?: string;
};

/** The subset of an adStrategies row a launch actually needs. */
export type LaunchStrategy = {
  id: number;
  name: string;
  goal?: string | null;
  objective?: string | null;
  platforms?: unknown;
  audience?: unknown;
  creatives?: unknown;
  budgetDaily?: number | null;
  /**
   * ISO 4217 the budget is actually expressed in. NULL = written before we tracked this,
   * i.e. the legacy implicit-USD assumption. A launch compares this against the AD
   * ACCOUNT's own currency and refuses on a mismatch rather than converting on the fly.
   */
  budgetCurrency?: string | null;
  durationDays?: number | null;
};

export type LaunchContext = {
  strategy: LaunchStrategy;
  geo: GeoTarget;
  /** Where the ad click lands, the landing-page magnet, else the business website. */
  landingUrl: string;
  businessName: string;
  /** The owner's ad account on this platform (act_<id> for Meta, customer id for Google). */
  externalAccountId: string;
  /** Meta only: the Facebook Page the ad is published as. */
  pageId?: string | null;
};

/** What a launch returns. In DRY-RUN nothing is sent, `payloads` is the proof of work. */
export type LaunchResult = {
  dryRun: boolean;
  /** The exact request bodies we built (and, when live, actually sent). */
  payloads: Record<string, unknown>;
  externalCampaignId?: string | null;
  externalAdsetId?: string | null;
  /** Human summary for the feed / UI. */
  note: string;
};

export interface AdPlatformAdapter {
  readonly platform: AdPlatform;
  /** True when this platform's credentials are present. */
  isConfigured(): boolean;
  /** Where to send the owner to authorize us against their own ad account. */
  connectUrl(state: string): string;
  /** OAuth code → tokens + the ad accounts they can use. */
  exchangeCode(code: string): Promise<{
    accessToken: string; refreshToken?: string | null; expiresAt?: Date | null; scopes?: string | null;
    accounts: Array<{ id: string; name: string }>;
  }>;
  /** Create the campaign → ad set → ads, PAUSED. Dry-runs when unkeyed/gated. */
  launch(ctx: LaunchContext, accessToken: string | null): Promise<LaunchResult>;
}

// ── shared mapping helpers (used by both payload builders) ────────────────────

export const dollarsToCents = (usd: number): number => Math.max(1, Math.round(usd * 100));
export const dollarsToMicros = (usd: number): number => Math.max(1, Math.round(usd * 1_000_000));
export const degreesToMicros = (deg: number): number => Math.round(deg * 1_000_000);

/** YYYY-MM-DD, N days from now, both platforms want plain dates for scheduling. */
export function dateInDays(days: number, from: Date = new Date()): string {
  const d = new Date(from.getTime() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}
