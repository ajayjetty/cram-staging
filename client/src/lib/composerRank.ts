/**
 * Pure logic behind the plan composer dialog (PlanComposer.tsx), kept out of the
 * component so the ordering and month-bucketing rules are testable without a DOM -
 * the goalNotice.ts contract.
 */

/** The slice of dashboard.accountState's gaps the ranking reads. */
export type GapLite = { label: string; severity: number; subgoal: string };

export type RankedSubgoal<S extends { key: string }> = {
  subgoal: S;
  /** The strongest matching gap's severity, 0 when the account has no gap here. */
  severity: number;
  /** That gap's label ("No reviews yet"), shown on the row, null without one. */
  gapLabel: string | null;
};

/**
 * Rank subgoals by what THIS account is missing: strongest gap severity first,
 * subgoals with no gap after, and library (catalog) order preserved within every tie -
 * sort() is stable, so the input order is the tiebreak. Gaps that name no listed
 * subgoal simply don't rank anything; the assessor and the catalog share a vocabulary,
 * but the ranking must not break the day one of them adds a word first.
 */
export function rankSubgoals<S extends { key: string }>(
  subgoals: S[],
  gaps: GapLite[] | null | undefined,
): Array<RankedSubgoal<S>> {
  const rows = subgoals.map((subgoal) => {
    let best: GapLite | null = null;
    for (const g of gaps ?? []) {
      if (g.subgoal === subgoal.key && (!best || g.severity > best.severity)) best = g;
    }
    return { subgoal, severity: best?.severity ?? 0, gapLabel: best?.label ?? null };
  });
  return rows.sort((a, b) => b.severity - a.severity);
}

/**
 * Turn the dialog's picks (tacticKey → month number) into the mutation's months array.
 *
 * Empty TRAILING months are simply not part of the plan, picking tactics for months
 * 1 and 2 of three tabs means a two-month plan. An empty month in the MIDDLE is a hole
 * the server would reject, so it comes back as the error the review bar shows instead
 * of a dead Create button with no explanation.
 */
export function monthsFromPicks(
  picks: Record<string, number>,
  monthCount: number,
): { months: Array<{ tacticKeys: string[] }>; error: string | null } {
  const buckets: string[][] = Array.from({ length: Math.max(1, monthCount) }, () => []);
  for (const [key, month] of Object.entries(picks)) {
    if (Number.isInteger(month) && month >= 1 && month <= buckets.length) buckets[month - 1].push(key);
  }
  let last = buckets.length;
  while (last > 0 && buckets[last - 1].length === 0) last--;
  const kept = buckets.slice(0, last);
  if (!kept.length) return { months: [], error: "Pick at least one tactic." };
  const emptyAt = kept.findIndex((b) => b.length === 0);
  if (emptyAt >= 0) {
    return { months: [], error: `Month ${emptyAt + 1} is empty. Move a tactic into it, or into an earlier month.` };
  }
  return { months: kept.map((tacticKeys) => ({ tacticKeys })), error: null };
}
