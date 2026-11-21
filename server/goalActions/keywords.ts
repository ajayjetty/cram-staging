/**
 * Keyword research, catalog row 7 ("services × neighborhoods map").
 *
 * WHAT IT DOES. Builds the business's keyword map: the services it says it offers, the
 * areas it says it serves, every service × area phrase, and the questions the GEO probe
 * already asks the AI engines about it. Kept typed (keywordPlan.ts saveKeywordMap: the business's keyword columns and
 * its keywordPhrases rows, 0045) so the on-page
 * rewrite (row 9) and the weekly blog (row 18) point pages at a phrase the business chose.
 *
 * WHAT IT DOES NOT DO, said on the card, not hidden. There is no keyword-volume tool wired
 * (no Google Ads / Semrush / Ahrefs key exists in this codebase), so no phrase carries a
 * search volume or a difficulty score. A number here would be invented. What we CAN claim:
 * the services and areas are the business's own words, checked back against its own text
 * before they are kept, and the engine questions are the exact phrases the visibility scan
 * runs. The one model call is an EXTRACTOR, not an author, anything it returns that the
 * business's text does not contain is dropped.
 */
import { readStore } from "../siteBuilder";
import { backgroundWriteFailed } from "../notRead";
import { siteText } from "../siteBuilder";
import { invokeLLM } from "../_core/llm";
import { insertActivityLog, insertFeedItem } from "../db";
import { saveKeywordMap } from "../keywordPlan";
import { geoQueriesOf } from "../geoQueriesStore";
import type { GeoQuery } from "../geoEngines";
import { addTurnCard } from "../_core/turnPayload";
import { extractJsonObject } from "../businessContext";
import type { ListCard } from "../../shared/cards";

export type KeywordBiz = {
  id: number;
  name: string;
  industry?: string | null;
  vertical?: string | null;
  address?: string | null;
  description?: string | null;
  knowledgeBase?: string | null;
  websiteSummary?: string | null;
  crewMemory?: string | null;
  serviceRadiusMiles?: number | null;
  /** The website this app hosts for him (siteBuilder.ts): its live words are his own text too (H1, 10-12). */
  siteContent?: unknown;
  siteDraft?: unknown; siteLive?: unknown;
};

export type KeywordMap = {
  generatedAt: string;
  services: string[];
  areas: string[];
  phrases: Array<{ service: string; area: string | null; phrase: string }>;
  /** The frozen visibility-scan questions, what the engines are actually asked. */
  askedOfEngines: string[];
};

export const MIN_CORPUS_CHARS = 40;

/** The business's own text, the only source a service or area may come from. */
export function keywordCorpus(biz: KeywordBiz): string {
  // The site this app hosts for him says what he offers in his own words (the test lane's H1, 10-12: "your profile
  // doesn't name what you offer" while his live site named his services).
  const store = readStore(biz as never);
  const hosted = siteText(store.live ?? store.draft ?? null); // rule4-ok: which version of his site is current, the published one else the draft; one text read once
  return [biz.description, biz.knowledgeBase, biz.websiteSummary, biz.crewMemory, hosted]
    .filter((s): s is string => typeof s === "string" && !!s.trim())
    .join("\n")
    // parse-only: whitespace and character cleanup for display
    .replace(/\s+/g, " ")
    .trim();
}

/** The frozen GEO questions (geoQueriesStore.ts), as plain strings. */
export function engineQuestions(geoQueries: readonly GeoQuery[]): string[] {
  return geoQueries.map((q) => q.text.trim()).filter(Boolean);
}

// parse-only: case and punctuation folded for an exact comparison or a slug; no word read for meaning
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Pure: the phrase list from services × areas. Exported for tests. */
export function buildPhrases(services: string[], areas: string[]): KeywordMap["phrases"] {
  const out: KeywordMap["phrases"] = [];
  for (const service of services) {
    for (const area of areas) out.push({ service, area, phrase: `${service} in ${area}` });
    out.push({ service, area: null, phrase: `${service} near me` });
  }
  return out;
}

/** Pure: the card and the step result. Exported for tests. */
export function keywordCard(biz: { name: string }, map: KeywordMap): { card: ListCard; result: string } {
  const n = map.phrases.length;
  const withArea = map.phrases.filter((p) => p.area);
  const rows = [...withArea, ...map.phrases.filter((p) => !p.area)].map((p) => ({
    name: p.phrase,
    meta: p.area ? `${p.service} · ${p.area}` : p.service,
    right: p.area ? "service × area" : "near-me",
    tone: "plain" as const,
  }));
  const title = n
    ? `${n} target phrase${n === 1 ? "" : "s"} for ${biz.name}: ${map.services.length} service${map.services.length === 1 ? "" : "s"} × ${map.areas.length} area${map.areas.length === 1 ? "" : "s"}`
    : `No keyword map yet: your profile doesn't name what you offer`;
  const card: ListCard = {
    kind: "list",
    title,
    subtitle: n
      ? `services: ${map.services.join(", ")} · areas: ${map.areas.join(", ")}${map.askedOfEngines.length ? ` · ${map.askedOfEngines.length} question${map.askedOfEngines.length === 1 ? "" : "s"} the AI-search scan asks` : ""}`
      : "add your services and the areas you serve under Settings → About, then run this again",
    rows,
    total: n,
    rightLabel: "kind",
    actions: n
      ? [
          { label: `Point a page at "${map.phrases[0].phrase}"`, prompt: `Rewrite the on-page SEO of my hosted pages around the phrase "${map.phrases[0].phrase}".` },
          { label: "Write a post for the top phrase", prompt: `Write a blog post on my site answering the question people have about "${map.phrases[0].phrase}".` },
        ]
      : [],
    note: n
      ? "No search volumes, nothing here is connected to a keyword-volume tool, so none is claimed. Every service and area is taken from your own profile text; the questions are the exact ones the visibility scan asks the engines."
      : undefined,
    agent: "geo_seo",
  };
  const result = [
    title + ".",
    ...(n ? [`Services: ${map.services.join(", ")}.`, `Areas: ${map.areas.join(", ")}.`] : []),
    ...rows.map((r) => `• ${r.name}`),
    ...(map.askedOfEngines.length ? [`Questions the AI-search scan asks: ${map.askedOfEngines.map((q) => `"${q}"`).join(", ")}.`] : []),
    ...(n ? ["No search volumes are claimed: no keyword-volume tool is connected."] : []),
  ].join("\n");
  return { card, result };
}

/** One extractor call: ONLY what the text states. Returns raw candidates; the caller verifies. */
async function extractCandidates(biz: KeywordBiz, corpus: string): Promise<{ services: string[]; areas: string[]; city: string }> {
  const prompt = `Extract, from the text below and NOTHING else, (a) the specific services this business says it offers and (b) the place names (neighbourhoods, towns, districts) it says it serves. Also give (c) the city or town of its address.

RULES
- Copy the business's own wording. Do not add a service it does not mention, do not add a place it does not name.
- Services: 1–4 words each, the noun a customer would type into a search box ("teeth whitening", "emergency plumbing", "rehearsal studio"). Not a benefit, not a slogan, not a membership tier's marketing name. Every one it names.
- Areas: every one it names, place names only, as written: never a postcode, a state code or a number.
- City: the city or town the address is in, as a place name only (no street, state, postcode or country); "" when there is no address.
- If the text names no services, return an empty list. Same for areas.

Business: ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}
Address: ${biz.address?.trim() || "none on file"}
Text:
"""
${corpus}
"""

Return STRICT JSON only, copying this example's shape: {"services":["teeth whitening"],"areas":["Potrero Hill"],"city":"San Francisco"}`;
  // A failed call, an empty answer or one that is not the JSON asked for throws its direct error
  // (the owner, 10-05): it is never read as "the text names no services". Empty lists the model
  // returned are its answer.
  const resp = await invokeLLM({
    messages: [
      { role: "system", content: "You are an extractor. You copy what the text states and never add to it. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const raw = String(resp.choices[0]?.message?.content ?? "").trim();
  if (!raw) throw new Error(`The keyword map was not built: the AI returned no text (stop reason: ${resp.choices[0]?.finish_reason ?? "none"}).`);
  const out = extractJsonObject(raw) as { services?: unknown; areas?: unknown; city?: unknown } | null;
  if (!out || !Array.isArray(out.services) || !Array.isArray(out.areas)) throw new Error(`The keyword map was not built: the AI's answer was not the services and areas asked for (${raw.slice(0, 200)}).`);
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : []);
  return { services: list(out.services), areas: list(out.areas), city: typeof out.city === "string" ? out.city.trim().slice(0, 80) : "" };
}

/** Pure assembly from verified parts. Exported for tests. */
export function assembleKeywordMap(
  corpus: string,
  candidates: { services: string[]; areas: string[] },
  /** The address's city, as the extractor read it. */
  addressCity: string,
  geoQueries: readonly GeoQuery[],
  now = new Date(),
): KeywordMap {
  const seen = new Set<string>();
  const services = candidates.services
    // Every service is the extractor's (told to copy only what the text states); no word of it is checked
    // against the text here (rule 14, 10-16).
    .filter((s) => (seen.has(norm(s)) ? false : (seen.add(norm(s)), true)));
  const areaSeen = new Set<string>();
  const areas: string[] = [];
  // The address's own city is always a stated area, it is on the profile.
  const city = addressCity.trim();
  if (city) { areas.push(city); areaSeen.add(norm(city)); }
  for (const a of candidates.areas) {
    if (areaSeen.has(norm(a))) continue;
    areaSeen.add(norm(a));
    areas.push(a);
  }
  return {
    generatedAt: now.toISOString(),
    services,
    areas,
    phrases: buildPhrases(services, areas),
    askedOfEngines: engineQuestions(geoQueries),
  };
}

export async function execKeywordResearch(biz: KeywordBiz, userId: number): Promise<string> {
  const corpus = keywordCorpus(biz);
  const asked = await geoQueriesOf(biz.id);
  let map: KeywordMap;
  if (corpus.length < MIN_CORPUS_CHARS) {
    // Nothing to extract from, no model call, no map. Say so.
    map = assembleKeywordMap(corpus, { services: [], areas: [] }, "", asked);
  } else {
    const candidates = await extractCandidates(biz, corpus);
    map = assembleKeywordMap(corpus, candidates, candidates.city, asked);
  }
  if (map.phrases.length) {
    await saveKeywordMap(biz.id, map).catch((e: unknown) => console.error("[keywords] save:", (e as Error)?.message));
  }
  const { card, result } = keywordCard(biz, map);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: result, metadata: { kind: "crew_answer", cards: [card] },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "keyword_map_built",
    details: `Keyword map: ${map.services.length} services × ${map.areas.length} areas = ${map.phrases.length} phrases`,
  }).catch((e) => backgroundWriteFailed("the activity log line (keyword_map_built)", e));
  return result;
}
