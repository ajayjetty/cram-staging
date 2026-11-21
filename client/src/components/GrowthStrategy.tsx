// The growth strategy, phased.
//
// Distinct from the plan card on purpose. That one lists work the crew can DO, send these
// emails, run this analysis. This one is what the BUSINESS should do: fill the empty
// daytime, push the tier with the best margin, use the venue next door. Most of it isn't
// ours to execute, and pretending otherwise is how we ended up with a plan that was really
// just a list of our own features.
//
// Each move names something real, a room, a price, an hour, a neighbour, because that's
// the whole point. "Ask the crew about this" hands any move back to the assistant, so the
// owner can go deeper on one without retyping it.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ActOpts } from "@/components/MissionTrack";
import { trpc } from "@/lib/trpc";
import { Target, ChevronDown, ChevronUp, MessageSquare, Check } from "lucide-react";

type Move = { title: string; detail: string; why: string };
type Phase = { title: string; window: string; moves: Move[] };
type Metric = { metric: string; target: string; focus: string };
type Strategy = { thesis: string; phases: Phase[]; metrics?: Metric[] };


/**
 * What "start phase 1" actually sends.
 *
 * Carries the phase's MOVES verbatim. The strategy is stored in feed metadata and is never
 * re-read by the server, so a message naming only the phase ("Fill the empty daytime")
 * leaves the model to invent what that means, which is exactly how it produced a Jazz
 * Brunch this business does not run.
 *
 * Deliberately avoids the words "plan" and "strategy": those match PLAN_REQUEST_RE on the
 * server and would regenerate a brand-new strategy instead of executing this one.
 */
function startPrompt(strategy: Strategy): string {
  const p = strategy.phases[0];
  const moves = p.moves.map((m, i) => `${i + 1}. ${m.title}, ${m.detail}`).join("\n");
  return [
    `I want to begin "${p.title}". These are the exact moves, already decided, do not replace them:`,
    moves,
    "Take move 1. Tell me the first concrete thing to do this week, and do whichever part of it you can do for me right now.",
  ].join("\n");
}

/**
 * The same phase, as something the server can persist and track move by move.
 *
 * The prose above is now belt-and-braces. These moves travel STRUCTURALLY too: the server
 * records them as a mission and reads them back on every later turn, so continuity no
 * longer depends on the model re-parsing that paragraph identically each time. It is what
 * lets the crew say "move 1 done, move 2 next" instead of asking what you meant.
 */
function missionSeed(strategy: Strategy) {
  // EVERY phase, not just the first.
  //
  // Seeding only phase 1 meant the tracker died the moment those moves were done: the card
  // said "that's all of it" while two thirds of the strategy, the 3-6 and 6-12 month
  // phases, had never been recorded anywhere. The owner finished the near-term work and
  // the crew acted as though the whole thing was over.
  //
  // Flattened in order, each move carrying its phase and window, so when the last 0-3 month
  // move completes the tracker simply moves on to the first 3-6 month one and says so.
  const moves = strategy.phases.flatMap((p, phaseIdx) =>
    p.moves.map((m) => ({
      title: m.title,
      // The phase label lives in the detail because that is the text the crew works from -
      // "3-6 months" is a real constraint on how a move should be executed, not decoration.
      detail: [`Phase ${phaseIdx + 1} · ${p.title}${p.window ? ` (${p.window})` : ""}`, m.detail]
        .filter(Boolean)
        .join(", "),
    })),
  );

  return {
    // Named after the phase they pressed Start on, since that's what they chose. Deliberately
    // free of the words "plan" and "strategy": movePrompt quotes this title back, and either
    // word matches PLAN_REQUEST_RE server-side and would regenerate the whole strategy.
    title: strategy.phases[0].title,
    goal: strategy.thesis,
    moves, // every move of every phase; none is dropped
  };
}

export default function GrowthStrategy({
  strategy,
  onAsk,
  busy,
}: {
  strategy: Strategy;
  onAsk: (prompt: string, opts?: ActOpts) => void;
  busy: boolean;
}) {
  // Only the first phase is open. Three phases fully expanded is a wall of text, and the
  // owner acts on the first one anyway, the later phases are there to show the shape.
  const [open, setOpen] = useState<Record<number, boolean>>({ 0: true });
  // Pressed-state, so the button stops reading like nothing happened.
  const [started, setStarted] = useState(false);
  // Asked before anything is discarded, see the confirm block below.
  const [confirmReplace, setConfirmReplace] = useState(false);
  const active = trpc.dashboard.activeMission.useQuery(undefined, { staleTime: 15_000 });
  if (!strategy?.phases?.length) return null;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden max-w-2xl">
      <div className="px-4 pt-3.5 pb-3 border-b border-border/60">
        <div className="flex items-center gap-1.5">
          <Target className="w-4 h-4 text-primary" />
          <h3 className="font-semibold text-sm">Growth strategy</h3>
        </div>
        {strategy.thesis && (
          <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{strategy.thesis}</p>
        )}
      </div>

      <div className="divide-y divide-border/50">
        {strategy.phases.map((p, i) => {
          const isOpen = !!open[i];
          return (
            <div key={i}>
              <button
                onClick={() => setOpen((m) => ({ ...m, [i]: !m[i] }))}
                className="w-full flex items-center gap-2 px-4 py-2.5 text-left hover:bg-muted/30 transition-colors"
              >
                <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[10px] font-bold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="text-xs font-semibold">{p.title}</span>
                  {p.window && <span className="text-[11px] text-muted-foreground ml-1.5">· {p.window}</span>}
                </span>
                <span className="text-[11px] text-muted-foreground shrink-0">
                  {p.moves.length} move{p.moves.length === 1 ? "" : "s"}
                </span>
                {isOpen ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
              </button>

              {isOpen && (
                <div className="px-4 pb-3 space-y-2.5">
                  {p.moves.map((m, j) => (
                    <div key={j} className="rounded-lg border border-border/60 bg-background/40 px-3 py-2.5">
                      <p className="text-xs font-semibold leading-snug">{m.title}</p>
                      <p className="text-xs text-foreground/85 mt-1 leading-relaxed">{m.detail}</p>
                      {m.why && (
                        <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
                          <span className="text-muted-foreground/70">Why: </span>{m.why}
                        </p>
                      )}
                      <button
                        disabled={busy}
                        onClick={() => onAsk(`About this move, "${m.title}". ${m.detail} Help me actually do this: what's the first step, and what can you do for me?`)}
                        className="text-[11px] text-primary hover:underline inline-flex items-center gap-1 mt-2 disabled:opacity-50"
                      >
                        <MessageSquare className="w-3 h-3" /> Ask the crew about this
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* How they'll know any of it worked. A strategy with no measure is a wish list. */}
      {!!strategy.metrics?.length && (
        <div className="px-4 py-3 border-t border-border/60">
          <h4 className="text-[10px] uppercase tracking-wide text-muted-foreground/70 mb-1.5">Track these</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <tbody>
                {strategy.metrics.map((m, i) => (
                  <tr key={i} className="border-b border-border/40 last:border-0">
                    <td className="py-1.5 pr-3">{m.metric}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap">{m.target}</td>
                    <td className="py-1.5 text-[11px] text-muted-foreground">{m.focus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-border/60 flex items-center gap-2">
        <Button
          size="sm"
          className="h-7 text-xs"
          disabled={busy || started}
          onClick={() => {
            // Starting a new plan ABANDONS the one in progress, server-side and silently.
            // An owner who has worked through three moves and asks for a fresh plan would
            // lose that history with no warning, from their side that's not a preference,
            // it's data loss. Only asked when there's real progress to lose and it's a
            // genuinely different plan; otherwise Start behaves exactly as before.
            const live = active.data;
            const differentPlan = !!live && !live.complete && live.title !== strategy.phases[0].title;
            if (differentPlan && live!.doneCount > 0 && !confirmReplace) {
              setConfirmReplace(true);
              return;
            }
            setStarted(true);
            onAsk(startPrompt(strategy), { mission: missionSeed(strategy) });
          }}
        >
          {started ? <><Check className="w-3 h-3 mr-1.5" /> Started</> : `Start: ${strategy.phases[0].title}`}
        </Button>
        {started && (
          <span className="text-[11px] text-muted-foreground">Working through phase 1, see the reply below.</span>
        )}
        {confirmReplace && active.data && !started && (
          // Named, with the count, because "you have unsaved work" is not a decision anyone
          // can make. "2 of 6 done" is.
          <div className="w-full mt-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2.5">
            <p className="text-xs text-amber-100/90 leading-relaxed">
              You've already got <strong>{active.data.title}</strong> going, {active.data.doneCount} of{" "}
              {active.data.totalCount} done{active.data.next ? `, next is "${active.data.next.title}"` : ""}. Starting
              this one drops it.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  setConfirmReplace(false);
                  setStarted(true);
                  const n = active.data!.next;
                  if (n) onAsk(n.prompt, { missionMove: n.n });
                }}
              >
                Carry on with that one
              </Button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmReplace(false);
                  setStarted(true);
                  onAsk(startPrompt(strategy), { mission: missionSeed(strategy) });
                }}
                className="text-[12px] text-amber-200/70 underline-offset-2 hover:text-amber-100 hover:underline disabled:opacity-40"
              >
                Drop it and start this instead
              </button>
              <button
                type="button"
                onClick={() => setConfirmReplace(false)}
                className="text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
