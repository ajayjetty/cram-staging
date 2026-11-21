/**
 * Sending-domain router. The owner adds their domain, we hand back the DNS rows to
 * paste at their registrar, and they press Check until the provider says verified.
 *
 * Nothing here trusts the client: the address a business sends as must live on the
 * domain the PROVIDER verified, checked again at send time in senderFor().
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  deleteSendingDomain,
  getBusinessByUserId,
  getSendingDomainForBusiness,
  upsertSendingDomain,
} from "../db";
import { createDomain, normalizeDomain, verifyDomain } from "../sendingDomain";

const shape = (row: any) =>
  row
    ? {
        id: row.id,
        domain: row.domain,
        status: row.status as "pending" | "verified" | "failed",
        fromEmail: row.fromEmail as string | null,
        fromName: row.fromName as string | null,
        records: (Array.isArray(row.records) ? row.records : []) as Array<Record<string, unknown>>,
        verifiedAt: row.verifiedAt as Date | null,
        lastCheckedAt: row.lastCheckedAt as Date | null,
      }
    : null;

export const sendingRouter = router({
  get: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    return shape(await getSendingDomainForBusiness(biz.id));
  }),

  /** Register the domain with the provider and return the DNS rows to add. */
  add: protectedProcedure
    .input(z.object({
      domain: z.string().trim().min(3).max(253),
      fromEmail: z.string().trim().email().max(320),
      fromName: z.string().trim().max(120).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const domain = normalizeDomain(input.domain);
      if (!domain) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "That doesn't look like a domain. Try something like yourbusiness.com." });
      }
      const at = input.fromEmail.split("@")[1]?.toLowerCase();
      if (at !== domain) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `The send-from address has to be on ${domain}, for example sam@${domain}.`,
        });
      }

      let created: Awaited<ReturnType<typeof createDomain>>;
      try {
        created = await createDomain(domain);
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "Could not register that domain." });
      }

      const row = await upsertSendingDomain({
        businessId: biz.id,
        domain,
        providerId: created.providerId,
        status: created.status,
        fromEmail: input.fromEmail.toLowerCase(),
        fromName: input.fromName ?? biz.name,
        records: created.records,
        lastCheckedAt: new Date(),
        verifiedAt: created.status === "verified" ? new Date() : null,
      } as any);
      return shape(row);
    }),

  /** Re-check DNS. The provider is the only authority on whether it's verified. */
  check: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    const row = await getSendingDomainForBusiness(biz.id);
    if (!row?.providerId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Add a domain first." });
    }
    let result: Awaited<ReturnType<typeof verifyDomain>>;
    try {
      result = await verifyDomain(row.providerId);
    } catch (e: any) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Could not check the domain." });
    }
    const updated = await upsertSendingDomain({
      businessId: biz.id,
      domain: row.domain,
      providerId: row.providerId,
      status: result.status,
      fromEmail: row.fromEmail,
      fromName: row.fromName,
      records: result.records.length ? result.records : (row.records as any),
      lastCheckedAt: new Date(),
      verifiedAt: result.status === "verified" ? (row.verifiedAt ?? new Date()) : null,
    } as any);
    return shape(updated);
  }),

  remove: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await deleteSendingDomain(input.id, biz.id);
      return { ok: true };
    }),
});
