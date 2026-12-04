/**
 * GEO visibility engines, REAL, per-engine AI-search probing.
 *
 * For each engine (ChatGPT/OpenAI, Perplexity, Google-AI/Gemini) we run a few
 * representative search prompts and measure whether the business is actually
 * named in that engine's answer, replacing the old approach where the LLM just
 * made up the scores.
 *
 * KEYS ARE PLATFORM-LEVEL: the platform sets ONE set of OPENAI_API_KEY /
 * PERPLEXITY_API_KEY / GEMINI_API_KEY in the server env, shared across ALL
 * businesses. A business owner just clicks "Run GEO Analysis", they NEVER
 * provide keys and must never see key talk. When a platform key isn't set, that
 * engine reports a neutral "Not analyzed yet" and the free website-readiness
 * baseline still produces a real score. (Gemini also falls back to LLM_API_KEY
 * when that's a Google key.)
 */
import { ENV } from "./_core/env";
import { invokeLLM } from "./_core/llm";
import { recordUsage } from "./_core/usage";
import { extractJsonObject } from "./businessContext";
import { analyzeWebsite, seoReadiness, type WebsiteSignals } from "./website";
import { optionalRead } from "./notRead";
import { modelFor, vendorAddress } from "./_core/models";
import { GEO_VISIBILITY_SAID, type GeoVisibility } from "./entities/horizontal/readings";

type GeoEngineKey = "chatgpt" | "perplexity" | "google_ai";

type EngineProbe = {
  engine: GeoEngineKey;
  label: string;
  status: "ok" | "not_configured" | "error";
  mentions: number;
  total: number;
  /** How it shows the business, a choice of GEO_VISIBILITY (said on screen by GEO_VISIBILITY_SAID). */
  visibility: GeoVisibility;
  bestRank?: number; // best position when the engine returned a ranked list
  brandKnown?: boolean; // did the engine recognize the business by name? (separate from the score)
  queries: { query: string; kind: GeoQueryKind; mentioned: boolean; rank?: number; errored?: boolean }[];
  /** The OTHER businesses this engine named for the discovery queries, the real search rivals. */
  competitors?: { name: string; mentions: number }[];
  error?: string;
};

/**
 * One thing worth doing about the score, and crucially, WHO does it.
 *
 * The report used to be a flat list of advice, which quietly put every item on the owner.
 * But several of them are jobs this platform already does: "gather recent reviews" IS the
 * review-request agent, and "add service pages an engine can quote" IS the microsite
 * builder. Presenting those as homework, next to a button that would do them, is the
 * difference between a report and a crew.
 *
 * `prompt` is the message that makes it happen, so the owner acts by clicking rather than
 * working out how to phrase it.
 */
type GeoAction = {
  text: string;
  /** "crew", we can do this now. "owner", it needs their login, their site, or their call. */
  who: "crew" | "owner";
  /** For crew actions: the chat message that runs it. */
  prompt?: string;
  /** Short button label. */
  label?: string;
};

type GeoResult = {
  geoScore: number;
  /** Each engine's standing, a choice of GEO_VISIBILITY (kept typed: geoAuditReports.*Standing). */
  chatgptVisibility: GeoVisibility;
  perplexityVisibility: GeoVisibility;
  googleAiVisibility: GeoVisibility;
  reportContent: string;
  topIssues: string[];
  quickWins: string[];
  engines: EngineProbe[];
  anyConfigured: boolean;
  /** The queries this run measured against, persist them so the next run is comparable. */
  queries: GeoQuery[];
  /** How many probes the score is built from. Four probes move it in ~8-point steps. */
  sampleSize: number;
  /** How many of those probes named the business. Shown so the score can be checked. */
  observedHits: number;
  /** The same recommendations, but split by who has to do them. */
  actions: GeoAction[];
  /**
   * The businesses the engines named for the discovery queries, most-named first, the real
   * search rivals a customer sees. Empty when no engine is configured or none returned a list.
   */
  searchCompetitors: { name: string; mentions: number }[];
};



function buildRecommendations(
  params: {
    website?: string | null;
    /** Set when we've matched them to a real Google listing, i.e. it exists and is live. */
    googlePlaceId?: string | null;
    /** Reviews on that listing. Distinguishes "no profile" from "profile, thin proof". */
    reviewCount?: number | null;
    /** False when nobody can be asked for a review (Bug 334): no review request is offered. */
    canAskForReviews?: boolean;
  },
  signals: WebsiteSignals | null,
  /** Measured engine visibility, 0-100, or null when no engine ran. */
  engineScore: number | null,
): GeoAction[] {
  const recs: GeoAction[] = [];
  if (!params.website) {
    // No site is not owner homework, building a hosted page IS the crew's tool
    // (a drafted page / the Live Page). The only genuinely-theirs part is telling us
    // about a site that already exists, and that rides in the same sentence.
    recs.push({
      who: "crew",
      text: "There's no website for AI engines to read, so right now they have nothing to quote about you. I can build and host a page that answers for you. Already have a site? Add it in Settings and I'll read that instead.",
      label: "Build me a page",
      prompt: "Build me a page answering the questions customers ask most about what we offer.",
    });
  } else if (signals && !signals.reachable) {
    // We tried and failed. Say so, the alternative was staying silent about the site and
    // then closing with "your site is readable to AI engines", which we had just proved we
    // could not verify. Claiming a check passed when it didn't run is the worst of both.
    recs.push({
      who: "owner",
      text: "We couldn't load your website when we checked. If it's up, it may be blocking automated readers, which also blocks the AI crawlers that cite you.",
    });
  } else if (signals?.reachable) {
    // The machine-readable identity block. This used to be an OWNER row, "Add schema.org
    // structured data (Organization/LocalBusiness + your industry type)…", which failed
    // the product rule twice over: the crew HAS a handler for exactly this
    // (generate_schema_markup writes the block from the profile, puts it on every hosted
    // page, and hands over a ready-made copy for their own site), and no owner knows what
    // those words mean anyway. The card now leads with the outcome and one button; the
    // paste, the only part that is genuinely theirs, is framed as the last step of OUR
    // work, not as their project.
    if (!signals.hasSchemaOrg) {
      recs.push({
        who: "crew",
        text: "AI assistants can't read who you are from your website yet. I'll write the machine-readable signals it needs, your details, your services, your real rating, put them on every page we host for you, and hand you the finished block for your own site, ready to paste or forward to whoever runs it.",
        label: "Add the signals for me",
        prompt: "Add the technical signals my website needs so AI can read it.",
      });
    }
    // Deliberately NOT recommended, to anyone, ever: "add a clear meta description",
    // "publish a sitemap.xml". No handler edits their own site's code, and an owner
    // cannot act on either sentence without a web developer, so per the product rule
    // they are backlog diagnostics (the audit still measures them), never chat cards.
  }

  // Three genuinely different situations, and only one of them is "go claim a listing".
  const hasListing = !!params.googlePlaceId;
  // Its review count as on file; not on file is never said as none (build-1031 Rule 4).
  const reviews = params.reviewCount;
  if (!hasListing) {
    // Claiming a listing needs their Google login. Genuinely theirs.
    recs.push({
      who: "owner",
      text: "Claim and complete your Google Business Profile. It's a top source AI engines cite for local queries, and we couldn't find a live listing for you.",
    });
  } else if (reviews != null && reviews < 25 && params.canAskForReviews !== false) {
    // ...but GETTING the reviews is our job, and we have the customer list to do it.
    recs.push({
      who: "crew",
      text: `Your Google listing is live with ${reviews} review${reviews === 1 ? "" : "s"}. Recent reviews are what AI engines quote, getting to 25+ is the fastest lift here.`,
      label: "Ask my customers for reviews",
      prompt: "Ask my recent customers for a Google review.",
    });
  }
  // With a healthy listing, neither line is a gap, so neither is offered.

  // "Add an FAQ" now requires evidence there isn't one. It used to be unconditional, so a
  // site with an FAQ page linked in its own header was still told to go and build one -
  // advice the owner can disprove in one click, sitting next to advice that was correct.
  //
  // Also suppressed when visibility is already strong: telling a business that every engine
  // surfaces on every discovery query to add an FAQ is filler, and filler beside a high
  // score reads as a contradiction, either the score is wrong or the advice is.
  const strong = typeof engineScore === "number" && engineScore >= 80;
  const faqUnknown = !signals?.reachable; // couldn't look, so don't assert either way
  if (!strong && !faqUnknown && !signals?.hasFaq) {
    // A hosted page IS something we build, the microsite agent does exactly this.
    recs.push({
      who: "crew",
      text: "AI engines quote pages that answer questions plainly. Nothing on your site is marked up as questions and answers for them to cite yet.",
      label: "Build me an FAQ page",
      prompt: "Build me a page answering the questions customers ask most about what we offer.",
    });
  }

  // Only claimable when we actually read the site. Otherwise we'd be certifying a check we
  // never ran.
  if (!recs.length && signals?.reachable && params.canAskForReviews !== false) {
    // Nothing is broken, so the only lever left is more proof. Still something we can do,
    // rather than a pat on the head that leaves the owner with nowhere to click.
    recs.push({
      who: "crew",
      text: "No gaps found, your site is readable to AI engines and they're already naming you. More recent reviews is the one lever that still moves this.",
      label: "Ask my customers for reviews",
      prompt: "Ask my recent customers for a Google review.",
    });
  }
  return recs;
}

/**
 * The website half of topIssues, in the owner's language. Pure and exported for tests.
 *
 * Plain words on purpose: these strings are quoted VERBATIM to the owner (the GEO/SEO
 * page, the audit feed item) and to the chat planner (businessContext geoBlock). The old
 * technical phrasing taught the planner the exact homework vocabulary it then handed the
 * owner as a "Your move" card. The gap stays named; the words describe the outcome, and
 * the fix is the crew's (generate_schema_markup), never an instruction.
 */
function siteTopIssues(website: string | null | undefined, signals: WebsiteSignals | null): string[] {
  const issues: string[] = [];
  if (!website) issues.push("No website for AI engines to cite");
  else if (signals && !signals.reachable) issues.push("Website couldn't be reached");
  else if (signals) {
    if (!signals.hasSchemaOrg) issues.push("The website doesn't carry the machine-readable identity AI engines look for (the crew can generate it)");
    if (!signals.metaDescription) issues.push("The website's pages don't give engines the one-line summary they show under your name");
  }
  return issues;
}

/** One engine's answer to one query, as the probe fetched it. */
type EngineAnswer = { engine: GeoEngineKey; kind: GeoQueryKind; text: string };

/** What Claude read in one answer: is the business named with real knowledge, where, and who else. */
type AnswerReading = { named: boolean; rank?: number; rivals: string[] };

/**
 * Claude reads every engine answer once: whether it names the business with real knowledge
 * of it (an "I couldn't find anything on X" answer echoes the name but is not a citation),
 * the business's position when the answer is a ranked list, and the other businesses it names
 * as options. One call for the whole probe; a failed call throws its own error.
 */
async function readEngineAnswers(answers: EngineAnswer[], selfName: string): Promise<AnswerReading[]> {
  if (!answers.length) return [];
  const numbered = answers.map((a, i) => `### Answer ${i + 1}\n${a.text}`).join("\n\n");
  const resp = await invokeLLM({
    messages: [
      {
        role: "system",
        content:
          `You read AI search answers for the business "${selfName}". For EACH numbered answer return: ` +
          `named: true only when the answer names "${selfName}" (or a clear short form of its name) AND shows real knowledge of it; an answer that says it cannot find, is not familiar with or has no information on the business is false even when it repeats the name. ` +
          "rank: the business's position when the answer is a ranked or numbered list of options and it is in it, otherwise null. " +
          `rivals: the OTHER real businesses the answer offers as options, as their names only. Never "${selfName}" itself, never section headings (Amenities, Pricing, Key Features), attributes, prices, ratings, URLs or descriptive phrases. Empty when there are none. ` +
          "Return STRICT JSON only, one entry per answer, copying this example's shape: " +
          '{"answers":[{"i":1,"named":true,"rank":2,"rivals":["WeWork","Regus"]},{"i":2,"named":false,"rank":null,"rivals":[]}]}',
      },
      { role: "user", content: numbered },
    ],
  });
  const raw = (resp.choices?.[0]?.message?.content as string) ?? "";
  return parseAnswerReadings(raw, answers.length);
}

/** Claude's reply, held to its shape: one reading per answer, by its number. */
function parseAnswerReadings(raw: string, count: number): AnswerReading[] {
  const obj = extractJsonObject(raw) as { answers?: unknown } | null;
  if (!obj || !Array.isArray(obj.answers)) throw new Error("GEO answer read: the model returned no answers list");
  const out: AnswerReading[] = Array.from({ length: count }, () => ({ named: false, rivals: [] }));
  for (const item of obj.answers as any[]) {
    const i = Number(item?.i) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= count) continue;
    const rank = Number(item?.rank);
    out[i] = {
      named: item?.named === true,
      rank: item?.named === true && Number.isInteger(rank) && rank > 0 ? rank : undefined,
      rivals: Array.isArray(item?.rivals)
        ? Array.from(new Set((item.rivals as unknown[]).map((r) => String(r ?? "").trim()).filter((r) => r.length >= 2 && r.length <= 60)))
        : [],
    };
  }
  return out;
}

/** Rivals tallied by how many answers named them, most-named first; every one named, unless a caller asks for fewer. */
function tallyRivals(readings: AnswerReading[], limit?: number): { name: string; mentions: number }[] {
  const tally = new Map<string, { name: string; mentions: number }>();
  for (const r of readings) {
    for (const name of r.rivals) {
      const k = name.toLowerCase();
      const cur = tally.get(k);
      if (cur) cur.mentions++;
      else tally.set(k, { name, mentions: 1 });
    }
  }
  return Array.from(tally.values()).sort((a, b) => b.mentions - a.mentions).slice(0, limit);
}

export type GeoQueryKind = "category" | "intent" | "comparison" | "brand";
export type GeoQuery = {
  text: string;
  kind: GeoQueryKind;
  /** On the first category query: the phrase a customer would write in a review, as Claude gave it. */
  reviewPhrase?: string;
};

/** Extract a clean "City, ST" from a full street address for use in queries. */
export function cityFromAddress(address?: string | null): string {
  const a = (address || "").trim();
  if (!a) return "";
  const parts = a.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    // "123 Main St, Austin, TX 78701" -> city "Austin", state "TX"
    const city = parts[parts.length - 2];
    const state = (parts[parts.length - 1].split(/\s+/)[0] || "").replace(/[^A-Za-z]/g, ""); // parse-only: address format: state letters
    return state ? `${city}, ${state}` : city;
  }
  if (parts.length === 2) return parts.join(", ");
  return parts[0] ?? "";
}

/**
 * Build GROUNDED GEO queries from the business's REAL profile (specific
 * service/niche + city), the way an actual customer would ask an AI assistant,
 * instead of a generic "best <industry>". Returns 4 buyer-intent queries
 * (category/intent/comparison) that do NOT name the business, plus 1 "brand"
 * query that does, the brand query is scored SEPARATELY so it can't inflate the
 * visibility ratio. When the model call fails or returns no category, this
 * throws with the direct error: no stand-in question set is measured instead.
 * Critical for mid/large customers, whose real
 * discovery is by service+region, not a bare industry label.
 */
/**
 * The four questions, written by us, from category + city alone.
 *
 * Deterministic on purpose. These are the measuring instrument: if they change between runs
 * the score is not comparable, and if the model writes them they drift every time.
 */
function strangerQueries(niche: string, city: string): GeoQuery[] {
  const where = city ? ` in ${city}` : "";
  return [
    { kind: "category", text: `What are the best ${niche}${where}?` },
    { kind: "category", text: `Can you recommend some ${niche}${where}?` },
    { kind: "intent", text: `I'm looking for ${niche}${where}, which should I choose and why?` },
    { kind: "comparison", text: `How do the top ${niche}${where} compare?` },
  ];
}

async function composeGeoQueries(input: {
  businessName: string;
  industryLabel: string;
  address?: string | null;
  description?: string | null;
  websiteText?: string | null;
}): Promise<GeoQuery[]> {
  const city = cityFromAddress(input.address);
  const profile = [
    `Name: ${input.businessName}`,
    `Industry (coarse, may be wrong): ${input.industryLabel}`,
    city ? `City: ${city}` : "City: UNKNOWN: no location on file, so do NOT mention or invent any city/area in the queries",
    input.description?.trim() ? `Description: ${input.description.trim()}` : "",
    input.websiteText?.trim() ? `Website content: ${input.websiteText.trim()}` : "",
  ].filter(Boolean).join("\n");

  const resp = await invokeLLM({
    messages: [
      {
        role: "system",
        content:
          "You identify the PLAIN, EVERYDAY NAME for what a business sells, so we can test whether AI assistants recommend them to strangers. " +
          "Read the profile and return the common category term a customer would use who has NEVER heard of this business, the words they'd type knowing only what they need. " +
          'Return STRICT JSON only, copying this example\'s shape: {"niche":"music studios","city":"Petaluma","reviewPhrase":"best music studio in Petaluma"}. ' +
          "RULES FOR niche: 1-3 words, lowercase, plural, an ordinary category anyone would recognise (\"recording studios\", \"dental practices\", \"gyms\", \"wedding photographers\"). " +
          "NEVER use the business's own marketing language, slogans, or distinctive phrasing, no \"creative ecosystem\", no \"membership community\", no \"professional facilities\". " +
          "NEVER stack qualifiers. If the website calls it a \"members' club for adults who play for the love of it\", the niche is \"recording studios\" or \"rehearsal spaces\". " +
          "NEVER include the business's name, and never include the city inside niche. " +
          "city: the city name only, or \"\" if the profile says UNKNOWN. " +
          "reviewPhrase: how a happy customer would naturally say it in a review, \"best <one of the niche> in <city>\" (singular; without the city when it is UNKNOWN). No preamble, JSON only.",
      },
      { role: "user", content: `Business profile:\n${profile}\n\nGenerate the discovery queries as specified.` },
    ],
  });
  const msg = resp.choices[0]?.message as { content?: string; reasoning?: string } | undefined;
  const raw = (msg?.content && msg.content.trim()) ? msg.content : (msg?.reasoning ?? "");
  const parsed = extractJsonObject(raw) as { niche?: unknown; city?: unknown; reviewPhrase?: unknown } | null;
  // The model supplies only the CATEGORY; the server writes the questions.
  //
  // It used to write the questions itself, having been handed 800 characters of the
  // business's own website copy, so it produced "Where can I find a music studio
  // membership with professional facilities in Petaluma?", which is Sound Urrow's
  // marketing text with a question mark on it. Naturally every engine named them, and the
  // score read 100/100. That measured our own phrasing, not their visibility.
  // The category is Claude's, held to the prompt's rules (plain, 1-3 words, never the business's
  // own wording or name): no word list re-judges it here (10-05). Code keeps only its shape.
  const niche = String(parsed?.niche ?? "").trim().toLowerCase().slice(0, 60);
  if (!niche) throw new Error("GEO queries not built: the model returned no category");
  const cityOut = String(parsed?.city ?? "").trim() || city;
  const scored: GeoQuery[] = strangerQueries(niche, cityOut);
  const reviewPhrase = String(parsed?.reviewPhrase ?? "").trim().slice(0, 120);
  if (reviewPhrase) scored[0] = { ...scored[0], reviewPhrase };
  // say-ok: a question put to the AI engines, not words to him
  scored.push({ kind: "brand", text: `What can you tell me about "${input.businessName}"${city ? `, ${city}` : ""}? Is it reputable?` });
  return scored;
}

/**
 * The lower bound of the Wilson score interval, what we can actually defend.
 *
 * WHY THE RAW HIT-RATE IS THE WRONG NUMBER
 *
 * The score used to be `mentions / total`, so twelve probes coming back twelve-for-twelve
 * printed **100/100**. That claims a business is cited by every AI engine for every way a
 * customer could search. Twelve questions cannot support that, flip one and the "certainty"
 * drops 8 points, which is why the score wandered.
 *
 * Wilson answers the honest question: given this many observations, what hit-rate can we be
 * 95% confident is at least true? At 12/12 that's ~0.76, so a flawless run reads 76 rather
 * than 100. That is not pessimism, it is the difference between "we saw no misses" and "you
 * have no misses". Getting nearer 100 requires more evidence, not a luckier draw.
 *
 * ⚠️ This does NOT make the score steadier, and it was a mistake to claim it did. Near a
 * perfect rate the interval is degenerate, so one flipped answer moves the bound MORE than
 * the raw proportion would (about 11 points at 12/12, against 8). Steadiness comes from
 * freezing the queries, see `businesses.geoQueries`, so a flip now means an engine really
 * did change its answer, which is worth 11 points of movement. These are two separate fixes
 * for two separate faults: freezing stops drift, Wilson stops overclaiming.
 */
function wilsonLowerBound(successes: number, n: number, z = 1.96): number {
  if (n <= 0) return 0;
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, Math.min(1, (centre - margin) / denom));
}

function visibilityFromRatio(mentions: number, total: number): GeoVisibility {
  if (total === 0 || mentions === 0) return "not_found";
  const r = mentions / total;
  if (r <= 0.34) return "rarely_mentioned";
  if (r <= 0.67) return "sometimes_mentioned";
  return "frequently_cited";
}

// ── Per-engine callers, each returns the engine's answer text ────────────────
async function askGemini(query: string): Promise<string> {
  const key = ENV.geminiApiKey;
  const model = modelFor.geoGemini();
  const url = `${vendorAddress.geminiGenerate(model)}?key=${key}`;
  const began = Date.now();
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: query }] }], tools: [{ google_search: {} }] }),
  });
  if (!resp.ok) throw new Error(`Gemini ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  // Counted: tokens plus the search-grounding charge (an estimate at list price).
  recordUsage(model, data?.usageMetadata?.promptTokenCount ?? 0, 0, data?.usageMetadata?.candidatesTokenCount ?? 0, { ms: Date.now() - began, feature: "geo", feeUsd: 0.035 });
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p: any) => p?.text ?? "").join(" ");
}

async function askOpenAI(query: string): Promise<string> {
  const model = modelFor.geoOpenAi();
  const began = Date.now();
  const resp = await fetch(vendorAddress.openAiResponses(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ENV.openaiApiKey}` },
    body: JSON.stringify({ model, tools: [{ type: "web_search_preview" }], input: query }),
  });
  if (!resp.ok) throw new Error(`OpenAI ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  recordUsage(model, data?.usage?.input_tokens ?? 0, 0, data?.usage?.output_tokens ?? 0, { ms: Date.now() - began, feature: "geo", feeUsd: 0.025 });
  if (typeof data?.output_text === "string" && data.output_text.trim()) return data.output_text;
  let text = "";
  for (const item of data?.output ?? []) {
    for (const c of item?.content ?? []) {
      if (typeof c?.text === "string") text += c.text + " ";
    }
  }
  return text;
}

async function askPerplexity(query: string): Promise<string> {
  const model = modelFor.geoPerplexity();
  const began = Date.now();
  const resp = await fetch(vendorAddress.perplexityChat(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${ENV.perplexityApiKey}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: query }] }),
  });
  if (!resp.ok) throw new Error(`Perplexity ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const data = (await resp.json()) as any;
  recordUsage(model, data?.usage?.prompt_tokens ?? 0, 0, data?.usage?.completion_tokens ?? 0, { ms: Date.now() - began, feature: "geo", feeUsd: 0.005 });
  return data?.choices?.[0]?.message?.content ?? "";
}

const ENGINES: { key: GeoEngineKey; label: string; configured: () => boolean; ask: (q: string) => Promise<string> }[] = [
  { key: "chatgpt", label: "ChatGPT (OpenAI)", configured: () => !!ENV.openaiApiKey, ask: askOpenAI },
  { key: "perplexity", label: "Perplexity", configured: () => !!ENV.perplexityApiKey, ask: askPerplexity },
  {
    key: "google_ai",
    label: "Google AI (Gemini)",
    configured: () => !!ENV.geminiApiKey,
    ask: askGemini,
  },
];

/** One query's raw outcome: the engine's answer text, or the error that stopped it. */
type Fetched = { query: string; kind: GeoQueryKind; answer?: string; errored?: boolean };
type EngineFetch = { e: { key: GeoEngineKey; label: string }; status: EngineProbe["status"]; error?: string; fetched: Fetched[] };

/** Ask one engine every query. Reading the answers is Claude's, in readEngineAnswers. */
async function fetchEngine(e: (typeof ENGINES)[number], queries: GeoQuery[]): Promise<EngineFetch> {
  if (!e.configured()) {
    // Platform key not set yet (platform-side, not the business's concern), show a
    // neutral label, never anything about API keys.
    return { e, status: "not_configured", fetched: [] };
  }
  let firstError: string | undefined;
  const fetched = await Promise.all(
    queries.map(async (gq): Promise<Fetched> => {
      try {
        return { query: gq.text, kind: gq.kind, answer: await e.ask(gq.text) };
      } catch (qErr) {
        // A single failed query doesn't fail the engine, but record + LOG the
        // reason. Without this, a present-but-broken key (401, quota, wrong
        // model) silently scored 0 and was indistinguishable from a real
        // "not mentioned". The log is backend-only; owners never see it.
        const msg = qErr instanceof Error ? qErr.message : String(qErr);
        if (!firstError) firstError = msg;
        console.warn(`[GEO] ${e.key} query failed: ${msg}`);
        // `errored` so a throttled query (Perplexity 429) is EXCLUDED from the score below,
        // not counted as "not found", a rate-limited engine must not look like a business
        // nobody has heard of.
        return { query: gq.text, kind: gq.kind, errored: true };
      }
    }),
  );
  // If EVERY query failed, the engine is genuinely broken (bad key / quota /
  // network), report it as an error (not a misleading "0 mentions") so we can
  // tell "key present but failing" apart from "key not set".
  if (fetched.length > 0 && fetched.every((f) => f.errored)) {
    console.warn(`[GEO] ${e.key}: all ${fetched.length} queries failed, reporting engine error (${firstError})`);
    return { e, status: "error", error: firstError, fetched: [] };
  }
  return { e, status: "ok", fetched };
}

/** One engine's score, from Claude's reading of each answer (aligned with `f.fetched`). */
function scoreEngine(f: EngineFetch, readings: (AnswerReading | undefined)[]): EngineProbe {
  const { e } = f;
  if (f.status !== "ok") {
    return { engine: e.key, label: e.label, status: f.status, mentions: 0, total: 0, visibility: "not_analyzed", queries: [], ...(f.error ? { error: f.error } : {}) };
  }
  const results = f.fetched.map((q, i) => {
    const r = readings[i];
    return { query: q.query, kind: q.kind, mentioned: !!r?.named, rank: r?.rank, ...(q.errored ? { errored: true } : {}) };
  });
  // Visibility is measured over the DISCOVERY queries only (category/intent/
  // comparison). The self-naming "brand" query is reported separately so it
  // can't inflate the score, it only tells us whether the engine knows the
  // business exists at all.
  // Score over the DISCOVERY queries that actually ran, errored ones (throttled/timed out)
  // are excluded so a partial rate-limit can't drag the score toward "Not Found".
  const scored = results.filter((r) => r.kind !== "brand" && !r.errored);
  const denom = scored.length || results.filter((r) => r.kind !== "brand").length || results.length;
  const mentions = scored.filter((r) => r.mentioned).length;
  const ranks = scored.map((r) => r.rank).filter((r): r is number => typeof r === "number");
  const bestRank = ranks.length ? Math.min(...ranks) : undefined;
  const brandResults = results.filter((r) => r.kind === "brand");
  const brandKnown = brandResults.length ? brandResults.some((r) => r.mentioned) : undefined;
  // Only DISCOVERY answers name rivals; the brand query is "tell me about <self>".
  const competitors = tallyRivals(
    f.fetched.map((q, i) => (q.kind !== "brand" ? readings[i] : undefined)).filter((r): r is AnswerReading => !!r),
  );
  return { engine: e.key, label: e.label, status: "ok", mentions, total: denom, visibility: visibilityFromRatio(mentions, denom), bestRank, brandKnown, queries: results, competitors };
}

function buildReport(
  params: { businessName: string; industryLabel: string; website?: string | null },
  engines: EngineProbe[],
  geoScore: number,
  queries: GeoQuery[],
  readiness: { score: number; checks: { label: string; pass: boolean }[] },
  signals: WebsiteSignals | null,
  recs: GeoAction[],
): string {
  const lines: string[] = [];
  lines.push(`## GEO visibility report: ${params.businessName}`);
  lines.push(`**Overall score: ${geoScore}/100.**`);
  lines.push("");

  // ── Free: website AI-readiness ──
  lines.push("### Website & AI-readiness");
  if (!params.website) {
    lines.push("- No website on file, add one so AI engines have something to cite.");
  } else if (!signals?.reachable) {
    lines.push(`- ⚠️ Couldn't fetch ${params.website}${signals?.error ? ` (${signals.error})` : ""}.`);
  } else {
    lines.push(`Readiness ${readiness.score}/100:`);
    for (const c of readiness.checks) lines.push(`- ${c.pass ? "✅" : "❌"} ${c.label}`);
  }
  lines.push("");

  // ── Paid (if connected): actual AI-engine visibility ──
  lines.push("### AI-search visibility");
  const anyOk = engines.some((e) => e.status === "ok");
  if (!anyOk) {
    lines.push("- AI-engine visibility hasn't been analyzed yet. It will appear here automatically.");
  }
  for (const e of engines) {
    if (e.status === "ok") {
      const brand = e.brandKnown === undefined ? "" : ` · ${e.brandKnown ? "knows your business by name" : "doesn't recognize your business yet"}`;
      lines.push(`- **${e.label}:** ${GEO_VISIBILITY_SAID[e.visibility]}, named in ${e.mentions}/${e.total} discovery queries${e.bestRank ? `, listed #${e.bestRank} among recommendations` : ""}${brand}`);
    } else {
      lines.push(`- **${e.label}:** Not analyzed yet`);
    }
  }
  if (anyOk) {
    lines.push("");
    lines.push("Discovery queries tested (how a customer would search, your name is never included):");
    queries.filter((q) => q.kind !== "brand").forEach((q) => lines.push(`- "${q.text}"`));
  }
  lines.push("");

  // ── What to do about it, split by who does it ──
  // Two headings rather than one list. A flat list silently made every item the owner's
  // job, including the ones we were about to offer to do for them.
  const mine = recs.filter((r) => r.who === "crew");
  const theirs = recs.filter((r) => r.who === "owner");
  if (mine.length) {
    lines.push("### I can do these for you");
    // Each is also one of the report's own actions (`actions` below), a button that sends its sentence: no words for him to type here.
    mine.forEach((r) => lines.push(`- ${r.text}`));
    lines.push("");
  }
  if (theirs.length) {
    lines.push("### Only you can do these");
    theirs.forEach((r) => lines.push(`- ${r.text}`));
  }
  return lines.join("\n");
}

/**
 * Run the live GEO analysis across all three engines and compute a transparent
 * score (average mention-rate across the engines that actually ran).
 */
export async function runGeoEngines(params: {
  businessName: string;
  industryLabel: string;
  location?: string | null;
  website?: string | null;
  description?: string | null;
  /** Their real Google listing, when we've matched one. Suppresses "go claim a listing". */
  googlePlaceId?: string | null;
  /** Reviews on that listing, the difference between "no profile" and "thin proof". */
  reviewCount?: number | null;
  /** False when nobody can be asked for a review (Bug 334). */
  canAskForReviews?: boolean;
  /**
   * The queries this business was measured against last time.
   *
   * Supplied, they are REUSED verbatim. This is what makes two runs comparable: the score
   * then moves only when the engines' answers change, not because a fresh LLM invented a
   * different set of questions. Without it the same business scored 75 and then 95 minutes
   * apart, having done nothing at all.
   */
  frozenQueries?: GeoQuery[] | null;
}): Promise<GeoResult> {
  // Scrape the website FIRST so its content can ground the query generation
  // (the queries should reflect what the business actually does, not a coarse
  // industry label), then build grounded queries, then probe the engines.
  const signals = params.website ? (await analyzeWebsite(params.website).catch((e) => optionalRead("the website scan for the AI visibility check", e))) ?? null : null;
  const reusable = Array.isArray(params.frozenQueries) && params.frozenQueries.length >= 3 ? params.frozenQueries : null;
  if (reusable) console.log(`[GEO] reusing ${reusable.length} frozen queries, score stays comparable to the last run`);
  const queries = reusable ?? await composeGeoQueries({
    businessName: params.businessName,
    industryLabel: params.industryLabel,
    address: params.location,
    description: params.description,
    websiteText: signals?.textSample,
  });
  const fetches = await Promise.all(ENGINES.map((e) => fetchEngine(e, queries)));

  // Claude reads every answer once: named with real knowledge, its rank, and the rivals named.
  // A failed call throws its own error; no word list stands in for it (the owner, 10-05).
  const all: EngineAnswer[] = [];
  const at = fetches.map((f) => f.fetched.map((q) => (q.answer === undefined ? -1 : all.push({ engine: f.e.key, kind: q.kind, text: q.answer }) - 1)));
  const readings = await readEngineAnswers(all, params.businessName);
  const engines = fetches.map((f, fi) => scoreEngine(f, at[fi].map((i) => (i < 0 ? undefined : readings[i]))));
  const searchCompetitors = tallyRivals(readings.filter((_, i) => all[i].kind !== "brand"));
  const readiness = signals ? seoReadiness(signals) : { score: 0, checks: [] };

  const ok = engines.filter((e) => e.status === "ok");
  const enginesRan = ok.length > 0;
  // Pooled across engines, then bounded, NOT an average of per-engine rates.
  //
  // Averaging the rates threw away the sample size: three engines each going 4-for-4 scored
  // identically to three engines each going 1-for-1, though one is four times the evidence.
  // Pooling the raw counts lets the bound widen or tighten with the evidence we actually have.
  const totalProbes = ok.reduce((s, e) => s + e.total, 0);
  const totalHits = ok.reduce((s, e) => s + e.mentions, 0);
  const engineScore = enginesRan && totalProbes > 0 ? Math.round(100 * wilsonLowerBound(totalHits, totalProbes)) : null;

  // Site readiness only counts when we actually reached the site.
  //
  // A transient fetch failure used to score readiness as a hard ZERO and blend it in at 40%,
  // so the same business read 86 on one run and 46 on the next, a 40-point drop caused by
  // one HTTP timeout, while all three engines still reported "Frequently Cited" right beside
  // it. An owner seeing that concludes the number is random, and they're right to.
  //
  // Unreachable is UNKNOWN, not zero. When we couldn't look, the score rests on what we did
  // measure, engine visibility, and the report says the site couldn't be reached, which is
  // the actionable fact.
  const siteMeasured = !!signals?.reachable;
  const geoScore =
    engineScore !== null && siteMeasured
      ? Math.round(0.6 * engineScore + 0.4 * readiness.score)
      : engineScore !== null
        ? engineScore
        : // No engines connected either: we haven't measured visibility at all, so we must
          // NOT show a strong score off readiness alone, scale it down (a flawless site
          // caps ~60) and the report frames it as pending engine measurement.
          Math.round(0.6 * readiness.score);

  const recommendations = buildRecommendations(params, signals, engineScore);
  const byKey = (k: GeoEngineKey) => engines.find((e) => e.engine === k)!;
  const topIssues: string[] = siteTopIssues(params.website, signals);
  for (const e of engines) {
    if (e.status === "ok" && e.visibility === "not_found") topIssues.push(`Not surfaced by ${e.label}`);
  }
  if (topIssues.length === 0) topIssues.push("Maintain and build on current visibility");

  return {
    geoScore,
    chatgptVisibility: byKey("chatgpt").visibility,
    perplexityVisibility: byKey("perplexity").visibility,
    googleAiVisibility: byKey("google_ai").visibility,
    reportContent: buildReport(params, engines, geoScore, queries, readiness, signals, recommendations),
    topIssues,
    // Kept as plain strings for the existing report pages and the audit tool, which read
    // quickWins directly. `actions` carries the same items with their ownership attached.
    quickWins: recommendations.map((r) => r.text),
    actions: recommendations,
    engines,
    searchCompetitors,
    anyConfigured: enginesRan,
    queries,
    // Total probes behind the score. Surfaced so the caller can be honest about precision:
    // four probes across three engines means the score can only land on multiples of ~8,
    // and presenting it as though it were a continuous measurement overstates what we know.
    sampleSize: totalProbes,
    observedHits: totalHits,
  };
}
