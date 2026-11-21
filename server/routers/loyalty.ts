import { backgroundWriteFailed } from "../notRead";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getLoyaltyProgram,
  upsertLoyaltyProgram,
  getLoyaltyMembers,
  recordLoyaltyVisit,
  redeemLoyaltyReward,
  getCustomersByBusinessId,
  insertFeedItem,
} from "../db";
import { supportsLoyalty } from "../businessContext";

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

export const loyaltyRouter = router({
  // Program config + whether loyalty is offered for this vertical at all.
  get: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { supported: false, program: null };
    const supported = supportsLoyalty(biz.industry, biz.vertical);
    const program = supported ? (await getLoyaltyProgram(biz.id)) ?? null : null;
    return { supported, program };
  }),

  save: protectedProcedure
    .input(z.object({
      name: z.string().min(1).max(255).optional(),
      threshold: z.number().int().min(2).optional(),
      reward: z.string().min(1).max(255).optional(),
      earnLabel: z.enum(["visit", "purchase"]).optional(),
      active: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      if (!supportsLoyalty(biz.industry, biz.vertical)) throw new TRPCError({ code: "BAD_REQUEST", message: "Loyalty isn't available for this business type." });
      return upsertLoyaltyProgram(biz.id, input);
    }),

  members: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getLoyaltyMembers(biz.id);
  }),

  // Customers not yet enrolled, for the "record a visit" picker.
  eligibleCustomers: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return (await getCustomersByBusinessId(biz.id)).map((c) => ({ id: c.id, name: c.name }));
  }),

  recordVisit: protectedProcedure
    .input(z.object({ customerId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const program = await getLoyaltyProgram(biz.id);
      if (!program) throw new TRPCError({ code: "BAD_REQUEST", message: "Set up your loyalty program first." });
      const r = await recordLoyaltyVisit(biz.id, input.customerId, program.threshold);
      if (r.earned) {
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: "system",
          content: `🎉 A loyalty member just earned "${program.reward}"! (${program.threshold} ${program.earnLabel}s reached)`,
          metadata: { link: "/loyalty", cta: "View loyalty" },
        }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      }
      return { ...r, threshold: program.threshold, reward: program.reward };
    }),

  redeem: protectedProcedure
    .input(z.object({ memberId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const r = await redeemLoyaltyReward(biz.id, input.memberId);
      if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: "No reward available to redeem." });
      return r;
    }),
});
