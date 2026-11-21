/**
 * Deciding whether a market find names someone we can actually reach.
 *
 * This is THE gate. A find with a resolved entity gets a card with buttons, draft an
 * intro, pitch the space, save as a lead. A find without one gets a plain line under
 * "also worth knowing", because a button we can't honour is worse than no button at all.
 *
 * The canonical case for saying no: a touring band playing 200 yards away. Wonderful
 * signal, and there is no way to email a touring band. The honest action is "walk over and
 * talk to the promoter", which is an owner's errand, not something the crew can do.
 *
 * WHERE THE NAME COMES FROM
 *
 * Only from a source that states it as a field: the live-search model that wrote the find
 * (`nameHint`), or Eventbrite's organiser. A headline is never read for a name by verb and
 * word lists (that reader went 10-05, the owner's order: no hardcoding). `resolveEntity` is
 * the billed Google Places lookup, cached for 24h in server/placesCache.ts, and only a real
 * listing near the owner makes a card actionable.
 */
import { haversineMiles } from "./competitorTable";
import { textSearchBusinesses } from "./places";
import { OUTER_RADIUS_MILES, type MarketEntity, type MarketFind } from "./marketOpportunity";
import { optionalRead } from "./notRead";
/** The same name, written the same way: casing, spaces and punctuation ignored, no words dropped. */
function nameKey(s: string): string {
  // parse-only: drops casing and punctuation from a stated name; no word is read or removed
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * True when a Places result carries the very name the source stated.
 *
 * Only the same name counts (rule 14, 10-16: a record is never chosen by a name fragment).
 * "Maya's Coffee" no longer resolves to "Maya's Coffee Roasters": that find stays a plain
 * line under "also worth knowing" rather than a card for a business it may not be.
 */
export function namesMatch(candidate: string, placeName: string): boolean {
  const a = nameKey(candidate);
  const b = nameKey(placeName);
  return !!a && a === b;
}

/**
 * Google Place types that mean "a geographic area", not "a business you can contact".
 *
 * `locality` is a town, `political` an administrative boundary, `neighborhood` a district.
 * A card offering to email one of those is the clearest possible signal that the feed is
 * generated rather than understood.
 */
const PLACE_TYPES = new Set([
  "locality", "sublocality", "political", "neighborhood", "administrative_area_level_1",
  "administrative_area_level_2", "administrative_area_level_3", "country", "postal_code",
  "route", "street_address", "natural_feature",
]);

export function isPlaceNotBusiness(types: string[] | undefined | null): boolean {
  return (types ?? []).some((t) => PLACE_TYPES.has(t));
}

export type ResolveContext = {
  /** Where the owner's business is, for the proximity check and the search query. */
  lat: number | null;
  lng: number | null;
  /** City/area, used to keep the Places query local. */
  city: string;
};

export type ResolvedEntity = MarketEntity & {
  /** Straight-line miles from the owner's business, when both ends had coordinates. */
  distanceMiles: number | null;
};

/**
 * Resolve a named business to a real listing near the owner, or null.
 *
 * Billed (via `textSearchBusinesses`, cached 24h), so only ever call it on a name a source
 * stated as a field.
 *
 * ⚠️ The proximity check is not a nicety. "Blacksmith" is a business name in a hundred
 * towns; without it we'd cheerfully resolve a headline about a café in Redwood City to a
 * bar in Ohio and offer to email them. Anything beyond the kind's outer radius is treated
 * as NOT FOUND rather than as a distant match, a wrong contact is worse than no contact.
 */
export async function resolveEntity(
  name: string,
  ctx: ResolveContext,
  kind: MarketFind["kind"] = "market_business",
): Promise<ResolvedEntity | null> {
  const clean = (name ?? "").trim();
  if (!clean) return null;

  const query = ctx.city ? `${clean} in ${ctx.city}` : clean;
  const results = await textSearchBusinesses(query).catch((e) => optionalRead("the place search for a business named in the news", e));
  if (!results?.length) return null;

  const limit = OUTER_RADIUS_MILES[kind] ?? OUTER_RADIUS_MILES.market_business;
  const haveOrigin = typeof ctx.lat === "number" && typeof ctx.lng === "number";

  for (const r of results) {
    if (!namesMatch(clean, r.name)) continue;
    // ⚠️ A town is not a business. Real headlines gave us "Redwood City debuts 1st
    // entertainment zone" and "Menlo Park opens bidding for housing", both extract a
    // perfectly well-formed Title Case name, and both resolve happily to the municipality.
    // Offering to "write an intro to Redwood City" is nonsense, so anything Google labels a
    // place rather than a premises is rejected here, where the type data actually lives.
    if (isPlaceNotBusiness(r.types)) continue;

    const distanceMiles = haveOrigin && typeof r.lat === "number" && typeof r.lng === "number"
      ? haversineMiles(ctx.lat!, ctx.lng!, r.lat, r.lng)
      : null;

    // Too far to be the business the local story meant.
    if (distanceMiles !== null && distanceMiles > limit) continue;
    // No coordinates on either end means we CANNOT verify locality. Accept the name match
    // but report distance as unknown, which ./marketOpportunity already scores as far.
    return {
      name: r.name,
      placeId: r.placeId,
      distanceMiles,
      consumerFacing: consumerFacingFromTypes(r.types),
    };
  }
  return null;
}

/**
 * Google Place types that mean "the public walks in and buys something".
 *
 * The fit signal for a LOCAL business: its useful neighbours are consumer-facing. PubMatic
 *, a B2B adtech headquarters that happens to be in Redwood City, resolved cleanly, scored
 * top of a music venue's feed, and there is nothing a venue can do with an adtech firm.
 * Keyword relevance was already proven unreliable for this call (Sacramento outscored
 * nearer towns on keywords), and an LLM judgement would reshuffle the panel invisibly.
 * Google's own classification of the premises is deterministic and already in the response.
 */
const CONSUMER_TYPES = new Set([
  "restaurant", "cafe", "bar", "bakery", "food", "meal_takeaway", "meal_delivery",
  "store", "clothing_store", "book_store", "convenience_store", "department_store",
  "electronics_store", "furniture_store", "grocery_or_supermarket", "hardware_store",
  "home_goods_store", "jewelry_store", "liquor_store", "pet_store", "shoe_store",
  "shopping_mall", "supermarket", "florist",
  "gym", "spa", "beauty_salon", "hair_care", "night_club", "movie_theater", "bowling_alley",
  "museum", "art_gallery", "amusement_park", "aquarium", "zoo", "stadium", "casino",
  "lodging", "tourist_attraction", "park", "library", "church", "school", "university",
  "dentist", "doctor", "veterinary_care", "pharmacy", "physiotherapist",
  "car_repair", "car_wash", "car_dealer", "gas_station", "laundry", "bank",
]);

/**
 * True / false / null, and null matters. A listing with only generic types
 * ("establishment", "point_of_interest") is UNKNOWN, not corporate: plenty of real local
 * shops are tagged that thinly, and they must not be penalised for Google's laziness.
 */
export function consumerFacingFromTypes(types: string[] | undefined | null): boolean | null {
  const t = (types ?? []).filter((x) => x !== "establishment" && x !== "point_of_interest");
  if (!t.length) return null;
  return t.some((x) => CONSUMER_TYPES.has(x));
}

/**
 * Attach an entity to a find, when there is one to attach.
 *
 * Finds that already arrived with an entity, Eventbrite hands us the organiser as a
 * structured field, are returned untouched and cost nothing. A find with no stated name
 * (a Google News headline) is returned as it is.
 *
 * Never throws: entity resolution failing must degrade a card to "also worth knowing",
 * never take the panel down.
 */
export async function withResolvedEntity(find: MarketFind, ctx: ResolveContext): Promise<MarketFind> {
  if (find.entity?.name?.trim()) return find;

  // Only a name the SOURCE stated as a field. The hint is a lead for Places, never an entity
  // in itself: it still has to resolve to a real listing before the card earns a button.
  const candidate = find.nameHint?.trim();
  if (!candidate) return find;

  try {
    const resolved = await resolveEntity(candidate, ctx, find.kind);
    if (!resolved) return find;
    return {
      ...find,
      // ⚠️ `consumerFacing` MUST travel. This object literal used to name only `name` and
      // `placeId`, silently discarding the classification `resolveEntity` had just worked
      // out, so every stored entity came back `consumerFacing: undefined`, and both the
      // CONSUMER_BONUS and the NOT_CONSUMER_PENALTY in ./marketOpportunity were dead code
      // on real data. That is why an ad-tech firm with a local office ("PubMatic Launches
      // Creator Marketplace") sat near the top of a music venue's feed: the penalty meant
      // to sink it never ran.
      entity: {
        name: resolved.name,
        placeId: resolved.placeId,
        consumerFacing: resolved.consumerFacing ?? null,
      },
      // Prefer the distance we just measured from the real listing over whatever the feed
      // guessed, it's the actual premises, not the story's dateline.
      distanceMiles: resolved.distanceMiles ?? find.distanceMiles ?? null,
    };
  } catch {
    return find;
  }
}
