/**
 * Which catalog tactics the crew can ACTUALLY run as a goal step, the honesty gate.
 *
 * WHY THIS EXISTS
 *
 * The catalog transcribes 142 tactics. Only some carry `exists` (a real orchestrator
 * action), and of those only some make sense as a headless goal step, an action that
 * needs a specific customer, review or partner the step can't name honestly is not one
 * the crew can "just do". Before this file, the composer offered every tactic as
 * tickable and the goal executor, handed one with no real handler, picked the nearest
 * thing on its menu (usually the old landing page maker), so "Menu / price / hours updates by
 * voice" came back as a generic landing page and reported itself done. Faked work, the
 * one thing this product must never ship.
 *
 * So: a tactic is RUNNABLE only when its `exists` action is on the short list below.
 * Everything that composes or executes tactics reads this one predicate, the composer
 * (untickable rows), the starter goal (never picks a fake), the executor (pins the real
 * handler). Owner-class tactics are separately COMPOSABLE: they run nothing, but they
 * block to the owner with an honest instruction, which is a true step.
 *
 * Shared, not server-only, so the picker can grey out a row for the same reason the
 * server would refuse it.
 */

import type { Tactic } from "./types";

/**
 * Actions a goal step can run headless and honestly. The first ten are the goal
 * executor's free-choice menu; the rest are real handlers that were walled off from
 * goals but need nothing a step can't supply (an ad plan is drafted from the business,
 * a review reply is drafted from reviews that exist, and the handler says so if none do).
 *
 * Deliberately NOT here, with the reason:
 *  - a booking, a loyalty visit, a tag or a task (the general change door, change_record): a change to his records
 *    is his to make, held for his yes when a step names one (routers.ts goalStepThroughLoop);
 *  - draft_partner_outreach, needs a real partner the crew has not yet found;
 *  - send_campaign / approve_review_response, these SEND or claim posting; the send
 *    path is create → owner approves, never a bare step;
 *  - publish_to_site, the owner's own words, behind an explicit-ask gate by design.
 */
export const GOAL_RUNNABLE_ACTIONS = [
  "run_geo_analysis",
  "run_competitor_analysis",
  "run_website_audit",
  "web_research",
  // A page is written with draft (the owner's spec 10-22; the old landing page maker is deleted): it saves a draft, never publishes.
  "draft",
  "create_campaign",
  "find_partners",
  "create_ad_plan",
  "draft_review_response",
  // Backlog engines, each reads the account's own records and produces a result card.
  "refresh_customer_segments",
  "create_loyalty_program",
  "generate_schema_markup",
  "resend_to_non_openers",
  "create_live_page",
  "enable_booking_funnel",
  "event_promotion_pack",
  "draft_partner_pitch",
  // E3, the recurring rows' own handlers (the rest reuse one-shot handlers on a cadence).
  "review_velocity_check",
  "refresh_stale_pages",
  // The essentials pass (2026-09-09): the five every goal reaches for first.
  "keyword_research",
  "rewrite_on_page",
  "check_crawler_readiness",
  "speed_to_lead",
  "publish_blog_post",
  // Priority §1 (2026-09-10): the owner's own words and facts on OUR hosted pages. Both are
  // owner-input, a step never composes them unprompted; publish_to_site's explicit-ask gate
  // (wantsPublishToSite) refuses a step whose text does not say "publish this: …".
  "publish_to_site",
  // Priority §2: the three that read the account's own records and rank what they find.
  "missed_inquiry_digest",
  "no_show_ladder",
  "recall_engine",
  "create_sequence",
  "enrol_sequence",
  "create_referral_program",
  // The page rows: a question or a quote that came from a record, never from the model.
  "build_faq_hub",
  "build_qa_pages",
  "build_review_wall",
  "harvest_testimonial",
  // Priority §4, the Google listing. Each is honest when it cannot write: the step
  // reports the real state (our API access, their connection) instead of failing.
  "connect_google_business",
  "gbp_post",
  "gbp_seed_qa",
] as const;

export type GoalRunnableAction = (typeof GOAL_RUNNABLE_ACTIONS)[number];

/**
 * RUNNABLE ACTIONS WHOSE INPUTS ARE CLAUDE'S (step 6, the owner's order 10-21): the tool no longer picks its own record or
 * words, so a step runs it through the one tool loop, told the tool, and Claude passes them; never headless with none.
 */
export const GOAL_LOOP_ACTIONS: readonly GoalRunnableAction[] = ["resend_to_non_openers", "draft", "gbp_post", "rewrite_on_page"];

const RUNNABLE = new Set<string>(GOAL_RUNNABLE_ACTIONS);

/**
 * Tactics whose handler is real and goal-safe, but which mean NOTHING, or do harm, until
 * the owner supplies the one thing only they can. Auto-composed with that blank, the model
 * fills it in itself. Live, "Help me research X" with no X researched "expanding into
 * member-based offerings" that nobody asked about and reported it done. The same shape,
 * with higher stakes, sits behind the others:
 *
 *  - research-on-demand, research WHAT? The subject is the owner's.
 *  - offer-campaigns, change_record kind offer, op create makes a LIVE offer with whatever title and price the
 *    model writes, and the receptionist quotes live offers to callers. A discount the
 *    owner never set, told to real customers, is not a draft, it's a promise.
 *  - event-announcement-blasts, an announcement of WHICH event? None was named, so one
 *    gets invented.
 *  - task-queue-escalation, a task the crew "cannot finish" is defined by what it tried;
 *    as a standalone step it is a task with a made-up title.
 *
 * All four still run when the owner asks for them in their own words (the chat path, the
 * curated presets whose step text supplies the specifics). They are never auto-picked.
 */
const NEEDS_OWNER_INPUT: Record<string, string> = {
  "research-on-demand": 'use "Help me research…" on the Insights card and say what to look into',
  "offer-campaigns": "tell the assistant the offer, what it is, the price, who it's for, and it goes live from your words, not the crew's",
  "event-announcement-blasts": "tell the assistant which event, and it drafts the announcement",
  "task-queue-escalation": "tell the assistant the task, and it goes on your list",
  // create_loyalty_program writes terms the receptionist will quote to callers.
  "rewards-program-setup": "tell the assistant the reward and how many visits earn it, \"ten visits gets a free session\", and it sets the program up from your words",
  // event_promotion_pack announces an event; an unnamed one would be invented.
  "event-promotion-packs": "tell the assistant which event and when, and it drafts the announce / reminder / day-of pack",
  // A give/get the crew invented would be a promise the owner never made to real customers.
  "referral-program": "tell the assistant both halves, what the friend gets and what the person who sent them gets, and it goes live from your words",
  // publish_to_site puts the owner's words on their public Live Page; crew-written copy is held.
  "publish-by-chat": "tell the assistant \"publish this on my page: …\" with the words, and it goes live from your words",
  // his business profile (change_record kind business) rewrites the facts every hosted page states, theirs to say.
  "site-updates-by-voice": "tell the assistant the new hours, phone or address and every hosted page shows them the same day",
  // enrol_sequence is THE switch: it activates a ladder and the runner then sends the real
  // emails on the next tick. The design's approval is "the owner asked, having read the
  // copy", true in chat, false for a starter goal that composed the step on its own.
  // Verified live 2026-09-11: the Email & SMS starter seeded create_sequence then
  // enrol_sequence back to back, and touch 1 went out a minute after the step ran.
  "abandoned-inquiry-followup": "read the ladder the crew drafted, then tell the assistant \"turn on the follow-up sequence\", that is the approval, and the sends start from it",
  "re-engagement-sequence": "read the ladder the crew drafted, then tell the assistant \"turn on the re-engagement sequence\", that is the approval, and the sends start from it",
};

/** The tactic runs, but only once the owner supplies its subject, never auto-composed. */
export function needsOwnerInput(t: Pick<Tactic, "key">): boolean {
  return t.key in NEEDS_OWNER_INPUT;
}

/** What to tell the owner instead, for a tactic that needs their input. */
export function ownerInputHint(t: Pick<Tactic, "key">): string | null {
  return NEEDS_OWNER_INPUT[t.key] ?? null;
}

/** The general change door a library row may be pinned to, with its kind and op (Tactic.op). */
export const RECORD_DOOR = "change_record";
/**
 * THE ONE READ A LIBRARY ROW MAY BE PINNED TO (step 3, the owner's order 10-21): a row whose work is reading his records and
 * judging them (who has gone quiet, the week's numbers) is run by the loop with query_records; Claude judges from the rows.
 */
export const READ_DOOR = "query_records";

/** The work a row does, for telling two rows apart: its action, and its kind and op when it is a change to his records. Pure. */
export function workOf(t: Pick<Tactic, "exists" | "op"> | undefined): string | undefined {
  if (!t?.exists) return undefined;
  return t.op ? `${t.exists} ${t.op.kind} ${t.op.op}` : t.exists;
}

/**
 * The crew can run this tactic itself, headless, and it will do what the row says: its action is on the list, or it is a
 * change to his records by a named kind and op (Tactic.op), which the loop makes and holds for his yes.
 */
export function isRunnable(t: Pick<Tactic, "exists" | "op">): boolean {
  return !!t.exists && (RUNNABLE.has(t.exists) || (t.exists === RECORD_DOOR && !!t.op) || t.exists === READ_DOOR);
}

/**
 * A plan may carry this tactic honestly: either the crew runs it (isRunnable) without
 * needing the owner to fill in a blank, or it is the OWNER's, a real step that blocks with
 * an instruction. Ops- and recurring-class tactics with no handler are neither; a plan that
 * lists them is promising a scheduler job or a human team that this codebase does not have.
 */
export function isComposable(t: Pick<Tactic, "key" | "exists" | "op" | "execution">): boolean {
  return (isRunnable(t) && !needsOwnerInput(t)) || t.execution === "owner";
}

/** How many of a subgoal's tactics the CREW can run on its own, the picker shows a one-click
 *  "let the crew handle it" only when this is > 0, because a starter goal made of nothing but
 *  owner errands (or blanks for the owner to fill) is not the crew handling anything. */
export function crewRunnableCount(tactics: Array<Pick<Tactic, "key" | "exists" | "op">>): number {
  return tactics.filter((t) => isRunnable(t) && !needsOwnerInput(t)).length;
}
