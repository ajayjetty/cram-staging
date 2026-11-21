/**
 * Pure logic behind the taxonomy-aware goal picker (GoalPicker.tsx), kept out of the
 * component so the grouping rules are testable without a DOM, the composerRank.ts
 * contract. The RANKING itself is not here: the picker imports rankSubgoals from
 * composerRank.ts, because the picker and the composer must order subgoals identically.
 */

/** The slice of dashboard.goalPresets the grouping reads. `subgoal` may be absent
 *  (the DemoPlan type) or null (the endpoint's wire shape), both mean "broad". */
export type PresetLite = { key: string; subgoal?: string | null };

/** The curated presets filed under one subgoal card, in preset-list order. */
export function presetsForSubgoal<P extends PresetLite>(presets: P[], subgoal: string): P[] {
  return presets.filter((p) => p.subgoal === subgoal);
}

/**
 * The broad presets, plans that honestly claim no single subgoal, for one goal tab.
 *
 * Today every broad preset ("Get me more customers", "Fill my quiet days") is a GROW
 * plan, so the Manage tab gets none. If a broad Manage plan ever exists, DemoPlan needs
 * a goal field of its own and this stops hardcoding the answer, until then, inventing
 * per-preset goal data to carry a constant would be structure for its own sake.
 */
export function broadPresetsFor<P extends PresetLite>(presets: P[], goal: string): P[] {
  if (goal !== "grow") return [];
  return presets.filter((p) => !p.subgoal);
}

/**
 * How many assessed gaps sit under one goal's subgoals, the level-1 cards wear the
 * count, so the taxonomy's first screen already says where the account needs work.
 * A gap naming an unknown subgoal counts nothing (same tolerance as rankSubgoals:
 * the assessor and the catalog share a vocabulary, but a new word on one side first
 * must not break the other).
 */
export function gapCountForGoal(
  subgoals: Array<{ key: string; goal: string }>,
  gaps: Array<{ subgoal: string }> | null | undefined,
  goal: string,
): number {
  const mine = new Set(subgoals.filter((s) => s.goal === goal).map((s) => s.key));
  let n = 0;
  for (const g of gaps ?? []) if (mine.has(g.subgoal)) n++;
  return n;
}
