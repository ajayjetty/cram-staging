/**
 * THE REVIEW, REPLY AND REQUEST STORES (entity contracts, G3.9, 10-17): every write of reviews, reviewResponses and
 * reviewRequests, checked against its contract, scoped to the business, written with its line on the record of changes in
 * one transaction. Nothing else writes those tables (retiredLegacy.test.ts holds it).
 */
import { entityStore, registerDomainUndo } from "../store";
import { REVIEW, REVIEW_REPLY, REVIEW_REQUEST } from "./reviews";

export const REVIEW_STORE = entityStore(REVIEW);
export const REVIEW_REPLY_STORE = entityStore(REVIEW_REPLY);
export const REVIEW_REQUEST_STORE = entityStore(REVIEW_REQUEST);

/**
 * A REPLY GOOGLE TOOK IS NOT TAKEN BACK FROM CHAT (rule 6 the other way): "undo" of the change that posted it would mark it
 * as not posted while it stays on Google. Said, and left as it is. His yes and a skip are put back fact by fact.
 */
registerDomainUndo(REVIEW_REPLY.changeKind, ["post"], async () => ({
  said: "That reply is on Google, so it is not taken back from here: remove it on your Google profile if you want it gone. Nothing was changed.",
  undone: false,
}));

/**
 * A REVIEW READ FROM THE GOOGLE PROFILE, KEPT (the sync every six hours and the Sync button): through the review's store,
 * with Google's own id for it kept as the row's bookkeeping (a reply is posted to it). A blank name or a review with stars
 * and no words keeps none of them, never an empty one; a review Google gave no stars keeps none. True when kept; a review the contract refuses is said in the log by
 * its Google id and passed over, never kept untyped.
 */
export async function keepGoogleReview(businessId: number, r: { reviewId: string; reviewer: string; rating: number | null; comment: string; createTime: string }): Promise<boolean> {
  const words = (v: string) => (String(v ?? "").trim() ? String(v).trim() : undefined);
  const w = await REVIEW_STORE.create(businessId, {
    // No stars from Google: none kept (rule 3), never a figure in their place.
    source: "google", ...(r.rating != null ? { rating: r.rating } : {}), author: words(r.reviewer), text: words(r.comment), postedAt: r.createTime, sample: false,
  }, { op: "sync", columns: { externalId: r.reviewId } });
  if (!w.ok) console.error(`[reviews] biz=${businessId}: Google review ${r.reviewId} was not kept: ${w.refused}`);
  return w.ok;
}
