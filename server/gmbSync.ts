/**
 * Automatic Google review sync.
 *
 * Connecting a listing used to change nothing on its own: `reputation.syncGmbReviews`
 * only ran when the owner pressed "Sync reviews", or when a goal step happened to. So a
 * business could connect Google, get a new 1★ review on Monday, and the crew would not
 * know until somebody clicked. Reputation work that waits to be asked is not reputation
 * work, a bad review is exactly the thing you want found without being asked.
 *
 * Shape copied deliberately from server/signals.ts (Brain B3), because the constraints are
 * identical: many businesses, a rate-limited third party, and a 60s tick that must not turn
 * into a thundering herd.
 *   • only businesses that are actually connected AND whose owner signed in recently
 *   • a minimum gap per business, so the cadence is per-account, not per-tick
 *   • a rotating cursor with a small slice, so one tick touches a few accounts, never all
 *   • kill switch, same as every other job here
 *
 * ⚠️ WRITES NOTHING TO GOOGLE. This is a read. Replies and listing posts stay behind the
 * owner's approval, exactly as before.
 */
import { backgroundWriteFailed } from "./notRead";
import { withBusinessScope } from "./tenant";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db";
import { businesses } from "../drizzle/schema";
import {
  getActiveBusinesses,
  getReviewsByBusinessId,
  insertFeedItem,
} from "./db";
import { fetchGmbReviews } from "./gmb";
import { keepGoogleReview } from "./entities/horizontal/reviewStores";

/** Kill switch, matching SIGNALS_DISABLED / LEARNING_DISABLED / VIC_DISABLED. */
export function gmbSyncDisabled(): boolean {
  // parse-only: coercing a typed boolean-ish arg
  return /^(1|true|yes|on)$/i.test((process.env.GMB_SYNC_DISABLED ?? "").trim());
}

export const GMB_SYNC_LIMITS = {
  /**
   * Reviews arrive in days, not minutes, and every pull is a billed-quota call against an
   * API we are rationed on. Six hours is four checks a day per business, fast enough that
   * nobody learns about a 1★ from a customer first, slow enough to be invisible in quota.
   */
  minSyncGapHours: 6,
  /** Businesses per 60s tick. Small on purpose: 3/tick clears 180 accounts in an hour. */
  businessesPerTick: 3,
} as const;

type SyncableBiz = {
  id: number;
  gmbAccessToken?: string | null;
  gmbRefreshToken?: string | null;
  gmbLocationId?: string | null;
  gmbReviewsSyncedAt?: Date | string | null;
};

/** Connected means we hold both halves, a token with no location cannot be read from. */
export function isSyncable(b: SyncableBiz): boolean {
  return !!(b.gmbAccessToken && b.gmbLocationId);
}

/** Due when it has never synced, or the gap has passed. Pure, so the test owns the clock. */
export function isDue(b: SyncableBiz, now: Date, gapHours = GMB_SYNC_LIMITS.minSyncGapHours): boolean {
  if (!isSyncable(b)) return false;
  const last = b.gmbReviewsSyncedAt ? new Date(b.gmbReviewsSyncedAt).getTime() : 0;
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= gapHours * 3600_000;
}

async function markSynced(businessId: number, now: Date): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(businesses).set({ gmbReviewsSyncedAt: now }).where(eq(businesses.id, businessId));
}

/**
 * Pull this business's reviews and store the ones we have not seen.
 *
 * ⚠️ The stamp is written whether or not anything new arrived, and even when Google
 * refuses. A failing account that never stamps would be "due" on every tick forever -
 * one broken listing would then eat the whole slice and starve every healthy one.
 */
export async function syncBusinessGmbReviews(
  biz: SyncableBiz,
  now = new Date(),
): Promise<{ synced: number; total: number } | null> {
  if (!isSyncable(biz)) return null;
  try {
    const fetched = await fetchGmbReviews(
      biz.gmbAccessToken!,
      biz.gmbRefreshToken ?? null,
      biz.gmbLocationId!,
      biz.id,
    );
    const existing = await getReviewsByBusinessId(biz.id);
    const seen = new Set(existing.map((r) => r.externalId).filter(Boolean));

    let added = 0;
    for (const r of fetched) {
      if (seen.has(r.reviewId)) continue;
      // Through the review's store (G3.9), Google's id kept with it.
      if (await keepGoogleReview(biz.id, r)) added++;
    }

    // Only say something when there is something to say. A feed item every six hours
    // reading "synced 0 reviews" is noise the owner learns to scroll past.
    if (added > 0) {
      await insertFeedItem({
        businessId: biz.id,
        feedType: "review_draft",
        agentType: "reputation",
        content: `🔄 ${added} new Google review${added === 1 ? "" : "s"} came in. I pulled ${added === 1 ? "it" : "them"} in for you.`,
        metadata: { newCount: added, link: "/reputation", cta: "Open Reputation" },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      console.log(`[GmbSync] business ${biz.id}: ${added} new review(s) of ${fetched.length}`);
    }
    await markSynced(biz.id, now);
    return { synced: added, total: fetched.length };
  } catch (e) {
    // Quota not granted, listing unverified, token revoked, all land here. Say which and
    // stamp anyway, so this account waits its turn like the rest.
    console.error(`[GmbSync] business ${biz.id} failed:`, (e as Error)?.message);
    await markSynced(biz.id, now).catch((e) => backgroundWriteFailed("stamping the Google review sync time", e));
    return null;
  }
}

let cursor = 0;

/** One tick: a few due, connected businesses, rotating so everyone gets a turn. */
export async function runGmbSyncTick(now = new Date()): Promise<void> {
  if (gmbSyncDisabled()) return;
  // No OAuth client configured → no token can be refreshed, so every call would 400.
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return;

  const rows = await getActiveBusinesses();
  if (!rows.length) return;

  const due = (rows as unknown as SyncableBiz[]).filter((b) => isDue(b, now));
  if (!due.length) return;

  const start = cursor % due.length;
  const slice = due.slice(start, start + GMB_SYNC_LIMITS.businessesPerTick);
  cursor = (start + slice.length) % Math.max(due.length, 1);

  for (const b of slice) await withBusinessScope(b.id, async () => {
    await syncBusinessGmbReviews(b, now);
  });
}
