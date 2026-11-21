/**
 * What the crew may offer the owner, and the handler that honours each offer.
 *
 * The registry below is what remains: the market card's offers (server/marketOffers.ts)
 * are built from it. The picker that chose offers at the end of an old-planner turn
 * (suggestNextMoves) went with that planner in Improvement 35; the loop makes its own.
 *
 * THE COMPLAINT THIS ANSWERS
 *
 * The crew reported and stopped. It would draft a campaign, state the score, find the
 * partners, and then go quiet, leaving the owner to work out what the next useful thing
 * even was. A good consultant finishes with "and if you want to pull further ahead, we could
 * do either of these two, shall I?".
 *
 * ⚠️ AN OFFER IS A PROMISE
 *
 * Every offer below must be something this platform ACTUALLY DOES TODAY. Not something it
 * could plausibly do, not something a future version might. One offer we can't honour costs
 * more trust than ten useful ones earn, and the owner has no way to tell them apart until
 * they click.
 *
 * So offers cannot be written freehand. Each one names a `capability` from the registry
 * below, and every entry in that registry is pinned to a real, named handler: an action
 * the one door in routers.ts (executeGoalActionHeadless) runs. `nextMoves.test.ts` fails if
 * a handler named here has no case there.
 *
 * Two offers I wrote first and deleted, as the standard to hold:
 *   - "Approve the posts", approving a social post is a UI action on the Social page. There
 *     is no orchestrator action for it, so the crew would have said "just say the word" and
 *     then not been able to.
 *   - "Approach my shortlist", drafting outreach to a saved business is a tRPC mutation the
 *     partner card calls per-business. Nothing handles it from chat, so the offer was fiction.
 *
 * Second rule: offer from THEIR state, never from a menu. A generic "want a social post?"
 * after every turn is wallpaper. Each rule fires on a checkable fact about this business -
 * an unsent draft, reviews unanswered, no structured data. If nothing is true we offer
 * nothing, and that silence is correct.
 */

/**
 * The only things we may offer, each pinned to what actually executes it.
 *
 * Adding a row here is a claim that the handler exists. Check it before you add one.
 */
export const CAPABILITIES = {
  // `{subject}` is substituted by the caller. It has to be in the prompt rather than left to
  // "it", because the button starts a NEW turn and a bare "post about it" makes the crew
  // guess what "it" was.
  social_post: {
    prompt: "Write a social post about {subject}.",
    handler: "orchestrator:create_social_post",
  },

  // ── Acting on someone the market feed found ───────────────────────────────────────
  // These are the buttons on an opportunity card. They only ever appear when the find
  // resolved to a real listing, see server/marketOffers.ts.
  //
  // Both DRAFT and stop. `draft_partner_outreach` parks the pitch in Co-Marketing with no
  // sent timestamp; emailing a local business who never opted in stays behind the explicit
  // one-per-click confirm on that page.
  pitch_space: {
    prompt: "Draft an outreach email to {subject}.",
    handler: "orchestrator:draft_partner_outreach",
  },
  intro_partner: {
    prompt: "Draft an outreach email to {subject}.",
    handler: "orchestrator:draft_partner_outreach",
  },
  save_lead: {
    prompt: "Save {subject} as a lead.",
    // → the contact door's op add (change_record kind contact), which is where saved contacts live.
    handler: "orchestrator:change_record",
  },
  offer_perk: {
    prompt: "Create an offer aimed at {subject}.",
    // → the offer door's op create (change_record kind offer).
    handler: "orchestrator:change_record",
  },
} as const;

export type CapabilityKey = keyof typeof CAPABILITIES;

/** A brief as one line, whole: substituted into a `{subject}` prompt, it becomes the next turn's message. */
export function shortSubject(raw: string): string {
  // parse-only: whitespace / typography
  return (raw ?? "").replace(/\s+/g, " ").trim();
}
