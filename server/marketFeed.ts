/**
 * The market feed, end to end: pull → resolve → score → persist → read.
 *
 * This is the piece that makes the promise true in practice rather than only in the
 * scorer: **the panel may only change because the world changed, never because we
 * recomputed.** A pure function that ranks deterministically still produces a shuffling
 * page if it re-runs on every view, so the snapshot has to be stored and re-read.
 *
 * THE SHAPE
 *
 *   refreshMarketFeed() , the expensive path. Hits the sources, resolves entities against
 *                          Google Places (cached), scores, and upserts into `opportunities`
 *                          keyed by sourceKey. Runs at most once a day per business.
 *   getMarketFeed()     , the cheap path. Reads the stored snapshot. This is what the tile
 *                          calls, so opening the cockpit never spends money and never
 *                          reorders the list.
 *
 * Stale-while-revalidate, the same pattern growthIntel already uses: serve what we have
 * immediately, refresh behind it. An owner opening the page must never wait on a network
 * sweep, and a page that blocks on Eventbrite is a page that hangs when Eventbrite is down.
 */
import { and, eq, sql as sqlRaw } from "drizzle-orm";
import { inList } from "./inList";
import { opportunities, type Opportunity } from "../drizzle/schema";
import { getDb } from "./db";
import { OPPORTUNITY } from "./entities/horizontal/gamePlanRecords";
import { rowsOf } from "./entities/store";
import { withResolvedEntity, type ResolveContext } from "./marketEntity";
import { offersFor } from "./marketOffers";
import {
  isExpired, marketStory, OUTER_RADIUS_MILES, rankMarketFinds, splitByActionability,
  type MarketFind, type ScoredMarketFind,
} from "./marketOpportunity";
import { fetchAllSources } from "./marketSources";
import { getActiveMission } from "./missions";
import { aimFromMission, planFit, planFitLine, whyItMatters, type PlanFit } from "./marketAim";
import { findNewNeighbours } from "./marketPlaces";
import { textSearchBusinesses } from "./places";

/** One pull a day. The world does not turn over faster than that for a local business. */
export const REFRESH_TTL_MS = 24 * 60 * 60 * 1000;

/** Resolutions one refresh is expected to bill; more are run and warned in the log, never left out. */
export const RESOLUTIONS_WARN_AT = 25;

/** Engines whose `description` is the card's reason, not an article snippet. */
const LIVE_SEARCH_SOURCES = new Set(["perplexity", "chatgpt", "google_ai"]);

/** The opportunity types this module owns. Everything else in the table is someone else's. */
export const MARKET_TYPES = ["market_event", "market_business", "market_news"] as const;

export type MarketCard = {
  id: number;
  kind: string;
  title: string;
  description: string | null;
  score: number;
  reason: string | null;
  url: string | null;
  /** "source" = the article; "place" = the verified Google listing. See `placeLink`. */
  linkKind: "source" | "place" | null;
  entityName: string | null;
  actionable: boolean;
  distanceMiles: number | null;
  whenMs: number | null;
  source: string;
  /** One line on what this is worth to THIS business, see marketAim.whyItMatters. */
  why: string;
  /** The resolved Google listing, so a button can hand off to a page that needs it. */
  placeId: string | null;
  /**
   * `capability` travels so the CLIENT can decide where a button goes.
   *
   * Not everything belongs in the assistant. "Offer a perk" was starting a chat turn that
   * created an offer, which the owner found unclear, partnering with a nearby business is
   * a co-marketing job with its own page, contact details and proposal flow. Sending the
   * capability lets the tile route to the right screen instead of funnelling everything
   * through one conversation.
   */
  offers: Array<{ label: string; prompt: string; capability: string }>;
  /**
   * The move of the growth plan this serves, when it serves one.
   *
   * This is the whole point of the feed being "linked to the growth plan": without it the
   * link exists only inside a search query the owner never sees, and a plan-relevant story
   * looks exactly like a random one.
   */
  planFit: {
    moveN: number; moveTitle: string; line: string; matched: string[];
    /** "words" = the story is about the plan's subject; "prospect" = only the right shape. */
    via: "words" | "prospect";
  } | null;
};

type BizLike = {
  id: number;
  address?: string | null;
  vertical?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
};

/** "Redwood City, CA" out of a full street address, the sources want a place, not a street. */
export function cityFromAddress(address: string | null | undefined): string {
  const parts = String(address ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  // Drop the street line; keep town + region, drop a trailing country/postcode.
  // parse-only: address format, a postcode or country part dropped from the place line
  const tail = parts.slice(1).filter((p) => !/^\d{4,}$/.test(p) && !/^(usa|united states|uk)$/i.test(p));
  return tail.slice(0, 2).join(", ") || parts[0]!;
}

/**
 * Where the business actually is.
 *
 * ⚠️ `businesses` has NO latitude/longitude columns, so every coordinate-dependent thing
 * in this pipeline has been running on nulls: the neighbouring-town lookup never fired, and
 * `resolveEntity`'s proximity check silently degraded to a name match anywhere in the town.
 *
 * Rather than a schema change at this hour, the coordinates come from the business's own
 * Google listing, which `textSearchBusinesses` already caches for 24h, so this is one
 * billed call per business per day, and usually zero.
 *
 * Returns nulls when it can't be found: the feed then covers the owner's own town only,
 * which is a smaller feed rather than a broken one.
 */
async function businessCoords(biz: BizLike): Promise<{ lat: number | null; lng: number | null }> {
  const direct = { lat: num(biz.latitude), lng: num(biz.longitude) };
  if (direct.lat != null && direct.lng != null) return direct;

  const name = String((biz as any).name ?? "").trim();
  const address = String(biz.address ?? "").trim();
  if (!name && !address) return { lat: null, lng: null };
  try {
    const hits = await textSearchBusinesses([name, address].filter(Boolean).join(" "));
    const first = hits.find((h) => typeof h.lat === "number" && typeof h.lng === "number");
    return { lat: first?.lat ?? null, lng: first?.lng ?? null };
  } catch {
    return { lat: null, lng: null };
  }
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Pull, resolve, score and store. Returns how many survived.
 *
 * Resolution is the only part that costs money: every find is resolved, named ones first (over
 * RESOLUTIONS_WARN_AT is warned in the log), and `withResolvedEntity` itself reads a headline
 * for free and only calls Places when it found a name worth looking up.
 */
/**
 * One refresh per business at a time, concurrent callers JOIN it.
 *
 * ⚠️ The race this kills was on screen: opening the cockpit kicks off a background refresh,
 * and the owner pressing the refresh button during it started a SECOND one. The two ran the
 * same queries side by side, one finished empty-handed, and the owner was told "Nothing new
 * nearby just now" moments before the other filled the tile. Joining means every caller
 * gets the count from the one refresh that actually ran.
 */
const REFRESH_IN_FLIGHT = new Map<number, Promise<number>>();

export function refreshMarketFeed(biz: BizLike, now = Date.now()): Promise<number> {
  const running = REFRESH_IN_FLIGHT.get(biz.id);
  if (running) return running;
  const job = doRefreshMarketFeed(biz, now).finally(() => REFRESH_IN_FLIGHT.delete(biz.id));
  REFRESH_IN_FLIGHT.set(biz.id, job);
  return job;
}

async function doRefreshMarketFeed(biz: BizLike, now: number): Promise<number> {
  const city = cityFromAddress(biz.address);
  if (!city) return 0;

  const coords = await businessCoords(biz);

  // The strategy steers the search. "What's happening near me" is generic; the mission
  // says what the business is actually TRYING to do, so its words become a search angle -
  // a venue filling weekday daytimes starts seeing daytime happenings, not just openings.
  //
  // ⚠️ See ./marketAim for why this is no longer `subjectTokens` of the titles. That version
  // shipped "fill, empty, daytime, utilize, collaboration" as the live search aim on a real
  // mission: three goal-verbs, matching nothing any newsroom would print.
  const mission = await getActiveMission(biz.id);
  const aim = aimFromMission(mission);
  const aimKeywords = aim?.keywords ?? [];
  if (aimKeywords.length) console.log(`[MarketFeed] aiming at strategy: ${aimKeywords.join(", ")}`);

  const raw: MarketFind[] = await fetchAllSources({
    city,
    vertical: String(biz.vertical ?? "").trim(),
    eventRadiusMiles: OUTER_RADIUS_MILES.market_event,
    lat: coords.lat,
    lng: coords.lng,
    aimKeywords,
  });
  // The one source that doesn't wait for anyone to publish: our own Places sweep, diffed
  // against what this business has seen before. Silent on the first run by design.
  const neighbours = await findNewNeighbours(biz.id, city, String(biz.vertical ?? ""), now)
    .catch((e) => { console.error("[MarketFeed] places diff", e?.message); return []; });
  if (neighbours.length) console.log(`[MarketFeed] places diff: ${neighbours.length} new nearby`);
  raw.push(...neighbours);

  if (!raw.length) return 0;

  const pre = rankMarketFinds(raw, now);

  // ⚠️ Spend the resolution budget on finds that CAN resolve.
  //
  // The first version ranked by score and resolved the top 25. That looks sensible and is
  // useless: pre-resolution nothing has an entity, so the score is base + freshness minus a
  // flat unknown-distance penalty, near-identical for every news item, and blind to the
  // one thing that matters. On a real pull it resolved 25 arbitrary headlines and returned
  // ZERO actionable cards, while 13 findable businesses sat further down the list.
  //
  // Only a find whose source STATED a name can resolve (see withResolvedEntity), so those go
  // to the front. Same budget, spent where it can pay.
  const ctx: ResolveContext = { lat: coords.lat, lng: coords.lng, city };
  const namesFirst = pre
    .map((f, i) => ({
      f, i,
      named: !!f.entity?.name || !!f.nameHint?.trim(),
    }))
    .sort((a, b) => Number(b.named) - Number(a.named) || a.i - b.i);

  // Resolutions run in small parallel batches, not one at a time. Sequential, 25 lookups
  // at ~2s each was most of the minute the first check took. Five at once keeps the total
  // to a few seconds without hammering the Places API, and repeat lookups are cache hits
  // anyway.
  const resolvedByKey = new Map<string, MarketFind>();
  const toResolve = namesFirst;
  if (toResolve.length > RESOLUTIONS_WARN_AT) console.warn(`[marketFeed] ${toResolve.length} finds to look up on Places this refresh (over ${RESOLUTIONS_WARN_AT}); all are looked up`);
  const BATCH = 5;
  for (let i = 0; i < toResolve.length; i += BATCH) {
    const batch = toResolve.slice(i, i + BATCH);
    const results = await Promise.all(batch.map(({ f }) => withResolvedEntity(f, ctx)));
    batch.forEach(({ f }, j) => resolvedByKey.set(f.sourceKey, results[j]!));
  }
  const resolved: MarketFind[] = Array.from(resolvedByKey.values());

  // Score again, now that entities are known, resolution is what turns a find actionable,
  // and actionability is the single biggest term in the score.
  const ranked = rankMarketFinds(resolved, now);
  await upsertMarketOpportunities(biz.id, ranked, now);
  return ranked.length;
}

/**
 * Write the snapshot.
 *
 * Upsert on (businessId, sourceKey), the table's unique index. Re-deriving the same
 * real-world situation UPDATES its row, which is what lets a card keep its identity, its
 * position, and anything the owner has done to it across refreshes.
 *
 * ⚠️ Rows the owner has ACTED on are never touched. Overwriting a dismissed card would
 * resurrect it tomorrow, and overwriting an in-progress one would lose the link to the work.
 */
async function upsertMarketOpportunities(
  businessId: number,
  ranked: ScoredMarketFind[],
  now: number,
): Promise<void> {
  if (!ranked.length) return;
  const seenAt = new Date(now);
  // Through the opportunity's store (R3, 2.10 B): read and written by its contract, each change logged.
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { storeOf, rowsOf, factsOfColumns } = await import("./entities/store");
  const store = storeOf(OPPORTUNITY);

  // Undo a resolution that was never true.
  //
  // The growth loop's sweep used to mark every row it hadn't just derived as "done" with
  // outcome `no_longer_present`, and it didn't know market rows aren't its to sweep. Those
  // rows are now stuck: `state` belongs to the OWNER, so the put below deliberately
  // never touches it, and an account that ran the broken build would show an empty tile
  // forever.
  //
  // Re-deriving a find is proof it IS still present, so a `no_longer_present` resolution on
  // one we just found is stale by definition. Owner decisions, dismissed, in_progress,
  // acted on, are untouched: only this one machine-written outcome is reversed.
  const stale = await rowsOf<Opportunity>(OPPORTUNITY, businessId, {}, { where: [
    inList(opportunities.sourceKey, ranked.map((f) => f.sourceKey)),
    eq(opportunities.state, "done"),
    eq(opportunities.outcomeStatus, "no_longer_present"),
  ] });
  const reopened = ["resolvedAt", "outcomeStatus", "outcomeDetail", "outcomeTaskId", "outcomeGoalKey", "outcomeVia", "outcomeAction", "outcomeAt"];
  if (stale.length) await store.updateMany(businessId, stale.map((r) => ({ id: r.id, patch: { state: "available", ...Object.fromEntries(reopened.map((k) => [k, null])) }, clear: reopened })));

  for (const f of ranked) {
    const row = {
      type: f.kind,
      // What it was read from, typed (step 6, 10-19): the source, its link, the listing it names, how far, when.
      ...marketRefColumns(f),
      title: f.title.slice(0, 500),
      description: f.description ?? null,
      tool: f.actionable ? "co_marketing" : null,
      link: f.url ?? null,
      score: f.score,
      reason: f.reason,
    };
    // ⚠️ One bad row must not lose the sweep.
    //
    // This loop used to be bare awaits, so the FIRST row the database rejected threw out of
    // `doRefreshMarketFeed` entirely, every find after it was discarded, and because the
    // caller fires the refresh and forgets it, the only trace was one console line while
    // the tile quietly served a stale snapshot. (The rejection was real: `link` was
    // varchar(512) and Google News URLs are ~900 chars.) Now a row that won't store is
    // reported and skipped, and the other forty survive.
    try {
      const { facts, columns } = factsOfColumns(OPPORTUNITY as never, row, { sourceKey: f.sourceKey, scoredAt: seenAt, lastSeenAt: seenAt });
      // Only the derived fields. `state`, `taskId`, `actedAt` and `outcome` belong to the owner and survive every refresh.
      const w = await store.put(businessId, facts, { columns }, { over: [...Object.keys(facts).filter((k) => k !== "type")] });
      if (!w.ok) console.error(`[MarketFeed] could not store "${row.title.slice(0, 60)}": ${w.refused}`);
    } catch (e: any) {
      console.error(`[MarketFeed] could not store "${row.title.slice(0, 60)}": ${e?.message}`);
    }
  }
}

/**
 * Somewhere real to go, for a card whose own source link is unusable.
 *
 * ⚠️ THE TRUST RULE. Stripping a dead link left cards asserting things with nothing to
 * click, and the owner's objection was exactly right: *"if the link is not seen even i wont
 * believe it, how do u think a business owner will believe our app?"* An unverifiable claim
 * is worth less than no claim, because it teaches them to distrust the ones that ARE true.
 *
 * So a card never loses its way to be checked. When the article link is dead, walled or an
 * index page, it falls back to the thing we independently verified anyway: the Google
 * listing for the business the card names. That is the strongest evidence in the pipeline -
 * it's a real premises with an address, hours and reviews, and it is precisely what made
 * the card actionable in the first place.
 *
 * Uses the place_id form, which Google resolves to the exact listing rather than a search.
 */
export function placeLink(entity: { placeId?: string | null; name?: string | null } | null | undefined): string | null {
  const id = entity?.placeId?.trim();
  if (id) return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(id)}`;
  const name = entity?.name?.trim();
  return name ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}` : null;
}

/** A find's own values as the row's typed columns (step 6, 10-19: never one JSON value). Pure. */
function marketRefColumns(f: ScoredMarketFind) {
  return {
    refSource: f.source,
    refUrl: f.url ?? null,
    entityName: f.entity?.name ?? null,
    entityPlaceId: f.entity?.placeId ?? null,
    entityConsumerFacing: f.entity?.consumerFacing ?? null,
    distanceMiles: f.distanceMiles ?? null,
    startsAt: f.startsAt != null ? new Date(f.startsAt) : null,
    publishedAt: f.publishedAt != null ? new Date(f.publishedAt) : null,
    actionable: f.actionable,
    story: f.story ?? null,
  };
}

/** Rehydrate a stored row into the shape the scorer and the offer mapping expect, from its typed columns. */
function toScored(r: Opportunity): ScoredMarketFind {
  return {
    kind: r.type as ScoredMarketFind["kind"],
    // Where the find came from, as kept; a find kept with none is said so, never taken as a news search's (build-1031 Rule 4).
    source: (r.refSource ?? "not on file") as ScoredMarketFind["source"],
    title: r.title ?? "",
    description: r.description ?? null,
    distanceMiles: r.distanceMiles ?? null,
    startsAt: r.startsAt ? r.startsAt.getTime() : null,
    publishedAt: r.publishedAt ? r.publishedAt.getTime() : null,
    entity: r.entityName ? { name: r.entityName, placeId: r.entityPlaceId, consumerFacing: r.entityConsumerFacing } : null,
    url: r.refUrl ?? null,
    sourceKey: r.sourceKey,
    score: /* rule4-ok: a sort key only, never said or stored */ r.score ?? 0,
    reason: r.reason ?? "",
    actionable: !!r.actionable,
    story: marketStory(r.story),
  };
}

/**
 * Read the stored snapshot, cheap, no network, no spend.
 *
 * Ordered by stored score, then sourceKey. That second term is not decoration: without a
 * total order the database is free to return equal-scoring rows in any order, and the
 * owner would see the list reshuffle between page loads for no reason at all, the exact
 * failure the whole deterministic scorer exists to prevent.
 */
export async function getMarketFeed(
  businessId: number,
  opts: { topN?: number; all?: boolean } = {},
): Promise<{
  actionable: MarketCard[];
  alsoWorthKnowing: MarketCard[];
  /** How many there are in all of each (bug 5): the tile shows the top five and four and says how many more. */
  actionableTotal: number;
  alsoTotal: number;
  checkedAt: Date | null;
  /** The plan the feed is currently aimed at, for the tile's subheading. */
  aimedAt: string | null;
}> {
  // The market finds, read through the opportunity contract; highest score first, then by their key (a total order).
  const rows = (await rowsOf<Opportunity>(OPPORTUNITY, businessId, { type: [...MARKET_TYPES] }))
    .sort((a, b) => b.score - a.score || (a.sourceKey < b.sourceKey ? -1 : a.sourceKey > b.sourceKey ? 1 : 0));

  // Read-time hygiene, three rules (no headline word list: rule 14, 10-16), all deterministic:
  //
  //   dismissed/done     , the owner's (or an action's) decision, always honoured.
  //   isExpired          , the WORLD moved on: the event started, the news aged out.
  //                         Without this a snapshot row lingers on screen for weeks.
  //   unseen for 3 days  , three clean refreshes no longer derive it, so the story is
  //                         gone from every source. Holding it longer shows the owner a
  //                         feed no source still supports.
  const now = Date.now();
  const staleBefore = now - 3 * REFRESH_TTL_MS;
  // ⚠️ A machine's "no longer present" is not honoured; the owner's dismissal is.
  //
  // The Railway deployment runs OLD growth-loop code against this same database, and its
  // sweep marks every market row "done · no_longer_present" on each tick, the tile
  // emptied minutes after every refresh, and no local fix can reach that process. That
  // exact stamp is machine-written and distinguishable from every owner decision
  // (dismissed) and every real completion (outcome.status "completed"), so the read simply
  // refuses to honour it. Remove this once the deployment carries the sweep exemption.
  const wronglySwept = (r: Opportunity) =>
    r.state === "done" && r.outcomeStatus === "no_longer_present";
  const live = rows.filter((r) =>
    r.state !== "dismissed" && (r.state !== "done" || wronglySwept(r))
    && (!r.lastSeenAt || new Date(r.lastSeenAt).getTime() > staleBefore));
  const scored = live.map(toScored).filter((f) => !isExpired(f, now));

  // ⚠️ The plan is applied HERE, at read time, not baked into the stored score.
  //
  // Storing it would mean an owner who changes their strategy keeps seeing a feed aimed at
  // the old one until the next daily refresh, and "I changed my plan and nothing moved" is
  // exactly the disconnect this feature exists to close. Re-reading with the SAME mission
  // still gives the same order, so the no-reshuffling promise holds: the panel changes
  // because the plan changed, which is the world changing.
  const aim = aimFromMission(await getActiveMission(businessId));
  const fits = new Map<string, PlanFit>();
  for (const f of scored) {
    const fit = planFit(
      { ...f, kind: f.kind, actionable: f.actionable, consumerFacing: f.entity?.consumerFacing },
      aim,
    );
    if (fit) {
      fits.set(f.sourceKey, fit);
      f.score = Math.min(100, f.score + fit.boost);
    }
  }
  // Re-sort on the boosted scores, keeping the same total order as the scorer so equal
  // scores can never swap between loads.
  scored.sort((a, b) => b.score - a.score || a.sourceKey.localeCompare(b.sourceKey));
  // `all` (the tile's "N more" tap): every card, in the same order.
  const split = splitByActionability(scored, opts.all ? Number.POSITIVE_INFINITY : opts.topN ?? 5);
  const actionableTotal = scored.filter((f) => f.actionable).length;
  const alsoShown = opts.all ? split.alsoWorthKnowing : split.alsoWorthKnowing.slice(0, 4);

  const card = (f: ScoredMarketFind, r: any): MarketCard => {
    const fit = fits.get(f.sourceKey) ?? null;
    return {
      id: r?.id ?? 0,
      kind: f.kind,
      title: f.title,
      // ⚠️ A live-search find's description IS its reason, `whyItMatters` either uses it
      // verbatim or, when the engine rambled past the limit, deliberately replaces it with
      // a shorter complete sentence. Sending it as well put BOTH on the card, and the
      // rejected one (the truncated one) rendered underneath as a second paragraph ending
      // in "…". One card, one explanation.
      description: LIVE_SEARCH_SOURCES.has(f.source) ? null : f.description ?? null,
      score: f.score,
      reason: f.reason ?? null,
      // Never nothing: the article if it's usable, otherwise the verified Google listing.
      url: f.url ?? placeLink(f.entity),
      /** Which of the two the owner is about to open, so the label can be honest. */
      linkKind: (f.url ? "source" : placeLink(f.entity) ? "place" : null) as "source" | "place" | null,
      entityName: f.entity?.name ?? null,
      actionable: f.actionable,
      distanceMiles: f.distanceMiles ?? null,
      whenMs: f.kind === "market_event" ? f.startsAt ?? null : f.publishedAt ?? null,
      source: f.source,
      why: whyItMatters(f, fit),
      placeId: f.entity?.placeId?.trim() || null,
      offers: offersFor(f),
      planFit: fit
        ? {
            moveN: fit.moveN, moveTitle: fit.moveTitle,
            line: planFitLine(fit), matched: fit.matched, via: fit.via,
          }
        : null,
    };
  };

  const byKey = new Map(live.map((r: any) => [r.sourceKey, r]));
  const checkedAt = live.reduce<Date | null>((acc: Date | null, r: any) => {
    const t = r.lastSeenAt ? new Date(r.lastSeenAt) : null;
    return t && (!acc || t > acc) ? t : acc;
  }, null);

  return {
    actionable: split.actionable.map((f) => card(f, byKey.get(f.sourceKey))),
    alsoWorthKnowing: alsoShown.map((f) => card(f, byKey.get(f.sourceKey))),
    actionableTotal,
    alsoTotal: split.alsoWorthKnowing.length,
    checkedAt,
    aimedAt: aim?.missionTitle || null,
  };
}

/** True when the snapshot is old enough to be worth re-pulling. */
export function needsRefresh(checkedAt: Date | null, now = Date.now()): boolean {
  return !checkedAt || now - checkedAt.getTime() > REFRESH_TTL_MS;
}

/**
 * Hide a card for good.
 *
 * Marks the row rather than deleting it, so tomorrow's refresh re-derives the same
 * `sourceKey`, hits the existing row, and leaves it dismissed. Deleting would resurrect it
 * every single day, the owner would dismiss the same card forever.
 *
 * Scoped by businessId as well as id: never let one account touch another's row.
 */
export async function dismissMarketCard(businessId: number, id: number): Promise<boolean> {
  // Through the opportunity's store (R3, 2.10 B): its own business's row only, the change logged.
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { storeOf } = await import("./entities/store");
  const w = await storeOf(OPPORTUNITY).update(businessId, id, { state: "dismissed", resolvedAt: new Date().toISOString() });
  return w.ok || ("missing" in w && !!w.missing);
}
