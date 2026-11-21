/**
 * The one-line goal notice in the default Assistant view.
 *
 * §2.5 of the goals spec: a running goal appears in the unscoped Assistant as ONE
 * compact line that mutates in place (⏳ needs input → ▶ working → ✓ done), never as
 * its individual turns. This derives that line from the goal card, pure, so the
 * rendering rule is testable without a DOM.
 */

export type GoalNoticeState = "approve" | "waiting" | "working" | "next" | "done";

export type GoalLike = {
  id: number;
  title: string;
  status: string; // active | proposed | done | abandoned
  complete: boolean;
  doneCount: number;
  totalCount: number;
  moves: Array<{ status: string; blockedReason?: string | null }>;
};

export function goalNotice(goal: GoalLike): { state: GoalNoticeState; icon: string; line: string } {
  // ONE COMPACT LINE.
  //
  // These used to be sentences, `Goal "X" - 1 of 7 done, next step ready` - printed under
  // EVERY reply, including a bare "hi". With the progress bar above the composer saying the
  // same thing, one goal was announced twice on every turn and ordinary conversation read
  // as though the crew could only talk about goals. The state is carried by the icon and a
  // count; the title says which goal, because with several running that is the only thing
  // distinguishing them.
  const n = `${goal.doneCount} of ${goal.totalCount}`;
  if (goal.status === "proposed") {
    return { state: "approve", icon: "✨", line: `${goal.title} · needs your approval` };
  }
  if (goal.complete || goal.status === "done") {
    // The count stays on a FINISHED goal: it is a receipt, and 'done' alone does not say
    // how much was done. Everywhere else the count is progress, so it can be terser.
    return { state: "done", icon: "✓", line: `${goal.title} · ${n} done` };
  }
  const blocked = goal.moves.find((m) => m.status === "blocked");
  if (blocked) {
    // The reason is the one case worth extra words: it is the thing being asked of them.
    const why = blocked.blockedReason?.trim();
    return { state: "waiting", icon: "⏳", line: `${goal.title} · ${why || "needs you"}` };
  }
  if (goal.moves.some((m) => m.status === "doing")) {
    return { state: "working", icon: "▶", line: `${goal.title} · step ${goal.doneCount + 1} of ${goal.totalCount}` };
  }
  return { state: "next", icon: "·", line: `${goal.title} · ${n}` };
}
