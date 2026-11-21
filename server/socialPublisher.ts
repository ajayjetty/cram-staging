// ─── Social publishing seam ───────────────────────────────────────────────────
// The single point where a drafted post becomes a published one. Two modes, chosen
// automatically:
//
//   • CONNECTOR: when a managed-connector key is set AND the business has linked that
//     platform (a per-business account reference on socialConnections). The connector
//     already holds the Meta/TikTok/YouTube/X app approvals, so this works WITHOUT us
//     owning platform app review. We store the connector's account reference, never a
//     customer's platform token, and never a password.
//   • ASSISTED (today's behaviour): no key, no link, or an unsupported platform → the
//     post is flagged `manual_required` for a human to publish. Zero API, zero
//     credential risk.
//
// The vendor lives in ./socialConnector, this file deliberately knows nothing about
// which provider is behind it, so swapping Late → Ayrshare/Postproxy is one file.
//
// ⚠️ The `{ mode: "published" | "assisted" }` contract is load-bearing: the scheduler
// maps `assisted` to `manual_required` and notifies the owner. Never add a "failed"
// mode here, a failure IS assisted, because the work still needs doing by hand.

import {
  isConnectorConfigured,
  publishForBusiness,
  supportsPlatform,
  unavailableReason,
} from "./socialConnector";

export type PublishResult = { mode: "published" | "assisted"; id?: string; error?: string };

/** True when a real connector key is configured AND auto-publish isn't switched off.
 *  Necessary, not sufficient, the business must also have linked the platform. */
export function isAggregatorConfigured(): boolean {
  return isConnectorConfigured();
}

/** Whether auto-publish is even possible for a platform (before considering links). */
export { supportsPlatform, unavailableReason };

/**
 * Publish a post on behalf of ONE business.
 *
 * Takes a `businessId`, NOT an account id. The connector resolves the account from that
 * business's own row, so there is no signature by which a caller could name another
 * tenant's account, which matters because the provider validates account ids against
 * the whole team, not per profile.
 *
 * Falls back to ASSISTED for every failure mode, so callers have exactly one shape to
 * handle and a post is never silently lost.
 */
export async function publishPost(opts: {
  businessId: number; platform: string; content: string; imageUrl?: string | null;
}): Promise<PublishResult> {
  return publishForBusiness(opts);
}
