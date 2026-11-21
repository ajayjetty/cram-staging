/**
 * Where a listing is, and whether a place the owner named is a town.
 *
 * A CoStar lease export has no city column. It has a Postcode column, and scoring used to
 * ignore it and look for the asked town inside the address text instead. That read
 * "757 W San Carlos St" (a San Jose street) as the town of San Carlos and ranked it
 * first for a San Carlos client, read "Suite C" as a town and ranked the listing below
 * the area, and placed only 1 of 478 listings for a Palo Alto client when 192 of them
 * were in Palo Alto or Menlo Park by ZIP.
 *
 * The town now comes from, in order: the row's own city column, its ZIP code (the US
 * postal table, not a list of anyone's towns), then the part of the address after the
 * street. The street itself is never searched for a town name.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import zipcodes from "zipcodes";

const norm = (s: string) =>
  s.toLowerCase().replace(/[.']/g, "").replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks

/**
 * What locals call a town vs what the postal table calls it. "South City" IS South San
 * Francisco to everyone on the Peninsula, the design partner said it exactly that way
 * and the scorer answered "I do not know South City as a town". An alias is a fact
 * about local speech, not a guess: only names with one settled meaning belong here.
 */
const TOWN_ALIASES: Record<string, string> = {
  "south city": "south san francisco",
  "south sf": "south san francisco",
  "ssf": "south san francisco",
};

/**
 * A town's key: the name Claude typed, case and spacing aside. Claude types the postal name ("San Mateo", never
 * "downtown San Mateo": that is the town with downtownTowns, rule 14, 10-17); no qualifier is read off the words.
 */
export function placeKey(name: string): string {
  const k = norm(name);
  return TOWN_ALIASES[k] ?? k;
}

/** The town and state a 5-digit ZIP belongs to, or null when it is not a ZIP we know. */
export function townForZip(zip: unknown): { city: string; state: string } | null {
  oldPathCalled("townForZip");
  const m = /\b(\d{5})(?:-\d{4})?\b/.exec(String(zip ?? ""));
  if (!m) return null;
  const r = zipcodes.lookup(m[1]);
  return r?.city ? { city: r.city, state: r.state } : null;
}

/** An address segment that is a unit, not a place: "Suite C", "Ste 200", "Unit 4", "#12". */
const UNIT = /^(?:suites?|ste|units?|bldg|building|floors?|fl|space|spc|apt|rooms?|rm|no)\b|^#/i;
/** A segment that is only a state and/or ZIP: "CA", "CA 94025", "94025". */
const STATE_ZIP = /^(?:[A-Z]{2})?\s*(?:\d{5}(?:-\d{4})?)?$/;

/**
 * The ZIP an address carries after its street, never a unit number: ", Suite 47923" read
 * as ZIP 47923 put the whole export in Indiana, so South San Francisco was "not known as
 * a town" and a Hayward listing passed a must-have for it (Bug 57, file 10).
 */
export function zipInAddress(address: string): string | null {
  oldPathCalled("zipInAddress");
  const parts = String(address ?? "").split(",").slice(1).map(p => p.trim()).filter(Boolean);
  for (const p of parts) {
    if (UNIT.test(p)) continue; // parse-only: address format: unit segment
    const m = /(?:^|\s)(\d{5})(?:-\d{4})?$/.exec(p);
    if (m) return m[1];
  }
  return null;
}

/**
 * The town an address names after its street, if any: "400 Mock Ave, Milpitas" → Milpitas,
 * "1200 Oak Hollow Ave, Burlingame, CA 94010" → Burlingame. "53A Bellaventa Dr, Suite 53-A"
 * names no town at all.
 */
export function townInAddress(address: string): string | null {
  oldPathCalled("townInAddress");
  const parts = String(address ?? "").split(",").slice(1).map(p => p.trim()).filter(Boolean);
  for (const p of parts) {
    if (UNIT.test(p) || STATE_ZIP.test(p)) continue; // parse-only: address format: unit, state, ZIP
    const town = p.replace(/\s+[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?$/, "").trim(); // parse-only: address format: state and ZIP
    if (/[A-Za-z]{3,}/.test(town)) return town; // parse-only: address format: letters present
  }
  return null;
}

let townsByState: Map<string, Set<string>> | null = null;
let townsAnywhere: Set<string> | null = null;

/**
 * Whether a name is a town in ANY state, for validating a candidate the parser is
 * unsure about. Dictation lowercases town names mid-sentence ("south city", "san
 * mateo"), and the parser's capitalization rule dropped them; a lowercase candidate is
 * kept only when it actually IS a town (or a settled alias), so "here" and "there"
 * never become places.
 */
export function isTownAnywhere(name: string): boolean {
  if (!townsAnywhere) {
    townsAnywhere = new Set();
    for (const r of Object.values(zipcodes.codes)) {
      if (r?.city) townsAnywhere.add(norm(r.city));
    }
  }
  const key = placeKey(name);
  return townsAnywhere.has(key) || key in TOWNS_NOT_IN_TABLE;
}

/**
 * Real towns the postal table files under a NEIGHBOUR's name, so it has no row for them.
 * USPS lists Foster City's ZIP (94404) as "San Mateo"; the scorer then told a broker it
 * did not know Foster City as a town, in the county Foster City sits in. Only settled
 * cases belong here: an incorporated city whose mail simply says something else.
 */
const TOWNS_NOT_IN_TABLE: Record<string, string> = {
  "foster city": "CA",
  // An incorporated city in San Mateo County that shares Palo Alto's ZIP (94303). Not knowing
  // it, "not East Palo Alto" was read as a rule about Palo Alto (found by review, 10-01).
  "east palo alto": "CA",
};

/**
 * Whether a name is a town in that state. "Hayward" is; "the East Bay" and "San Mateo
 * County" are areas, and matching a listing's town against an area would call every
 * listing out of it.
 */
export function isKnownTown(name: string, state: string): boolean {
  if (!townsByState) {
    townsByState = new Map();
    for (const r of Object.values(zipcodes.codes)) {
      if (!r?.city || !r.state) continue;
      let set = townsByState.get(r.state);
      if (!set) townsByState.set(r.state, (set = new Set()));
      set.add(norm(r.city));
    }
  }
  const key = placeKey(name);
  return (townsByState.get(state)?.has(key) ?? false) || TOWNS_NOT_IN_TABLE[key] === state;
}

/**
 * REGIONS A CLIENT NAMES, AS THE TOWNS IN THEM (Bug 61).
 *
 * "The East Bay" and "San Mateo County" were not towns, so the town filter was skipped and
 * every listing counted as in the area: 47 Peninsula and South Bay places for an East Bay
 * client. Only regions with one settled meaning are here, counties by their incorporated
 * towns; "the Peninsula" and "Silicon Valley" mean different things to different people and
 * stay unknown, said so, rather than guessed.
 */
const ALAMEDA = ["Oakland", "Berkeley", "Emeryville", "Alameda", "Albany", "Piedmont", "San Leandro", "Hayward", "Union City", "Fremont", "Newark", "Castro Valley", "San Lorenzo", "Dublin", "Pleasanton", "Livermore"];
const CONTRA_COSTA = ["Richmond", "El Cerrito", "San Pablo", "Pinole", "Hercules", "Martinez", "Concord", "Walnut Creek", "Pleasant Hill", "Lafayette", "Orinda", "Moraga", "Danville", "San Ramon", "Antioch", "Pittsburg", "Brentwood", "Oakley", "Clayton"];
const SAN_MATEO = ["Daly City", "Brisbane", "Colma", "South San Francisco", "San Bruno", "Millbrae", "Pacifica", "Burlingame", "Hillsborough", "San Mateo", "Foster City", "Belmont", "San Carlos", "Redwood City", "Menlo Park", "East Palo Alto", "Atherton", "Woodside", "Portola Valley", "Half Moon Bay"];
const SANTA_CLARA = ["San Jose", "Santa Clara", "Sunnyvale", "Mountain View", "Palo Alto", "Los Altos", "Los Altos Hills", "Cupertino", "Saratoga", "Campbell", "Los Gatos", "Monte Sereno", "Milpitas", "Morgan Hill", "Gilroy"];
const MARIN = ["San Rafael", "Novato", "Mill Valley", "Sausalito", "Larkspur", "Corte Madera", "Tiburon", "Belvedere", "San Anselmo", "Fairfax", "Ross"];
const SONOMA = ["Santa Rosa", "Petaluma", "Rohnert Park", "Cotati", "Sonoma", "Healdsburg", "Windsor", "Sebastopol", "Cloverdale"];
const NAPA = ["Napa", "American Canyon", "St. Helena", "Calistoga", "Yountville"];
const SOLANO = ["Vallejo", "Benicia", "Fairfield", "Vacaville", "Suisun City", "Dixon", "Rio Vista"];
const REGIONS: Record<string, string[]> = {
  "east bay": [...ALAMEDA, ...CONTRA_COSTA],
  "south bay": SANTA_CLARA,
  "north bay": [...MARIN, ...SONOMA, ...NAPA, ...SOLANO],
  "tri valley": ["Dublin", "Pleasanton", "Livermore", "San Ramon", "Danville"],
  "alameda county": ALAMEDA,
  "contra costa county": CONTRA_COSTA,
  "san mateo county": SAN_MATEO,
  "santa clara county": SANTA_CLARA,
  "marin county": MARIN,
  "sonoma county": SONOMA,
  "napa county": NAPA,
  "solano county": SOLANO,
};

/** The towns in a region the client named, or null when it is not one with a settled meaning. */
export function regionTowns(name: string): string[] | null {
  const k = placeKey(name).replace(/-/g, " "); // parse-only: our own place key dashes
  return REGIONS[k] ?? null;
}

export type Point = { lat: number; lon: number };

/** A town's middle: the average of its ZIP codes' points in the postal table. */
export function townPoint(name: string, state = "CA"): Point | null {
  const rows = ((zipcodes as unknown as { lookupByName: (c: string, s: string) => Array<{ latitude: number; longitude: number }> })
    .lookupByName(name, state) ?? []).filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude));
  if (!rows.length) return null;
  return { lat: rows.reduce((a, r) => a + r.latitude, 0) / rows.length, lon: rows.reduce((a, r) => a + r.longitude, 0) / rows.length };
}

/** A ZIP code's own point in the postal table, or null when it is not a ZIP we know. */
export function zipPoint(zip: unknown): Point | null {
  const m = /\b(\d{5})(?:-\d{4})?\b/.exec(String(zip ?? ""));
  const r = m ? (zipcodes.lookup(m[1]) as { latitude?: number; longitude?: number } | undefined) : undefined;
  return r && Number.isFinite(r.latitude) && Number.isFinite(r.longitude) ? { lat: r.latitude as number, lon: r.longitude as number } : null;
}

export type Side = "south" | "north" | "east" | "west";
/**
 * PLACES BY COORDINATES (Improvement 47, the owner 09-30: "is there a way using longitudes?").
 * Is this point on that side of the other: south is a lower latitude, west a lower longitude
 * (this side of the world). Arithmetic on two points; the same answer every time.
 */
export function onSide(p: Point, of: Point, side: Side): boolean {
  switch (side) {
    case "south": return p.lat < of.lat;
    case "north": return p.lat > of.lat;
    case "west": return p.lon < of.lon;
    case "east": return p.lon > of.lon;
  }
}

export function miles(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Whether a town lies between two others (Bug 62): "between San Carlos and Redwood City" gave
 * "Top 5 of 190 that fit", with San Jose and Hayward counted in. A town is between when going
 * through it is barely longer than going straight (a corridor, with a little room for the
 * towns beside the road). Null when a point is not in the postal table: not ruled out for it.
 */
export function isBetween(town: string, a: string, b: string, state = "CA"): boolean | null {
  const [pt, pa, pb] = [townPoint(town, state), townPoint(a, state), townPoint(b, state)];
  if (!pt || !pa || !pb) return null;
  if (placeKey(town) === placeKey(a) || placeKey(town) === placeKey(b)) return true;
  const straight = miles(pa, pb);
  return miles(pa, pt) + miles(pt, pb) <= straight * 1.4 + 2;
}
