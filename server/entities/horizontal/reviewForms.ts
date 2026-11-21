/**
 * THE REVIEW TOOLS' FORMS, MADE FROM THE REVIEW CONTRACT (G3.9, 10-17). The fields are the contract's own zod objects
 * (never a copy), so what the model reads (z.toJSONSchema of the form) and what checks its call are one thing.
 *
 * reply_to_reviews narrows which reviews are drafted by their stars and their site, the review's own facts, with what he
 * said and what was guessed declared beside them (defineEntity.ts provenanceForm): a narrowing he did not say is not used,
 * and nothing is drafted until it is asked back. Which reviews match is found in SQL from the contract's search.
 */
import { z } from "zod";
import { provenanceForm } from "../defineEntity";
import { defineControls } from "../controls";
import { factSlot } from "../factSlot";
import { REVIEW } from "./reviews";

/** What reply_to_reviews never narrows by: a sample review is never replied to (customerReviews keeps only real ones). */
const NOT_NARROWED = { sample: "a sample review is never replied to" };
/**
 * THE REVIEW'S FACTS reply_to_reviews NARROWS BY, FROM THE CONTRACT (rule 1): every fact its search filters by that holds a
 * choice, a figure or a yes or no (one value he names: a site, a number of stars), but NOT_NARROWED. A fact added to the
 * review of those kinds narrows the replies the day it is added; its gate (below) holds it too.
 */
const NARROWING_KINDS = ["enum", "integer", "number", "boolean"];
export const REPLY_FILTER_FIELDS = Object.keys(REVIEW.searchKeys)
  .filter((f) => !(f in NOT_NARROWED) && NARROWING_KINDS.indexOf(REVIEW.facts[f as keyof typeof REVIEW.facts]?.kind as string) >= 0) as Array<"rating" | "source">;

/** The two typed lists beside them: what he said, what was guessed. */
export const REPLY_TO_REVIEWS_PROVENANCE = provenanceForm([[REVIEW, REPLY_FILTER_FIELDS]]);

const own = REVIEW.domainSchema.shape as Record<string, z.ZodTypeAny>;

/** reply_to_reviews' own control, from the registry's tool controls (entities/controls.ts). */
const REPLY_TO_REVIEWS_CONTROLS = defineControls("reply_to_reviews", {
  limit: { label: "how many now", type: "count", min: 1, describe: "How many to draft now; none: 10. The reply says how many are left." },
});

export const REPLY_TO_REVIEWS_ARGS = z.object({
  // The contract's own objects, as they are: their lines are the contract's.
  ...Object.fromEntries(REPLY_FILTER_FIELDS.map((f) => [f, own[f]])) as { rating: z.ZodTypeAny; source: z.ZodTypeAny },
  limit: factSlot(REPLY_TO_REVIEWS_CONTROLS, "limit", "optional", undefined, { untold: true }),
  ...REPLY_TO_REVIEWS_PROVENANCE.shape,
}).strict();
