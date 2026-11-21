/**
 * The launch handoff, as STRUCTURE rather than a wall of monospace text.
 *
 * The first version of this returned one big fixed-width string with dot leaders, which
 * the client dropped into a `<pre>`. It contained the right facts and was still useless:
 * you cannot copy one field out of it, you cannot tell where Meta ends and Google begins
 * at a glance, and you lose your place the moment you tab over to the console.
 *
 * So the builder emits this shape, the client renders real UI from it, and
 * `handoffToText` serialises the SAME structure for the clipboard, one source of truth,
 * so the copied version can never disagree with what's on screen.
 */

/** One field in a platform's console, in that console's own words. */
export type HandoffField = {
  /** The console's OWN label, verbatim, "Ad set > Daily budget", not our wording. */
  label: string;
  /** What the owner enters. Kept short; this is the thing they're pasting. */
  value: string;
  /** Exact text for the copy button when it differs from `value` (e.g. raw lat/lng). */
  copy?: string;
  /** Multi-value fields, keywords, headlines, descriptions, one entry per line. */
  items?: string[];
  /** Why this setting matters, or how to find it. Secondary text. */
  hint?: string;
  /** A problem the owner must fix; rendered as a warning, not a hint. */
  warn?: string;
};

/** One console (or the money summary), rendered as its own card. */
export type HandoffSection = {
  /** Stable id, also the localStorage key for tick-off progress. */
  key: string;
  /** "Meta Ads Manager" */
  title: string;
  /** Which of this plan's surfaces this section covers. */
  subtitle?: string;
  /** Deep link to the exact console screen, so it's one click not a hunt. */
  url?: string;
  /** Plain-language framing shown above the fields. */
  intro?: string;
  fields: HandoffField[];
};

export type AdHandoffPlan = {
  campaignName: string;
  /** The money, stated once, in one sentence, the loudest question owners ask. */
  budgetLine: string;
  sections: HandoffSection[];
  /** Things we genuinely cannot do for them (a Page, billing, the pixel). */
  prerequisites: string[];
};
