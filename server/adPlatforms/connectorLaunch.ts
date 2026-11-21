/**
 * Launching paid campaigns through the MANAGED CONNECTOR, the only vendor-aware file
 * for ads, exactly as `server/socialConnector.ts` is the only vendor-aware file for
 * social posting.
 *
 * ── WHY THIS EXISTS ───────────────────────────────────────────────────────────
 * `paidStrategy.launch` used to do this and only this:
 *
 *     const token = conn?.status === "active" ? decryptSecret(conn.accessToken) : null;
 *     const dry   = adsDryRun(platform) || !token;
 *
 * i.e. it launched with OUR OWN Meta/Google OAuth token. But ad accounts are connected
 * through the provider now, and the whole point of that route is that THEY hold the
 * credential, we deliberately store `accessToken: null`. So `token` was always null,
 * `dry` was always true, and Launch could never once go live no matter what the owner
 * connected. This file is the missing second path.
 *
 * ── VERIFIED, NOT GUESSED ─────────────────────────────────────────────────────
 * Two shapes in this codebase were previously assumed and were wrong, `/connect/metaads`
 * (a 402 billing error fires BEFORE platform validation, so an unsupported slug looked
 * supported) and `/media/presign` called without `filename` (which silently dropped every
 * post image). So every field below was probed against the live API first.
 *
 * The probe technique that made that safe: this API validates the request BODY before it
 * resolves `accountId`. Post a fully-formed body with a nonexistent account id and you get
 * either a 400 naming the field you got wrong, or a 404 `account_not_found` meaning every
 * field passed. Nothing can be created against an account that doesn't exist.
 *
 * Confirmed against `https://zernio.com/api/v1` on 2026-07-22:
 *   POST /ads/create   {}                       → 400 "accountId is required"
 *   POST /ads/create   {…, status:"BOGUS"}      → 400 "status is invalid"
 *   POST /ads/create   {…, status:"PAUSED"}     → 404 account_not_found  (status accepted)
 *   POST /ads/create   {…, budgetAmount: 0}     → 400 "budgetAmount is invalid" (>0 required)
 *   POST /ads/create   {… distance_unit …}      → 400 "customLocations.0.distanceUnit is invalid"
 *                                                 ⚠️ the field is camelCase `distanceUnit`,
 *                                                 NOT Meta's own snake_case `distance_unit`
 *   POST /ads/create   {… {lat,lng} …}          → 400 "customLocations.0.latitude is required"
 *                                                 (full `latitude`/`longitude`, not short names)
 *   GET  /ads/accounts?accountId=<real>         → 200 {accounts:[{id:"act_…", currency:"USD",
 *                                                       minimumDailyBudget:1, selectable:true}]}
 *
 * ── THE MONEY RULES ───────────────────────────────────────────────────────────
 * 1. `status: "PAUSED"`, always, with no way for a caller to override it. It is the only
 *    thing between an approved plan and real money leaving a customer's card.
 * 2. Budgets go out in the AD ACCOUNT's own currency. If the plan is budgeted in a
 *    different one we REFUSE rather than convert here, see `server/currency.ts`: the only
 *    place a rate is ever applied is `convertBudget`, where it is real, dated and shown.
 * 3. No token is ever read, stored or logged. Spend lands on the owner's own ad account.
 *
 * API reference: https://docs.zernio.com (POST /v1/ads/create)
 */
import { moduleOff } from "../_core/modules";
import { optionalRead } from "../notRead";
import { ENV } from "../_core/env";
import { listAdAccounts } from "../socialConnector";
import { bracketsToMetaRange, CREATIVE_LIMITS } from "../adPlatformSpecs";
import { metaDailyShare } from "./metaPayloads";
import { wholeAtLaunch } from "../adCopy";
// The one shared answer to "does this ad have a picture?", the plan card asks it too, so
// the greyed-out Launch button and this file's refusal can never disagree.
import { creativeMedia, metaLaunchCreative, metaLaunchMediaBlocker } from "../adCreativeMedia";
import { buildGoogleAdGroupAd, googleDailyShare, googleChannel } from "./googlePayloads";
import type { AdPlatform, LaunchContext, LaunchCreative, LaunchResult } from "./types";

const TIMEOUT_MS = 45_000; // a create walks campaign → ad set → creative → ad upstream

/**
 * First value that is actually present. Crucially treats an EMPTY string as absent -
 * `??` does not, and that was a real launch failure: a creative whose `primaryText` was
 * `""` produced `body: ""`, which the provider rejects with "body is required" (verified
 * live). `a ?? b` keeps the empty string; this falls through to `b`.
 */
function firstFilled(...vals: Array<string | null | undefined>): string {
  for (const v of vals) if (typeof v === "string" && v.trim()) return v;
  return "";
}

export type ConnectorApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Turn a raw provider/Meta error into one the owner can act on, and, crucially, make it
 * clear when the problem is THEIR ad-account setup rather than something Cram broke.
 *
 * The motivating case: a launch that reached Meta and passed every validation came back
 * `subcode 1359188, Update payment method`. That is not a bug and nothing here can fix
 * it: the owner adds a card in Meta's billing centre. But wrapped in "This didn't reach
 * your ad account… try again" it reads like our failure, so the owner retries forever.
 * Naming it as an account step, with the link, is the whole fix.
 */
export function reframeLaunchError(raw: string): string {
  const s = String(raw ?? "");
  // Meta billing/payment not set up (subcode 1359188, and the plain-language variants).
  if (/1359188/.test(s) || /payment method|billing and payment|add a valid payment/i.test(s)) { // parse-only: Meta API error code and its fixed error text
    return "Your Meta ad account has no payment method yet. Everything else is ready, add a card at facebook.com/ads/manage/billing, then launch again. (Meta bills you directly; Cram never touches ad spend.)";
  }
  // Account disabled / in review, also an account state, not our request.
  if (/subcode 1487\d{3}/.test(s) || /account.*(disabled|not active|restricted|in review)/i.test(s)) { // parse-only: Meta API error code and its fixed error text
    return `Your Meta ad account isn't able to run ads right now, Meta says: "${s}". This is an account status on Meta's side; check Ads Manager.`;
  }
  return s;
}

/** The two ids `POST /ads/create` needs, plus the currency it will bill in. */
export type ConnectorTarget = {
  /** The provider's SocialAccount id, its `accountId`, NOT the platform's ad account. */
  accountId: string;
  /** The platform's own ad account id: Meta `act_<n>`, Google `<customer-id>`. */
  adAccountId: string;
  /** The ad account's OWN currency. Never assumed to be USD. */
  currency: string | null;
};

// ─── platform support ────────────────────────────────────────────────────────

/**
 * Why a platform can't launch through the connector yet, null means it can.
 *
 * GOOGLE IS DELIBERATELY GATED, and it is worth being precise about why, because the
 * connector does technically accept a Google create:
 *
 *  • No radius targeting. `customLocations` (point + radius) is documented Meta-only and
 *    "rejected on platforms without radius support". Google's shape on this endpoint takes
 *    `countries` / `zips` (opaque platform ids from a targeting-search endpoint we don't
 *    call). Our plans are built around a mile radius around one address, so launching one
 *    on Google here would quietly widen a 5-mile dental campaign to the entire country -
 *    a targeting change nobody approved, paid for at the same daily budget.
 *  • PAUSED isn't guaranteed. `status` is documented as "Meta and TikTok"; omitted or
 *    ACTIVE publishes live. A Google campaign might therefore be created RUNNING, and
 *    running plus nationwide is precisely the outcome rule #1 exists to prevent.
 *
 * Both are provider-side gaps, not ours to work around by guessing. Google keeps the
 * launch-checklist path (which a human pastes into Ads Manager) until they close them.
 */
export function connectorLaunchUnavailable(platform: AdPlatform): string | null {
  if (!ENV.socialConnectorEnabled) return "Ad launching is switched off for now.";
  if (!ENV.socialConnectorKey) return "Ad launching isn't set up yet.";
  if (platform === "google") {
    return "Google Ads can't be launched automatically yet, the connector has no radius targeting for Google, so a local campaign would run nationwide. Use the launch checklist for this one.";
  }
  return null;
}

export const canLaunchViaConnector = (platform: AdPlatform): boolean =>
  connectorLaunchUnavailable(platform) === null;

/**
 * Why this PLAN can't launch on this platform, missing media, or null when it can.
 *
 * Separate from `connectorLaunchUnavailable`, which is about the platform/config and is
 * true of every plan. This one is about the ads themselves, so the card can grey the
 * button out per plan, for the reason the launch would have given.
 *
 * Google is not media-gated here: it never reaches this file (see the gate above) and its
 * responsive search ads are text.
 */
export function launchMediaBlocker(platform: AdPlatform, creatives: unknown): string | null {
  return platform === "meta" ? metaLaunchMediaBlocker(creatives) : null;
}

// ─── goal mapping ────────────────────────────────────────────────────────────

/**
 * Our goal → the connector's cross-platform goal enum.
 *
 * `leads` maps to `traffic`, not to a leads goal, and that is on purpose. The provider's
 * `lead_conversion` requires `promotedObject.pixelId` + a conversion event, and
 * `lead_generation` requires a `leadGenFormId` from an instant form, we have neither, and
 * Meta rejects the ad-set create outright without them (`error_subcode: 1815430`,
 * "Please select a promoted object for your ad set"). Our lead plans send clicks to a
 * landing page or microsite anyway, which IS a traffic objective. Claiming a leads
 * objective we can't actually configure would just fail at create time.
 */
export const CONNECTOR_GOAL: Record<string, string> = {
  foot_traffic: "traffic",
  leads: "traffic",
  event: "engagement",
  awareness: "awareness",
};
export const connectorGoal = (goal?: string | null): string => CONNECTOR_GOAL[goal ?? ""] ?? "traffic";

// ─── request builder (PURE, no network, no credentials) ─────────────────────

/**
 * The connector's `POST /ads/create` body for one launch.
 *
 * The existing payload builders (`metaPayloads.ts`, `googlePayloads.ts`) are NOT rewritten
 *, they are the tested source of truth for the derived numbers (budget SHARE, age range,
 * RSA padding) and this maps their output onto the provider's flatter request shape.
 */
export function buildConnectorAdRequest(
  platform: AdPlatform,
  ctx: LaunchContext,
  target: ConnectorTarget,
): Record<string, unknown> {
  const a = (ctx.strategy.audience ?? {}) as Record<string, any>;
  const days = ctx.strategy.durationDays ?? null; // Rule 4: a duration not on file sets no end date, not 14 days
  const creatives = (Array.isArray(ctx.strategy.creatives) ? ctx.strategy.creatives : []) as LaunchCreative[];

  const base: Record<string, unknown> = {
    accountId: target.accountId,
    adAccountId: target.adAccountId,
    name: ctx.strategy.name,
    goal: connectorGoal(ctx.strategy.goal),
    budgetType: "daily",
    // ⚠️ NOT hardcoded PAUSED-by-convention, literally the only value this builder can
    // emit. There is no caller-supplied override, because "the campaign went live by
    // accident" has to be impossible, not merely unlikely.
    status: "PAUSED",
    linkUrl: ctx.landingUrl,
  };
  // Only send a currency we actually read off the account. A guessed code is worse than
  // none: the provider bills in the account's currency either way, and asserting the
  // wrong one is how a "$25/day" plan becomes 25 of something else.
  if (target.currency) base.currency = target.currency;

  if (platform === "google") return buildGoogleConnectorRequest(ctx, base, a, days);
  return buildMetaConnectorRequest(ctx, base, a, days, creatives);
}

function buildMetaConnectorRequest(
  ctx: LaunchContext,
  base: Record<string, unknown>,
  a: Record<string, any>,
  days: number | null,
  allCreatives: LaunchCreative[],
): Record<string, unknown> {
  // Meta's SHARE of the owner's one daily budget, a plan running on Meta and Google
  // splits it rather than spending the full amount twice (see `splitDailyBudget`).
  const budgetAmount = metaDailyShare(ctx);
  // `POST /ads/create` sends ONE ad, so out of a plan's 3-4 creatives exactly one goes
  // out, and it has to be one that carries media, or Meta answers "imageUrl or video is
  // required". Position alone used to decide, which launched creative #1 and failed on an
  // image creative #2 demonstrably had.
  const c = metaLaunchCreative<LaunchCreative>(allCreatives) ?? {};

  const brackets: string[] = Array.isArray(a.ageBrackets) ? a.ageBrackets : [];
  const { min, max } = bracketsToMetaRange(brackets);

  const req: Record<string, unknown> = {
    ...base,
    budgetAmount,
    // firstFilled, not ??: a blank headline/body on the chosen creative must fall through
    // to the plan-level text, or the provider rejects the create ("body is required").
    headline: wholeAtLaunch(firstFilled(c.headline, ctx.strategy.name), CREATIVE_LIMITS.meta.headline.max, "headline", "Meta"),
    body: wholeAtLaunch(firstFilled(c.primaryText, ctx.strategy.objective, ctx.strategy.name), CREATIVE_LIMITS.meta.primaryText.max, "primary text", "Meta"),
    callToAction: "LEARN_MORE",
    ageMin: min,
    ageMax: max,
    // Meta's Marketing API requires this field on every ad-set create. 0 = the owner's
    // chosen targeting is respected rather than being quietly widened by Advantage.
    advantageAudience: 0,
    // ISO 8601. Sending the start slightly ahead of now avoids a race where the ad set's
    // start_time lands in the past by the time Meta processes it.
    startDate: new Date(Date.now() + 5 * 60_000).toISOString(),
    ...(days != null ? { endDate: new Date(Date.now() + days * 86_400_000).toISOString() } : {}),
  };

  const description = c.description?.trim();
  if (description) req.description = wholeAtLaunch(description, CREATIVE_LIMITS.meta.description.max, "description", "Meta");

  // Only a REAL gender restriction is sent; "all" is Meta's default and naming it buys
  // nothing. The provider's enum is our own vocabulary here (all|male|female).
  const gender = String(a.gender ?? "all").toLowerCase();
  if (gender === "male" || gender === "female") req.gender = gender;

  // Radius targeting, the pin + mile radius `resolveGeoTarget` already produces.
  // ⚠️ `distanceUnit`, camelCase: the live API rejects Meta's own `distance_unit` with
  // "customLocations.0.distanceUnit is invalid", and rejects short `lat`/`lng` names with
  // "customLocations.0.latitude is required".
  if (ctx.geo.lat != null && ctx.geo.lng != null) {
    req.customLocations = [{
      latitude: ctx.geo.lat,
      longitude: ctx.geo.lng,
      radius: ctx.geo.radiusMiles,
      distanceUnit: "mile",
    }];
  }
  // No geocode → no geo field at all. The provider defaults to `countries: ["US"]`, which
  // is wrong for a local business, but a wrong country is visible in Ads Manager on a
  // PAUSED campaign; a silently invented lat/lng would not be.

  // Deliberately NOT sent: `interests`. The provider requires interest OBJECTS carrying
  // Meta's own numeric ids ("Each must include id and name") and we hold only the names
  // the model wrote. Name-only entries are rejected upstream, so sending them would turn
  // every launch into a failure; the names still reach the owner via the launch checklist.

  // THE MEDIA. Without it the provider answers "imageUrl or video is required" and the
  // launch dies at Meta, the live failure this whole path was rebuilt around.
  //
  // `imageUrl` is probe-confirmed (it is the field the provider named in its own error).
  // `video` is NOT probed: it is the other half of that same sentence, and we send it only
  // when the owner deliberately picked a Brand Kit video, never as a substitute for a
  // still. If the field name turns out wrong the provider rejects the create with its own
  // words and nothing is spent, the same safe failure, not a silent one.
  const media = creativeMedia(c);
  if (media?.kind === "image") req.imageUrl = media.url;
  else if (media?.kind === "video") req.video = media.url;

  return req;
}

function buildGoogleConnectorRequest(
  ctx: LaunchContext,
  base: Record<string, unknown>,
  a: Record<string, any>,
  _days: number | null,
): Record<string, unknown> {
  // Unreachable through `launchViaConnector` today (see `connectorLaunchUnavailable`), but
  // kept honest and tested so the day Google gains radius targeting the mapping is here
  // rather than written in a hurry against a live ad account.
  const rsa = buildGoogleAdGroupAd(ctx, "<ad_group>");
  const headlines = (rsa.ad.responsiveSearchAd.headlines as Array<{ text: string }>).map((h) => h.text);
  const descriptions = (rsa.ad.responsiveSearchAd.descriptions as Array<{ text: string }>).map((d) => d.text);
  const keywords: string[] = Array.isArray(a.keywords) ? a.keywords : [];

  return {
    ...base,
    // Google's own SHARE of the one daily budget, same split as Meta's, sending the full
    // `budgetDaily` to both platforms is what made a "$50/day" plan spend $100/day.
    budgetAmount: googleDailyShare(ctx),
    // The provider's enum is lowercase; `googleChannel` is the same SEARCH/DISPLAY choice
    // the direct payload builder makes, so both routes target the same network.
    campaignType: googleChannel(ctx.strategy.goal).toLowerCase(),
    headline: wholeAtLaunch(firstFilled(headlines[0], ctx.strategy.name), CREATIVE_LIMITS.google.headline.max, "headline", "Google"),
    body: firstFilled(descriptions[0], ctx.strategy.objective, ctx.strategy.name),
    additionalHeadlines: headlines.slice(1),
    additionalDescriptions: descriptions.slice(1),
    ...(keywords.length ? { keywords } : {}),
  };
}

// ─── response parsing ────────────────────────────────────────────────────────

/**
 * The platform ids out of a 201, whichever of the two documented shapes came back:
 * `{ ad: Ad }` for a single creative, or `{ ads: Ad[], platformCampaignId, platformAdSetId }`
 * for the multi-creative shape. Read both rather than betting on one.
 */
export function parseCreateResponse(body: any): { campaignId: string | null; adsetId: string | null } {
  const first = body?.ad ?? (Array.isArray(body?.ads) ? body.ads[0] : null);
  const pick = (k: string): string | null => {
    const v = body?.[k] ?? first?.[k];
    return v == null || v === "" ? null : String(v);
  };
  return { campaignId: pick("platformCampaignId"), adsetId: pick("platformAdSetId") };
}

// ─── HTTP ────────────────────────────────────────────────────────────────────

/**
 * One place for auth, timeout and error shaping. Never throws.
 *
 * Errors carry the PROVIDER'S OWN WORDS. "Launch failed" is unactionable when an owner is
 * staring at a campaign that didn't go out, this is the same lesson `socialPosts.failureReason`
 * came from, applied to `adStrategies.launchError`.
 */
async function api<T>(path: string, init: RequestInit = {}): Promise<ConnectorApiResult<T>> {
  if (!ENV.socialConnectorKey) return { ok: false, error: "Ad launching isn't set up yet." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ENV.socialConnectorUrl.replace(/\/$/, "")}${path}`, { // parse-only: URL syntax
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${ENV.socialConnectorKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json().catch((e) => optionalRead("the ad provider's reply body", e))) as any;
    if (!res.ok) {
      return { ok: false, error: body?.error || body?.message || `The ad provider returned ${res.status}.` };
    }
    return { ok: true, data: body as T };
  } catch (e: unknown) {
    return {
      ok: false,
      error: (e as Error)?.name === "AbortError"
        ? "The ad provider took too long to respond."
        : (e as Error)?.message ?? "The ad provider request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

// ─── account resolution ──────────────────────────────────────────────────────

/**
 * The provider ids to launch into, read LIVE from that business's own profile.
 *
 * The account id is never accepted from a caller, same tenant-isolation rule as
 * `socialConnector.publishForBusiness`, and the reason is the provider's own documented
 * behaviour: "The API doesn't prevent cross-tenant account access, your application layer
 * must enforce this boundary."
 *
 * Live rather than from our `adAccountConnections` row because that row stores only
 * `externalAccountId` (`act_…`); the provider's `accountId`, the OTHER id `/ads/create`
 * needs, was never persisted. Reading both together also means the currency we bill in
 * is the currency the account reports right now, not one we remember.
 */
export async function resolveConnectorTarget(
  businessId: number,
  platform: AdPlatform,
): Promise<ConnectorApiResult<ConnectorTarget>> {
  const res = await listAdAccounts(businessId, platform);
  if (!res.ok) return res;
  const usable = res.data.find((acc) => acc.usable) ?? res.data[0];
  if (!usable) return { ok: false, error: "No ad account is connected for this platform yet." };
  if (usable.unusableReason) {
    return { ok: false, error: `${usable.name}: ${usable.unusableReason}` };
  }
  return {
    ok: true,
    data: { accountId: usable.accountId, adAccountId: usable.externalAccountId, currency: usable.currency },
  };
}

// ─── launch ──────────────────────────────────────────────────────────────────

export type ConnectorLaunchOutcome =
  | { ok: true; result: LaunchResult }
  | { ok: false; error: string; payloads: Record<string, unknown> };

/** A plan whose budget currency is not on file is not launched (Rule 4, BUILD-1031): never read as USD. */
export const BUDGET_CURRENCY_NOT_SET = "This plan's budget currency is not set: convert its budget to your ad account's currency, then launch it. Nothing was sent.";

/**
 * Create the campaign → ad set → ad through the provider, PAUSED.
 *
 * Deliberately no retries. `POST /ads/create` is documented as not idempotent at the
 * platform level ("a blind retry creates a second campaign/ad set/ad"), and a duplicated
 * campaign is a duplicated budget on someone's card. The owner retries from the UI, sees
 * what happened, and can check Ads Manager first, which is the right person to make that
 * call. (The provider offers an `Idempotency-Key` header; wiring it up needs a stable key
 * per launch ATTEMPT, which is a follow-up, not something to fake with a random uuid.)
 */
export async function launchViaConnector(
  businessId: number,
  platform: AdPlatform,
  ctx: LaunchContext,
): Promise<ConnectorLaunchOutcome> {
  const blocked = moduleOff("front-of-house") ?? connectorLaunchUnavailable(platform);
  if (blocked) return { ok: false, error: blocked, payloads: {} };

  // ⚠️ BEFORE the account lookup, so a launch with no picture costs ZERO network calls.
  //
  // This is the local half of the failure that motivated all of it: a real launch reached
  // Meta and came back "imageUrl or video is required. Nothing was spent." Correct, safe -
  // and a round trip to learn something we could see from here. Same shape as
  // `socialConnector.publishForBusiness` refusing a text-only Instagram post: the platform
  // rejects it, so we say so ourselves, in words that name the fix.
  const missingMedia = launchMediaBlocker(platform, ctx.strategy.creatives);
  if (missingMedia) return { ok: false, error: missingMedia, payloads: {} };

  const target = await resolveConnectorTarget(businessId, platform);
  if (!target.ok) return { ok: false, error: target.error, payloads: {} };

  // The plan's own currency has to match the account's, or the number we send means
  // something else entirely. We do NOT convert here, `paidStrategy.convertBudget` is the
  // one place a rate is applied, at a real dated ECB rate the owner is shown.
  // Rule 4 (BUILD-1031): a currency not on file is never read as USD; the plan is not launched.
  if (ctx.strategy.budgetCurrency == null) return { ok: false, error: BUDGET_CURRENCY_NOT_SET, payloads: {} };
  const planCurrency = ctx.strategy.budgetCurrency.toUpperCase();
  const acctCurrency = target.data.currency?.toUpperCase() ?? null;
  if (acctCurrency && acctCurrency !== planCurrency) {
    return {
      ok: false,
      payloads: {},
      error: `This plan is budgeted in ${planCurrency} but the ad account bills in ${acctCurrency}. Convert the budget first, nothing was launched.`,
    };
  }

  // Copy over a platform's limit stops the launch here, said, with nothing created (wholeAtLaunch).
  let payload: ReturnType<typeof buildConnectorAdRequest>;
  try { payload = buildConnectorAdRequest(platform, ctx, target.data); }
  catch (e) { return { ok: false, error: (e as Error).message, payloads: {} }; }
  const res = await api<any>("/ads/create", { method: "POST", body: JSON.stringify(payload) });
  // The request body is returned either way so a failure is inspectable without a log dive.
  if (!res.ok) return { ok: false, error: reframeLaunchError(res.error), payloads: { create: payload } };

  const { campaignId, adsetId } = parseCreateResponse(res.data);
  return {
    ok: true,
    result: {
      dryRun: false,
      payloads: { create: payload, response: res.data },
      externalCampaignId: campaignId,
      externalAdsetId: adsetId,
      note: `Created in your ${platform === "meta" ? "Meta" : "Google"} ad account, PAUSED: nothing spends until you switch it on.`,
    },
  };
}

/**
 * Ask Meta to VALIDATE the whole ad without creating it (`validateOnly: true`).
 *
 * This is the honest proof that the pipeline works: Meta checks the entire
 * campaign → ad set → creative → ad structure against the real account and creates
 * NOTHING. Verified live, it returns 200 "Validation passed for every node Meta can
 * validate without creating" even on an account with no payment method, which is exactly
 * what separates "our ad is correct" from "the account needs billing set up".
 *
 * Runs the same guards and builds the same payload as `launchViaConnector`, so a green
 * check here means the real launch will succeed the moment a card exists.
 */
export async function validateViaConnector(
  businessId: number,
  platform: AdPlatform,
  ctx: LaunchContext,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const blocked = connectorLaunchUnavailable(platform);
  if (blocked) return { ok: false, error: blocked };

  const missingMedia = launchMediaBlocker(platform, ctx.strategy.creatives);
  if (missingMedia) return { ok: false, error: missingMedia };

  const target = await resolveConnectorTarget(businessId, platform);
  if (!target.ok) return { ok: false, error: target.error };

  if (ctx.strategy.budgetCurrency == null) return { ok: false, error: BUDGET_CURRENCY_NOT_SET };
  const planCurrency = ctx.strategy.budgetCurrency.toUpperCase();
  const acctCurrency = target.data.currency?.toUpperCase() ?? null;
  if (acctCurrency && acctCurrency !== planCurrency) {
    return { ok: false, error: `This plan is budgeted in ${planCurrency} but the ad account bills in ${acctCurrency}. Convert the budget first.` };
  }

  const payload = { ...buildConnectorAdRequest(platform, ctx, target.data), validateOnly: true };
  const res = await api<any>("/ads/create", { method: "POST", body: JSON.stringify(payload) });
  // A payment-method 400 during VALIDATION would be a provider quirk, but reframe it the
  // same way so the owner still gets an actionable message rather than a raw subcode.
  if (!res.ok) return { ok: false, error: reframeLaunchError(res.error) };
  return { ok: true };
}
