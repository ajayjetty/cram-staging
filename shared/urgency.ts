/**
 * Task urgency, a transparent, deterministic ranking shared by the server
 * (Next Best Action engine) and the client (Task Queue). No AI, no hidden
 * weights: the `reason` explains exactly why a task ranked where it did.
 *
 * A manual `priority` override ("high" | "medium" | "low") always wins. When
 * absent (NULL), urgency is computed from due date, status, and age.
 */

export type UrgencyLevel = "urgent" | "soon" | "normal";

export interface TaskLike {
  status: string; // pending | in_progress | done | escalated
  dueAt?: string | Date | null;
  createdAt?: string | Date | null;
  priority?: string | null; // manual override
  platform?: string | null;
}

export interface Urgency {
  level: UrgencyLevel;
  score: number; // 0-100, for sorting
  reason: string; // one-line human explanation
}

const DAY = 24 * 60 * 60 * 1000;

function toMs(v?: string | Date | null): number | null {
  if (!v) return null;
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

export function computeTaskUrgency(task: TaskLike, now: number = Date.now()): Urgency {
  // Completed work never demands attention.
  if (task.status === "done") {
    return { level: "normal", score: 0, reason: "Completed" };
  }

  // Manual override wins, the owner (or a future AI) pinned this explicitly.
  const manual = (task.priority ?? "").toLowerCase();
  if (manual === "high") return { level: "urgent", score: 95, reason: "Marked high priority" };
  if (manual === "medium") return { level: "soon", score: 55, reason: "Marked medium priority" };
  if (manual === "low") return { level: "normal", score: 10, reason: "Marked low priority" };

  let score = 0;
  const reasons: string[] = [];

  // Escalated tasks are always urgent.
  if (task.status === "escalated") {
    score += 90;
    reasons.push("Escalated");
  }

  // Due-date pressure.
  const due = toMs(task.dueAt);
  if (due !== null) {
    const diff = due - now;
    if (diff < 0) {
      score += 90;
      const daysOver = Math.max(1, Math.round(-diff / DAY));
      reasons.push(`Overdue by ${daysOver} day${daysOver !== 1 ? "s" : ""}`);
    } else if (diff <= DAY) {
      score += 60;
      reasons.push("Due within 24h");
    } else if (diff <= 3 * DAY) {
      score += 35;
      reasons.push("Due in a few days");
    } else {
      // No pressure yet, but it HAS a date. Falling through to "No due date set" told the
      // owner a task due in four days had no date at all.
      const days = Math.round(diff / DAY);
      reasons.push(`Due in ${days} days`);
    }
  }

  // Aging: an open task sitting for over a week needs a nudge.
  const created = toMs(task.createdAt);
  if (created !== null && now - created > 7 * DAY) {
    score += 20;
    reasons.push("Open over a week");
  }

  // Customer-facing work (has a platform target) gets a small bump.
  if (task.platform && task.platform.trim()) {
    score += 10;
  }

  const level: UrgencyLevel = score >= 80 ? "urgent" : score >= 30 ? "soon" : "normal";
  const reason = reasons.length ? reasons.join(" · ") : "No due date set";
  return { level, score: Math.min(100, score), reason };
}
