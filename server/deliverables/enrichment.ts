/**
 * Deliverable enrichment, the pages a broker fills by hand, filled from public data.
 *
 * An offering memorandum's Market Overview and Location pages are ~70% facts that
 * exist for free: census demographics, nearby anchors, highway traffic. Those pages
 * are where the hours go and where we quietly beat a generic AI document.
 *
 * Every source here is PUBLIC and legitimately accessible. Nothing scraped, nothing
 * paywalled. Every lookup fails soft: a missing number is omitted from the document,
 * never invented, and never blocks the composition.
 */
import { ENV } from "../_core/env";
import { demographicsFor, type Demographics } from "../demographics";
import { optionalRead } from "../notRead";

export type LatLng = { lat: number; lng: number };

export type TrafficCount = {
  /** What the count is ON, a state highway, not the property's own street. */
  description: string;
  /** Annual Average Daily Traffic, vehicles per day. */
  aadt: number;
  /** Peak hour volume, when published. */
  peakHour: number | null;
};

export type NearbyAnchor = { name: string; kind: string; meters: number; prominence: number };

export type Enrichment = {
  coords: LatLng | null;
  demographics: Demographics | null;
  traffic: TrafficCount | null;
  anchors: NearbyAnchor[];
  fetchedAt: string;
};

const MAPS = "https://maps.googleapis.com/maps/api";

/** Address → coordinates (Google Geocoding; same key the ads targeting uses). */
export async function geocode(address: string, fetchImpl: typeof fetch = fetch): Promise<LatLng | null> {
  const key = ENV.googleMapsApiKey;
  if (!key || !address?.trim()) return null;
  try {
    const res = await fetchImpl(`${MAPS}/geocode/json?address=${encodeURIComponent(address)}&key=${key}`);
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    const loc = data?.results?.[0]?.geometry?.location;
    if (typeof loc?.lat !== "number" || typeof loc?.lng !== "number") return null;
    return { lat: loc.lat, lng: loc.lng };
  } catch {
    return null;
  }
}

// ─── Caltrans AADT (free, no key) ───────────────────────────────────────────────

const CALTRANS_AADT =
  "https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/Traffic_AADT/FeatureServer/0/query";

/** Parse the ArcGIS response into the single highest nearby count. Pure. */
export function parseTrafficResponse(json: unknown): TrafficCount | null {
  const feats = (json as any)?.features;
  if (!Array.isArray(feats) || feats.length === 0) return null;
  let best: TrafficCount | null = null;
  for (const f of feats) {
    const a = f?.attributes ?? {};
    // Each segment reports counts in both directions; take the larger.
    const counts = [a.AHEAD_AADT, a.BACK_AADT]
      .map((v) => Number(String(v ?? "").replace(/,/g, ""))) // parse-only: a number's commas and dollar sign
      .filter((n) => Number.isFinite(n) && n > 0);
    if (counts.length === 0) continue;
    const aadt = Math.max(...counts);
    const peaks = [a.AHEAD_PEAK_HOUR, a.BACK_PEAK_HOUR]
      .map((v) => Number(String(v ?? "").replace(/,/g, ""))) // parse-only: a number's commas and dollar sign
      .filter((n) => Number.isFinite(n) && n > 0);
    const description = typeof a.DESCRIPTION === "string" && a.DESCRIPTION.trim()
      ? a.DESCRIPTION.trim()
      : "nearby state highway";
    if (!best || aadt > best.aadt) {
      best = { description, aadt, peakHour: peaks.length ? Math.max(...peaks) : null };
    }
  }
  return best;
}

/**
 * Highest state-highway traffic count within ~2km.
 *
 * ⚠️ Caltrans publishes STATE HIGHWAY counts only. This is not the property's own
 * street volume, the document must say "nearest state highway", never imply the
 * number is frontage traffic. Local street counts come from the city, not here.
 */
export async function trafficNear(coords: LatLng, fetchImpl: typeof fetch = fetch): Promise<TrafficCount | null> {
  const d = 0.02; // ~2.2km box
  const envelope = {
    xmin: coords.lng - d, ymin: coords.lat - d,
    xmax: coords.lng + d, ymax: coords.lat + d,
    spatialReference: { wkid: 4326 },
  };
  const params = new URLSearchParams({
    geometry: JSON.stringify(envelope),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "DESCRIPTION,AHEAD_AADT,BACK_AADT,AHEAD_PEAK_HOUR,BACK_PEAK_HOUR",
    returnGeometry: "false",
    resultRecordCount: "20",
    f: "json",
  });
  try {
    const res = await fetchImpl(`${CALTRANS_AADT}?${params}`);
    if (!res.ok) return null;
    return parseTrafficResponse(await res.json());
  } catch {
    return null;
  }
}

// ─── Nearby anchors (Google Places) ─────────────────────────────────────────────

/**
 * What actually belongs on an OM's Location page, by Google Places type, with the
 * label a broker would write. `minProminence` is the review count below which a
 * result is noise: every neighbourhood has a nameless bus pole and a one-room
 * "university", and ranking by DISTANCE surfaces exactly those instead of the
 * Stanford Shopping Center a mile away. Prominence is the correct sort here.
 */
const ANCHOR_TYPES: Array<{ type: string; label: string; minProminence: number; take: number }> = [
  { type: "shopping_mall", label: "retail", minProminence: 200, take: 3 },
  { type: "university", label: "institution", minProminence: 200, take: 2 },
  { type: "restaurant", label: "dining", minProminence: 500, take: 4 },
  { type: "train_station", label: "transit", minProminence: 0, take: 2 },
  { type: "transit_station", label: "transit", minProminence: 30, take: 2 },
  { type: "supermarket", label: "grocery", minProminence: 200, take: 2 },
];


export async function anchorsNear(coords: LatLng, fetchImpl: typeof fetch = fetch): Promise<NearbyAnchor[]> {
  const key = ENV.googleMapsApiKey;
  if (!key) return [];
  const found = new Map<string, NearbyAnchor>();

  for (const spec of ANCHOR_TYPES) {
    try {
      const url = `${MAPS}/place/nearbysearch/json?location=${coords.lat},${coords.lng}&radius=1600&type=${spec.type}&key=${key}`;
      const res = await fetchImpl(url);
      if (!res.ok) continue;
      const data = (await res.json()) as any;
      const kept = (data?.results ?? [])
        .filter((r: any) => typeof r?.name === "string" && r.name.trim())
        .map((r: any) => ({
          name: String(r.name).trim(),
          kind: spec.label,
          prominence: Number(r.user_ratings_total ?? 0) || 0,
          meters: r?.geometry?.location
            ? Math.round(haversine(coords, { lat: r.geometry.location.lat, lng: r.geometry.location.lng }))
            : 0,
        }))
        .filter((a: NearbyAnchor) =>
          // By prominence alone: no place's name is searched for a word like "station" (the owner's rule 14).
          a.prominence >= spec.minProminence)
        // Prominence, not proximity, the landmark a broker would name.
        .sort((a: NearbyAnchor, b: NearbyAnchor) => b.prominence - a.prominence)
        .slice(0, spec.take);
      for (const a of kept) if (!found.has(a.name)) found.set(a.name, a);
    } catch {
      /* one category failing is not worth losing the rest */
    }
  }

  const all: NearbyAnchor[] = [];
  found.forEach((a) => all.push(a));
  return all.sort((a, b) => b.prominence - a.prominence);
}

function haversine(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// ─── The one call a composer makes ──────────────────────────────────────────────

export async function enrichAddress(address: string): Promise<Enrichment> {
  const fetchedAt = new Date().toISOString();
  const coords = await geocode(address);
  if (!coords) return { coords: null, demographics: null, traffic: null, anchors: [], fetchedAt };
  const [demographics, traffic, anchors] = await Promise.all([
    demographicsFor(address).catch((e) => optionalRead("census demographics", e)),
    trafficNear(coords).catch((e) => optionalRead("highway traffic counts", e)),
    anchorsNear(coords).catch((e) => optionalRead("nearby anchors", e)),
  ]);
  return { coords, demographics: demographics ?? null, traffic: traffic ?? null, anchors: anchors ?? [], fetchedAt };
}
