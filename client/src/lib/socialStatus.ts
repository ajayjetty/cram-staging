/**
 * How a social post's status reads to the owner.
 *
 * "Queued" was technically accurate and useless: after approving, the card sat on it for
 * up to a minute (the scheduler polls every 60s) with nothing to say whether the post was
 * being sent, waiting on something, or stuck. It looked broken right up until it flipped
 * to "Posted".
 *
 * The same stored status means two genuinely different things, so it can't have one
 * label, a post due NOW is being published, a post due next Tuesday is scheduled and
 * nothing is happening yet. Split them.
 */

const BASE_LABELS: Record<string, string> = {
  draft: "AI Draft",
  approved: "Approved",
  posted: "Posted",
  failed: "Rejected",
  manual_required: "Pending Manual Post",
};

const asDate = (v: unknown): Date | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** True while a queued post is actually on its way out, rather than waiting for a date. */
export function isPublishing(status: string, scheduledAt?: unknown): boolean {
  if (status !== "queued") return false;
  const at = asDate(scheduledAt);
  return !at || at.getTime() <= Date.now();
}

export function postStatusLabel(status: string, scheduledAt?: unknown): string {
  if (status === "queued") {
    if (isPublishing(status, scheduledAt)) return "Publishing…";
    const at = asDate(scheduledAt)!;
    // Same-day posts read better as a time; anything further out wants the date.
    const sameDay = at.toDateString() === new Date().toDateString();
    return `Scheduled ${sameDay
      ? at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : at.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  }
  return BASE_LABELS[status] ?? status;
}

/** Colour class per status. Publishing borrows the "in progress" blue rather than the
 *  amber we use for "needs attention", nothing is wrong while a post is sending. */
export function postStatusColor(status: string, scheduledAt?: unknown): string {
  if (status === "queued") {
    return isPublishing(status, scheduledAt)
      ? "text-blue-600 border-blue-300 bg-blue-50 dark:bg-blue-900/20"
      : "text-yellow-600 border-yellow-300 bg-yellow-50 dark:bg-yellow-900/20";
  }
  return {
    draft: "text-gray-600 border-gray-300 bg-gray-50 dark:bg-gray-900/20",
    approved: "text-blue-600 border-blue-300 bg-blue-50 dark:bg-blue-900/20",
    posted: "text-green-600 border-green-300 bg-green-50 dark:bg-green-900/20",
    failed: "text-red-600 border-red-300 bg-red-50 dark:bg-red-900/20",
    manual_required: "text-orange-600 border-orange-300 bg-orange-50 dark:bg-orange-900/20",
  }[status] ?? "text-gray-600 border-gray-300 bg-gray-50 dark:bg-gray-900/20";
}
