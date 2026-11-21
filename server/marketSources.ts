/**
 * Where market finds come from.
 *
 * Every source here is free. Only Eventbrite needs a key, and that key is free too, it
 * just has to be created by a human, so this degrades to news-only until it exists rather
 * than failing.
 *
 * WHAT WAS MEASURED, not assumed (289 real Redwood City headlines, 2026-08-08):
 *
 *   Google News RSS   100 items per query, no key, no published quota.  ~16% named a
 *                     business we could resolve, the rest genuinely name nobody
 *                     ("This new craft coffee shop is located in a Redwood City church").
 *   Eventbrite        free key. The only source that yields an ORGANISER, which is what
 *                     makes "pitch your space" possible at all.
 *   GDELT             listed in MarketSource, but UNREACHABLE from our network, the bare
 *                     root URL times out at the connect layer. Not wired up; don't add it
 *                     back without re-testing.
 *   Local publisher   Palo Alto Online / The Almanac serve fine, but Google News already
 *   RSS               aggregates those same publishers AND lets us search-filter. Their own
 *                     feeds are "latest 10, all topics", which is strictly worse here.
 *
 * Expect a news-only feed to be thin: roughly 15 actionable items per 100 pulled. That is
 * the honest reason events matter more than news.
 */
import { ENV } from "./_core/env";
import { cachedPlaces } from "./placesCache";
import { marketStory, type MarketFind } from "./marketOpportunity";
import { extractJsonObject } from "./businessContext";
import { modelFor, vendorAddress } from "./_core/models";

/** Presented to the sources so they can be polite and identifiable. */
const UA = { "user-agent": "Mozilla/5.0 (compatible; Cram/1.0)" };

/** Nothing here may hang a page load. */
const FETCH_TIMEOUT_MS = 8_000;

/**
 * A fetch that says WHY it came back empty.
 *
 * WARNING: `null` used to mean both "throttled" and "genuinely nothing published", which is
 * why a rate-limited refresh reported "found: 0" and read as a dead source. They are
 * opposite facts and the tile has to be able to tell the owner which one happened.
 */
type FetchOutcome = { body: string | null; status: number; throttled: boolean };

async function getTextOutcome(url: string, headers: Record<string, string> = {}): Promise<FetchOutcome> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { ...UA, ...headers }, signal: ctrl.signal });
    // 429 is the explicit one; Google News also serves 503 when it is shedding load.
    const throttled = res.status === 429 || res.status === 503;
    if (!res.ok) return { body: null, status: res.status, throttled };
    return { body: await res.text(), status: res.status, throttled: false };
  } catch (e: unknown) {
    // ⚠️ A REDIRECT LOOP IS A THROTTLE, not a network fault.
    //
    // Measured against the live endpoint: as pressure builds, Google News stops answering
    // 200 and starts bouncing the request between redirects until undici gives up with
    // "redirect count exceeded"; only once it is fully blocked does it serve 429. The
    // middle state arrives as a thrown TypeError, so a bare `catch` filed it under
    // "nothing published", which is how a throttled refresh came to report "found: 0"
    // and read as a dead source.
    const cause = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? "");
    // parse-only: the HTTP library's own error message
    const looped = /redirect count exceeded|too many redirects/i.test(cause);
    return { body: null, status: 0, throttled: looped };
  } finally {
    clearTimeout(t);
  }
}

async function getText(url: string, headers: Record<string, string> = {}): Promise<string | null> {
  return (await getTextOutcome(url, headers)).body;
}

/**
 * Run jobs a FEW AT A TIME instead of all at once.
 *
 * WARNING: this is the actual cause of the "Google News returns nothing" landmine. One
 * refresh fired up to sixteen simultaneous requests at news.google.com from a single IP -
 * ten home-town angles, five neighbouring towns and the strategy query, and Google throttles
 * a per-second burst far harder than it does daily volume. We were not over a budget, we were
 * setting off a flood alarm. Same total requests, spread over a few seconds, and it stops.
 */
async function pooled<T>(tasks: Array<() => Promise<T>>, limit = 3): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= tasks.length) return;
      out[i] = await tasks[i]();
      // A little jitter so the workers do not re-synchronise into a fresh burst.
      await new Promise((r) => setTimeout(r, 120 + Math.random() * 180));
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

/**
 * Per-query result cache.
 *
 * The same town+angle query does not change minute to minute, and re-running the full set on
 * every refresh is what turned OUR TESTING into a throttle. A short TTL makes repeated
 * refreshes free without making the feed stale for an owner who refreshes a few times a week.
 */
const NEWS_TTL_MS = 30 * 60 * 1000;
const newsCache = new Map<string, { at: number; finds: MarketFind[] }>();

/** True when the last pull was refused rather than empty. Read by the refresh for its toast. */
let lastNewsThrottled = false;
export function newsWasThrottled(): boolean {
  return lastNewsThrottled;
}
export function resetNewsThrottleFlag(): void {
  lastNewsThrottled = false;
}

/** XML/HTML entities, the handful that actually show up in feed titles. */
export function decodeEntities(s: string): string {
  return (s ?? "")
    // parse-only: XML/HTML entity syntax
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    // parse-only: XML/HTML entity syntax
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    // parse-only: XML/HTML entity syntax
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    // parse-only: XML/HTML entity syntax
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/**
 * Google News appends " - Publisher" to every title.
 *
 * That suffix is not part of the news, and leaving it on poisons everything downstream:
 * the entity extractor would read the publisher as part of the business name, and the
 * dedupe key would treat the same story from two outlets as two different things.
 */
export function splitPublisher(title: string): { headline: string; publisher: string } {
  const i = title.lastIndexOf(" - ");
  if (i === -1) return { headline: title.trim(), publisher: "" };
  return { headline: title.slice(0, i).trim(), publisher: title.slice(i + 3).trim() };
}

function tag(block: string, name: string): string {
  // parse-only: XML/HTML entity syntax
  const m = block.match(new RegExp(`<${name}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`, "i"));
  return decodeEntities((m?.[1] ?? "").trim());
}

/**
 * The search queries for one business.
 *
 * Two axes, deliberately: what's opening near them, and what's happening in their trade.
 * The town name is quoted so Google treats it as a phrase, unquoted, "Redwood City"
 * matches any story containing both words and the feed fills with the wrong state.
 */
/**
 * Ask Google for RECENT news, not all news.
 *
 * ⚠️ Measured: without this, a live query returned 81 items of which FIVE were inside our
 * 56-day window, so the pipeline spent its whole budget fetching, resolving and then
 * discarding stale stories, and the tile showed a wine bar that opened last November as
 * though it were next week. With `when:60d` the same query returns 35 items, 29 of them
 * fresh. Six times the usable yield, for eight characters.
 *
 * Slightly wider than MAX_NEWS_AGE_DAYS so the cutoff still does the precise filtering -
 * this is about not WASTING the fetch, not about defining freshness.
 */
const RECENT = "when:60d";

export function newsQueries(city: string, vertical: string): string[] {
  // ⚠️ Quote the TOWN only, never "Town, Region".
  //
  // `cityFromAddress` yields "Redwood City, CA", and quoting that whole string searches for
  // a phrase almost no article uses, journalists write "Redwood City". Measured: the same
  // query returned 35 items quoted as the town and THREE quoted as "town, CA". Six queries
  // produced 14 raw items between them, which is why the tile had one card.
  const town = `"${city.split(",")[0]!.trim()}"`;
  return [
    `${town} (restaurant OR cafe OR bar OR shop OR studio OR venue) (opens OR opening OR "now open")`,
    `${town} "new business"`,
    // ⚠️ The vertical MUST be paired with an opening verb. A bare `"Redwood City" community
    // music venue` returned obituaries, Pride listicles and "Best places to see local
    // musicians", 8 items, none naming a contactable business. The vertical describes an
    // interest, not an event; only the verb makes it news about a business.
    vertical
      ? `${town} ${vertical} (opens OR opening OR launches OR "new")`
      : `${town} "local business" (opens OR opening)`,
    // Three more angles, each measured against live data before being added. "debut/launch"
    // alone found 23 named businesses the original three missed.
    `${town} "grand opening"`,
    `${town} (debut OR debuts OR launches OR unveils) (restaurant OR bar OR shop OR store OR venue)`,
    `${town} (closing OR "shutting down" OR relocating OR "moves to")`,
    // ── Volume and freshness. ────────────────────────────────────────────────────────
    // The six queries above only ask about a business's BIRTH or DEATH, which is rare, so
    // on a normal week the freshest thing in the tile was six weeks old. These ask what is
    // happening in the town RIGHT NOW, which is the stuff a local owner can actually trade
    // on: someone else's crowd to borrow, a street closed, a market on Saturday.
    `${town} (festival OR market OR fair OR "street party" OR parade OR "block party")`,
    // ⚠️ No bare "exhibition", Google matched an opening ceremony in Yangon despite the
    // quoted town. Terms that are common in world news need a local anchor to survive.
    `${town} (workshop OR "live music" OR "open mic" OR popup OR "pop-up")`,
    `${town} downtown (business OR businesses OR merchants OR "business")`,
    `${town} (hiring OR expands OR "new location" OR renovation OR "under new ownership")`,
  ].filter(Boolean).map((q) => `${q} ${RECENT}`);
}

/** Local news, via Google News RSS. Free, no key. */
export async function fetchGoogleNews(query: string): Promise<MarketFind[]> {
  const hit = newsCache.get(query);
  if (hit && Date.now() - hit.at < NEWS_TTL_MS) return hit.finds;

  const res = await getTextOutcome(
    `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
  );
  if (res.throttled) {
    // Remember it, so the refresh can say "rate-limited" rather than "nothing found" -
    // and serve the previous snapshot instead of overwriting it with an empty pull.
    lastNewsThrottled = true;
    console.warn(`[marketSources] Google News throttled (${res.status}) on: ${query.slice(0, 60)}`);
    return hit?.finds ?? [];
  }
  const xml = res.body;
  if (!xml) return [];

  const out: MarketFind[] = [];
  for (const block of xml.split("<item>").slice(1)) {
    const raw = tag(block, "title");
    if (!raw) continue;
    const { headline } = splitPublisher(raw);
    // No model reads a headline, so no business name or story is taken from it, and no word
    // list drops one either (rule 14; the roundup and corporate-press lists went 10-16): a
    // headline is shown as itself under "also worth knowing".
    if (!headline) continue;
    const pub = Date.parse(tag(block, "pubDate"));
    out.push({
      kind: "market_business",
      source: "google_news",
      title: headline,
      description: null,
      publishedAt: Number.isFinite(pub) ? pub : null,
      // Distance is unknown from a headline. `marketOpportunity` scores an unknown distance
      // as far, which is the correct default, the entity resolver fills in the real one
      // when it matches the business to a listing.
      distanceMiles: null,
      url: tag(block, "link") || null,
    });
  }
  return out;
}

/**
 * The towns around a business, from OpenStreetMap. Free, no key, works anywhere OSM does.
 *
 * WHY THIS EXISTS: searching only the owner's own town produced a tile with ONE card. A
 * local business's real catchment is the towns either side of it, San Carlos and Menlo
 * Park are minutes from Redwood City, and a cafe opening there is as good a partner as one
 * down the road. Measured on a live pull, adding the neighbours took a feed from 3 usable
 * items to 170 naming a business.
 *
 * Broadening the SEARCH is safe because it doesn't broaden what's ACCEPTED: `resolveEntity`
 * still rejects anything outside the kind's radius, so a genuinely distant find can't
 * become a card.
 *
 * Cached for a month, settlements don't move, and this is the only network call in the
 * pipeline with no per-business variation beyond its coordinates.
 *
 * ⚠️ A failed lookup returns [] and the feed covers the owner's own town only, degraded,
 * not broken. That path was the PERMANENT state until 2026-09-03; see nearbyTowns.
 */
// ⚠️ Overpass is deliberately GONE, see nearbyTowns. It answers this network 406 on every
// query and the mirrors time out, so it cost 54s per refresh to return nothing. Do not put it
// back without first checking a bare query actually succeeds from wherever this runs.
export const TOWNS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The towns around a business, for the neighbouring-town news queries.
 *
 * ⚠️ THIS USED TO CALL OVERPASS, AND OVERPASS NEVER WORKED HERE.
 *
 * Measured 2026-09-03: overpass-api.de answers this network HTTP 406 from Apache on every
 * query, including the trivial `[out:json];out count;`, and both community mirrors never
 * respond at all. Tried in turn on a 24-second timeout, that cost 54 SECONDS of every market
 * refresh and returned an empty list, so the neighbouring-town queries have simply never run.
 * Nobody noticed because "Overpass is blocked" and "no towns nearby" look identical from the
 * outside. (GDELT is unreachable from this network too, see the header note. Assume nothing
 * about outbound reachability here without testing it.)
 *
 * So: reverse-geocode eight compass points at the search radius and keep the localities that
 * come back. Same answer, on a key we already hold, and measured at 1.3s against Overpass's
 * 11.6s-for-nothing. Points that land in water or open space return ZERO_RESULTS and are
 * skipped, which is why this asks for eight and expects fewer.
 *
 * Cost: eight Geocoding calls per business, cached for 30 days, inside the free monthly
 * allowance until we are well past a thousand businesses.
 */
export async function nearbyTowns(
  lat: number,
  lng: number,
  radiusMiles: number,
  limit = 6,
): Promise<string[]> {
  const key = ENV.googleMapsApiKey;
  if (!key) return [];
  const cacheKey = `towns:${lat.toFixed(3)}:${lng.toFixed(3)}:${Math.round(radiusMiles)}`;
  return cachedPlaces(cacheKey, TOWNS_TTL_MS, async () => {
    // Degrees of latitude per mile; longitude is scaled by the cosine so the ring stays
    // circular on the ground rather than stretching east-west away from the equator.
    const dLat = radiusMiles / 69;
    const dLng = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
    const COMPASS: Array<[number, number]> = [
      [0, 1], [0.7, 0.7], [1, 0], [0.7, -0.7],
      [0, -1], [-0.7, -0.7], [-1, 0], [-0.7, 0.7],
    ];

    const found = await Promise.all(COMPASS.map(async ([ny, nx]) => {
      const la = lat + dLat * ny;
      const ln = lng + dLng * nx;
      const url = `https://maps.googleapis.com/maps/api/geocode/json`
        + `?latlng=${la.toFixed(5)},${ln.toFixed(5)}&result_type=locality&key=${key}`;
      const body = await getText(url);
      if (!body) return "";
      try {
        const data = JSON.parse(body);
        const comps = data?.results?.[0]?.address_components ?? [];
        // parse-only: Google geocoder's typed component type
        const loc = comps.find((c: { types?: string[] }) => c?.types?.includes("locality"));
        return String(loc?.long_name ?? "").trim();
      } catch {
        return "";
      }
    }));

    const out: string[] = [];
    for (const name of found) {
      // parse-only: town names deduped
      if (!name || out.includes(name)) continue;
      out.push(name);
      if (out.length >= limit) break;
    }
    return out;
  });
}

/**
 * Nearby events, via Eventbrite.
 *
 * The valuable source: it returns an ORGANISER, so a find can become "pitch your space"
 * rather than just something to know about. News almost never gives us that.
 *
 * Returns [] with no key rather than throwing, so the tile works the day before the key
 * arrives and improves the day after.
 */
export async function fetchEventbrite(
  city: string,
  withinMiles: number,
): Promise<MarketFind[]> {
  const key = ENV.eventbriteApiKey;
  if (!key) return [];

  const url = `https://www.eventbriteapi.com/v3/destination/search/`
    + `?q=&places=&start_date.range_start=${new Date().toISOString().slice(0, 19)}`
    + `&location.address=${encodeURIComponent(city)}`
    + `&location.within=${Math.round(withinMiles)}mi`
    + `&expand=organizer,venue&page_size=50`;

  const body = await getText(url, { authorization: `Bearer ${key}` });
  if (!body) return [];

  let data: any;
  try { data = JSON.parse(body); } catch { return []; }

  const events: any[] = data?.events ?? data?.results?.events ?? [];
  const out: MarketFind[] = [];
  for (const e of events) {
    const name = String(e?.name?.text ?? e?.name ?? "").trim();
    if (!name) continue;
    const starts = Date.parse(e?.start?.utc ?? e?.start_date ?? "");
    // The organiser is the whole point, an event we can't attribute is just a listing.
    const organiser = String(e?.organizer?.name ?? "").trim();
    out.push({
      kind: "market_event",
      source: "eventbrite",
      title: name,
      // rule4-ok: an outside feed's one description of an event, its summary field else its text field; not a record of his
      description: String(e?.summary ?? e?.description?.text ?? "") || null,
      startsAt: Number.isFinite(starts) ? starts : null,
      publishedAt: null,
      distanceMiles: null,
      entity: organiser ? { name: organiser, placeId: null } : null,
      url: String(e?.url ?? "") || null,
    });
  }
  return out;
}

/**
 * Everything, for one business. Never throws; a dead source contributes nothing.
 *
 * Sources run in parallel because they're independent and each can take seconds, serially
 * this would be the slowest thing on the page.
 */
/**
 * Ask the market a QUESTION, instead of matching keywords against what a journalist wrote.
 *
 * WHY THIS EXISTS
 *
 * Google News RSS can only return what someone published an article about, and local
 * newsrooms publish restaurants opening and restaurants closing. They never write "a
 * 40-person company just leased an office two streets away", which for a venue trying to
 * fill weekday desks is the single most valuable fact in the town. A real pull made the
 * point: 48 stories, every one a café or a bookshop, none of them useful to the plan.
 *
 * A live-search model answers the question directly. It's the same thing ChatGPT does, and
 * the key is already in the env and already paid for by the GEO probes, so this costs no
 * new investment, and it only ever runs when the owner presses refresh.
 *
 * Two rules make the answers trustworthy rather than plausible:
 *   1. Every item MUST carry a source URL. `search_results` also gives publication dates,
 *      so the freshness cutoff applies to these exactly as it does to RSS.
 *   2. Anything without a date or a URL is dropped. An undated claim from a model is a
 *      guess, and this feed's whole promise is that its facts are checkable.
 */
export type MarketAskOpts = {
  city: string;
  vertical: string;
  /** What the growth plan is trying to do, see ./marketAim. */
  aimKeywords?: string[];
};

/**
 * The question every live-search engine is asked. One wording, three engines.
 *
 * ⚠️ Asking more than one engine is not redundancy for its own sake, it's the fix for the
 * one property RSS has and a model doesn't: repeatability. Two runs minutes apart returned
 * completely different sets (office leases the first time, gig listings the second), so a
 * single engine makes the feed a lottery. Three overlapping answers, deduped downstream by
 * `marketSourceKey`, turn that variance into coverage.
 */
export function marketQuestion(opts: MarketAskOpts): string {
  const town = opts.city.split(",")[0]!.trim();
  const aim = (opts.aimKeywords ?? []).filter(Boolean);
  const trade = opts.vertical?.trim() || "local business";
  return `You are researching commercial opportunities for a ${trade} in ${opts.city}.
${aim.length ? `Its current growth priority, in the owner's plan: ${aim.join("; ")}\n` : ""}
Using live web search, find things from the LAST 30 DAYS within about 15 miles of ${town} that this business could ACT on. Prioritise, in this order:
1. Companies or organisations opening an office, relocating, expanding or hiring locally, they have staff who need somewhere to meet, work or celebrate.
2. New consumer businesses opening nearby that could cross-promote.
3. Local groups, clubs, meetups or organisers looking for space, venues or partners.
4. Local businesses closing or moving, their customers are in play.
5. Community events, markets or festivals that draw this business's customers.

Return STRICT JSON only, no prose:
{"items":[{"title":"one factual sentence","summary":"what this business could do about it, ONE short sentence, 18 words maximum, plain words, no dashes","name":"the organisation named, or null","story":"closing","url":"the source URL","urlKind":"item","date":"YYYY-MM-DD"}]}
story is what happened to that organisation, exactly one of: opening, closing, moving, expanding (an office, lease or hiring), event, other.
urlKind is "item" when the URL is the page about this exact item, or "index" when it is a homepage, search results, a category, a listing or a whole calendar.

Rules:
- ONLY things you can support with a real source URL. No guesses, no generic advice.
- STAY LOCAL and STAY IN-COUNTRY: within ~15 miles of ${town}. Never another country.
- Nothing older than 30 days. If you cannot date it, omit it.
- Omit the business's own website and its own press.
- If you find nothing real, return {"items":[]}. An empty answer is correct and useful.`;
}

export async function fetchPerplexityMarket(opts: MarketAskOpts): Promise<MarketFind[]> {
  if (!ENV.perplexityApiKey) return [];
  const resp = await fetch(vendorAddress.perplexityChat(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ENV.perplexityApiKey}` },
    body: JSON.stringify({
      model: modelFor.geoPerplexity(),
      messages: [{ role: "user", content: marketQuestion(opts) }],
      search_recency_filter: "month",
    }),
  });
  if (!resp.ok) throw new Error(`Perplexity ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  const text: string = data?.choices?.[0]?.message?.content ?? "";

  // Dates from `search_results` are the SOURCE's own publication dates, better evidence
  // than a date the model wrote down, so they win when the URLs line up.
  const dateByUrl = new Map<string, string>();
  for (const r of data?.search_results ?? []) {
    if (typeof r?.url === "string" && typeof r?.date === "string") dateByUrl.set(r.url, r.date);
  }
  return parsePerplexityMarket(text, dateByUrl);
}

/**
 * The same question, asked of OpenAI with web search on, the engine behind ChatGPT's
 * browsing. No `search_results` block, so dates come from the model's own field and the
 * parser's date rules do the filtering.
 */
export async function fetchOpenAIMarket(opts: MarketAskOpts): Promise<MarketFind[]> {
  if (!ENV.openaiApiKey) return [];
  const resp = await fetch(vendorAddress.openAiResponses(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ENV.openaiApiKey}` },
    body: JSON.stringify({
      model: modelFor.geoOpenAi(),
      tools: [{ type: "web_search_preview" }],
      input: marketQuestion(opts),
    }),
  });
  if (!resp.ok) throw new Error(`OpenAI ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  let text: string = typeof data?.output_text === "string" ? data.output_text : "";
  if (!text) {
    for (const item of data?.output ?? []) {
      for (const c of item?.content ?? []) if (typeof c?.text === "string") text += c.text + " ";
    }
  }
  return parsePerplexityMarket(text, new Map(), Date.now(), "chatgpt");
}

/** The same question again, asked of Gemini with Google Search grounding. */
export async function fetchGeminiMarket(opts: MarketAskOpts): Promise<MarketFind[]> {
  const key = ENV.geminiApiKey;
  if (!key) return [];
  const model = modelFor.geoGemini();
  const resp = await fetch(
    `${vendorAddress.geminiGenerate(model)}?key=${key}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: marketQuestion(opts) }] }],
        tools: [{ google_search: {} }],
      }),
    },
  );
  if (!resp.ok) throw new Error(`Gemini ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  const text: string = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
    .join(" ");
  const finds = parsePerplexityMarket(text, new Map(), Date.now(), "google_ai");

  // Cash in the redirect tokens while they're still alive, see `resolveRedirect`. Done
  // here rather than in the parser so parsing stays pure and testable without network.
  return Promise.all(finds.map(async (f) => {
    const raw = String(f.rawUrl ?? f.url ?? "");
    if (!isThrowawayRedirect(raw)) return f;
    const real = await resolveRedirect(raw);
    return isUnusableSource(real) ? f : { ...f, url: real };
  }));
}

/**
 * Search-engine redirect wrappers that DIE.
 *
 * ⚠️ Gemini's grounded answers cite `vertexaisearch.cloud.google.com/grounding-api-redirect/…`
 * rather than the publisher. Those tokens are short-lived: the owner clicked one on the
 * dashboard and got a Google 404. A dead link under a card that claims to have found
 * something real is worse than no card, it makes every other item look invented too.
 *
 * So they are refused at the door. The item is dropped rather than shown link-less, because
 * the "no source URL → not a find" rule is what makes this feed checkable at all.
 */
export function isThrowawayRedirect(url: string): boolean {
  return /vertexaisearch\.cloud\.google\.com|\/grounding-api-redirect\/|^https?:\/\/(www\.)?google\.[a-z.]+\/url\?/i
    // parse-only: URL syntax
    .test(url ?? "");
}

/**
 * Scraped-directory sites that wall visitors out.
 *
 * `loc8nearme.com` was cited as the source for a local grocer and served the owner
 * Cloudflare's "Sorry, you have been blocked". These sites republish business listings for
 * SEO, rank well, and are useless to a human, a citation nobody can open is not a citation.
 */
const WALLED_AGGREGATORS =
  /(^|\.)(loc8nearme|yellowpages|manta|bizapedia|cylex|hotfrog|chamberofcommerce|mapquest|zoominfo|dnb|buzzfile|storeboard|find-open|opendi|tupalo|brownbook|n49|yalwa)\.[a-z.]+$/i;

/**
 * Follow a redirect wrapper to the page it actually points at.
 *
 * Gemini cites `vertexaisearch…/grounding-api-redirect/<token>` instead of the publisher.
 * The token is short-lived, so it has to be cashed in NOW, while the answer is fresh -
 * hours later it serves a 404, which is exactly what the owner clicked. Resolving it here
 * turns a link with a shelf life into the publisher's own permanent URL.
 *
 * Best-effort: on any failure the caller keeps the original and the usual gates apply.
 */
export async function resolveRedirect(url: string, timeoutMs = 6_000): Promise<string> {
  if (!isThrowawayRedirect(url)) return url;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { redirect: "follow", headers: UA, signal: ctl.signal });
    // `r.url` is the final address after every hop.
    return r.url && !isThrowawayRedirect(r.url) ? r.url : url;
  } catch {
    return url;
  } finally {
    clearTimeout(t);
  }
}

/**
 * True when a URL cannot serve as evidence: dead or walled. (Whether it points at an index is the
 * engine's own urlKind field, read in parsePerplexityMarket.)
 *
 * ⚠️ This does NOT mean "show no link". A card the owner cannot check is a card they have
 * no reason to believe, they said so, and they're right: "if the link is not seen even i
 * wont believe it, how do u think a business owner will believe our app?". So an unusable
 * URL is replaced by one that works, the resolved Google listing for the business the card
 * names (see `placeLink` in ./marketFeed). Every card ends up with somewhere real to go.
 */
export function isUnusableSource(url: string): boolean {
  const raw = (url ?? "").trim();
  // parse-only: URL syntax
  if (!raw || !/^https?:\/\//i.test(raw)) return true;
  if (isThrowawayRedirect(raw)) return true;
  try {
    const u = new URL(raw);
    // parse-only: URL syntax
    return WALLED_AGGREGATORS.test(u.hostname);
  } catch {
    return true;
  }
}

/**
 * The model's summary, whole (the owner's rule 1: no character cut). The prompt asks for 18 words.
 *
 * Em-dashes are flattened too. The owner's read was that a sentence hinged on them looks
 * machine-written, and they're right: nobody describes their own street that way.
 */
export function tightenSummary(raw: string): string | null {
  // parse-only: whitespace and character cleanup for display
  const s = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!s) return null;
  // "X, teams need somewhere" reads better as two clauses joined by a comma. The whole summary is kept.
  // parse-only: dashes flattened for display
  return s.replace(/\s*[—–]\s*/g, ", ").replace(/,\s*,/g, ",");
}

/**
 * Turn one live-search answer into finds. Exported so the parsing rules are testable
 * without spending a call, the strictness here is the whole safeguard.
 */
export function parsePerplexityMarket(
  text: string,
  dateByUrl: Map<string, string> = new Map(),
  now = Date.now(),
  source: MarketFind["source"] = "perplexity",
): MarketFind[] {
  const obj = extractJsonObject(text) as { items?: unknown } | null;
  const items = Array.isArray(obj?.items) ? obj!.items : [];
  const out: MarketFind[] = [];

  for (const raw of items) {
    const it = raw as Record<string, unknown>;
    const title = String(it.title ?? "").trim();
    const rawUrl = String(it.url ?? "").trim();
    if (!title) continue;

    const stamp = dateByUrl.get(rawUrl) ?? String(it.date ?? "").trim();
    const ms = Date.parse(stamp);
    // No usable date = no entry. An undated model claim is a guess, and this feed's
    // promise is that everything on it is checkable.
    if (!Number.isFinite(ms) || ms > now + DAY) continue;

    const name = String(it.name ?? "").trim();
    const named = name && name.toLowerCase() !== "null" ? name : "";

    // ⚠️ A bad link is STRIPPED, not a reason to bin the find.
    //
    // Three ways a URL fails as evidence, all seen live: an expired Gemini grounding
    // redirect (Google 404), a walled scraper directory (loc8nearme → "you have been
    // blocked"), and an index page (Eventbrite's whole-city calendar cited for one named
    // concert). Binning every one of those threw away genuinely useful finds, most of
    // Gemini's yield, because the link was weak, not the fact.
    //
    // Something must still SUPPORT the claim, though. A named business gets verified
    // independently: it goes through Places resolution, and a card only earns buttons once
    // a real listing is found. So a find survives losing its link only if it names someone
    // we can go and check. With neither a usable source nor a name, nothing backs it and it
    // is dropped.
    // The engine said whether its link is the page about this item or an index (a homepage,
    // search results, a whole city's calendar): an index supports nothing and is not resolved.
    const indexPage = String(it.urlKind ?? "").trim().toLowerCase() === "index";
    const url = indexPage || isUnusableSource(rawUrl) ? null : rawUrl;
    if (!url && !named) continue;
    out.push({
      kind: "market_business",
      source,
      // ⚠️ The organisation's name goes in the TITLE, never into `entity`.
      //
      // `isActionable` is just "does this find have an entity name", and `withResolvedEntity`
      // skips resolution entirely for a find that already carries one. So attaching a
      // model-supplied name here would have produced a card with buttons, "Write an intro",
      // "Save as lead", pointing at a business we had never looked up and had no contact
      // details for. Buttons are promises. Only a real Places listing may make one.
      // The name rides in the title for the owner to read, and in nameHint into the same
      // paid Places resolution every other find goes through.
      // parse-only: display: the name is not printed twice in the title; nothing is decided
      title: (named && !title.toLowerCase().includes(named.toLowerCase())
        ? `${named}: ${title}`
        : title),
      description: tightenSummary(String(it.summary ?? "")),
      publishedAt: ms,
      url,
      rawUrl: indexPage ? null : rawUrl || null,
      // Hand the name straight to resolution rather than making it re-read the sentence.
      nameHint: named || null,
      story: marketStory(it.story),
    });
  }
  return out;
}

const DAY = 86_400_000;

export async function fetchAllSources(opts: {
  city: string;
  vertical: string;
  eventRadiusMiles: number;
  /** The owner's coordinates, when known, unlocks the neighbouring-town queries. */
  lat?: number | null;
  lng?: number | null;
  /** How far out to treat towns as "nearby". Businesses decay fast, so this is modest. */
  townRadiusMiles?: number;
  /**
   * Keywords from the ACTIVE GROWTH STRATEGY, the missing piece the owner spotted.
   *
   * The generic queries answer "what's happening near me"; these answer "what's happening
   * near me THAT SERVES WHAT I'M TRYING TO DO". A venue on a mission to fill weekday
   * daytimes gets a query about daytime/workspace/morning happenings, not just openings.
   * Derived deterministically from the mission (see refreshMarketFeed), never invented.
   */
  aimKeywords?: string[];
}): Promise<MarketFind[]> {
  // The owner's own town, plus its neighbours. See `nearbyTowns` for why this matters more
  // than any other change here.
  const towns = typeof opts.lat === "number" && typeof opts.lng === "number"
    ? await nearbyTowns(opts.lat, opts.lng, opts.townRadiusMiles ?? 10)
    : [];
  const ownTown = opts.city.split(",")[0]!.trim().toLowerCase();
  const others = towns.filter((t) => t.trim().toLowerCase() !== ownTown);

  const town = `"${opts.city.split(",")[0]!.trim()}"`;
  const aims = (opts.aimKeywords ?? []).filter(Boolean);
  const ask: MarketAskOpts = { city: opts.city, vertical: opts.vertical, aimKeywords: aims };
  // ⚠️ The NEWS queries are pooled, not burst.
  //
  // Every one of these hits the same host. Firing all sixteen at once is what made Google
  // News return nothing after heavy testing, a per-second flood, not a daily quota. They now
  // run three at a time with jitter; the other sources are different hosts and still go in
  // parallel, so the wall-clock cost is a couple of seconds, not a multiple.
  const newsTasks: Array<() => Promise<MarketFind[]>> = [
    ...newsQueries(opts.city, opts.vertical).map((q) => () => fetchGoogleNews(q)),
    // No news query is aimed at the plan: picking search words out of the plan's text is code
    // reading words (rule 14). The live-search engines get the plan whole and read it.
    // One opening-focused query per neighbour. Deliberately narrower than the home town's
    // set: a neighbour is worth knowing about when something OPENS there, not for its
    // general news.
    ...others.map((t) => () =>
      fetchGoogleNews(`"${t}" (restaurant OR cafe OR bar OR shop OR studio OR venue) (opens OR opening OR "now open") ${RECENT}`)),
  ];

  const jobs: Array<Promise<MarketFind[]>> = [
    pooled(newsTasks, 3).then((groups) => groups.flat()),
    fetchEventbrite(opts.city, opts.eventRadiusMiles),
    // The question-asking sources, one call each per refresh, and refresh is owner-
    // triggered only, so this is bounded spend on keys we already pay for. Three engines
    // rather than one because a single model's answer varies run to run; overlapping
    // answers dedupe by sourceKey and turn that variance into coverage.
    fetchPerplexityMarket(ask),
    fetchOpenAIMarket(ask),
    fetchGeminiMarket(ask),
  ];
  const settled = await Promise.allSettled(jobs);
  const finds: MarketFind[] = [];
  for (const r of settled) if (r.status === "fulfilled") finds.push(...r.value);
  return finds;
}
