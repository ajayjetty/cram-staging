/**
 * WHO CAN BE ASKED FOR A REVIEW DECIDES WHETHER THE BUTTON IS OFFERED (Bug 260).
 *
 * Bug 229 narrowed who a review request goes to on a trade with its own rule (a brokerage asks
 * its own clients, never its tenants or vendors). Four suggestion buttons still offered "Ask
 * recent customers for a review" with no check, and on a brokerage with no closed deal they led
 * to "Nobody in your contacts is a client". The button is now offered only when somebody can be
 * asked. A trade with no rule asks every contact, as before. A read that fails offers nothing:
 * a button that leads to "I could not read" is no better than one that leads to nobody.
 */
import { reviewAudienceFor } from "./verticalModule";

/** The prompt every review-request button sends. */
export const REVIEW_ASK = "Ask my recent customers for a Google review.";

export async function canAskForReviews(businessId: number): Promise<boolean> {
  try {
    const a = await reviewAudienceFor(businessId);
    return !a || a.ids.size > 0;
  } catch {
    return false;
  }
}

/** The card with its review-request buttons taken off when nobody can be asked. */
export async function reviewAskOnlyIfSomebody<T extends { actions?: Array<{ prompt: string }> }>(businessId: number, card: T): Promise<T> {
  if (!card.actions?.some((a) => a.prompt === REVIEW_ASK)) return card;
  if (await canAskForReviews(businessId)) return card;
  card.actions = card.actions.filter((a) => a.prompt !== REVIEW_ASK);
  return card;
}
