// Direct Google Places integration for onboarding autofill.
//
// Uses the founder's own GOOGLE_MAPS_API_KEY (a platform-level backend secret -
// owners never see it). Bypasses the deprecated Forge/Manus maps proxy in
// server/_core/map.ts. Two calls: autocomplete (as the owner types their
// business name) → details (once they pick it) → a normalized profile we can
// pre-fill the onboarding wizard with.

import { cachedPlaces, PLACE_DETAILS_TTL_MS, TEXT_SEARCH_TTL_MS } from "./placesCache";

const KEY = () => process.env.GOOGLE_MAPS_API_KEY || "";
const BASE = "https://maps.googleapis.com/maps/api/place";

export function isPlacesConfigured(): boolean {
  return !!KEY();
}

/**
 * OUR url for a Google photo, never Google's.
 *
 * ⚠️ Google's photo endpoint takes the API key as a query param, so building
 * `…/photo?photo_reference=…&key=<KEY>` and handing it to an `<img src>` publishes a
 * platform-level secret to every visitor. That is exactly what used to happen: onboarding
 * stored the keyed URL as `businesses.googlePhotoUrl`, which renders on public pages.
 *
 * So callers get a photo REFERENCE plus this app-relative URL, and `/api/place-photo`
 * (see `server/_core/placePhoto.ts`) fetches from Google server-side. The key stays on
 * the server and the response is cacheable, which also stops us re-billing Places for
 * every view of the same partner card.
 */
export function placePhotoUrl(photoRef: string | null | undefined, maxWidth = 800): string {
  const ref = (photoRef ?? "").trim();
  if (!ref) return "";
  return `/api/place-photo?ref=${encodeURIComponent(ref)}&w=${maxWidth}`;
}

export type PlaceSuggestion = {
  placeId: string;
  primary: string; // business name
  secondary: string; // address line
};

/** As-you-type business search. Biased to establishments. */
export async function autocompleteBusiness(input: string): Promise<PlaceSuggestion[]> {
  const q = input.trim();
  if (!q || !KEY()) return [];
  const url = `${BASE}/autocomplete/json?input=${encodeURIComponent(q)}&types=establishment&key=${KEY()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Places autocomplete failed: ${res.status}`);
  const data: any = await res.json();
  if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
    throw new Error(`Places autocomplete: ${data.status}${data.error_message ? ", " + data.error_message : ""}`);
  }
  return (data.predictions || []).map((p: any): PlaceSuggestion => ({
    placeId: p.place_id,
    primary: p.structured_formatting?.main_text ?? p.description,
    secondary: p.structured_formatting?.secondary_text ?? "",
  }));
}

export type NearbyBusiness = {
  placeId: string;
  name: string;
  address: string;
  rating: string;
  reviewCount: number;
  vertical: string;
  types: string[];
  /** Photo via OUR proxy (empty when the place has none). Never carries the API key. */
  photoUrl: string;
  /** Coordinates, so a partner card can show real distance without a second API call -
   *  Text Search already returns geometry; we simply used to discard it. */
  lat: number | null;
  lng: number | null;
};

/** Real local businesses matching a text query (e.g. "arcades near Milpitas CA").
 *  Used by co-marketing to surface genuine nearby partners, never invented names.
 *  Returns [] (not throwing) if no key or the search fails, so callers degrade. */
export async function textSearchBusinesses(query: string): Promise<NearbyBusiness[]> {
  const q = query.trim();
  if (!q || !KEY()) return [];
  // Cached at the source so EVERY caller benefits, competitor tables, partner discovery,
  // own-listing matching. Doing it per-caller meant each new feature quietly added its own
  // billed sweep. Key is the normalised query, so "Gyms in Redwood City" and
  // "gyms in redwood city  " are one call, not two.
  return cachedPlaces(`text:${q.toLowerCase()}`, TEXT_SEARCH_TTL_MS, async () => {
  try {
    const url = `${BASE}/textsearch/json?query=${encodeURIComponent(q)}&type=establishment&key=${KEY()}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data: any = await res.json();
    if (data.status !== "OK" && data.status !== "ZERO_RESULTS") return [];
    return (data.results || []).map((r: any): NearbyBusiness => {
      const types: string[] = r.types || [];
      const loc = r.geometry?.location;
      return {
        placeId: r.place_id,
        name: r.name ?? "",
        address: r.formatted_address ?? r.vicinity ?? "",
        rating: r.rating != null ? String(r.rating) : "",
        reviewCount: r.user_ratings_total ?? 0,
        vertical: verticalFromTypes(types, r.name ?? ""),
        types,
        photoUrl: placePhotoUrl(r.photos?.[0]?.photo_reference),
        lat: typeof loc?.lat === "number" ? loc.lat : null,
        lng: typeof loc?.lng === "number" ? loc.lng : null,
      };
    }).filter((b: NearbyBusiness) => b.name);
  } catch {
    return [];
  }
  });
}

export type PlaceProfile = {
  placeId: string;
  name: string;
  address: string;
  phone: string;
  website: string;
  rating: string; // "4.6"
  reviewCount: number;
  hours: string[]; // weekday_text
  types: string[]; // raw google types, e.g. ["gym","health","point_of_interest"]
  vertical: string; // human label guessed from types
  industry: string; // coarse bucket matching businessIndustryEnum
  /** Hero photo, served through OUR proxy, never a Google URL carrying the API key. */
  photoUrl: string;
  /** Raw Google photo reference, in case a caller wants a different width. */
  photoRef: string;
  /**
   * What their own customers say, up to 5 reviews Google returns.
   *
   * This is what makes an approach personal instead of a mail-merge: a pitch that names
   * the thing their reviewers actually rave about (or quietly complain about) reads as
   * written by a neighbour who looked them up, not by a bot with their name in a slot.
   */
  reviews: Array<{ rating: number; text: string }>;
};

/**
 * Tidy a business website URL before we store or link to it.
 *
 * Google appends its own campaign tracking to the site it hands back, e.g.
 * `…/gyms/islington?utm_source=google&utm_medium=local&utm_campaign=GoogleLocal-Islington`.
 * Storing that means we attribute the owner's visit to Google's local campaign and show a
 * scruffy URL. Strip the tracking, keep everything else.
 *
 * Returns "" for anything that isn't a public http(s) URL, so a caller can treat empty as
 * "no usable website" rather than rendering a link that goes nowhere.
 */
export function cleanWebsiteUrl(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  // Reject a non-web scheme BEFORE assuming a missing one. Blindly prefixing turned
  // "mailto:a@b.com" into "https://mailto:a@b.com", a URL that parses, renders as a
  // link, and goes nowhere. Same trap would launder "javascript:".
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  // parse-only: URL scheme
  if (scheme && !/^https?$/i.test(scheme[1])) return "";
  // parse-only: URL scheme
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    // parse-only: a host name
    if (!u.hostname.includes(".")) return ""; // not a real host
    const keys: string[] = [];
    u.searchParams.forEach((_v, k) => keys.push(k));
    for (const k of keys) {
      // parse-only: tracking query parameters
      if (/^(utm_|gclid|fbclid|mc_|_ga)/i.test(k)) u.searchParams.delete(k);
    }
    return u.toString();
  } catch {
    return "";
  }
}

/**
 * A Google Maps link for a business, from its place id.
 *
 * The link that always works: plenty of local businesses publish no website at all,
 * and the owner still needs SOME way to look them up before walking in. Every business we
 * surface came from Places, so this link is always available.
 */
export function placeMapsUrl(placeId: string | null | undefined, name = ""): string {
  const id = (placeId ?? "").trim();
  if (!id) return "";
  const q = encodeURIComponent(name.trim() || "");
  return `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=${encodeURIComponent(id)}`;
}

/** Full details for a chosen place → a profile to pre-fill onboarding. */
export async function placeDetails(placeId: string): Promise<PlaceProfile | null> {
  if (!placeId || !KEY()) return null;
  return cachedPlaces(`details:${placeId}`, PLACE_DETAILS_TTL_MS, async () => {
  const fields = [
    "place_id", "name", "formatted_address", "formatted_phone_number",
    "international_phone_number", "website", "rating", "user_ratings_total",
    "opening_hours", "types", "photos", "reviews",
  ].join(",");
  const url = `${BASE}/details/json?place_id=${encodeURIComponent(placeId)}&fields=${fields}&key=${KEY()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Place details failed: ${res.status}`);
  const data: any = await res.json();
  if (data.status !== "OK") {
    throw new Error(`Place details: ${data.status}${data.error_message ? ", " + data.error_message : ""}`);
  }
  const r = data.result || {};
  const types: string[] = r.types || [];
  const photoRef = r.photos?.[0]?.photo_reference;
  return {
    placeId: r.place_id ?? placeId,
    name: r.name ?? "",
    address: r.formatted_address ?? "",
    phone: r.formatted_phone_number ?? r.international_phone_number ?? "",
    website: cleanWebsiteUrl(r.website),
    rating: r.rating != null ? String(r.rating) : "",
    reviewCount: r.user_ratings_total ?? 0,
    hours: r.opening_hours?.weekday_text ?? [],
    types,
    vertical: verticalFromTypes(types, r.name ?? ""),
    industry: industryFromTypes(types),
    // Our own proxy path, the API key must never reach the browser (see placePhotoUrl).
    photoUrl: placePhotoUrl(photoRef),
    photoRef: photoRef ?? "",
    // Every review Google gives (it gives up to five), each whole.
    reviews: (Array.isArray(r.reviews) ? r.reviews : [])
      .filter((v: any) => typeof v?.text === "string" && v.text.trim())
      .map((v: any) => ({ rating: Number(v.rating) || 0, text: String(v.text).trim() })),
  };
  });
}

// ── Type → vertical/industry mapping ─────────────────────────────────────────
// Google returns granular `types`; we map them to (a) a human vertical label for
// copy/persona and (b) the coarse businessIndustryEnum bucket for existing code.

const VERTICALS: Array<{ match: string[]; vertical: string; industry: string }> = [
  { match: ["dentist", "dental_clinic"], vertical: "dental practice", industry: "dental" },
  { match: ["lawyer", "legal"], vertical: "law firm", industry: "legal" },
  { match: ["doctor", "hospital", "physiotherapist", "medical_clinic", "health"], vertical: "medical practice", industry: "medical" },
  { match: ["real_estate_agency"], vertical: "real estate agency", industry: "realestate" },
  { match: ["gym", "fitness_center"], vertical: "gym", industry: "other" },
  { match: ["spa", "beauty_salon", "hair_care", "nail_salon"], vertical: "salon & spa", industry: "other" },
  { match: ["restaurant", "cafe", "bar", "night_club", "meal_takeaway"], vertical: "restaurant & bar", industry: "restaurant" },
  { match: ["lodging"], vertical: "hotel & motel", industry: "other" },
  { match: ["store", "clothing_store", "shopping_mall"], vertical: "retail store", industry: "retail" },
  { match: ["plumber", "electrician", "roofing_contractor", "general_contractor", "painter"], vertical: "home services", industry: "other" },
  { match: ["veterinary_care"], vertical: "veterinary clinic", industry: "medical" },
  { match: ["accounting"], vertical: "accounting firm", industry: "other" },
];

function verticalFromTypes(types: string[], _name: string): string {
  // parse-only: Google Place type codes
  for (const v of VERTICALS) if (v.match.some((m) => types.includes(m))) return v.vertical;
  return "local business";
}

function industryFromTypes(types: string[]): string {
  // parse-only: Google Place type codes
  for (const v of VERTICALS) if (v.match.some((m) => types.includes(m))) return v.industry;
  return "other";
}
