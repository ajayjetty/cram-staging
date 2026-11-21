/**
 * WHAT A REVIEW REPLY AND A REVIEW REQUEST ARE, SAID ON SCREEN (G3.9, 10-17; rule 9: the screen says what, never how).
 * One place for the web (Reputation, Review requests) and the server's own lines, so a stored status word ("approved",
 * "posted", "clicked") never reaches the screen as it is kept. Keyed by the stored values (server/entities/horizontal/
 * reviews.ts types them; reviews.contracts.test.ts holds every value to a word here).
 */

/** A drafted reply's state. */
export const REPLY_STATE_SAID: Record<string, string> = {
  draft: "Waiting for your yes",
  approved: "Approved, not on Google yet",
  rejected: "Skipped",
  posted: "On Google",
};

/**
 * A reply marked posted with no day of his yes on file was marked by the old path (deleted 10-17) without being posted;
 * those cannot be told apart from Google's word, so they are said as approved. Every reply posted since carries both days.
 */
export function replyStateSaid(r: { status: string; approvedAt?: Date | string | null }): string {
  if (r.status === "posted" && !r.approvedAt) return REPLY_STATE_SAID.approved;
  return REPLY_STATE_SAID[r.status] ?? "";
}

/** A review request's state, as the email service reported it. */
export const REQUEST_STATE_SAID: Record<string, string> = {
  sent: "Asked",
  opened: "Opened the email",
  clicked: "Opened the review page",
  completed: "Left a review",
  failed: "Did not go",
};

/**
 * A REVIEW GIVEN NO STARS (G3.9, rule 3): Google can send a review with no star rating; it is kept with its stars empty,
 * never a figure made up for it. Every reader says so in these words and leaves it out of averages and star counts.
 */
export const NO_STARS = "no stars given";

/** The reviews that gave stars, typed as such: the only ones an average or a count of stars reads. Pure. */
export function starred<T extends { rating: number | null | undefined }>(rs: readonly T[]): Array<T & { rating: number }> {
  return rs.filter((r): r is T & { rating: number } => typeof r.rating === "number");
}

/** The average stars of the reviews that gave stars; null when none did. Unrounded. Pure. */
export function averageStars(rs: readonly { rating: number | null | undefined }[]): number | null {
  const s = starred(rs);
  return s.length ? s.reduce((sum, r) => sum + r.rating, 0) / s.length : null;
}

/** A review's stars, said: "4/5 stars", or "no stars given". Pure. */
export function starsSaid(rating: number | null | undefined): string {
  return typeof rating === "number" ? `${rating}/5 stars` : NO_STARS;
}

/** Short: "4★", or "no stars given". Pure. */
export function starsShort(rating: number | null | undefined): string {
  return typeof rating === "number" ? `${rating}★` : NO_STARS;
}

/** As a label: "4-star", or "no stars given". Pure. */
export function starLabel(rating: number | null | undefined): string {
  return typeof rating === "number" ? `${rating}-star` : NO_STARS;
}

/** A review named by its stars, no article: "4-star review", or "review with no stars given". Pure. */
export function reviewWithStars(rating: number | null | undefined): string {
  return typeof rating === "number" ? `${rating}-star review` : `review with ${NO_STARS}`;
}
