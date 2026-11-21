/**
 * The order of a goal's steps (Improvement 34, section B).
 *
 * The planner's order stands. A set of regexes (holidays, "build something", a price or a time)
 * used to move steps that "would need the owner to invent facts" to the end: code judging the
 * planner's words. The planner orders its steps, and a step that needs the owner's facts asks
 * for them when it starts, as every step does.
 */
export type RankableMove = { title: string; detail?: string };

export function rankMoves<T extends RankableMove>(moves: T[]): T[] {
  return [...(moves ?? [])];
}
