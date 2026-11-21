import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getCustomersByBusinessId,
} from "../db";
import { audienceById, audienceRows, changeAudience, removeAudience, saveAudience } from "../audiences";
import { DEFAULT_LAPSE_DAYS, segmentCriteriaSchema, filterBySegment, emailReachable, describeSegment, type SegmentCriteria } from "../segments";

export const segmentsRouter = router({
  // Saved segments + their live match counts (how many customers / how many email-reachable).
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const [segments, customers] = await Promise.all([
      audienceRows(biz.id),
      getCustomersByBusinessId(biz.id),
    ]);
    return segments.map((s) => {
      const crit = s.criteria as SegmentCriteria;
      const matched = filterBySegment(customers, crit, biz.winbackLapseDays ?? DEFAULT_LAPSE_DAYS);
      return {
        id: s.id,
        name: s.name,
        criteria: crit,
        description: describeSegment(crit),
        matchCount: matched.length,
        emailCount: emailReachable(matched).length,
      };
    });
  }),

  // Live preview for a criteria draft, powers the "N customers · M reachable" count as
  // the owner tweaks filters, before they save.
  preview: protectedProcedure
    .input(z.object({ criteria: segmentCriteriaSchema }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      const empty = { matchCount: 0, emailCount: 0, description: describeSegment(input.criteria), sample: [] as { id: number; name: string; email: string | null }[] };
      if (!biz) return empty;
      const customers = await getCustomersByBusinessId(biz.id);
      const matched = filterBySegment(customers, input.criteria, biz.winbackLapseDays ?? DEFAULT_LAPSE_DAYS);
      const reachable = emailReachable(matched);
      return {
        matchCount: matched.length,
        emailCount: reachable.length,
        description: describeSegment(input.criteria),
        sample: reachable.slice(0, 6).map((c) => ({ id: c.id, name: c.name, email: c.email })),
      };
    }),

  // The actual reachable recipients for a saved audience, used to default the send
  // list when approving a campaign that was written for this segment.
  recipients: protectedProcedure
    .input(z.object({ segmentId: z.number() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { emails: [] as string[], phones: [] as string[] };
      const seg = await audienceById(biz.id, input.segmentId);
      if (!seg || seg.businessId !== biz.id) return { emails: [] as string[], phones: [] as string[] };
      const customers = await getCustomersByBusinessId(biz.id);
      const matched = filterBySegment(customers, seg.criteria as SegmentCriteria, biz.winbackLapseDays ?? DEFAULT_LAPSE_DAYS);
      return {
        emails: emailReachable(matched).map((c) => c.email).filter((e): e is string => !!e),
        phones: matched.filter((c) => c.phone && (c as any).optInSms).map((c) => c.phone).filter((p): p is string => !!p),
      };
    }),

  create: protectedProcedure
    .input(z.object({ name: z.string().min(1).max(120), criteria: segmentCriteriaSchema }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const id = await saveAudience(biz.id, { name: input.name.trim(), criteria: input.criteria });
      return { id };
    }),

  update: protectedProcedure
    .input(z.object({ id: z.number(), name: z.string().min(1).max(120).optional(), criteria: segmentCriteriaSchema.optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const seg = await audienceById(biz.id, input.id);
      if (!seg || seg.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND", message: "That group is no longer there." });
      const patch: { name?: string; criteria?: SegmentCriteria } = {};
      if (input.name) patch.name = input.name.trim();
      if (input.criteria) patch.criteria = input.criteria;
      await changeAudience(biz.id, input.id, patch);
      return { ok: true };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const seg = await audienceById(biz.id, input.id);
      if (!seg || seg.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND", message: "That group is no longer there." });
      // Taken away, never deleted (rule 5): out of every list and every read from now on.
      const w = await removeAudience(biz.id, input.id);
      if (!w.ok) throw new TRPCError({ code: "NOT_FOUND", message: "That group is no longer there." });
      return { ok: true };
    }),
});
