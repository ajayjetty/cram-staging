// A thin, always-present line saying what the crew is doing and where it stands.
//
// The assistant read as unresponsive. Progress DID exist, a step list rendered inside the
// feed bubble, but it only appeared while a turn was in flight, it sat wherever the feed
// happened to be scrolled, and the moment the turn ended it vanished. So between turns
// there was no answer at all to "what is going on, and what are we in the middle of".
//
// This is modelled on the status line in Claude Code: pinned, one line, always readable
// without scrolling, and never empty. Two states:
//
//   working, the step being executed right now, plus elapsed time so a slow turn looks
//             slow rather than broken. Elapsed time is the whole point: a spinner alone
//             tells you nothing about whether to keep waiting.
//   idle   , the standing state: the mission and which move is next, or plainly "Ready".
//
// It shows the CURRENT step rather than the whole list because the list is already in the
// feed; repeating it here would be noise competing with the composer for attention.

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, CircleDot, Loader2, Target } from "lucide-react";

export type LiveStep = { label: string; status: "running" | "done" | "failed"; detail?: string };

export default function CrewStatusBar({
  busy,
  steps,
  startedAt,
  missionTitle,
  missionMove,
  missionTotal,
  nextMove,
  expanded,
  onToggle,
}: {
  busy: boolean;
  steps: LiveStep[];
  /** Epoch ms the current turn began, or null when idle. */
  startedAt: number | null;
  missionTitle?: string | null;
  missionMove?: number | null;
  missionTotal?: number | null;
  nextMove?: string | null;
  /** Whether the tracker panel above is open. */
  expanded?: boolean;
  /**
   * Toggle the panel, it does NOT resume the mission.
   *
   * Clicking a status line and having it silently fire a message into the chat is startling:
   * the owner wanted to know where they were, not to commit to the next piece of work. So
   * this opens the tracker, they see what's done and what's left, and the Continue button
   * lives in there where pressing it is unambiguous.
   */
  onToggle?: () => void;
}) {
  const elapsed = useElapsed(busy ? startedAt : null);

  const done = steps.filter((s) => s.status === "done").length;
  // The last RUNNING step is what's happening now. Falling back to the final step matters
  // in the gap between one step finishing and the next being registered, without it the
  // line blinks back to a generic message several times per turn.
  const current = [...steps].reverse().find((s) => s.status === "running") ?? steps[steps.length - 1];

  return (
    <div className="mx-auto flex max-w-3xl items-center gap-2 px-1 pb-1.5 text-[11px] leading-none">
      {busy ? (
        <>
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
          <span className="min-w-0 flex-1 truncate text-foreground/80">
            {current?.label ?? "Thinking…"}
            {current?.detail ? <span className="text-muted-foreground">, {current.detail}</span> : null}
          </span>
          {steps.length > 1 && (
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {done}/{steps.length}
            </span>
          )}
          {/* Monospace + tabular so the digits don't jitter the layout every second. */}
          <span className="shrink-0 tabular-nums text-muted-foreground">{elapsed}s</span>
        </>
      ) : missionTitle ? (
        // Clickable when there's a move to resume. The line already names what comes next,
        // so leaving it inert made it an affordance pretending to be text, the owner reads
        // "next: Offer Morning Open Workspace Packs" and has to go and type something.
        <button
          type="button"
          disabled={!onToggle}
          onClick={() => onToggle?.()}
          className="group flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
          title={expanded ? "Hide progress" : "Show progress"}
          aria-expanded={!!expanded}
        >
          <Target className="h-3 w-3 shrink-0 text-emerald-400/80" />
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            <span className="text-foreground/75 group-enabled:group-hover:text-foreground">{missionTitle}</span>
            {missionMove != null && missionTotal != null && (
              <span className="tabular-nums"> · move {missionMove} of {missionTotal}</span>
            )}
            {/* The next move's title is NOT repeated here. It's long, it pushed the line to
                full width, and it's the first thing in the panel this row opens, so it cost
                the most space to say the thing that was already one click away. */}
          </span>
          {onToggle && (
            <span className="flex shrink-0 items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground/70 group-hover:text-foreground/70">
              {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
              {expanded ? "Hide" : "Progress"}
            </span>
          )}
        </button>
      ) : (
        <>
          <CircleDot className="h-3 w-3 shrink-0 text-muted-foreground/50" />
          <span className="flex-1 truncate text-muted-foreground/70">Ready, nothing in progress.</span>
        </>
      )}
    </div>
  );
}

/**
 * Seconds since `startedAt`, ticking once a second.
 *
 * Returns 0 and schedules nothing when idle, an interval that runs forever behind a hidden
 * component is a background re-render on every tab this app has open.
 */
function useElapsed(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  if (!startedAt) return 0;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}
