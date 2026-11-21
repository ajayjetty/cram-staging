/**
 * Zernio webhook → keep our view of connected accounts honest.
 *
 * WHY IT MATTERS: platforms revoke access constantly (password change, token expiry,
 * a page admin removing us). Without this we only find out when a scheduled post
 * fails, which means the owner discovers it as a missed post rather than a warning.
 *
 * Per Zernio's multi-tenant guide, events identify the tenant differently by category:
 *   - post events    → `accountId` on the platform entry
 *   - account events → `profileId`
 * Both are resolved against OUR OWN rows here. We never trust a tenant id from the
 * payload directly, because the endpoint is public and a forged body must not be able
 * to touch another business's connections.
 *
 * Verification: HMAC-SHA256 over the raw body, constant-time compared. Unset secret →
 * every delivery is rejected, same posture as the Resend webhook. A webhook that
 * accepts anything is worse than no webhook.
 */
import { backgroundWriteFailed } from "./notRead";
import { withBusinessScope } from "./tenant";
import express, { type Express, type Request, type Response } from "express";
import crypto from "crypto";
import { ENV } from "./_core/env";
import { getBusinessBySocialProfileId, getBusinessByProviderAccountId, upsertSocialConnection, insertFeedItem } from "./db";

/** Constant-time compare that can't throw on length mismatch. */
function safeEqual(a: string, b: string): boolean {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

/**
 * Verify an HMAC signature over the raw body.
 * Accepts a bare hex digest or a `sha256=<hex>` prefixed form, providers differ, and
 * the exact header format isn't pinned in the public docs, so we tolerate both rather
 * than reject a valid delivery on formatting.
 */
export function verifySignature(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!secret || !header) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  // parse-only: signature header prefix
  const offered = header.trim().replace(/^sha256=/i, "");
  return safeEqual(offered, expected);
}

export type WebhookEvent = {
  event?: string;
  accountId?: string;
  profileId?: string;
  account?: { id?: string; platform?: string };
  platforms?: Array<{ accountId?: string; platform?: string }>;
};

/** Which of our concerns an event maps to. Unknown events are ignored, not guessed at. */
export function classifyEvent(name: string | undefined): "disconnected" | "connected" | "post_failed" | null {
  const e = (name ?? "").toLowerCase();
  // parse-only: the provider's own event type codes
  if (/account\.(disconnected|revoked|expired|error)/.test(e)) return "disconnected";
  // parse-only: the provider's own event type codes
  if (/account\.connected/.test(e)) return "connected";
  // parse-only: the provider's own event type codes
  if (/post\.(failed|error)/.test(e)) return "post_failed";
  return null;
}

/** Pull whatever account id the payload carries, whichever shape it arrives in. */
export function accountIdOf(evt: WebhookEvent): string | null {
  return evt.accountId ?? evt.account?.id ?? evt.platforms?.[0]?.accountId ?? null;
}

export async function handleSocialWebhook(req: Request, res: Response) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body ?? "");
  const sig = req.header("x-zernio-signature") ?? req.header("x-late-signature") ?? req.header("x-signature");
  if (!verifySignature(raw, sig ?? undefined, ENV.socialConnectorWebhookSecret)) {
    console.warn("[social.webhook] rejected: bad or missing signature");
    return res.status(401).json({ error: "invalid signature" });
  }

  let evt: WebhookEvent;
  try {
    evt = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: "invalid json" });
  }

  const kind = classifyEvent(evt.event);
  // Ack unknown events so the provider stops retrying something we simply don't handle.
  if (!kind) return res.json({ ok: true, ignored: true });

  try {
    // Resolve the tenant from OUR mapping, never from the payload's word alone.
    const accountId = accountIdOf(evt);
    const biz = evt.profileId
      ? await getBusinessBySocialProfileId(evt.profileId)
      : accountId
        ? await getBusinessByProviderAccountId(accountId)
        : undefined;
    if (!biz) return res.json({ ok: true, ignored: true }); // not ours

    const platform = evt.account?.platform ?? evt.platforms?.[0]?.platform ?? null;
    // The business is known (found across accounts on purpose, above); its share runs in its own
    // scope (Improvement 116).
    await withBusinessScope(biz.id, async () => {

    if (kind === "disconnected" && platform) {
      await upsertSocialConnection(biz.id, platform, {
        status: "error",
        // Drop the account reference so the next publish degrades to assisted rather
        // than failing against a dead account.
        providerProfileKey: null,
      } as any);
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "social",
        content: `⚠️ Your ${platform} account disconnected, so posts to it will need publishing by hand until you reconnect.`,
        metadata: { link: "/social-media", cta: "Reconnect", platform },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
    } else if (kind === "post_failed") {
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "social",
        content: `⚠️ A scheduled ${platform ?? "social"} post didn't go out. It's still in your queue to publish.`,
        metadata: { link: "/social-media", cta: "Open Social", platform },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }
    // `connected` needs no action: the owner's return from OAuth triggers a full
    // authenticated sync, which is more trustworthy than a single event.
    });
  } catch (e: any) {
    // Swallow, a bookkeeping failure must never make the provider hammer us.
    console.error("[social.webhook]", e?.message);
  }
  return res.json({ ok: true });
}

/** Mount BEFORE express.json(), the signature is over the raw bytes. */
export function registerSocialWebhook(app: Express) {
  app.post("/api/social/webhook", express.raw({ type: "*/*" }), handleSocialWebhook);
}
