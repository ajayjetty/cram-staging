import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { Target, ChevronDown, ChevronUp, Check, X, Plus, Loader2, Play, RefreshCw, Zap, Clock, AlertCircle, Flag } from "lucide-react";
import { toast } from "sonner";
import { useLocation } from "wouter";

const TOOL_LABEL: Record<string, string> = {
  receptionist: "AI Receptionist", reviews: "Reputation", reviewRequests: "Review Requests",
  campaigns: "Marketing", geo: "AI Visibility", social: "Social",
};

function dot(p: string) {
  return p === "urgent" ? "bg-red-500" : p === "high" ? "bg-amber-500" : p === "low" ? "bg-slate-400" : "bg-emerald-500";
}

// Which app page each play's output lives on (Start + Execute all navigate here).
const ROUTE: Record<string, string> = {
  geo: "/geo-seo", campaigns: "/marketer", social: "/social-media", ads: "/paid-ads",
  microsite: "/microsites", design: "/design", reviewRequests: "/review-requests",
  reviews: "/reputation", receptionist: "/receptionist", coMarketing: "/co-marketing",
};
// Friendly per-tool toast when a single play is started.
const START_TOAST: Record<string, string> = {
  geo: "Analyzing your visibility, watch the feed.",
  campaigns: "Drafting a campaign for your review…",
  social: "Drafting a social post for your review…",
  ads: "Drafting a paid-ads plan for your review…",
  microsite: "Building a landing-page draft…",
  design: "Designing that for you…",
  // The crew can't run a partnership for them, this one hands over to the page that
  // finds nearby partners and drafts the pitch.
  coMarketing: "Opening Co-Marketing, it'll find partners near you.",
};

// The strategy generated at onboarding, surfaced on the dashboard as the crew's
// game plan. Owner (and team) can check plays done, dismiss, or add their own -
// the two-humans-in-the-loop working surface.
// `bare` renders the plan flat for embedding in the Game Plan dialog: no nested card,
// no internal height cap (the dialog owns the scroll), always expanded.
export default function StrategyPanel({ bare = false }: { bare?: boolean } = {}) {
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newPlay, setNewPlay] = useState("");
  const utils = trpc.useUtils();

  const strategy = trpc.onboarding.getStrategy.useQuery(undefined);
  const setStatus = trpc.onboarding.setItemStatus.useMutation({
    onSuccess: () => utils.onboarding.getStrategy.invalidate(),
  });
  const addItem = trpc.onboarding.addStrategyItem.useMutation({
    onSuccess: () => { setNewPlay(""); setAdding(false); utils.onboarding.getStrategy.invalidate(); },
    onError: (e) => toast.error(e.message),
  });

  const [, navigate] = useLocation();
  const [startingId, setStartingId] = useState<number | null>(null);
  const [promotingId, setPromotingId] = useState<number | null>(null);
  const promote = trpc.dashboard.promoteStrategyToGoal.useMutation({
    onSuccess: () => {
      utils.dashboard.listGoals?.invalidate?.();
      setPromotingId(null);
      toast.success("Added to Your goals, approve it there and the crew starts");
    },
    onError: (e: { message: string }) => {
      setPromotingId(null);
      toast.error(e.message);
    },
  });
  const [running, setRunning] = useState(false);
  const [runStatus, setRunStatus] = useState<Record<number, "pending" | "running" | "done" | "failed" | "needs_you">>({});
  const runGeo = trpc.geo.runAnalysis.useMutation();
  const genCampaign = trpc.marketer.generateCampaign.useMutation();
  const reqPost = trpc.socialPosts.requestPost.useMutation();
  const genAd = trpc.paidStrategy.generate.useMutation();
  const genMicrosite = trpc.microsites.create.useMutation();
  const genDesign = trpc.design.generate.useMutation();

  // Run the autonomous part of a play (a draft or analysis, NEVER an auto-send).
  // Returns true if it ran; false for tools that need the owner first
  // (reviewRequests / reviews / receptionist), which route to their page instead.
  async function runAuto(it: any): Promise<boolean> {
    switch (it.tool) {
      case "geo": await runGeo.mutateAsync(); break;
      case "campaigns": await genCampaign.mutateAsync({ campaignType: "email", goal: it.title }); break;
      case "social": await reqPost.mutateAsync({ platform: "facebook", request: it.title }); break;
      case "ads": await genAd.mutateAsync({ goal: "leads", focus: it.title }); break;
      case "microsite": await genMicrosite.mutateAsync({ templateType: "event", title: it.title }); break;
      case "design": await genDesign.mutateAsync({ assetType: "flyer", topic: it.title }); break;
      default: return false;
    }
    utils.dashboard.getFeed.invalidate();
    return true;
  }

  // "Start" a single play → show what the crew is doing inline (running -> done),
  // then open the tool where the output lives.
  async function startPlay(it: any) {
    setStartingId(it.id);
    setRunStatus((s) => ({ ...s, [it.id]: "running" }));
    if (START_TOAST[it.tool]) toast(START_TOAST[it.tool]); // say what it's doing while it works
    try {
      await setStatus.mutateAsync({ id: it.id, status: "active" });
      const ran = await runAuto(it);
      if (ran) {
        setRunStatus((s) => ({ ...s, [it.id]: "done" }));
        await setStatus.mutateAsync({ id: it.id, status: "done" });
      } else {
        setRunStatus((s) => ({ ...s, [it.id]: "needs_you" }));
      }
      navigate(ROUTE[it.tool] ?? "/dashboard");
    } catch (e: any) {
      setRunStatus((s) => ({ ...s, [it.id]: "failed" }));
      toast.error(e?.message ?? "Couldn't start that play.");
    } finally {
      setStartingId(null);
    }
  }

  // "Execute all" → run every open play in order, live. Autonomous steps run
  // themselves and tick off; a step that needs the owner (review requests) pauses
  // for an in-app approval popup, nothing outward is sent without a click.
  async function executeAll() {
    const todo = items.filter((i: any) => i.status !== "done");
    if (!todo.length || running) return;
    setRunning(true);
    setRunStatus(Object.fromEntries(todo.map((i: any) => [i.id, "pending" as const])));
    let reviewReqStep: any = null;
    for (const it of todo) {
      setRunStatus((s) => ({ ...s, [it.id]: "running" }));
      window.dispatchEvent(new CustomEvent("crew:working", { detail: { label: `Running: ${it.title}` } }));
      try {
        await setStatus.mutateAsync({ id: it.id, status: "active" });
        const ran = await runAuto(it);
        if (ran) {
          await setStatus.mutateAsync({ id: it.id, status: "done" });
          setRunStatus((s) => ({ ...s, [it.id]: "done" }));
        } else {
          setRunStatus((s) => ({ ...s, [it.id]: "needs_you" }));
          if (it.tool === "reviewRequests" && !reviewReqStep) reviewReqStep = it;
        }
      } catch {
        setRunStatus((s) => ({ ...s, [it.id]: "failed" }));
      }
    }
    utils.dashboard.getFeed.invalidate();
    utils.onboarding.getStrategy.invalidate();
    window.dispatchEvent(new Event("crew:idle"));
    setRunning(false);

    // The one outward step (review requests) → surface the in-app approval popup.
    if (reviewReqStep) {
      try {
        const custs: any = await utils.retention.listContacts.fetch();
        const recipients = (custs ?? [])
          .filter((c: any) => c.email)
          .map((c: any) => ({ id: c.id, name: c.name, email: c.email }));
        if (recipients.length) {
          window.dispatchEvent(new CustomEvent("oj:crew-approve", {
            detail: { playId: reviewReqStep.id, pending: { id: `rr-${reviewReqStep.id}`, kind: "send_review_requests", title: "Send review requests", description: "Ask your customers for a review", platform: "google", recipients } },
          }));
        }
      } catch { /* non-fatal, the step stays flagged "needs your OK" */ }
    }
  }

  const items = (strategy.data?.items ?? []).filter((i: any) => i.status !== "dismissed");
  // Nothing to show for pre-strategy accounts. Un-onboarded users are auto-routed
  // into the setup wizard from the dashboard, so they never linger here empty.
  if (!strategy.data?.strategy || items.length === 0) return null;

  const done = items.filter((i: any) => i.status === "done").length;

  return (
    <div className={bare ? "" : "px-6 pt-3 shrink-0"}>
      <div className={bare ? "" : "rounded-xl border border-border bg-card overflow-hidden"}>
        <div className="w-full flex items-center gap-2 px-4 py-3">
          <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 text-left flex-1 min-w-0">
            <Target className="w-4 h-4 text-primary shrink-0" />
            <span className="font-semibold text-sm">Your Game Plan</span>
            <span className="text-xs text-muted-foreground">{done}/{items.length} done</span>
          </button>
          {items.some((i: any) => i.status !== "done") && (
            <button
              onClick={executeAll}
              disabled={running}
              className="text-[11px] font-medium text-primary hover:text-primary/80 flex items-center gap-1 shrink-0 disabled:opacity-60"
              title="Run every open step, pauses only when it needs your approval"
            >
              {running ? <><Loader2 className="w-3 h-3 animate-spin" /> Running…</> : <><Zap className="w-3 h-3" /> Execute all</>}
            </button>
          )}
          <button
            onClick={() => { window.location.href = "/onboarding?redo=1"; }}
            className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0"
            title="Redo setup to refresh your plan from your goals"
          >
            <RefreshCw className="w-3 h-3" /> Redo setup
          </button>
          <button onClick={() => setOpen((o) => !o)} className="shrink-0" title={open ? "Collapse" : "Expand"}>
            {open ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>
        </div>

        {open && (
          <div className={`px-4 pb-4 space-y-2 ${bare ? "" : "max-h-72 overflow-y-auto"}`}>
            {strategy.data.strategy?.summary && (
              <p className="text-sm text-muted-foreground pb-1">{strategy.data.strategy.summary}</p>
            )}
            {items.map((it: any) => {
              const isDone = it.status === "done";
              return (
                <div key={it.id} className="flex items-start gap-3 rounded-lg border border-border p-3">
                  <button
                    onClick={() => setStatus.mutate({ id: it.id, status: isDone ? "active" : "done" })}
                    className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isDone ? "bg-primary border-primary" : "border-muted-foreground/40 hover:border-primary"}`}
                    title={isDone ? "Mark not done" : "Mark done"}
                  >
                    {isDone && <Check className="w-3 h-3 text-primary-foreground" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-medium text-sm ${isDone ? "line-through text-muted-foreground" : ""}`}>{it.title}</span>
                      {it.tool && <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{TOOL_LABEL[it.tool] ?? it.tool}</span>}
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><span className={`w-1.5 h-1.5 rounded-full ${dot(it.priority)}`} />{it.priority}</span>
                      {runStatus[it.id] === "running" && <span className="inline-flex items-center gap-1 text-[11px] text-primary"><Loader2 className="w-3 h-3 animate-spin" /> running…</span>}
                      {runStatus[it.id] === "done" && <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600"><Check className="w-3 h-3" /> done</span>}
                      {runStatus[it.id] === "failed" && <span className="inline-flex items-center gap-1 text-[11px] text-red-500"><AlertCircle className="w-3 h-3" /> failed</span>}
                      {runStatus[it.id] === "needs_you" && <span className="inline-flex items-center gap-1 text-[11px] text-amber-600"><Clock className="w-3 h-3" /> needs your OK</span>}
                      {it.addedBy === "owner" && <span className="text-[11px] text-muted-foreground">· you</span>}
                    </div>
                    {it.description && !isDone && <p className="text-xs text-muted-foreground mt-0.5">{it.description}</p>}
                  </div>
                  {!isDone && (
                    <>
                      <Button
                        size="sm" variant="outline"
                        className="h-7 px-2.5 shrink-0"
                        disabled={startingId === it.id}
                        onClick={() => startPlay(it)}
                      >
                        {startingId === it.id
                          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          : it.status === "active"
                            ? "Re-run"
                            : <><Play className="w-3 h-3 mr-1" /> Start</>}
                      </Button>
                      {/* Strategy → Goal (spec §2.3): lands as an inert "AI Generated"
                          goal on the dashboard, visible, approvable, running nothing. */}
                      <Button
                        size="sm" variant="ghost"
                        className="h-7 px-2 shrink-0 text-muted-foreground hover:text-foreground"
                        disabled={promotingId === it.id}
                        title="Add to Your goals, you approve before any work runs"
                        onClick={() => {
                          setPromotingId(it.id);
                          promote.mutate({ strategyItemId: it.id });
                        }}
                      >
                        {promotingId === it.id
                          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          : <><Flag className="w-3 h-3 mr-1" /> Goal</>}
                      </Button>
                    </>
                  )}
                  <button onClick={() => setStatus.mutate({ id: it.id, status: "dismissed" })} className="text-muted-foreground/60 hover:text-foreground shrink-0" title="Remove">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })}

            {adding ? (
              <div className="flex items-center gap-2 pt-1">
                <Input
                  autoFocus value={newPlay} onChange={(e) => setNewPlay(e.target.value)}
                  placeholder="Add your own play…" className="h-9"
                  onKeyDown={(e) => { if (e.key === "Enter" && newPlay.trim()) addItem.mutate({ title: newPlay.trim() }); }}
                />
                <Button size="sm" disabled={!newPlay.trim() || addItem.isPending} onClick={() => addItem.mutate({ title: newPlay.trim() })}>
                  {addItem.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Add"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setNewPlay(""); }}>Cancel</Button>
              </div>
            ) : (
              <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 text-sm text-primary hover:underline pt-1">
                <Plus className="w-4 h-4" /> Add a play
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
