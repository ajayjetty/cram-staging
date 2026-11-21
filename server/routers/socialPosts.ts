import { backgroundWriteFailed } from "../notRead";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getAllSocialPosts,
  getSocialPostsByBusiness,
  getBusinessByUserId,
  updateBusiness,
  insertActivityLog,
  insertFeedItem,
  getSocialConnection,
} from "../db";
import { makePost, postOwner, writePost } from "../posts";
import { liveOffers } from "../offers";
import { unavailableReason } from "../socialConnector";
import { approveSocialPost } from "../socialPublish";
import { invokeLLM } from "../_core/llm";
import { notifyOwner } from "../_core/notification";
import { buildOffersContext } from "../businessContext";
// ①b: brand-first images, prefer the owner's real brand-kit photos, else AI-generate
// an on-brand image (brand colors + style folded in). Shared with the orchestrator path.
import { makePicture } from "../pictureMaker";
import { FAIR_HOUSING_RULES } from "../fairHousing";

/** Distill the owner's accumulated image feedback into a short, reusable "visual
 *  taste" memory on the business. Runs after ratings so future generations learn.
 *  Fire-and-forget; never throws into the request path. */
async function learnImageStyle(bizId: number): Promise<void> {
  try {
    const posts = await getSocialPostsByBusiness(bizId);
    // Only posts the owner actually rated carry signal.
    const rated = posts
      .filter((p: any) => p.imageRating != null)
      .sort((a: any, b: any) => new Date(b.imageRatedAt ?? 0).getTime() - new Date(a.imageRatedAt ?? 0).getTime()) // rule4-ok: sort key on the rating moment the code stamped
      .slice(0, 12);
    if (rated.length < 2) return; // not enough signal yet

    const signals = rated
      .map((p: any) => `- ${p.imageRating}/5 on a ${p.platform} post${p.imageFeedback ? `: "${String(p.imageFeedback)}"` : " (no comment)"}`)
      .join("\n");

    const resp = await invokeLLM({
      messages: [
        { role: "system", content: "You distill a business owner's taste in marketing images into a short, concrete style guide the image AI can follow. Output 1-3 sentences, only concrete visual directives (lighting, subjects, color, composition, what to avoid). No preamble." },
        { role: "user", content: `Here is how this owner rated recent AI-generated images (5 = loved it, 1 = hated it), newest first:\n${signals}\n\nWrite their visual taste as a concise directive for future images. Emphasize what high-rated images had in common and what to avoid based on low-rated ones.` },
      ],
    });
    const memory = (resp.choices[0]?.message?.content as string)?.trim();
    if (memory) await updateBusiness(bizId, { imageStyleMemory: memory } as any);
  } catch {
    /* learning is best-effort, never block the rating */
  }
}

// Super admin guard
const superAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!(ctx.user as any).isSuperAdmin) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Super admin access required" });
  }
  return next({ ctx });
});

/** Cheap content hash, samples the string (every ~1KB) + length so it's fast even
 *  on ~1.2MB data URIs. Used as a cache-busting version so the image URL can be
 *  cached forever yet changes whenever the underlying image changes. */
function imageVersion(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i += 997) h = (((h << 5) + h + s.charCodeAt(i)) >>> 0);
  return h.toString(36) + s.length.toString(36);
}

/** Lightweight streaming URL for a post's image (versioned). */
export function socialImageUrl(postId: number, dataUri: string): string {
  return `/api/social-image/${postId}?v=${imageVersion(dataUri)}`;
}

/** Replace heavy inlined data-URI images with a lightweight streaming URL so list
 *  payloads stay small (the image bytes live in Postgres and are served on demand
 *  by GET /api/social-image/:id). Returning ~1.2MB of base64 per image in every
 *  list refetch is what made posts flicker/"disappear" under pooler load. */
export function withLightImageUrl<T extends { id: number; imageUrl?: string | null }>(post: T): T {
  if (post.imageUrl && post.imageUrl.startsWith("data:")) {
    return { ...post, imageUrl: socialImageUrl(post.id, post.imageUrl) };
  }
  return post;
}

export const socialPostsRouter = router({
  // Get all posts (super admin view)
  listAll: superAdminProcedure.query(async () => {
    return (await getAllSocialPosts(200)).map(withLightImageUrl);
  }),

  // Get posts for a specific business
  listByBusiness: superAdminProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ input }) => {
      return (await getSocialPostsByBusiness(input.businessId)).map(withLightImageUrl);
    }),

  // Get posts for the current user's business
  listMine: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return (await getSocialPostsByBusiness(biz.id)).map(withLightImageUrl);
  }),

  // Business owner: request a post in natural language → AI drafts it
  requestPost: protectedProcedure
    .input(z.object({
      platform: z.enum(["google", "facebook", "twitter", "instagram", "yelp"]),
      request: z.string().min(1),
      scheduledAt: z.date().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const platformGuidelines: Record<string, string> = {
        google: "Google Business Profile post (2-3 sentences, professional, include a call to action)",
        facebook: "Facebook post (engaging, 2-4 sentences, conversational tone, can include emojis)",
        twitter: "Tweet (under 280 characters, punchy, include relevant hashtags)",
        instagram: "Instagram caption (engaging, 3-5 sentences, include 5-10 relevant hashtags at the end)",
        yelp: "Yelp business update (professional, 2-3 sentences, highlight what makes the business special)",
      };

      // His live offers shape the post: unread, the draft is not written without them.
      const offersBlock = buildOffersContext((await liveOffers(biz.id)) as any);
      const prompt = `You are a social media expert for ${biz.name}, a ${biz.industry} business.
The business owner wants to post on ${input.platform}: "${input.request}"
${offersBlock ? `\n${offersBlock}\nIf the request relates to a promotion, feature the relevant active offer above (exact terms). Do not invent offers.\n` : ""}
Write a ${platformGuidelines[input.platform]}.
Make it specific to ${biz.industry}, warm, and on-brand.
Write only the final post content, ready to publish. No explanations.`;

      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: FAIR_HOUSING_RULES },
          { role: "system", content: "You are an expert social media copywriter for local businesses." },
          { role: "user", content: prompt },
        ],
      });

      const content = response.choices[0]?.message?.content as string ?? `Check out ${biz.name}!`;

      // Insert post first so the user sees it immediately. imagePending=true so the
      // card shows a "Generating…" state until the background image lands.
      const post = await makePost(biz.id, {
        platform: input.platform,
        content,
        imageUrl: null,
        imagePending: true,
        scheduledAt: input.scheduledAt ?? null,
        requestedBy: ctx.user.email,
        status: "draft",
      });

      // Attach an on-brand drawn image in the background. imagePending flips false when done.
      makePicture(biz, { use: "post", theme: input.request, platform: input.platform })
        .then(async ({ url }) => {
          await writePost(biz.id, post.id, { imageUrl: url, imagePending: false }, { op: "picture" });
        })
        // A failed picture is said in his feed with its error (the owner, 10-05); the post keeps no picture.
        .catch(async (e: any) => {
          await writePost(biz.id, post.id, { imagePending: false }).catch((e) => backgroundWriteFailed("clearing the post's picture-pending flag", e));
          await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "social", content: `The picture for your ${input.platform} post was not made: ${String(e?.message ?? e).slice(0, 300)}`, metadata: { link: `/social-media?focus=${post.id}`, cta: "View post" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
        });

      await insertFeedItem({
        businessId: biz.id,
        feedType: "task_update",
        agentType: "social",
        content: `✍️ AI drafted your ${input.platform} post: "${content}"`,
        metadata: { platform: input.platform, postId: post.id, link: `/social-media?focus=${post.id}`, cta: "Review & approve" },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));

      await insertActivityLog({
        businessId: biz.id,
        actorType: "ai",
        actorId: ctx.user.id,
        action: "social_post_drafted",
        details: `AI drafted ${input.platform} post for: "${input.request.slice(0, 80)}"`,
      }).catch((e) => backgroundWriteFailed("the activity log line (social_post_drafted)", e));

      return { post, content };
    }),

  // Business owner: approve a draft post
  approve: protectedProcedure
    .input(z.object({ postId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      // One act with the sentence in chat ("post it", "post it Friday at 6pm"): the
      // decision, the reason kept on the row, the receipt and the notice all live in
      // server/socialPublish.ts, so the button and the sentence cannot drift apart.
      const r = await approveSocialPost(biz, ctx.user.id, input.postId).catch((e: unknown) => {
        throw new TRPCError({ code: "NOT_FOUND", message: e instanceof Error ? e.message : "That post is gone." });
      });
      // Return WHY it isn't publishing, not just the status: an approved post that
      // silently went nowhere looked like success.
      return { success: true, status: r.status, platform: r.platform, blockedReason: r.blockedReason };
    }),

  // Business owner: edit a draft post's copy before approving
  editContent: protectedProcedure
    .input(z.object({ postId: z.number(), content: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const post = (await getSocialPostsByBusiness(biz.id)).find((p) => p.id === input.postId);
      if (!post) throw new TRPCError({ code: "NOT_FOUND" });
      if (post.status !== "draft") throw new TRPCError({ code: "BAD_REQUEST", message: "Only draft posts can be edited." });
      await writePost(biz.id, input.postId, { content: input.content }, { op: "edit" });
      return { success: true };
    }),

  // Business owner: rate the AI-generated image (quality feedback for image AI).
  rateImage: protectedProcedure
    .input(z.object({ postId: z.number(), rating: z.number().int().min(1).max(5), feedback: z.string().max(500).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const post = (await getSocialPostsByBusiness(biz.id)).find((p) => p.id === input.postId);
      if (!post) throw new TRPCError({ code: "NOT_FOUND" });
      if (!post.imageUrl) throw new TRPCError({ code: "BAD_REQUEST", message: "This post has no image to rate." });
      await writePost(biz.id, input.postId, {
        imageRating: input.rating,
        imageFeedback: input.feedback?.trim() || null,
        imageRatedAt: new Date(),
      });
      await insertActivityLog({
        businessId: biz.id, actorType: "human", actorId: ctx.user.id,
        action: "image_rated", details: `Rated ${post.platform} post image ${input.rating}/5${input.feedback ? `, "${input.feedback.slice(0, 80)}"` : ""}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (image_rated)", e));
      // Learn the owner's visual taste from accumulated ratings and store it on the
      // business so every future image (and the main agent) reflects it. Fire-and-forget.
      void learnImageStyle(biz.id);
      return { success: true };
    }),

  // Business owner: reject a draft post
  reject: protectedProcedure
    .input(z.object({ postId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Through the post's store, scoped to his business: another account's post is not his to reject.
      await writePost(biz.id, input.postId, { status: "failed" }, { op: "reject" });
      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "social_post_rejected",
        details: `Post #${input.postId} rejected`,
      }).catch((e) => backgroundWriteFailed("the activity log line (social_post_rejected)", e));
      return { success: true };
    }),

  // Super admin: create a post manually for a business
  create: superAdminProcedure
    .input(z.object({
      businessId: z.number(),
      platform: z.enum(["google", "facebook", "twitter", "instagram", "yelp"]),
      content: z.string().min(1),
      imageUrl: z.string().optional(),
      scheduledAt: z.date().optional(),
      requestedBy: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const post = await makePost(input.businessId, {
        platform: input.platform,
        content: input.content,
        imageUrl: input.imageUrl ?? null,
        scheduledAt: input.scheduledAt ?? null,
        requestedBy: input.requestedBy ?? ctx.user.email, // rule4-ok: the signed-in admin creating the post is who asked, when no other asker is named
        status: "draft",
      });
      await insertActivityLog({
        businessId: input.businessId,
        actorType: "human",
        actorId: ctx.user.id,
        actorName: ctx.user.email,
        action: "social_post_created",
        details: `Created ${input.platform} post for business #${input.businessId}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (social_post_created)", e));
      return post;
    }),

  // Super admin: update post status (mark as posted, etc.)
  update: superAdminProcedure
    .input(z.object({
      postId: z.number(),
      businessId: z.number().optional(),
      status: z.enum(["draft", "approved", "queued", "posted", "failed", "manual_required"]).optional(),
      content: z.string().optional(),
      scheduledAt: z.date().nullable().optional(),
      notes: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const { postId, businessId, notes, ...data } = input;
      const updateData: Record<string, unknown> = {};
      if (data.status !== undefined) updateData.status = data.status;
      if (data.content !== undefined) updateData.content = data.content;
      if (data.scheduledAt !== undefined) updateData.scheduledAt = data.scheduledAt;
      if (data.status === "posted") updateData.postedAt = new Date();

      const owner = businessId ?? (await postOwner(postId));
      if (owner == null) throw new TRPCError({ code: "NOT_FOUND" });
      await writePost(owner, postId, updateData as Parameters<typeof writePost>[2], { op: "account_manager" });

      // Notify business owner when posted
      if (data.status === "posted" && businessId) {
        await insertFeedItem({
          businessId,
          feedType: "task_update",
          agentType: "social",
          content: `📱 Your social media post has been published by your account manager!${notes ? ` Note: ${notes}` : ""}`,
        }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      }

      await insertActivityLog({
        businessId: businessId ?? null,
        actorType: "human",
        actorId: ctx.user.id,
        actorName: ctx.user.email,
        action: "social_post_updated",
        details: `Post #${postId}: ${Object.entries(updateData).map(([k, v]) => `${k}=${v}`).join(", ")}${notes ? `: ${notes}` : ""}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (social_post_updated)", e));

      return { success: true };
    }),

  // Business owner: regenerate just the CONTENT (caption) of an existing post,
  // optionally with an instruction (e.g. "shorter", "more fun", "add a discount").
  regenerateContent: protectedProcedure
    .input(z.object({ postId: z.number(), instruction: z.string().max(500).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const posts = await getSocialPostsByBusiness(biz.id);
      const post = posts.find((p) => p.id === input.postId);
      if (!post) throw new TRPCError({ code: "NOT_FOUND" });

      const guidelines: Record<string, string> = {
        google: "Google Business Profile post (2-3 sentences, professional, include a call to action)",
        facebook: "Facebook post (engaging, 2-4 sentences, conversational tone, can include emojis)",
        twitter: "Tweet (under 280 characters, punchy, include relevant hashtags)",
        instagram: "Instagram caption (engaging, 3-5 sentences, include 5-10 relevant hashtags at the end)",
        yelp: "Yelp business update (professional, 2-3 sentences, highlight what makes the business special)",
      };
      const instruction = input.instruction?.trim();
      const prompt = `You are a social media expert for ${biz.name}, a ${biz.industry} business.
Rewrite this ${post.platform} post with a fresh angle${instruction ? `. Apply this: ${instruction}` : ""}.
Current post: "${post.content}"
Write a ${guidelines[post.platform] ?? "social media post"}. Keep it on-brand.
Write only the final post content, ready to publish. No explanations.`;

      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: FAIR_HOUSING_RULES },
          { role: "system", content: "You are an expert social media copywriter for local businesses." },
          { role: "user", content: prompt },
        ],
      });
      // An empty rewrite is an error; the old post is never handed back as the new one (the owner, 10-05).
      const content = String(response.choices[0]?.message?.content ?? "").trim();
      if (!content) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The post was not rewritten: the AI returned no text. The post is unchanged." });
      await writePost(biz.id, input.postId, { content }, { op: "rewrite_words" });
      return { content };
    }),

  // Business owner: regenerate the image for an existing post.
  // With an `instruction` and an existing image, this EDITS the current image
  // (image-to-image) so tweaks build on it; otherwise it generates a fresh image.
  regenerateImage: protectedProcedure
    .input(z.object({ postId: z.number(), instruction: z.string().max(500).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const posts = await getSocialPostsByBusiness(biz.id);
      const post = posts.find(p => p.id === input.postId);
      if (!post) throw new TRPCError({ code: "NOT_FOUND" });

      // The one picture maker (Improvement 5): with his words and a current picture, that
      // picture is edited; otherwise a new one is drawn. A failure throws the picture model's
      // own error to the owner rather than showing one of his photos as new.
      const { url } = await makePicture(biz, {
        use: "post", theme: post.content, platform: post.platform,
        instruction: input.instruction?.trim() || undefined, base: post.imageUrl,
      });
      if (url) {
        // New image → the previous rating no longer applies; clear it so the UI
        // asks for fresh feedback on the newly generated image.
        await writePost(biz.id, post.id, { imageUrl: url, imageRating: null, imageFeedback: null, imageRatedAt: null }, { op: "picture" });
      }
      // Return the lightweight streaming URL (not the ~1.2MB data URI) for the
      // immediate UI update; the version hash changes with the new image.
      const clientUrl = url
        ? (url.startsWith("data:") ? socialImageUrl(post.id, url) : url)
        : null;
      return { imageUrl: clientUrl };
    }),
});
