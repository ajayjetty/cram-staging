import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  createAdStrategy,
  getAdStrategiesByBusinessId,
  getAdStrategyById,
  updateAdStrategy,
  deleteAdStrategy,
  getMicrositeById,
  insertFeedItem,
  getAdConnections,
  upsertAdConnection,
  getAdConnection,
  disconnectAdAccount,
  getSocialPostsByBusiness,
} from "../db";
import { invokeLLM } from "../_core/llm";
import { withBrief } from "../turnBrief";
import { makePage } from "../pages";
import { RefusedWrite } from "../entities/store";
import { ENV, isMetaAdsConfigured, isGoogleAdsConfigured } from "../_core/env";
import {
  isConnectorConfigured, supportsAdPlatform, initiateAdConnect, listAdAccounts,
  disconnectAdAccounts, listConnectedAccounts,
} from "../socialConnector";
import { extractJsonObject, industryLabel } from "../businessContext";
import { resolveGeoTarget, buildAdHandoffPlan, handoffToText } from "../ads";
import type { AdHandoffPlan } from "../adHandoffTypes";
import { getAdapter, AD_PLATFORMS, type AdPlatform } from "../adPlatforms";
// Reused, not reimplemented: the same surface→billing-platform collapse the launch
// payloads use, so the account we convert against is the account that gets charged.
import { platformsOf } from "../adPlatforms/metaPayloads";
// The ONE vendor-aware file for ads launching, the connector route that actually works
// today, since a connector-linked account has no token of ours to launch with.
import { BUDGET_CURRENCY_NOT_SET, canLaunchViaConnector, connectorLaunchUnavailable, launchViaConnector, validateViaConnector } from "../adPlatforms/connectorLaunch";
import { decryptSecret } from "../crypto";
// The three ways an ad creative gets a picture. All of them reuse code that already
// exists, the brand-kit pools that already know a .mp4 from a .jpg, the social post
// image the crew already generated, and the one image generator. See `creativeMedia`.
import { brandImagePool, brandVideoPool } from "../postImage";
import { makePicture } from "../pictureMaker";
import { withLightImageUrl } from "./socialPosts";
import { carryCreativeMedia, isUsableMediaUrl } from "../adCreativeMedia";
import {
  creativeLimitsPromptBlock,
  CUSTOM_NOTE_PROMPT_RULE,
  enforceCreativeLimits,
  describeFix,
} from "../adCopy";
import {
  RATE_SOURCE_LABEL, convertAmount, fetchRate, normalizeCurrency, resolveConversionNeed,
} from "../currency";
import { minTotalDailyBudget } from "../adPlatformSpecs";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { optionalRead, backgroundWriteFailed } from "../notRead";

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

const GOALS = ["foot_traffic", "leads", "event", "awareness"] as const;

/**
 * The deterministic net over whatever the model returned.
 *
 * THE BUG THIS EXISTS FOR: on a real plan, 3 of 4 Meta descriptions came back at 46–86
 * characters against Meta's 30, and a Google headline at 31 against a hard 30, so the
 * owner opened a freshly-written plan and got a wall of red warnings from the handoff
 * checklist. Telling the model the limits (see `creativeLimitsPromptBlock`) cuts how
 * often that happens, but an LLM cannot actually COUNT characters, so the prompt alone
 * guarantees nothing. This runs on the output BEFORE it is persisted, which is what makes
 * "born compliant" true rather than likely.
 *
 * Only ever shortens. It will never pad a field or invent a claim about the business.
 */
function applyCopyGuards(out: any, label: string): any {
  if (!out || typeof out !== "object") return out;

  if (Array.isArray(out.creatives)) {
    const { creatives, fixes } = enforceCreativeLimits(out.creatives);
    out.creatives = creatives;
    // Logged, not silent: if the model routinely needs trimming the prompt is the thing
    // to fix, and that is invisible unless the trims are on the record.
    if (fixes.length) console.warn(`[${label}] trimmed over-limit ad copy: ${fixes.map(describeFix).join("; ")}`);
  }

  // customNote is kept as the strategist wrote it (Improvement 34: no pattern drops its
  // sentences). The radius and budget shown to the owner are the structured fields, live.
  return out;
}

/**
 * The plan in Claude's reply, or the error naming what it left out. Nothing in a plan is
 * defaulted: a missing objective, platform list, audience, creatives, budget or duration
 * means no plan is saved and the owner reads why (the owner, 10-05).
 */
function planFromReply(text: string, label: string): any {
  const out = extractJsonObject(text) as any;
  if (!out || typeof out !== "object") {
    throw new Error(`The ad plan was not written: the AI's reply had no JSON in it: ${text.slice(0, 300) || "(empty)"}`);
  }
  const budget = Number(out.budgetDaily);
  const days = Number(out.durationDays);
  const missing = [
    !String(out.name ?? "").trim() && "a name",
    !String(out.objective ?? "").trim() && "an objective",
    !(Array.isArray(out.platforms) && out.platforms.length) && "platforms",
    !(out.audience && typeof out.audience === "object") && "an audience",
    !(Array.isArray(out.creatives) && out.creatives.length) && "ad copy",
    !(out.budgetDaily != null && Number.isFinite(budget) && budget > 0) && "a daily budget",
    !(out.durationDays != null && Number.isFinite(days) && days > 0) && "a duration",
  ].filter(Boolean);
  if (missing.length) throw new Error(`The ad plan was not written: the AI's reply left out ${missing.join(", ")}.`);
  out.budgetDaily = budget;
  out.durationDays = days;
  return applyCopyGuards(out, label);
}

// Core generator, shared by the tRPC procedure AND the dashboard orchestrator, so
// "run a paid ad campaign for leads" produces the same plan the Paid Ads button does.
// Writes the strategy + a feed card with a deep-link button.
export async function generateAdStrategy(
  biz: any,
  goal: (typeof GOALS)[number],
  focus: string,
  /**
   * The turn's shared brief, see server/turnBrief.ts.
   *
   * This prompt ends with "Be specific and local", which with nothing specific supplied
   * was an instruction to make something up, and it writes 3-4 ad creatives, so it made
   * up four times per run.
   */
  brief = "",
) {
  // Rule 4: an address not on file is said as not on file, never "the local area".
  const loc = biz.address || "not on file" /* rule4-ok: empty already reads as not on file */;
  const prompt = `You are a paid-media strategist for local businesses. Design a concrete, ready-to-run paid ad strategy.

Business: ${biz.name}, ${biz.vertical || industryLabel(biz.industry)}
Location: ${loc} (service radius ${biz.serviceRadiusMiles != null ? `${biz.serviceRadiusMiles} mi` : "not on file"})
Goal: ${goal}
Focus / campaign: ${focus}
Tone: ${biz.brandTone || "not on file"}

Return STRICT JSON only:
{
  "name": "short campaign name",
  "objective": "2-3 sentence plain-English plan the owner can act on",
  "platforms": ["google_search"|"google_display"|"meta_feed"|"instagram_feed"|"instagram_stories"],
  "audience": { "radiusMiles": <int>, "ageBrackets": ["25-34","35-44","45-54"] (any of "18-24","25-34","35-44","45-54","55-64","65+"; [] for all adults), "gender": "all|male|female", "interests": ["..."], "keywords": ["google search keywords"], "customNote": "extra targeting guidance" },
  "creatives": [ { "platform": "google_search|meta_feed|instagram_stories", "headline": "...", "primaryText": "...", "description": "..." } ],
  "budgetDaily": <int recommended daily USD>,
  "durationDays": <int>
}
Give 3-4 creatives across the chosen platforms. Be specific and local.

${creativeLimitsPromptBlock()}

${CUSTOM_NOTE_PROMPT_RULE}`;

  // A failed call throws its own error; a reply missing any part of the plan says what.
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You are a precise paid-media strategist. Output STRICT JSON only." },
      { role: "user", content: withBrief(prompt, brief) },
    ],
  });
  const out = planFromReply(String(resp.choices[0]?.message?.content ?? ""), "paidStrategy.generate");

  const strategy: any = await createAdStrategy({
    businessId: biz.id,
    name: String(out.name).slice(0, 250),
    goal,
    objective: String(out.objective),
    platforms: out.platforms,
    audience: out.audience,
    creatives: out.creatives,
    budgetDaily: Math.round(out.budgetDaily),
    // Its budget's currency, as it was made: the plan's prompt asks for a daily budget in USD (above), so that is a fact of this plan,
    // not a guess (Rule 4, BUILD-1031). convertBudget changes it to the ad account's currency on his word.
    budgetCurrency: "USD",
    durationDays: Math.round(out.durationDays),
    status: "draft",
  } as any);
  try {
    await insertFeedItem({
      businessId: biz.id, feedType: "briefing", agentType: "paid_ads",
      content: `📣 Drafted a paid-ads plan: "${strategy?.name ?? focus}" (${goal.replace("_", " ")}). Set the budget, radius and audience, then approve it.`,
      // `tune=1` → landing here opens the editor straight away, so a plan the CREW drafted
      // hands control back to the owner exactly like one they built on the page.
      metadata: { link: `/paid-ads?focus=${(strategy as any)?.id}&tune=1`, cta: "Set budget & launch" },
    } as any);
  } catch { /* non-fatal */ }
  return strategy;
}

// Rewrite an EXISTING strategy, either a straight regenerate (fresh take on the same
// goal/focus) or a plain-English refine ("make it cheaper", "target families"). Returns
// the same JSON shape the generator produces, so the caller can patch the row.
async function refineAdStrategy(biz: any, s: any, instruction?: string): Promise<any> {
  // The plan's budget is not necessarily dollars any more (see `convertBudget`). Say so,
  // or the model cheerfully returns "25" for a plan the ad account will read as ₹25/day.
  const currency = (s?.budgetCurrency as string | null) ?? null; // Rule 4: a currency not on file is said as not set, never USD
  const prompt = `You are a paid-media strategist for local businesses. Rewrite an EXISTING paid ad strategy.

Business: ${biz.name}, ${biz.vertical || industryLabel(biz.industry)}
Location: ${biz.address || "not on file" /* rule4-ok: empty already reads as not on file */} (service radius ${biz.serviceRadiusMiles != null ? `${biz.serviceRadiusMiles} mi` : "not on file"})
Goal: ${s.goal}
Tone: ${biz.brandTone || "not on file"}

CURRENT STRATEGY:
${JSON.stringify({
    name: s.name, objective: s.objective, platforms: s.platforms,
    audience: s.audience, creatives: s.creatives,
    budgetDaily: s.budgetDaily, durationDays: s.durationDays,
  }, null, 2)}

${instruction
    ? `Apply this change: "${instruction}". Keep everything else that still makes sense, only change what the instruction implies (and anything that logically follows from it).`
    : `Produce a FRESH take on the same goal, new angles, sharper creatives, better targeting. Don't just restate the current plan.`}

Return STRICT JSON only, same shape:
{
  "name": "short campaign name",
  "objective": "2-3 sentence plain-English plan the owner can act on",
  "platforms": ["google_search"|"google_display"|"meta_feed"|"instagram_feed"|"instagram_stories"],
  "audience": { "radiusMiles": <int>, "ageBrackets": ["25-34","35-44","45-54"] (any of "18-24","25-34","35-44","45-54","55-64","65+"; [] for all adults), "gender": "all|male|female", "interests": ["..."], "keywords": ["google search keywords"], "customNote": "extra targeting guidance" },
  "creatives": [ { "platform": "google_search|meta_feed|instagram_stories", "headline": "...", "primaryText": "...", "description": "..." } ],
  "budgetDaily": <int daily spend${currency ? ` in ${currency}` : ""}>,
  "durationDays": <int>
}
Give 3-4 creatives. Be specific and local.
${currency == null ? "This plan's budget currency is not on file." : `The budget is in ${currency}${currency === "USD" ? "" : `, this owner's ad account bills in ${currency}, so give a realistic daily figure in ${currency}, NOT in dollars`}.`}

${creativeLimitsPromptBlock()}
Copy you are KEEPING from the current strategy is subject to these limits too, if an existing line is over, shorten it rather than passing it through.

${CUSTOM_NOTE_PROMPT_RULE}`;

  // A failed call throws its own error; a reply missing any part of the plan says what. The
  // plan on file is left as it was.
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You are a precise paid-media strategist. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  return planFromReply(String(resp.choices[0]?.message?.content ?? ""), "paidStrategy.refine");
}

// Resolve everything the handoff needs (geo + landing page) and build it. Shared by
// `approve` (which generates it on the gate) and `handoff` (re-read it any time).
//
// Returns BOTH shapes from ONE build: `plan` is the structure the checklist UI renders,
// `handoff` is that same structure serialised for the clipboard (and for the older client
// that still drops a string into a `<pre>`). They cannot drift, because the text is
// derived from the plan rather than written alongside it.
/**
 * The ad account this plan would actually bill against, read LIVE from the provider.
 *
 * Live rather than from our own `adConnections` row, for the same reason `adAccounts`
 * reads live: the owner can link or remove an account outside this app, and the CURRENCY
 * is the whole point here, converting a budget into a currency we merely remember is how
 * you end up confidently wrong about someone's money.
 *
 * Preference order is the plan's own platforms (via the same `platformsOf` collapse the
 * launch payloads use), falling back to any connected account. Meta and Google could in
 * principle bill in different currencies; there is one `budgetDaily`, so we convert to the
 * account the plan actually runs on and pick the first if it runs on both.
 */
async function billingAccountFor(businessId: number, strategy: any) {
  const preferred = platformsOf({ platforms: strategy?.platforms }) as AdPlatform[];
  const order = [...preferred, ...AD_PLATFORMS.filter((p) => !preferred.includes(p))]; // parse-only: membership in a typed list, our own keys or ids
  for (const platform of order) {
    if (!supportsAdPlatform(platform) || !isConnectorConfigured()) continue;
    const res = await listAdAccounts(businessId, platform);
    if (!res.ok) continue;
    const hit = res.data.find((a) => a.currency);
    if (hit) return { platform, currency: hit.currency, minimumDailyBudget: hit.minimumDailyBudget };
  }
  return null;
}

/**
 * Keep a regenerate from quietly un-converting a budget.
 *
 * A plan converted to ₹2,406/day is still handed to the model on regenerate, and no amount
 * of prompting reliably stops it answering with the dollars-shaped "25" it was trained to
 * suggest. Written straight through, that is the original bug back again, ₹25/day, under
 * Meta's ₹95.81 floor, silently not delivering.
 *
 * So the account's OWN published floor is the deterministic net: a regenerated figure
 * below it is discarded and the owner's existing budget stands. We do not scale it by an
 * exchange rate here, the only place a rate is ever applied is `convertBudget`, where it
 * is real, dated and shown.
 */
async function safeRegeneratedBudget(businessId: number, s: any, proposed: unknown): Promise<number> {
  const current = Number(s?.budgetDaily) || 0;
  if (!Number.isFinite(proposed as number)) return current;
  const next = Math.round(proposed as number);

  const currency = normalizeCurrency((s as any)?.budgetCurrency);
  if (!currency) return next; // legacy implicit-dollars plan, unchanged behaviour

  const account = await billingAccountFor(businessId, s).catch((e) => optionalRead("the ad account's billing minimum", e));
  if (account?.currency !== currency || !account?.minimumDailyBudget) return next;

  const floor = minTotalDailyBudget(platformsOf({ platforms: s?.platforms }), account.minimumDailyBudget);
  if (next >= floor) return next;
  console.warn(`[paidStrategy.regenerate] kept ${currency} ${current}/day, model proposed ${next}, below this account's ${floor} floor`);
  return current;
}

/** Rule 4 (BUILD-1031): a plan whose daily budget or its currency is not on file is not launched or sent to a platform. */
function budgetNotSetForLaunch(s: unknown): string | null {
  const plan = s as { budgetDaily?: number | null; budgetCurrency?: string | null };
  if (plan.budgetDaily == null) return "This plan's daily budget is not set: set it, then launch it. Nothing was sent.";
  if (plan.budgetCurrency == null) return BUDGET_CURRENCY_NOT_SET;
  return null;
}

async function handoffFor(biz: any, s: any): Promise<{ handoff: string; plan: AdHandoffPlan }> {
  const geo = await resolveGeoTarget(biz, (s.audience as any)?.radiusMiles);
  let landingUrl: string | null = null;
  if (s.micrositeId) {
    const site = await getMicrositeById(biz.id, s.micrositeId);
    if (site?.slug) landingUrl = `${ENV.appUrl}/s/${site.slug}`;
  }
  const plan = buildAdHandoffPlan(biz, s, geo, landingUrl);
  return { handoff: handoffToText(plan), plan };
}

export const paidStrategyRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getAdStrategiesByBusinessId(biz.id);
  }),

  get: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const biz = await requireBiz(ctx.user.id);
    const s = await getAdStrategyById(biz.id, input.id);
    if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
    return s;
  }),

  // AI generates a full paid-ads STRATEGY (targeting + creative + budget). We do
  // not launch it, the owner runs it manually per ad account for now.
  generate: protectedProcedure
    .input(z.object({ goal: z.enum(GOALS).default("leads"), focus: z.string().min(1), eventId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const strategy = await generateAdStrategy(biz, input.goal, input.focus);
      if (input.eventId) await updateAdStrategy(biz.id, (strategy as any).id, { eventId: input.eventId } as any);
      return strategy;
    }),

  // Owner edits the plan by hand (budget, targeting, creatives…). Any change makes a
  // previously-approved checklist STALE, so we drop it back to draft for re-approval.
  update: protectedProcedure
    .input(z.object({
      id: z.number(),
      name: z.string().min(1).max(250).optional(),
      objective: z.string().optional(),
      platforms: z.array(z.string()).optional(),
      audience: z.record(z.string(), z.any()).optional(),
      creatives: z.array(z.record(z.string(), z.any())).optional(),
      budgetDaily: z.number().int().min(1).max(100000).optional(),
      durationDays: z.number().int().min(1).max(365).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const { id, ...patch } = input;
      if (!Object.keys(patch).length) return { ok: true, unapproved: false };
      const wasApproved = (s as any).launchStatus === "approved";
      await updateAdStrategy(biz.id, id, {
        ...patch,
        ...(wasApproved ? { launchStatus: "draft", approvedAt: null } : {}),
      } as any);
      return { ok: true, unapproved: wasApproved };
    }),

  // Regenerate the plan, a fresh take, or a plain-English refine ("make it cheaper",
  // "target families"). Same staleness rule as `update`.
  regenerate: protectedProcedure
    .input(z.object({ id: z.number(), instruction: z.string().max(300).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      const out = await refineAdStrategy(biz, s, input.instruction?.trim() || undefined);
      const budgetDaily = await safeRegeneratedBudget(biz.id, s, out.budgetDaily);
      const wasApproved = (s as any).launchStatus === "approved";
      await updateAdStrategy(s.businessId, s.id, {
        name: (out.name || s.name).toString().slice(0, 250),
        objective: (out.objective || s.objective || "").toString(),
        platforms: Array.isArray(out.platforms) ? out.platforms : s.platforms,
        audience: out.audience && typeof out.audience === "object" ? out.audience : s.audience,
        // New copy, the owner's OWN pictures kept, see `carryCreativeMedia`.
        creatives: Array.isArray(out.creatives)
          ? carryCreativeMedia(out.creatives, s.creatives)
          : s.creatives,
        budgetDaily,
        durationDays: Number.isFinite(out.durationDays) ? Math.round(out.durationDays) : s.durationDays,
        ...(wasApproved ? { launchStatus: "draft", approvedAt: null } : {}),
      } as any);
      return { ok: true, unapproved: wasApproved };
    }),

  // HITL GATE (Track A). Generating a strategy is safe and auto-runs; this is the
  // owner explicitly saying "yes, run this". Today it produces a launch-ready HANDOFF
  // they paste into their OWN Ads Manager (spend stays on their card, Cram never
  // fronts money). Track B hangs the real Meta/Google API launch off this same gate.
  approve: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      if ((s as any).launchStatus === "approved") {
        return { ...(await handoffFor(biz, s)), alreadyApproved: true };
      }
      const built = await handoffFor(biz, s);
      await updateAdStrategy(s.businessId, s.id, { launchStatus: "approved", approvedAt: new Date() } as any);
      await insertFeedItem({
        businessId: biz.id, feedType: "briefing", agentType: "paid_ads",
        content: `✅ You approved the "${s.name}" ad plan. Its launch checklist is ready, paste it into your Ads Manager to go live.`,
        metadata: { link: `/paid-ads?focus=${s.id}`, cta: "Open checklist" },
      } as any).catch((e) => backgroundWriteFailed("ad plan approved feed line", e));
      return { ...built, alreadyApproved: false };
    }),

  // The launch-ready checklist for an approved (or any) strategy, re-readable/copyable.
  handoff: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      return { ...(await handoffFor(biz, s)), launchStatus: (s as { launchStatus: string }).launchStatus }; // a NOT NULL column (default draft)
    }),

  /**
   * ── CREATIVE MEDIA, the three ways an ad gets a picture ──────────────────
   *
   * WHY: a real Meta launch came back "imageUrl or video is required. Nothing was spent."
   * Meta won't run a link ad without media, so until a creative has one, a paid plan can
   * never go live. The founder's own framing of the fix: "maybe we can use the already
   * generated images in social media… or generate as well… or import the brand photos or
   * videos? three options basically so the preview also uses them accordingly."
   *
   * This is options 1 and 2 (option 3 is `generateCreativeImage` below). NOTHING here is
   * new machinery, social post images come through the same `withLightImageUrl` the
   * Social page uses, and the Brand Kit comes through `brandImagePool`/`brandVideoPool`,
   * which already solve the fact that `businesses.brandPhotoUrls` is a flat untyped array
   * holding photos AND videos told apart only by file extension.
   *
   * ⚠️ Everything offered is filtered to an ABSOLUTE http(s) URL (`isUsableMediaUrl`), and
   * that filter is the point rather than tidiness: a `data:` URI means nothing to Meta,
   * and `/api/social-image/:id` is a relative, cookie-authenticated route Meta would get a
   * 401 from. Offering either would hand the owner a picture that guarantees the exact
   * launch failure we are fixing.
   */
  creativeMediaOptions: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { socialImages: [], brandImages: [], brandVideos: [], canGenerate: false };

    const posts = await getSocialPostsByBusiness(biz.id);
    const socialImages = posts
      .map(withLightImageUrl) // the Social page's own shape — not re-derived here
      .filter((p: any) => isUsableMediaUrl(p.imageUrl))
      .map((p: any) => ({
        postId: p.id as number,
        url: p.imageUrl as string,
        platform: (p.platform ?? "") as string,
        // Enough caption to recognise the picture by, not enough to be a wall of text.
        caption: String(p.content ?? "").slice(0, 90),
      }));

    return {
      socialImages,
      brandImages: brandImagePool(biz as any).filter(isUsableMediaUrl),
      brandVideos: brandVideoPool(biz as any).filter(isUsableMediaUrl),
      // Generation needs a key; say so up front rather than offering a button that throws.
      canGenerate: !!process.env.GEMINI_API_KEY,
    };
  }),

  /**
   * Option 3: generate an on-brand image for ONE creative.
   *
   * Uses the one picture maker (Improvement 5, server/pictureMaker.ts), the path a social post
   * image takes, brand colours, style notes and the owner's learned taste folded in. There
   * is deliberately no second generator.
   *
   * Returns the URL and writes NOTHING. The Ads tab is a live form the owner has not saved
   * yet, and the same rule "Fix it all" follows applies here: a change they can't see
   * before it's committed is one they can't refuse. Save persists it with the copy.
   * (Synchronous rather than the background `imagePending` dance social posts do, for the
   * same reason `socialPosts.regenerateImage` is synchronous: the owner is sitting in an
   * editor holding unsaved state, so a background write would race their own edits.)
   */
  generateCreativeImage: protectedProcedure
    .input(z.object({
      id: z.number(),
      // The creative's LIVE copy, straight from the open editor, not read back off the
      // row. The owner is mid-edit: they may have just rewritten the headline, or added
      // this ad seconds ago, in which case there is no saved creative at any index to read.
      // The strategy id is still required, because ownership is checked against a row.
      platform: z.string().max(40).optional(),
      headline: z.string().optional(),
      primaryText: z.string().optional(),
      instruction: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });

      // The ad's OWN copy is the theme, so the picture is about this ad rather than about
      // the business in general. Falls back to the plan when the ad is still blank.
      const theme = [input.headline, input.primaryText, s.objective].filter(Boolean).join(". ")
        || String(s.name ?? "");
      let url: string | null;
      try {
        // No stand-in photo: an ad's picture is drawn for this ad or the owner is told.
        ({ url } = await makePicture(biz as never, {
          use: "ad", theme,
          platform: String(input.platform ?? "meta_feed"), // rule4-ok: editor request parameter for picture shape
          instruction: input.instruction?.trim() || undefined,
        }));
      } catch (e: any) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Couldn't generate an image." }); // rule4-ok: error message text, not a record
      }
      // The drawing falls back to an inline data URI when object storage isn't
      // configured. That is fine for a social post rendered in our own app and useless
      // here: Meta can't fetch a data URI, and ~1.2MB of base64 per creative would bloat
      // every `paidStrategy.list` payload. Refuse rather than store a picture that can
      // only fail at launch.
      if (!isUsableMediaUrl(url)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          // No word about what the server needs (Bug 241): it said "Ad images need object storage configured."
          message: "The picture was drawn but could not be kept where the ad platform can fetch it, for a reason on our side, not yours. Nothing was changed on the ad.",
        });
      }
      return { imageUrl: url };
    }),

  // ── Ad-account connections (Track B) ─────────────────────────────────────
  // What the owner sees on the Paid Ads page: is each platform available at all
  // (creds + PAID_ADS_LIVE), and have they linked their own ad account yet?
  adAccounts: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const conns = biz ? await getAdConnections(biz.id) : [];

    return Promise.all(AD_PLATFORMS.map(async (platform) => {
      const c = conns.find((x) => x.platform === platform && x.status === "active");

      // TWO routes to a connected ad account, and the managed one is what unblocks this
      // today: Zernio is an approved Meta Marketing Partner and holds its own Google Ads
      // developer token, so an owner can link their ad account with NO Meta app review
      // and no developer-token application on our side. Our own direct OAuth stays as
      // the second route for when those approvals land.
      const viaConnector = supportsAdPlatform(platform) && isConnectorConfigured();
      const direct = ENV.paidAdsLive && (platform === "meta" ? isMetaAdsConfigured() : isGoogleAdsConfigured());

      // Ask the provider what's actually linked, rather than trusting our own row: the
      // owner may have connected (or removed) an account outside this app.
      const remote = viaConnector && biz ? await listAdAccounts(biz.id, platform) : null;
      const remoteAccounts = remote?.ok ? remote.data : [];
      const primary = remoteAccounts[0] ?? null;

      // A dedicated ADS login (`metaads` / `googleads`) is a deliberate act, the owner
      // went through the ads OAuth. A `facebook`/`instagram` login is not: it's a social
      // connection that happens to expose an ad account.
      const surfaces = viaConnector && biz ? await listConnectedAccounts(biz.id) : null;
      const adsOnlyLogin = (surfaces?.ok ? surfaces.data : []).some((a) =>
        platform === "meta" ? a.platform === "metaads" : a.platform === "googleads");

      return {
        platform,
        available: viaConnector || direct,
        connectVia: viaConnector ? ("connector" as const) : ("direct" as const),
        // CONNECTED means the owner deliberately linked this ad account, our own row,
        // or a dedicated ads login. NOT merely "an ad account is reachable".
        //
        // The bug that taught us the difference: a linked Instagram account exposes the
        // Meta ad account behind it, so this reported "Connected · Venkat A" for an
        // account the owner had never connected for ads, and Disconnect then did
        // nothing, because there was nothing of theirs to disconnect. Reachable is a
        // different fact from connected, and conflating them produced a button that lied
        // in both directions.
        connected: !!c || !!adsOnlyLogin,
        // Reachable through a social login the owner already has: worth offering as a
        // one-tap connect, but never presented as already done.
        // Deliberately NOT reported: whether an ad account is merely REACHABLE through
        // some other login the owner has. Surfacing "Venkat A found" for an account they
        // hadn't connected read as us having quietly gone looking through their Facebook
        // permissions, technically true, and unsettling. Until they connect, this tab
        // says nothing about what's on the other side.
        accountName: primary?.name ?? c?.accountName ?? null,
        externalAccountId: primary?.externalAccountId ?? c?.externalAccountId ?? null, // ids only, never the token
        // WHICH login this runs through, the Facebook Page for Meta. "Connected" alone
        // doesn't say whose card is about to be charged, and a business with more than
        // one Page has no way to tell which one an ad would publish from.
        viaAccountName: (() => {
          const s = (surfaces?.ok ? surfaces.data : []).find((a) =>
            platform === "meta" ? a.platform === "facebook" : a.platform.startsWith("google"));
          return s ? (s.name ?? s.username ?? null) : null;
        })(),
        connectUrl: `/api/ads/connect/${platform}`,
        // Whether Launch can actually put a campaign into this account, and if not, WHY in
        // words an owner can act on. Without this the button either hides for no stated
        // reason or promises something that quietly dry-runs, the exact failure this
        // whole path had: it always dry-ran and never said so.
        canLaunch: (!!c || !!adsOnlyLogin) && viaConnector && canLaunchViaConnector(platform),
        launchBlockedReason: connectorLaunchUnavailable(platform),
        // ⚠️ The ad account's OWN currency and floor. Our budget maths is dollars with a
        // $5/day minimum; a real account came back INR with a ₹95.81 minimum, so the UI
        // has to show the truth rather than assume USD.
        currency: primary?.currency ?? null,
        minimumDailyBudget: primary?.minimumDailyBudget ?? null,
        timezone: primary?.timezone ?? null,
        unusableReason: primary?.unusableReason ?? null,
      };
    }));
  }),

  /**
   * Begin linking an ad account through the managed connector.
   *
   * Returns a URL for the browser to open, we never build it ourselves, the provider
   * mints it. Mirrors `connectors.startConnect` for social, deliberately: same hosted
   * OAuth, same per-business profile scoping, so an ad account can't land in another
   * tenant's profile.
   */
  startAdConnect: protectedProcedure
    .input(z.object({ platform: z.enum(["meta", "google"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);

      // ALWAYS run the provider's OAuth, exactly like the Social Media connect does.
      //
      // An earlier version short-circuited when the ad account was already reachable
      // through an existing Facebook login, on the theory that re-authorising was
      // busywork. It made connecting feel like nothing happened, and it quietly
      // depended on state the owner couldn't see. Sending them through the real consent
      // screen every time is both clearer and more honest: they see exactly what they
      // are granting, and connect behaves the same way on both tabs.
      const res = await initiateAdConnect(biz.id, input.platform);
      if (!res.ok) throw new TRPCError({ code: "PRECONDITION_FAILED", message: res.error });
      return { authUrl: res.data };
    }),

  /**
   * Record a now-reachable ad account after the owner returns from the hosted OAuth.
   *
   * The gap this closes: clicking Connect sends them to Facebook/Google, they approve,
   * and they come back, but nothing on our side had written down that they'd connected
   * it. `connected` is deliberately "the owner chose this", not "an account is
   * reachable", so the card kept reading "Venkat A found, connect to use it" after a
   * successful connect. Coming back from the flow they started IS the intent.
   *
   * Idempotent, and only ever records what the provider actually reports.
   */
  syncAdAccounts: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await requireBiz(ctx.user.id);
    let linked = 0;
    for (const platform of AD_PLATFORMS) {
      if (!supportsAdPlatform(platform) || !isConnectorConfigured()) continue;
      const res = await listAdAccounts(biz.id, platform);
      const account = res.ok ? res.data[0] : null;
      if (!account) continue;
      await upsertAdConnection({
        businessId: biz.id,
        platform,
        externalAccountId: account.externalAccountId,
        accountName: account.name,
        status: "active",
      });
      linked++;
    }
    return { linked };
  }),

  disconnectAdAccount: protectedProcedure
    .input(z.object({ platform: z.enum(["meta", "google"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // Clear our own row first, that's what stops US launching into the account, and
      // it must happen even if the provider call fails.
      await disconnectAdAccount(biz.id, input.platform);
      // Then unlink at the provider. Without this the account stays linked there, the
      // live read keeps reporting it as connected, and Disconnect appears to do nothing.
      if (supportsAdPlatform(input.platform) && isConnectorConfigured()) {
        const res = await disconnectAdAccounts(biz.id, input.platform);
        if (!res.ok) return { ok: true, warning: res.error };
      }
      return { ok: true };
    }),

  /**
   * Convert a plan's daily budget into the currency the ad account actually bills in.
   *
   * THE BUG THIS EXISTS FOR: `budgetDaily` was a bare integer everyone read as dollars,
   * but Meta and Google interpret it in the AD ACCOUNT's currency. The founder's own
   * linked account is `{ currency: "INR", minimumDailyBudget: 95.81 }`, so a plan approved
   * as "$25/day" launches as ₹25/day, under a quarter of the floor. Meta accepts it and
   * then never delivers, and nothing tells the owner why.
   *
   * THE RULE: no rate, no write. There is no stand-in rate anywhere in this path, if the
   * ECB lookup fails we throw before touching the row, so the owner is never left believing
   * a conversion happened. Being unable to convert is annoying; converting at a made-up
   * rate charges the wrong amount to a real card.
   */
  convertBudget: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      // Business from the SESSION, never from input, same rule as every procedure here.
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });

      const account = await billingAccountFor(biz.id, s);
      const need = resolveConversionNeed({
        budgetCurrency: (s as any).budgetCurrency,
        accountCurrency: account?.currency,
        accountMinimum: account?.minimumDailyBudget,
      });

      const amount = Number((s as any).budgetDaily) || 0;
      if (!need.needed) {
        // Already in the account's currency (or we can't see one). Nothing to do, and a
        // no-op is not an error, the owner asked us to make sure, and we did.
        if (!account?.currency) throw new TRPCError({ code: "PRECONDITION_FAILED", message: need.reason });
        return {
          changed: false, reason: need.reason,
          from: amount, to: amount, fromCurrency: need.currency, currency: need.currency,
          rate: 1, rateDate: null as string | null, fetchedAt: null as string | null,
          source: RATE_SOURCE_LABEL, raisedToMinimum: false, unapproved: false,
        };
      }

      const rate = await fetchRate(need.from, need.to);
      if (!rate.ok) {
        // Deliberately PRECONDITION_FAILED, not INTERNAL: this is a state the owner can
        // act on (retry, or set the budget by hand in their own currency). Nothing has
        // been written at this point and nothing will be.
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `${rate.reason} Nothing was changed, your budget is still ${need.from} ${amount}/day.`,
        });
      }

      // `budgetDaily` is an integer column, so the persisted figure is whole units of the
      // target currency. Rounding UP is what keeps that safe: a fraction shaved off can
      // drop a converted budget under the platform's floor, and a budget under the floor
      // doesn't spend less, it doesn't run.
      const converted = convertAmount(amount, rate.rate, {
        currency: need.to, minimum: need.minimum, decimals: 0,
      });

      // A budget change makes a previously-approved launch checklist stale, same rule as
      // `update`, because the checklist quotes the number.
      const wasApproved = (s as any).launchStatus === "approved";
      await updateAdStrategy(s.businessId, s.id, {
        budgetDaily: converted.amount,
        budgetCurrency: need.to,
        ...(wasApproved ? { launchStatus: "draft", approvedAt: null } : {}),
      } as any);

      return {
        changed: true, reason: null as string | null,
        from: amount, to: converted.amount,
        fromCurrency: need.from, currency: need.to,
        rate: rate.rate, rateDate: rate.rateDate, fetchedAt: rate.fetchedAt,
        source: RATE_SOURCE_LABEL,
        raisedToMinimum: converted.raisedToMinimum,
        accountMinimum: need.minimum,
        unapproved: wasApproved,
      };
    }),

  // ── LAUNCH (Track B), the money gate ────────────────────────────────────
  // Only an APPROVED plan can launch. Campaigns are created PAUSED so nothing spends
  // until the owner switches them on in Ads Manager.
  //
  // TWO ROUTES, in this order:
  //  1. the MANAGED CONNECTOR (`server/adPlatforms/connectorLaunch.ts`), the provider
  //     holds the Meta/Google credential, so this works today with no app review of ours;
  //  2. our own direct OAuth adapter, for when the Meta/Google approvals land.
  //
  // Route 2 was the ONLY route until now, and that was the bug: it launches with a token
  // out of `adAccountConnections.accessToken`, but a connector-linked account deliberately
  // stores `accessToken: null` (the provider holds it). So `token` was always null, `dry`
  // was always true, and Launch could not go live for ANY connected account. Neither route
  // available still dry-runs, which keeps the whole path testable with nothing configured.
  /**
   * Ask Meta to VALIDATE the ad without creating it, the honest "does this actually
   * work?" check. Meta runs the whole campaign→ad set→creative→ad validation against the
   * real account and creates nothing, so an owner can confirm the pipeline end to end
   * without a payment method or any spend. A green result means the real Launch will
   * succeed the moment the account has a card.
   */
  preflightLaunch: protectedProcedure
    .input(z.object({ id: z.number(), platform: z.enum(["meta", "google"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });

      const platform = input.platform as AdPlatform;
      const conn = await getAdConnection(biz.id, platform);
      if (conn?.status !== "active" || !isConnectorConfigured() || !supportsAdPlatform(platform) || !canLaunchViaConnector(platform)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Connect this ad account first." });
      }

      const geo = await resolveGeoTarget(biz, (s.audience as any)?.radiusMiles);
      let landingUrl = biz.website || `${ENV.appUrl}`;
      if (s.micrositeId) {
        const site = await getMicrositeById(biz.id, s.micrositeId);
        if (site?.slug) landingUrl = `${ENV.appUrl}/s/${site.slug}`;
      }
      const unsetForLaunch = budgetNotSetForLaunch(s);
      if (unsetForLaunch) throw new TRPCError({ code: "BAD_REQUEST", message: unsetForLaunch });
      const res = await validateViaConnector(biz.id, platform, {
        strategy: s as any, geo, landingUrl, businessName: biz.name,
        externalAccountId: conn?.externalAccountId ?? "", pageId: null,
      } as any);
      if (!res.ok) throw new TRPCError({ code: "BAD_REQUEST", message: res.error });
      return { ok: true as const };
    }),

  launch: protectedProcedure
    .input(z.object({ id: z.number(), platform: z.enum(["meta", "google"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      // Launchable from APPROVED (first try) or FAILED (retry). A failed launch flips the
      // status to "failed", so gating on "approved" alone rejected every retry with
      // "approve the plan first", even though the owner already had, and the only thing
      // that changed was, say, adding the payment method Meta asked for. What must NOT
      // launch is a plan already live/paused (that would create a SECOND paid campaign)
      // or one never approved.
      const st = (s as any).launchStatus;
      if (st === "live" || st === "paused") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This plan is already in your ad account, relaunching would create a second campaign." });
      }
      if (st !== "approved" && st !== "failed") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Approve the plan first, launching spends money." });
      }

      const platform = input.platform as AdPlatform;
      const conn = await getAdConnection(biz.id, platform);
      const token = conn?.status === "active" ? decryptSecret(conn.accessToken) : null;
      // "Connected" for the managed route means our own row says the owner chose it, the
      // same intent test the Connectors card uses. `resolveConnectorTarget` then re-reads
      // the provider live, so a stale row can't launch into an account that's since gone.
      const viaConnector = conn?.status === "active"
        && isConnectorConfigured() && supportsAdPlatform(platform) && canLaunchViaConnector(platform);

      const geo = await resolveGeoTarget(biz, (s.audience as any)?.radiusMiles);
      let landingUrl = biz.website || `${ENV.appUrl}`;
      if (s.micrositeId) {
        const site = await getMicrositeById(biz.id, s.micrositeId);
        if (site?.slug) landingUrl = `${ENV.appUrl}/s/${site.slug}`;
      }
      const launchCtx = {
        strategy: s as any, geo, landingUrl, businessName: biz.name,
        externalAccountId: conn?.externalAccountId ?? "",
        pageId: null, // the owner picks the Facebook Page at connect time (Track B follow-up)
      };

      // HOW LONG IT RUNS IS HIS TO SAY (Rule 4, BUILD-1031: a duration not on file is never 14 days): a plan with none on file is not launched,
      // so no ad goes out with no end; nothing is sent and the reason is said.
      if ((s as { durationDays?: number | null }).durationDays == null) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This plan's duration is not on file: set how many days it runs, then launch it. Nothing was sent." });
      }
      // The same for what it spends a day and in which currency (Rule 4: never 25, never USD).
      const unsetForLaunch = budgetNotSetForLaunch(s);
      if (unsetForLaunch) throw new TRPCError({ code: "BAD_REQUEST", message: unsetForLaunch });
      await updateAdStrategy(s.businessId, s.id, { launchStatus: "launching", launchError: null } as any);
      try {
        let result: Awaited<ReturnType<ReturnType<typeof getAdapter>["launch"]>>;
        if (viaConnector) {
          const out = await launchViaConnector(biz.id, platform, launchCtx);
          if (!out.ok) {
            // A provider refusal is DATA, not an exception: the owner needs the provider's
            // own words on the card, the way a failed social post shows `failureReason`.
            // Throwing a bare "Launch failed" is what made this unactionable before.
            await updateAdStrategy(s.businessId, s.id, { launchStatus: "failed", launchError: out.error.slice(0, 500) } as any);
            throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: out.error });
          }
          result = out.result;
        } else {
          result = await getAdapter(platform).launch(launchCtx, token);
        }

        await updateAdStrategy(s.businessId, s.id, {
          launchStatus: result.dryRun ? "approved" : "live", // a dry run doesn't change reality
          ...(result.dryRun ? {} : {
            launchedAt: new Date(),
            externalCampaignId: result.externalCampaignId ?? null,
            externalAdsetId: result.externalAdsetId ?? null,
          }),
        } as any);

        if (!result.dryRun) {
          await insertFeedItem({
            businessId: biz.id, feedType: "briefing", agentType: "paid_ads",
            content: `🚀 Launched "${s.name}" into your ${platform === "meta" ? "Meta" : "Google"} ad account, PAUSED, so nothing spends until you switch it on.`,
            metadata: { link: `/paid-ads?focus=${s.id}`, cta: "Open Paid Ads" },
          } as any).catch((e) => backgroundWriteFailed("ad plan launched feed line", e));
        }
        return result;
      } catch (e: any) {
        if (e instanceof TRPCError) throw e; // already recorded above with the provider's wording
        await updateAdStrategy(s.businessId, s.id, { launchStatus: "failed", launchError: String(e?.message ?? e).slice(0, 500) } as any);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Launch failed." }); // rule4-ok: error message text, not a record
      }
    }),

  setStatus: protectedProcedure
    .input(z.object({ id: z.number(), status: z.enum(["draft", "live", "archived"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const s = await getAdStrategyById(biz.id, input.id);
      if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      await updateAdStrategy(biz.id, input.id, { status: input.status } as any);
      return { ok: true };
    }),

  remove: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const biz = await requireBiz(ctx.user.id);
    const s = await getAdStrategyById(biz.id, input.id);
    if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
    await deleteAdStrategy(biz.id, input.id);
    return { ok: true };
  }),

  // Convert the strategy into a landing-page magnet (a Module-2 microsite) built
  // directly from the strategy content, no extra LLM call.
  createMagnet: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const biz = await requireBiz(ctx.user.id);
    const s = await getAdStrategyById(biz.id, input.id);
    if (!s || s.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });

    const creatives = (s.creatives as any[]) ?? [];
    // Each creative a text section of the page (typed, G3.8: the old flat cards are gone).
    const sections = creatives.map((c, i) => ({
      type: "rich_text" as const,
      heading: c.headline || `Why choose us #${i + 1}`,
      body: [c.primaryText, c.description].filter(Boolean).join(" "),
    }));
    const site = await makePage(biz.id, {
      templateType: "seasonal", title: s.name, slugBase: `${biz.name}-${s.name}`,
      targetKeyword: ((s.audience as any)?.keywords?.[0]) ?? s.name,
      metaDescription: (s.objective ?? "").slice(0, 300),
      heroHeadline: creatives[0]?.headline ?? s.name,
      heroSubhead: s.objective ?? "",
      ctaText: "Claim this offer",
      sections, status: "draft",
    }, { op: "draft" }).catch((e: unknown) => { if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.words }); throw e; });
    await updateAdStrategy(s.businessId, s.id, { micrositeId: site.id } as any);
    try { await insertFeedItem({ businessId: biz.id, feedType: "briefing", agentType: "microsites", content: `Built a landing-page magnet for your "${s.name}" ad plan, review & publish it in Microsites.` } as any); } catch { /* non-fatal */ }
    return { micrositeId: site.id };
  }),
});
