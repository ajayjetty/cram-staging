// The agent-log timeline a goal expands into, MissionTrack, reskinned for the Goals
// section (light surface) with the three things the mockup adds: WHO owns each step
// (crew avatar + name), a status pill in the mockup's vocabulary, and the artifact the
// step produced as a chip that opens the real thing.
//
// The behaviour rules are MissionTrack's, unchanged: evidence over intent (a done step
// shows its `result`), nothing offered past a blocked step, and continuing a step always
// goes through the server-composed prompt with `missionId` + `missionMove`.

import { ArrowRight, ArrowDown, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import { CrewAvatar } from "./CrewAvatar";
import { crewByAgentType } from "@shared/crew";
import type { MissionPayload } from "./MissionTrack";

/** The mockup's five pills, derived from move status + mission status. */
function pill(moveStatus: string, missionStatus: string | undefined, isNext: boolean): { label: string; cls: string } {
  if (missionStatus === "proposed") return { label: "Approve to run", cls: "bg-violet-500/10 text-violet-600" };
  switch (moveStatus) {
    case "done":
      return { label: "Done", cls: "bg-emerald-500/10 text-emerald-600" };
    case "doing":
      return { label: "Working", cls: "bg-sky-500/10 text-sky-600" };
    case "blocked":
      return { label: "Needs your review", cls: "bg-amber-500/15 text-amber-600" };
    case "skipped":
      return { label: "Skipped", cls: "bg-muted text-muted-foreground" };
    default:
      return isNext
        ? { label: "Next", cls: "bg-primary/10 text-primary" }
        : { label: "Queued", cls: "bg-muted text-muted-foreground" };
  }
}

export default function GoalTimeline({
  goal,
  busy,
  onContinue,
}: {
  goal: MissionPayload & { moves: Array<{ actions?: unknown }> };
  busy: boolean;
  /** Fires the goal's next move as a chat turn, the host owns the chat machinery. */
  onContinue: (prompt: string, opts: { missionId: number; missionMove: number }) => void;
}) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  // Ticking a step is the owner's own record of work THEY did, see dashboard.setGoalStep.
  const setStep = trpc.dashboard.setGoalStep.useMutation({
    onSuccess: () => utils.dashboard.listGoals.invalidate(),
    onError: (e: { message: string }) => toast.error(e.message),
  });
  // "Not now" on the owner's own step: parked, and the goal moves on to what follows.
  const skipStep = trpc.dashboard.skipGoalStep.useMutation({
    onSuccess: () => utils.dashboard.listGoals.invalidate(),
    onError: (e: { message: string }) => toast.error(e.message),
  });
  const firstOpen = goal.moves.find((m) => m.status === "todo" || m.status === "doing" || m.status === "blocked");

  return (
    <div className="mt-3 space-y-0.5">
      {goal.moves.map((m, i) => {
        const member = crewByAgentType(m.agentType);
        const prev = i > 0 ? goal.moves[i - 1] : null;
        const prevMember = prev ? crewByAgentType(prev.agentType) : undefined;
        // The relay line, "Maya → Theo", is what turns five tools into one crew. Drawn
        // on the edge where the baton actually changes hands.
        const handoff = member && prevMember && member.id !== prevMember.id;
        const p = pill(m.status, goal.status, firstOpen?.n === m.n && m.status === "todo");

        return (
          <div key={m.id}>
            {handoff && (
              <div className="ml-3 flex items-center gap-1 py-0.5 text-[11px] text-muted-foreground">
                <ArrowDown className="h-3 w-3" />
                {prevMember.name} handed to {member.name}
              </div>
            )}
            <div className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/40">
              {/* The tick box sits where the avatar was, because that is the column the eye
                  already scans down a checklist. Hovering swaps the avatar for the control,
                  so a step is one click from done without a permanent row of empty boxes.
                  Un-ticking is supported on purpose: a checkbox you cannot undo is a trap. */}
              <button
                type="button"
                aria-label={m.status === "done" ? `Mark "${m.title}" as not done` : `Mark "${m.title}" as done`}
                aria-pressed={m.status === "done"}
                title={m.status === "done" ? "Marked done, click to undo" : "Mark this step done"}
                disabled={setStep.isPending || goal.status === "proposed"}
                onClick={() => setStep.mutate({ moveId: m.id, done: m.status !== "done" })}
                className={`group/tick relative mt-0.5 h-6 w-6 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                  m.status === "done"
                    ? "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25"
                    : "hover:bg-primary/15"
                }`}
              >
                {m.status === "done" ? (
                  <Check className="mx-auto h-3.5 w-3.5" />
                ) : (
                  <>
                    {member ? (
                      <CrewAvatar member={member} size={24} className="group-hover/tick:opacity-0" />
                    ) : (
                      <span className="inline-block h-6 w-6 rounded-full bg-muted group-hover/tick:opacity-0" aria-hidden />
                    )}
                    <span className="absolute inset-0 hidden items-center justify-center rounded-full border border-dashed border-primary/60 group-hover/tick:flex">
                      <Check className="h-3.5 w-3.5 text-primary" />
                    </span>
                  </>
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {member && (
                    <span className="text-[12px] font-medium text-foreground">
                      {member.name}
                      <span className="ml-1 font-normal text-muted-foreground">{member.role}</span>
                    </span>
                  )}
                  <span className={`rounded-full px-1.5 py-px text-[10.5px] font-semibold ${p.cls}`}>{p.label}</span>
                </div>
                <div className={`text-[13px] leading-snug ${m.status === "done" ? "text-muted-foreground" : "text-foreground"}`}>
                  {m.title}
                </div>
                {/* Evidence, not intent, result is written from what actually executed. */}
                {m.status === "done" && m.result && (
                  <div className="text-[11.5px] text-muted-foreground">{m.result}</div>
                )}
                {m.status === "blocked" && m.blockedReason && (
                  <div className="text-[11.5px] text-amber-600">
                    {m.blockedReason}{" "}
                    {/* An OWNER's step ("You do this one, …") is theirs to close: they did
                        it, or they are not doing it now. Either answer moves the goal on -
                        before this the card only offered "Answer in Assistant", and a goal
                        sat at "Claim your Google listing" with no way past it. A step held
                        on an approval still goes to the Assistant, where the send waits. */}
                    {/* The move's own typed kind (g10c): an owner's step, never told from the reason's words. */ m.blockKind === "owner" ? (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <button
                          className="rounded bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-600 hover:bg-emerald-500/25 disabled:opacity-50"
                          disabled={setStep.isPending || skipStep.isPending}
                          onClick={() => setStep.mutate({ moveId: m.id, done: true })}
                        >
                          I did it
                        </button>
                        <button
                          className="rounded px-2 py-0.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                          disabled={setStep.isPending || skipStep.isPending}
                          onClick={() => skipStep.mutate({ moveId: m.id })}
                        >
                          Not now, skip it
                        </button>
                      </span>
                    ) : (
                      <button
                        className="font-medium underline underline-offset-2"
                        onClick={() => navigate(`/assistant?goal=${goal.id}`)}
                      >
                        Answer in Assistant ›
                      </button>
                    )}
                  </div>
                )}
                {m.status !== "done" && m.status !== "blocked" && m.detail && (
                  <div className="text-[11.5px] text-muted-foreground">{m.detail}</div>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {goal.status === "active" && goal.next && (
        <div className="flex items-center gap-2 pt-2">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => onContinue(goal.next!.prompt, { missionId: goal.id, missionMove: goal.next!.n })}
          >
            {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            Continue: {goal.next.title.slice(0, 48)}
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
