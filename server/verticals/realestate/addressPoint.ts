/**
 * THE POINT OF AN ADDRESS, for a place rule about one (Improvement 47's leftover).
 *
 * "Nothing south of 1400 Harlan St, San Mateo." "Within a mile of 385 First Ave, San Mateo."
 * A town's point comes from the postal table; an address has none there. It is found here,
 * once, when the rule is saved, and kept with the rule: from the business's own listings when
 * the address is one of them (already placed, no call out), else from the Census geocoder (the
 * same free service that places the listings, asked for one row, six seconds at most).
 *
 * Claude never gives a point. Whatever `at` a rule arrives with is thrown away first.
 */
import { labelKey } from "./exportInventory";
import { askCensus, listingPoints, streetOf } from "./listingCoords";
import { placeKey, townForZip, townInAddress, townPoint, zipInAddress, type Point } from "./places";
import { placedByCode } from "./requirement";
import { optionalRead } from "../../notRead";

const kept = new Map<string, { at: number; point: Point | null }>();
const KEEP_MS = 24 * 60 * 60_000;
const ONE_WAIT_MS = 6_000;

/** An address has a street number; a town's name or a landmark's alone does not. A format, read by character. */
export function hasStreetNumber(s: string): boolean {
  const first = s.trim().split(" ")[0] ?? "";
  return first.length > 0 && first[0] >= "0" && first[0] <= "9";
}

/** The one-row file the geocoder reads: "1,street,city,state,zip". Pure. */
export function oneRowFile(address: string): string | null {
  const zip = zipInAddress(address);
  const town = townInAddress(address) ?? townForZip(zip)?.city ?? null;
  if (!town && !zip) return null;
  // parse-only: whitespace / typography
  const cell = (s: string | null | undefined) => `"${String(s ?? "").replace(/["\r\n,]/g, " ").trim()}"`;
  return [1, cell(streetOf(address)), cell(town), cell(townForZip(zip)?.state ?? ""), cell(zip)].join(",");
}

/**
 * The address's point, or null when it cannot be found. One of the business's own listings at
 * that street address answers first. Kept a day in memory; the rule itself keeps it for good.
 */
export async function pointOfAddress(businessId: number, address: string, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Point | null> {
  const key = `${businessId}:${labelKey(address)}`;
  const hit = kept.get(key);
  if (hit && now - hit.at < KEEP_MS) return hit.point;
  let point: Point | null = null;
  // His own listing at that street address: every placed listing whose address starts with it,
  // when they all sit at one point (suites of one building do).
  const street = labelKey(streetOf(address));
  // A street number AND a street name ("101" alone is a highway, and matched a listing at 101
  // Main St), and a listing in the town or ZIP the address names: "1000 El Paseo Real, Menlo
  // Park" used to take the point of his listing at 1000 El Paseo Real in Belmont, and the rule
  // then ruled out everything between the two towns (found by review, 10-01).
  const zip = zipInAddress(address);
  const town = townInAddress(address) ?? townForZip(zip)?.city ?? null;
  const samePlace = (listingZip: string) => {
    if (!town && !zip) return true;
    if (zip && listingZip) return listingZip.slice(0, 5) === zip;
    const theirs = townForZip(listingZip)?.city;
    return !!theirs && !!town && placeKey(theirs) === placeKey(town);
  };
  // parse-only: address has a number and a street
  if (street.includes(" ")) {
    const own = Array.from(await listingPoints(businessId))
      // parse-only: our own cache key: street and zip
      .filter(([k]) => { const [addr, z = ""] = k.split("|"); return (addr === street || addr.startsWith(`${street} `)) && samePlace(z); })
      .map(([, p]) => p);
    const same = own.length > 0 && own.every((p) => Math.abs(p.lat - own[0].lat) < 0.0005 && Math.abs(p.lon - own[0].lon) < 0.0005);
    if (same) point = own[0];
  }
  if (!point) {
    const file = oneRowFile(address);
    const found = file ? (await askCensus(file, fetchFn, ONE_WAIT_MS).catch((e) => optionalRead("the address lookup service", e))) ?? null : null;
    point = found?.get(1) ?? null;
    // No answer at all (the service is slow or down) is not "no such address": ask again next time.
    if (file && !found) return null;
  }
  kept.set(key, { at: now, point });
  return point;
}

/**
 * Each place rule about an address gets the address's point, written onto the argument where
 * the criteria reader picks it up. A rule about a town is left as it is. Any `at` that came
 * in with the arguments is removed first: a point is ours to find, never Claude's to give.
 */
export async function placeAddressRules(businessId: number, args: { placeRules?: unknown }, fetchFn: typeof fetch = fetch): Promise<void> {
  const rules = Array.isArray(args.placeRules) ? args.placeRules : args.placeRules && typeof args.placeRules === "object" ? [args.placeRules] : [];
  for (const raw of rules) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as { of?: unknown; at?: unknown };
    delete r.at;
    const of = String(r.of ?? "").trim();
    if (!of || !hasStreetNumber(of) || townPoint(of)) continue;
    const p = await pointOfAddress(businessId, of, fetchFn);
    if (p) { r.at = { lat: p.lat, lon: p.lon }; placedByCode.add(raw as object); }
  }
}

