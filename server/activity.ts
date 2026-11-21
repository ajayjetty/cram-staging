/**
 * Pure aggregation for the Activity Log, no DB, no drizzle, unit-testable.
 *
 * The `dashboard.activity` query returns { entries, summary }; this computes the
 * summary half from rows the caller already fetched, so the numbers the page shows
 * ("14 updates, Maya 6, Theo 4…") are derived in exactly one place and a test can
 * hand it plain objects. See activity.test.ts.
 */

// The minimal shape we read. Real rows are DashboardFeedItem; tests pass literals.
export type ActivityEntryLike = { agentType?: string | null };

export type ActivitySummary = {
  total: number;
  /** Raw feed agentType → count. Display grouping (agentType → crew member) is the UI's job. */
  byAgent: Record<string, number>;
};

export function summarizeActivity(entries: ActivityEntryLike[]): ActivitySummary {
  const byAgent: Record<string, number> = {};
  for (const e of entries) {
    // agentType is NOT NULL in the schema, but stay tolerant, an untyped test row or a
    // future nullable source should count as the crew's shared bucket, not crash a page.
    // rule4-ok: a feed entry's group key for the count, never a goal step's crew member or a value stored
    const t = e.agentType ?? "system";
    byAgent[t] = (byAgent[t] ?? 0) + 1;
  }
  return { total: entries.length, byAgent };
}
