/**
 * What would actually move the visibility score, named and specific.
 *
 * A score with a list of hygiene tips underneath is a report. What an owner wants is the
 * two things that take them from where they are to noticeably better, each one concrete
 * enough to start today, and an offer to start it for them.
 *
 * THE ONE THAT MATTERS MOST
 *
 * We measure visibility by asking engines a fixed set of discovery questions, "What are the
 * best music studios in Petaluma?", and checking whether the business is named. Those
 * questions are frozen per business (see `businesses.geoQueries`), so we know the exact
 * phrase the engines are matching against.
 *
 * That closes a loop nobody else can close: when we email customers for a review, we can
 * nudge them toward the very words the engines are looking for. The business gets reviews
 * that read naturally AND that contain the phrase they need to rank for. We are not
 * guessing at the keyword, it is the literal string we grade them on.
 */

import type { GeoQuery } from "./geoEngines";
import { forClaude } from "./whichOne";

export type GeoOptimization = {
  /** Short name, in the owner's language. */
  title: string;
  /** What it is and why it moves the number, in one or two plain sentences. */
  detail: string;
  /** The message that starts it. Only present when the crew can genuinely do it. */
  prompt?: string;
};

/**
 * The phrase customers should be nudged toward in reviews.
 *
 * Claude wrote it beside the category it chose when the discovery queries were frozen
 * (`reviewPhrase` on the category query), so it is the phrase we measure, as a person writes
 * it in a review.
 *
 * Returns null when the frozen queries carry no phrase, better to omit the tip than to invent
 * a keyword and have the owner coach customers toward a phrase we don't score.
 */
export function reviewKeywordPhrase(queries: unknown): string | null {
  if (!Array.isArray(queries)) return null;
  const q = (queries as GeoQuery[]).find((x) => x?.kind === "category" && typeof x.reviewPhrase === "string" && x.reviewPhrase.trim());
  return q ? q.reviewPhrase!.trim() : null;
}

/**
 * Every optimization the real gaps call for, ordered by what moves the number most.
 *
 * `prompt` is only set where a real handler exists, an offer we can't honour is worse than
 * no offer, because the owner finds out by clicking.
 */
export function geoOptimizations(input: {
  geoScore: number;
  /** The listing's review count; null when not on file (Rule 4: never 0). */
  reviewCount: number | null;
  customerCount: number;
  hasFaq: boolean;
  hasSchema: boolean;
  siteReachable: boolean;
  queries: unknown;
}): GeoOptimization[] {
  const out: GeoOptimization[] = [];
  const phrase = reviewKeywordPhrase(input.queries);

  // 1. Review keywords. The strongest lever we have, and uniquely ours: we know the exact
  //    phrase being graded, and we own the channel that asks for reviews.
  if (phrase && input.customerCount > 0) {
    out.push({
      title: "Get your reviews to say the words engines search for",
      detail: `AI engines pull local recommendations from review text. Right now we're measured on "${phrase}", so reviews containing that phrase are worth several that don't. I'll write the request so it nudges customers toward it naturally, without putting words in their mouth.`,
      prompt: "Ask my recent customers for a Google review.",
    });
  } else if (input.reviewCount != null && input.reviewCount < 25 && input.customerCount > 0) {
    out.push({
      title: "Build up recent reviews",
      detail: `You're on ${input.reviewCount} review${input.reviewCount === 1 ? "" : "s"}. Engines weight recent ones heavily, and yours are the thinnest signal you have. I can ask your customer list.`,
      prompt: "Ask my recent customers for a Google review.",
    });
  }

  // 2. A page engines can quote. We build it, so it's an offer rather than homework.
  if (input.siteReachable && !input.hasFaq) {
    out.push({
      title: "Give them a page worth quoting",
      detail:
        "Engines answer questions by quoting pages that answer questions. Nothing on your site is marked up for engines as questions and answers yet, prices, hours, what you actually offer, laid out plainly. I can build and host one for you.",
      prompt: "Build me a page answering the questions customers ask most about what we offer.",
    });
  }

  // 3. Structured data. Owner-side in the sense that it lives on their site, but we write
  //    the whole thing, so the work left for them is a paste.
  if (input.siteReachable && !input.hasSchema) {
    out.push({
      title: "Tell engines who you are in their own format",
      detail:
        "Your site has nothing machine-readable identifying the business, name, address, hours, rating. It's the first thing an AI crawler looks for. I'll write it filled in with your details; it's one paste, or I'll send it to whoever runs your site.",
      prompt: "Add the technical signals my website needs so AI can read it.",
    });
  }

  return out;
}

/**
 * The optimizations as the closing section of a reply.
 *
 * Deliberately shaped like advice from someone who has already done the analysis: what to
 * do, why it works, and an offer to start, not a checklist handed over at the door.
 */
export function optimizationsLine(score: number, opts: GeoOptimization[]): string {
  if (!opts.length) return "";

  const target = Math.min(97, score + 9);
  // Say "one" when there is one. Promising two and listing one reads as a truncated
  // message, and invites the owner to go looking for the missing half.
  const count = opts.length === 1 ? "one thing would do it" : `${opts.length} things would do it`;
  const lines = ["", "", `**To push ${score} → ${target}+, ${count}:**`, ""];

  opts.forEach((o, i) => {
    lines.push(`**${i + 1}. ${o.title}**`);
    lines.push(o.detail);
    lines.push("");
  });

  const doable = opts.filter((o) => o.prompt);
  if (doable.length) {
    lines.push(forClaude(`${doable.length === 1 ? "this has a handler and starts" : "each of these has a handler and starts"} on his word: ${doable.map((o) => `"${o.prompt}"`).join("; ")}.`));
  }

  return lines.join("\n");
}
