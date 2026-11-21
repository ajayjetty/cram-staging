import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { isValidTimezone } from "../timezone";
import {
  getBusinessByUserId,
  createBusiness,
  updateBusiness,
  createStrategy,
  getActiveStrategy,
  insertStrategyItems,
  getStrategyItems,
  updateStrategyItem,
  insertFeedItem,
} from "../db";
import {
  autocompleteBusiness,
  placeDetails,
  isPlacesConfigured,
} from "../places";
import { invokeLLM } from "../_core/llm";
import { extractJsonObject, industryLabel } from "../businessContext";
import { saveHours } from "../hoursSave";
import { profileForScreens } from "../profileForScreens";

// The live Cram capabilities a strategy item can map to. Keep in sync with
// the product; the strategy generator is told to use ONLY these tool keys.
const TOOL_KEYS = [
  "receptionist", // AI voice receptionist
  "reviews", // reputation: reply to reviews
  "reviewRequests", // ask customers for reviews
  "campaigns", // email/SMS marketing
  "geo", // AI-search / local visibility
  "social", // social posts
] as const;

const VALID_INDUSTRIES = ["dental", "legal", "medical", "realestate", "restaurant", "retail", "other"];

// Shape the wizard sends up when saving profile progress. Everything optional so
// each step can save independently; we upsert onto the single business row.
const profileInput = z.object({
  name: z.string().min(1).optional(),
  // His business's time zone, as he picks it at sign-up (Rule 4, BUILD-1031: never guessed).
  timezone: z.string().trim().min(1).max(64).refine((tz) => isValidTimezone(tz), { message: "That time zone is not one this server knows." }).optional(),
  vertical: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  address: z.string().optional(),
  googlePlaceId: z.string().optional(),
  hours: z.array(z.string()).optional(),
  googleRating: z.string().optional(),
  googleReviewCount: z.number().optional(),
  googlePhotoUrl: z.string().optional(),
  goals: z.array(z.string()).optional(),
  toolsUsed: z.array(z.string()).optional(),
  toolsWanted: z.array(z.string()).optional(),
  brandTone: z.string().optional(),
  serviceRadiusMiles: z.number().optional(),
  preferredChannels: z.object({ sms: z.boolean(), email: z.boolean() }).partial().optional(),
  languages: z.array(z.string()).optional(),
  onboardingStep: z.number().optional(),
});

function normalizeIndustry(v?: string): string {
  // parse-only: checks a typed enum value
  return v && VALID_INDUSTRIES.includes(v) ? v : "other";
}

export const onboardingRouter = router({
  // Whether Google Places autofill is available (founder's key present).
  placesConfigured: protectedProcedure.query(() => ({ configured: isPlacesConfigured() })),

  // As-you-type business search.
  searchBusiness: protectedProcedure
    .input(z.object({ query: z.string() }))
    .query(async ({ input }) => {
      if (input.query.trim().length < 3) return [];
      try {
        return await autocompleteBusiness(input.query);
      } catch (e: any) {
        // Never hard-fail the wizard on a Places hiccup, let the user type manually.
        console.error("[onboarding.searchBusiness]", e?.message);
        return [];
      }
    }),

  // Full details for a chosen place → pre-fill payload.
  getPlaceDetails: protectedProcedure
    .input(z.object({ placeId: z.string() }))
    .query(async ({ input }) => {
      try {
        return await placeDetails(input.placeId);
      } catch (e: any) {
        console.error("[onboarding.getPlaceDetails]", e?.message);
        return null;
      }
    }),

  // Upsert the business profile as the wizard progresses.
  saveProfile: protectedProcedure
    .input(profileInput)
    .mutation(async ({ ctx, input }) => {
      // Each pick in its typed home (0045): the lists in their columns, the channels as two yes-or-nos, the hours as rows.
      const { hours, goals, toolsUsed, toolsWanted, preferredChannels, languages, ...plain } = input;
      const patch: Record<string, unknown> = {
        ...plain,
        ...(goals !== undefined ? { goalKeys: goals } : {}),
        ...(toolsUsed !== undefined ? { toolsInUse: toolsUsed } : {}),
        ...(toolsWanted !== undefined ? { helpWantedKeys: toolsWanted } : {}),
        ...(preferredChannels?.sms !== undefined ? { prefersSms: preferredChannels.sms } : {}),
        ...(preferredChannels?.email !== undefined ? { prefersEmail: preferredChannels.email } : {}),
        ...(languages !== undefined ? { languageCodes: languages } : {}),
      };
      if (input.industry !== undefined) patch.industry = normalizeIndustry(input.industry);

      const existing = await getBusinessByUserId(ctx.user.id);
      if (existing) {
        if (hours) await saveHours(existing.id, hours, { op: "hours", said: "onboarding" });
        await updateBusiness(existing.id, patch as any);
        const after = await getBusinessByUserId(ctx.user.id);
        return after ? profileForScreens(after) : after;
      }
      if (!input.name) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Business name is required to start." });
      }
      const created = await createBusiness({
        userId: ctx.user.id,
        name: input.name,
        industry: normalizeIndustry(input.industry) as any,
        ...(patch as any),
      });
      if (created && hours) await saveHours(created.id, hours, { op: "hours", said: "onboarding" });
      const made = await getBusinessByUserId(ctx.user.id);
      return made ? profileForScreens(made) : made;
    }),

  // Generate a tailored strategy from everything collected, persist it as
  // strategy + items (each mapped to a real tool). AI-authored; two humans can
  // add to it afterward.
  generateStrategy: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish your business profile first." });

    const goals = biz.goalKeys ?? [];
    const toolsUsed = biz.toolsInUse ?? [];
    const toolsWanted = biz.helpWantedKeys ?? [];

    const prompt = `You are Cram's growth strategist for businesses. Build a concrete first-30-days plan for this business, using ONLY Cram's available tools.

BUSINESS
- Name: ${biz.name}
- Type: ${biz.vertical || industryLabel(biz.industry)}
- Location: ${biz.address || "not on file"}
- Google rating: ${biz.googleRating || "not on file"} (${biz.googleReviewCount != null ? `${biz.googleReviewCount} reviews` : "review count not on file"})
- Website: ${biz.website || "not on file"}

OWNER'S INPUT
- Goals: ${goals.join(", ") || "grow and retain customers"}
- Tools they already use: ${toolsUsed.join(", ") || "none"}
- Wants help with: ${toolsWanted.join(", ") || "n/a"}
- Preferred tone: ${biz.brandTone || "not on file"}
- Service radius: ${biz.serviceRadiusMiles != null ? `${biz.serviceRadiusMiles} miles` : "not on file"}

AVAILABLE TOOLS (use the exact key)
- receptionist: AI answers every call, books appointments, texts missed callers
- reviews: auto-reply to Google reviews, protect reputation
- reviewRequests: ask happy customers for reviews (grow rating)
- campaigns: email/SMS marketing to the customer list
- geo: get found on Google + AI search (ChatGPT/Perplexity)
- social: AI social posts

Return STRICT JSON only, no prose:
{
  "summary": "2-3 sentence plain-English plan overview addressed to the owner",
  "items": [
    { "title": "short action title", "description": "one sentence on what we'll do and why it maps to their goal", "tool": "<one of the tool keys>", "priority": "urgent|high|medium|low" }
  ]
}
Give 4-6 items, ordered by impact for THIS business. Every item's tool MUST be one of: ${TOOL_KEYS.join(", ")}.`;

    // A failed call, or an answer with no plan in it, is the direct error (the owner, 10-05).
    const response = await invokeLLM({ factsOnly: true,
      messages: [
        { role: "system", content: "You produce concise, concrete business growth plans as STRICT JSON." },
        { role: "user", content: prompt },
      ],
    });
    const raw = (response.choices[0]?.message?.content as string) ?? "";
    const parsed = extractJsonObject(raw) as any;
    const summary: string = typeof parsed?.summary === "string" ? parsed.summary : "";
    const items: Array<{ title: string; description?: string; tool?: string; priority?: string }> = Array.isArray(parsed?.items) ? parsed.items : [];
    if (!items.length) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Building the plan failed: the AI's answer had no plan items in it." });

    // Sanitize: every item the plan holds is kept (rule 1); the title fits its column.
    const clean = items
      .filter((it) => it && typeof it.title === "string")
      .map((it, i) => ({
        title: it.title.slice(0, 200),
        description: it.description || null,
        // parse-only: checks a typed enum value
        tool: TOOL_KEYS.includes(it.tool as any) ? (it.tool as string) : "campaigns",
        // parse-only: checks a typed enum value
        priority: ["urgent", "high", "medium", "low"].includes(it.priority ?? "") ? (it.priority as string) : "medium",
        sortOrder: i,
      }));

    const strategy = await createStrategy({ businessId: biz.id, summary, createdBy: "ai" });
    const savedItems = await insertStrategyItems(
      clean.map((c) => ({
        strategyId: strategy.id,
        businessId: biz.id,
        title: c.title,
        description: c.description,
        tool: c.tool,
        priority: c.priority,
        addedBy: "ai",
        sortOrder: c.sortOrder,
      })),
    );

    return { strategy, items: savedItems };
  }),

  // Read the active strategy + its items (dashboard + onboarding review screen).
  getStrategy: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { strategy: null, items: [] };
    const strategy = await getActiveStrategy(biz.id);
    const items = await getStrategyItems(biz.id);
    return { strategy: strategy ?? null, items };
  }),

  // Owner adds their own play to the strategy (two-humans-in-the-loop).
  addStrategyItem: protectedProcedure
    .input(z.object({ title: z.string().min(1), description: z.string().optional(), tool: z.string().optional(), priority: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "No business found." });
      const strategy = (await getActiveStrategy(biz.id)) ?? (await createStrategy({ businessId: biz.id, summary: "", createdBy: "owner" }));
      const rows = await insertStrategyItems([
        {
          strategyId: strategy.id,
          businessId: biz.id,
          title: input.title,
          description: input.description ?? null,
          // parse-only: checks a typed enum value
          tool: TOOL_KEYS.includes(input.tool as any) ? input.tool : null,
          // parse-only: checks a typed enum value
          priority: ["urgent", "high", "medium", "low"].includes(input.priority ?? "") ? input.priority! : "medium",
          addedBy: "owner",
          sortOrder: 99,
        },
      ]);
      return rows[0];
    }),

  // Toggle an item's status (activate / done / dismiss).
  setItemStatus: protectedProcedure
    .input(z.object({ id: z.number(), status: z.enum(["suggested", "active", "done", "dismissed"]) }))
    .mutation(async ({ input }) => {
      await updateStrategyItem(input.id, { status: input.status });
      return { ok: true };
    }),

  // Finish onboarding → start the 14-day trial working. Marks complete and drops
  // a welcome item into the dashboard feed.
  /**
   * ONBOARDING IN ONE SITTING (R3; server/brokerSetup.ts): the five steps as his records stand, each done or not, what was saved and what
   * is not on file. A read; no model call.
   */
  brokerSetup: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "No business found." });
    const { withBusinessScope } = await import("../tenant");
    const { recordsFor } = await import("../verticalModule");
    const { zoneOfId } = await import("../zone");
    return withBusinessScope(biz.id, async () => (await import("../brokerSetup")).brokerSetup(biz.id, await recordsFor(biz.id), await zoneOfId(biz.id)));
  }),
  complete: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "No business found." });
    // A business email is mandatory, it's the Reply-To on every customer email,
    // so without it replies would fall back to our platform inbox.
    // parse-only: an email address's format
    if (!biz.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(biz.email.trim())) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Add a business contact email before finishing, it's where customer replies go." });
    }
    await updateBusiness(biz.id, { onboardingCompletedAt: new Date(), onboardingStep: 7 } as any);
    try {
      await insertFeedItem({
        businessId: biz.id,
        feedType: "briefing",
        agentType: "system",
        content: `Welcome to Cram, ${biz.name}! Your 14-day trial is live and your crew is starting on your strategy. Review your plays anytime on the dashboard.`,
      } as any);
    } catch (e: any) {
      console.error("[onboarding.complete] feed", e?.message);
    }
    return { ok: true };
  }),
});
