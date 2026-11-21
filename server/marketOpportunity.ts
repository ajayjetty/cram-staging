/**
 * Ranking what's happening near the business, deterministically.
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE
 *
 *   The panel may only change because the world changed, never because we recomputed.
 *
 * That came out of a real failure: the same five opportunities were ranked twice, by hand,
 * and a genuinely useful one (a nearby venue with a real listing and a real contact)
 * vanished the second time. Nothing about the world had changed, the ranking rule had.
 *
 * An owner who sees a partner on Monday and not on Tuesday stops trusting the panel
 * entirely, and they're right to: it isn't wrong data, it's an unstable instrument. Same
 * failure as a GEO score that reads 75 then 95 on an unchanged business.
 *
 * So there is NO MODEL in this file. No `invokeLLM`, no network, no clock reads, `now` is
 * passed in. Every score is arithmetic over stored fields, which means the same inputs
 * produce the same order forever, and every number below can be argued with in review
 * instead of being a black box.
 *
 * Scores share the 0-100 space with `heuristicScore` in ./growthBrain, because market finds
 * land in the same `opportunities` table and get ranked alongside "reply to this review".
 *
 * SCOPE: scoring and dedupe only. Entity resolution happens upstream and arrives here as
 * `find.entity`, this file never decides whether a business is reachable, it only prices
 * the fact that it is.
 */
import { clampScore } from "./growthBrain";

/** What kind of thing we found. Drives base score, distance decay and timeliness. */
export type MarketKind =
  /** A dated, ticketed or organised event, someone runs it and can be contacted. */
  | "market_event"
  /** A specific local business, usually newly opened or newly relevant. */
  | "market_business"
  /** Everything else worth knowing: trade news, civic, development. Rarely actionable. */
  | "market_news";

/**
 * Where a find came from.
 *
 * `perplexity`, `chatgpt` and `google_ai` are the three live-search engines, all asked the
 * same question (see marketSources.marketQuestion) so their answers overlap and dedupe.
 * `places` is the diff of our own Google Places sweep, a business nobody wrote about.
 */
export type MarketSource =
  | "eventbrite" | "google_news" | "gdelt"
  | "perplexity" | "chatgpt" | "google_ai"
  | "places";

/**
 * A resolved, contactable entity, THE gate for whether a card gets buttons.
 *
 * Present means we matched the thing to a real listing and can act: draft an intro, pitch
 * the space, save it as a lead. Absent means the honest presentation is a plain line under
 * "also worth knowing", because a button we can't honour is worse than no button.
 *
 * A touring band playing 200 yards away is the canonical absent case: wonderful signal,
 * no contact path, no button.
 */
export type MarketEntity = {
  name: string;
  /** Google Places id, when we resolved one. Also the stable dedupe identity. */
  placeId?: string | null;
  /**
   * Whether the public walks in and buys something, from Google's own types.
   * true = verified consumer-facing · false = verified not · null/absent = unknown.
   * Unknown is deliberately unpenalised, thin tagging is Google's fault, not the shop's.
   */
  consumerFacing?: boolean | null;
};

/** The story kinds a live-search model may give a find. */
export const MARKET_STORIES = ["opening", "closing", "moving", "expanding", "event", "other"] as const;
export type MarketStory = (typeof MARKET_STORIES)[number];

/** A model's `story` field held to its shape: one of MARKET_STORIES, or null. */
export function marketStory(v: unknown): MarketStory | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  // parse-only: checking a typed enum (MARKET_STORIES)
  return (MARKET_STORIES as readonly string[]).includes(s) ? (s as MarketStory) : null;
}

export type MarketFind = {
  kind: MarketKind;
  source: MarketSource;
  title: string;
  description?: string | null;
  /** Straight-line miles from the business. Absent = unknown, treated as far. */
  distanceMiles?: number | null;
  /** When the event starts, epoch ms. Events only. */
  startsAt?: number | null;
  /** When the item was published, epoch ms. News and business finds. */
  publishedAt?: number | null;
  entity?: MarketEntity | null;
  url?: string | null;
  /**
   * A business name the SOURCE supplied, to be looked up, not a resolved entity.
   *
   * Live-search sources return the organisation as a structured field. Putting it here
   * rather than in `entity` keeps the rule intact: only a real Places listing may make a
   * card actionable, so a name we haven't verified never earns a button.
   */
  nameHint?: string | null;
  /**
   * What happened, as the live-search model that wrote the find said it (its `story` field).
   * Absent when no model read the item (a Google News headline): the card then says nothing
   * about the story rather than guessing it from title words.
   */
  story?: MarketStory | null;
  /**
   * The URL the source gave us, kept even when `url` was rejected.
   *
   * A redirect wrapper is worthless as a link but still resolvable while it lives, so the
   * fetcher needs the original to cash in. Never rendered.
   */
  rawUrl?: string | null;
};

// ─── The constants, all in one place so the ranking can be argued with ───────────────

/**
 * Base by kind. A judgement about the business, not a technical constant: a dated event
 * someone is organising is a bigger opening than a café that opened, which is a bigger
 * opening than a trade-press story with nobody to call.
 */
export const KIND_BASE: Record<MarketKind, number> = {
  market_event: 58,
  market_business: 52,
  market_news: 34,
};

/**
 * Resolving to a real listing is worth more than any other single factor.
 *
 * Deliberately large: an actionable find at 4 miles should outrank an unactionable one
 * next door, because the owner can only DO something about the first. This is the scoring
 * expression of "just knowing them is not enough".
 */
export const ENTITY_BONUS = 18;

/**
 * Fit, from the resolved listing's own classification.
 *
 * A local business's useful neighbours are consumer-facing. A B2B headquarters resolves
 * as cleanly as a bar does, so contactability alone let adtech outrank the bar. Verified
 * consumer-facing earns a bonus; verified not (an office) is penalised; UNKNOWN is left
 * alone, this must never punish a real shop for a thin Google listing.
 */
export const CONSUMER_BONUS = 8;
export const NOT_CONSUMER_PENALTY = 14;

/**
 * Distance penalty per mile, and its cap, per kind.
 *
 * ⚠️ Two different decay rates, on purpose, and NOT two hard radius cutoffs.
 *
 * People travel for events and don't travel to be near a new café, someone will drive
 * twenty minutes to a networking night, while a café twelve miles away is not a partner at
 * any distance. So businesses decay steeply and events gently.
 *
 * A hard cutoff was the alternative and it's worse: at a 3-mile boundary, a business at
 * 3.1 miles vanishes while one at 2.9 ranks, and that arbitrary cliff is exactly the
 * instability this file exists to prevent. Decay degrades smoothly instead.
 *
 * The outer caps below exist only to BOUND THE QUERY, not to rank.
 */
export const DISTANCE_DECAY: Record<MarketKind, { perMile: number; max: number }> = {
  market_event: { perMile: 1.2, max: 18 },
  market_business: { perMile: 6, max: 30 },
  market_news: { perMile: 4, max: 24 },
};

/** How far out each kind is even worth fetching. Query bounds, see DISTANCE_DECAY. */
export const OUTER_RADIUS_MILES: Record<MarketKind, number> = {
  market_event: 15,
  market_business: 5,
  market_news: 5,
};

/** An unknown distance is treated as this far, never as nearby. */
export const UNKNOWN_DISTANCE_MILES = 12;

/**
 * Perplexity costs money per call and returns prose rather than structured rows, so its
 * finds usually can't be entity-resolved and shouldn't lead the list.
 *
 * A penalty rather than a reserved slot at the bottom: reserving slots GUARANTEES we show
 * something even when nothing good is there, which is how filler gets in. Weighted down,
 * a genuinely strong Perplexity find can still beat a weak free one, and when there are
 * none the list is simply shorter.
 */
export const SOURCE_PENALTY: Record<MarketSource, number> = {
  eventbrite: 0,
  google_news: 0,
  gdelt: 0,
  // ⚠️ Was 12, when Perplexity returned unstructured prose that rarely named a resolvable
  // business. It now answers a structured question and every item it returns is dated and
  // carries a source URL, and on live data these were the most useful finds in the whole
  // feed: a 52,000 sq ft office lease two streets away, a competitor promoting lounge
  // memberships. Those are the corporate-membership and cross-promotion prospects a local
  // newsroom never writes about. Penalising the best source for being the best source is
  // backwards.
  perplexity: 0,
  chatgpt: 0,
  google_ai: 0,
  places: 0,
};

/** Timeliness ceilings. Both taper to zero rather than cutting off. */
export const IMMINENCE_MAX = 12;
/** Raised from 10: recency has to be able to outweigh a mediocre entity match. */
export const FRESHNESS_MAX = 20;

const DAY_MS = 86_400_000;

// ─── Scoring ─────────────────────────────────────────────────────────────────────────

/** Miles → penalty for this kind, clamped at the kind's max. */
export function distancePenalty(kind: MarketKind, miles: number | null | undefined): number {
  const d = DISTANCE_DECAY[kind];
  const m = typeof miles === "number" && Number.isFinite(miles) && miles >= 0
    ? miles
    : UNKNOWN_DISTANCE_MILES;
  return Math.min(d.max, Math.round(m * d.perMile));
}

/**
 * How soon an event is. Sooner scores higher; already-started scores nothing.
 *
 * A past event isn't merely worth less, it's worth zero, but scoring it zero rather than
 * dropping it here is deliberate: filtering is the caller's job, and a scorer that silently
 * removes rows is a scorer you can't test.
 */
export function imminenceBonus(startsAt: number | null | undefined, now: number): number {
  if (typeof startsAt !== "number" || !Number.isFinite(startsAt)) return 0;
  const days = (startsAt - now) / DAY_MS;
  if (days < 0) return 0;
  return Math.max(0, IMMINENCE_MAX - Math.floor(days / 3));
}

/**
 * How fresh a news or business find is.
 *
 * ⚠️ Steep on purpose, and it decays over a WEEK, not a month. The old curve lost one point
 * per three days from a ceiling of 10, so a story from six weeks ago sat only 10 points
 * below one from this morning, less than the entity bonus. The tile therefore led with
 * June stories in August and read as a stale page, which is the fastest way for an owner to
 * stop opening it. Something that happened this week is worth far more than something that
 * happened in June, and the score should say so loudly.
 */
export function freshnessBonus(publishedAt: number | null | undefined, now: number): number {
  if (typeof publishedAt !== "number" || !Number.isFinite(publishedAt)) return 0;
  const days = (now - publishedAt) / DAY_MS;
  if (days < 0) return FRESHNESS_MAX;
  if (days <= 2) return FRESHNESS_MAX;              // today / yesterday, as good as it gets
  if (days <= 7) return Math.round(FRESHNESS_MAX * 0.7);
  if (days <= 14) return Math.round(FRESHNESS_MAX * 0.4);
  if (days <= 28) return Math.round(FRESHNESS_MAX * 0.15);
  return 0;                                          // over a month: ranks on merit alone
}

/** True when this find has someone we can actually reach, the buttons-or-not gate. */
export function isActionable(find: MarketFind): boolean {
  return !!find.entity?.name?.trim();
}

/**
 * How old a news item may be before it stops being news.
 *
 * ⚠️ There was NO cutoff, only decay, `freshnessBonus` tapers to zero after a month and
 * then stops mattering. A story from LAST NOVEMBER therefore scored base + entity + 0 = 70
 * and led the tile, presented as something to act on today. The owner saw "DeVine Wine &
 * Beer to Debut" and "4 Nov" with no year, which reads as next week.
 *
 * Decay ranks; only a cutoff excludes. Eight weeks is generous for "a business opened near
 * you", past that, introducing yourself over the news is odd rather than timely.
 */
export const MAX_NEWS_AGE_DAYS = 56;

/**
 * True when this find has aged out and should no longer be offered.
 *
 * An event that has already started, or a news item older than MAX_NEWS_AGE_DAYS.
 */
export function isExpired(find: MarketFind, now: number): boolean {
  if (find.kind === "market_event") {
    return typeof find.startsAt === "number" && find.startsAt < now;
  }
  if (typeof find.publishedAt !== "number" || !Number.isFinite(find.publishedAt)) return false;
  return (now - find.publishedAt) / DAY_MS > MAX_NEWS_AGE_DAYS;
}

/**
 * The score, 0-100. Pure: same find and same `now` give the same number, always.
 *
 * `now` is a parameter rather than a `Date.now()` call so a test can pin it, and so two
 * finds in one ranking pass are never scored against slightly different clocks.
 */
export function marketScore(find: MarketFind, now: number): number {
  const base = KIND_BASE[find.kind] ?? KIND_BASE.market_news;
  const entity = isActionable(find) ? ENTITY_BONUS : 0;
  const fit = !isActionable(find) ? 0
    : find.entity?.consumerFacing === true ? CONSUMER_BONUS
    : find.entity?.consumerFacing === false ? -NOT_CONSUMER_PENALTY
    : 0;
  const timeliness = find.kind === "market_event"
    ? imminenceBonus(find.startsAt, now)
    : freshnessBonus(find.publishedAt, now);
  return clampScore(
    base + entity + fit + timeliness
      - distancePenalty(find.kind, find.distanceMiles)
      - (SOURCE_PENALTY[find.source] ?? 0),
  );
}

/** One short line saying why it ranked where it did. Shown to the owner, so plain words. */
export function scoreReason(find: MarketFind, now: number): string {
  const bits: string[] = [];
  if (isActionable(find)) bits.push(`we can reach ${find.entity!.name}`);
  else bits.push("no one to contact");
  if (typeof find.distanceMiles === "number" && Number.isFinite(find.distanceMiles)) {
    // Rounding 1.4 gives 1, and "1 miles away" is the kind of small wrongness that makes a
    // product feel unfinished, so the singular is handled rather than assumed away.
    const mi = Math.round(find.distanceMiles);
    bits.push(find.distanceMiles < 1 ? "under a mile away" : `${mi} mile${mi === 1 ? "" : "s"} away`);
  }
  if (find.kind === "market_event" && typeof find.startsAt === "number") {
    const days = Math.round((find.startsAt - now) / DAY_MS);
    bits.push(days <= 0 ? "already happened" : days === 1 ? "tomorrow" : `in ${days} days`);
  }
  return bits.join(", ");
}

// ─── Identity and dedupe ─────────────────────────────────────────────────────────────

/** Lowercase, strip punctuation, collapse whitespace. The basis of title matching. */
function normalizeTitle(s: string): string {
  return (s ?? "")
    .toLowerCase()
    // parse-only: punctuation folded for an exact dedupe key
    .replace(/['’]/g, "")
    // parse-only: case and punctuation folded for an exact comparison or a slug; no word read for meaning
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    // parse-only: whitespace and character cleanup for display
    .replace(/\s+/g, " ");
}

/**
 * The stable identity of a find, matching `opportunities.sourceKey`.
 *
 * Prefers the resolved `placeId`: two outlets wording the same café opening differently
 * still resolve to one listing, and that's the only join we can fully trust. Falls back to
 * a normalised title, which catches straight reprints but not rewrites, accepted, because
 * the alternative (fuzzy-matching prose) is exactly the kind of unstable judgement that
 * makes the panel reshuffle.
 *
 * Deliberately does NOT include the source: the same real-world thing found by Eventbrite
 * and by Perplexity is ONE opportunity, and keying by source would show it twice.
 */
export function marketSourceKey(find: MarketFind): string {
  const placeId = find.entity?.placeId?.trim();
  if (placeId) return `${find.kind}:place:${placeId}`;
  return `${find.kind}:t:${normalizeTitle(find.title).slice(0, 120)}`;
}

export type ScoredMarketFind = MarketFind & {
  sourceKey: string;
  score: number;
  reason: string;
  actionable: boolean;
};

/**
 * Score, dedupe and order a batch of finds.
 *
 * Expired events are dropped. Duplicates collapse to the highest-scoring copy, which also
 * means a find that Eventbrite resolved to a listing beats the same find from Perplexity
 * that didn't, the better-sourced version of a thing wins, not the first one seen.
 *
 * The final sort is fully determined: score, then soonest/freshest, then sourceKey as the
 * tiebreak. That last one isn't decoration, without a total order, two finds on the same
 * score can swap places between runs, and the owner sees a list that shuffles for no
 * reason. Every comparison here reads from the find itself, never from array position.
 */
export function rankMarketFinds(finds: MarketFind[], now: number): ScoredMarketFind[] {
  const best = new Map<string, ScoredMarketFind>();

  for (const find of finds) {
    if (isExpired(find, now)) continue;
    const sourceKey = marketSourceKey(find);
    const scored: ScoredMarketFind = {
      ...find,
      sourceKey,
      score: marketScore(find, now),
      reason: scoreReason(find, now),
      actionable: isActionable(find),
    };
    const existing = best.get(sourceKey);
    // Strictly greater, so an equal-scoring duplicate never displaces the one already held
    //, otherwise the winner would depend on input order, which callers don't control.
    if (!existing || scored.score > existing.score) best.set(sourceKey, scored);
  }

  const when = (f: ScoredMarketFind): number =>
    f.kind === "market_event" ? (f.startsAt ?? Number.MAX_SAFE_INTEGER) : -(/* rule4-ok: a sort key only, never said or stored */ f.publishedAt ?? 0);

  // Array.from, not spread, this project's tsconfig target rejects iterating a Map
  // iterator with `[...]`.
  return Array.from(best.values()).sort((a, b) =>
    b.score - a.score
    || when(a) - when(b)
    || a.sourceKey.localeCompare(b.sourceKey));
}

/**
 * Split a ranked list into what the owner can act on and what they can only know.
 *
 * The actionable ones get cards with buttons; the rest become plain lines under "also
 * worth knowing". Keeping the split here rather than in the component means the rule is
 * testable and can't drift between surfaces.
 */
export function splitByActionability(ranked: ScoredMarketFind[], topN = 5): {
  actionable: ScoredMarketFind[];
  alsoWorthKnowing: ScoredMarketFind[];
} {
  return {
    actionable: ranked.filter((f) => f.actionable).slice(0, topN),
    alsoWorthKnowing: ranked.filter((f) => !f.actionable),
  };
}
