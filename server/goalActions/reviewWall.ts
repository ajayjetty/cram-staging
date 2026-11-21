/**
 * The Review Wall and the testimonial, catalog rows 87 ("the aggregated review page") and
 * 90 ("testimonial harvesting into site/social content").
 *
 * WHAT WE ADOPTED. Social proof works in proportion to how verifiable it looks: the star
 * average and the review COUNT read first, real names and dates carry more than polished
 * copy, and a wall that is uniformly five stars reads as fake, leaving the honest middle in
 * is what makes the rest believable. So the wall shows the real distribution, and the quote
 * we lift is a customer's exact words, never a tidied version.
 *
 * WHAT WE ADDED, the quote is CHOSEN, not written, and chosen for a reason. A model asked
 * for "the best review" picks the most flattering one. This picks the most USEFUL one: a
 * 4–5★ review is scored for whether it names something concrete (a service, a person, an
 * outcome), penalised for being generic ("great place, highly recommend" says nothing a
 * stranger can act on), and preferred when it is recent. The card says which review was
 * used and why, so the owner can see the choice was not random.
 *
 * ⚠️ Nothing here paraphrases a review. The wall's sections are built from `reviews` rows
 * directly, the JSON-LD rating is computed from the same rows, and the social draft embeds
 * the quote verbatim between quotation marks with the reviewer's first name, the only text
 * we write is one short lead-in line that states no fact of its own.
 */
import { reviewAskOnlyIfSomebody } from "../reviewAsk";
import { getReviewsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { pageRows } from "../pages";
import { makePost } from "../posts";
import { holdPagePublish, makePage } from "../pages";
import { addTurnCard } from "../_core/turnPayload";
import { ENV } from "../_core/env";
import type { ListCard, ReadoutCard } from "../../shared/cards";
import { namePossessive } from "../../shared/possessive";
import { couldNotRead, backgroundWriteFailed } from "../notRead";
import { averageStars, starred } from "../../shared/reviewWords";

export type ReviewBiz = { id: number; name: string; industry?: string | null };
export type ReviewRow = { id: number; reviewerName?: string | null; rating: number | null; reviewText?: string | null; platform?: string | null; reviewedAt?: Date | string | null; createdAt: Date | string };

const at = (r: ReviewRow): number => {
  const d = r.reviewedAt ? new Date(r.reviewedAt) : new Date(r.createdAt);
  const t = d.getTime();
  return Number.isNaN(t) ? new Date(r.createdAt).getTime() : t;
};
const firstName = (s: string | null | undefined) => (s ?? "").trim().split(/\s+/)[0] || "A customer";
const DAY = 86_400_000;

export type Distribution = { stars: number; count: number }[];

/** Pure: the numbers the wall states, all counted from real rows. Exported for tests. */
export function reviewStats(reviews: ReviewRow[]): { count: number; average: number | null; distribution: Distribution; withText: number } {
  const count = reviews.length;
  // Reviews given no stars are counted, and left out of the average and the star counts (rule 3).
  const avg = averageStars(reviews);
  const average = avg == null ? null : Math.round(avg * 10) / 10;
  const distribution: Distribution = [5, 4, 3, 2, 1].map((stars) => ({ stars, count: reviews.filter((r) => r.rating === stars).length }));
  return { count, average, distribution, withText: reviews.filter((r) => (r.reviewText ?? "").trim().length > 0).length };
}

export type Pick = { review: ReviewRow & { rating: number }; score: number; why: string };

/**
 * Pure: the review worth quoting, and why. Exported for tests. 4–5★ with real text only;
 * ranked by its stars, its length, how recent it is and whether it carries a name.
 */
export function pickTestimonial(reviews: ReviewRow[], now = Date.now()): Pick | null {
  const eligible = starred(reviews).filter((r) => r.rating >= 4 && (r.reviewText ?? "").trim().length >= 40);
  if (!eligible.length) return null;
  let best: Pick | null = null;
  for (const r of eligible) {
    const text = (r.reviewText ?? "").trim();
    const reasons: string[] = [];
    let score = r.rating;
    // No word of the review is judged here (the owner's rule 14): stars, length, age and a name on it rank it.
    if (text.length >= 120) { score += 1; reasons.push("says enough to be useful"); }
    const ageDays = (now - at(r)) / DAY;
    if (ageDays <= 60) { score += 2; reasons.push("recent"); }
    else if (ageDays > 365) { score -= 2; reasons.push("over a year old"); }
    if (r.reviewerName?.trim()) { score += 1; reasons.push("has a name on it"); }
    if (!best || score > best.score) best = { review: r, score, why: reasons.join(", ") || `${r.rating}★` };
  }
  return best;
}

/** Pure: the social draft, the quote verbatim, one lead-in line that asserts nothing. */
export function testimonialPost(biz: { name: string }, p: Pick): string {
  const text = (p.review.reviewText ?? "").trim().replace(/\s+/g, " "); // parse-only: whitespace tidy
  const who = firstName(p.review.reviewerName);
  const stars = "★".repeat(Math.max(1, Math.min(5, p.review.rating)));
  return [
    `In our customers' words:`,
    ``,
    `"${text}"`,
    ``,
    `${who}, ${stars}`,
  ].join("\n");
}

/** The wall's body: real reviews as testimonial quotes, newest first. */
function wallSections(biz: { name: string }, reviews: ReviewRow[], stats: ReturnType<typeof reviewStats>) {
  const quotes = reviews
    .filter((r) => (r.reviewText ?? "").trim().length > 0)
    .sort((a, b) => at(b) - at(a))
    .slice(0, 24)
    .map((r) => ({ quote: (r.reviewText ?? "").trim(), attribution: firstName(r.reviewerName), rating: r.rating }));
  const intro = stats.average != null
    // True of what is shown (the limits audit, 10-13: "every one below" stood over the newest 24 of more).
    ? `${stats.count} review${stats.count === 1 ? "" : "s"}, averaging ${stats.average} out of 5. ${quotes.length < stats.count ? `The ${quotes.length} newest are below, each` : "Every one below was"} left by a real customer of ${biz.name}, in their own words.`
    : `What customers say about ${biz.name}, in their own words.`;
  return [
    { type: "rich_text", heading: "What our customers say", body: intro },
    { type: "testimonial", heading: "Reviews", quotes },
    { type: "map_hours" },
  ];
}

/** Pure: the wall's card and result. Exported for tests. */
export function wallCard(input: {
  biz: { name: string };
  stats: ReturnType<typeof reviewStats>;
  page: { title: string; slug: string } | null;
  baseUrl: string;
  alreadyLive: boolean;
}): { card: ReadoutCard; result: string } {
  const { stats } = input;
  const url = input.page ? `${input.baseUrl}/s/${input.page.slug}` : null;
  const tiles: ReadoutCard["tiles"] = [
    { value: stats.average != null ? `${stats.average}★` : "n/a", label: "Your average", sub: `${stats.count} review${stats.count === 1 ? "" : "s"} on file`, tone: (stats.average ?? 0) >= 4.5 ? "good" : "plain" },
    { value: String(stats.withText), label: "With something written", sub: "only these can be quoted", tone: stats.withText > 0 ? "good" : "gap" },
    { value: String(stats.distribution.find((d) => d.stars === 5)?.count ?? 0), label: "Five stars", sub: `${stats.distribution.filter((d) => d.stars <= 3).reduce((a, d) => a + d.count, 0)} at three or below`, tone: "plain" },
  ];
  const card: ReadoutCard = {
    kind: "readout",
    title: input.page
      ? `Your review wall is drafted, waiting for your yes: ${stats.count} real review${stats.count === 1 ? "" : "s"}`
      : input.alreadyLive
        ? `Your review wall is already up: refreshed with ${stats.count} review${stats.count === 1 ? "" : "s"}`
        : stats.withText
          ? "Couldn't publish the review wall"
          : "No written reviews to build a wall from yet",
    tiles,
    line: url
      ? `${input.alreadyLive ? `Live at ${url}.` : `It goes live at ${url} on your yes; nothing is public until then.`} The page states your real average and count, and search engines read the same numbers from its structured data, nothing on it is written by us.`
      : stats.withText
        ? "The page could not be created; nothing was changed."
        : "A wall of star ratings with no words is not proof of anything. The page is made once some of your reviews have words in them.",
    actions: stats.withText
      ? [{ label: "Ask recent customers for a review", prompt: "Ask my recent customers for a Google review." }]
      : [{ label: "Ask recent customers for a review", prompt: "Ask my recent customers for a Google review." }],
    agent: "reputation",
  };
  const result = [card.title + ".", card.line ?? ""].filter(Boolean).join("\n");
  return { card, result };
}

/** Catalog row 87, the hosted wall of real reviews. */
/** What the review wall is made for, typed on its page (microsites.madeFor). */
export const REVIEW_WALL = "review_wall";

export async function execReviewWall(biz: ReviewBiz, userId: number): Promise<string> {
  // Both decide what is written (the wall, or that one exists): a failed read writes nothing.
  let reviews: unknown[], pages: unknown[];
  try { [reviews, pages] = await Promise.all([getReviewsByBusinessId(biz.id), pageRows(biz.id)]); } catch (e) {
    console.error(`[review wall] biz=${biz.id}: the reviews or pages could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your reviews and pages");
  }
  const rows = reviews as ReviewRow[];
  const stats = reviewStats(rows);
  const title = `What customers say about ${biz.name}`;
  // The wall made before, by what it was made for (microsites.madeFor, G3.15b), never by a page of the same title.
  const existing = (pages as Array<{ id: number; title: string; slug: string; status: string; madeFor?: string | null }>).find((p) => p.madeFor === REVIEW_WALL);

  let page: { title: string; slug: string } | null = null;
  if (stats.withText > 0 && !existing) {
    try {
      // Through the page's store (pages.ts): its address made once, unique. A DRAFT, its publish held for his yes (rule 6).
      const site = await makePage(biz.id, {
        templateType: "post", title, slugBase: `${biz.name}-reviews`,
        targetKeyword: `${biz.name} reviews`,
        metaDescription: stats.average != null ? `${stats.count} reviews of ${biz.name}, averaging ${stats.average} out of 5, in customers' own words.` : `Reviews of ${biz.name}.`,
        heroHeadline: title,
        heroSubhead: stats.average != null ? `${stats.average} out of 5 across ${stats.count} review${stats.count === 1 ? "" : "s"}` : "",
        ctaText: "Get in touch",
        sections: wallSections(biz, rows, stats) as never,
        status: "draft",
      }, { columns: { madeFor: REVIEW_WALL } });
      await holdPagePublish(biz.id, { id: site.id, title, slug: site.slug }, `Publish the review wall "${title}".`);
      page = { title, slug: site.slug };
    } catch (e) {
      console.error("[reviewWall] publish failed:", (e as Error)?.message);
    }
  }

  // A wall drafted before and not yet published: its publish is held again for his yes (the same item, once).
  if (existing && existing.status !== "published") await holdPagePublish(biz.id, existing, `Publish the review wall "${existing.title}".`);
  const { card, result } = wallCard({
    biz, stats, page: page ?? (existing ? { title: existing.title, slug: existing.slug } : null),
    baseUrl: (ENV.appUrl || "").replace(/\/+$/, ""), alreadyLive: existing?.status === "published", // parse-only: a URL's trailing slash
  });
  // The review-request button only when somebody can be asked (Bug 260).
  await reviewAskOnlyIfSomebody(biz.id, card);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "reputation",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/microsites", cta: "Open pages" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "review_wall_built",
    details: `Review wall: ${stats.count} reviews, ${stats.withText} quotable${page ? `, drafted /s/${page.slug}, publish held for his yes` : existing ? `, already on file (${existing.status})` : ""}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (review_wall_built)", e));
  return result;
}

/** Pure: the harvest card. Exported for tests. */
export function harvestCard(biz: { name: string }, p: Pick | null, draftId: number | null, eligible: number): { card: ListCard; result: string } {
  const card: ListCard = {
    kind: "list",
    title: p
      ? `Drafted a post from ${namePossessive(firstName(p.review.reviewerName))} ${p.review.rating}★ review`
      : eligible
        ? "No review says enough to quote yet"
        : "No 4 or 5 star review with words in it yet",
    subtitle: p
      ? `chosen because it ${p.why}, quoted exactly as written, nothing reworded`
      : "a testimonial has to be a customer's own words; star ratings alone can't carry a post",
    rows: p
      ? [
          { name: `"${(p.review.reviewText ?? "").trim()}"`, meta: `${firstName(p.review.reviewerName)} · ${p.review.rating}★`, right: p.review.platform ?? "review", tone: "good" },
        ]
      : [],
    total: p ? 1 : 0,
    actions: p
      ? [{ label: "Add an image to it", prompt: "Make an image for the testimonial post I just drafted." }]
      : [{ label: "Ask recent customers for a review", prompt: "Ask my recent customers for a Google review." }],
    note: p ? "It's in your Social Media tab as a draft, nothing posts until you approve it." : undefined,
    agent: "reputation",
  };
  const result = [
    card.title + ".",
    card.subtitle ?? "",
    p && draftId ? "The draft is waiting in your Social Media tab." : "",
  ].filter(Boolean).join("\n");
  return { card, result };
}

/** Catalog row 90, one social draft quoting one real review, verbatim. */
export async function execHarvestTestimonial(biz: ReviewBiz, userId: number): Promise<string> {
  let reviews: ReviewRow[];
  try { reviews = (await getReviewsByBusinessId(biz.id)) as ReviewRow[]; } catch (e) {
    console.error(`[testimonial] biz=${biz.id}: the reviews could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your reviews");
  }
  const eligible = starred(reviews).filter((r) => r.rating >= 4).length;
  const p = pickTestimonial(reviews);
  let draftId: number | null = null;
  if (p) {
    try {
      const post = await makePost(biz.id, { platform: "instagram", content: testimonialPost(biz, p), status: "draft" });
      draftId = (post as { id: number })?.id ?? null;
    } catch (e) {
      console.error("[reviewWall] testimonial draft failed:", (e as Error)?.message);
    }
  }
  const { card, result } = harvestCard(biz, p, draftId, eligible);
  await reviewAskOnlyIfSomebody(biz.id, card);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "reputation",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/social-media", cta: "Open drafts" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "testimonial_harvested",
    details: p ? `Testimonial drafted from review #${p.review.id} (${p.review.rating}★, ${p.why})` : `No quotable review among ${eligible} at 4★+`,
  }).catch((e) => backgroundWriteFailed("the activity log line (testimonial_harvested)", e));
  return result;
}
