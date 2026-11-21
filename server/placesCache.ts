/**
 * Cache in front of the Google Places API, because every call is billed.
 *
 * WHAT THIS COSTS WITHOUT IT
 *
 * Text Search is roughly $32 per 1,000 calls and Place Details with atmosphere data about
 * $25 per 1,000. Nothing was cached. A single "give me an action plan" turn ran a text
 * search plus one Details call per rival for the competitor table, then another
 * search-and-details sweep for partner discovery. Asking the same question again five
 * minutes later paid for all of it a second time, and the assistant re-ran partner
 * discovery on turns where the owner never asked for it at all.
 *
 * TWO LAYERS
 *
 *  1. An in-process map, so the same lookup inside one turn bills once. This is free and
 *     carries no terms-of-service question: it is request de-duplication, not storage.
 *  2. A short-lived database row, so a page reload or a follow-up question minutes later
 *     doesn't pay again.
 *
 * ⚠️ TTLs are deliberately short. Google's terms restrict retaining Places content (place
 * IDs are the documented exception), so this is a cost and latency cache, not a local copy
 * of their data. Raising these to "save more" is a licensing decision, not a tuning one.
 *
 * Failures never propagate: a cache that is down must cost a live call, never the answer.
 */

import { and, eq, gt } from "drizzle-orm";
import { getDb } from "./db";
import { placesCache } from "../drizzle/schema";

/** Text Search results, businesses open and close, ratings drift. One day. */
export const TEXT_SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
/** Place Details, hours, phone, website. Changes slowly, but still their data. One day. */
export const PLACE_DETAILS_TTL_MS = 24 * 60 * 60 * 1000;

type Entry = { value: unknown; expires: number };

/**
 * Per-process memo. Bounded, because an unbounded map on a long-running server is a leak
 * dressed up as an optimisation.
 */
const memo = new Map<string, Entry>();
const MEMO_MAX = 500;

function memoGet(key: string): unknown | undefined {
  const hit = memo.get(key);
  if (!hit) return undefined;
  if (hit.expires < Date.now()) {
    memo.delete(key);
    return undefined;
  }
  // Refresh insertion order so the hottest keys survive eviction.
  memo.delete(key);
  memo.set(key, hit);
  return hit.value;
}

function memoSet(key: string, value: unknown, ttlMs: number): void {
  if (memo.size >= MEMO_MAX) {
    const oldest = memo.keys().next().value;
    if (oldest !== undefined) memo.delete(oldest);
  }
  memo.set(key, { value, expires: Date.now() + ttlMs });
}

/**
 * Run `fetcher` only if the answer isn't already known.
 *
 * `null` and `[]` ARE cached. An empty result is a real answer, "no gyms near this
 * postcode" costs exactly as much to discover as a full page of them, and not caching it
 * means the emptiest queries get retried the most.
 */
export async function cachedPlaces<T>(key: string, ttlMs: number, fetcher: () => Promise<T>): Promise<T> {
  const memoed = memoGet(key);
  if (memoed !== undefined) return memoed as T;

  const db = await getDb();
  if (db) {
    try {
      const [row] = await db
        .select()
        .from(placesCache)
        .where(and(eq(placesCache.cacheKey, key), gt(placesCache.expiresAt, new Date())))
        .limit(1);
      if (row) {
        // `payload` is wrapped in an envelope so a legitimately-null value round-trips.
        // Storing bare null would be indistinguishable from "not cached" on read.
        const value = (row.payload as { v: T })?.v;
        memoSet(key, value, ttlMs);
        return value;
      }
    } catch (e: unknown) {
      console.error("[placesCache] read failed, falling through to a live call:", (e as Error)?.message);
    }
  }

  const value = await fetcher();
  memoSet(key, value, ttlMs);

  if (db) {
    try {
      const expiresAt = new Date(Date.now() + ttlMs);
      await db
        .insert(placesCache)
        .values({ cacheKey: key, payload: { v: value } as never, expiresAt })
        .onConflictDoUpdate({ target: placesCache.cacheKey, set: { payload: { v: value } as never, expiresAt } });
    } catch (e: unknown) {
      // A write failure costs us a future call, nothing else. Never fail the request for it.
      console.error("[placesCache] write failed:", (e as Error)?.message);
    }
  }

  return value;
}

