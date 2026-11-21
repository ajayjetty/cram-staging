// "Plan with playbooks", the monthly plan composer (P4 of the playbook catalog).
//
// The human-in-the-loop picks tactics from the catalog and composes months: these four
// this month, these five next month. Create makes ONE `proposed` mission (Month 1) via
// dashboard.composeGoalPlan; the card lands in the Goals grid and flows through the
// existing approve-to-run UI untouched. Months 2+ live in that mission's context and
// propose themselves as each month finishes, nothing here runs anything.
//
// Subgoals are ranked by dashboard.accountState's gap list (the P2 assessor), so the
// list opens on what THIS account is missing rather than on catalog order. The ranking
// itself is pure and tested, see client/src/lib/composerRank.ts.

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, NotebookPen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { CrewAvatar } from "./CrewAvatar";
import { crewByAgentType } from "@shared/crew";
import { SUBGOALS, isComposable, needsOwnerInput, ownerInputHint, subgoalsFor, tacticsFor, type ExecutionClass, type GoalKey, type SubgoalKey } from "@shared/playbooks";
import { monthsFromPicks, rankSubgoals } from "@/lib/composerRank";

/** The execution-class chip: who actually does a tactic, the catalog's cost model. */
const EXEC_CHIP: Record<ExecutionClass, { label: string; cls: string }> = {
  action: { label: "crew", cls: "bg-primary/10 text-primary" },
  owner: { label: "you", cls: "bg-amber-500/10 text-amber-600" },
  ops: { label: "ops team", cls: "bg-sky-500/10 text-sky-600" },
  recurring: { label: "recurring", cls: "bg-violet-500/10 text-violet-600" },
};

export default function PlanComposer({
  open: controlledOpen,
  onOpenChange,
  initialGoal,
  initialSubgoal,
}: {
  /**
   * Controlled-open pair, the goal picker's "Pick the tactics yourself" row opens the
   * composer programmatically. When `open` is provided the component is controlled and
   * its own "Plan with playbooks" trigger is not rendered; omit both (the Goals header
   * usage) and it behaves exactly as it always has, trigger included.
   */
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
  /** Open with this goal tab active … */
  initialGoal?: GoalKey;
  /** … and this subgoal already expanded. Its catalog goal wins if the two disagree. */
  initialSubgoal?: SubgoalKey;
} = {}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : internalOpen;
  const setOpen = (v: boolean) => {
    if (!controlled) setInternalOpen(v);
    onOpenChange?.(v);
  };
  const [goalKey, setGoalKey] = useState<GoalKey>("grow");
  const [openSubgoal, setOpenSubgoal] = useState<SubgoalKey | null>(null);
  // How many month tabs are on offer (start at 3, extendable to 6) and which one new
  // checks land in. Trailing months left empty simply aren't part of the plan.
  const [monthCount, setMonthCount] = useState(3);
  const [activeMonth, setActiveMonth] = useState(1);
  // The composition: tactic key → month number. One flat map, because the server's
  // rule is "a tactic runs in one month" and a flat map cannot even express a duplicate.
  const [picks, setPicks] = useState<Record<string, number>>({});

  const utils = trpc.useUtils();
  // The assessor is read-only and cheap, but only fetched while the dialog is open.
  const state = trpc.dashboard.accountState.useQuery(undefined, { enabled: open, staleTime: 60_000 });
  const compose = trpc.dashboard.composeGoalPlan.useMutation({
    onSuccess: () => {
      utils.dashboard.listGoals.invalidate();
      // The proposed card is now in the Goals grid, wearing the ordinary Approve button.
      toast.success("Month 1 is waiting for your approval");
      setOpen(false);
      setPicks({});
      setOpenSubgoal(null);
      setActiveMonth(1);
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });

  // Step 1: GROW / MANAGE. Switching goals drops picks from the other goal's subgoals -
  // the server rejects cross-goal compositions, and carrying invisible picks into a
  // failing Create would look like the button was simply broken.
  const switchGoal = (g: GoalKey) => {
    if (g === goalKey) return;
    setGoalKey(g);
    setOpenSubgoal(null);
    const allowed = new Set(subgoalsFor(g).flatMap((s) => tacticsFor(s.key).map((t) => t.key)));
    setPicks((p) => Object.fromEntries(Object.entries(p).filter(([k]) => allowed.has(k))));
  };

  // Pre-focus (P3): when the dialog OPENS with an initial goal/subgoal, the picker's
  // "Pick the tactics yourself ›" row, land on that tab with that subgoal expanded.
  // Applied on the open TRANSITION, not at mount, so a caller that keeps one composer
  // mounted and re-points it still gets the focus each time it opens. Routed through
  // switchGoal, not setGoalKey, so a cancelled earlier session's cross-goal picks are
  // dropped exactly as a manual tab switch would drop them.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      const goal = initialSubgoal
        ? SUBGOALS.find((s) => s.key === initialSubgoal)?.goal ?? initialGoal
        : initialGoal;
      if (goal) switchGoal(goal);
      if (initialSubgoal) setOpenSubgoal(initialSubgoal);
    }
    wasOpen.current = open;
    // switchGoal is stable in effect: it reads state this render already has.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialGoal, initialSubgoal]);

  // Step 2: subgoals ranked by the account's gaps, severity first, catalog order after.
  const ranked = rankSubgoals(subgoalsFor(goalKey), state.data?.gaps);

  const monthNumbers = Array.from({ length: monthCount }, (_, i) => i + 1);
  const countFor = (m: number) => Object.values(picks).filter((v) => v === m).length;
  const totalPicked = Object.keys(picks).length;
  const { months, error } = monthsFromPicks(picks, monthCount);

  return (
    // The header wrapper classes only when the component brings its own trigger; a
    // controlled composer is just a portal-mounted dialog and must not push layout.
    <span className={controlled ? undefined : "ml-3 mr-auto"}>
      {!controlled && (
        <button
          onClick={() => setOpen(true)}
          className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
        >
          <NotebookPen className="h-3.5 w-3.5" /> Plan with playbooks
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        {/* ⚠️ The `sm:` prefix on max-w is mandatory, DialogContent's base classes end in
            `sm:max-w-lg` and win over a bare max-w-* at every viewport ≥640px (CLAUDE.md).
            Column layout + max-h so ONLY the subgoal list scrolls, per the mission panel. */}
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-[min(44rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Plan with playbooks</DialogTitle>
          </DialogHeader>

          <div className="shrink-0 space-y-2">
            {/* Step 1 · which goal the months serve */}
            <div className="flex gap-1.5">
              {(["grow", "manage"] as GoalKey[]).map((g) => (
                <button
                  key={g}
                  onClick={() => switchGoal(g)}
                  className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                    goalKey === g
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {g === "grow" ? "Grow customers" : "Manage & keep customers"}
                </button>
              ))}
            </div>
            {/* The month a newly ticked tactic lands in. Each ticked tactic can still be
                moved with its own selector below. */}
            <div className="flex flex-wrap items-center gap-1.5">
              {monthNumbers.map((m) => (
                <button
                  key={m}
                  onClick={() => setActiveMonth(m)}
                  className={`rounded-md border px-2 py-0.5 text-[11.5px] font-medium ${
                    activeMonth === m
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Month {m}
                  {countFor(m) > 0 && <span className="ml-1 text-[10px]">· {countFor(m)}</span>}
                </button>
              ))}
              <button
                onClick={() => setMonthCount((c) => c + 1)}
                className="rounded-md border border-dashed border-border px-2 py-0.5 text-[11.5px] text-muted-foreground hover:text-foreground"
              >
                + month
              </button>
              <span className="ml-auto text-[11px] text-muted-foreground">
                Ticked tactics go into month {activeMonth}
              </span>
            </div>
          </div>

          {/* Steps 2–3 · ranked subgoals, expand-in-place tactic checklists */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <ul className="space-y-1.5">
              {ranked.map(({ subgoal: s, gapLabel }) => {
                const crew = crewByAgentType(s.agent);
                const tactics = tacticsFor(s.key);
                const expanded = openSubgoal === s.key;
                return (
                  <li key={s.key} className="rounded-xl border border-border">
                    <button
                      onClick={() => setOpenSubgoal(expanded ? null : s.key)}
                      className="flex w-full items-center gap-2 p-2.5 text-left"
                    >
                      {crew && <CrewAvatar member={crew} size={22} />}
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-medium text-foreground">{s.name}</span>
                          <span className="text-[11px] text-muted-foreground">{tactics.length} tactics</span>
                          {/* The assessor's evidence for ranking this row where it is. */}
                          {gapLabel && (
                            <span className="rounded-full bg-amber-500/10 px-1.5 py-px text-[10px] font-semibold text-amber-600">
                              {gapLabel}
                            </span>
                          )}
                        </span>
                      </span>
                      {expanded ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      )}
                    </button>
                    {expanded && (
                      <ul className="space-y-1 border-t border-border p-2.5">
                        {tactics.map((t) => {
                          const picked = picks[t.key] !== undefined;
                          const chip = EXEC_CHIP[t.execution];
                          // The honesty gate, mirrored from the server (shared/playbooks/runnable.ts):
                          // a tactic the crew cannot run, and that isn't the owner's own step, is
                          // shown but cannot be ticked. Before this, every row was tickable, and a
                          // ticked roadmap item ran as a generic landing page and reported itself done.
                          const composable = isComposable(t);
                          return (
                            <li key={t.key} className={`flex items-start gap-2 ${composable ? "" : "opacity-60"}`}>
                              <input
                                type="checkbox"
                                id={`pc-${t.key}`}
                                disabled={!composable}
                                title={composable ? undefined : needsOwnerInput(t) ? `Needs your input, ${ownerInputHint(t)}` : t.notAvailable === "another_trade" ? "Work for another kind of business, not available here" : "Not built yet, the crew can't run this one"}
                                checked={picked}
                                onChange={() =>
                                  setPicks((p) => {
                                    if (p[t.key] !== undefined) {
                                      const { [t.key]: _gone, ...rest } = p;
                                      return rest;
                                    }
                                    return { ...p, [t.key]: activeMonth };
                                  })
                                }
                                className="accent-primary mt-0.5 h-3.5 w-3.5 shrink-0"
                              />
                              <label htmlFor={`pc-${t.key}`} className="min-w-0 flex-1 cursor-pointer">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[12.5px] text-foreground">{t.title}</span>
                                  <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold ${chip.cls}`}>
                                    {chip.label}
                                  </span>
                                  {/* "live" only when the crew can actually RUN it as a step, not
                                      merely when an `exists` is written down. */}
                                  {composable && t.execution !== "owner" && (
                                    <span className="rounded-full bg-emerald-500/10 px-1.5 py-px text-[10px] font-semibold text-emerald-600">
                                      live
                                    </span>
                                  )}
                                  {!composable && (
                                    <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground">
                                      {needsOwnerInput(t) ? "needs your input, ask the assistant" : t.notAvailable === "another_trade" ? "not available here" : "not built yet"}
                                    </span>
                                  )}
                                </span>
                                {t.detail && (
                                  <span className="block text-[11px] leading-snug text-muted-foreground">{t.detail}</span>
                                )}
                              </label>
                              {picked && (
                                <select
                                  value={picks[t.key]}
                                  onChange={(e) => setPicks((p) => ({ ...p, [t.key]: Number(e.target.value) }))}
                                  className="shrink-0 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
                                  aria-label={`Which month "${t.title}" runs in`}
                                >
                                  {monthNumbers.map((m) => (
                                    <option key={m} value={m}>
                                      M{m}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Step 4 · the review bar: what each month carries, then Create. */}
          <DialogFooter className="shrink-0 !flex-row items-center gap-2 border-t border-border pt-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {monthNumbers.filter((m) => countFor(m) > 0).map((m) => (
                  <span key={m} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground">
                    Month {m} · {countFor(m)} {countFor(m) === 1 ? "tactic" : "tactics"}
                  </span>
                ))}
                {totalPicked === 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    Open a strategy above and tick the tactics you want run.
                  </span>
                )}
              </div>
              {totalPicked > 0 && error && <p className="mt-1 text-[11px] text-amber-600">{error}</p>}
              {totalPicked > 0 && !error && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Each month becomes a goal you approve before anything runs.
                </p>
              )}
            </div>
            <Button
              size="sm"
              disabled={!!error || compose.isPending}
              onClick={() => compose.mutate({ goal: goalKey, months })}
            >
              {compose.isPending ? "Composing…" : "Create plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
