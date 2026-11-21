import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId, getSocialConnections, deleteSocialConnection, upsertSocialConnection } from "../db";
import { PLATFORMS, isPlatformConfigured, connectAvailable, autoPublishAvailable } from "../connectors";
import {
  initiateConnect,
  syncConnections,
  unlinkedAccountCount,
  disconnect as connectorDisconnect,
  isConnectorConfigured,
  supportsPlatform,
  unavailableReason,
  type OurPlatform,
} from "../socialConnector";

export const connectorsRouter = router({
  /** Every platform with its connection status (one row per platform, always returned). */
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const conns = await getSocialConnections(biz.id);
    const byPlatform = new Map(conns.map((c) => [c.platform, c]));
    return Object.values(PLATFORMS).map((p) => {
      const c = byPlatform.get(p.key);
      // Two independent ways a channel can auto-publish:
      //   1. the managed connector (Zernio), covers IG/FB/X once linked
      //   2. our own direct integration (GMB), which predates it
      const viaConnector = isConnectorConfigured() && supportsPlatform(p.key)
        && !!(c as any)?.providerProfileKey && c?.status === "connected";
      const live = viaConnector || autoPublishAvailable(p);
      // Why it ISN'T live, in words an owner can act on, "your team will post it"
      // with no explanation reads as the product being broken.
      const blocked = supportsPlatform(p.key)
        ? unavailableReason(p.key, (c as any)?.providerProfileKey ?? null)
        : null;
      return {
        key: p.key,
        label: p.label,
        brandColor: p.brandColor,
        note: live
          ? "Auto-posting is on for this channel."
          : blocked
            ? `${blocked} Until then your team publishes these by hand.`
            : `Connect works now, posts are published by your team until auto-posting is enabled. ${p.note}`,
        // Connectable RIGHT NOW: either the managed connector handles this platform and
        // has a key, or our own OAuth is configured for it.
        configured: (isConnectorConfigured() && supportsPlatform(p.key)) || connectAvailable(p),
        liveAutoPublish: live,
        // Which route a Connect click should take, the UI needs to know whether to call
        // startConnect (hosted OAuth) or redirect to our own /api/connectors/... flow.
        connectVia: isConnectorConfigured() && supportsPlatform(p.key) ? "connector" as const : "direct" as const,
        status: c?.status ?? "disconnected",
        accountName: c?.externalAccountName ?? null,
        autoPublish: c?.autoPublish ?? true,
        connectedAt: c?.connectedAt ? c.connectedAt.getTime() : null,
      };
    });
  }),

  /**
   * Start linking a platform through the managed connector's hosted OAuth.
   *
   * Returns a URL for the browser to visit. We do NOT build that URL ourselves, the
   * provider mints it (`GET /connect/{platform}?profileId=…` → `authUrl`), which is the
   * whole point of using a managed connector: they own the Meta/TikTok app review.
   *
   * The business's profile is created on first use, so a business that never connects
   * anything is never provisioned provider-side (and never billable).
   */
  startConnect: protectedProcedure
    .input(z.object({ platform: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // businessId comes from the SESSION, never from input, a caller cannot open a
      // connect flow against another tenant's profile.
      const res = await initiateConnect(biz.id, input.platform as OurPlatform);
      if (!res.ok) throw new TRPCError({ code: "PRECONDITION_FAILED", message: res.error });
      return { authUrl: res.data };
    }),

  /**
   * Reconcile what the provider says is connected into our own rows.
   *
   * Called when the owner returns from the hosted OAuth. We deliberately ASK THE
   * PROVIDER rather than trusting anything on the return URL: a callback is
   * attacker-reachable, an authenticated read scoped to our own profile is not.
   */
  /**
   * Setup problems that would otherwise be invisible.
   *
   * The one that actually bit: accounts connected in the provider's own dashboard land
   * in their "Default" profile, get filtered out of this business's view (correctly -
   * that filter is the tenant boundary), and still consume the plan's account
   * allowance. The owner sees an empty list and a billing error with no stated cause.
   */
  setupIssues: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    if (!isConnectorConfigured()) return { unlinkedAccounts: 0 };
    // Count only, never who they are; a shared provider account spans tenants.
    const unlinkedAccounts = await unlinkedAccountCount();
    return { unlinkedAccounts };
  }),

  syncAccounts: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    const res = await syncConnections(biz.id);
    if (!res.ok) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: res.error });
    return { connected: res.data };
  }),

  disconnect: protectedProcedure
    .input(z.object({ platform: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      if (supportsPlatform(input.platform)) {
        // Removes the account at the provider AND clears our reference. Publishing stops
        // either way; a partial failure is surfaced rather than swallowed, because the
        // half that can fail is the half that keeps costing money.
        const res = await connectorDisconnect(biz.id, input.platform as OurPlatform);
        if (!res.ok) return { ok: true, warning: res.error };
      } else {
        await deleteSocialConnection(biz.id, input.platform);
      }
      return { ok: true };
    }),

  /** Owner pauses/resumes auto-posting for a connected channel. */
  setAutoPublish: protectedProcedure
    .input(z.object({ platform: z.string(), enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await upsertSocialConnection(biz.id, input.platform, { autoPublish: input.enabled });
      return { ok: true };
    }),
});
