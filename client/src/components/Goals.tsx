// "Your goals", the section that replaced the Next-best-action island (spec Feature A).
//
// Up to five goal cards, each a structured mirror of a running mission: progress ring,
// the agents on it, a one-line status, and an expand-in-place timeline (GoalTimeline).
// Continuing a goal NAVIGATES to the Assistant (`/assistant?goal=<id>&continue=<n>`)
// rather than running chat here, one build path, one place the confirmation gateway
// and the date logic live (spec §2.4). The dashboard never talks to the LLM directly.

import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, History, Sparkles, X, Zap } from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { CrewAvatar } from "./CrewAvatar";
import { crewByAgentType } from "@shared/crew";
import GoalTimeline from "./GoalTimeline";
import GoalPicker from "./GoalPicker";
import { renderInline } from "./CrewWork";
import type { MissionPayload } from "./MissionTrack";

type Goal = MissionPayload & { moves: Array<{ actions?: unknown }> };

function ProgressRing({ done, total, size = 40 }: { done: number; total: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="3" className="stroke-muted" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="3" strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`} className="stroke-primary transition-all"
      />
      <text x={size / 2} y={size / 2} textAnchor="middle" dominantBaseline="central"
        className="rotate-90 fill-foreground text-[10px] font-semibold" style={{ transformOrigin: "center" }}>
        {done}/{total}
      </text>
    </svg>
  );
}

/** One line of who's where, "Maya done · Theo 2 drafts · Ana next" territory. */
function statusLine(goal: Goal): string {
  if (goal.status === "proposed") return "Waiting for your approval, nothing runs until you say so";
  const blocked = goal.moves.find((m) => m.status === "blocked");
  if (blocked) return blocked.blockedReason || "A step needs you";
  const doing = goal.moves.find((m) => m.status === "doing");
  if (doing) {
    const who = crewByAgentType(doing.agentType)?.name ?? "The crew";
    return `${who} is on: ${doing.title}`;
  }
  if (goal.complete) return "All steps done";
  return goal.next ? `Next: ${goal.next.title}` : "Ready";
}

/**
 * Everything the crew has finished or the owner has dropped.
 *
 * Kept behind a link rather than in the list: the goals grid is a worklist, and a
 * worklist that also carries every completed goal stops being one. But the finished work
 * has to live SOMEWHERE, an owner who cannot see what was done for them last month has
 * no evidence the thing works.
 *
 * Reads like the Activity Log: newest first, each entry its own steps, with what each
 * step actually produced rather than just that it happened.
 *
 * ⚠️ The width is `sm:`-prefixed on purpose. DialogContent's base classes end in
 * `sm:max-w-lg`; a bare `max-w-*` loses to it at every viewport over 640px and the
 * dialog silently renders at 512px. See CLAUDE.md.
 */
function PastGoals({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const past = trpc.dashboard.pastGoals.useQuery(undefined, { enabled: open });
  const list = past.data?.goals ?? [];
  const [, navigate] = useLocation();

  const when = (iso: string | Date | null | undefined) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[min(42rem,calc(100vw-2rem))] max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Past goals</DialogTitle>
        </DialogHeader>
        {past.isLoading ? (
          <p className="text-sm text-muted-foreground">Looking these up…</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing here yet. Goals land in this list once they finish or you drop them.
          </p>
        ) : (
          <ol className="space-y-4">
            {list.map((g) => (
              // The whole entry is a link into the goal's own Assistant thread, the run
              // report, every result card, the sources. A finished goal you could only
              // READ the step titles of was a receipt with nothing behind it; the evidence
              // is the point of keeping the archive at all.
              <li
                key={g.id}
                role="link"
                tabIndex={0}
                onClick={() => { onOpenChange(false); navigate(`/assistant?goal=${g.id}`); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpenChange(false); navigate(`/assistant?goal=${g.id}`); } }}
                className="cursor-pointer rounded-xl border border-border p-3 hover:border-primary/60 hover:bg-primary/5 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-1 h-2 w-2 shrink-0 rounded-full ${g.status === "done" ? "bg-emerald-500" : "bg-muted-foreground/40"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground break-words">{g.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {g.status === "done" ? "Finished" : "Dropped"}
                      {when(g.finishedAt) ? ` · ${when(g.finishedAt)}` : ""}
                      {` · ${g.doneCount} of ${g.totalCount} steps done`}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-primary">See what the crew did ›</span>
                </div>
                <ul className="mt-2 space-y-1 pl-4">
                  {g.moves.map((m) => (
                    <li key={m.id} className="flex gap-2 text-xs">
                      {m.status === "done"
                        ? <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                        : <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/40" />}
                      <span className="min-w-0">
                        <span className={m.status === "done" ? "text-foreground" : "text-muted-foreground"}>
                          {m.title}
                        </span>
                        {/* Same inline renderer as the crew panel, a stored result carries
                            **bold** and newlines, and printing the asterisks raw read as a bug. */}
                        {m.result ? <span className="block whitespace-pre-wrap text-muted-foreground">{renderInline(m.result)}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}

function GoalCard({ goal, busy, defaultOpen }: { goal: Goal; busy: boolean; defaultOpen?: boolean }) {
  // A goal the owner has just created opens with its steps showing. That IS the moment the
  // plan is meant to be read, a collapsed card would hide the thing they asked for behind
  // a chevron and leave them no wiser about what the crew intends to do.
  const [open, setOpen] = useState(!!defaultOpen);
  // Armed-delete state for the X, see the note where it is rendered.
  const [confirmDrop, setConfirmDrop] = useState(false);
  useEffect(() => {
    if (!confirmDrop) return;
    const t = setTimeout(() => setConfirmDrop(false), 6000);
    return () => clearTimeout(t);
  }, [confirmDrop]);
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();

  // The approve flow's autopilot toggle (PLAN-autopilot-queue.md §2). Default ON for a
  // COMPOSED plan, letting the crew work through the months is the composer's whole
  // point, and OFF for everything else, so a free-typed goal behaves exactly as today
  // unless the owner opts it in.
  // …and ON for a crew-composed STARTER goal too (the one-click "let the crew handle it"
  // path creates it with autopilot already set), so the box reflects what the goal carries.
  const [autopilotOn, setAutopilotOn] = useState(!!goal.composed || !!goal.autopilot);

  const approve = trpc.dashboard.approveGoal.useMutation({
    onSuccess: () => {
      utils.dashboard.listGoals.invalidate();
      toast.success("Approved, the crew is on it");
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  const setAuto = trpc.dashboard.setGoalAutopilot.useMutation({
    onSuccess: () => {
      utils.dashboard.listGoals.invalidate();
      toast.success("Autopilot off, the crew will wait for you on this one");
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  const abandon = trpc.dashboard.abandonGoal.useMutation({
    onSuccess: () => {
      utils.dashboard.listGoals.invalidate();
      toast.success("Goal dropped");
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });

  // The agent avatar stack: every crew member with a step on this goal, in step order.
  const agents = Array.from(
    new Map(
      goal.moves.map((m) => crewByAgentType(m.agentType)).filter(Boolean).map((m) => [m!.id, m!] as const),
    ).values(),
  );

  const waiting = goal.moves.some((m) => m.status === "blocked");

  return (
    <div className={`rounded-2xl border bg-card p-4 ${waiting ? "border-amber-400/50" : "border-border"}`}>
      <div className="flex items-start gap-3">
        <ProgressRing done={goal.doneCount} total={goal.totalCount} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-semibold leading-tight text-foreground">{goal.title}</h3>
            {goal.status === "proposed" && (
              <span className="flex items-center gap-1 rounded-full bg-violet-500/10 px-1.5 py-px text-[10.5px] font-semibold text-violet-600">
                <Sparkles className="h-3 w-3" /> AI Generated
              </span>
            )}
            {/* The Autopilot chip, this goal drains on its own (a few steps a day,
                waking hours only; anything needing a yes still stops for it). Clicking
                turns it off: the promise "toggle it off any time" is the chip itself. */}
            {goal.status === "active" && goal.autopilot && (
              <button
                title="Autopilot is on, the crew takes this goal's next step on its own during the day. Anything that needs your approval still waits for you. Click to turn it off."
                onClick={() => setAuto.mutate({ missionId: goal.id, autopilot: false })}
                disabled={setAuto.isPending}
                className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-px text-[10.5px] font-semibold text-emerald-600 hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Zap className="h-3 w-3" /> Autopilot
              </button>
            )}
          </div>
          <p className="mt-0.5 truncate text-[12px] text-muted-foreground">{statusLine(goal)}</p>
          {/* The reason this plan, before the steps. On a goal that hasn't run yet the "why"
              is the most useful thing on the card, a list of five tasks with no argument
              behind it is just a list. Hidden once work starts, when the status line and the
              steps carry more. */}
          {goal.doneCount === 0 && goal.goal && (
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground/90">{goal.goal}</p>
          )}
          <div className="mt-1.5 flex items-center gap-2">
            <div className="flex -space-x-1.5">
              {agents.map((a) => (
                <CrewAvatar key={a.id} member={a} size={20} className="ring-2 ring-card" />
              ))}
            </div>
            <button
              onClick={() => setOpen((v) => !v)}
              className="flex items-center gap-0.5 text-[11.5px] font-medium text-primary"
            >
              {open ? <>Hide steps <ChevronUp className="h-3 w-3" /></> : <>{goal.totalCount} steps <ChevronDown className="h-3 w-3" /></>}
            </button>
            <button
              onClick={() => navigate(`/assistant?goal=${goal.id}`)}
              className="text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
            >
              Open in Assistant ›
            </button>
          </div>
          {/* Start is now a PRESS, not a side effect of creating the goal.
              Shown while nothing has run yet: the owner reads the plan above, then decides.
              It routes through the same ?continue= entry the runner already owns, so there
              is one answer to "what does starting do" however you got here. */}
          {goal.status === "active" && goal.doneCount === 0 && (
            <div className="mt-2 flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => navigate(`/assistant?goal=${goal.id}&continue=1`)}
              >
                Start this plan
              </Button>
              <span className="text-[11px] text-muted-foreground">
                I'll work through it and only stop when I need you.
              </span>
            </div>
          )}
        </div>
        {goal.status === "proposed" ? (
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Button
              size="sm"
              disabled={approve.isPending}
              onClick={() => approve.mutate({ missionId: goal.id, autopilot: autopilotOn })}
            >
              Approve
            </Button>
            <button
              onClick={() => abandon.mutate({ missionId: goal.id })}
              className="text-[11px] text-muted-foreground hover:text-foreground"
            >
              Not now
            </button>
          </div>
        ) : (
          // ⚠️ NOT window.confirm.
          //
          // This used to gate the delete behind a native confirm(). Embedded webviews, the
          // in-app preview among them, suppress native dialogs, so confirm() returned
          // false the instant it was called and the X did nothing at all, silently. A
          // destructive action that depends on a browser dialog is a destructive action
          // that can quietly stop working.
          //
          // Two clicks, in our own UI instead: the X asks, and asking is visible. It resets
          // itself after a few seconds so a stray click cannot leave a primed delete
          // sitting on the card.
          confirmDrop ? (
            <div className="flex shrink-0 items-center gap-1">
              <button
                onClick={() => abandon.mutate({ missionId: goal.id })}
                disabled={abandon.isPending}
                className="rounded bg-red-500/15 px-2 py-1 text-[11px] font-medium text-red-500 hover:bg-red-500/25 disabled:opacity-50"
              >
                {abandon.isPending ? "Dropping…" : "Drop it"}
              </button>
              <button
                onClick={() => setConfirmDrop(false)}
                className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              title="Drop this goal"
              aria-label={`Drop the goal "${goal.title}"`}
              onClick={() => setConfirmDrop(true)}
              className="shrink-0 rounded p-1 text-muted-foreground/50 hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )
        )}
      </div>

      {/* The autopilot toggle rides WITH the approval, not after it, approving is the
          §2.6 gate, so this is the one moment the owner is already deciding how the goal
          runs. Ticked: the crew takes its next step on its own, a few a day, waking
          hours only; a held send or an owner step still stops and waits, exactly as it
          would if they'd pressed Continue themselves. Unticked: today's behaviour. */}
      {goal.status === "proposed" && (
        <label className="mt-2.5 flex w-fit cursor-pointer items-center gap-1.5 text-[11.5px] text-muted-foreground hover:text-foreground">
          <input
            type="checkbox"
            checked={autopilotOn}
            onChange={(e) => setAutopilotOn(e.target.checked)}
            className="h-3.5 w-3.5 accent-primary"
          />
          Let the crew work through this on its own
        </label>
      )}

      {open && (
        <GoalTimeline
          goal={goal}
          busy={busy}
          onContinue={(_prompt, opts) =>
            navigate(`/assistant?goal=${opts.missionId}&continue=${opts.missionMove}`)
          }
        />
      )}
      {open && goal.omitted && goal.omitted.length > 0 && (
        <OmittedList omitted={goal.omitted} onOpenGoal={(id) => navigate(`/assistant?goal=${id}`)} />
      )}
    </div>
  );
}

/**
 * What the assessor left OUT of a crew-composed goal, and why, under the steps.
 *
 * Without this, "3 tactics, chosen for this account" read as "the crew only has three
 * ideas". The truth on a settled account is the opposite: most of the playbook is already
 * done, on a job, or not needed, and every "done" row can be opened to see what it produced.
 */
export function OmittedList({ omitted, onOpenGoal, defaultOpen = false }: { omitted: NonNullable<Goal["omitted"]>; onOpenGoal: (goalId: number) => void; defaultOpen?: boolean }) {
  const [show, setShow] = useState(defaultOpen);
  // Four short groups, in the order an owner cares about: what is done (with a way to see
  // it), what is already ticking, what the account does not need, what waits for them.
  type Row = (typeof omitted)[number];
  const groups: Array<{ label: string; rows: Row[]; meta: (o: Row) => string }> = [
    { label: "Already done", rows: omitted.filter((o: Row) => o.reason === "done"), meta: (o: Row) => (o.at ? new Date(o.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "recently") },
    { label: "Already on a schedule", rows: omitted.filter((o: Row) => o.reason === "scheduled"), meta: (o: Row) => o.detail.replace(/^already on a /, "") }, // parse-only: our own omitted-step detail text
    { label: "Not needed right now", rows: omitted.filter((o: Row) => o.reason === "state" || o.reason === "same"), meta: (o: Row) => o.detail },
    { label: "Your own steps, held for the next goal", rows: omitted.filter((o: Row) => o.reason === "owner-cap"), meta: () => "" },
  ].filter((g) => g.rows.length);
  const summary = groups.map((g) => `${g.rows.length} ${g.label.toLowerCase().replace(/^your own steps, held.*/, "held for you")}`).join(" · "); // parse-only: our own group label
  return (
    <div className="mt-2 border-t border-border/60 pt-2">
      <button
        onClick={() => setShow((v) => !v)}
        className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
      >
        {show ? <ChevronUp className="h-3 w-3 shrink-0" /> : <ChevronDown className="h-3 w-3 shrink-0" />}
        {omitted.length} more from this playbook, already covered
        <span className="font-normal text-muted-foreground/70">· {summary}</span>
      </button>
      {show && (
        <div className="mt-2 space-y-2.5">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">{g.label}</div>
              <ul className="divide-y divide-border/40">
                {g.rows.map((o) => (
                  <li key={o.key} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 py-1 text-[11.5px] leading-snug">
                    <span className="truncate text-foreground/80" title={o.title}>{o.title}</span>
                    <span className="flex items-baseline gap-2 whitespace-nowrap text-muted-foreground">
                      {g.meta(o) && <span className="max-w-[22rem] truncate" title={g.meta(o)}>{g.meta(o)}</span>}
                      {o.reason === "done" && o.goalId != null && (
                        <button onClick={() => onOpenGoal(o.goalId!)} className="font-medium text-primary hover:underline">
                          See it ›
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Goals() {
  const goals = trpc.dashboard.listGoals.useQuery(undefined, { refetchInterval: 30_000 });
  const [historyOpen, setHistoryOpen] = useState(false);
  // The goal just created, so its card can open with the plan showing. Cleared implicitly
  // on the next create; nothing persists it, because it only matters for the moment
  // between asking for a goal and reading what the crew intends to do about it.
  const [justCreatedId, setJustCreatedId] = useState<number | null>(null);
  const list = (goals.data?.goals ?? []) as Goal[];

  // An empty goals section renders the Add affordance only, the section must not invent
  // urgency where there is none (the mockup's "an empty list is the product working").
  return (
    <section aria-label="Your goals">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold text-foreground">Your goals</h2>
        {/* No "Plan with playbooks" link up here any more. The manual tactic composer is a
            power-user tool, and as a header call-to-action it was a second front door
            competing with "add a goal", an owner faced with both had to work out which
            one was the real way to get help, which is the crew's job, not theirs. It is
            still reachable, one level down, as "Pick the tactics yourself" on any
            strategy card (GoalPicker.tsx); the daily path is one click and the crew picks. */}
        {/* How many goals are running; there is no ceiling on how many he may have. */}
        <span className="text-[11.5px] text-muted-foreground">
          {list.length} {list.length === 1 ? "goal" : "goals"}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {list.map((g) => (
          <GoalCard key={g.id} goal={g} busy={false} defaultOpen={g.id === justCreatedId} />
        ))}
        {/* The taxonomy-aware picker (GoalPicker.tsx), grow/manage, then gap-ranked
            subgoal cards, then curated presets or the pre-focused composer. */}
        <GoalPicker onCreated={setJustCreatedId} />
      </div>
      {/* Under the grid, not in it: the archive is a place you go looking, not a card
          competing with live work. */}
      <button
        onClick={() => setHistoryOpen(true)}
        className="mt-2 flex items-center gap-1.5 text-[12px] text-muted-foreground hover:text-foreground"
      >
        <History className="h-3.5 w-3.5" /> View past goals
      </button>
      <PastGoals open={historyOpen} onOpenChange={setHistoryOpen} />
    </section>
  );
}
