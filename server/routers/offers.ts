import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import { changeOffer, makeOffer, offerRows, withdrawOffer } from "../offers";
import { OFFER_AUDIENCES as AUDIENCES, OFFER_DEAL_TYPES as DEAL_TYPES, OFFER_STATUSES as STATUSES } from "../entities/horizontal/offer";
import type { Written } from "../entities/store";

/** A store's refusal, in his words, as the screen shows it; the record not on file is NOT_FOUND. */
function written(w: Written): asserts w is Extract<Written, { ok: true }> {
  if (!w.ok) throw new TRPCError({ code: w.missing ? "NOT_FOUND" : "BAD_REQUEST", message: w.refused });
}

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

/** Live status derived from window + stored status (so the UI can show what's
 *  actually running vs scheduled/expired without a background job). */
function liveStatus(o: any): string {
  if (o.status === "draft" || o.status === "archived") return o.status;
  const now = Date.now();
  if (o.startsAt && new Date(o.startsAt).getTime() > now) return "scheduled";
  if (o.endsAt && new Date(o.endsAt).getTime() < now) return "expired";
  return "active";
}

export const offersRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return (await offerRows(biz.id)).map((o) => ({ ...o, live: liveStatus(o) }));
  }),

  create: protectedProcedure
    .input(z.object({
      title: z.string().min(1).max(255),
      description: z.string().max(2000).optional(),
      dealType: z.enum(DEAL_TYPES).default("other"),
      value: z.string().max(64).optional(),
      audience: z.enum(AUDIENCES).default("all"),
      startsAt: z.date().nullable().optional(),
      endsAt: z.date().nullable().optional(),
      status: z.enum(STATUSES).default("active"),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const { startsAt, endsAt, ...rest } = input;
      const w = await makeOffer(biz.id, {
        ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== "")),
        ...(startsAt ? { startsAt: startsAt.toISOString() } : {}), ...(endsAt ? { endsAt: endsAt.toISOString() } : {}),
      }, "owner");
      written(w);
      return (await offerRows(biz.id)).find((o) => o.id === w.id) ?? null;
    }),

  update: protectedProcedure
    .input(z.object({
      id: z.number(),
      title: z.string().min(1).max(255).optional(),
      description: z.string().max(2000).optional(),
      dealType: z.enum(DEAL_TYPES).optional(),
      value: z.string().max(64).optional(),
      audience: z.enum(AUDIENCES).optional(),
      startsAt: z.date().nullable().optional(),
      endsAt: z.date().nullable().optional(),
      status: z.enum(STATUSES).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const { id, ...patch } = input;
      written(await changeOffer(biz.id, id, patch));
      return { ok: true };
    }),

  remove: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // Withdrawn, never deleted (rule 5): out of every list and every quote from now on.
      written(await withdrawOffer(biz.id, input.id));
      return { ok: true };
    }),
});
