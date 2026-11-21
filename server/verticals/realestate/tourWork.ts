/**
 * TOUR DAY (New feature 40; Next Phase - Planning Phase/PLAN-new-feature-40-tour-day.md).
 *
 * "Plan a tour of the top three Thursday": the stops in the order that drives shortest (from
 * his office when the profile has its address), a time at each, the drive between them
 * estimated from the distance and said to be an estimate, the listing broker to call at each
 * with the number, one Google Maps link with the whole route, and one task per call on his own
 * list. Nothing is sent to anyone: booking the showings is his call.
 *
 * Which properties are Claude's to say (the audit, 10-05): the listings it passed by id, or the
 * addresses it named, found on the client's latest client page or survey as they are stored.
 * Code takes no "first three", no stay of its own and no cap, and never reads the newest export:
 * with no stops passed, or no stay for a tour of more than one, Claude is told what to pass.
 * No model call. Places come from the US Census geocoder, as on the client page.
 */
import { resultLine } from "../../sendResult";
import { getBusinessById, getTasksByBusiness } from "../../db";
import { createTask, writeTask } from "../../taskStore";
import { formatInZone, safeZone, zoneParts } from "../../timezone";
import { isoLocalTime } from "./isoDay";
import { propertyFrom, rentText, sfText, type ClientPageProperty, type ClientPageSections } from "./clientPage";
import { censusGeocoder, listingsChosen, oneLineAddress, type ChosenListings, type Geocoder } from "./clientPageWork";
import { nameOfSearch } from "./clientSearch";
import { optionOfListing, type ListingFields } from "./listingsTable";
import { listProperties } from "./deals";
import { allAnswers, clientView } from "./brokerAnswers";
import { keyOfProperty } from "./clientPageRefresh";
import { countArg, needsNote } from "./typedArgs";
import { jsonList } from "../../listArg";
import { listingIdsOf } from "./listingForms";
import { listingsOfIds } from "./listingSearch";
import { listArg } from "../../listArg";
import { pickRequirement, couldNotReadExports, listSearches } from "./scoreWork";
import { addTurnShown } from "../../_core/turnPayload";
import { namePossessive } from "../../../shared/possessive";
import { replyWithCard } from "./cardText";
import { couldNotRead, notReadWords, optionalRead, backgroundWriteFailed } from "../../notRead";
import { forClaude } from "../../whichOne";

type Biz = { id: number; name: string };
/** A stop: a listing (its listingId) or one of his buildings (its #id), never an address alone. */
type Stopping = ClientPageProperty & { propertyId?: number };
type Stop = Stopping & { at: Date | null; driveMin: number | null; /** The drive from the stop before could not be worked out: a place off the map. */ driveUnknown?: boolean };

/** Miles between two points on the earth. */
export function miles(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** Minutes of driving, estimated: straight-line miles times 1.3, at 30 mph, up to the next 5, at least 5. */
export function driveMinutes(m: number): number {
  return Math.max(5, Math.ceil(((m * 1.3) / 30) * 60 / 5) * 5);
}

/**
 * The order that drives shortest from `start` (or from the first stop when there is none):
 * every order for up to 7 stops, the nearest next stop beyond that. Pure.
 */
export function shortestOrder<T extends { lat: number; lon: number }>(stops: T[], start: { lat: number; lon: number } | null): T[] {
  if (stops.length <= 1) return stops;
  const cost = (order: T[]) => {
    let d = 0;
    let at = start ?? order[0];
    for (const s of order) { d += miles(at, s); at = s; }
    return d;
  };
  if (stops.length <= 7) {
    let best: T[] = stops;
    let bestCost = Infinity;
    const go = (done: T[], left: T[]) => {
      if (!left.length) { const c = cost(done); if (c < bestCost) { bestCost = c; best = done; } return; }
      left.forEach((s, i) => go([...done, s], [...left.slice(0, i), ...left.slice(i + 1)]));
    };
    go([], stops);
    return best;
  }
  const out: T[] = [];
  const left = [...stops];
  let at = start ?? left[0];
  while (left.length) {
    let k = 0;
    left.forEach((s, i) => { if (miles(at, s) < miles(at, left[k])) k = i; });
    at = left[k];
    out.push(left.splice(k, 1)[0]);
  }
  return out;
}

/**
 * Times for stops in order: the first at `first`, then each after the stay and the drive. Pure.
 *
 * HIS SCHEDULE STANDS, ON THE MAP OR NOT (Bug 196; the lead, 10-07: "start Friday at 10, an hour
 * each" gave stop 1 10:00 and stops 2 and 3 no time, because their addresses could not be placed).
 * The start and the stay are Claude's typed figures, so every stop has a time: the one before it
 * plus the stay, plus the drive when both ends are on the map. A drive that cannot be worked out
 * (either end off the map) is marked unknown (`driveUnknown`) and adds nothing; a missing place
 * never drops a time.
 */
export function schedule(
  ordered: Array<Stopping>,
  first: Date,
  minutesPerStop: number,
): Stop[] {
  let at = first;
  let prev: Stopping | null = null;
  return ordered.map((p, i) => {
    const placed = p.lat != null && p.lon != null;
    const fromPlaced = !!prev && prev.lat != null && prev.lon != null;
    let driveMin: number | null = null;
    if (i > 0) {
      if (placed && fromPlaced) driveMin = driveMinutes(miles({ lat: prev!.lat!, lon: prev!.lon! }, { lat: p.lat!, lon: p.lon! }));
      at = new Date(at.getTime() + (minutesPerStop + (driveMin ?? 0)) * 60_000);
    }
    prev = p;
    return { ...p, at, driveMin, ...(i > 0 && driveMin == null ? { driveUnknown: true } : {}) };
  });
}

/** The whole route, in order, as a plain Google Maps link: no key, no cost. */
export function mapsLink(origin: string | null, stops: Array<Pick<ClientPageProperty, "address" | "town" | "state" | "zip">>): string {
  const parts = [origin, ...stops.map((s) => oneLineAddress(s) ?? s.address)].filter((x): x is string => !!x);
  return `https://www.google.com/maps/dir/${parts.map((p) => encodeURIComponent(p)).join("/")}`;
}

/** Chosen listings as a page's properties: each with the point it has on file, if any. Pure. */
export function propertiesOf(got: ChosenListings): ClientPageProperty[] {
  return got.options.map((o) => {
    const at = got.points.get(o.label);
    return { ...propertyFrom(o, { zip: typeof o.attributes.postcode === "string" ? o.attributes.postcode : null }), lat: at?.lat ?? null, lon: at?.lon ?? null, checks: [] };
  });
}

/** Said when his list could not be read, so no call to book the showings was added. */
export const TOUR_LIST_NOT_READ = "Your list could not be read just now, so no call to book the showings was added: whether they are on it already could not be checked. Nothing was sent to anyone.";

/** A row of his listings as query_records gives it, with its own id. */
export type ListingRowOf = { id: string; fileName: string; observedAt: Date | string; fields: ListingFields; propertyKey?: string };

/**
 * THE LISTING BROKER AT EACH STOP, FROM HIS LISTINGS (the A1 bridge run, 10-06: "Call the listing broker
 * (not stated)" at a stop whose sheet names its broker). A stop carries its listing's own id; that listing gives the
 * company, the broker and the phone. A stop that states any of the three keeps its own. Found by the id alone (G3.15,
 * rule 4: a listing is never found by the words of its address); a stop with no listing id says its broker is not
 * stated. Pure.
 */
export function withListingBrokers<P extends ClientPageProperty>(stops: P[], rows: ListingRowOf[]): P[] {
  if (!rows.length) return stops;
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  return stops.map((p) => {
    if ([p.contact, p.leasingCompany, p.contactPhone].some(Boolean)) return p;
    const own = p.listingId ? byId.get(String(p.listingId)) : undefined;
    if (!own) return p;
    const f = own.fields;
    if (!f.contact && !f.leasingCompany && !f.contactPhone) return p;
    return { ...p, leasingCompany: f.leasingCompany ?? null, contact: f.contact ?? null, contactPhone: f.contactPhone ?? null };
  });
}

/** One of his buildings (the properties table) as a stop: only what the record states. Pure. */
export function stopOfBuilding(b: { address: string; city?: string | null; state?: string | null; postalCode?: string | null; propertyType?: string | null; buildingSf?: number | null; yearBuilt?: number | null }): ClientPageProperty {
  return {
    address: b.address, town: b.city ?? null, state: b.state ?? null, zip: b.postalCode ?? null, spaceUse: b.propertyType ?? null,
    sfMin: null, sfMax: null, rentMin: null, rentMax: null, leaseStructure: null, availability: null, clearHeightFt: null, dockDoors: null,
    gradeDoors: null, yearBuilt: b.yearBuilt ?? null, parking: null, buildingSf: b.buildingSf ?? null, leasingCompany: null, contact: null,
    contactPhone: null, lat: null, lon: null, checks: [],
  };
}

/** A stop's rents from one unit to another (per SF per month to per year and back). Pure. */
function rentsTo(p: ClientPageProperty, from: "month" | "year" | null, to: "month" | "year" | null): ClientPageProperty {
  if (!from || !to || from === to) return p;
  const k = to === "year" ? 12 : 1 / 12;
  const r = (v: number | null) => (v == null ? null : Math.round(v * k * 100) / 100);
  return { ...p, rentMin: r(p.rentMin), rentMax: r(p.rentMax) };
}

export async function execPlanTour(biz: Biz, args: Record<string, unknown>, said: string, geocode: Geocoder = censusGeocoder): Promise<string> {
  // His zone and office decide every time on the tour: unread, nothing is planned (never a tour in another zone).
  let full: { timezone?: string | null; address?: string | null } | null;
  try { full = await getBusinessById(biz.id) as typeof full; } catch (e) {
    console.error(`[tour] biz=${biz.id}: the time zone and office could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your time zone and office address");
  }
  const tz = safeZone(full?.timezone);
  const whenWords = String(args?.when ?? "").trim();
  // The tour's start as Claude typed it, YYYY-MM-DDTHH:MM in his zone (the audit, 10-05).
  const first = whenWords ? isoLocalTime(whenWords, tz) : null;
  // He reads that nothing was planned; how the start came and the form it takes are for Claude alone (notKept.ts).
  if (!first) return `Nothing was planned yet: the tour's start ${whenWords ? "could not be kept" : "was not given"}.\n${resultLine({ notKept: { field: "when", came: whenWords || null, takes: "YYYY-MM-DDTHH:MM" } }, [{ job: "plan_tour" }])}`;
  if (first.getTime() < Date.now() - 60 * 60_000) return `${formatInZone(first, tz)} has passed. Which day is the tour? Nothing was planned yet.`;

  // The client's search by its id only (G3.13: no write takes a name); without it, his clients are listed with theirs.
  const picked = await pickRequirement(biz.id, "", { searchId: args?.searchId, use: "write" });
  if (picked.found === "several") return picked.question;
  if (picked.found === "none") return `I have no client on file to tour for. Nothing was planned yet.${needsNote()}`;
  const client = nameOfSearch(picked.search);
  // A tour writes no deal: it is for the search Claude named by id, never a default.
  /**
   * THE STOPS ARE CLAUDE'S (the audit, 10-05): the listings it passed by id, exactly those; else the
   * addresses it named, found on the client's page or survey as stored. It took the first three of
   * the page, or of a ranking code made itself, read the survey's addresses back from the newest
   * export, and capped the stops at eight, none of it said. Nothing passed is a note to Claude.
   */
  const ids = listingIdsOf(args?.listings);
  // His own buildings to tour, by their #ids (G3.13: no stop is taken by an address; resolve_entity finds one by name).
  const buildingIds = listArg(args?.propertyIds).map((v) => Number(String(v ?? "").trim().replace(/^#/, ""))).filter((n) => Number.isInteger(n) && n > 0); // parse-only: our own #id form
  let from = "", list: ClientPageProperty[] = [], unit: "month" | "year" | null = null;
  let unknown: string[] = [];
  let idStops: ClientPageProperty[] = [];
  /** Where the client's own list came from: the page or the survey. */
  let listFrom = "";
  try {
    const got = ids.length ? await listingsChosen(biz.id, ids) : null;
    if (got) { idStops = propertiesOf(got); unit = got.unit; unknown = got.unknown; from = "the listings chosen"; }
    // The client's page or survey: its stops, named for Claude when none was passed.
    if (!got) {
      // THE CLIENT'S OWN PAGE OR SURVEY, BY THE CLIENT'S ID (the bridge runs, 10-05): found by its
      // stored needs word for word, a survey was lost once the needs changed. brokerCheck's
      // shortlistOf finds it by the client's id (needs text only for documents without one); it is
      // imported at call time because brokerCheck imports this file.
      const { shortlistOf } = await import("./brokerCheck");
      const c = await shortlistOf(biz.id, picked.search, false);
      list = c.list;
      listFrom = c.from;
      if (!got) ({ from, unit } = c);
      else if (c.unit && c.unit !== unit) { idStops = idStops.map((p) => rentsTo(p, unit, c.unit)); unit = c.unit; }
    }
  } catch { return couldNotReadExports("no tour was planned"); }
  /** Where a named address is looked for, in the words said back to him. */
  const onList = listFrom === "the client page" ? `${namePossessive(client)} client page` : listFrom === "the survey" ? `${namePossessive(client)} survey` : `${namePossessive(client)} page or survey`;
  /** Why no stop was taken, as data (2.10): the stops on the client's page or survey when none was passed, the ids not his listings. */
  const passStops = (why: "none_found" | "none_given") => `\n${resultLine({ notPlanned: why, ...(list.length && !ids.length ? { onList: { from: listFrom, stops: list.map((p) => ({ address: p.address, listingId: p.listingId ?? null })) } } : {}), notHisListings: unknown }, [{ job: "plan_tour" }, { job: "resolve_entity" }])}`;
  if (ids.length && !idStops.length && !buildingIds.length) return `Nothing was planned yet: none of the listings chosen is on file now.${passStops("none_found")}`;
  if (!ids.length && !buildingIds.length) return `Nothing was planned yet.${passStops("none_given")}`;
  /** HIS OWN BUILDINGS, BY THEIR #ids (G3.13), in the order passed; an id that is no building of his is said and left off. */
  const namedStops: Stopping[] = [];
  const missing: string[] = [];
  let his: ListingRowOf[] | null = null;
  if (buildingIds.length) {
    let buildings: Array<Parameters<typeof stopOfBuilding>[0] & { id: number }>;
    try { buildings = (await listProperties(biz.id)) as typeof buildings; }
    catch { return "I could not read your properties just now, so no tour was planned. That is a fault on our side. Try again in a moment."; }
    for (const id of buildingIds) {
      const b = buildings.find((x) => x.id === id);
      if (b) namedStops.push({ ...stopOfBuilding(b), propertyId: b.id }); else missing.push(`#${id}`);
    }
  }
  let chosen: Stopping[] = [...idStops, ...namedStops];
  // Each stop's listing broker, from his listings when the stop carries none (the A1 bridge run, 10-06).
  if (chosen.some((p) => !p.contact && !p.leasingCompany && !p.contactPhone)) {
    // The stops' own listings only, by their ids (fix 4: every listing on file was read, with its cells, for these).
    try { his ??= (await listingsOfIds(biz.id, chosen.flatMap((p) => (p.listingId ? [String(p.listingId)] : [])))).rows; chosen = withListingBrokers(chosen, his); } catch { /* the stop is toured as it stands, its broker said as not stated */ }
  }
  if (!chosen.length) {
    return `None of the stops passed is on file. Nothing was planned yet.` +
      `\n${resultLine({ notHisBuildings: missing, notHisListings: unknown }, [{ job: "plan_tour" }])}`;
  }
  // The stay at each stop is Claude's (the audit, 10-05: it was 30 minutes when none was passed).
  // One stop needs none; more than one is a note to Claude, and nothing is planned yet.
  // A time for each stop, as he said them ("10 and 11:30"), YYYY-MM-DDTHH:MM in order: those times,
  // in that order, map or no map (the realtor's run, 10-05: the second time was left open).
  const timesArg = (Array.isArray(args?.times) ? args.times : typeof args?.times === "string" ? String(args.times).split(",") : []).map((t) => String(t ?? "").trim()).filter(Boolean);
  const times = timesArg.map((t) => isoLocalTime(t, tz));
  if (timesArg.length && (times.some((t) => !t) || times.length !== chosen.length)) {
    return `Nothing was planned yet.\n${resultLine({ notKept: { field: "times", came: timesArg, takes: "YYYY-MM-DDTHH:MM", perStop: chosen.length } }, [{ job: "plan_tour" }])}`;
  }
  const stay = countArg(args?.minutesPerStop);
  if (stay == null && chosen.length > 1 && !timesArg.length) {
    return `Nothing was planned yet.\n${resultLine({ missing: ["minutesPerStop"], stops: chosen.length }, [{ job: "plan_tour" }])}`;
  }
  const minutesPerStop = stay ?? 0;
  // A listing whose broker's newest word is that it is gone: toured as chosen, and said.
  // Unread, the tour is still planned and that is said: never "no broker said any is gone".
  let answersUnread = false;
  const answers = await allAnswers(biz.id).catch((e: unknown) => {
    answersUnread = true;
    console.error(`[tour] biz=${biz.id}: the brokers' answers could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return new Map();
  });
  const brokerGone = chosen.filter((p) => !!clientView(answers.get(keyOfProperty(p)), "UTC")?.gone).map((p) => p.address);
  // A stop whose listing is marked no longer available (spaceGone.ts): toured as chosen, and said (10-23). Unread, that is said.
  let markedGone: string[] = [];
  let marksUnread = false;
  {
    const saidByBroker = new Set(chosen.filter((p) => p.listingId && !!clientView(answers.get(keyOfProperty(p)), "UTC")?.gone).map((p) => String(p.listingId)));
    const stopIds = chosen.flatMap((p) => (p.listingId && !saidByBroker.has(String(p.listingId)) ? [String(p.listingId)] : []));
    if (stopIds.length) try { markedGone = (await listingsOfIds(biz.id, stopIds)).rows.filter((r) => r.fields.offMarketAs).map((r) => r.fields.address); }
    catch (e) { marksUnread = true; console.error(`[tour] biz=${biz.id}: whether its spaces are still available could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); }
  }
  const placedAll = await Promise.all(chosen.map(async (p) => {
    if (p.lat != null && p.lon != null) return p;
    const line = oneLineAddress(p);
    // Third-party map placing, optional by design: an unplaced stop is said below.
    const pt = line ? await geocode(line).catch((e) => optionalRead(`the map point for ${line}`, e)) : null;
    return { ...p, lat: pt?.lat ?? null, lon: pt?.lon ?? null };
  }));
  const office = full?.address ? await geocode(full.address).catch((e) => optionalRead("the map point of his office", e)) : null;
  const placed = placedAll.filter((p) => p.lat != null && p.lon != null) as Array<ClientPageProperty & { lat: number; lon: number }>;
  const unplaced = placedAll.filter((p) => p.lat == null || p.lon == null);
  // HIS OWN ORDER IS KEPT WHEN HE GIVES ONE (Bug 548, a tester 10-09: "add the best one as the fourth" put that stop
  // FIRST, at 10:00, and moved the other three an hour later: it was the only address the map could place, and
  // stops the map can place were always driven first, in the shortest order). Claude passes keepOrder when he said
  // where a stop goes or in what order to tour; the stops are then toured as passed, placed on the map or not.
  // parse-only: coercing a typed boolean-ish arg
  const asPassed = [true, "true", "yes"].includes(args?.keepOrder as never);
  const stops: Stop[] = timesArg.length
    ? placedAll.map((p, i) => ({ ...p, at: times[i], driveMin: null }))
    : schedule(asPassed ? placedAll : [...shortestOrder(placed, office ?? null), ...unplaced], first, minutesPerStop);

  const day = new Date(first).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: tz });
  const time = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  const lines = stops.map((s, i) => {
    const broker = [s.contact, s.leasingCompany ? `(${s.leasingCompany})` : null].filter(Boolean).join(" ") || "the listing broker (not stated)";
    const facts = [sfText(s), rentText(s, unit), s.leaseStructure].filter(Boolean).join(" · ");
    return `${i + 1}. ${s.at ? time(s.at) : "time open"} · ${s.address}${s.town ? `, ${s.town}` : ""}${facts ? ` · ${facts}` : ""}\n` +
      `   Call ${broker}${s.contactPhone ? `, ${s.contactPhone}` : ""} to book it.${s.driveMin ? ` About ${s.driveMin} min drive from the stop before.` : s.driveUnknown ? " Drive from the stop before: unknown, not on the map; the time counts the stay only." : ""}`;
  });

  // One call on his list per stop; the same showing is never added twice. Read from HIS LIST,
  // the table the calls are written to: this read another table (the crew's own queue), found
  // nothing, and the same tour planned twice put every call on his list twice (found fixing Bug 251).
  // UNREADABLE, NO CALL IS ADDED (the build lane's sweep, 10-10): read softly, his list read as empty and every call of a
  // tour planned again went on it a second time. The tour is still planned and shown; that no call was added is said.
  let listUnread = false;
  const existing = (await getTasksByBusiness(biz.id).catch((e: unknown) => {
    listUnread = true;
    console.error(`[tour] biz=${biz.id}: his list could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return [];
  })) as Array<{ id: number; title: string; description?: string | null; status: string; searchId?: number | null }>;
  // A SHOWING IS ONE CLIENT'S, ONE STOP'S, ONE DAY'S, BY TYPED IDS (Bug 293, Bug 251; G3.15, rule 4): a call to book it
  // carries the client's search (searchId), the tour's day (aboutDay) and the stop it books: one of his buildings by its
  // #id (propertyId) or a listing by its id (madeFromKind "listing", madeFromTerm). The same showing planned again is that
  // call, found by those ids and never by the words of its title or notes: an open one takes the time the tour has now
  // (the words are ours, written here); one he has done is left as it is. A call written before these ids were kept is
  // not taken for this tour's (it is never renamed by a guess from its words). A listing's id is kept whole as its key
  // (madeFromKind "listing", madeFromTerm its id as query_records gives it).
  const searchId = picked.search.id;
  const z = zoneParts(first, tz);
  const tourDay = `${z.y}-${String(z.mo).padStart(2, "0")}-${String(z.d).padStart(2, "0")}`;
  // A listing's own id is query_records' market_listing #id: kept whole as the record's own key.
  const stopIds = (s: Stop): { propertyId: number } | { madeFromKind: "listing"; madeFromTerm: string } | null => {
    if (s.propertyId) return { propertyId: s.propertyId };
    const listing = String(s.listingId ?? "").trim();
    return listing ? { madeFromKind: "listing", madeFromTerm: listing } : null;
  };
  type Call = { id: number; title: string; status: string; searchId?: number | null; aboutDay?: string | null; propertyId?: number | null; madeFromKind?: string | null; madeFromTerm?: string | null };
  const isShowing = (t: Call, ids: NonNullable<ReturnType<typeof stopIds>>) => t.searchId === searchId && t.aboutDay === tourDay
    && ("propertyId" in ids ? t.propertyId === ids.propertyId : t.madeFromKind === ids.madeFromKind && t.madeFromTerm === ids.madeFromTerm);
  const calls = existing as Call[];
  // Calls put on the list by THIS run: a second stop at the same building or listing is the same call, and keeps the first stop's time.
  const addedNow = new Set<number>();
  let added = 0;
  const notAdded: string[] = [];
  const notOnCalendar: string[] = [];
  for (const s of listUnread ? [] : stops) {
    // rule4-ok: who to call about a stop, said in a line: its contact, else its leasing company, else the role; a line's words
    const who = s.contact ?? s.leasingCompany ?? "the listing broker";
    // parse-only: whitespace and character cleanup for display
    const flat = (t: string) => t.replace(/\s+/g, " ");
    const title = flat(`Call ${who}${s.contactPhone ? ` ${s.contactPhone}` : ""} to book the ${s.at ? time(s.at) : ""} showing at ${s.address}, ${day}, for ${client}`).slice(0, 512);
    const ids = stopIds(s);
    const same = ids ? calls.find((t) => isShowing(t, ids)) : undefined;
    if (same) {
      if (addedNow.has(same.id) || same.status !== "pending") continue;
      // An open one takes the time the tour has now and the client's name as it is now.
      if (same.title !== title) {
        await writeTask(biz.id, same.id, { title }, { op: "rename" }).catch((e) => backgroundWriteFailed("renaming the showing task", e));
        same.title = title;
      }
      continue;
    }
    // ONE TOUR RECORD (fix round 4, item 2): the stop is the same showing "book a tour" writes, on the client's deal, on his calendar
    // (tentative until the broker confirms); the call to book it keeps that tour by its #id and follows it (item 3).
    let tour: { appointmentId: number } | null = null;
    if (s.at && picked.search.dealId != null) {
      const zs = zoneParts(s.at, tz);
      const whenLocal = `${zs.y}-${String(zs.mo).padStart(2, "0")}-${String(zs.d).padStart(2, "0")}T${String(zs.h).padStart(2, "0")}:${String(zs.mi).padStart(2, "0")}`;
      const b = await (await import("./entities/dealShowingOps")).bookTourStop(biz.id, picked.search.dealId, whenLocal, stay, `tour for ${client}`);
      if ("refused" in b) notOnCalendar.push(`${s.address} (${b.refused})`); else tour = b;
    }
    const row = await createTask(biz.id, {
      ...(tour ? { appointmentId: tour.appointmentId } : {}), ...(s.at ? { dueAt: s.at } : {}),
      title, description: `Tour for ${client}. ${s.leasingCompany ? `${s.leasingCompany}. ` : ""}Nothing has been sent to anyone.`,
      status: "pending", searchId, aboutDay: tourDay, ...(ids ?? {}),
      // On the client's deal too (feature 1, 10-24): the call is then the deal's next step (dealNextStep.ts reads tasks.dealId).
      ...(picked.search.dealId != null ? { dealId: picked.search.dealId } : {}),
    }).catch((e: unknown) => {
      console.error(`[tour] biz=${biz.id}: the call for ${s.address} could not be added: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return undefined;
    });
    // A call that could not be written is said as not added, never counted.
    if (row === undefined) { notAdded.push(s.address); continue; }
    // The row just written (createTask hands back the row it made).
    calls.push({ id: row.id, title: row.title, status: "pending", searchId, aboutDay: tourDay, ...(ids ?? {}) }); addedNow.add(row.id);
    added++;
  }
  console.log(`[tour] biz=${biz.id} ${stops.length} stops for ${client} on ${day} (${placed.length} placed), ${added} calls added`);
  // THE STOPS ARE THE LIST ON HIS SCREEN, IN THEIR ORDER, EACH BY ITS LISTING'S OR HIS BUILDING'S #id (the test lane's Flow 1,
  // 10-08: "they liked the second stop, open a deal on it"; item 2.8: kept with the conversation, read by resolve_entity).
  addTurnShown(stops.flatMap((s) => s.listingId != null && Number.isInteger(Number(s.listingId)) ? [{ kind: "market_listing", id: Number(s.listingId) }]
    : s.propertyId != null ? [{ kind: "property", id: s.propertyId }] : []));

  const out = [
    `**Tour for ${client}, ${day}**, ${stops.length} stop${stops.length === 1 ? "" : "s"} from ${ids.length && buildingIds.length ? `${from} and your buildings` : ids.length ? from : "your buildings"}` +
      `${office ? ", starting from your office" : ""}${asPassed && stops.length > 1 ? ", in the order you gave" : ""}. Drive times are estimates from the distance; traffic is not in them.`,
    "",
    ...lines,
    "",
  ];
  // Off the map: each keeps its time from his start and stay; the drive to it is what is not known (the lead, 10-07).
  const off = stops.filter((st) => st.lat == null || st.lon == null);
  if (off.length && !timesArg.length) out.push(`Not placed on the map: ${off.map((p) => `${p.address}${p.town ? "" : " (no town on file)"}`).join("; ")}. ${off.length === 1 ? "Its time is" : "Their times are"} kept from your start and the stay at each; the drive ${off.length === 1 ? "to it is" : "to them is"} unknown and not counted, so leave room for it.`);
  if (missing.length) out.push(`Left off: no building of yours is ${missing.join(", ")}.`);
  if (answersUnread) out.push("Whether any listing's broker has said it is no longer available could not be read just now.");
  if (brokerGone.length) out.push(`The listing broker said ${brokerGone.length === 1 ? "this is" : "these are"} no longer available: ${brokerGone.join("; ")}.`);
  if (marksUnread) out.push("Whether each space is still available could not be read just now.");
  if (markedGone.length) out.push(`Marked leased or no longer available on file: ${markedGone.join("; ")}.`);
  const route = mapsLink(office ? full!.address! : null, stops);
  // WHAT IS TRUE OF A SHOWING (the Thornbury run, 10-05: "Halden is set to see Clearwater Thursday at 10"
  // was said when only a note to book it existed): a call to book it is on his list; none is booked.
  if (notOnCalendar.length) out.push(`Not on your calendar: ${notOnCalendar.join("; ")}.`);
  if (notAdded.length) out.push(`The call to book the showing at ${notAdded.join("; ")} could not be put on your list just now.`);
  if (listUnread) out.push(TOUR_LIST_NOT_READ);
  else out.push(added ? `I put ${added} call${added === 1 ? "" : "s"} on your list to book the showings. No showing is booked until you make ${added === 1 ? "that call" : "those calls"}. Nothing was sent to anyone.` : "Nothing was sent to anyone.");
  const leftOff = unknown.length ? `\n${resultLine({ leftOff: unknown, why: "not_his_listings" })}` : "";
  // THE TOUR HAS ITS CARD (the test lane's Flow 1, 10-14: no card, the reply said "the route link is on the card", and the
  // raw route address ran off the phone): each stop with its time, and the route as a button. The link line under it
  // comes from the card (replyWithCard), so the phone, which shows the words, still has it.
  const withCard = replyWithCard({
    kind: "list", title: `Tour for ${client}, ${day}`,
    rows: stops.map((s) => ({ name: `${s.address}${s.town ? `, ${s.town}` : ""}`, meta: [sfText(s), rentText(s, unit), s.leaseStructure].filter(Boolean).join(" · ") || undefined, right: s.at ? time(s.at) : "time open" })),
    rightLabel: "time",
    links: [{ label: "Route in Google Maps", url: route, primary: true, icon: "open" }],
  }, out);
  return (withCard ?? [...out, `Route in Google Maps: ${route}`].join("\n")) + leftOff;
}
