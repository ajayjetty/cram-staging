/**
 * Asked for, as the shell reads it: the business's own asks with one vote each, and our
 * published list (our words only) with one vote per account (New feature 8).
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { countGaps, listGaps, listShared, voteGap, voteShared } from "../capabilityGaps";

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business on this account." });
  return biz;
}

export const askedRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await requireBiz(ctx.user.id);
    return listGaps(biz.id);
  }),
  count: protectedProcedure.query(async ({ ctx }) => {
    const biz = await requireBiz(ctx.user.id);
    return { count: await countGaps(biz.id) };
  }),
  vote: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const row = await voteGap(biz.id, input.id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      return { votes: Math.min(row.votes, 1) };
    }),
  /** Our list: what our team put on it or built, in our words. No account's asks or names. */
  shared: protectedProcedure.query(async ({ ctx }) => {
    const biz = await requireBiz(ctx.user.id);
    return listShared(biz.id);
  }),
  voteShared: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const done = await voteShared(biz.id, input.id);
      if (!done) throw new TRPCError({ code: "NOT_FOUND", message: "That is not on the list to vote on." });
      return done;
    }),
});
