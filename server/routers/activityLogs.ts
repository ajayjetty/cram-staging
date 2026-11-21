import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getAllActivityLogs,
  getActivityLogsByBusinessId,
  insertActivityLog,
  getBusinessByUserId,
} from "../db";

// Super admin guard
const superAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!(ctx.user as any).isSuperAdmin) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Super admin access required" });
  }
  return next({ ctx });
});

export const activityLogsRouter = router({
  // Get all activity logs (super admin)
  listAll: superAdminProcedure
    .input(z.object({ limit: z.number().optional() }))
    .query(async ({ input }) => {
      return getAllActivityLogs(/* rule4-ok: the page size or window when none is asked, not a record's value */ input.limit ?? 100);
    }),

  // Get logs for a specific business (super admin)
  listByBusiness: superAdminProcedure
    .input(z.object({ businessId: z.number(), limit: z.number().optional() }))
    .query(async ({ input }) => {
      return getActivityLogsByBusinessId(input.businessId, /* rule4-ok: the page size or window when none is asked, not a record's value */ input.limit ?? 50);
    }),

  // Get logs for the current user's business
  listMine: protectedProcedure
    .input(z.object({ limit: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      return getActivityLogsByBusinessId(biz.id, /* rule4-ok: the page size or window when none is asked, not a record's value */ input.limit ?? 50);
    }),

  // Log an action (super admin)
  log: superAdminProcedure
    .input(z.object({
      businessId: z.number().optional(),
      actorType: z.enum(["ai", "human", "system"]),
      actorName: z.string().optional(),
      action: z.string().min(1),
      details: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      await insertActivityLog({
        businessId: input.businessId ?? null,
        actorType: input.actorType,
        actorId: ctx.user.id,
        actorName: input.actorName ?? ctx.user.email,
        action: input.action,
        details: input.details ?? null,
      });
      return { success: true };
    }),
});
