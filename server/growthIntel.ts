// One web-research snapshot per business, refreshed at most once every 24h.
//
// Cache-on-read, NOT a cron. The dashboard asks for it on load; a growth question asks for it
// while planning. If the stored snapshot is <24h old we serve it as-is; otherwise we refresh
// via ONE Perplexity Sonar call (live web search + real sources). Exactly one row per business,
// overwritten on refresh, no history, so storage never grows with time.
//
// Two surfaces, one artifact:
//   - dashboard "what's new" tile   ← payload.news
//   - grounding for the growth plan ← payload.opportunities, fed into buildGrowthStrategy
//
// ⚠️ Grounded or nothing. Every item must trace to a source URL Sonar actually returned. An
// invented "local event" is worse than an empty tile, it proves we never really looked.

import { invokeLLM } from "./_core/llm";
import { ENV } from "./_core/env";
import { extractJsonObject, industryLabel } from "./businessContext";
import { displayDate, domainOf } from "./webResearch";
import { getGrowthReadWindow, keepGrowthReadWindow } from "./db";
import { modelFor, vendorAddress } from "./_core/models";

export type IntelNews = { title: string; whyItMatters: string; sourceUrl: string; publishedAt?: string };
export type IntelOpportunity = { description: string; sourceUrl: string; tool: string };
// "week" = only news from the last week (default); "any" = the owner's toggle for when there's nothing fresh,
// showing older news too. Stored on the snapshot so the tile's toggle reflects what's shown.
export type IntelWindow = "week" | "any";
export type GrowthIntelPayload = { news: IntelNews[]; opportunities: IntelOpportunity[]; window?: IntelWindow };
export type GrowthIntelResult = { payload: GrowthIntelPayload; generatedAt: Date; stale: boolean };

// The DB keeps BOTH windows so switching between them is instant (no re-search) and survives reloads, each window is a
// self-dated snapshot, refreshed independently: its day and country on the row, its news and ideas as rows of their own
// (step 6, 10-19; db.ts getGrowthReadWindow / keepGrowthReadWindow).
// country: the ISO code Claude read from the business's address when it structured the snapshot.
type WindowSnap = { news: IntelNews[]; opportunities: IntelOpportunity[]; generatedAt: string; country?: string };

type BizLike = { id: number; name: string; vertical?: string | null; industry?: string | null; address?: string | null; website?: string | null };

// domainOf ("https://www.soundurrow.com/x" → "soundurrow.com") lives in webResearch now, this
// file held a byte-identical copy that shared its case-sensitivity bug: "HTTP://x.com" parsed
// to the host "http". One copy, one fix.

// Country-code TLD → ISO country, for the "stay in-country" guard. Generic TLDs (.com, .org,
// .net, .io, .co) are deliberately absent, they carry no country, so they're never filtered.
const CCTLD_COUNTRY: Record<string, string> = {
  au: "AU", uk: "GB", ca: "CA", in: "IN", nz: "NZ", ie: "IE", za: "ZA", de: "DE", fr: "FR",
  es: "ES", it: "IT", nl: "NL", se: "SE", br: "BR", mx: "MX", jp: "JP", cn: "CN", ru: "RU",
  sg: "SG", ph: "PH", my: "MY", ae: "AE", pk: "PK", ng: "NG", ke: "KE",
};

/** The country a host clearly belongs to via its ccTLD, or null for generic/unknown TLDs. */
function countryOfHost(host: string): string | null {
  const tld = host.split(".").pop() || "";
  return CCTLD_COUNTRY[tld] ?? null;
}

const TTL_MS = 24 * 60 * 60 * 1000;

// News recency. The owner wanted "no past news, a week is fine", newest first, dates visible.
// We constrain it twice: Perplexity only SEARCHES the last week, and we belt-and-suspenders drop
// any dated item older than the cutoff (a little slack for publish-vs-updated date drift). News
// is then sorted newest-first; undated items (usually trends) sort last.
const SEARCH_RECENCY = "week"; // Perplexity search_recency_filter: day | week | month | year
const NEWS_MAX_AGE_DAYS = 10;

// A dashboard load and a growth question can both ask for a missing/stale snapshot at once -
// dedupe so we only ever run one Sonar search per business at a time.
const inFlight = new Map<string, Promise<WindowSnap | null>>();

/**
 * The cached snapshot, refreshing it only when it's older than 24h.
 *
 * `block` distinguishes the two callers: the dashboard (block:true) will wait for the very
 * first-ever search so the tile has something to show; the growth path (block:false) never
 * waits, it uses whatever is cached and, if nothing is, warms it in the background and grounds
 * the NEXT turn instead. Either way a stale snapshot is served instantly and refreshed behind it.
 */
export async function getGrowthIntel(
  biz: BizLike,
  opts: { block?: boolean; readOnly?: boolean; window?: IntelWindow } = {},
): Promise<GrowthIntelResult | null> {
  const window: IntelWindow = opts.window ?? "week"; // rule4-ok: the caller's option, the last week when not given
  const ownDomain = domainOf(biz.website ?? "");
  const snap = await getGrowthReadWindow(biz.id, window);
  const genAt = snap?.generatedAt ? new Date(snap.generatedAt) : null;
  const fresh = !!(genAt && Date.now() - genAt.getTime() < TTL_MS);
  const toResult = (sn: WindowSnap, stale: boolean): GrowthIntelResult => ({
    payload: normalisePayload(sn, ownDomain, sn.country ?? null, undefined, window),
    generatedAt: new Date(sn.generatedAt),
    stale,
  });

  if (snap && fresh) return toResult(snap, false);
  if (snap) {
    // Stale-while-revalidate, serve it now, refresh THIS window behind it, unless read-only
    // (the chat grounding path, which never kicks off a search of its own).
    if (!opts.readOnly) void refresh(biz, window);
    return toResult(snap, true);
  }

  // This window isn't cached yet.
  if (opts.readOnly) return null; // pure read, leave warming to the tile
  if (opts.block) {
    const s = await refresh(biz, window);
    return s ? toResult(s, false) : null;
  }
  void refresh(biz, window);
  return null;
}

/** Force a fresh search in the given window (bypasses the 24h TTL), the tile's refresh + toggle. */
export function forceRefreshGrowthIntel(biz: BizLike, window: IntelWindow): Promise<WindowSnap | null> {
  return refresh(biz, window);
}

function refresh(biz: BizLike, window: IntelWindow): Promise<WindowSnap | null> {
  const key = `${biz.id}:${window}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const p = doRefresh(biz, window).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

async function doRefresh(biz: BizLike, window: IntelWindow): Promise<WindowSnap | null> {
  if (!ENV.perplexityApiKey) return null; // no web-search key → nothing to research
  try {
    const { text, sources } = await researchWeb(biz, window);
    if (!text.trim()) return null;
    const read = await structure(biz, text, sources, window);
    if (!read) return null;
    const { payload, country } = read;
    const snap: WindowSnap = { news: payload.news, opportunities: payload.opportunities, generatedAt: new Date().toISOString(), ...(country ? { country } : {}) };
    // Kept for this window only, so the OTHER window's snapshot is preserved.
    await keepGrowthReadWindow(biz.id, window, snap).catch((e: any) => console.error("[growthIntel] upsert failed:", e?.message));
    console.log(`[growthIntel] refreshed ${biz.name} (${window}): ${snap.news.length} news, ${snap.opportunities.length} opportunities`);
    return snap;
  } catch (e: any) {
    console.error("[growthIntel] refresh failed:", e?.message);
    return null;
  }
}

// ── Step 1: live web research via Perplexity Sonar (prose + the source URLs and their dates) ──
async function researchWeb(biz: BizLike, window: IntelWindow): Promise<{ text: string; sources: Array<{ url: string; date: string | null }> }> {
  const model = modelFor.geoPerplexity();
  const vertical = biz.vertical || (biz.industry ? industryLabel(biz.industry) : "business");
  const where = biz.address || "not on file"; // Rule 4: never a made-up area
  const site = (biz.website || "").trim();
  const query = `You are a market analyst. Research the LOCAL MARKET around a type of business, the world OUTSIDE it, for things an owner could act on to win customers. Do NOT profile or summarise any single company.

TYPE OF BUSINESS: ${vertical}
AREA: ${where}
${site ? `IMPORTANT: Do NOT use, cite, or summarise this company's own website (${site}); its own pages are not market news.` : ""}

Using live web search of THIRD-PARTY sources ONLY: local news outlets, event calendars, industry publications, review sites, community forums, competitors' pages, find, each with a real source URL:
1. Local events or seasonal moments in the next 4-8 weeks that draw these customers.
2. Genuine shifts in demand or notable trends for this industry or this area right now.
3. What competing local businesses are doing or promoting.
4. Where these customers gather or talk locally, groups, platforms, recurring events.

Rules:
- Every item MUST come from a source that is NOT the business's own website.
- STAY IN-COUNTRY. Everything must be about, and sourced from, the SAME COUNTRY as the AREA above. Prefer the specific city and region; national is acceptable; a different country is NOT, never include foreign events, trends, or sources.
- Local and recent beats national and evergreen. Skip generic advice.
- If a section has nothing real and sourced, leave it out.`;

  const resp = await fetch(vendorAddress.perplexityChat(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ENV.perplexityApiKey}` },
    // "week" restricts the live search to last-week sources; "any" drops the filter so older news
    // can surface when the owner picks it because there's nothing fresh.
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: query }],
      ...(window === "week" ? { search_recency_filter: SEARCH_RECENCY } : {}),
    }),
  });
  if (!resp.ok) throw new Error(`Perplexity ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  const text: string = data?.choices?.[0]?.message?.content ?? "";
  // Prefer `search_results`, they carry each source's publication date; fall back to `citations`
  // (URLs only, no dates) when search_results is absent.
  const sources: Array<{ url: string; date: string | null }> = Array.isArray(data?.search_results)
    ? data.search_results
        .filter((r: any) => typeof r?.url === "string")
        .map((r: any) => ({ url: r.url as string, date: typeof r?.date === "string" ? r.date : null }))
    : Array.isArray(data?.citations)
      ? data.citations.filter((c: unknown): c is string => typeof c === "string").map((u: string) => ({ url: u, date: null }))
      : [];
  return { text, sources };
}

// ── Step 2: structure the briefing into news + opportunities (gpt-4o-mini does JSON reliably) ──
async function structure(
  biz: BizLike,
  briefing: string,
  sources: Array<{ url: string; date: string | null }>,
  window: IntelWindow,
): Promise<{ payload: GrowthIntelPayload; country: string | null } | null> {
  const ownDomain = domainOf(biz.website ?? "");
  const dateByUrl = new Map(sources.map((sc) => [sc.url, sc.date]));
  // displayDate: the same padded-copyright-year problem as the research source list, except
  // here the bad date goes to the MODEL, which will happily write "as of 2006" from it.
  const sourcesText = sources.length
    ? sources.map((sc, i) => {
        const when = displayDate(sc);
        return `[${i + 1}] ${sc.url}${when ? ` (${when})` : ""}`;
      }).join("\n")
    : "(none provided)";
  const resp = await invokeLLM({
    messages: [
      {
        role: "system",
        content: "You turn a market-research briefing into strict JSON. Only include items grounded in the briefing and backed by an external source. Output JSON only.",
      },
      {
        role: "user",
        content: `BRIEFING (live web research on the local market for ${[biz.vertical, biz.industry !== "other" ? biz.industry : ""].filter(Boolean).join(", ") || "this business"}):
${briefing}

SOURCES (with publication dates where known):
${sourcesText}

Extract two lists.
- news: up to 4 things the owner would want to KNOW about their market right now (local news, industry trends, competitor moves, events). Each: {"title","whyItMatters","sourceUrl"}.
- opportunities: up to 4 concrete things this business could DO in the next few weeks to get more customers. Each: {"description","sourceUrl","tool"}.

Hard rules:
- Every NEWS item MUST have a real sourceUrl taken from SOURCES. Drop any news item you cannot source.
${window === "week" ? "- RECENT ONLY: prefer sources dated within the last week; never include news you can tell is old or stale." : "- Prefer more recent sources, but older items are acceptable here."}
${ownDomain ? `- NEVER use the business's own website (${ownDomain}) as a source. That is not market news, discard anything sourced only to it.` : ""}
- STAY IN-COUNTRY: the business's address is ${biz.address?.trim() ? JSON.stringify(biz.address.trim()) : "not on file"}. Discard any item whose subject or source is from a different country than that address.
- country: the ISO 3166 two-letter code of the country that address is in ("US", "GB", "IN"), or "" when the address does not tell you.
- For an opportunity's tool, choose the crew action that would execute it, one of "landing_page","email_campaign","social_post","paid_ads","review_requests","outreach", or "" if the owner must do it in person.
- Only include grounded items. If nothing is solid, return empty arrays.

Return JSON: {"country":"US","news":[...],"opportunities":[...]}`,
      },
    ],
    response_format: { type: "json_object" },
  });
  const msg = resp.choices[0]?.message as { content?: string; reasoning?: string } | undefined;
  const obj = extractJsonObject(msg?.content ?? "") as { country?: unknown } | null;
  if (!obj) return null;
  const country = countryCode(obj.country);
  return { payload: normalisePayload(obj, ownDomain, country, dateByUrl, window), country };
}

// Trust nothing from the model or the DB: hold shapes and URLs to form (lengths stay whole).
const TOOLS = new Set(["landing_page", "email_campaign", "social_post", "paid_ads", "review_requests", "outreach"]);
// parse-only: whitespace / typography
const s = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""); // the words whole
// parse-only: URL / tel link format
const url = (v: unknown): string => (typeof v === "string" && /^https?:\/\//.test(v.trim()) ? v.trim() : "");

/** Claude's country field held to its shape: two letters, upper case, or null. */
export function countryCode(v: unknown): string | null {
  const c = typeof v === "string" ? v.trim().toUpperCase() : "";
  // parse-only: two-letter country code format
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

export function normalisePayload(
  raw: unknown,
  ownDomain = "",
  country: string | null = null,
  dateByUrl?: Map<string, string | null>,
  window: IntelWindow = "week",
): GrowthIntelPayload {
  const o = (raw ?? {}) as any;
  // A source whose ccTLD belongs to a DIFFERENT country than the business (e.g. ".au" for a US
  // business). Generic TLDs (.com/.org/.co) resolve to null → never treated as foreign.
  const isForeign = (src: string): boolean => {
    if (!country || !src) return false;
    const c = countryOfHost(domainOf(src));
    return !!c && c !== country;
  };
  const now = Date.now();
  const tooOld = (iso: string): boolean => {
    const t = Date.parse(iso);
    return !Number.isNaN(t) && now - t > NEWS_MAX_AGE_DAYS * 86_400_000;
  };
  const ts = (iso?: string): number => (iso ? Date.parse(iso) || 0 : 0);
  const news: IntelNews[] = (Array.isArray(o.news) ? o.news : []).flatMap((n: any): IntelNews[] => {
    const title = s(n?.title);
    const src = url(n?.sourceUrl);
    // Every "what's new" card must carry a real, EXTERNAL, in-country source, no title-only
    // cards, never the business's own website, never a foreign source.
    if (!title || !src || (ownDomain && domainOf(src) === ownDomain) || isForeign(src)) return [];
    // Prefer the fresh date map (a refresh); fall back to the date stored on a cached row.
    const published = (dateByUrl?.get(src) ?? (typeof n?.publishedAt === "string" ? n.publishedAt : null)) || null;
    if (window === "week" && published && tooOld(published)) return []; // "week" drops stale; "any" keeps it
    return [{ title, whyItMatters: s(n?.whyItMatters), sourceUrl: src, ...(published ? { publishedAt: published } : {}) }];
  })
    // Newest first (undated trends sort to the end); every item the search returned is kept.
    .sort((a: IntelNews, b: IntelNews) => ts(b.publishedAt) - ts(a.publishedAt));
  const opportunities: IntelOpportunity[] = (Array.isArray(o.opportunities) ? o.opportunities : [])
    .flatMap((op: any): IntelOpportunity[] => {
      const description = s(op?.description);
      if (!description) return [];
      const src = url(op?.sourceUrl);
      // Drop a self-cited or foreign-sourced "opportunity", it's noise for this market.
      if (src && ((ownDomain && domainOf(src) === ownDomain) || isForeign(src))) return [];
      const tool = s(op?.tool);
      return [{ description, sourceUrl: src, tool: TOOLS.has(tool) ? tool : "" }];
    });
  return { news, opportunities, window };
}
