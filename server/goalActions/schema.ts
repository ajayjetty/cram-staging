/**
 * Schema markup, catalog row 12, the first before/after on OUR pages.
 *
 * TWO SURFACES, TOLD APART (backlog §1b):
 *   - the pages we host (every microsite, the Live Page), we CHANGE these: the industry's
 *     own schema.org type instead of a bare LocalBusiness, and an AggregateRating built
 *     from the reviews we hold. That change lives in the renderers (micrositePublic.ts,
 *     livePagePublic.ts) and applies to every business; this step reports it, per business,
 *     with the real numbers;
 *   - the owner's own website, we CANNOT touch it. `buildSchemaMarkup` writes the paste-in
 *     block from the profile, says what it covers, and says what it left blank and why.
 *     The card carries it as a copy block.
 *
 * WHAT WE ADOPTED. Google's own review-snippet rule (a rating needs genuine reviews and a
 * count) and the local-SEO tools' deliverable: the owner reads a before/after, never a
 * schema. Nothing here is invented, the rating is the reviews on file, the type is the
 * industry on the profile, the address is the address.
 */
import { getReviewsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { couldNotRead, backgroundWriteFailed } from "../notRead";
import { aggregateRatingFor, buildSchemaMarkup, schemaTypeFor } from "../schemaMarkup";
import { addTurnCard } from "../_core/turnPayload";
import type { DiffCard } from "../../shared/cards";
import type { Business } from "../../drizzle/schema";

/** Pure: the card and the step result. Exported for tests. */
export function schemaCard(
  biz: Pick<Business, "name" | "industry" | "website">,
  rating: { ratingValue: number; reviewCount: number } | null,
  paste: { code: string; included: string[]; missing: string[] },
): { card: DiffCard; result: string } {
  const type = schemaTypeFor(biz.industry);
  const ratingText = rating ? `AggregateRating ${rating.ratingValue} (${rating.reviewCount} review${rating.reviewCount === 1 ? "" : "s"})` : "no rating, no reviews on file yet";
  // Plain words on purpose: this card and result reach the owner's chat and feed as a
  // DONE-BY-CREW report. It reports the outcome ("engines now read you as…"); it never
  // asks the owner to learn the technique behind it. The one act that is genuinely theirs
  //, pasting the finished block into their own site, or forwarding it, is framed as the
  // last step of OUR work.
  const changes: DiffCard["changes"] = [
    { field: "Our pages", before: "LocalBusiness", after: `${type} + ${ratingText}, on every landing page and the Live Page, plus FAQ and Event markup where a page has them` },
    { field: "Your site", before: "nothing machine-readable about the business", after: `a paste-in block covering ${paste.included.join(", ")}` },
    ...(paste.missing.length ? [{ field: "Left blank", after: paste.missing.join("; ") }] : []),
  ];
  const card: DiffCard = {
    kind: "diff",
    title: `Search engines and AI now read ${biz.name} as a ${type}${rating ? `, rated ${rating.ratingValue} by ${rating.reviewCount}` : ""}`,
    changes,
    links: [{ label: "Open your pages", link: "/microsites" }],
    copyBlock: { label: "Copy the block for your own website", text: paste.code },
    // say-ok: his own message, sent by his press of a button
    actions: biz.website ? [{ label: "Check my site picked it up", prompt: "Run a website audit and tell me whether my site now carries the new signals." }] : [],
    agent: "geo_seo",
  };
  const result = [
    `Done for you: every page we host now tells engines you're a ${type}${rating ? `, rated ${rating.ratingValue}★ by ${rating.reviewCount} reviews` : ""}, and the finished block for your own website is ready below, to paste in or forward to whoever runs it.`,
    ``,
    `• Our pages: ${type}${rating ? ` + AggregateRating ${rating.ratingValue} (${rating.reviewCount})` : " (no rating claimed, no reviews on file)"} on every microsite and the Live Page`,
    `• Your site: the ready-made block covers ${paste.included.join(", ")}`,
    ...(paste.missing.length ? [`• Left blank on purpose: ${paste.missing.join("; ")}`] : []),
  ].join("\n");
  return { card, result };
}

export async function execGenerateSchemaMarkup(biz: Business, userId: number): Promise<string> {
  let reviews: unknown[];
  try { reviews = await getReviewsByBusinessId(biz.id); } catch (e) {
    console.error(`[schema markup] biz=${biz.id}: the reviews could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your reviews, which the rating in the markup comes from");
  }
  const rating = aggregateRatingFor(reviews as Array<{ rating: number | null }>);
  const paste = buildSchemaMarkup(biz);
  const { card, result } = schemaCard(biz, rating, paste);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "geo_seo",
      content: card.title, metadata: { kind: "crew_answer", cards: [card] },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "schema_markup_generated", details: `${schemaTypeFor(biz.industry)}${rating ? ` · ${rating.ratingValue} (${rating.reviewCount})` : ""} · paste block ${paste.included.length} fields`,
  }).catch((e) => backgroundWriteFailed("the activity log line (schema_markup_generated)", e));
  return result;
}
