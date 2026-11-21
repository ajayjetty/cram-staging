/**
 * Finding new neighbours WITHOUT waiting for a journalist.
 *
 * THE GAP THIS FILLS
 *
 * Every other source in this pipeline is downstream of someone choosing to publish. Local
 * newsrooms publish restaurants opening and restaurants closing; a live-search model can
 * only find what is already written down. So a shop that opened last month two streets away
 *, the single most ordinary and most useful fact for a local business, is invisible to
 * all of them unless it got column inches.
 *
 * Google Places knows anyway, and we already pay for it. Remembering which listings we have
 * seen before turns each sweep into a DIFF: anything not in `marketPlacesSeen` is new to
 * this business, and that is a finding no reporting produced.
 *
 * TWO RULES THAT KEEP IT HONEST
 *
 * 1. The first sweep announces NOTHING. On day one every listing is unseen, and calling
 *    forty long-standing shops "new nearby" would be a tile full of confident lies. The
 *    baseline is written silently and the diff starts from the second sweep.
 * 2. "New to us" is not "newly opened", and the copy says so, `firstSeenAt` is when WE
 *    first saw it. Places has no opening date, and inventing one is exactly the kind of
 *    unfounded specific the rest of this pipeline exists to prevent.
 */
import { and, eq } from "drizzle-orm";
import { inList } from "./inList";
import { marketPlacesSeen } from "../drizzle/schema";
import { getDb } from "./db";
import type { MarketFind } from "./marketOpportunity";
import { textSearchBusinesses } from "./places";
import { optionalRead } from "./notRead";

/** Categories worth sweeping for a local business, consumer premises, not offices. */
const SWEEP_CATEGORIES = [
  "cafe", "coffee shop", "restaurant", "bar", "brewery", "gym", "studio",
  "coworking space", "shop", "salon",
];

/** Places searches one sweep is expected to bill; more run and are warned in the log, never left out. */
export const SWEEP_QUERIES_WARN_AT = 6;

/**
 * Sweep nearby categories, return only the listings this business has NOT seen before.
 *
 * Returns [] on the very first sweep by design, see rule 1 above.
 */
export async function findNewNeighbours(
  businessId: number,
  city: string,
  vertical: string,
  now = Date.now(),
): Promise<MarketFind[]> {
  const db = await getDb();
  if (!db) return [];
  const town = city.split(",")[0]!.trim();
  if (!town) return [];

  // The business's own trade first, a rival opening matters more than any café, then the
  // general consumer categories, every one.
  const cats = [vertical?.trim(), ...SWEEP_CATEGORIES].filter(Boolean);
  if (cats.length > SWEEP_QUERIES_WARN_AT) console.warn(`[marketPlaces] biz ${businessId}: ${cats.length} Places searches this sweep (over ${SWEEP_QUERIES_WARN_AT})`);
  const seenNow = new Map<string, string>();
  for (const cat of cats) {
    // Third-party search, optional by design: a category that cannot be searched this sweep is skipped and logged.
    const hits = await textSearchBusinesses(`${cat} in ${town}`).catch((e) => optionalRead(`the places search for ${cat}`, e));
    for (const h of hits ?? []) {
      if (h.placeId && h.name) seenNow.set(h.placeId, h.name);
    }
  }
  if (!seenNow.size) return [];

  const ids = Array.from(seenNow.keys());
  const known = await db.select().from(marketPlacesSeen)
    .where(and(eq(marketPlacesSeen.businessId, businessId), inList(marketPlacesSeen.placeId, ids)));
  const knownIds = new Set(known.map((r) => r.placeId));

  // Has this business any baseline at all? One cheap existence check decides whether this
  // sweep is allowed to announce anything.
  const [anyRow] = await db.select({ id: marketPlacesSeen.id })
    .from(marketPlacesSeen).where(eq(marketPlacesSeen.businessId, businessId)).limit(1);
  const isFirstSweep = !anyRow;

  const fresh = ids.filter((id) => !knownIds.has(id));
  if (fresh.length) {
    await db.insert(marketPlacesSeen)
      .values(fresh.map((placeId) => ({ businessId, placeId, name: seenNow.get(placeId) ?? null })))
      .onConflictDoNothing();
  }
  if (isFirstSweep) return [];

  return fresh.map((placeId): MarketFind => {
    const name = seenNow.get(placeId)!;
    return {
      kind: "market_business",
      source: "places",
      // Worded as what we actually know. Not "just opened", we don't know that.
      title: `${name}: new on the map near you`,
      description: `${name} wasn't in your area's listings last time we looked. Nobody wrote a story about it, so this is the only place you'll hear it.`,
      publishedAt: now,
      // Already a resolved listing, so this find arrives actionable without a second
      // billed lookup, the sweep IS the resolution.
      entity: { name, placeId, consumerFacing: true },
      url: null,
    };
  });
}
