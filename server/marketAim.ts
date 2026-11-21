/**
 * Aiming the market feed at the growth plan.
 *
 * THE COMPLAINT THIS ANSWERS
 * "i want news like related to the growth strategy man… THATS IT, thats the missing piece."
 *
 * The first pass took `subjectTokens` of the mission title and the current move and bolted
 * them onto one extra news query. On a test account's mission that produced:
 *
 *     fill, empty, daytime, utilize, collaboration
 *
 * Three of those five are GOAL VERBS. A local-news search for "fill OR empty OR utilize"
 * finds nothing a business could use, and nothing in the ranking or on the card knew about
 * the plan at all, so the link existed only in the query string, invisibly, and badly.
 *
 * WHAT A PLAN ACTUALLY CONTRIBUTES
 *
 * A mission says what the business is trying to ATTRACT and what it's trying to SELL. Those
 * are nouns, workshops, coworking, membership, corporate, music, and they're what a
 * useful headline shares words with. The verbs describe the owner's own effort and are
 * noise to everyone else. So this module keeps the nouns and throws the effort away.
 *
 * NO WORD OF THE PLAN IS READ BY CODE (the owner's rule 14, 10-16). The noun picker, its
 * effort, boilerplate and stop-word lists, and the headline-shares-two-plan-words match are
 * gone. What is left:
 *
 *   aimFromMission()  - the plan as written (the current move's title, then the goal), handed
 *                       whole to the live-search model, which reads it.
 *   planFit()         - a find of the right SHAPE for a move hunting prospects, from typed
 *                       fields only: the move's pinned tactic, the find's kind, reachability,
 *                       consumer-facing flag and the story the live-search model gave it.
 *
 * Deterministic: same mission and same find always give the same answer, which is what lets
 * the boost live at read time without the panel reshuffling under the owner.
 */
import type { MissionState } from "./missions";
import { tacticByKey } from "../shared/playbooks";

/** One open move. */
export type AimMove = { n: number; title: string; tacticKey?: string | null };

export type MarketAim = {
  missionTitle: string;
  /**
   * The plan in its own words, for the live-search model to read: the current move's title,
   * then the mission's goal. Never split into words or filtered by code.
   */
  keywords: string[];
  moves: AimMove[];
};

/**
 * What the plan is trying to do, and its open moves. Done and skipped moves contribute
 * nothing: a feed aimed at work already finished is a feed aimed at the past.
 */
export function aimFromMission(state: MissionState | null): MarketAim | null {
  if (!state) return null;
  const open = state.moves.filter((m) => m.status !== "done" && m.status !== "skipped");
  const moves: AimMove[] = open.map((m) => ({
    n: m.n,
    title: m.title,
    tacticKey: (m as { tacticKey?: string | null }).tacticKey ?? null,
  }));
  const goal = String((state.mission as { goal?: string | null }).goal ?? "").trim();
  const keywords = [moves[0]?.title?.trim() ?? "", goal].filter(Boolean);
  return { missionTitle: state.mission.title ?? "", keywords, moves };
}

export type PlanFit = {
  moveN: number;
  moveTitle: string;
  /** Kept for the card's shape; nothing is matched on words any more. */
  matched: string[];
  boost: number;
  /** `prospect`: the story IS the kind of thing this move goes looking for. */
  via: "prospect";
};

/**
 * True when this move is shopping for local businesses to approach: its pinned playbook tactic
 * belongs to co-marketing (the catalog's own subgoal). Improvement 34: a word-stem list on the
 * move's title (partner, corporate, cross-promotion) used to decide it; a step with no tactic
 * is not treated as one.
 */
export function wantsProspects(move: AimMove): boolean {
  return !!move.tacticKey && tacticByKey(move.tacticKey)?.subgoal === "co-marketing";
}

/**
 * Which move, if any, this find serves: only a reachable, consumer-facing nearby BUSINESS that
 * the live-search model did not call a closing, for the first open move hunting prospects.
 * A closing business is not a partner; the card already offers to court its customers.
 */
export function planFit(
  find: {
    /** A `market_business` find that we can actually reach is a prospect; news isn't. */
    kind?: string | null;
    actionable?: boolean;
    /** From the resolved listing. Only a consumer-facing neighbour is a partner. */
    consumerFacing?: boolean | null;
    /** What happened, as the live-search model that wrote the find said it (MarketFind.story). */
    story?: string | null;
  },
  aim: MarketAim | null,
): PlanFit | null {
  if (!aim || !aim.moves.length) return null;
  const isBusiness = find.kind === "market_business";
  if (!isBusiness || !find.actionable || find.story === "closing" || find.consumerFacing !== true) return null;
  const hunter = aim.moves.find(wantsProspects);
  if (!hunter) return null;
  return { moveN: hunter.n, moveTitle: hunter.title, matched: [], boost: PROSPECT_BOOST, via: "prospect" };
}

/** A find of the right shape for a move hunting prospects. */
export const PROSPECT_BOOST = 6;

/**
 * The line the card shows: why this is on screen, in terms of the owner's own plan.
 *
 * Names the move by number and title because that's how the plan is displayed everywhere
 * else, the progress line under the composer says "move 3 of 7", so a card saying "helps
 * move 3" lands without explanation.
 */
/**
 * ONE line saying what THIS find is worth to THIS business.
 *
 * ⚠️ The old version was three fixed sentences chosen by story type, so every opening in
 * town read "X is new nearby and hasn't met you yet", including a 52,000 sq ft office
 * lease, where the honest answer is "that's 300 people who need somewhere to hold offsites".
 * The owner's question was exactly right: *how is this useful for Sound Urrow?*
 *
 * Three sources of specificity, best first, and none of them invented:
 *   1. The live-search summary. The model was asked "what could this business DO about it"
 *      and answered against this business's own trade and plan, it is already the
 *      customised line, and it was being buried as grey body text.
 *   2. The plan move it serves, named.
 *   3. The story type, with the entity's name.
 *
 * Deterministic: same find, same plan, same sentence.
 */
export function whyItMatters(
  find: {
    kind?: string | null;
    title?: string | null;
    description?: string | null;
    source?: string | null;
    entity?: { name?: string | null } | null;
    /** What happened, as the live-search model that wrote the find said it (MarketFind.story). */
    story?: string | null;
  },
  _fit: PlanFit | null,
): string {
  const who = String(find.entity?.name ?? "").trim();

  // 1. The live search already answered "what could you do about this", for this business.
  //    ⚠️ For EVERY live-search engine, not just Perplexity. Gating this on one source left
  //    the other two showing a generic line AND their own summary underneath, two
  //    explanations of the same card, the second one cut off mid-sentence.
  //    ⚠️ …but only when it's a COMPLETE thought. A summary that had to be cut ends in an
  //    ellipsis, and a reason that stops mid-sentence is worse than a plainer one that
  //    finishes: the owner is being asked to trust this card, and a dangling "or…" reads as
  //    a broken app. When the engine rambles, fall through to the built sentence below,
  //    which is short and always complete.
  const summary = String(find.description ?? "").trim();
  const complete = summary.length > 20 && !summary.endsWith("…") && !summary.endsWith("...");
  if (LIVE_SEARCH.has(String(find.source)) && complete) return summary;

  // ⚠️ NO em-dashes, and no "the kind of thing X is looking for".
  //
  // The plan badge sits directly above this line and already names the move, so repeating it
  // made every card say the same thing twice in one breath. And the owner's read on the
  // punctuation was right: a sentence hinged on two em-dashes is how a machine writes, not
  // how anyone talks about their own street. Short sentences, full stops.
  if (find.kind === "market_event") {
    return who
      ? `${who} is running this nearby. They may still need a venue or a supplier.`
      : `Happening nearby. Worth knowing where your customers will be.`;
  }
  if (find.story === "closing") {
    return who
      ? `${who} is winding down. Their regulars will need somewhere else.`
      : `A local closure. Those customers are in play.`;
  }
  if (find.story === "moving") {
    return who
      ? `${who} is moving in. Introduce yourself before they settle.`
      : `A business is moving nearby.`;
  }
  if (find.story === "expanding") {
    return who
      ? `${who} is bringing staff into the area. Teams need somewhere to meet.`
      : `New staff arriving nearby. Teams need somewhere to meet.`;
  }
  // A Places sweep diffed a new listing in, or the engine said it opened. Otherwise no model
  // said what happened (a Google News headline), so the line claims nothing about the story.
  if (find.story === "opening" || find.source === "places") {
    return who ? `${who} is new nearby and hasn't met you yet.` : `New nearby.`;
  }
  return who ? `${who} is in the local news.` : `In the local news nearby.`;
}

/** The engines that answer "what could this business DO about it" in their own words. */
const LIVE_SEARCH = new Set(["perplexity", "chatgpt", "google_ai"]);

export function planFitLine(fit: PlanFit | null): string {
  if (!fit) return "";
  // "A prospect for" says only that it's the right kind of thing to approach, which is all
  // the typed fields can say.
  return `A prospect for move ${fit.moveN}: ${fit.moveTitle}`;
}
