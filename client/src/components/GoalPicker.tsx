// The Add-a-goal picker, taxonomy-aware (P3 of the playbook catalog).
//
// One structure, shared with the plan composer: GROW / MANAGE first, then that goal's
// subgoals as crew-owned cards ranked by the account's real assessed gaps, via the SAME
// rankSubgoals the composer uses, so the two surfaces can never order differently, then
// either a curated preset plan (the existing createGoal flow, untouched, including the
// research preset's ask-for-a-subject step) or the tactic composer pre-focused on the
// subgoal that was tapped.
//
// Extracted from Goals.tsx when the flat preset grid became this three-level tree. The
// collapsed "+ Add a goal" tile and the free-typed goal box are exactly the old ones:
// typing a goal still works from any level, it just isn't the first thing asked of you.

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronUp, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { CrewAvatar } from "./CrewAvatar";
import { crewByAgentType } from "@shared/crew";
import { SUBGOALS, crewRunnableCount, subgoalsFor, tacticsFor, type GoalKey, type SubgoalKey } from "@shared/playbooks";
import { rankSubgoals } from "@/lib/composerRank";
import { broadPresetsFor, presetsForSubgoal, gapCountForGoal } from "@/lib/pickerTaxonomy";
import PlanComposer from "./PlanComposer";
import { OmittedList } from "./Goals";
import { useLocation } from "wouter";

/** The wire shape of one dashboard.goalPresets row. */
type PresetRow = {
  key: string;
  label: string;
  blurb: string;
  title: string;
  needsTopic?: boolean;
  subgoal?: string | null;
};

/** Level 1: the taxonomy's two roots, with one honest line each. */
const GOAL_CARDS: Array<{ key: GoalKey; name: string; line: string }> = [
  {
    key: "grow",
    name: "Grow customers",
    line: "Get found and chosen, search, AI answers, social, ads, partners, reviews.",
  },
  {
    key: "manage",
    name: "Manage & keep customers",
    line: "Keep the ones you have, win-backs, loyalty, insights, operations.",
  },
];

export default function GoalPicker({ onCreated }: { onCreated: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  // Level 1 → null; picking a goal moves to level 2 (that goal's subgoal cards).
  const [goalKey, setGoalKey] = useState<GoalKey | null>(null);
  // Level 3: the subgoal card expanded in place (curated presets + compose-your-own).
  const [openSubgoal, setOpenSubgoal] = useState<SubgoalKey | null>(null);
  const [title, setTitle] = useState("");
  /**
   * The preset that is waiting on a subject.
   *
   * WARNING: "Help me research…" is the only tile that means nothing on its own, research
   * WHAT? Clicking it used to create the goal immediately, which produced a real goal
   * called "Research: something" whose every step was written around the word "something".
   * So this tile asks first and creates second.
   */
  const [askTopicFor, setAskTopicFor] = useState<{ key: string; label: string } | null>(null);
  // The composer, pre-focused on whichever subgoal's "Pick the tactics yourself" row was
  // tapped. Mounted only while wanted, so every open is a fresh dialog on the right card.
  const [composerFor, setComposerFor] = useState<{ goal: GoalKey; subgoal: SubgoalKey } | null>(null);

  const utils = trpc.useUtils();
  const presets = trpc.dashboard.goalPresets.useQuery(undefined, { staleTime: Infinity });
  // Per-business and changes as the account does, so NOT cached forever like the presets.
  const suggested = trpc.dashboard.recommendedGoals.useQuery(undefined, { staleTime: 5 * 60_000 });
  // The same assessor read the composer makes, read-only, cheap, only while open. Its
  // gaps ARE the recommendation now: they rank the subgoal cards and label them with the
  // evidence ("No reviews yet"), where the old picker led with two justified tiles.
  const state = trpc.dashboard.accountState.useQuery(undefined, { enabled: open, staleTime: 60_000 });
  const create = trpc.dashboard.createGoal.useMutation({
    onSuccess: (card) => {
      utils.dashboard.listGoals.invalidate();
      setOpen(false);
      setTitle("");
      setAskTopicFor(null);
      setGoalKey(null);
      setOpenSubgoal(null);
      // ⚠️ It does NOT run, and it does NOT navigate.
      //
      // Creating a goal used to drop the owner into the Assistant with the run already in
      // flight. They asked for a goal and got a machine mid-sentence, no chance to read
      // what it planned, no chance to change it, and no idea what the crew was going to
      // contribute to each step.
      //
      // A plan is something you look at before you agree to it. The steps are already
      // planned server-side at creation (planStepsForGoal), so the goal appears in the list
      // with its plan open and a Start button. Pressing Start is what begins the work.
      if (card) onCreated(card.id);
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  // The one-click path: the owner picks the STRATEGY, the crew picks the tactics, from the
  // playbook, for this account, only ones it can actually run. Lands as a proposed goal.
  const starter = trpc.dashboard.composeStarterGoal.useMutation({
    onSuccess: (res) => {
      if (!res.started) {
        // Nothing to start because it is all done: show WHAT is done, right under the card,
        // with a way to see each result and a way to do it again anyway. Not a toast.
        setCovered({ subgoal: res.subgoal, message: res.message, omitted: res.omitted });
        return;
      }
      utils.dashboard.listGoals.invalidate();
      setOpen(false);
      setGoalKey(null);
      setOpenSubgoal(null);
      setCovered(null);
      toast.success("Lined up, read the plan and approve it, and the crew starts");
      if (res.goal) onCreated(res.goal.id);
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  // The "already covered" answer for the strategy card the owner just pressed.
  const [covered, setCovered] = useState<{ subgoal: string; message: string; omitted: Parameters<typeof OmittedList>[0]["omitted"] } | null>(null);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex min-h-[92px] items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border text-[13px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
      >
        <Plus className="h-4 w-4" /> Add a goal
        <span className="text-muted-foreground/60">, or just tell the assistant</span>
      </button>
    );
  }

  // Answering "research what?" names the preset and the topic typed (Improvement 34): the
  // server reads no verb out of the title. A goal typed in the box goes to the planner.
  const submitTitle = title.trim();
  const submit = () => create.mutate(askTopicFor ? { title: `Research: ${submitTitle}`, preset: askTopicFor.key, topic: submitTitle } : { title: submitTitle });
  const allPresets = (presets.data ?? []) as PresetRow[];
  const gaps = state.data?.gaps;
  const ranked = goalKey ? rankSubgoals(subgoalsFor(goalKey), gaps) : [];
  const broad = goalKey ? broadPresetsFor(allPresets, goalKey) : [];

  // The existing start flow, verbatim, including the research preset's subject step.
  const startPreset = (p: PresetRow) => {
    // A tile that needs a subject asks for it instead of planning around a blank.
    if (p.needsTopic) {
      setAskTopicFor({ key: p.key, label: p.label });
      setTitle("");
      return;
    }
    create.mutate({ title: p.title, preset: p.key });
  };

  // One step UP the tree, what Escape and the back affordances share.
  const goBack = () => {
    if (askTopicFor) { setAskTopicFor(null); return; }
    if (goalKey) { setGoalKey(null); setOpenSubgoal(null); return; }
    setOpen(false);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      {/* ⚠️ Structure first, typing second.
          An owner faced with an empty box types "grow" and gets a plan to match. The
          taxonomy asks the two questions the crew itself plans by, grow or keep, then
          which strategy, and ranks the strategies by the account's own assessed gaps,
          so the order IS the recommendation and every raised card carries its evidence.
          Typing your own goal is still here underneath; it just isn't the first ask. */}
      {!goalKey ? (
        <>
          <p className="text-[12px] font-medium text-foreground">What do you want to work on?</p>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {GOAL_CARDS.map((g) => {
              const gapCount = gapCountForGoal(SUBGOALS, gaps, g.key);
              return (
                <button
                  key={g.key}
                  onClick={() => { setGoalKey(g.key); setOpenSubgoal(null); }}
                  className="rounded-xl border border-border bg-background p-3 text-left hover:border-primary/60 hover:bg-primary/5"
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-foreground">{g.name}</span>
                    {/* The assessor already knows where the account needs work, say so
                        before the owner has picked anything, never inventing a count. */}
                    {gapCount > 0 && (
                      <span className="rounded-full bg-amber-500/10 px-1.5 py-px text-[10px] font-semibold text-amber-600">
                        {gapCount} gap{gapCount === 1 ? "" : "s"} found
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{g.line}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-baseline gap-2">
            <button
              onClick={goBack}
              className="flex items-center gap-0.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> All goals
            </button>
            <p className="text-[12px] font-medium text-foreground">
              {GOAL_CARDS.find((g) => g.key === goalKey)?.name}
            </p>
          </div>
          {/* Level 2 · the goal's subgoals, ranked by THIS account's gaps, identical
              ranking to the composer (rankSubgoals), so the picker and the composer are
              one structure. Subgoals without a gap follow in library order. */}
          <ul className="mt-2 space-y-1.5">
            {ranked.map(({ subgoal: s, gapLabel, severity }, i) => {
              const crew = crewByAgentType(s.agent);
              const tactics = tacticsFor(s.key);
              // How many of these the crew can run ITSELF. "33 tactics" was the number the card
              // wore before, and it was the misleading one, most of those were roadmap, not
              // capability. The honest number is what would actually happen if the owner
              // clicked, and the one-click button only appears when it is more than zero.
              const crewCan = crewRunnableCount(tactics);
              const expanded = openSubgoal === s.key;
              const matching = presetsForSubgoal(allPresets, s.key);
              return (
                <li key={s.key} className={`rounded-xl border ${expanded ? "border-primary/40" : "border-border"}`}>
                  <button
                    onClick={() => setOpenSubgoal(expanded ? null : s.key)}
                    className="flex w-full items-center gap-2 p-2.5 text-left"
                  >
                    {crew && <CrewAvatar member={crew} size={22} />}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-medium text-foreground">{s.name}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {crewCan > 0 ? `${crewCan} the crew can run` : "nothing the crew can run yet"}
                        </span>
                        {/* The old picker led with two evidence-backed tiles; the ranked
                            order is that recommendation now, and the top gap-ranked card
                            says so. Never worn without a gap behind it. */}
                        {i === 0 && severity > 0 && (
                          <span className="rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-semibold text-primary">
                            Recommended
                          </span>
                        )}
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
                  {/* Level 3 · the crew handles it (one click), a curated plan, or, last and
                      quietest, pick the tactics yourself. Order is the product thesis: the
                      owner says what they want and the crew decides how; hand-picking from a
                      checklist is the power-user exception, not the front door. */}
                  {expanded && (
                    <div className="space-y-1.5 border-t border-border p-2.5">
                      {crewCan > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            disabled={starter.isPending || create.isPending}
                            onClick={() => { setCovered(null); starter.mutate({ subgoal: s.key }); }}
                          >
                            {starter.isPending ? "Choosing…" : "Let the crew handle it"}
                          </Button>
                          <span className="text-[11px] text-muted-foreground">
                            I'll pick the tactics for your business, you approve before anything runs.
                          </span>
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          Nothing here the crew can run on its own yet, these are steps for you, or still being built.
                        </p>
                      )}
                      {/* Everything in this playbook is already covered for this account. Show
                          it, each done row opens the goal that did it, and offer the way
                          forward, instead of a toast that ends the conversation. */}
                      {covered && covered.subgoal === s.key && (
                        <div className="rounded-lg border border-border bg-background p-2.5">
                          <p className="text-[12px] font-medium text-foreground">{covered.message}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Here is what that covers. Open any of them to see the result, or have the crew go through it all again.
                          </p>
                          <OmittedList omitted={covered.omitted} defaultOpen onOpenGoal={(id) => { setOpen(false); navigate(`/assistant?goal=${id}`); }} />
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={starter.isPending}
                              onClick={() => starter.mutate({ subgoal: s.key, again: true })}
                            >
                              {starter.isPending ? "Choosing…" : "Do it again anyway"}
                            </Button>
                            <span className="text-[11px] text-muted-foreground">
                              A fresh pass over what was done, anything the account genuinely can't use stays out.
                            </span>
                          </div>
                        </div>
                      )}
                      {matching.map((p) => (
                        <button
                          key={p.key}
                          disabled={create.isPending}
                          onClick={() => startPreset(p)}
                          className={`block w-full rounded-lg border p-2.5 text-left disabled:opacity-50 ${
                            askTopicFor?.key === p.key
                              ? "border-primary bg-primary/10"
                              : "border-border bg-background hover:border-primary/60 hover:bg-primary/5"
                          }`}
                        >
                          <span className="block text-[12.5px] font-medium text-foreground">{p.label}</span>
                          <span className="block text-[11px] text-muted-foreground">{p.blurb}</span>
                        </button>
                      ))}
                      {/* ⚠️ The subject is asked HERE, inside the card, not at the foot of the picker.
                          "Help me research…" used to reveal its question at the very bottom of the
                          whole picker, nine cards below the tile that was tapped, so tapping it
                          looked like it did nothing at all. The blank appears where the finger is. */}
                      {askTopicFor && matching.some((p) => p.key === askTopicFor.key) && (
                        <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5">
                          <p className="text-[12px] font-medium text-foreground">
                            Research on:{" "}
                            <span className="font-normal text-muted-foreground">
                              a service you're considering, what rivals charge, what a licence needs, anything you'd otherwise Google.
                            </span>
                          </p>
                          <input
                            value={title}
                            autoFocus
                            onChange={(e) => setTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && title.trim()) submit();
                              if (e.key === "Escape") setAskTopicFor(null);
                            }}
                            placeholder="e.g. whether I should add a coworking membership"
                            className="mt-2 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-[13px] outline-none focus:border-primary"
                          />
                          <div className="mt-2 flex items-center gap-2">
                            <Button size="sm" disabled={!title.trim() || create.isPending} onClick={() => submit()}>
                              {create.isPending ? "Planning…" : "Look into it"}
                            </Button>
                            <button onClick={() => setAskTopicFor(null)} className="text-[12px] text-muted-foreground hover:text-foreground">
                              Back
                            </button>
                          </div>
                        </div>
                      )}
                      <button
                        onClick={() => setComposerFor({ goal: goalKey, subgoal: s.key })}
                        className="block w-full rounded-lg p-1.5 text-left text-[11.5px] text-muted-foreground hover:text-foreground"
                      >
                        Or pick the tactics yourself ›
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {/* The broad presets, plans that honestly span several subgoals, under a
              quiet divider rather than filed somewhere they'd be a lie. A tile the
              recommender can justify keeps its evidence sentence, exactly as before. */}
          {broad.length > 0 && (
            <>
              <p className="mt-3 text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground/70">
                Curated plans
              </p>
              <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {broad.map((p) => {
                  const rec = (suggested.data ?? []).find((g: { key: string }) => g.key === p.key) as
                    | { key: string; why: string }
                    | undefined;
                  return (
                    <button
                      key={p.key}
                      disabled={create.isPending}
                      onClick={() => startPreset(p)}
                      className={
                        rec
                          ? "rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-left hover:border-primary hover:bg-primary/10 disabled:opacity-50"
                          : "rounded-lg border border-border bg-background p-2.5 text-left hover:border-primary/60 hover:bg-primary/5 disabled:opacity-50"
                      }
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12.5px] font-medium text-foreground">{p.label}</span>
                        {rec && (
                          <span className="rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-semibold text-primary">
                            Recommended
                          </span>
                        )}
                      </span>
                      {/* The evidence when there is some, the tagline when there isn't. */}
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                        {rec ? rec.why : p.blurb}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
      {/* The free-typed goal box. Hidden while a card is asking for a research subject, so
          there is exactly one box on screen and it is the one the owner just opened. */}
      {!askTopicFor && (
        <>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && title.trim()) submit();
              if (e.key === "Escape") goBack();
            }}
            placeholder="…or describe it in your own words"
            // Smaller and quieter than the cards, which are the ask: typing a goal
            // still works, it just is not what the picker is FOR any more.
            className="mt-2 w-full rounded-md border border-border/60 bg-background/50 px-2 py-1 text-[12px] text-muted-foreground outline-none focus:border-primary focus:text-foreground"
          />
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" disabled={!title.trim() || create.isPending} onClick={() => submit()}>
              {create.isPending ? "Planning…" : "Start it"}
            </Button>
            <button onClick={() => setOpen(false)} className="text-[12px] text-muted-foreground hover:text-foreground">
              Cancel
            </button>
          </div>
        </>
      )}
      {/* The composer, opened programmatically and pre-focused (P3 → P4 handshake).
          Unmounted on close so the next subgoal's open starts clean. */}
      {composerFor && (
        <PlanComposer
          open
          onOpenChange={(v) => { if (!v) setComposerFor(null); }}
          initialGoal={composerFor.goal}
          initialSubgoal={composerFor.subgoal}
        />
      )}
    </div>
  );
}
