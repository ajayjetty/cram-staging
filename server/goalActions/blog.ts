/**
 * The weekly blog, catalog row 18 ("one post per week answering a real customer question").
 *
 * WHAT IT DOES. Finds ONE question a real customer actually asked this business, in a
 * call the receptionist summarised, a form message, a chat with Sam, a review, checks that
 * the business's OWN text actually answers it, and only then writes the answer as a hosted
 * article (template `post`: the answer, a short FAQ, where to find us, no sales sections).
 * The card says where the question came from. On a weekly job it does this once a week;
 * the row's `cadence` puts it on repeat after its first run.
 *
 * WHERE THE QUESTION AND THE ANSWER COME FROM, and never from the model's imagination:
 *  1. the question: the business's own records (call summaries, lead messages, chat-lead
 *     notes, reviews). One model call PICKS a question and quotes the line it came from;
 *     the quote is checked back against the material before it is trusted.
 *  2. the answer: the business's own profile text (knowledge base, website summary, crew
 *     memory, hours). The same call must quote the line that STATES the answer; that quote
 *     is checked against the profile too. No answering line → no post. The step then tells
 *     the owner which question their profile cannot answer, that gap is the useful output,
 *     and a page that says "contact us" in more words is not.
 *  3. with no customer material at all, or no question the model picks: no post, and the
 *     card says so. No template question stands in. A failed model call is told to the
 *     owner as the direct error.
 *
 * Titles of the posts already written are passed in so the same question is not answered
 * twice. Everything else, the copy, the facts scrub, the feed card with the edit link, is
 * `generateMicrosite`, unchanged except for the `post` layout. The post is a DRAFT: its publish is held for his yes
 * (rule 6; pages.ts holdPagePublish), nothing goes public until he says yes.
 */
import { DRAFT_LOOKS } from "../entities/horizontal/draft";
import { invokeLLM } from "../_core/llm";
import { getCallLogsByBusinessId, getCustomersByBusinessId, getLeadsByBusinessId, getReviewsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { pageRows } from "../pages";
import { addTurnCard } from "../_core/turnPayload";
import { backgroundWriteFailed, couldNotRead } from "../notRead";
import { extractJsonObject } from "../businessContext";
import { ENV } from "../_core/env";
import { draftMicrosite, generateMicrosite } from "../routers/microsites";
import { holdPagePublish } from "../pages";
import type { DiffCard, DraftCard, ListCard } from "../../shared/cards";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { forClaude } from "../whichOne";
import { SAM_NO_MESSAGE } from "../samChat";
import { notOnFile, PostRefused, readFigures, type FigureAsked, type FigureSlot } from "../postFigures";
import { linksOf } from "../siteLinks";
import { toolResult, type ToolResult } from "../capabilities/result";

export type BlogBiz = {
  id: number; name: string; industry?: string | null;
  knowledgeBase?: string | null; websiteSummary?: string | null; crewMemory?: string | null; brandStyleNotes?: string | null;
  /** His opening hours as lines (businessRow.ts, from businessHours). */
  openingHours?: string[];
  [k: string]: unknown;
};

export type Material = { source: "call" | "form" | "chat" | "review"; text: string };

// parse-only: whitespace / typography
const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Pure: everything a customer said to this business, tagged by where. Exported for tests. */
export function collectMaterial(input: {
  calls: Array<{ summary?: string | null }>;
  leads: Array<{ message?: string | null; source?: string; micrositeId?: number | null }>;
  customers: Array<{ notes?: string | null; source?: string | null }>;
  reviews: Array<{ reviewText?: string | null }>;
}): Material[] {
  const out: Material[] = [];
  for (const c of input.calls) { const t = clean(c.summary); if (t) out.push({ source: "call", text: t }); }
  for (const l of input.leads) {
    const t = clean(l.message);
    // A page's registration form stores our own stamp as its message ("Registered via microsite: X"), not a question:
    // told apart by the page it came from (micrositeId), never by its words (rule 14, 10-16).
    if (t && l.micrositeId == null) out.push({ source: "form", text: t });
  }
  for (const c of input.customers) {
    if (c.source !== "sam_chat" && c.source !== "receptionist") continue;
    const t = clean(c.notes);
    if (t && t !== SAM_NO_MESSAGE) out.push({ source: "chat", text: t });
  }
  for (const r of input.reviews) { const t = clean(r.reviewText); if (t) out.push({ source: "review", text: t }); }
  return out;
}

/** Pure: the business's own words, the only place an answer may come from. Exported for tests. */
export function answerCorpus(biz: BlogBiz): string {
  const hours = (biz.openingHours ?? []).join(" ");
  return [biz.knowledgeBase, biz.websiteSummary, biz.crewMemory, biz.brandStyleNotes, hours]
    .filter((s): s is string => typeof s === "string" && !!s.trim())
    // parse-only: whitespace / typography
    .join("\n").replace(/\s+/g, " ").trim();
}

export type PickedQuestion = { question: string; quote: string; source: Material["source"]; answerQuote: string | null };

// parse-only: punctuation and case, for the verbatim-quote check
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Pure: the quote the model cites must really be in the material. Exported for tests. */
export function quoteIsReal(material: Material[], quote: string): Material | null {
  const q = norm(quote);
  if (q.length < 12) return null;
  // parse-only: verbatim-quote check: the quote must be copied from the material, no meaning read
  return material.find((m) => norm(m.text).includes(q)) ?? null;
}

/**
 * Pure: the answering line Claude quoted must really be in the business's own text. Exported
 * for tests. Whether it reads as an answer (a whole sentence, not a fragment or a run of
 * figures off a price list) is Claude's reading: the prompts that ask for the quote say so.
 */
export function answerIsReal(corpus: string, quote: string | null | undefined): boolean {
  const q = norm(quote ?? "");
  if (!q) return false;
  // parse-only: verbatim-quote check: the quote must be copied from his own text, no meaning read
  return norm(corpus).includes(q);
}

async function pickQuestion(biz: BlogBiz, material: Material[], corpus: string, alreadyAnswered: string[]): Promise<PickedQuestion | null> {
  if (!material.length) return null;
  const prompt = `Below is (A) what customers have actually said to ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}, tagged by source, and (B) the business's own profile text. Pick ONE question a customer raised, something they asked, wanted to know, or were unsure about, that a short article on the business's website could answer for the next person.

RULES
- The question must be IN the material (A). Do not invent one. If nothing in (A) is a real question or an unmet need, return {"question":null}.
- Quote the exact line (verbatim, 12+ characters) from (A) the question comes from, in "quote".
- Prefer a question that (B) actually ANSWERS. If (B) states the answer, quote the exact sentence from (B) that states it in "answerQuote" (verbatim). It must read as an answer on its own: a whole sentence, not a fragment and not a run of figures from a price list. If (B) only mentions the subject without answering, or says nothing about it, set "answerQuote": null, never paraphrase, never fill in what (B) does not say.
- Phrase "question" the way a searcher would type it, in one line, ending with a question mark.
- Do not pick a question already answered: ${alreadyAnswered.length ? alreadyAnswered.map((t) => `"${t}"`).join(", ") : "(none yet)"}.

(A) WHAT CUSTOMERS SAID
${material.map((m, i) => `${i + 1}. [${m.source}] ${m.text}`).join("\n")}

(B) THE BUSINESS'S OWN TEXT
"""
${corpus}
"""

Return STRICT JSON only: {"question":"...?","quote":"<exact line from A>","answerQuote":"<exact sentence from B>" or null} or {"question":null}`;
  // A failed call throws to the caller, which tells the owner what failed.
  const resp = await invokeLLM({
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You select from given material and never add to it. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const out = (extractJsonObject((resp.choices[0]?.message?.content as string) ?? "") ?? {}) as { question?: unknown; quote?: unknown; answerQuote?: unknown };
  const question = typeof out.question === "string" ? out.question.trim() : "";
  const quote = typeof out.quote === "string" ? out.quote.trim() : "";
  if (!question || !quote) return null;
  const hit = quoteIsReal(material, quote);
  if (!hit) { console.warn(`[blog] model cited a line not in the material, refused: "${quote.slice(0, 80)}"`); return null; }
  if (alreadyAnswered.some((t) => norm(t) === norm(question))) return null;
  const rawAnswer = typeof out.answerQuote === "string" ? out.answerQuote.trim() : null;
  const answerQuote = answerIsReal(corpus, rawAnswer) ? rawAnswer! : null;
  if (rawAnswer && !answerQuote) console.warn(`[blog] model cited an answer not in the profile, treated as unanswered: "${rawAnswer.slice(0, 80)}"`);
  return { question, quote, source: hit.source, answerQuote };
}

const SOURCE_LABEL: Record<Material["source"], string> = { call: "a phone call your receptionist took", form: "a message on one of your page forms", chat: "a chat with Sam on your Live Page", review: "one of your reviews" };

export type BlogOrigin =
  | { kind: "record"; source: Material["source"]; quote: string; answerQuote: string }
  | { kind: "error"; what: string; message: string }
  | { kind: "unanswered"; source: Material["source"]; question: string; quote: string }
  | { kind: "none" };

/** Pure: the card. Exported for tests. */
export function blogCard(
  post: { id: number; title: string; slug: string; held?: boolean } | null,
  origin: BlogOrigin,
  base: string,
): { card: DiffCard | ListCard | null; result: string } {
  if (origin.kind === "unanswered") {
    // The honest output when the profile cannot answer: the question, and where to put the answer.
    const card: ListCard = {
      kind: "list",
      title: "A customer question your profile can't answer yet",
      subtitle: "no post this week, writing one would mean guessing the answer",
      rows: [{ name: origin.question, meta: `from ${SOURCE_LABEL[origin.source]}`, right: "unanswered", tone: "warn" }],
      total: 1,
      note: "Add the answer to your business notes (Settings → About), or tell the assistant, and next week's post writes itself from your words.",
      agent: "geo_seo",
    };
    const result = `No post this week. A customer asked "${origin.question}" (${SOURCE_LABEL[origin.source]}: "${origin.quote}"), and your profile doesn't say, so I didn't write a page that would only guess. Add the answer under Settings → About and next week's post writes itself from your words.`;
    return { card, result };
  }
  if (!post) {
    const why = origin.kind === "error"
      ? `The post was not written: ${origin.what} failed: ${origin.message}`
      : "No customer question on record could be answered by a post (call summaries, form messages, chat notes and reviews were read), so nothing was written. The first customer question that lands will feed next week's post.";
    return { card: null, result: `No post this week. ${why}` };
  }
  if (origin.kind !== "record") return { card: null, result: "No post this week. The post was not written." };
  const from = `From ${SOURCE_LABEL[origin.source]}: "${origin.quote}", answered from your own notes: "${origin.answerQuote}"`;
  const card: DiffCard = {
    kind: "diff",
    title: `New post drafted, waiting for your yes: "${post.title}"`,
    changes: [{ field: "Question answered", after: post.title }, { field: "Where it came from", after: from }],
    links: [{ label: "Read the draft", url: `${base}/s/${post.slug}` }, { label: "Edit the post", link: `/microsites?focus=${post.id}&edit=1` }],
    actions: [{ label: "Publish it", prompt: `Publish the blog post "${post.title}".` }],
    agent: "geo_seo",
  };
  const result = [
    `New post drafted: "${post.title}". It is not public: it goes live at ${base}/s/${post.slug} on your yes${post.held ? " (waiting under Waiting for you)" : ""}.`,
    from,
    "Facts, prices and dates were not invented: the page states only what your profile and records support. Edit it from the Microsites page if you want to change the wording.",
    forClaude(`the post is draft #${post.id}; publish_content with kind "page" and id ${post.id} publishes it on his yes.`),
  ].join("\n");
  return { card, result };
}

export async function execPublishBlogPost(biz: BlogBiz, userId: number): Promise<string> {
  // What the post is written from, and the posts already up: unread, nothing is written or published.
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
    console.error(`[blog] biz=${biz.id}: ${(e as Error)?.message}`);
    return couldNotRead("your calls, enquiries, customers, reviews and the posts already up");
  }
  const alreadyAnswered = (pages as Array<{ templateType?: string; title: string }>).filter((p) => p.templateType === "post").map((p) => p.title);
  const material = collectMaterial({ calls, leads: leads as never, customers: customers as never, reviews: reviews as never });
  const corpus = answerCorpus(biz);
  // parse-only: URL / tel link format
  const base = (ENV.appUrl || "").replace(/\/+$/, "");

  let origin: BlogOrigin = { kind: "none" };
  let picked: PickedQuestion | null = null;
  try {
    picked = await pickQuestion(biz, material, corpus, alreadyAnswered);
  } catch (e: unknown) {
    console.error("[blog] pick:", (e as Error)?.message);
    origin = { kind: "error", what: "picking the customer question", message: (e as Error)?.message ?? String(e) };
  }
  let question: string | null = null;
  let topic: string | null = null;
  if (picked && picked.answerQuote) {
    question = picked.question;
    origin = { kind: "record", source: picked.source, quote: picked.quote, answerQuote: picked.answerQuote };
    topic = `A plain-language article answering this customer question: "${question}". The answer, in the business's own words, is: "${picked.answerQuote}". Open with it, directly. Then what to expect and how to get in touch. No prices or dates unless in the allow-list.`;
  } else if (picked) {
    origin = { kind: "unanswered", source: picked.source, question: picked.question, quote: picked.quote };
  }

  let post: { id: number; title: string; slug: string; held: boolean } | null = null;
  if (question && topic) {
    try {
      // A DRAFT, its publish held for his yes (rule 6; the desk, 10-17): nothing goes public until he says yes.
      const site = await generateMicrosite(biz, "post", question, topic);
      const held = await holdPagePublish(biz.id, { id: site.id, title: question, slug: site.slug }, `This week's blog post: ${question}`);
      post = { id: site.id, title: question, slug: site.slug, held: held != null };
    } catch (e: unknown) {
      console.error("[blog] generate:", (e as Error)?.message);
      origin = { kind: "error", what: "writing the post", message: (e as Error)?.message ?? String(e) };
    }
  }

  const { card, result } = blogCard(post, origin, base);
  if (card && !addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: post ? `/microsites?focus=${post.id}` : "/settings", cta: post ? "Open post" : "Add the answer" },
    } as never).catch((e) => backgroundWriteFailed("the blog card in the feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: post ? "blog_post_drafted" : "blog_post_skipped",
    details: post ? `Blog: "${post.title}" (/s/${post.slug}) from ${origin.kind === "record" ? origin.source : origin.kind}` : `Blog: ${origin.kind === "unanswered" ? `unanswered question "${origin.question}"` : origin.kind === "error" ? `${origin.what} failed: ${origin.message}` : "nothing to write from"}`,
  }).catch((e) => backgroundWriteFailed("the blog activity log", e));
  return result;
}


/* ── draft, don't publish ───────────────────────────────────────────────────── */

/**
 * A blog section as a person would read it, not as the indexer sees it.
 *
 * `flattenSections` in recall.ts produces "heading: X. body: Y. items: a. b" for search,
 * which is the right shape for a search index and the wrong shape for a draft somebody
 * is about to judge. This keeps headings as headings and lets prose be prose.
 */
function readableSections(sections: unknown): string {
  if (!Array.isArray(sections)) return "";
  const out: string[] = [];
  for (const raw of sections) {
    if (!raw || typeof raw !== "object") continue;
    const sec = raw as Record<string, unknown>;
    const heading = typeof sec.heading === "string" ? sec.heading.trim() : "";
    if (heading) out.push(`## ${heading}`);
    if (typeof sec.body === "string" && sec.body.trim()) out.push(sec.body.trim());
    // Lists (features, FAQs, steps) render as bullets; whatever a row calls its text.
    for (const key of ["items", "features", "faqs", "steps", "tiers", "services"]) {
      const list = sec[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === "string") { out.push(`- ${item}`); continue; }
        if (!item || typeof item !== "object") continue;
        const it = item as Record<string, unknown>;
        const line = [it.title, it.question, it.name, it.heading].find((v) => typeof v === "string") as string | undefined;
        const desc = [it.body, it.answer, it.description, it.text].find((v) => typeof v === "string") as string | undefined;
        if (line || desc) out.push(`- ${[line, desc].filter(Boolean).join(": ")}`);
      }
    }
  }
  return out.join("\n\n");
}

/**
 * Write a post the owner can READ before anything goes anywhere.
 *
 * Before this there was no such thing. `publish_blog_post` is band 3, it publishes under
 * the firm's name, so the gate holds it before it writes a word, and it takes no topic,
 * picking its own question from the customer record. "Draft a blog about X" therefore had
 * nowhere to go: the model reached for the landing-page tool instead, which ran twice and
 * changed nothing.
 *
 * This one takes the topic, writes the post, stores it as a draft with no public URL, and
 * hands it over as a `draft` card. Publishing is still the separate, held act.
 */
export async function execDraftBlogPost(
  biz: BlogBiz,
  userId: number,
  args: { topic?: string; lengthWords?: number; figures?: FigureAsked[] },
): Promise<ToolResult> {
  const topic = (args.topic ?? "").trim();
  if (!topic) {
    return toolResult({ answer: `Nothing was drafted.\n\n${forClaude("draft_blog_post needs topic: what the post is about, in his words.")}` });
  }
  // The title is the topic in the owner's words, tidied; the model gets the topic as its
  // brief. A title the model invents is a title the owner did not ask for.
  // Whole, never cut mid-word (the desk's order 6, 10-13).
  const title = topic;

  let site: { id: number; title: string; slug: string } | null = null;
  let body = "";
  let slots: FigureSlot[] = [];
  try {
    // Each figure from its record (postFigures.ts), then the post with them as slots; a refusal is data and nothing is saved.
    slots = await readFigures(biz.id, args.figures ?? []);
    const drafted = await draftMicrosite(biz, "post", title, topic, { slots, lengthWords: args.lengthWords });
    site = { id: (drafted.site as { id: number }).id, title, slug: (drafted.site as { slug: string }).slug };
    body = readableSections(drafted.content.sections);
  } catch (e: unknown) {
    if (e instanceof PostRefused) return toolResult({ answer: "Nothing was saved: the post's figures must each come from one of your records.", data: e.data });
    console.error("[blog] draft:", (e as Error)?.message);
    return toolResult({ answer: `I could not write that one just now: ${(e as Error)?.message ?? "something went wrong"}. Try again in a moment.` });
  }

  const wordCount = body.split(/\s+/).filter(Boolean).length;
  const links = await linksOf(biz.id, "page", site.id);
  const card: DraftCard = {
    kind: "draft",
    look: DRAFT_LOOKS.page,
    title,
    subtitle: "Blog post · not published",
    body,
    wordCount,
    note: "Nothing has been published.",
    links: [...(links.draft ? [{ label: "Read the draft", url: links.draft, icon: "open" as const }] : []), { label: "Open in the editor", link: `/microsites?focus=${site.id}`, icon: "open" }],
    actions: [
      { label: "Publish it", prompt: `Publish the blog post "${title}"` },
      { label: "Rewrite it", prompt: `Rewrite the blog post "${title}"` },
    ],
    agent: "geo_seo",
  };
  addTurnCard(card);

  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "blog_post_drafted",
    details: `Drafted "${title}" (${wordCount} words), not published`,
  } as never).catch((e) => backgroundWriteFailed("the blog draft activity log", e));

  // His length is a floor: the count is said beside it, and a shorter post is said, never cut or held (rule 1).
  const short = args.lengthWords != null && wordCount < args.lengthWords;
  const missing = notOnFile(slots);
  return toolResult({
    answer: `Drafted "${title}", ${wordCount} words${args.lengthWords ? ` (asked: at least ${args.lengthWords}${short ? "; it came out shorter" : ""})` : ""}. It is not published.`
      + `${links.draft ? ` Read the draft: ${links.draft}.` : ""} Once published it is on your blog page.`
      + `${missing.length ? ` Not on file, so the post says "not on file" for: ${missing.map((m) => `${m.of}, ${m.field}`).join("; ")}.` : ""}`
      + `\n\n${forClaude(`the draft is blog post #${site.id}; publish_content with kind "blog" and id ${site.id} publishes it on his yes, and edit_content with the same id changes it.`)}`,
    data: { post: { kind: "page", id: site.id }, links, words: wordCount, ...(args.lengthWords ? { lengthWords: args.lengthWords } : {}), figures: slots.map((s) => ({ kind: s.kind, id: s.id, field: s.field, said: s.said })), notOnFile: missing },
  });
}
