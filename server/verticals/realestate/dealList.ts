

import { STAGES } from "./deals";


/**
 * THE LAST MOVEMENT ON A DEAL. One definition, because two of them contradict each other.
 *
 * A deal moves when a round of terms lands on it. When none ever has, the record's own
 * timestamp is the only movement there is. The cross-book reader (gaps.ts) already said
 * "3 deals have not moved in 21 days" using exactly this, and a deal list that computed
 * "quiet" its own way would have the gap card and the book disagreeing on the same screen
 * about the same deals.
 */
export function lastMovedMs(
  newestRoundAt: Date | string | null | undefined,
  updatedAt: Date | string | number,
): number {
  const newest = newestRoundAt ? new Date(newestRoundAt).getTime() : NaN;
  if (Number.isFinite(newest) && newest > 0) return newest;
  const updated = typeof updatedAt === "number" ? updatedAt : new Date(updatedAt).getTime();
  return Number.isFinite(updated) ? updated : 0;
}

