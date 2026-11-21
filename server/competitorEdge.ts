// WHY the better-rated businesses nearby are better rated.
//
// "You're 0.3★ behind the practices near you" is a measurement. The obvious next question
// is the one an owner actually cares about, *why?*, and the answer is sitting in public:
// their reviewers say what they liked, in their own words, on the same page as the rating.
//
// So: read their reviews and yours, and name what theirs praise that yours never mention.
//
//   "Patients at the two better-rated practices keep mentioning short waiting times and
//    being seen the same day. Nobody says that about you, yours praise the staff."
//
// That is a competitive insight a local owner cannot get anywhere else, and it costs one
// extra Places call per competitor.
//
// ⚠️ **Strictly grounded.** The model may only use the review text handed to it, and is
// told to return nothing when nothing stands out. An invented weakness ("patients say
// you're expensive") would be defamatory about a real business and unfalsifiable to the
// owner, far worse than an empty result.

import { invokeLLM } from "./_core/llm";
import { extractJsonObject } from "./businessContext";

export type ReviewedBusiness = {
  name: string;
  rating: number | null;
  reviews: Array<{ rating: number; text: string }>;
};

export type CompetitorEdge = {
  /** What their reviewers praise that this business's reviews never mention. */
  theirEdge: string[];
  /** What this business is already praised for, the thing to lean on, not fix. */
  yourStrength: string[];
  /** One line the crew can say out loud. Empty when there's nothing honest to say. */
  summary: string;
};

/** Below this there isn't enough language to draw a conclusion from. */
const MIN_REVIEWS = 3;

/**
 * Compare review language between a business and its better-rated neighbours.
 *
 * Returns null, deliberately, and often, when the comparison can't be made honestly:
 * too few reviews on either side, no competitor actually rated higher, or the model found no
 * difference in the reviews. A failed call or an unreadable answer throws its direct error
 * (the owner, 10-05); it is never read as "nothing stands out".
 */
export async function compareByReviews(
  self: ReviewedBusiness,
  betterRated: ReviewedBusiness[],
): Promise<CompetitorEdge | null> {
  const rivals = betterRated.filter(
    // Rule 4: a rating not on file is never 0; with either side unknown the two are not compared.
    (c) => c.reviews.length >= MIN_REVIEWS && c.rating != null && self.rating != null && c.rating > self.rating,
  );
  if (!rivals.length || self.reviews.length < MIN_REVIEWS) return null;

  const fmt = (b: ReviewedBusiness) =>
    `${b.name} (${b.rating != null ? `${b.rating}★` : "rating not on file"}):\n${b.reviews.map((r) => `  - "${r.text}"`).join("\n")}`;

  {
    const resp = await invokeLLM({ factsOnly: true,
      messages: [
        {
          role: "system",
          content:
            "You compare what customers SAY about local businesses. Use ONLY the review text provided, never general knowledge about the industry, never an assumption. If the reviews do not support a clear difference, return empty arrays. Output STRICT JSON only.",
        },
        {
          role: "user",
          content: `THIS BUSINESS: ${fmt(self)}

BETTER-RATED NEARBY:
${rivals.map(fmt).join("\n\n")}

Compare the LANGUAGE of the reviews.
- "theirEdge": up to 3 SHORT phrases (3-6 words) describing what the better-rated businesses' reviewers repeatedly praise, that this business's reviewers do NOT mention. Concrete things customers noticed, "seen the same day", "no waiting around", "explained the pricing upfront", never abstractions like "better service" or "professionalism".
- "yourStrength": up to 2 SHORT phrases this business's OWN reviewers praise.
- Only include something if it genuinely appears more than once, or is strikingly specific. An empty array is the correct answer when the reviews are all generic.
Return JSON: {"theirEdge":["seen the same day"],"yourStrength":["friendly reception team"]}`,
        },
      ],
    });

    const msg = resp.choices[0]?.message as { content?: string; reasoning?: string } | undefined;
    const raw = String(msg?.content ?? "").trim();
    if (!raw) throw new Error(`The review comparison was not made: the AI returned no text (stop reason: ${resp.choices[0]?.finish_reason ?? "none"}).`);
    const obj = extractJsonObject(raw);
    if (!obj || !Array.isArray((obj as any).theirEdge)) throw new Error(`The review comparison was not made: the AI's answer was not the comparison asked for (${raw.slice(0, 200)}).`);
    const clean = (v: unknown): string[] =>
      (Array.isArray(v) ? v : [])
        .filter((x): x is string => typeof x === "string" && x.trim().length > 2)
        // parse-only: punctuation trimmed for display
        .map((x) => x.trim().replace(/\.$/, "")); // every phrase, whole

    const theirEdge = clean((obj as any)?.theirEdge);
    const yourStrength = clean((obj as any)?.yourStrength);
    if (!theirEdge.length) return null; // nothing honest to report

    const rivalNames = listOf(rivals.map((r) => r.name));
    const summary =
      `Reviewers at ${rivalNames} keep mentioning ${listOf(theirEdge)}, none of your reviews say that` +
      (yourStrength.length ? `; yours praise ${listOf(yourStrength)}.` : ".");

    return { theirEdge, yourStrength, summary };
  }
}

function listOf(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
