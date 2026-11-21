// Where the crew is in the work you committed to, and the one button that continues it.
//
// This is the piece the assistant was missing. Pressing "Start" produced a flyer, a post
// and a Game Plan entry, and then nothing: no "that's move 1 done", no way to continue
// except typing the next instruction yourself and hoping the crew remembered the context.
// It didn't, there was no memory of a mission at all.
//
// So the design rule here is: after any mission turn, there is always exactly ONE obvious
// next click. Not a menu. The alternatives (skip, stop) stay available but quiet, because
// an owner who wanted to make a decision would have typed one.

import { useState } from "react";
import { ArrowRight, Check, CircleDashed, Loader2, PauseCircle, Pencil, Plus, SkipForward, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

/** A phase the owner just committed to, sent alongside the message that starts it. */
export type MissionSeed = {
  title: string;
  goal?: string;
  moves: Array<{ title: string; detail?: string }>;
};

/** How any card asks the crew to do something, plain prompt, plus mission bookkeeping. */
export type ActOpts = {
  mission?: MissionSeed;
  missionMove?: number;
  /**
   * WHICH goal the turn is about. With several goals running, a bare move number is
   * ambiguous, every goal has a move 2. Sent by anything goal-scoped; a missionMove
   * without it falls back to the newest active goal on the server (legacy behaviour).
   */
  missionId?: number;
  /**
   * This came from pressing a button on a card, not from the composer.
   *
   * The prompts our cards send are written by us and are long, "give me an action plan
   * based on this market analysis, what should I do, in what order? Don't build anything
   * yet." Rendered as a normal chat bubble, the transcript claims the owner typed a
   * paragraph they never wrote, when all they did was click "Build me a plan from this".
   * Flagged, it renders as the quiet "you chose …" chip instead.
   */
  fromCard?: boolean;
};

export type MissionPayload = {
  id: number;
  title: string;
  /** active | proposed | done | abandoned, `proposed` renders "AI Generated · approve to run". */
  status?: string;
  source?: string;
  goal?: string | null;
  doneCount: number;
  totalCount: number;
  complete: boolean;
  /** The background drain runs this goal's steps on its own, the goal card shows the chip. */
  autopilot?: boolean;
  /** Born from the monthly plan composer, the approve flow's toggle defaults ON for these. */
  composed?: boolean;
  /** What a crew-composed starter left out, and why, "already covered for this account". */
  omitted?: Array<{ key: string; title: string; reason: string; detail: string; at?: string; goalId?: number }>;
  moves: Array<{ id: number; n: number; title: string; status: string; agentType?: string | null; detail?: string | null; result?: string | null; blockedReason?: string | null; blockKind?: string | null }>;
  current: { n: number; title: string; detail?: string | null; status: string } | null;
  next: { n: number; title: string; detail?: string | null; prompt: string } | null;
};

export default function MissionTrack({
  mission,
  onAct,
  busy,
  hideNext,
}: {
  mission: MissionPayload;
  onAct: (prompt: string, opts?: ActOpts) => void;
  busy: boolean;
  /**
   * Drop the trailing "Next / Do this next" block.
   *
   * Set when the host puts the same action somewhere better, the progress dialog hoists it
   * to the top, because a six-move mission pushed the button below the fold and made you
   * scroll past everything you'd already done to reach the one thing you came to press.
   */
  hideNext?: boolean;
}) {
  // Local, deliberately not derived from `busy`: the feed re-renders constantly, and a
  // button that un-presses itself while the crew works reads as a failed click.
  const [sent, setSent] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const { moves, current, next, doneCount, totalCount, complete } = mission;

  const utils = trpc.useUtils();
  // The plan is not a suggestion, the owner can rewrite it. This is not cosmetic: the
  // mission is read into the system prompt on every turn, so an edit changes what the crew
  // actually does next, not just what this card says.
  const remove = trpc.dashboard.removeMissionMove.useMutation({
    onSuccess: () => {
      // ⚠️ Refresh the GOAL, not the whole feed.
      //
      // This invalidated `getFeed`, the entire conversation, every card in it, to reflect
      // one deleted step, which is why removing a step felt slow. It also never invalidated
      // `listGoals`, so the Goals section on the dashboard kept showing the step that had
      // just been deleted. Both queries here are small and are the two that actually change.
      utils.dashboard.listGoals.invalidate();
      utils.dashboard.activeMission.invalidate();
      toast.success("Step removed");
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });

  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-sm font-semibold text-white/90">{mission.title}</div>
        <div className="shrink-0 text-[11px] tabular-nums text-white/50">
          {doneCount}/{totalCount} done
        </div>
      </div>

      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10" role="presentation">
        <div className="h-full rounded-full bg-emerald-500/80 transition-all" style={{ width: `${pct}%` }} />
      </div>

      <ol className="mt-3 space-y-1.5">
        {moves.map((m) =>
          editing === m.id ? (
            <MoveEditor key={m.id} move={m} onDone={() => setEditing(null)} />
          ) : (
            <li key={m.id} className="group flex gap-2 text-[13px] leading-snug">
              <span className="mt-[3px] shrink-0">
                <MoveIcon status={m.status} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={m.status === "done" ? "text-white/45 line-through" : "text-white/85"}>{m.title}</span>
                {/* Evidence, not intent. `result` is written from what actually executed, so
                    this line is safe to show as fact. */}
                {m.status === "done" && m.result && (
                  <span className="block text-[11px] text-white/40">{m.result}</span>
                )}
                {m.status !== "done" && m.detail && (
                  <span className="block text-[11px] text-white/40">{m.detail}</span>
                )}
                {m.status === "blocked" && m.blockedReason && (
                  <span className="block text-[11px] text-amber-300/80">{m.blockedReason}</span>
                )}
              </span>
              {/* Only unfinished moves are editable, rewriting a done move would leave its
                  title disagreeing with the evidence printed underneath it. Revealed on
                  hover so the list still reads as a list, but reachable by keyboard. */}
              {m.status !== "done" && m.status !== "skipped" && (
                <span className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    aria-label={"Edit step: " + m.title}
                    onClick={() => setEditing(m.id)}
                    className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white/80"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={"Remove step: " + m.title}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ moveId: m.id })}
                    className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-red-300 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              )}
            </li>
          ),
        )}
        {adding ? (
          <MoveAdder missionId={mission.id} onDone={() => setAdding(false)} />
        ) : (
          !complete && (
            <li>
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex items-center gap-1.5 text-[12px] text-white/40 hover:text-white/70"
              >
                <Plus className="h-3 w-3" /> Add a step
              </button>
            </li>
          )
        )}
      </ol>

      {hideNext ? null : complete ? (
        <p className="mt-3 text-[13px] text-emerald-300/90">
          That's all of it. Ask me for the next thing whenever you're ready.
        </p>
      ) : next ? (
        <div className="mt-3 border-t border-white/10 pt-3">
          <div className="text-[11px] uppercase tracking-wide text-white/40">Next</div>
          <div className="mt-0.5 text-[13px] text-white/85">{next.title}</div>
          {next.detail && <div className="mt-0.5 text-[12px] text-white/50">{next.detail}</div>}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={busy || sent}
              onClick={() => {
                setSent(true);
                // The prompt is composed server-side and carries the move number, so the
                // turn can tick exactly this move off and nothing else. missionId says
                // WHICH goal, with several running, the move number alone is ambiguous.
                onAct(next.prompt, { missionMove: next.n, missionId: mission.id });
              }}
            >
              {sent ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> On it
                </>
              ) : (
                <>
                  Do this next <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </>
              )}
            </Button>
            <button
              type="button"
              disabled={busy || sent}
              onClick={() => { setSent(true); onAct(`Skip "${next.title}" and move on to what follows it.`); }}
              className="text-[12px] text-white/45 underline-offset-2 hover:text-white/70 hover:underline disabled:opacity-40"
            >
              Skip this
            </button>
            <button
              type="button"
              disabled={busy || sent}
              onClick={() => { setSent(true); onAct(`Stop working on "${mission.title}" for now.`); }}
              className="text-[12px] text-white/45 underline-offset-2 hover:text-white/70 hover:underline disabled:opacity-40"
            >
              Park it
            </button>
          </div>
        </div>
      ) : current?.status === "blocked" ? (
        // No "next" to offer while the current move waits on the owner, pointing past a
        // block is how approvals ended up buried under later work.
        <p className="mt-3 border-t border-white/10 pt-3 text-[13px] text-amber-300/90">
          Waiting on you for “{current.title}”.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Rewrite a step in place.
 *
 * Both fields are offered because they do different jobs: the TITLE is what the tracker and
 * the status line show, the DETAIL is the instruction the crew actually works from. Editing
 * only the title would leave the crew doing the old thing under a new name.
 */
function MoveEditor({
  move,
  onDone,
}: {
  move: { id: number; title: string; detail?: string | null };
  onDone: () => void;
}) {
  const [title, setTitle] = useState(move.title);
  const [detail, setDetail] = useState(move.detail ?? "");
  const utils = trpc.useUtils();

  const save = trpc.dashboard.editMissionMove.useMutation({
    onSuccess: () => {
      utils.dashboard.getFeed.invalidate();
      toast.success("Step updated, I'll work from this now");
      onDone();
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });

  const submit = () => {
    const t = title.trim();
    if (!t) return;
    save.mutate({ moveId: move.id, title: t, detail: detail.trim() });
  };

  return (
    <li className="rounded-lg border border-white/15 bg-white/[0.04] p-2">
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") onDone();
        }}
        className="w-full rounded border border-white/10 bg-transparent px-2 py-1 text-[13px] text-white/90 outline-none focus:border-primary/60"
        placeholder="What should this step be?"
      />
      <textarea
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onDone(); }}
        rows={2}
        className="mt-1.5 w-full resize-none rounded border border-white/10 bg-transparent px-2 py-1 text-[12px] text-white/70 outline-none focus:border-primary/60"
        placeholder="The details I should work from, prices, times, who it's for"
      />
      <div className="mt-1.5 flex items-center gap-2">
        <Button size="sm" disabled={save.isPending || !title.trim()} onClick={submit}>
          {save.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
          Save
        </Button>
        <button type="button" onClick={onDone} className="flex items-center gap-1 text-[12px] text-white/45 hover:text-white/75">
          <X className="h-3 w-3" /> Cancel
        </button>
      </div>
    </li>
  );
}

/** Add a step the crew didn't think of. Appended, never inserted, see addMove for why. */
function MoveAdder({ missionId, onDone }: { missionId: number; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const utils = trpc.useUtils();

  const add = trpc.dashboard.addMissionMove.useMutation({
    onSuccess: () => {
      utils.dashboard.getFeed.invalidate();
      utils.dashboard.listGoals?.invalidate?.();
      toast.success("Step added");
      onDone();
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });

  const submit = () => {
    const t = title.trim();
    if (!t) return;
    add.mutate({ title: t, detail: detail.trim(), missionId });
  };

  return (
    <li className="rounded-lg border border-white/15 bg-white/[0.04] p-2">
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") onDone();
        }}
        className="w-full rounded border border-white/10 bg-transparent px-2 py-1 text-[13px] text-white/90 outline-none focus:border-primary/60"
        placeholder="What else should we do?"
      />
      <textarea
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onDone(); }}
        rows={2}
        className="mt-1.5 w-full resize-none rounded border border-white/10 bg-transparent px-2 py-1 text-[12px] text-white/70 outline-none focus:border-primary/60"
        placeholder="The details I should work from"
      />
      <div className="mt-1.5 flex items-center gap-2">
        <Button size="sm" disabled={add.isPending || !title.trim()} onClick={submit}>
          {add.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
          Add step
        </Button>
        <button type="button" onClick={onDone} className="flex items-center gap-1 text-[12px] text-white/45 hover:text-white/75">
          <X className="h-3 w-3" /> Cancel
        </button>
      </div>
    </li>
  );
}

function MoveIcon({ status }: { status: string }) {
  if (status === "done") return <Check className="h-3.5 w-3.5 text-emerald-400" />;
  if (status === "doing") return <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />;
  if (status === "blocked") return <PauseCircle className="h-3.5 w-3.5 text-amber-400" />;
  if (status === "skipped") return <SkipForward className="h-3.5 w-3.5 text-white/30" />;
  return <CircleDashed className="h-3.5 w-3.5 text-white/25" />;
}
