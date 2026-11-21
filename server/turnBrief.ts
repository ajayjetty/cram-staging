// One brief per turn, shared by every asset the turn builds.
//
// THE BUG THIS EXISTS TO FIX
// Ask the crew for a flyer, a landing page and an email about the same thing and you got
// three documents that disagreed about your own business, one said £15, one said £20, one
// invented a date nobody had mentioned. Not a model failure: a wiring failure.
//
// Each generator was handed a DIFFERENT, thinner slice of the request, under a different
// argument name, create_design got `topic`, create_ad_plan got `focus`, create_campaign
// got `goal`, create_social_post got `request`. The orchestrator wrote each slice
// separately, so they didn't even contain the same words. Three of the six then had no
// instruction against inventing specifics at all, and `create_ad_plan` was actively told
// to "Be specific and local" with nothing specific to work from. Invention was the only
// way to satisfy the prompt.
//
// So: one brief, built once from what the owner actually said, handed to all of them,
// with one rule about what may be stated. Same words in, same facts out.
//
// The strict-allow-list idea is lifted wholesale from the microsite generator
// (`detailsForPrompt` in ./micrositeDetails), which already solved this for ONE surface
// and is the only generator that never invented a price. This generalises it to the rest.

/**
 * The block every copy generator gets, verbatim and identical.
 *
 * ONE RULE, whatever the owner said (Improvement 34). It used to come in two shapes, and a
 * list of patterns (money, "free", weekdays, times) read the owner's sentence to choose
 * between "state none" and "state only these". That was code judging their words. Now the
 * generator is handed their words as the ONLY source of specifics and one rule covering
 * both cases, and it is the one reading them:
 *
 *   - what they stated is quoted and may be stated exactly as written, never rounded,
 *     extended or added to ("£15" quietly becoming "from just £15");
 *   - what they did not state is not known, and the weasel phrasings a model reaches for
 *     when it has no facts ("limited time", "starting at") are named and forbidden, so a
 *     flyer with nothing to say does not manufacture something.
 *
 * Returns "" when there's no brief at all, so callers can leave a prompt untouched rather
 * than paste an empty heading into it.
 */
export function briefBlock(brief: string): string {
  const s = (brief ?? "").trim();
  if (!s) return "";
  return `WHAT THE OWNER ACTUALLY ASKED FOR (their words, the single source of truth for this and every other asset in this batch):
"""
${s}
"""

The prices, dates, times, venues and capacities in their words above are the ONLY ones you
may state. State each exactly as written: do not round it, add a "from", extend a date into
a range, or add any specific they did not give. Anything not above is NOT known: leave it
out. If their words give none, state none, not even vaguely ("limited time", "this weekend",
"from just", "call for pricing", "spaces filling fast"); write copy that reads complete and
natural without them, because the owner adds specifics afterwards and a placeholder they
didn't ask for is worse than a blank. Other assets in this batch are working from this same
brief, so an invented detail here contradicts them.`;
}

/**
 * Fold the shared block into a generator's prompt.
 *
 * A helper rather than string concatenation at five call sites, because the ordering
 * matters and was easy to get wrong: the brief goes AFTER the business context and BEFORE
 * the output-shape instructions. Placed before the business context, models treated the
 * profile as a licence to elaborate; placed after the JSON shape, it read as a footnote and
 * got ignored.
 */
export function withBrief(prompt: string, brief: string): string {
  const block = briefBlock(brief);
  return block ? `${prompt}\n\n${block}` : prompt;
}
