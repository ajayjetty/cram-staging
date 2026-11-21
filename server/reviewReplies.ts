/**
 * REVIEW REPLIES: THE ONE PATH (G3.9, 10-17). Every reply is drafted, reworded, approved, posted and skipped here, and
 * written through the reply's store (entities/horizontal/reviewStores.ts): checked against its contract, scoped to the
 * business, logged on the record of changes in one transaction.
 *
 * "Reply to all the ones I haven't answered" drafts every unanswered review in one go, holds each reply as a draft, and
 * hands back one list: the stack. Approving is the same act everywhere (approve_review_response in chat, Post on the Sent
 * shelf and the phone, Approve on the Reputation page), and posting happens only where the Google listing is connected and
 * Google says yes; where it is not, the reply is approved and waits to be pasted, and the words say so.
 *
 * A review made to show how the page works (a sample) is never drafted for and never goes to Google.
 *
 * Horizontal: every business has reviews. Nothing here posts without the owner's yes (rule 6).
 */
import { backgroundWriteFailed } from "./notRead";
import { invokeLLM } from "./_core/llm";
import { buildBusinessContext, industryLabel } from "./businessContext";
import { getBusinessByUserId, getReviewResponsesByBusinessId, insertActivityLog, insertFeedItem } from "./db";
import { gmbConnected, gmbFailureMessage, postGmbReviewReply } from "./gmb";
import { addTurnCard } from "./_core/turnPayload";
import type { ListCard } from "../shared/cards";
import { agentTypeFor } from "../shared/workOwners";
import { namePossessive } from "../shared/possessive";
import { FAIR_HOUSING_RULES } from "./fairHousing";
import { forClaude, idOf, passed, whichOne as whichRecord } from "./whichOne";
import { heldSaid, noneOf, oneToolCall, RefusedWrite, searchedFacts } from "./entities/store";
import { REVIEW } from "./entities/horizontal/reviews";
import type { Projection } from "./entities/defineEntity";
import { REVIEW_REPLY_STORE, REVIEW_STORE } from "./entities/horizontal/reviewStores";
import { REPLY_FILTER_FIELDS, REPLY_TO_REVIEWS_PROVENANCE } from "./entities/horizontal/reviewForms";
import { reviewWithStars, starLabel, starsSaid } from "../shared/reviewWords";

/** Where the drafts already made are, for Claude. */
const DRAFTS_NOTE = "approve_review_response with no responseId lists the drafted replies by #id; with responseId it posts that one, on his yes.";

type Biz = NonNullable<Awaited<ReturnType<typeof getBusinessByUserId>>>;

/** A review as the drafting reads it: its typed facts. */
export type ReviewFacts = { id: number; rating: number | null; author: string | null; text: string | null; sample: boolean };
const reviewOf = (p: Projection): ReviewFacts => ({
  id: p.id, rating: typeof p.facts.rating === "number" ? p.facts.rating : null, author: (p.facts.author as string | null) ?? null, text: (p.facts.text as string | null) ?? null, sample: p.facts.sample === true,
});
// Rule 4: an author not on file is said so, never "a customer".
const whoWrote = (r: { author: string | null }) => r.author ? r.author : "a reviewer (name not on file)";

/** A sample, said: it is never drafted for. */
export const SAMPLE_REFUSED = "That is a sample review, made to show how the page works, so no reply is drafted for it. Replies are drafted for reviews your customers wrote.";

/** One reply, written by the model in the business's voice. Never saved here; never for a sample. Throws on no text. */
async function writeReply(biz: Biz, review: ReviewFacts): Promise<string> {
  if (review.sample) throw new Error(SAMPLE_REFUSED);
  const prompt = `You are writing a professional review response for ${biz.name}, a ${industryLabel(biz.industry)} business.
${buildBusinessContext(biz)}
Review from ${whoWrote(review)} (${starsSaid(review.rating)}): "${review.text ?? ""}"
Write a warm, professional 2-3 sentence response. Thank them by first name if available, address their feedback, and for negative reviews apologize and offer to make it right. No placeholders.`;
  const response = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are a professional business reputation manager." },
      { role: "user", content: prompt },
    ],
  });
  // An empty reply is an error, never a stock line saved as his words (the owner, 10-05).
  const text = String(response.choices[0]?.message?.content ?? "").trim();
  if (!text) throw new Error("The reply was not written: the AI returned no text.");
  return text;
}

/** One drafted reply kept, held for his yes, through the store. Throws the store's words when it refuses (RefusedWrite). */
async function keepDraft(businessId: number, reviewId: number, text: string): Promise<number> {
  const w = await REVIEW_REPLY_STORE.create(businessId, { reviewId, text }, { op: "draft" });
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w.id;
}

/**
 * ONE REPLY, DRAFTED AND HELD: the one drafting path (the chat's draft_review_response, the Reputation page's Draft button;
 * reply_to_reviews keeps its stack as one change the same way). Returns the reply and its #id. Throws, with words, on a
 * sample, an empty answer, or a refusal (RefusedWrite).
 */
export async function draftReplyFor(biz: Biz, review: ReviewFacts): Promise<{ text: string; responseId: number }> {
  const text = await writeReply(biz, review);
  let responseId = 0;
  const words = await oneToolCall(biz.id, async () => { responseId = await keepDraft(biz.id, review.id, text); return ""; });
  if (words || !responseId) throw new RefusedWrite(words || "The reply was not kept. Nothing was changed.");
  return { text, responseId };
}

/** A review of this business by its #id, as typed facts, samples with it; null when not on file. */
export async function reviewById(businessId: number, id: number): Promise<ReviewFacts | null> {
  const p = await REVIEW_STORE.get(businessId, id);
  return p ? reviewOf(p) : null;
}

/** The reviews a search found, and those it could not compare for want of a fact asked about (each named, never dropped). */
export type FoundReviews = { reviews: ReviewFacts[]; none: Array<{ review: ReviewFacts; lacks: string }> };

/**
 * THE REVIEWS CUSTOMERS WROTE, FOUND FROM THE CONTRACT'S SEARCH IN SQL (G3.9): samples left out by their typed column, and
 * the filters given (stars, site) each the review's own fact. A review with none of a fact it was filtered by (no site on
 * file) is kept apart and named, never dropped unseen (store.ts noneOf). Newest first. A filter the contract does not take
 * is refused, in his words.
 */
export async function customerReviews(businessId: number, filter: Record<string, unknown> = {}): Promise<FoundReviews | { refused: string }> {
  const all: Record<string, unknown> = { ...filter, sample: false };
  const found = await REVIEW_STORE.find(businessId, all, { orMissing: true });
  if (!Array.isArray(found)) return found;
  const asked = searchedFacts(REVIEW, all, Object.keys(all).filter((k) => all[k] !== undefined)).filter((x) => x.fact !== "sample");
  const out: FoundReviews = { reviews: [], none: [] };
  for (const p of found) {
    // A sample is never kept by "or none": the column is never empty.
    if (p.facts.sample !== false) continue;
    const lacking = asked.find((x) => noneOf(x, p.facts) != null);
    if (lacking) out.none.push({ review: reviewOf(p), lacks: lacking.target.label || (REVIEW.facts as Record<string, { label: string }>)[lacking.fact].label });
    else out.reviews.push(reviewOf(p));
  }
  return out;
}

/** The reviews a search could not compare, said: "Not drafted, no review site on file: #12 Ana." Empty when none. Pure. */
function noneSaid(none: FoundReviews["none"], lead: string): string {
  if (!none.length) return "";
  const by = new Map<string, string[]>();
  for (const n of none) by.set(n.lacks, [...(by.get(n.lacks) ?? []), `#${n.review.id} ${whoWrote(n.review)}`]);
  return Array.from(by.entries()).map(([lacks, who]) => `${lead}, no ${lacks} on file: ${who.join("; ")}.`).join("\n");
}

export type DraftReviewResponseArgs = { reviewId?: number | string; rating?: number };

/** draft_review_response: one reply to the review Claude named by its #id; with none, the reviews listed with their ids. */
export async function execDraftReviewResponse(biz: Biz, args: DraftReviewResponseArgs): Promise<string> {
  // THE REVIEW CLAUDE NAMED BY ITS #id, AND NO OTHER (rule 14, 10-16): no reviewer-name fragment, no "newest waiting" pick.
  const id = idOf(args.reviewId);
  const named = id != null ? await reviewById(biz.id, id) : null;
  if (named?.sample) return SAMPLE_REFUSED;
  if (!named) {
    const rated = typeof args.rating === "number";
    const got = await customerReviews(biz.id, rated ? { ratingMin: args.rating, ratingMax: args.rating } : {});
    if ("refused" in got) return got.refused;
    const pool = got.reviews;
    if (!pool.length && !rated) return "There are no reviews yet to respond to. Once you have some, I can draft replies.";
    if (rated && !pool.length) return `You don't have any ${args.rating}-star review${args.rating === 1 ? "" : "s"} right now. Nothing was drafted.`;
    const responded = new Set((await getReviewResponsesByBusinessId(biz.id)).map((r) => r.reviewId));
    return whichRecord({
      tool: "draft_review_response", arg: "reviewId", what: "review", done: "drafted",
      unknown: passed(args.reviewId) ? `There is no review #${String(args.reviewId).trim()}.` : undefined,
      candidates: [...pool]
        .sort((a, b) => Number(responded.has(a.id)) - Number(responded.has(b.id)) || b.id - a.id)
        .map((r) => ({ id: r.id, line: `${whoWrote(r)}, ${starsSaid(r.rating)}${responded.has(r.id) ? ", already replied to" : ""}: "${(r.text ?? "").replace(/\s+/g, " ").slice(0, 60)}"` })), // parse-only: whitespace
    });
  }
  let kept: { text: string; responseId: number };
  try { kept = await draftReplyFor(biz, named); } catch (e) { if (e instanceof RefusedWrite) return e.words; throw e; }
  await insertFeedItem({
    businessId: biz.id, feedType: "review_draft", agentType: "reputation",
    content: `📝 Drafted a response to ${namePossessive(whoWrote(named))} ${reviewWithStars(named.rating)}.`,
    metadata: { reviewId: named.id, rating: named.rating, link: `/reputation?focus=${named.id}`, cta: "Review & approve" },
  });
  return `Done. I drafted a reply to ${namePossessive(whoWrote(named))} ${reviewWithStars(named.rating)}. Open the Reputation tab to review and approve it.`
    + `\n\n${forClaude(`the drafted reply is #${kept.responseId}; approve_review_response takes responseId: ${kept.responseId}.`)}`;
}

export type ReplyToReviewsArgs = { rating?: number; source?: string; limit?: number | string; stated?: unknown; inferred?: unknown };

/** "Reply to all the ones I haven't answered." Every unanswered review a customer wrote, drafted and held, as one list. */
export async function execReplyToReviews(biz: Biz, _userId: number, args: ReplyToReviewsArgs = {}): Promise<string> {
  // WHAT HE SAID, NOT A GUESS (provenance, G3.9): stars or a site he did not say narrow nothing; nothing is drafted until
  // it is asked back, so a guess never drafts a wider or a narrower stack than he asked for.
  const { args: given, held } = REPLY_TO_REVIEWS_PROVENANCE.gate(args as Record<string, unknown>);
  if (held.length) return `Nothing was drafted.\n\n${heldSaid(held, [], "call reply_to_reviews again with the fact in stated.")}`;
  // EACH NARROWING HE SAID, AS THE REVIEW'S OWN SEARCH TAKES IT (rule 1: the contract's search keys, never a hand map): a
  // figure as its range from and to that one value, a choice or a yes or no as a list of that one.
  const narrowed: Record<string, unknown> = {};
  for (const f of REPLY_FILTER_FIELDS) {
    const v = (given as Record<string, unknown>)[f];
    if (v === undefined || v === null) continue;
    const keys = REVIEW.searchKeys[f] ?? [];
    const min = keys.find((k) => k === `${f}Min`), max = keys.find((k) => k === `${f}Max`);
    if (min && max) { narrowed[min] = v; narrowed[max] = v; } else narrowed[keys[0] ?? f] = [v];
  }
  const rating = typeof given.rating === "number" ? given.rating : null;
  const source = typeof given.source === "string" ? given.source : null;
  const got = await customerReviews(biz.id, narrowed);
  if ("refused" in got) return got.refused;
  const reviews = got.reviews;
  const unknown = noneSaid(got.none, "Not drafted");
  if (!reviews.length && rating == null && !source) return "There are no reviews yet to reply to. Once you have some, I can draft replies to all of them at once.";
  const responses = await getReviewResponsesByBusinessId(biz.id);
  const answered = new Set(responses.filter((r) => r.status !== "rejected").map((r) => r.reviewId));
  // Ten at a time unless he or the model asks for more (no upper bound); the reply says how many are left.
  const limit = Math.max(Number(given.limit) || 10, 1);
  const pool = reviews.filter((r) => !answered.has(r.id));
  const which = [rating != null ? `${rating}-star` : "", source ?? ""].filter(Boolean).join(" ");
  if (!pool.length) return `Every ${which ? `${which} ` : ""}review already has a reply drafted or posted. Nothing new was drafted.${unknown ? `\n\n${unknown}` : ""}\n\n${forClaude(DRAFTS_NOTE)}`;
  const todo = pool.slice(0, limit);
  const drafted: Array<{ review: ReviewFacts; text: string }> = [];
  // One failed draft does not stop the rest, and each one's own error is said (the owner, 10-05).
  const failed: Array<{ review: ReviewFacts; error: string }> = [];
  for (const review of todo) {
    try { drafted.push({ review, text: await writeReply(biz, review) }); }
    catch (e) { failed.push({ review, error: String((e as { message?: string })?.message ?? e).slice(0, 300) }); }
  }
  const failedLines = failed.map(({ review, error }) => `- **${whoWrote(review)}**, ${starLabel(review.rating)}: not drafted. ${error}`);
  if (!drafted.length) {
    return [`None of the ${failed.length} repl${failed.length === 1 ? "y was" : "ies were"} drafted. Nothing is saved.`, "", ...failedLines].join("\n");
  }
  // EVERY DRAFT KEPT AS ONE CHANGE (store.ts oneToolCall): all of them or none, under the call's key.
  const refused = await oneToolCall(biz.id, async () => {
    for (const d of drafted) await keepDraft(biz.id, d.review.id, d.text);
    return "";
  });
  if (refused) return refused;
  await insertFeedItem({
    businessId: biz.id, feedType: "review_draft", agentType: "reputation",
    content: `📝 Drafted ${drafted.length} review repl${drafted.length === 1 ? "y" : "ies"}, all waiting for your yes.`,
    metadata: { link: "/app/library/sent", cta: "Read and post" },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const left = pool.length - drafted.length;
  const card: ListCard = {
    kind: "list",
    title: `${drafted.length} repl${drafted.length === 1 ? "y" : "ies"} drafted, waiting for your yes`,
    rows: drafted.map(({ review, text }) => ({
      name: `${whoWrote(review)} · ${starLabel(review.rating)}`,
      meta: text,
      right: "held",
      tone: "gap" as const,
    })),
    total: drafted.length,
    rightLabel: "state",
    note: `${left ? `${left} more still unanswered. ` : ""}Nothing is posted without your yes; they are also in Library, Sent.`,
    agent: agentTypeFor("deal_opened"),
  };
  addTurnCard(card);
  return [
    `**${card.title}:**`,
    "",
    ...drafted.map(({ review, text }) => `- **${whoWrote(review)}**, ${starLabel(review.rating)}: ${text}`),
    ...(failed.length ? ["", `**${failed.length} not drafted:**`, ...failedLines] : []),
    ...(unknown ? ["", unknown] : []),
    "",
    card.note!,
    "",
    forClaude(`approve_review_response with responseId posts one drafted reply, and with all: true posts every one, on his yes${left ? `; reply_to_reviews again drafts the next ${Math.min(left, limit)} of the ${left} still unanswered` : ""}.`),
  ].join("\n");
}

/** A drafted reply reworded on his word (the Reputation page's Edit): only while it waits for his yes. Words when refused. */
export async function rewordReviewReply(businessId: number, responseId: number, text: string): Promise<{ ok: true } | { ok: false; refused: string; missing?: true }> {
  const w = await REVIEW_REPLY_STORE.update(businessId, responseId, { text }, { op: "reword" });
  return w.ok ? { ok: true } : { ok: false, refused: w.refused, ...(w.missing ? { missing: true as const } : {}) };
}

export type ApproveOutcome = { approved: boolean; posted: boolean; note: string };

/**
 * Approve one drafted reply, and post it where the listing is connected. "Posted" means
 * Google said yes; anything less is said in the words, never implied.
 */
export async function approveReviewReply(biz: Biz, userId: number, responseId: number): Promise<ApproveOutcome> {
  const resp = await REVIEW_REPLY_STORE.get(biz.id, responseId);
  if (!resp) return { approved: false, posted: false, note: "There is no such drafted reply." };
  if (resp.facts.status !== "draft") return { approved: false, posted: false, note: "That reply was already handled." };
  const text = String(resp.facts.text ?? "");
  // HIS YES, KEPT WITH ITS DAY (rule 6): the reply's store refuses a post with no day of his yes on file.
  const yes = await REVIEW_REPLY_STORE.update(biz.id, resp.id, { status: "approved", approvedAt: new Date().toISOString() }, { domain: true, op: "approve" });
  if (!yes.ok) return { approved: false, posted: false, note: yes.refused };
  const reviewRow = await REVIEW_STORE.get(biz.id, Number(resp.facts.reviewId));
  const review = reviewRow ? reviewOf(reviewRow) : null;
  const who = review?.author ? review.author : "a reviewer (name not on file)"; // Rule 4
  const googleId = typeof reviewRow?.bookkeeping.externalId === "string" ? reviewRow.bookkeeping.externalId : null;
  // A sample is never sent to Google: it is no customer's review there.
  if (review?.sample) return { approved: true, posted: false, note: "Approved. That review is a sample, made to show how the page works, so nothing goes to Google." };
  if (gmbConnected(biz as never) && googleId) {
    const posted = await postGmbReviewReply(biz as never, googleId, text);
    if (posted.ok) {
      const went = await REVIEW_REPLY_STORE.update(biz.id, resp.id, { status: "posted", postedAt: new Date().toISOString() }, { domain: true, op: "post" });
      if (!went.ok) console.error(`[reviewReplies] biz=${biz.id}: reply #${resp.id} is on Google but was not marked: ${went.refused}`);
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "reputation",
        content: `📣 Posted your reply to ${who} on Google.`,
        metadata: { responseId: resp.id, link: "/app/library/sent", cta: "See what went" },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      await insertActivityLog({ businessId: biz.id, actorType: "ai", actorId: userId, action: "review_reply_posted", details: `Reply #${resp.id} posted to the Google listing` }).catch((e) => backgroundWriteFailed("the activity log line (review_reply_posted)", e));
      return { approved: true, posted: true, note: `Posted. Your reply to ${who} is live on Google.` };
    }
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "reputation",
      content: `⚠️ Approved, but Google wouldn't take the reply to ${who}: ${gmbFailureMessage(posted)} It's saved on the Reputation page.`,
      metadata: { responseId: resp.id, link: "/reputation", cta: "Open Reputation" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return { approved: true, posted: false, note: `Approved, but Google wouldn't take it: ${gmbFailureMessage(posted)} The reply to ${who} is saved on the Reputation page; paste it there for now.` };
  }
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "reputation",
    content: `✅ Reply to ${who} approved, ready for you to post on Google.`, metadata: { responseId: resp.id },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return { approved: true, posted: false, note: `Approved. I can't post to Google for you yet on this account, so paste the reply to ${who} there when you're ready; it's on the Reputation page.` };
}

/** Skip a drafted reply: never posted, kept as skipped so it stops waiting. */
export async function skipReviewReply(biz: Biz, responseId: number): Promise<boolean> {
  const resp = await REVIEW_REPLY_STORE.get(biz.id, responseId);
  if (!resp || resp.facts.status !== "draft") return false;
  const w = await REVIEW_REPLY_STORE.update(biz.id, resp.id, { status: "rejected" }, { domain: true, op: "skip" });
  return w.ok;
}
