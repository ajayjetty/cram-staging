/**
 * Pages that answer real questions, catalog rows 19 (the FAQ hub, "questions we actually
 * hear") and 38 (Q&A-shaped content, "pages that answer the exact question asked to the
 * engine"). One module: both are "a question, answered only from the business's own words".
 *
 * WHAT WE ADOPTED. The answer-engine guidance is specific and consistent: source the
 * questions from real customer interactions in the customer's own language, answer in
 * 40–60 self-contained words with the question as the heading, and mark it up as FAQPage
 * JSON-LD so an engine can lift it. Generic FAQs written by a model do not get quoted,
 * because they answer questions nobody asked.
 *
 * WHAT WE ADDED, the page is BUILT, not written. Row 19 used to point at the old landing page maker,
 * which hands a topic to a generator: the questions that came back were plausible, not real.
 * Here the section is assembled deterministically from records:
 *
 *  1. Questions come from `collectMaterial`, call summaries, form messages, chat notes,
 *     reviews (server/goalActions/blog.ts, the same source the weekly post uses).
 *  2. Claude groups the lines that ask the same thing, so "do you do kids' lessons" asked by
 *     four callers is one entry that says four people asked it, and the page is ordered by
 *     real demand, which is a fact no hand-written FAQ has.
 *  3. Every answer must be a verbatim sentence from the business's own text (`answerIsReal`).
 *     A question the business's text cannot answer is NOT put on the page with a guess: it
 *     is handed back to the owner as "you're being asked this and we have nothing on file".
 *
 * That last rule is the whole point. The card names the questions we could not answer, which
 * is the most useful output of the step, it tells the owner exactly what to tell us.
 */
import { invokeLLM } from "../_core/llm";
import { getCallLogsByBusinessId, getCustomersByBusinessId, getLeadsByBusinessId, getReviewsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { pageRows } from "../pages";
import { holdPagePublish, makePage } from "../pages";
import { addTurnCard } from "../_core/turnPayload";
import { extractJsonObject } from "../businessContext";
import { ENV } from "../_core/env";
import { answerCorpus, answerIsReal, collectMaterial, type Material } from "./blog";
import { engineQuestions } from "./keywords";
import { keywordMapOf } from "../keywordPlan";
import { geoQueriesOf } from "../geoQueriesStore";
import type { ListCard } from "../../shared/cards";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { couldNotRead, backgroundWriteFailed } from "../notRead";

export type AnswerBiz = {
  id: number; name: string; industry?: string | null;
  knowledgeBase?: string | null; websiteSummary?: string | null; crewMemory?: string | null;
  brandStyleNotes?: string | null; openingHours?: string[]; [k: string]: unknown;
};

/** A line of what customers said, as handed to Claude: the text and where it came from. */
export type AskedLine = { text: string; source?: Material["source"] };

export type Answered = { question: string; answer: string; asks: number; sources: Material["source"][] };
export type Unanswered = { question: string; asks: number; sources: Material["source"][] };

// parse-only: whitespace and case, for whole-title equality
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Pure: Claude's reply turned into answered and unanswered questions. Exported for tests.
 *
 * Claude groups the lines itself: each item names the numbered lines ("from") that ask the
 * same thing, so the count of asks and their sources are read off its grouping, not guessed
 * from shared words. An answer is kept only when it is verbatim in the business's own text.
 */
export function readAnswerItems(
  parsed: { items?: Array<{ question?: unknown; from?: unknown; answerQuote?: unknown }> } | null,
  lines: AskedLine[],
  corpus: string,
): { answered: Answered[]; unanswered: Unanswered[] } {
  const answered: Answered[] = [];
  const unanswered: Unanswered[] = [];
  for (const it of parsed?.items ?? []) {
    const from = (Array.isArray(it?.from) ? it.from : [])
      .map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= lines.length);
    const asked = Array.from(new Set(from)).map((n) => lines[n - 1]);
    const question = (typeof it?.question === "string" ? it.question : "").trim() || asked[0]?.text || "";
    if (!question || !asked.length) continue;
    const sources = Array.from(new Set(asked.map((l) => l.source).filter((x): x is Material["source"] => !!x)));
    const quote = typeof it?.answerQuote === "string" ? it.answerQuote.trim() : null;
    if (answerIsReal(corpus, quote)) {
      // Whole, never cut mid-word (the desk's order 6, the owner's go, 10-14): a public FAQ shows a question and its answer whole.
      answered.push({ question, answer: quote!, asks: asked.length, sources });
    } else {
      unanswered.push({ question, asks: asked.length, sources });
    }
  }
  answered.sort((a, b) => b.asks - a.asks);
  unanswered.sort((a, b) => b.asks - a.asks);
  return { answered, unanswered };
}

/**
 * Claude reads what customers said, groups the lines that ask the same thing, phrases each
 * as a searchable question and quotes the sentence of the business's own text that answers
 * it. One call; the grouping is Claude's.
 */
async function answerFromCorpus(
  biz: AnswerBiz,
  lines: AskedLine[],
  corpus: string,
): Promise<{ answered: Answered[]; unanswered: Unanswered[] }> {
  if (!lines.length) return { answered: [], unanswered: [] };
  // Nothing on file can answer anything: no call, the lines go back to the owner as said.
  if (!corpus.trim()) return { answered: [], unanswered: lines.map((l) => ({ question: l.text, asks: 1, sources: l.source ? [l.source] : [] })) };

  const prompt = `Below are (A) numbered things customers said or asked ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}, and (B) the business's own text.

Find every distinct question in (A), the most-asked first. Lines that ask the same thing in different words are ONE question. A line that asks nothing (a thank-you, a complaint with no question in it) is left out. For each question return an object:
- "question": phrased the way a searcher would type it, one line, ending in "?". Keep the customers' own words where you can.
- "from": the numbers of EVERY line in (A) that asks it.
- "answerQuote": the EXACT sentence from (B) that answers it, copied verbatim. It must read as an answer on its own: a whole sentence, not a fragment and not a run of figures from a price list. If (B) does not answer it that way, "answerQuote": null. Never paraphrase (B), never write an answer of your own, never combine two sentences.

(A) WHAT CUSTOMERS SAID
${lines.map((l, i) => `${i + 1}. ${l.text}`).join("\n")}

(B) THE BUSINESS'S OWN TEXT
"""
${corpus}
"""

Return STRICT JSON only, shaped like this example:
{"items":[{"question":"How much is an hour in the studio?","from":[1,4,7],"answerQuote":"Studio time is $45 an hour, booked online."},{"question":"Is there parking nearby?","from":[2],"answerQuote":null}]}`;
  type Parsed = { items?: Array<{ question?: unknown; from?: unknown; answerQuote?: unknown }> };
  // A failed call, an empty answer or one with no items list throws its direct error (the owner,
  // 10-05); it is never read as "no questions found". An empty list the model returned is its answer.
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You select sentences from given text and never add to it. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const raw = String(resp.choices[0]?.message?.content ?? "").trim();
  if (!raw) throw new Error(`The questions were not read: the AI returned no text (stop reason: ${resp.choices[0]?.finish_reason ?? "none"}).`);
  const parsed = extractJsonObject(raw) as Parsed | null;
  if (!parsed || !Array.isArray(parsed.items)) throw new Error(`The questions were not read: the AI's answer held no items (${raw.slice(0, 200)}).`);
  return readAnswerItems(parsed, lines, corpus);
}

const SOURCE_WORD: Record<Material["source"], string> = { call: "on the phone", form: "on your website", chat: "in chat", review: "in a review" };

/** Pure: the card and the step result for a built page. Exported for tests. */
export function answerPageCard(input: {
  kind: "faq" | "qa";
  page: { title: string; slug: string } | null;
  answered: Answered[];
  unanswered: Unanswered[];
  baseUrl: string;
  totalAsked?: number;
}): { card: ListCard; result: string } {
  const url = input.page ? `${input.baseUrl}/s/${input.page.slug}` : undefined;
  const isFaq = input.kind === "faq";
  const title = input.page
    ? isFaq
      ? `Your FAQ page is drafted, waiting for your yes: ${input.answered.length} question${input.answered.length === 1 ? "" : "s"} customers actually asked`
      : `${input.answered.length} question page${input.answered.length === 1 ? "" : "s"} drafted, waiting for your yes: the exact questions AI search asks about you`
    : input.unanswered.length
      ? `Nothing could be published yet: ${input.unanswered.length} question${input.unanswered.length === 1 ? "" : "s"} need${input.unanswered.length === 1 ? "s" : ""} your answer`
      : isFaq
        ? "No customer questions on file yet"
        : "No engine questions on file yet";

  const rows: ListCard["rows"] = [
    ...input.answered.map((a) => ({
      name: a.question,
      meta: isFaq ? `asked ${a.asks}×${a.sources.length ? ` ${SOURCE_WORD[a.sources[0]]}` : ""}` : "asked of the AI engines",
      right: "answered from your own words",
      tone: "good" as const,
    })),
    ...input.unanswered.map((u) => ({
      name: u.question,
      meta: isFaq ? `asked ${u.asks}×${u.sources.length ? ` ${SOURCE_WORD[u.sources[0]]}` : ""}` : "asked of the AI engines",
      right: "nothing on file to answer it",
      tone: "warn" as const,
    })),
  ];

  const card: ListCard = {
    kind: "list",
    title,
    subtitle: input.page
      ? `goes live at ${url} on your yes · every answer is a sentence from your own profile, quoted, not written by us${input.unanswered.length ? `; ${input.unanswered.length} more ${input.unanswered.length === 1 ? "is" : "are"} being asked that we can't answer yet` : ""}`
      : isFaq
        ? "a page only goes up when your own text answers the question, tell the assistant the answers below and it publishes"
        : "run the keyword map first, or tell the assistant the answers below",
    rows,
    total: input.answered.length + input.unanswered.length,
    rightLabel: "where the answer came from",
    actions: input.unanswered.length
      ? [{ label: `Answer the ${input.unanswered.length} we're missing`, prompt: `Add these answers to what you know about my business, then put them on my FAQ page: ${input.unanswered.map((u) => u.question).join(" ")}` }]
      : input.page
        ? [{ label: "Add another question", prompt: "What else are customers asking? Add it to my FAQ page." }]
        : [],
    note: input.unanswered.length
      ? "A question we can't answer from your own words is left off the page rather than guessed at."
      : undefined,
    agent: "geo_seo",
  };

  const result = [
    title + ".",
    url ? `It goes live at ${url} on your yes; nothing is public until then.` : "",
    ...input.answered.map((a) => `• ${a.question}, answered from your own text${isFaq ? ` (asked ${a.asks}×)` : ""}`),
    ...input.unanswered.map((u) => `• ${u.question}, nothing on file answers this yet`),
  ].filter(Boolean).join("\n");
  return { card, result };
}

/** The FAQ page's own body: the answered questions, verbatim, plus where to find the business. */
function faqSections(answered: Answered[], intro: string) {
  return [
    { type: "rich_text", heading: "Questions we're asked most", body: intro },
    { type: "faq", heading: "Frequently asked", items: answered.map((a) => ({ q: a.question, a: a.answer })) },
    { type: "map_hours" },
  ];
}

async function publishAnswerPage(
  biz: AnswerBiz,
  title: string,
  answered: Answered[],
  targetKeyword: string,
): Promise<{ id: number; title: string; slug: string; held: boolean } | null> {
  if (!answered.length) return null;
  const intro = `These are the questions people actually ask ${biz.name}, with the answers straight from us.`;
  try {
    // Through the page's store (pages.ts): its address made once, unique. A DRAFT, its publish held for his yes (rule 6).
    const site = await makePage(biz.id, {
      templateType: "post", title, slugBase: `${biz.name}-${title}`,
      targetKeyword, metaDescription: `${title}: ${answered[0].answer}`.slice(0, 300),
      heroHeadline: title, heroSubhead: intro, ctaText: "Get in touch",
      sections: faqSections(answered, intro) as never,
      status: "draft",
    });
    const held = await holdPagePublish(biz.id, { id: site.id, title, slug: site.slug }, `Publish the answers page "${title}".`);
    return { id: site.id, title, slug: site.slug, held: held != null };
  } catch (e) {
    console.error("[answerPages] the page was not made:", (e as Error)?.message);
    return null;
  }
}

/** Catalog row 19, the FAQ hub, from what customers actually asked. */
export async function execFaqHub(biz: AnswerBiz, userId: number): Promise<string> {
  // A read that fails stops the hub: nothing is built from half the questions, and a page list unread never publishes a second copy.
  let calls, leads, customers, reviews, pages;
  try {
    [calls, leads, customers, reviews, pages] = await Promise.all([
      getCallLogsByBusinessId(biz.id),
      getLeadsByBusinessId(biz.id),
      getCustomersByBusinessId(biz.id),
      getReviewsByBusinessId(biz.id),
      pageRows(biz.id),
    ]);
  } catch (e) {
    console.error(`[answerPages] biz=${biz.id}: the FAQ material could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your calls, enquiries, customers, reviews and pages");
  }
  const material = collectMaterial({ calls, leads: leads as never, customers: customers as never, reviews: reviews as never });
  const corpus = answerCorpus(biz as never);
  const { answered, unanswered } = await answerFromCorpus(biz, material, corpus);

  const existing = (pages as Array<{ title: string }>).map((p) => norm(p.title));
  const title = `${biz.name}: your questions answered`;
  // parse-only: whole-title equality with a page title we wrote ourselves
  const page = existing.includes(norm(title))
    ? null
    : await publishAnswerPage(biz, title, answered, `${biz.name} questions`);

  const { card, result } = answerPageCard({
    kind: "faq", page, answered, unanswered,
    // parse-only: URL / tel link format
    baseUrl: (ENV.appUrl || "").replace(/\/+$/, ""),
  });
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/microsites", cta: "Open pages" },
    } as never).catch((e) => backgroundWriteFailed("FAQ hub feed line", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "faq_hub_built",
    details: `FAQ hub: ${answered.length} answered from the profile, ${unanswered.length} left for the owner`,
  }).catch((e) => backgroundWriteFailed("FAQ hub activity log", e));
  return result;
}

/** Catalog row 38, one page per question the AI engines are actually asked about them. */
export async function execQaPages(biz: AnswerBiz, userId: number): Promise<string> {
  const [map, frozen] = await Promise.all([keywordMapOf(biz.id), geoQueriesOf(biz.id)]);
  const questions = Array.from(new Set([
    ...engineQuestions(frozen),
    ...(map?.askedOfEngines ?? []),
  ])).filter((q) => q.trim().length > 8);
  let pages: Array<{ title: string }>;
  try { pages = (await pageRows(biz.id)) as Array<{ title: string }>; } catch (e) {
    console.error(`[answerPages] biz=${biz.id}: the pages could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("which pages you already have");
  }
  const done = new Set(pages.map((p) => norm(p.title)));
  const todo = questions.filter((q) => !done.has(norm(q))).slice(0, 2);

  const corpus = answerCorpus(biz as never);
  const { answered, unanswered } = await answerFromCorpus(biz, todo.map((q) => ({ text: q })), corpus);

  // parse-only: URL / tel link format
  const base = (ENV.appUrl || "").replace(/\/+$/, "");
  let firstPage: { title: string; slug: string } | null = null;
  const published: Answered[] = [];
  for (const a of answered) {
    const p = await publishAnswerPage(biz, a.question, [a], a.question);
    if (p) { published.push(a); firstPage = firstPage ?? p; }
  }

  const { card, result } = answerPageCard({ kind: "qa", page: firstPage, answered: published, unanswered, baseUrl: base });
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/microsites", cta: "Open pages" },
    } as never).catch((e) => backgroundWriteFailed("Q&A pages feed line", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "qa_pages_built",
    details: `Q&A pages: ${published.length} drafted (publish held for his yes) of ${questions.length} engine questions, ${unanswered.length} unanswerable from the profile`,
  }).catch((e) => backgroundWriteFailed("Q&A pages activity log", e));
  return result;
}
