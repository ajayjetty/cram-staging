/**
 * The goal's name (Improvement 34, section B).
 *
 * The goal is named by the strategy's own phase title, as the planner wrote it. A regex used
 * to judge whether that title "sounded like a goal" (an observation such as "You're rated
 * 4.9★" was swapped for the owner's own words); no code judges the planner's words now. Only
 * an empty title falls back to the first step's title. Nothing is cut (owner rule 1).
 */

export function goalShapedTitle(phaseTitle: string, _ownerAsk?: string | null, firstMoveTitle?: string | null): string {
  const phase = (phaseTitle ?? "").trim();
  if (phase) return phase;
  return (firstMoveTitle ?? "").trim();
}
