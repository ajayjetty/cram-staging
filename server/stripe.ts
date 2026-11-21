/**
 * Cram, Stripe Integration
 * Handles checkout session creation and webhook processing.
 */
import Stripe from "stripe";
import type { Request, Response } from "express";
import { getDb } from "./db";
import { users } from "../drizzle/schema";
import { eq } from "drizzle-orm";

/**
 * The payment client, made on first use. With no payment key set (a self-hosted install that takes no payments), the
 * server still starts; a call that needs it says plainly that payments are not set up.
 */
let client: Stripe | null = null;
function stripeClient(): Stripe {
  const key = (process.env.STRIPE_SECRET_KEY ?? "").trim();
  if (!key) throw new Error("Payments are not set up on this server.");
  client ??= new Stripe(key, { apiVersion: "2026-04-22.dahlia" });
  return client;
}

// ─── Create Checkout Session ────────────────────────────────────────────────

export async function createCheckoutSession(
  userId: number,
  userEmail: string,
  userName: string,
  origin: string
): Promise<string> {
  // Create or retrieve the Stripe customer
  const db = await getDb();
  let stripeCustomerId: string | null = null;

  if (db) {
    const rows = await db
      .select({ stripeCustomerId: users.stripeCustomerId })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    stripeCustomerId = rows[0]?.stripeCustomerId ?? null;
  }

  if (!stripeCustomerId) {
    const customer = await stripeClient().customers.create({
      email: userEmail,
      name: userName,
      metadata: { userId: userId.toString() },
    });
    stripeCustomerId = customer.id;

    if (db) {
      await db
        .update(users)
        .set({ stripeCustomerId })
        .where(eq(users.id, userId));
    }
  }

  // Build the checkout session, dynamic price for the $99/mo plan
  const session = await stripeClient().checkout.sessions.create({
    customer: stripeCustomerId,
    payment_method_types: ["card"],
    mode: "subscription",
    allow_promotion_codes: true,
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: 9900,
          recurring: { interval: "month" },
          product_data: {
            name: "Cram AI Crew",
            description: "$99/mo AI Crew + dedicated human engineers",
          },
        },
        quantity: 1,
      },
    ],
    client_reference_id: userId.toString(),
    metadata: {
      user_id: userId.toString(),
      customer_email: userEmail,
      customer_name: userName,
    },
    success_url: `${origin}/dashboard?subscribed=1`,
    cancel_url: `${origin}/pricing?cancelled=1`,
  });

  return session.url ?? `${origin}/dashboard`;
}

// ─── Webhook Handler ─────────────────────────────────────────────────────────

export async function handleStripeWebhook(req: Request, res: Response) {
  const sig = req.headers["stripe-signature"] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? "";

  let event: Stripe.Event;

  try {
    event = stripeClient().webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error("[Stripe] Webhook signature verification failed:", err);
    return res.status(400).json({ error: "Webhook signature verification failed" });
  }

  // ⚠️ Required: return verification response for test events
  if (event.id.startsWith("evt_test_")) {
    console.log("[Stripe] Test event detected, returning verification response");
    return res.json({ verified: true });
  }

  console.log(`[Stripe] Webhook received: ${event.type} (${event.id})`);
  // OUTSIDE ANY ACCOUNT, ON PURPOSE (Improvement 116): billing writes a login's subscription
  // state, found by Stripe's own ids; no account's records are read or written here.

  const db = await getDb();

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = parseInt(session.metadata?.user_id ?? "0", 10);
      const subscriptionId = session.subscription as string;

      if (userId && subscriptionId && db) {
        await db
          .update(users)
          .set({
            stripeSubscriptionId: subscriptionId,
            subscriptionStatus: "active",
          })
          .where(eq(users.id, userId));
        console.log(`[Stripe] Subscription activated for user ${userId}`);
      }
      break;
    }

    case "customer.subscription.deleted":
    case "customer.subscription.updated": {
      const sub = event.data.object as Stripe.Subscription;
      const status = sub.status === "active" ? "active" : "cancelled";

      if (db) {
        await db
          .update(users)
          .set({ subscriptionStatus: status })
          .where(eq(users.stripeSubscriptionId, sub.id));
        console.log(`[Stripe] Subscription ${sub.id} status updated to ${status}`);
      }
      break;
    }

    default:
      console.log(`[Stripe] Unhandled event type: ${event.type}`);
  }

  return res.json({ received: true });
}
