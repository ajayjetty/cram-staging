/**
 * Open-web research, the one thing the crew could not do before.
 *
 * WHY THIS EXISTS
 *
 * Every other read in this product looks INWARD: the business's own records, its own site,
 * its own listing, the businesses around it. None of that answers "should I start offering
 * teeth whitening", "what do others charge for a function room", or "what licence do I need
 * to sell alcohol at an event", the questions an owner actually stops and Googles. Those
 * need the live web.
 *
 * Perplexity is already keyed and already used for the GEO probes, so this is a new
 * capability rather than a new integration. It searches AND synthesises AND cites in one
 * call, which is exactly the shape this needs.
 *
 * ⚠️ THE HONESTY RULE, inherited from the GEO probe and non-negotiable here:
 * a research step that found nothing says so. It never returns a plausible paragraph.
 * The whole value of this action is that the owner can go and check it, so a finding with
 * no source attached is worse than no finding, it reads exactly like the ones that are
 * real. `sources.length === 0` is therefore treated as a FAILED research call, not a
 * successful one that happened to be uncited.
 */
import { ENV } from "./_core/env";
import { modelFor, vendorAddress } from "./_core/models";

/** What shape of answer the question wants back. */
export type ResearchMode = "answer" | "numbers" | "requirements" | "profile" | "fact";

export type ResearchSource = { title: string; url: string; date?: string; engines?: number };
export type ResearchFindings = {
  /** The synthesised prose, already trimmed to something readable. */
  text: string;
  sources: ResearchSource[];
};

/**
 * The instruction that shapes the answer.
 *
 * Written per mode because the three questions want genuinely different things back. A
 * pricing question answered in prose ("prices vary considerably") is useless; the same
 * question answered as figures is the whole decision.
 */
export function researchPrompt(topic: string, mode: ResearchMode, context?: string): string {
  const where = context ? `\n\nThe business asking is: ${context}\nPrefer sources relevant to that area and trade where they exist.` : "";
  const common =
    // say-ok: an instruction to the model, not words to him
    "Answer ONLY from sources you actually found. If the sources are thin or contradictory, say so plainly: " +
    "do not fill the gap with general knowledge. Never invent a figure, a supplier or a rule. " +
    "Keep it under 200 words. No preamble, no sign-off.";

  if (mode === "numbers") {
    return `Research the COSTS and going rates for: ${topic}.${where}

Give the actual figures, what it typically costs to set up, what businesses charge customers for it, and the range. Lay them out as short bullet lines so they can be compared, each with the figure first. State the currency and roughly when the figure is from.

If you found BOTH a setup cost and a price customers pay, end with one line of plain arithmetic: how many sales a month would cover the setup at that price (e.g. "$3,000 setup ÷ $60 a session ≈ 50 sessions to cover it"). Label it as arithmetic from the figures above, not as a finding. If either figure is missing, leave that line out.

${common}`;
  }
  if (mode === "fact") {
    // ONE PUBLIC FACT ABOUT A NAMED THING (New feature 24): a rating, a review count, a listing,
    // a competitor's hours or prices. Not about the asker's trade, so the asker's trade and town
    // are not added: they pulled a lookup of one named place toward the industry around it.
    // say-ok: an instruction to the model, not words to him
    return `Find this specific public fact: ${topic}.

Answer it directly, first, from what the sources show. For a rating or a review count: the figure, the site it is on (Google, Yelp, and so on) and the date the source shows. For a property: whether it is listed, where, the asking price or rent, and the date. For a business's hours, prices or who runs it: what its own pages or profiles say. If a source may be about a different business or property with a similar name, leave it out. If no source shows the fact, say so in one line.

${common}`;
  }
  if (mode === "profile") {
    // The website's own research (Improvement 20): what the public web says about ONE business,
    // so a thin account still gets a full site. Not offered to the chat; siteSources.ts calls it.
    return `Find what the public web says about this specific business: ${topic}.${where}

Cover only what sources state about THIS business at THIS address: what it offers, who runs it and their background, how long it has been operating, awards, press or community work, and what customers say on review sites other than Google (name the site and its rating). List the full addresses of its social media profiles (Instagram, Facebook, LinkedIn, X, YouTube, TikTok, Yelp) when a source shows them. If a source may be about a different business with a similar name, leave it out. Short bullet lines.

${common}`;
  }
  if (mode === "requirements") {
    // ⚠️ The widening rule. Asked what a specific TOWN requires, the model used to hunt for a
    // town-level source and, finding none, report absence: a live run came back with six of
    // seven bullets reading "no source found here states…". That is technically honest and
    // practically useless, the state rule exists, applies, and is what the owner needed.
    // So: answer at the most specific level a source actually supports, and LABEL that level.
    // An absence is still reported, but only when nothing was found at any level.
    return `Research what is actually REQUIRED to offer: ${topic}.${where}

Cover only what applies: equipment or kit, any licence, permit or registration, any training or qualification, typical lead time to get started, and who supplies it. Short bullet lines.

Answer at the most specific level your sources actually support, and say which level each line describes. This town, this state/region, or this country. If no source covers the town, give the state or national rule and label it as such. Only say something was not found if you found nothing at ANY level.

${common}`;
  }
  return `Research this question for a business owner: ${topic}.${where}

Cover what it actually involves, whether there is real demand for it, and what operators who have done it report, the upside and the catch. Short bullet lines.

${common}`;
}

/** The model's prose, whole, with citation brackets and extra blank lines taken out. */
export function cleanFindings(raw: string): string {
  return (raw ?? "")
    // parse-only: carriage returns
    .replace(/\r/g, "")
    // Perplexity marks citations inline as [1][2]; the sources are listed separately below,
    // and the brackets read as noise in a card.
    // parse-only: citation brackets
    .replace(/\[\d+\]/g, "")
    // No opener is stripped by word list: the prompt asks for "No preamble" (10-05).
    // parse-only: whitespace
    .replace(/[ \t]+\n/g, "\n")
    // parse-only: blank lines
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** One engine's answer to the research question, with the sources it cited. */
type EngineKey = "perplexity" | "openai" | "gemini" | "tavily";
type EngineFindings = { engine: EngineKey; text: string; sources: ResearchSource[] };

/** Normalise a URL so the same page from two engines counts as ONE corroborated source. */
function urlKey(url: string): string {
  try {
    const u = new URL(url);
    // parse-only: URL host and path
    return (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "")).toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/**
 * How far back each mode is allowed to search, the fix for stale citations, MEASURED.
 *
 * ⚠️ This file used to send Perplexity no recency filter at all, while `growthIntel` and
 * `marketSources` both did. That is why a run could cite a 2006 page: nobody ever asked for
 * anything newer. The obvious fix, clamp everything to a month, was probed against the live
 * API on 2026-09-05 for the exact questions a research goal asks, and it is WRONG. The counts
 * below are that probe, not a guess.
 *
 *   "what licences do I need to run a coworking space in Petaluma"
 *     no filter → 20 results, 8 on official hosts: every cityofpetaluma.org permits and
 *                 business-licensing page. The right answer.
 *     year      → 2 official hosts, NEITHER a licensing page. The rest is Craigslist,
 *                 LoopNet, CBRE, a contractor directory, Chan Zuckerberg's room booking.
 *     month     → 0. Craigslist office ads, a liquor store for sale, a Box SEC 10-Q exhibit,
 *                 an FCC filing for a Radisson, and a tweet from a different city.
 *
 * The reason is not subtle: a statutory page does not change monthly, so demanding a fresh one
 * does not find a newer law, it finds whatever was published last month that happened to name
 * the town. Freshness traded for authority, which on a "what do I legally need" question is the
 * whole value. So `requirements` asks for everything, and `displayDate` below handles the
 * padded copyright years that come back with it.
 *
 * Prices and demand go the other way, but "month" overshoots there too:
 *   coworking prices  month → peerspace/workin.space for the town, then wezoo, mydeskworks, hexatx SEO
 *                             filler and listings in San Diego, Redondo Beach, Novato.
 *                     year  → soundurrow.com/coworking-space-petaluma (the owner's actual
 *                             competitor) DATED 2026-07-20, plus spacesworks and workin.space
 *                             for the right town.
 *   demand            month → einpresswire ×2, a LinkedIn post, market-report SEO.
 *
 * Note the side effect that matters most: that competitor page came back UNDATED unfiltered
 * and dated under `year`. Asking for a window makes Perplexity return real dates instead of
 * padded ones, the filter improves the dates as much as it improves the sources.
 *
 * ⚠️ Only Perplexity (`search_recency_filter`) and Tavily (`time_range`) have this knob, and
 * Tavily's is invisible in the output because it returns no dates at all. OpenAI and Gemini
 * are unfiltered entirely. So the age rule in `dropUnusableSources` stays, half the engines
 * cannot be trusted to have honoured a window we never got to state.
 */
export const RECENCY_BY_MODE: Record<ResearchMode, "month" | "year" | undefined> = {
  numbers: "year",
  answer: "year",
  requirements: undefined,
  // A business's history is not news: an award from three years ago is still true.
  profile: undefined,
  // A rating or a listing page carries no date to filter on; the answer states the date seen.
  fact: undefined,
};

// ── Per-engine fetchers. Each returns clean prose + the sources it actually cited, or null.
//    All three use keys THIS PRODUCT ALREADY HOLDS (the GEO probe pays for them); research
//    adds no new vendor. They differ only in where each buries its citations. ──────────────

async function researchPerplexity(q: string, mode: ResearchMode, context?: string, ownDomain = ""): Promise<EngineFindings | null> {
  if (!ENV.perplexityApiKey) return null;
  try {
    const resp = await fetch(vendorAddress.perplexityChat(), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${ENV.perplexityApiKey}` },
      body: JSON.stringify({
        model: modelFor.researchPerplexity(),
        messages: [{ role: "user", content: researchPrompt(q, mode, context) }],
        // Omitted entirely for `requirements`, see RECENCY_BY_MODE for the measured reason.
        ...(RECENCY_BY_MODE[mode] ? { search_recency_filter: RECENCY_BY_MODE[mode] } : {}),
        // "-domain" is Perplexity's exclusion syntax. Cheaper than filtering afterwards,
        // because a slot spent on the owner's own site is a source we never get back.
        ...(ownDomain ? { search_domain_filter: [`-${ownDomain}`] } : {}),
      }),
    });
    if (!resp.ok) { console.error(`[webResearch] Perplexity ${resp.status}`); return null; }
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
      search_results?: { title?: string; url?: string; date?: string }[];
      citations?: string[];
    };
    const text = cleanFindings(data?.choices?.[0]?.message?.content ?? "");
    if (!text) return null;
    const sources: ResearchSource[] = [];
    for (const r of data.search_results ?? []) {
      if (typeof r?.url === "string") sources.push({ title: (r.title ?? hostOf(r.url)), url: r.url, date: r.date });
    }
    for (const url of data.citations ?? []) {
      if (typeof url === "string") sources.push({ title: hostOf(url), url });
    }
    return { engine: "perplexity", text, sources };
  } catch (e) { console.error("[webResearch] Perplexity failed:", (e as { message?: string })?.message); return null; }
}

async function researchOpenAI(q: string, mode: ResearchMode, context?: string, ownDomain = ""): Promise<EngineFindings | null> {
  if (!ENV.openaiApiKey) return null;
  try {
    const resp = await fetch(vendorAddress.openAiResponses(), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${ENV.openaiApiKey}` },
      body: JSON.stringify({
        model: modelFor.researchOpenAi(),
        tools: [{ type: "web_search_preview" }],
        input: researchPrompt(q, mode, context),
      }),
    });
    if (!resp.ok) { console.error(`[webResearch] OpenAI ${resp.status}`); return null; }
    const data = (await resp.json()) as any;
    // OpenAI buries citations as url_citation annotations on the output text items.
    let raw = typeof data?.output_text === "string" ? data.output_text : "";
    const sources: ResearchSource[] = [];
    for (const item of data?.output ?? []) {
      for (const c of item?.content ?? []) {
        if (typeof c?.text === "string" && !raw) raw += c.text + " ";
        for (const a of c?.annotations ?? []) {
          if (a?.type === "url_citation" && typeof a?.url === "string") {
            sources.push({ title: (a.title ?? hostOf(a.url)), url: a.url });
          }
        }
      }
    }
    const text = cleanFindings(raw);
    if (!text) return null;
    return { engine: "openai", text, sources };
  } catch (e) { console.error("[webResearch] OpenAI failed:", (e as { message?: string })?.message); return null; }
}

async function researchGemini(q: string, mode: ResearchMode, context?: string, ownDomain = ""): Promise<EngineFindings | null> {
  const key = ENV.geminiApiKey;
  if (!key) return null;
  try {
    const model = modelFor.researchGemini();
    const resp = await fetch(`${vendorAddress.geminiGenerate(model)}?key=${key}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: researchPrompt(q, mode, context) }] }], tools: [{ google_search: {} }] }),
    });
    if (!resp.ok) { console.error(`[webResearch] Gemini ${resp.status}`); return null; }
    const data = (await resp.json()) as any;
    const cand = data?.candidates?.[0];
    const text = cleanFindings((cand?.content?.parts ?? []).map((pp: any) => pp?.text ?? "").join(" "));
    if (!text) return null;
    // Gemini's grounding lives in groundingMetadata.groundingChunks[].web.{uri,title}.
    const sources: ResearchSource[] = [];
    for (const chunk of cand?.groundingMetadata?.groundingChunks ?? []) {
      const w = chunk?.web;
      if (w && typeof w.uri === "string") sources.push({ title: (w.title ?? hostOf(w.uri)), url: w.uri });
    }
    return { engine: "gemini", text, sources };
  } catch (e) { console.error("[webResearch] Gemini failed:", (e as { message?: string })?.message); return null; }
}

/**
 * Tavily's query, a SEARCH string, not the instruction the other three engines get.
 *
 * ⚠️ The other engines are chat APIs, so they receive `researchPrompt`: several hundred words
 * of instruction about what to answer and what never to invent. Tavily is a search API. Handing
 * it that block would be handing a search box an essay, and it would match on the instructions
 * rather than the question. It gets the topic and the trade/town instead, which is also why it
 * finds LOCAL sources the others miss.
 */
export function tavilyQuery(topic: string, context?: string): string {
  const t = (topic ?? "").trim();
  return context ? `${t}: ${context}` : t;
}

/**
 * A fourth index, added because the other three kept answering "I found no source".
 *
 * On "what would it take to run paid recording sessions", Perplexity/OpenAI/Gemini returned
 * six bullets of which three were "I found no source listing…". Tavily answered the same
 * question with the Business License Tax Certificate, the building permits, the Certificate of
 * Occupancy and the electrical work, the specifics the owner actually needs. On price it
 * returned Petaluma rates where the others returned Los Angeles comparables.
 *
 * ⚠️ What it is WEAK at, so nobody trusts it more than it deserves:
 *   - NO DATES. Tavily's search results carry no published date, so every source it
 *     contributes arrives undated and neither the freshness filter nor `displayDate` can act
 *     on it. `time_range` still narrows the search, it just isn't visible in the output.
 *   - THIN AUTHORITY. The same probes returned Quora, Instagram and a homerecording.com forum
 *     thread alongside the city pages.
 *   - IT WILL CITE THE OWNER BACK AT THEMSELVES. Asked what studios in town charge, it cited
 *     soundurrow.com, the business asking the question. Its prose is used only when it beats
 *     the other engines on usable-source count, and corroboration still needs a second engine,
 *     so neither of those can be carried by Tavily alone. Excluding the owner's own domain is
 *     a real improvement and is NOT done here.
 *
 * Which is the argument for adding it as a fourth vote rather than a replacement: more
 * independent indexes make the one authority signal we actually have, the same URL found by
 * two of them, mean more.
 */
async function researchTavily(q: string, mode: ResearchMode, context?: string, ownDomain = ""): Promise<EngineFindings | null> {
  if (!ENV.tavilyApiKey) return null;
  try {
    const resp = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${ENV.tavilyApiKey}` },
      body: JSON.stringify({
        query: tavilyQuery(q, context),
        search_depth: "advanced",
        max_results: 8,
        include_answer: "advanced",
        // Same per-mode policy as Perplexity, see RECENCY_BY_MODE for why requirements opts out.
        ...(RECENCY_BY_MODE[mode] ? { time_range: RECENCY_BY_MODE[mode] } : {}),
        // Tavily was the engine caught quoting the owner's own prices back at them.
        ...(ownDomain ? { exclude_domains: [ownDomain] } : {}),
      }),
    });
    if (!resp.ok) { console.error(`[webResearch] Tavily ${resp.status}`); return null; }
    const data = (await resp.json()) as {
      answer?: string;
      results?: { title?: string; url?: string; published_date?: string }[];
    };
    const text = cleanFindings(data?.answer ?? "");
    if (!text) return null;
    const sources: ResearchSource[] = [];
    for (const r of data.results ?? []) {
      if (typeof r?.url === "string") {
        sources.push({ title: (r.title ?? hostOf(r.url)), url: r.url, date: r.published_date });
      }
    }
    return { engine: "tavily", text, sources };
  } catch (e) { console.error("[webResearch] Tavily failed:", (e as { message?: string })?.message); return null; }
}

const RESEARCH_ENGINES = [researchPerplexity, researchOpenAI, researchGemini, researchTavily];

/**
 * Merge what several engines found into one answer with a corroborated source list.
 *
 * ⚠️ Corroboration, NOT re-ranking. A source returned by MORE THAN ONE engine, each drawing
 * on a different index, is the only source-authority signal we can honestly claim: the deep
 * research on this exact problem found no published method for weighting authority or spotting
 * slop, so we do not pretend to. "Two engines independently surfaced this" is checkable and
 * true; a quality score would be invented. Exported pure so the rule is testable without a
 * network call.
 *
 * The prose is taken from ONE engine (the one whose usable sources corroborate best), never
 * stitched together, three spliced answers would be a fourth answer nobody wrote.
 */
export function mergeEngineFindings(results: EngineFindings[], mode: ResearchMode, now = Date.now(), ownDomain = ""): ResearchFindings | null {
  const live = results.filter(Boolean);
  if (!live.length) return null;

  // Count how many DISTINCT engines cited each normalised URL.
  const enginesByUrl = new Map<string, Set<EngineKey>>();
  const repByUrl = new Map<string, ResearchSource>();
  for (const r of live) {
    for (const src of dropUnusableSources(r.sources, mode, now, ownDomain)) {
      const k = urlKey(src.url);
      (enginesByUrl.get(k) ?? enginesByUrl.set(k, new Set()).get(k)!).add(r.engine);
      // Keep the richest representative, one carrying a date we would actually print.
      // A padded copyright year is not richer than nothing; see displayDate.
      const prev = repByUrl.get(k);
      if (!prev || (!displayDate(prev) && displayDate(src))) repByUrl.set(k, src);
    }
  }

  // ⚠️ forEach, not [...map.entries()], this project's tsconfig target predates
  // downlevelIteration, so spreading a Map iterator is a compile error here.
  const merged: ResearchSource[] = [];
  repByUrl.forEach((src, k) => merged.push({ ...src, engines: enginesByUrl.get(k)?.size ?? 1 }));
  // Corroborated first, then dated-recent first, so the strongest evidence leads the list.
  // Recency is judged on the date we would PRINT: a page has not earned the top of the list
  // on the strength of a copyright footer we refuse to show.
  merged.sort((a, b) => ((b.engines ?? 1) - (a.engines ?? 1))
    || (Date.parse(displayDate(b) ?? "") || 0) - (Date.parse(displayDate(a) ?? "") || 0));

  if (!merged.length) return null;

  // Prose from the engine with the most usable sources; longest text breaks a tie.
  const best = [...live].sort((a, b) => {
    const ua = dropUnusableSources(a.sources, mode, now, ownDomain).length;
    const ub = dropUnusableSources(b.sources, mode, now, ownDomain).length;
    return ub - ua || b.text.length - a.text.length;
  })[0];

  return { text: best.text, sources: merged };
}

/**
 * Ask the open web across every configured engine and return one corroborated answer.
 *
 * ⚠️ Fan-out, not a single call. The rest of this product already treats one engine as a
 * lottery (see the GEO probe and the market feed), two runs minutes apart return different
 * pages. Research was the one place still leaning on Perplexity alone; this brings it in
 * line. `allSettled` so one slow or 4xx-ing engine never sinks the answer.
 *
 * Returns null when nothing trustworthy came back, no engine reachable, or (deliberately)
 * no usable sources, so the caller says "I couldn't find solid sources" rather than shipping
 * a paragraph nobody can check.
 */
export async function researchTopic(
  topic: string,
  mode: ResearchMode = "answer",
  context?: string,
  /** The asking business's own website, excluded from its own answer. See isOwnDomain. */
  ownWebsite?: string,
): Promise<ResearchFindings | null> {
  const q = (topic ?? "").trim();
  if (!q) return null;

  const ownDomain = domainOf(ownWebsite);
  const settled = await Promise.allSettled(RESEARCH_ENGINES.map((fn) => fn(q, mode, context, ownDomain)));
  const results: EngineFindings[] = [];
  for (const s of settled) if (s.status === "fulfilled" && s.value) results.push(s.value);

  if (!results.length) {
    console.error("[webResearch] no engine returned anything for", q.slice(0, 60));
    return null;
  }

  const merged = mergeEngineFindings(results, mode, Date.now(), ownDomain);
  if (!merged) {
    console.error("[webResearch] no usable sources survived the filter for", q.slice(0, 60));
    return null;
  }
  const corroborated = merged.sources.filter((x) => (x.engines ?? 1) > 1).length;
  console.log(`[webResearch] ${results.length} engine(s), ${merged.sources.length} source(s), ${corroborated} corroborated for "${q.slice(0, 60)}"`);
  return merged;
}

/**
 * Sources that cannot support the question, dropped before the owner sees them.
 *
 * ⚠️ THIS IS OUR OWN HEURISTIC, not a published practice, deliberately.
 *
 * A deep-research pass on exactly this problem (2026-09-03) came back with NO verified
 * evidence on source-authority weighting or SEO-spam/slop detection, and its strongest
 * finding on the point was negative: every verification result in the literature was
 * validated on clean, curated documents and never against noisy retrieved context, the
 * condition that defines real web research is simply unevaluated. So there is nothing to
 * copy here, and anything clever would be invented rigour.
 *
 * What it fixes is a REAL, observed failure. Asked what venues charge for a function room,
 * a live run cited an Indeed jobs listing, a 2022 newspaper piece about music genres, and a
 * 2006 council facility page. The findings were sound; the citation list was not, and this
 * action's entire value is that the owner can go and check it.
 *
 * Note what does NOT work: term overlap. "Music Venue jobs in San Francisco" and "What music
 * are Bay Area venues playing?" both share words with the topic and both sail through. The
 * signals that actually separate them are the KIND of site and, for a money question, AGE.
 * Two rules, both about things we can check, and nothing about "quality" that we cannot.
 */

/** Sites that answer a different question entirely, never evidence for price or process. */
const WRONG_KIND_OF_SITE =
  /(^|\.)(indeed|glassdoor|ziprecruiter|monster|simplyhired|linkedin|reed|totaljobs)\.(com|co\.uk)$/i;

/** "https://www.soundurrow.com/studio" or "soundurrow.com" → "soundurrow.com". */
export function domainOf(website: string | null | undefined): string {
  const raw = (website ?? "").trim();
  if (!raw) return "";
  try {
    // ⚠️ Case-insensitive scheme test. `startsWith("http")` misses "HTTP://…" from a
    // hand-typed profile field, which then gets prefixed again and parses to the host "http".
    // parse-only: URL scheme
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname
      // parse-only: www in a host
      .replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Is this source the business that ASKED the question?
 *
 * ⚠️ A live run answered "what would it take to run paid recording sessions" partly out of
 * soundurrow.com, the owner's own site, and quoted their own $300-400 membership back at
 * them as evidence of local rates. That is circular in the one way that matters: the whole
 * premise of this module is that every OTHER read in the product looks inward at the
 * business's own records and site, and this is the one that looks out. A finding sourced from
 * the owner's own marketing tells them what they already wrote.
 *
 * Applied in every mode, not just price. Their own site is not evidence of what others
 * charge, nor of what the law requires, nor of whether there is demand.
 *
 * Subdomains count: blog.soundurrow.com is still them.
 */
export function isOwnDomain(url: string, ownDomain: string): boolean {
  const own = (ownDomain ?? "").trim().toLowerCase();
  if (!own) return false;
  const host = hostOf(url).toLowerCase();
  return host === own || host.endsWith(`.${own}`);
}

/**
 * How old a figure may be and still be quoted as a price.
 *
 * Only applied to the "numbers" mode. A 2006 room rate is not a room rate, and presenting
 * one next to this year's is worse than showing one fewer source. Undated sources are KEPT:
 * we cannot prove they are stale, and dropping on an absent field would quietly bin most of
 * the web.
 *
 * ⚠️ ONE year, not the three this used to allow. Perplexity is now asked for a one-year window
 * on price questions (RECENCY_BY_MODE), so a three-year rule could no longer bite on anything
 * it returned. The rule's real job is now the OTHER two engines: OpenAI and Gemini have no
 * recency knob, so this is the only thing stopping a 2023 rate sitting beside a filtered
 * source from last month, which is exactly the mismatch that makes a citation list look wrong.
 */
const MAX_PRICE_AGE_YEARS = 1;

export function dropUnusableSources(
  sources: ResearchSource[],
  mode: ResearchMode,
  now = Date.now(),
  ownDomain = "",
): ResearchSource[] {
  return sources.filter((s) => {
    // parse-only: job-board host names
    if (WRONG_KIND_OF_SITE.test(hostOf(s.url))) return false;
    // The business that asked cannot be a source for its own answer, see isOwnDomain.
    // This is the BACKSTOP: Tavily and Perplexity are told to exclude it at the API, but
    // OpenAI and Gemini have no such knob, so the rule has to hold here too.
    if (isOwnDomain(s.url, ownDomain)) return false;
    if (mode === "numbers" && s.date) {
      const t = new Date(s.date).getTime();
      if (!Number.isNaN(t) && now - t > MAX_PRICE_AGE_YEARS * 365 * 864e5) return false;
    }
    return true;
  });
}

/**
 * The date we are willing to PRINT beside a source, undefined when we do not really know it.
 *
 * ⚠️ Perplexity's `date` is the only date any engine hands us, and a live run on 2026-09-05
 * showed what it is worth. FOUR different cityofpetaluma.org pages all came back "2006-12-31",
 * regus.com came back "2024-01-01" and easyoffices.com "2025-01-01". A whole host sharing one
 * date, and that date landing on January 1st or December 31st, is not publication: it is a
 * YEAR the engine picked up somewhere, a copyright footer, most likely, padded out to a day
 * so it fits a date field.
 *
 * The damage is specific. The City of Petaluma licensing page is exactly the right source
 * for "what licence do I need to open"; it is the stamp saying 2006 that is wrong, and it made
 * a current, authoritative page read as twenty years stale. Deleting the source would have
 * made the answer worse. Deleting the fake date is the fix.
 *
 * So a Jan-1 / Dec-31 value is treated as a year, not a day, and we stop printing it, because
 * we do not know it. The source stays. The cost is losing a real label on the ~0.5% of pages
 * genuinely published on those two days, a trade worth making to stop telling an owner that a
 * live page is from 2006.
 *
 * ⚠️ `dropUnusableSources` above deliberately still reads the RAW `date`. A padded value is
 * useless as a day but honest as a year, and that is all the price-age rule needs, so a 2006
 * room rate is still dropped from a "numbers" answer even though nothing is printed for it.
 */
export function displayDate(s: { date?: string | null }): string | undefined {
  const d = s.date?.trim();
  if (!d) return undefined;
  // parse-only: a placeholder ISO date
  return /-(01-01|12-31)(T|$)/.test(d) ? undefined : d;
}

/** "https://www.ada.org/resources/x" → "ada.org", a readable label when there's no title. */
export function hostOf(url: string): string {
  try {
    // parse-only: www in a host
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 60);
  }
}

/**
 * Render findings the way the run report wants them: first line is the green heading,
 * everything after the blank line is the black-and-white detail box.
 * See `reportSteps` in server/runReport.ts, it splits on that first newline.
 *
 * The topic is Claude's own words and is printed as written. The leads carry no framing of
 * their own ("what it would take to offer ...") that the topic might repeat, so nothing has to
 * be peeled off the topic by pattern (that reader went 10-05).
 */
export function formatFindings(topic: string, mode: ResearchMode, f: ResearchFindings): string {
  const subject = (topic ?? "").trim();
  const lead =
    mode === "numbers"
      ? `Here are the numbers I could find on ${subject}, with where each one came from.`
      : mode === "requirements"
        ? `Here's what I found on ${subject}: what it needs, according to the sources I found.`
        : `Here's what I found on ${subject}, and where each part came from.`;

  return [
    lead,
    ``,
    f.text,
    ``,
    `**Sources**`,
    // ⚠️ Say when a source was corroborated, or the fan-out is invisible.
    //
    // Asking three engines is only worth the money if the owner can SEE which findings two
    // independent searches agreed on, that is the whole authority signal, and it was being
    // computed and then dropped on the floor. "found by 2 searches" rather than "2 engines":
    // the owner does not care how many vendors we called, only how independently a fact was
    // confirmed.
    ...f.sources.map((s) => {
      const n = s.engines ?? 1;
      const seal = n > 1 ? ` · found by ${n} searches` : "";
      // displayDate, not s.date, a padded copyright year gets no parenthesis at all.
      const when = displayDate(s);
      return `• ${s.title}${when ? ` (${when})` : ""}: ${s.url}${seal}`;
    }),
  ].join("\n");
}
