import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { publicPageProcedure, router } from "../_core/trpc";
import { getBusinessById, insertFeedItem, getReviewsByBusinessId, insertFeedback, getPublicFeedback, getReviewResponsesByBusinessId, markHelpful as markHelpfulDb } from "../db";
import { invokeLLM } from "../_core/llm";
import { industryLabel, locationHint, extractJsonObject } from "../businessContext";
import { notifyOwner } from "../_core/notification";
import { reviewPostUrl } from "../reviewLinks";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { optionalRead, backgroundWriteFailed } from "../notRead";
import { averageStars, starred, starsShort } from "../../shared/reviewWords";

const sentimentFor = (rating?: number | null) => (rating == null ? "neutral" : rating >= 4 ? "positive" : rating === 3 ? "neutral" : "negative");

// In-memory AI-insights cache (per business, 10-min TTL) so the fast-polling wall
// never triggers an LLM call on the hot path. First miss serves no summary and kicks off
// generation in the background; subsequent loads get the AI themes. A failed call is kept as
// its direct error (`error`), never replaced by other words.
/** A theme as the model read it: its label and how many of the numbered reviews it named as saying it. */
type Theme = { label: string; count: number };
const insightsCache = new Map<number, { text: string; themes: Theme[]; at: number; generating?: boolean; error?: string }>();
const INSIGHTS_TTL = 10 * 60_000;

/**
 * A visitor's call that failed: the visitor sees nothing, and the owner gets the direct error
 * in his feed (the owner, 10-05), as the website chat does.
 */
async function tellOwnerItFailed(businessId: number, what: string, e: unknown): Promise<void> {
  const why = String((e as { message?: string })?.message ?? e).slice(0, 500);
  console.error(`[reviewAssist] ${what}:`, why);
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: "reputation",
    content: `${what}: ${why}`,
    metadata: { source: "review_page", link: "/reputation", cta: "See reviews" },
  } as any).catch((err: any) => console.error("[reviewAssist] feed note failed:", err?.message));
}


// PUBLIC, powers the friction-free review page a customer lands on from a review
// request. No auth: the customer isn't a user. Happy customers are helped to draft
// a review then sent to Google; unhappy ones are routed to PRIVATE feedback (never
// pushed to a public review, standard, compliant reputation practice).
export const reviewAssistRouter = router({
  info: publicPageProcedure
    // The platform the request was for (New feature 26): the page sends the customer there.
    .input(z.object({ businessId: z.number(), platform: z.string().max(24).optional() }))
    .query(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) return null;
      const post = reviewPostUrl(biz as never, input.platform);
      return {
        name: biz.name,
        logoUrl: biz.logoUrl ?? null,
        photoUrl: biz.googlePhotoUrl ?? null,
        city: locationHint(biz.address),
        industry: biz.industry,
        googleUrl: reviewPostUrl(biz as never).url,
        postUrl: post.url,
        postLabel: post.label,
      };
    }),

  // Assemble a natural, first-person review from what the customer TAPPED, never
  // inventing specifics they didn't indicate. They edit it before posting.
  generate: publicPageProcedure
    .input(z.object({
      businessId: z.number(),
      rating: z.number().int().min(1).max(5),
      aspects: z.array(z.string().max(60)).max(12).default([]),
      note: z.string().max(500).optional(),
    }))
    .mutation(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const prompt = `Turn a happy customer's own feedback into a SHORT, genuine first-person review for ${biz.name}, a ${industryLabel(biz.industry)}.
Rating the customer gave: ${input.rating}/5.
What they said was great: ${input.aspects.length ? input.aspects.join(", ") : "(none selected)"}.
Their own words: "${(input.note ?? "").trim() || "(none)"}".
Write 2–4 warm, natural sentences in the CUSTOMER'S voice (first person, "I"). Use ONLY what they indicated, do NOT invent details, names, dates, or specifics they didn't mention. No hashtags, no sign-off, no quotation marks.`;
      try {
        const resp = await invokeLLM({ factsOnly: true,
          messages: [
            { role: "system", content: FAIR_HOUSING_RULES },
            { role: "system", content: "You help a genuinely happy customer put their OWN experience into words for a review. Honest, natural, first-person. Never fabricate specifics." },
            { role: "user", content: prompt },
          ],
        });
        // parse-only: punctuation trimmed for display
        const draft = String(resp.choices[0]?.message?.content ?? "").trim().replace(/^["']|["']$/g, "");
        if (!draft) throw new Error("the AI returned no text");
        return { draft };
      } catch (e) {
        // The customer is shown no draft and writes their own; no words are assembled for them.
        await tellOwnerItFailed(biz.id, "A customer's review draft on your review page was not written", e);
        return { draft: "" };
      }
    }),

  // The public REVIEW WALL: rating stats + reviews + live public feedback. Fast +
  // LLM-free so it can be polled every few seconds for real-time updates.
  wall: publicPageProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) return null;
      const [reviews, fb, responses] = await Promise.all([getReviewsByBusinessId(biz.id), getPublicFeedback(biz.id), getReviewResponsesByBusinessId(biz.id).catch((e) => optionalRead("the owner's replies on the public review wall", e))]);
      // Owner replies to show inline (prefer posted, else approved).
      const replyBy = new Map<number, string>();
      for (const rr of (responses ?? []) as any[]) {
        if (rr.status === "posted" || rr.status === "approved") {
          if (!replyBy.has(rr.reviewId) || rr.status === "posted") replyBy.set(rr.reviewId, rr.draftContent);
        }
      }
      // Reviews given no stars count as reviews and are left out of the average and the star counts (rule 3); with no
      // review that gave stars the average is 0, which the wall shows as "-".
      const withStars = starred(reviews);
      const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const r of withStars) dist[r.rating] = (dist[r.rating] ?? 0) + 1;
      const total = reviews.length;
      const avg = averageStars(reviews) ?? 0;

      // Aggregate ALL sources into one hub: per-platform rating + counts, plus the
      // in-app channels (on-page, audio, video, text-message reviews).
      const byPlatform: Record<string, typeof reviews> = {};
      // A review with no site on file is grouped as that, never as Google's (Rule 4, the desk's ruling 10-30).
      for (const r of reviews) (byPlatform[(r.platform || "not on file").toLowerCase()] ??= []).push(r);
      const sources = Object.entries(byPlatform).map(([platform, rs]) => {
        const a = averageStars(rs);
        return {
          platform, count: platform === "google" && biz.googleReviewCount ? biz.googleReviewCount : rs.length,
          // null: no review on this site gave stars (said "no stars given" on the wall).
          avg: platform === "google" && biz.googleRating ? Number(biz.googleRating) : a == null ? null : Math.round(a * 10) / 10,
        };
      }).sort((a, b) => b.count - a.count);
      const channels = {
        audio: fb.filter((f) => f.mediaType === "audio").length,
        video: fb.filter((f) => f.mediaType === "video").length,
        text: fb.filter((f) => f.source === "sms").length,
        onPage: fb.filter((f) => f.source === "web" && f.mediaType === "text").length,
      };
      return {
        business: { name: biz.name, logoUrl: biz.logoUrl ?? null, photoUrl: biz.googlePhotoUrl ?? null, city: locationHint(biz.address), googleRating: biz.googleRating, googleReviewCount: biz.googleReviewCount },
        stats: { total, avg: Math.round(avg * 10) / 10, distribution: dist, positivePct: withStars.length ? Math.round(((dist[4] + dist[5]) / withStars.length) * 100) : 0, sources, channels },
        reviews: reviews.sort((a, b) => new Date(b.reviewedAt ?? b.createdAt).getTime() - new Date(a.reviewedAt ?? a.createdAt).getTime())
          .map((r) => ({ id: r.id, name: r.reviewerName, rating: r.rating, text: r.reviewText, platform: r.platform, at: r.reviewedAt ?? r.createdAt, reply: replyBy.get(r.id) ?? null, helpful: (r as any).helpfulCount ?? 0 /* rule4-ok: visitor helpful-click counter the code increments */, businessName: biz.name })),
        feedback: fb.map((f) => ({ id: f.id, name: f.authorName, rating: f.rating, text: f.body, sentiment: f.sentiment, source: f.source, mediaType: f.mediaType, mediaUrl: f.mediaUrl, at: f.createdAt, helpful: (f as any).helpfulCount ?? 0 /* rule4-ok: visitor helpful-click counter the code increments */ })),
      };
    }),

  // A visitor marks a review/feedback as helpful (client dedups via localStorage).
  markHelpful: publicPageProcedure
    .input(z.object({ kind: z.enum(["review", "feedback"]), id: z.number() }))
    .mutation(async ({ input }) => markHelpfulDb(input.kind, input.id)),

  // AI Q&A over the reviews, visitors ask anything and get an answer grounded
  // in what real customers said (the "advanced Trustpilot" differentiator).
  ask: publicPageProcedure
    .input(z.object({ businessId: z.number(), question: z.string().min(2).max(200) }))
    .mutation(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const [reviews, fb] = await Promise.all([getReviewsByBusinessId(biz.id), getPublicFeedback(biz.id)]);
      const corpus = [
        ...reviews.filter((r) => r.reviewText).map((r) => `(${starsShort(r.rating)}) ${r.reviewText}`),
        // Rule 4: feedback with no stars reads "no stars given", as a review does.
        ...fb.filter((f) => f.body).map((f) => `(${starsShort(f.rating)}) ${f.body}`),
      ].join("\n");
      if (!corpus) return { answer: "There aren't enough reviews yet to answer that." };
      try {
        const resp = await invokeLLM({ factsOnly: true,
          messages: [
            { role: "system", content: FAIR_HOUSING_RULES },
            { role: "system", content: `Answer a shopper's question about ${biz.name} using ONLY the customer reviews provided. Be specific and honest; if the reviews mention it, say what customers said; if they don't cover it, say the reviews don't mention it. 1-3 sentences, friendly. Never invent facts.` },
            { role: "user", content: `Reviews:\n${corpus}\n\nQuestion: ${input.question}` },
          ],
        });
        const answer = String(resp.choices[0]?.message?.content ?? "").trim();
        if (!answer) throw new Error("the AI returned no text");
        return { answer };
      } catch (e) {
        await tellOwnerItFailed(biz.id, `A visitor's question on your review wall was not answered ("${input.question}")`, e);
        return { answer: "" };
      }
    }),

  // AI insights over the reviews (cached, not on the polled path).
  insights: publicPageProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) return { text: "", themes: [], sentiment: null };
      const [reviews, fb] = await Promise.all([getReviewsByBusinessId(biz.id), getPublicFeedback(biz.id)]);
      const rated = [
        // Rule 4: a review given no stars keeps no rating, and the split below leaves it out.
        ...reviews.map((r) => ({ rating: r.rating as number | null, text: r.reviewText })),
        ...fb.map((f) => ({ rating: f.rating as number | null, text: f.body })),
      ];
      const withRating = rated.filter((r): r is { rating: number; text: typeof r.text } => r.rating != null && r.rating > 0);
      // Deterministic sentiment split (computed fresh, no LLM).
      const sentiment = {
        positive: withRating.filter((r) => r.rating >= 4).length,
        neutral: withRating.filter((r) => r.rating === 3).length,
        negative: withRating.filter((r) => r.rating > 0 && r.rating <= 2).length,
      };
      // Rating trend over the last 6 calendar months (avg + count per month).
      const now = new Date();
      const trend: Array<{ label: string; avg: number; count: number }> = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
        const inMonth = reviews.filter((r) => { const t = new Date((r.reviewedAt ?? r.createdAt) as any).getTime(); return t >= d.getTime() && t < next.getTime(); });
        trend.push({ label: d.toLocaleString("en", { month: "short" }), count: inMonth.length, avg: Math.round((averageStars(inMonth) ?? 0) * 10) / 10 });
      }

      const corpus = rated.filter((r) => r.text).map((r) => String(r.text));
      if (corpus.length < 3) return { text: "", themes: [], sentiment, trend };

      // Themes and their counts both come from the model (cached): it names, for each theme, the numbers of
      // the reviews that say it, and the count is how many it named. No theme word is matched against the
      // reviews' text here (rule 14, 10-16).
      const cached = insightsCache.get(input.businessId);
      const fresh = cached && Date.now() - cached.at < INSIGHTS_TTL;
      if ((!cached || (!fresh && !cached.generating))) {
        insightsCache.set(input.businessId, { text: cached?.text ?? "", themes: cached?.themes ?? [], at: Date.now(), generating: true });
        (async () => {
          try {
            const sampled = corpus;
            const sample = sampled.map((t, i) => `${i + 1}. ${t}`).join("\n");
            const resp = await invokeLLM({ factsOnly: true,
              messages: [
                { role: "system", content: FAIR_HOUSING_RULES },
                { role: "system", content: "Analyze customer reviews. Return STRICT JSON: {\"blurb\":\"2-3 sentence what-customers-love summary, grounded only in the reviews\",\"themes\":[{\"label\":\"a SHORT lowercase theme (1-2 words), e.g. 'friendly', 'waffle cone', 'birthday cake'\",\"reviews\":[the numbers of the numbered reviews that say it]}] with 5-7 themes}" },
                { role: "user", content: `Reviews for ${biz.name}:\n${sample}` },
              ],
            });
            const obj = extractJsonObject((resp.choices[0]?.message?.content as string) ?? "") as any;
            const themes: Theme[] = (Array.isArray(obj?.themes) ? obj.themes : [])
              .filter((t: any) => t && typeof t.label === "string" && t.label.trim() && Array.isArray(t.reviews))
              .map((t: any) => ({
                label: String(t.label).toLowerCase().trim(),
                count: new Set((t.reviews as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= sampled.length)).size,
              }));
            insightsCache.set(input.businessId, { text: String(obj?.blurb ?? "").trim(), themes, at: Date.now() });
          } catch (e) {
            const error = `Review summary not written: ${e instanceof Error ? e.message : String(e)}`;
            console.error(`[reviewAssist] business ${input.businessId}: ${error}`);
            insightsCache.set(input.businessId, { text: "", themes: [], at: Date.now(), error });
          }
        })();
      }
      const cur = insightsCache.get(input.businessId);
      const themes = (cur?.themes ?? [])
        .filter((t) => t.count > 0)
        .sort((a, b) => b.count - a.count);
      return { text: cur?.text ?? "", themes, sentiment, trend, error: cur?.error };
    }),

  // Anyone can post PUBLIC feedback → streams onto the wall in real time.
  postPublic: publicPageProcedure
    .input(z.object({
      businessId: z.number(), rating: z.number().int().min(1).max(5).optional(),
      body: z.string().max(1000).default(""), name: z.string().max(120).optional(),
      mediaType: z.enum(["text", "audio", "video"]).default("text"),
      mediaUrl: z.string().url().optional(),
    }))
    .mutation(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const body = input.body.trim() || (input.mediaType === "video" ? "🎥 Video review" : input.mediaType === "audio" ? "🎙️ Audio review" : "");
      if (!body && !input.mediaUrl) throw new TRPCError({ code: "BAD_REQUEST", message: "Say something or record a clip." });
      const row = await insertFeedback({
        businessId: biz.id, rating: input.rating ?? null, body,
        authorName: input.name?.trim() || null, sentiment: sentimentFor(input.rating) as any,
        isPublic: true, source: "web", mediaType: input.mediaType, mediaUrl: input.mediaUrl ?? null,
      });
      insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "reputation", content: `💬 New public feedback on your review wall${input.rating ? ` (${input.rating}★)` : ""}: "${input.body}"`, metadata: { link: "/reputation" } }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { id: (row as any).id };
    }),

  // Low ratings → private feedback to the owner, NOT a public review.
  privateFeedback: publicPageProcedure
    .input(z.object({
      businessId: z.number(),
      rating: z.number().int().min(1).max(5),
      note: z.string().max(1000).optional(),
      name: z.string().max(120).optional(),
      contact: z.string().max(200).optional(),
    }))
    .mutation(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const who = input.name?.trim() ? input.name.trim() : "A customer";
      const detail = `${input.rating}★ private feedback from ${who}${input.contact ? ` (${input.contact})` : ""}: "${(input.note ?? "").trim() || "(no details)"}"`;
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "reputation",
        content: `⚠️ ${detail}, reach out to make it right before it becomes a public review.`,
        metadata: { link: "/reputation", cta: "View" },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      notifyOwner({ title: `Private feedback (${input.rating}★): ${biz.name}`, content: detail }).catch((e) => backgroundWriteFailed("the note to the staff", e));
      return { ok: true };
    }),
});
