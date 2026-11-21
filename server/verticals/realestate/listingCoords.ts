/**
 * EVERY LISTING'S LATITUDE AND LONGITUDE, ONCE (Improvement 47; the owner 09-30: "is there a way
 * using longitudes?").
 *
 * A place rule ("within 4 miles of San Mateo", "nothing south of San Carlos") is arithmetic on
 * coordinates. A town's point and a ZIP's point come from the postal table, which is always
 * there. A listing's OWN point comes from here: its address is placed by the US Census Bureau's
 * free geocoder (the one the client page's map uses), in batches, and kept on the listing's
 * fields. No migration; no key; no cost.
 *
 * NEVER WHILE THE OWNER WAITS. It runs in the background after an export is read, and from the
 * scheduler for listings read before this existed. A listing the geocoder cannot place is
 * marked so it is not asked again every hour; place rules then fall back to its ZIP's point,
 * then its town's, and a listing with neither is left in and named.
 */
import { and } from "drizzle-orm";
import { townForZip, type Point } from "./places";
import { propertyKey } from "./exportInventory";

/** Postgres says the table is not there (migration 0014 not applied): nothing to place. */
const isMissingTable = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "42P01" || err?.cause?.code === "42P01";
};

const BATCH_URL = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch";
/** The service takes 10,000 a file; a smaller file answers faster and fails smaller. */
const BATCH = 1000;
const TIMEOUT_MS = 120_000;

/** `state`: the state his building states (the report's own, on the building's row); null when none is on file. */
type Row = { id: number; address: string; town: string | null; zip: string | null; state?: string | null };

/** The street as the geocoder reads it: before any suite, a range at its first number, no quotes or commas. */
export function streetOf(address: string): string {
  return address.split(",")[0].replace(/^(\d+)\s*-\s*\d+\b/, "$1").replace(/["\r\n]/g, " ").trim(); // parse-only: a street number range's form, and CSV-unsafe characters
}

/**
 * The batch file: one line per listing, "id,street,city,state,zip". The state is the one his records state for it (its
 * building's), else its ZIP's (#116, 10-22: a report prints no ZIP on its suites, so every line went with no state and no ZIP,
 * and the service placed 93 of 551). Pure.
 */
export function batchFile(rows: Row[]): string {
  const cell = (s: string | null | undefined) => `"${String(s ?? "").replace(/["\r\n,]/g, " ").trim()}"`; // parse-only: CSV syntax
  return rows.map((r) => [r.id, cell(streetOf(r.address)), cell(r.town), cell(r.state?.trim() || townForZip(r.zip)?.state || ""), cell(r.zip)].join(",")).join("\n");
}

/**
 * The service's answer, read: each id it matched with its point. Its lines are
 * `"id","the address sent","Match","Exact","the address found","-122.1,37.4","tiger id","side"`,
 * and a line it could not place says No_Match. The coordinates cell is "longitude,latitude". Pure.
 */
export function readBatchAnswer(csv: string): Map<number, Point> {
  const out = new Map<number, Point>();
  for (const line of (csv ?? "").split("\n")) {
    const cells = Array.from(line.matchAll(/"([^"]*)"|([^,]+)/g)).map((m) => (m[1] ?? m[2] ?? "").trim()); // parse-only: CSV syntax
    const id = Number(cells[0]);
    if (!Number.isInteger(id) || cells[2] !== "Match") continue;
    const [lon, lat] = (cells[5] ?? "").split(",").map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lon)) out.set(id, { lat, lon });
  }
  return out;
}

/**
 * The ids the service ANSWERED and could not place: its line says No_Match, or Tie (several
 * candidates, which asking again does not settle). An id with no line at all was not answered.
 * Pure.
 */
export function readBatchRefused(csv: string): Set<number> {
  const out = new Set<number>();
  for (const line of (csv ?? "").split("\n")) {
    const cells = Array.from(line.matchAll(/"([^"]*)"|([^,]+)/g)).map((m) => (m[1] ?? m[2] ?? "").trim()); // parse-only: CSV syntax
    const id = Number(cells[0]);
    if (Number.isInteger(id) && cells[0] !== "" && (cells[2] === "No_Match" || cells[2] === "Tie")) out.add(id);
  }
  return out;
}

export async function askCensus(file: string, fetchFn: typeof fetch, waitMs = TIMEOUT_MS, refused?: Set<number>): Promise<Map<number, Point> | null> {
  const form = new FormData();
  form.append("benchmark", "Public_AR_Current");
  form.append("addressFile", new Blob([file], { type: "text/csv" }), "addresses.csv");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), waitMs);
  try {
    const res = await fetchFn(BATCH_URL, { method: "POST", body: form, signal: ctl.signal });
    if (!res.ok) return null;
    const text = await res.text();
    if (refused) readBatchRefused(text).forEach((id) => refused.add(id));
    return readBatchAnswer(text);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const running = new Set<number>();

/**
 * Place this business's listings that have no point yet. One run at a time per business; a
 * batch the service does not answer is left for the next run. Returns how many were placed and
 * how many it could not place. Never throws.
 */
export async function geocodeMissing(businessId: number, fetchFn: typeof fetch = fetch): Promise<{ placed: number; unplaced: number }> {
  if (running.has(businessId)) return { placed: 0, unplaced: 0 };
  running.add(businessId);
  let placed = 0, unplaced = 0;
  try {
    // Through the listing's store (G3.14b): the listings with no point yet, and none tried.
    const { marketListings } = await import("./marketStore");
    const { MARKET_LISTING_STORE } = await import("./entities");
    const all = await marketListings(businessId);
    // Each listing's building, for what the listing itself does not state: its town, ZIP and state as the building's row has them.
    const { listProperties } = await import("./deals");
    const waiting = all.filter((l) => l.fields.lat == null && l.fields.geo == null);
    const buildings = waiting.some((l) => l.propertyId != null)
      ? new Map((await listProperties(businessId)).map((p) => [p.id, p as { city?: string | null; state?: string | null; postalCode?: string | null }]))
      : new Map<number, { city?: string | null; state?: string | null; postalCode?: string | null }>();
    const rows = waiting.map((l) => {
      const b = l.propertyId != null ? buildings.get(l.propertyId) : undefined;
      return { id: l.id, address: l.address, town: l.town ?? null, zip: l.zip ?? null, state: b?.state ?? null };
    });
    for (let i = 0; i < rows.length; i += BATCH) {
      const part = rows.slice(i, i + BATCH).filter((r) => [r.zip, r.town].some(Boolean));
      if (!part.length) continue;
      const refused = new Set<number>();
      const found = await askCensus(batchFile(part), fetchFn, undefined, refused);
      // No answer at all: the service is down or slow. These wait for the next run.
      if (!found) break;
      for (const r of part) {
        const p = found.get(r.id);
        // "Cannot be placed" is only what the service SAID it could not place. A 200 with an
        // empty or cut-short body used to mark every listing in the batch unplaceable for good
        // (found by review, 10-01); a listing it did not answer for waits for the next run.
        if (!p && !refused.has(r.id)) continue;
        const patch = p ? { lat: p.lat, lon: p.lon, geo: "census" as const } : { geo: "none" as const };
        // Its point, on its reading, through its store: one change, logged.
        // Its own typed columns (lat, lon, geo; step 6).
        const w = await MARKET_LISTING_STORE.update(businessId, r.id, patch, { domain: true, op: "place", said: "placed on the map from its address" });
        if (!w.ok) { console.error(`[listings] biz=${businessId} listing ${r.id}: its point could not be kept: ${w.refused}`); continue; }
        if (p) placed++; else unplaced++;
      }
    }
    if (placed || unplaced) console.log(`[listings] biz=${businessId} placed ${placed} listings on the map; ${unplaced} could not be placed`);
  } catch (e) {
    if (!isMissingTable(e)) console.error("[listings] geocoding:", (e as Error)?.message);
  } finally {
    running.delete(businessId);
  }
  return { placed, unplaced };
}

/** Each listing's own point, by its property key, for a ranking's place rules. One read. */
export async function listingPoints(businessId: number): Promise<Map<string, Point>> {
  const out = new Map<string, Point>();
  try {
    // Each listing's key and point only, oldest first as before (fix 4: every listing was read whole, with its cells, for these three).
    const rows = (await (await import("./marketStore")).listingFactsOnly(businessId, ["propertyKey", "lat", "lon"])).sort((a, b) => a.id - b.id)
      .filter((p) => p.facts.lat != null).map((p) => ({ key: String(p.facts.propertyKey ?? ""), lat: p.facts.lat, lon: p.facts.lon }));
    for (const r of rows) {
      const lat = Number(r.lat), lon = Number(r.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      out.set(r.key, { lat, lon });
      // A space of a building listed more than once is keyed by its building and its space ("#",
      // listingsTable.SPACE_MARK): its building's point is the same.
      const building = r.key.split("#")[0];
      if (!out.has(building)) out.set(building, { lat, lon });
    }
  } catch { /* no table yet, or no database: the ZIP's point stands in */ }
  return out;
}

/** The points of these options, by their label, from the table's points by property key. Pure. */
export function pointsByLabel(options: Array<{ label: string; attributes: Record<string, number | string | null> }>, byKey: Map<string, Point>): Map<string, Point> {
  const out = new Map<string, Point>();
  if (!byKey.size) return out;
  for (const o of options) {
    const p = byKey.get(propertyKey(o).slice(0, 320));
    if (p) out.set(o.label, p);
  }
  return out;
}

let lastTick = 0;
const TICK_EVERY_MS = 60 * 60_000;

/**
 * From the scheduler, once an hour: the businesses with listings not yet placed (read before
 * this existed, or when the service was down), a few at a time. Never throws.
 */
export async function geocodeTick(now = Date.now(), fetchFn: typeof fetch = fetch): Promise<void> {
  if (now - lastTick < TICK_EVERY_MS) return;
  lastTick = now;
  try {
    // Each business's listings through their store (G3.14b): the first three with a listing still to place.
    const { ACCOUNT_KEYS } = await import("../../entities/horizontal/business");
    const { marketListings } = await import("./marketStore");
    let ran = 0;
    for (const { id } of await ACCOUNT_KEYS.acrossAccounts()) {
      if (ran >= 3) break;
      if (!(await marketListings(id)).some((l) => l.fields.lat == null && l.fields.geo == null)) continue;
      ran += 1;
      await geocodeMissing(id, fetchFn);
    }
  } catch (e) {
    if (!isMissingTable(e)) console.error("[listings] geocode tick:", (e as Error)?.message);
  }
}
