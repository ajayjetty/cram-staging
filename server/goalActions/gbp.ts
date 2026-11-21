/**
 * The Google Business Profile connection, priority §4, catalog rows 14 (weekly posts) and
 * 15 (Q&A seeding), plus the connection step itself.
 *
 * WHY THIS IS THE ONE INTEGRATION ON THE LIST. Every pilot vertical lives on its Google
 * listing. The product already reads reviews from it and drafts replies, and then tells the
 * owner to go paste the reply themselves, because nothing here could write. A dentist asks
 * "connect my Google listing so it just posts" in week one, and "we can't" is not an answer.
 *
 * WHAT WE ADOPTED, from how the listing actually rewards attention:
 *  - **Posts expire after seven days.** That single fact decides the shape: row 14 is a
 *    WEEKLY job, not a one-off step, because a listing with a stale post ranks like a
 *    listing with no post. The cadence is the tactic.
 *  - **Post what is already true.** The content comes from a live offer, else the newest
 *    Live Page block, else a published page, never a model asked to think of something to
 *    say. A listing post is public, permanent-ish, and quoted by AI Overviews.
 *  - **Seed the Q&A with real questions, in the customer's own words.** The guidance is 10–15
 *    seeded questions; ours come from `collectMaterial` (calls, forms, chats, reviews), the
 *    same source the blog uses, and an answer is only offered when the business's own text
 *    already contains it (`answerIsReal`). No invented policy on a public listing.
 *
 * ⚠️ THREE HONEST STATES, and the card says which. Keys unset (ours to fix) → blocked.
 * Keys set but the listing not connected (theirs, one click) → an owner step. Connected →
 * the real thing. Nothing here ever reports "posted" for a draft: posting happens on the
 * owner's approval (server/routers.ts, the tasks approve mutation) and only a 2xx from
 * Google flips a row to posted.
 */
import { backgroundWriteFailed } from "../notRead";
import { ENV } from "../_core/env";
import {
  getCallLogsByBusinessId,
  getCustomersByBusinessId,
  getLeadsByBusinessId,
  getReviewsByBusinessId,
  getTasksByBusinessId,
  insertActivityLog,
  insertAiTask,
  insertFeedItem,
} from "../db";
import { pageRows } from "../pages";
import { liveOffers } from "../offers";
import { liveBlocks } from "../livePage";
import { addTurnCard } from "../_core/turnPayload";
import { fetchGmbQuestions, gmbConnected } from "../gmb";
import { answerIsReal, collectMaterial } from "./blog";
import { invokeLLM } from "../_core/llm";
import { extractJsonObject } from "../businessContext";
import type { BlockedCard, ListCard, ReadoutCard } from "../../shared/cards";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { forClaude } from "../whichOne";
import { registerHoldRefusal } from "../holdNotes";

export type GbpBiz = {
  id: number; name: string; industry?: string | null; description?: string | null; knowledgeBase?: string | null;
  phone?: string | null; website?: string | null;
  gmbAccessToken?: string | null; gmbRefreshToken?: string | null; gmbAccountId?: string | null;
  gmbLocationId?: string | null; gmbConnectedAt?: Date | string | null;
};

export type GbpState = "no_keys" | "not_connected" | "connected";

/** Which of the three honest states this business is in. Exported for tests. */
export function gbpState(biz: GbpBiz, hasKeys = !!(ENV.googleClientId && ENV.googleClientSecret)): GbpState {
  if (!hasKeys) return "no_keys";
  return gmbConnected(biz) ? "connected" : "not_connected";
}

/** Pure: the card for a business that cannot post yet, and why. Exported for tests. */
export function blockedCard(state: Exclude<GbpState, "connected">, what: string): BlockedCard {
  return {
    kind: "blocked",
    title: state === "no_keys"
      ? `${what} needs our Google connection, which isn't live yet`
      : `${what} needs your Google Business Profile connected`,
    needs: state === "no_keys"
      ? "Google Business Profile posting. We're waiting on Google to approve our API access"
      : "Google Business Profile, connect it on the Reputation page (one click, it's your listing)",
    wouldDo: "Reply to reviews on Google, post your offers and updates to the listing every week, and answer the questions people ask on it, all from your approval, none of it by hand.",
    agent: "reputation",
  };
}

// ── The connection step ────────────────────────────────────────────────────────

/**
 * WHAT WORKS TODAY WHILE GOOGLE HAS NOT APPROVED OUR ACCESS (the bridge, 10-06). Connecting was
 * offered and held for his yes, and the yes could lead nowhere: with no access from Google there
 * is no listing to link. A fact for Claude, said the same from the hold and from the tool.
 */
export const GBP_NOT_APPROVED = "Connecting a Google Business Profile is not available: Google has not approved our access to its Business Profile API, so there is nothing to connect, at his end or ours. "
  + "What works today without it: replies to his Google reviews are drafted here for him to post on Google himself.";

// Not held while Google has not approved our access: a yes could run nothing (holdNotes.ts).
registerHoldRefusal("connect_google_business", async () => (gbpState({ id: 0, name: "" }) === "no_keys"
  ? `Not held: nothing ran. ${forClaude(`${GBP_NOT_APPROVED} Do not offer to connect it; say this as it is.`)}`
  : null), "not_approved");

export async function execConnectGoogleBusiness(biz: GbpBiz, userId: number): Promise<string> {
  const state = gbpState(biz);
  if (state !== "connected") {
    const card = blockedCard(state, "Posting to your Google listing");
    if (!addTurnCard(card)) {
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "reputation",
        content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/reputation", cta: "Open Reputation" },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }
    const line = state === "no_keys"
      ? `Nothing was connected. ${forClaude(`${GBP_NOT_APPROVED} Do not offer to connect it.`)}`
      : `Your Google listing isn't connected yet. Open the Reputation page and press "Connect Google Business". It's your listing, so it takes your Google sign-in. Once it's on, I can post your review replies, a weekly update, and answers to the questions people ask there.`;
    await insertActivityLog({
      businessId: biz.id, actorType: "ai", actorId: userId, action: "gbp_connect_checked",
      details: `Google Business Profile: ${state}`,
    }).catch((e) => backgroundWriteFailed("the activity log line (gbp_connect_checked)", e));
    return line;
  }

  // Connected: say what it can now do, measured from the listing's own records.
  const [reviews, questions] = await Promise.all([
    getReviewsByBusinessId(biz.id),
    fetchGmbQuestions(biz),
  ]);
  const google = (reviews as Array<{ platform?: string | null }>).filter((r) => (r.platform ?? "google") === "google");
  const unanswered = questions.filter((q) => !q.answered).length;
  const card: ReadoutCard = {
    kind: "readout",
    title: "Your Google listing is connected",
    tiles: [
      { value: String(google.length), label: "Reviews synced", sub: "from your listing", tone: google.length ? "good" : "plain" },
      { value: String(questions.length), label: "Questions on the listing", sub: unanswered ? `${unanswered} unanswered` : "all answered", tone: unanswered ? "gap" : "good" },
      { value: "on", label: "Replies post to Google", sub: "when you approve them", tone: "good" },
      { value: "weekly", label: "Listing posts", sub: "drafted for your yes", tone: "good" },
    ],
    line: `Connected${biz.gmbConnectedAt ? ` since ${new Date(biz.gmbConnectedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}. Approving a drafted reply now posts it to the review on Google instead of leaving you to paste it.`,
    actions: [
      { label: "Draft this week's listing post", prompt: "Draft a post for my Google Business Profile." },
      ...(unanswered ? [{ label: `Answer the ${unanswered} open question${unanswered === 1 ? "" : "s"}`, prompt: "Answer the questions on my Google Business Profile." }] : []),
    ],
    agent: "reputation",
  };
  addTurnCard(card);
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "gbp_connect_checked",
    details: `Google Business Profile connected: ${google.length} reviews, ${questions.length} questions (${unanswered} unanswered)`,
  }).catch((e) => backgroundWriteFailed("the activity log line (gbp_connect_checked)", e));
  return `Your Google listing is connected: ${google.length} review${google.length === 1 ? "" : "s"} synced${questions.length ? `, ${questions.length} question${questions.length === 1 ? "" : "s"} on it (${unanswered} unanswered)` : ""}. Replies you approve now post straight to Google.`;
}

// ── Row 14: the weekly listing post ────────────────────────────────────────────

export type PostSource = { summary: string; from: string; ctaType?: "LEARN_MORE" | "CALL"; ctaUrl?: string; topicType?: "STANDARD" | "OFFER" };

/**
 * Pure: the post a record says, its own words (step 6, the owner's order 10-21: which record is Claude's, by its id; the
 * offer first, then the newest block, then a page was code's choice and is gone). Nothing invented: only what it published.
 */
export function postSourceOf(input:
  | { kind: "offer"; offer: { title: string; description?: string | null; discountValue?: string | null } }
  | { kind: "block"; block: { title?: string; body?: string } }
  | { kind: "page"; page: { title: string; slug: string; heroSubhead?: string | null } },
  appUrl: string, /** His site's home address (0174: /<siteSlug>, sitePublic.ts). */ homeUrl: string): PostSource | null {
  if (input.kind === "offer") {
    const { offer } = input;
    const value = (offer.discountValue ?? "").trim();
    const body = (offer.description ?? "").trim();
    return {
      // parse-only: display: the offer's value is not printed twice; nothing is decided
      summary: [offer.title.trim(), value && !offer.title.includes(value) ? value : "", body].filter(Boolean).join(", "),
      from: `your live offer "${offer.title.trim()}"`,
      ctaType: "LEARN_MORE", ctaUrl: homeUrl, topicType: "OFFER",
    };
  }
  if (input.kind === "block") {
    const { block } = input;
    const summary = [block.title?.trim(), block.body?.trim()].filter(Boolean).join(", ");
    return summary ? { summary, from: `the block "${block.title?.trim() || summary.slice(0, 40)}" on your Live Page`, ctaType: "LEARN_MORE", ctaUrl: homeUrl, topicType: "STANDARD" } : null;
  }
  const { page } = input;
  return {
    summary: [page.title.trim(), (page.heroSubhead ?? "").trim()].filter(Boolean).join(", "),
    from: `your page "${page.title.trim()}"`,
    ctaType: "LEARN_MORE", ctaUrl: `${appUrl}/s/${page.slug}`, topicType: "STANDARD",
  };
}

export async function execGbpPost(biz: GbpBiz, userId: number, args: { offerId?: unknown; pageId?: unknown; blockId?: unknown } = {}): Promise<string> {
  const state = gbpState(biz);
  if (state !== "connected") {
    const card = blockedCard(state, "A weekly post on your Google listing");
    if (!addTurnCard(card)) {
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "reputation",
        content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/reputation", cta: "Open Reputation" },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }
    return state === "no_keys"
      ? `I can't post to your Google listing yet, Google hasn't approved our Business Profile API access. Nothing to do at your end; it's on us and it's requested.`
      : `Connect your Google listing on the Reputation page and I'll draft a post for it every week, Google drops posts after seven days, so the cadence is the point.`;
  }

  // WHAT IT REPEATS IS CLAUDE'S, ONE RECORD BY ITS ID (step 6): a live offer, a page, or a block on his Live Page.
  const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/^#/, "").trim()); return Number.isInteger(n) && n > 0 ? n : null; }; // parse-only: our own #id form
  const blockKey = typeof args.blockId === "string" ? args.blockId.trim() : "";
  const named = [num(args.offerId) != null, num(args.pageId) != null, !!blockKey].filter(Boolean).length;
  if (named !== 1) return `No listing post was drafted.\n\n${forClaude("gbp_post takes one of: offerId (a live offer), pageId (a published page) or blockId (a block on his Live Page): the one record the post repeats, by its id.")}`;
  let source: PostSource | null = null;
  if (num(args.offerId) != null) {
    const offer = (await liveOffers(biz.id)).find((o) => (o as { id?: number }).id === num(args.offerId));
    if (!offer) return `There is no live offer #${num(args.offerId)}, so no listing post was drafted.`;
    source = postSourceOf({ kind: "offer", offer: offer as never }, ENV.appUrl || "", await (await import("../sitePublic")).siteHomeUrlOf(biz.id));
  } else if (num(args.pageId) != null) {
    const page = (await pageRows(biz.id)).find((p) => (p as { id?: number }).id === num(args.pageId) && p.status === "published");
    if (!page) return `There is no published page #${num(args.pageId)}, so no listing post was drafted.`;
    source = postSourceOf({ kind: "page", page: page as never }, ENV.appUrl || "", await (await import("../sitePublic")).siteHomeUrlOf(biz.id));
  } else {
    const block = (await liveBlocks(biz.id)).find((x) => x.id === blockKey);
    if (!block) return `There is no block "${blockKey}" on your Live Page, so no listing post was drafted.`;
    source = postSourceOf({ kind: "block", block }, ENV.appUrl || "", await (await import("../sitePublic")).siteHomeUrlOf(biz.id));
  }
  if (!source) return "That block has no words to post, so no listing post was drafted.";

  // WHOLE OR NOT AT ALL (the owner's rule 1, 10-13): a post longer than Google takes is never cut to fit; it is
  // not drafted, and he is told how long it is.
  const { overGoogleMax } = await import("../gmb");
  const tooLong = overGoogleMax("post", source.summary);
  if (tooLong) {
    return `No listing post was drafted this week: the post from ${source.from} would be the whole of it, and ${tooLong.detail}. I never cut a post to fit, so a shorter version of it is needed first.`;
  }

  await insertAiTask({
    businessId: biz.id, agentType: "reputation" as never,
    title: `Google listing post: from ${source.from}`,
    description: source.summary,
    status: "pending" as never,
    priority: "medium" as never,
    payload: { gbpPost: true, summary: source.summary, ctaType: source.ctaType, ctaUrl: source.ctaUrl, topicType: source.topicType, from: source.from } as never,
  } as never);

  const card: ListCard = {
    kind: "list",
    title: "This week's Google listing post is drafted",
    subtitle: `taken from ${source.from}, nothing invented`,
    rows: [
      { name: source.summary, meta: "the post, every word", right: "waiting on you", tone: "plain" },
      { name: "Button on the post", meta: source.ctaType === "CALL" ? "Call" : "Learn more", right: source.ctaUrl ?? "", tone: "plain" },
    ],
    actions: [{ label: "Approve it and post to Google", prompt: "Approve the Google listing post." }],
    note: "It posts to your listing the moment you approve it. Google expires listing posts after seven days, so this runs again next week.",
    agent: "reputation",
  };
  addTurnCard(card);
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "gbp_post_drafted",
    details: `Google listing post drafted from ${source.from}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (gbp_post_drafted)", e));
  return `Drafted this week's Google listing post from ${source.from}. Approve it and it goes on your listing, Google drops these after seven days, so I'll draft a fresh one next week.`;
}

// ── Row 15: Q&A seeding ────────────────────────────────────────────────────────

export type SeedQuestion = { question: string; answer: string; source: string; live?: string };

/**
 * Pure: keep only pairs whose answer the business's own text actually contains, and whose
 * question came from real customer material. Exported for tests, this is the gate that
 * stops an invented policy landing on a public listing.
 */
export function keepAnswerable(pairs: SeedQuestion[], corpus: string): SeedQuestion[] {
  const seen = new Set<string>();
  return pairs.filter((p) => {
    const q = p.question.trim();
    // Whether it is a question is the writer model's, never a "?" or its length read here (rule 14).
    if (!q) return false;
    // parse-only: case and punctuation folded so the same question twice is kept once (exact dedupe, no meaning read).
    const key = q.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(key)) return false;
    if (!answerIsReal(corpus, p.answer)) return false;
    seen.add(key);
    return true;
  });
}

export async function execGbpSeedQa(biz: GbpBiz, userId: number): Promise<string> {
  const state = gbpState(biz);
  if (state !== "connected") {
    const card = blockedCard(state, "Answering questions on your Google listing");
    if (!addTurnCard(card)) {
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "reputation",
        content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/reputation", cta: "Open Reputation" },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }
    return state === "no_keys"
      ? `I can't write to your listing's Q&A yet, Google hasn't approved our Business Profile API access. It's requested; nothing needed from you.`
      : `Connect your Google listing and I'll answer the questions people ask on it, using the questions your own customers actually asked.`;
  }

  const [calls, leads, customers, reviews, live] = await Promise.all([
    getCallLogsByBusinessId(biz.id),
    getLeadsByBusinessId(biz.id),
    getCustomersByBusinessId(biz.id),
    getReviewsByBusinessId(biz.id),
    fetchGmbQuestions(biz),
  ]);
  const material = collectMaterial({ calls: calls as never, leads: leads as never, customers: customers as never, reviews: reviews as never });
  // The business's own words are the ONLY place an answer may come from.
  const corpus = [biz.description ?? "", biz.knowledgeBase ?? ""].join("\n");
  const openOnListing = live.filter((q) => !q.answered);

  if (!corpus.trim()) {
    const card: ListCard = {
      kind: "list", title: "I need your own words before answering anything publicly",
      subtitle: "an answer on your listing is public and permanent, it can only repeat what you've told me",
      rows: openOnListing.map((q) => ({ name: q.text, meta: "asked on your listing", right: "unanswered", tone: "gap" as const })),
      total: openOnListing.length,
      actions: [{ label: "Tell the crew about the business", prompt: "Here's what people should know about my business: " }],
      agent: "reputation",
    };
    addTurnCard(card);
    return `There ${openOnListing.length === 1 ? "is 1 question" : `are ${openOnListing.length} questions`} waiting on your Google listing, but nothing on file I could answer them from. Nothing was drafted.\n\n${forClaude("update_knowledge_base with facts, as he gives them, keeps what the answers can be drafted from.")}`;
  }

  // Questions people asked on the listing come first, they are already public and waiting.
  // Then the ones customers asked us directly, which is what "seeding" means.
  const asked = [
    ...openOnListing.map((q) => ({ text: q.text, source: "asked on your listing", live: q.name })),
    ...material.map((m) => ({ text: m.text, source: `a ${m.source}`, live: undefined as string | undefined })),
  ];
  if (!asked.length) return `Nobody has asked anything on your listing yet, and I have no customer questions on file to seed it with. Once calls, forms or reviews come in, I'll turn the real ones into listing answers.`;

  // A failed call, an empty answer or one that is not the pairs asked for throws its direct
  // error (the owner, 10-05); it is never read as "none can be answered". An empty list the
  // model returned is its answer.
  let pairs: SeedQuestion[] = [];
  {
    const resp = await invokeLLM({ factsOnly: true,
      messages: [
        { role: "system", content: FAIR_HOUSING_RULES },
        {
          role: "system",
          content: `You turn real customer questions into Google Business Profile Q&A entries for ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}.
RULES: a listing answer is public and permanent:
- Use ONLY the business's own text (B) for answers. Quote it: every answer must be a whole sentence copied verbatim from (B) that reads as an answer on its own, not a fragment and not a run of figures from a price list.
- If (B) does not answer a question, DROP that question. Never infer, never generalise, never write "contact us for details".
- Phrase the question the way the customer did, ending in a question mark.
- Answers 40-60 words, self-contained.
Return STRICT JSON: {"pairs":[{"question":"...","answer":"...","sourceIndex":0}]}, sourceIndex is the index in (A). Every pair (B) answers. Empty list is a valid, correct answer.`,
        },
        {
          role: "user",
          content: `(A) What customers said or asked:\n${asked.map((a, i) => `[${i}] (${a.source}) ${a.text}`).join("\n")}\n\n(B) The business's own text:\n${corpus}`,
        },
      ],
    });
    const raw = String(resp.choices[0]?.message?.content ?? "").trim();
    if (!raw) throw new Error(`The listing answers were not drafted: the AI returned no text (stop reason: ${resp.choices[0]?.finish_reason ?? "none"}).`);
    const parsed = extractJsonObject(raw) as { pairs?: Array<{ question?: string; answer?: string; sourceIndex?: number }> } | null;
    if (!parsed || !Array.isArray(parsed.pairs)) throw new Error(`The listing answers were not drafted: the AI's answer held no pairs (${raw.slice(0, 200)}).`);
    pairs = parsed.pairs.map((p) => {
      const src = asked[Number(p.sourceIndex)] ?? asked[0];
      return { question: String(p.question ?? ""), answer: String(p.answer ?? ""), source: src?.source ?? "not on file", live: src?.live };
    });
  }

  const kept = keepAnswerable(pairs, corpus);
  if (!kept.length) {
    const card: ListCard = {
      kind: "list", title: "None of the open questions can be answered from what you've told me",
      subtitle: "I won't put a made-up answer on a public listing",
      rows: openOnListing.map((q) => ({ name: q.text, meta: "asked on your listing", right: "needs your answer", tone: "warn" as const })),
      total: openOnListing.length,
      actions: openOnListing.length ? [{ label: "Answer them in your own words", prompt: `Here are the answers to the questions on my listing: ` }] : [],
      agent: "reputation",
    };
    addTurnCard(card);
    return `I looked at what people have asked and what's on file, and nothing lines up well enough to answer publicly. Nothing was drafted.\n\n${forClaude("update_knowledge_base with the answers, in his words, keeps them for the next gbp_seed_qa.")}`;
  }

  for (const p of kept) {
    await insertAiTask({
      businessId: biz.id, agentType: "reputation" as never,
      title: `Listing answer: ${p.question.slice(0, 100)}`,
      description: p.answer,
      status: "pending" as never,
      priority: (p.live ? "high" : "medium") as never,
      payload: { gbpAnswer: true, question: p.question, answer: p.answer, questionName: p.live ?? null, source: p.source } as never,
    } as never);
  }

  const card: ListCard = {
    kind: "list",
    title: `${kept.length} listing answer${kept.length === 1 ? "" : "s"} drafted from real questions`,
    subtitle: "each answer is your own wording, anything I couldn't back was dropped",
    rows: kept.map((p) => ({ name: p.question, meta: p.source, right: p.live ? "already asked on Google" : "seeded", tone: p.live ? "warn" : "plain" })),
    total: kept.length,
    actions: [{ label: "Approve the answers", prompt: "Approve the Google listing answers." }],
    note: "They post to your listing as you, on your approval. Questions I couldn't answer from your own words aren't here.",
    agent: "reputation",
  };
  addTurnCard(card);
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "gbp_qa_drafted",
    details: `Q&A: ${kept.length} answered of ${asked.length} candidate questions (${openOnListing.length} open on the listing)`,
  }).catch((e) => backgroundWriteFailed("the activity log line (gbp_qa_drafted)", e));
  return `Drafted ${kept.length} answer${kept.length === 1 ? "" : "s"} for your Google listing${openOnListing.length ? `, ${kept.filter((k) => k.live).length} of them to questions already sitting there unanswered` : ""}. Each one repeats something you've already told me, approve and they go up as you.`;
}

/** True when an approved task is one of ours to post. Used by the tasks approve mutation. */
export function isGbpTask(payload: unknown): boolean {
  const p = payload as { gbpPost?: boolean; gbpAnswer?: boolean } | null;
  return !!p && (p.gbpPost === true || p.gbpAnswer === true);
}

/**
 * Approval IS the posting, the same contract as Vic's drafts. Called from the tasks approve
 * mutation. A 2xx from Google is the only thing that makes this say "posted"; every failure
 * mode gets the owner the real reason (waiting on Google's quota approval, listing not
 * verified, reconnect needed) rather than a retry they cannot action.
 */
export async function executeGbpTask(taskId: number, biz: GbpBiz, payload: unknown): Promise<void> {
  const p = payload as { gbpPost?: boolean; gbpAnswer?: boolean; summary?: string; ctaType?: string; ctaUrl?: string; topicType?: string; question?: string; answer?: string; questionName?: string | null };
  const { createGmbLocalPost, upsertGmbAnswer, gmbFailureMessage } = await import("../gmb");
  const { updateAiTaskStatus } = await import("../db");

  let result: Awaited<ReturnType<typeof createGmbLocalPost>>;
  let what: string;
  if (p.gbpPost) {
    what = "listing post";
    result = await createGmbLocalPost(biz, {
      summary: p.summary ?? "",
      ctaType: (p.ctaType as "LEARN_MORE" | "CALL" | undefined),
      ctaUrl: p.ctaUrl,
      topicType: (p.topicType as "STANDARD" | "OFFER" | undefined),
    });
  } else if (p.gbpAnswer && p.questionName) {
    what = "listing answer";
    result = await upsertGmbAnswer(biz, p.questionName, p.answer ?? "");
  } else {
    // A seeded question nobody has asked on the listing yet: Google has no question to
    // answer, so there is nothing to post. Say that plainly instead of failing silently.
    await updateAiTaskStatus(taskId, "completed" as never);
    await insertFeedItem({
      businessId: biz.id, taskId, feedType: "task_update", agentType: "reputation",
      content: `📝 Saved your answer to "${p.question ?? ""}". Google only lets us answer a question someone has actually asked on the listing, so it goes up the moment one does.`,
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return;
  }

  if (result.ok) {
    await updateAiTaskStatus(taskId, "completed" as never);
    await insertFeedItem({
      businessId: biz.id, taskId, feedType: "task_update", agentType: "reputation",
      content: `📣 Posted your ${what} to Google.${result.url ? ` ${result.url}` : ""}`,
      metadata: { link: "/reputation", cta: "Open Reputation" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    await insertActivityLog({
      businessId: biz.id, actorType: "ai", action: "gbp_posted", details: `${what} posted to the Google listing (task #${taskId})`,
    }).catch((e) => backgroundWriteFailed("the activity log line (gbp_posted)", e));
    return;
  }

  // Left PENDING on purpose: the draft is still good, the gate is elsewhere. An "escalated"
  // task would read as the crew's failure and the owner would lose the copy.
  await insertFeedItem({
    businessId: biz.id, taskId, feedType: "task_update", agentType: "reputation",
    content: `⚠️ Couldn't post your ${what}: ${gmbFailureMessage(result)} The draft is saved. It'll go up as soon as that's sorted.`,
    metadata: { link: "/reputation", cta: "Open Reputation" },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", action: "gbp_post_failed", details: `${what} not posted (${result.reason}): ${result.detail}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (gbp_post_failed)", e));
}
