import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getAllBusinesses,
  getAllUsers,
  getBusinessById,
  getFeedByBusinessId,
  getCallLogsByBusinessId,
  getCampaignsByBusinessId,
  getReviewsByBusinessId,
  getLeadsByBusinessId,
  updateBusiness,
  updateUserRole,
  insertFeedItem,
  insertActivityLog,
  getActivityLogsByBusinessId,
  getTasksByBusiness,
  getSocialPostsByBusiness,
  getUserById,
} from "../db";
import { SignJWT } from "jose";
import Stripe from "stripe";

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2025-04-30.basil" as any })
  : null;

// Super admin guard, only users with isSuperAdmin=true can access these procedures
const superAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!(ctx.user as any).isSuperAdmin) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Super admin access required" });
  }
  return next({ ctx });
});

export const superAdminRouter = router({
  // ─── Platform Stats ───────────────────────────────────────────────────────
  getPlatformStats: superAdminProcedure.query(async () => {
    const allUsers = await getAllUsers();
    const allBiz = await getAllBusinesses();
    const activeSubs = allUsers.filter(u => u.subscriptionStatus === "active").length;
    const trialing = allUsers.filter(u => u.subscriptionStatus === "trialing").length;
    const pastDue = allUsers.filter(u => u.subscriptionStatus === "past_due").length;
    const mrr = activeSubs * 99; // $99/mo plan
    return { totalUsers: allUsers.length, totalBusinesses: allBiz.length, activeSubs, trialing, pastDue, mrr };
  }),

  // ─── Billing Info for a user ──────────────────────────────────────────────
  getBillingInfo: superAdminProcedure
    .input(z.object({ userId: z.number() }))
    .query(async ({ input }) => {
      const allUsers = await getAllUsers();
      const u = allUsers.find(u => u.id === input.userId);
      if (!u) throw new TRPCError({ code: "NOT_FOUND" });

      const info: {
        plan: string;
        status: string | null;
        stripeCustomerId: string | null;
        stripeSubscriptionId: string | null;
        lastPaymentDate: string | null;
        lastPaymentAmount: string | null;
        nextBillingDate: string | null;
        cardBrand: string | null;
        cardLast4: string | null;
        cancelAtPeriodEnd: boolean;
      } = {
        plan: u.subscriptionStatus === "active" ? "$99/mo, Growth Plan" : u.subscriptionStatus === "trialing" ? "Free Trial" : u.subscriptionStatus ?? "None",
        status: u.subscriptionStatus,
        stripeCustomerId: u.stripeCustomerId ?? null,
        stripeSubscriptionId: u.stripeSubscriptionId ?? null,
        lastPaymentDate: null,
        lastPaymentAmount: null,
        nextBillingDate: null,
        cardBrand: null,
        cardLast4: null,
        cancelAtPeriodEnd: false,
      };

      if (stripe && u.stripeSubscriptionId) {
        try {
          const sub = await stripe.subscriptions.retrieve(u.stripeSubscriptionId, {
            expand: ["default_payment_method", "latest_invoice"],
          }) as unknown as Stripe.Subscription;
          info.cancelAtPeriodEnd = sub.cancel_at_period_end;
          if ((sub as any).current_period_end) {
            info.nextBillingDate = new Date((sub as any).current_period_end * 1000).toLocaleDateString("en-US");
          }
          const pm = sub.default_payment_method as Stripe.PaymentMethod | null;
          if (pm?.card) {
            info.cardBrand = pm.card.brand;
            info.cardLast4 = pm.card.last4;
          }
          const inv = sub.latest_invoice as Stripe.Invoice | null;
          if (inv) {
            info.lastPaymentDate = new Date((inv as any).created * 1000).toLocaleDateString("en-US");
            info.lastPaymentAmount = `$${((inv.amount_paid ?? 0) / 100).toFixed(2)}`;
          }
        } catch (e) {
          // Stripe fetch failed, return what we have from DB
        }
      }
      return info;
    }),

  // ─── Overview ─────────────────────────────────────────────────────────────
  listAllUsers: superAdminProcedure.query(async () => {
    const users = await getAllUsers();
    // Strip password hashes before returning
    return users.map(u => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      isSuperAdmin: u.isSuperAdmin,
      subscriptionStatus: u.subscriptionStatus,
      stripeCustomerId: u.stripeCustomerId,
      createdAt: u.createdAt,
      lastSignedIn: u.lastSignedIn,
    }));
  }),

  listAllBusinesses: superAdminProcedure.query(async () => {
    return getAllBusinesses();
  }),

  // ─── Business management ──────────────────────────────────────────────────
  getBusinessDetails: superAdminProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const [feed, calls, campaigns, reviews, leads] = await Promise.all([
        getFeedByBusinessId(input.businessId),
        getCallLogsByBusinessId(input.businessId),
        getCampaignsByBusinessId(input.businessId),
        getReviewsByBusinessId(input.businessId),
        getLeadsByBusinessId(input.businessId),
      ]);
      return { business: biz, feed, calls, campaigns, reviews, leads };
    }),

  updateBusinessData: superAdminProcedure
    .input(z.object({
      businessId: z.number(),
      name: z.string().optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
      website: z.string().optional(),
      knowledgeBase: z.string().optional(),
      industry: z.enum(["dental", "legal", "medical", "realestate", "other"]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const { businessId, ...data } = input;
      const biz = await getBusinessById(businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      // Filter out undefined values
      const updateData = Object.fromEntries(
        Object.entries(data).filter(([, v]) => v !== undefined)
      );
      await updateBusiness(businessId, updateData);

      // Log the action in the business feed
      await insertFeedItem({
        businessId,
        feedType: "am_resolution",
        agentType: "account_manager",
        content: `🔧 Super admin (${ctx.user.email}) updated business profile: ${Object.keys(updateData).join(", ")}`,
      });

      return { success: true };
    }),

  // ─── User management ──────────────────────────────────────────────────────
  updateUserRole: superAdminProcedure
    .input(z.object({
      userId: z.number(),
      role: z.enum(["user", "admin"]),
      isSuperAdmin: z.boolean().optional(),
    }))
    .mutation(async ({ input }) => {
      await updateUserRole(input.userId, input.role, input.isSuperAdmin);
      return { success: true };
    }),

  // ─── Impersonation ────────────────────────────────────────────────────────
  // Returns a short-lived impersonation token that the frontend can use
  // to view a client's dashboard as them (read-only intent, but technically full access)
  getImpersonationToken: superAdminProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const users = await getAllUsers();
      const target = users.find(u => u.id === input.userId);
      if (!target) throw new TRPCError({ code: "NOT_FOUND" });

      // Issue a JWT for the target user, valid for 1 hour
      const jwtSecret = new TextEncoder().encode(
        process.env.JWT_SECRET ?? "dev-secret-change-in-production"
      );
      const token = await new SignJWT({
        userId: target.id,
        role: target.role,
        _impersonatedBy: ctx.user.id,
      })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(jwtSecret);

      return { token, targetUser: { id: target.id, email: target.email, name: target.name } };
    }),

  // ─── Account Manager assignment ─────────────────────────────────────────
  assignAccountManager: superAdminProcedure
    .input(z.object({
      businessId: z.number(),
      accountManagerId: z.number().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      await updateBusiness(input.businessId, { accountManagerId: input.accountManagerId ?? undefined });
      const amName = input.accountManagerId
        ? (await getUserById(input.accountManagerId))?.name ?? "Unknown"
        : "Unassigned";
      await insertActivityLog({
        businessId: input.businessId,
        actorType: "human",
        actorId: ctx.user.id,
        actorName: ctx.user.email,
        action: `Assigned account manager: ${amName}`,
      });
      return { success: true };
    }),

  // ─── Extended business details ────────────────────────────────────────────
  getBusinessExtended: superAdminProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const [feed, calls, campaigns, reviews, leads, activityLogs, tasks, socialPosts] = await Promise.all([
        getFeedByBusinessId(input.businessId),
        getCallLogsByBusinessId(input.businessId),
        getCampaignsByBusinessId(input.businessId),
        getReviewsByBusinessId(input.businessId),
        getLeadsByBusinessId(input.businessId),
        getActivityLogsByBusinessId(input.businessId, 20),
        getTasksByBusiness(input.businessId),
        getSocialPostsByBusiness(input.businessId),
      ]);
      // Get account manager info if assigned
      const accountManager = biz.accountManagerId
        ? await getUserById(biz.accountManagerId)
        : null;
      return { business: biz, feed, calls, campaigns, reviews, leads, activityLogs, tasks, socialPosts, accountManager };
    }),

  // ─── AI Override ──────────────────────────────────────────────────────────
  postFeedOverride: superAdminProcedure
    .input(z.object({
      businessId: z.number(),
      message: z.string().min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      await insertFeedItem({
        businessId: input.businessId,
        feedType: "am_resolution",
        agentType: "account_manager",
        content: `🔧 [Engineer Override] ${input.message}, Posted by ${ctx.user.email}`,
      });
      return { success: true };
    }),
});
