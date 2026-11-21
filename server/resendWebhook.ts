/**
 * Resend webhook → per-recipient open/click tracking.
 *
 * Resend signs webhooks with Svix. We verify by hand with node crypto rather than
 * pulling in the `svix` package, the scheme is small and this keeps the dependency
 * surface flat.
 *
 * Contract (docs/email-tracking-implementation.md §3):
 *   - VERIFY the signature, never trust an unauthenticated POST.
 *   - IDEMPOTENT, Resend retries; an event must never double-count a timestamp.
 *   - FAIL-OPEN on our side: always 200 once verified, so Resend doesn't retry forever
 *     on a bug of ours. Signature failures are the one case we reject (401).
 *
 * Events land on `campaignSends` (joined by Resend's message id). If the secret isn't
 * configured the route still mounts but rejects everything, same gating idea as
 * PAID_ADS_LIVE: wired end-to-end, inert until the credential exists.
 */
import { withBusinessScope } from "./tenant";
import express, { type Express, type Request, type Response } from "express";
import crypto from "crypto";
import { ENV } from "./_core/env";
import { and, eq } from "drizzle-orm";
import { reviewRequests } from "../drizzle/schema";
import { getCampaignSendByMessageId, getDb, recordCampaignSendEngagement } from "./db";

const TOLERANCE_MS = 5 * 60 * 1000; // reject replayed deliveries older than this

/** Constant-time compare that can't throw on length mismatch. */
function safeEqual(a: string, b: string): boolean {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

/**
 * Verify a Svix-signed payload.
 * signedContent = `${id}.${timestamp}.${rawBody}`; signature = base64(HMAC-SHA256).
 * The header may carry several space-separated versioned signatures, any match wins.
 */
export function verifySvixSignature(
  rawBody: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  secret: string,
  nowMs = Date.now(),
): { ok: true } | { ok: false; reason: string } {
  if (!secret) return { ok: false, reason: "no_secret" };
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return { ok: false, reason: "missing_headers" };

  // Replay window, Svix timestamps are unix SECONDS.
  const tsMs = Number(timestamp) * 1000;
  if (!Number.isFinite(tsMs)) return { ok: false, reason: "bad_timestamp" };
  if (Math.abs(nowMs - tsMs) > TOLERANCE_MS) return { ok: false, reason: "timestamp_out_of_tolerance" };

  // `whsec_<base64>`, the raw key is what follows the prefix.
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest("base64");

  // Header form: "v1,<sig> v1,<sig2>", compare against every offered v1 signature.
  const offered = signature.split(" ").map((p) => p.split(",")).filter((p) => p[0] === "v1").map((p) => p[1]);
  if (!offered.length) return { ok: false, reason: "no_v1_signature" };
  return offered.some((sig) => safeEqual(sig, expected)) ? { ok: true } : { ok: false, reason: "signature_mismatch" };
}

/** Map a Resend event name to the engagement column it flips. */
export function engagementKindFor(eventType: string): "opened" | "clicked" | "bounced" | "complained" | null {
  switch (eventType) {
    case "email.opened": return "opened";
    case "email.clicked": return "clicked";
    case "email.bounced": return "bounced";
    case "email.complained": return "complained";
    default: return null; // sent/delivered/delivery_delayed, already known from the send row
  }
}

/**
 * WHAT A HELD SEND TAKES FROM AN EVENT (2.6 D1): its own mapping, apart from the campaigns' and review asks' (engagementKindFor, unchanged):
 * a document's email keeps whether it was delivered, bounced or marked as spam. Null: an event a held send keeps nothing of.
 */
export function heldSendEventOf(eventType: string): "delivered" | "bounced" | "complained" | null {
  switch (eventType) {
    case "email.delivered": return "delivered";
    case "email.bounced": return "bounced";
    case "email.complained": return "complained";
    default: return null;
  }
}

/**
 * A review request's open, click or bounce (New feature 12): the request carries the provider's
 * id, and its status only moves forward (sent, opened, clicked; completed is never undone). The
 * webhook used to ignore every email that was not a campaign's.
 */
export function reviewStatusAfter(current: string, kind: "opened" | "clicked" | "bounced" | "complained"): "opened" | "clicked" | "failed" | null {
  if (kind === "opened") return current === "sent" ? "opened" : null;
  if (kind === "clicked") return current === "sent" || current === "opened" ? "clicked" : null;
  if (kind === "bounced") return current === "sent" ? "failed" : null;
  return null;
}

async function recordReviewRequestEngagement(messageId: string, kind: "opened" | "clicked" | "bounced" | "complained"): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [rr] = await db.select({ id: reviewRequests.id, businessId: reviewRequests.businessId }).from(reviewRequests)
    .where(eq(reviewRequests.sendgridMessageId, messageId)).limit(1);
  if (!rr) return false;
  // THROUGH THE REQUEST'S STORE, FORWARD ONLY (G3.9): its state is read again under its row lock in the same transaction,
  // so two reports landing together never move it back (a click is never undone by a late open).
  const { inOneTransaction, currentTransaction } = await import("./tenant");
  const { REVIEW_REQUEST_STORE } = await import("./entities/horizontal/reviewStores");
  await withBusinessScope(rr.businessId, () => inOneTransaction(rr.businessId, async () => {
    const tx = (currentTransaction() ?? db) as typeof db;
    const [now] = await tx.select({ status: reviewRequests.status }).from(reviewRequests)
      .where(and(eq(reviewRequests.id, rr.id), eq(reviewRequests.businessId, rr.businessId))).for("update").limit(1);
    const next = now ? reviewStatusAfter(now.status, kind) : null;
    if (!next) return;
    const w = await REVIEW_REQUEST_STORE.update(rr.businessId, rr.id, { status: next }, { domain: true, op: "engagement" });
    if (!w.ok) console.error(`[resend.webhook] review request #${rr.id}: not moved to ${next}: ${w.refused}`);
  }));
  return true;
}

export async function handleResendWebhook(req: Request, res: Response) {
  // express.raw gives us a Buffer; we need the exact bytes for the HMAC.
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body ?? "");
  const verdict = verifySvixSignature(
    raw,
    {
      id: req.header("svix-id") ?? undefined,
      timestamp: req.header("svix-timestamp") ?? undefined,
      signature: req.header("svix-signature") ?? undefined,
    },
    ENV.resendWebhookSecret,
  );
  if (!verdict.ok) {
    // Don't echo the reason to the caller, it's a probing aid. Log it for us only.
    console.warn(`[resend.webhook] rejected: ${verdict.reason}`);
    return res.status(401).json({ error: "invalid signature" });
  }

  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: "invalid json" });
  }

  const kind = engagementKindFor(String(event?.type ?? ""));
  const messageId = event?.data?.email_id ?? event?.data?.id;
  // A HELD SEND'S DELIVERY (2.6 D1): the event is ADDED to the held message it names, by its own mapping; the campaigns' and review asks'
  // lookups below are unchanged and run first.
  const heldWord = heldSendEventOf(String(event?.type ?? ""));
  const heldAt = event?.created_at ? new Date(event.created_at) : new Date();
  const toHeldSend = async () => {
    if (!heldWord || !messageId) return false;
    const { settleDelivery } = await import("./heldSendDoors");
    return settleDelivery(String(messageId), heldWord, isNaN(heldAt.getTime()) ? new Date() : heldAt);
  };
  // Unknown event or an email we didn't send: ack so Resend stops retrying.
  if (!kind || !messageId) {
    const held = await toHeldSend().catch((e: unknown) => { console.error("[resend.webhook] held send:", (e as Error)?.message); return false; });
    return res.json({ ok: true, ...(held ? {} : { ignored: true }) });
  }

  try {
    const send = await getCampaignSendByMessageId(String(messageId));
    if (!send) {
      // A review request's event, or an email we keep no send record for.
      const matched = await recordReviewRequestEngagement(String(messageId), kind);
      const held = matched ? false : await toHeldSend();
      return res.json({ ok: true, ...(matched || held ? {} : { ignored: true }) });
    }
    const at = event?.created_at ? new Date(event.created_at) : new Date();
    // Found by its message id across accounts on purpose (above); the business's own record is
    // written in its scope (Improvement 116). A review request's event is found and written by
    // recordReviewRequestEngagement outside any scope: the lookup is the cross-account part.
    await withBusinessScope(send.businessId, () => recordCampaignSendEngagement(send.id, kind, isNaN(at.getTime()) ? new Date() : at, send));
  } catch (e: any) {
    // Swallow, a tracking failure must never make Resend hammer us.
    console.error("[resend.webhook]", e?.message);
  }
  return res.json({ ok: true });
}

/** Mount BEFORE express.json(), the signature is over the raw bytes. Same constraint
 *  as the Stripe webhook, which sits directly above this one in _core/index.ts. */
export function registerResendWebhook(app: Express) {
  // Said once at boot, where the owner reads the logs: without the secret no open, click or
  // bounce is ever recorded, and the product says "not tracked yet" rather than "0 opens".
  if (!ENV.resendWebhookSecret) console.warn("[resend.webhook] RESEND_WEBHOOK_SECRET is not set: email opens, clicks and bounces are not recorded.");
  app.post("/api/resend/webhook", express.raw({ type: "*/*" }), handleResendWebhook);
}
