import { useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { Mic, ArrowRight, Sparkles, RefreshCw, CheckCircle2 } from "lucide-react";

// The OWNER VIEW: the whole business as OPPORTUNITIES the crew found, grouped by
// state. The owner does two things, say what they want, and approve. Data comes
// from dashboard.getOpportunities (real account state, any vertical).
// Spec: docs/OPPORTUNITIES-OWNER-VIEW-SPEC.md.

// `oppId` is the PERSISTED opportunities.id, present only when the growth loop is
// on (GROWTH_LOOP=on). Without it the card behaves exactly as it always did: the
// button is pure navigation. With it, approving is a real, recorded decision that
// spawns a task carrying lineage back to the goal it serves.
type Opp = {
  id: string; oppId?: number | null; title: string; desc: string; goal: string;
  tool: string; value: string; link: string; state: string; reason?: string;
  // The closed loop: what the owner's "yes" actually produced, and when they gave it.
  outcome?: string; actedAt?: string; resolvedAt?: string;
};

/** "3 days ago" / "yesterday", owners think in days, not timestamps. */
function agoLabel(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const mins = Math.round(ms / 60000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} minutes ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return hrs === 1 ? "an hour ago" : `${hrs} hours ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.round(days / 30);
  return months === 1 ? "last month" : `${months} months ago`;
}

/** Turn the stored outcome into something an owner would say out loud.
 *  "completed, 12 replies sent" is a log line; "12 replies sent" is a result. */
function outcomeLabel(outcome?: string): string | null {
  if (!outcome) return null;
  const detail = outcome.split(", ").slice(1).join(", ").trim();
  if (detail) return detail;
  const status = outcome.trim().toLowerCase();
  if (!status || status === "completed" || status === "done") return "Done";
  return outcome.trim();
}

const STATE = {
  available: { label: "Needs your yes", color: "#c2410c", hint: "Tap to review and approve. Your crew takes it from there." },
  in_progress: { label: "In motion", color: "#2563eb", hint: "Running now, no action needed." },
  done: { label: "Done recently", color: "#0f9d58", hint: "Your crew, while you were busy." },
  next: { label: "What's next", color: "#7a5af0", hint: "Your brain is thinking ahead." },
} as const;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function OppCard({ o, onOpen, busy }: { o: Opp; onOpen: (o: Opp) => void; busy: boolean }) {
  const c = STATE[o.state as keyof typeof STATE] ?? STATE.available;
  const actionable = o.state === "available" || o.state === "next";
  const label = o.state === "next" ? "Start it" : "Review & approve";
  return (
    <div
      className="relative overflow-hidden rounded-xl border border-border bg-card p-4 pl-5 shadow-sm"
      style={{ boxShadow: "0 1px 2px rgba(0,0,0,.05)" }}
    >
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: c.color }} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold tracking-tight">{o.title}</h3>
          {o.desc && <p className="mt-1 max-w-[62ch] text-[13.5px] text-muted-foreground">{o.desc}</p>}
          {/* Why your crew put this here. This is the single most valuable thing the
              ranking produces, and it used to render as muted italic, the same styling
              as a caption, so it read as decoration rather than as your crew's opinion.
              Given a tinted panel and a label, it reads as authored. */}
          {o.reason && (
            <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/[0.07] px-2.5 py-2">
              <Sparkles className="mt-[2px] h-3.5 w-3.5 shrink-0 text-primary" />
              <p className="text-[12.5px] leading-snug text-foreground/90">
                <span className="font-semibold text-primary">Why this is here · </span>
                {o.reason}
              </p>
            </div>
          )}
          {/* The loop, closed and visible. Approving used to vanish into the dark: the
              outcome was recorded and fed back into ranking, but nothing ever told the
              owner. This is the receipt. */}
          {(o.outcome || o.actedAt) && (
            <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] px-2.5 py-2">
              <CheckCircle2 className="mt-[2px] h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <p className="text-[12.5px] leading-snug text-foreground/90">
                {o.actedAt && <>You approved this <span className="font-medium">{agoLabel(o.actedAt)}</span></>}
                {o.actedAt && o.outcome && " → "}
                {o.outcome && <span className="font-semibold text-emerald-500">{outcomeLabel(o.outcome)}</span>}
                {!o.outcome && o.actedAt && <span className="text-muted-foreground"> · your crew is on it</span>}
              </p>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {o.goal && (
              <span className="rounded-md bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary">{o.goal}</span>
            )}
            <span className="rounded-md border border-border bg-muted/60 px-2 py-1 font-mono text-[10.5px] font-medium tracking-tight text-muted-foreground">
              tool · {o.tool}
            </span>
            {o.value && (
              <span className="text-[11px] text-muted-foreground/80">{o.value}</span>
            )}
          </div>
        </div>
        {actionable && (
          <button
            onClick={() => onOpen(o)}
            disabled={busy}
            className="shrink-0 rounded-lg bg-primary px-3.5 py-2 text-[13px] font-semibold text-primary-foreground transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
          >
            {busy ? "Starting…" : label}
          </button>
        )}
      </div>
    </div>
  );
}

function Section({ state, items, onOpen, busyId }: { state: keyof typeof STATE; items: Opp[]; onOpen: (o: Opp) => void; busyId: number | null }) {
  if (!items.length) return null;
  const c = STATE[state];
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-baseline gap-2.5 px-0.5">
        <span className="h-1.5 w-1.5 self-center rounded-full" style={{ background: c.color }} />
        <h2 className="text-[13px] font-bold uppercase tracking-wider" style={{ color: c.color }}>{c.label}</h2>
        <span className="font-mono text-[12px] text-muted-foreground/70">{items.length}</span>
        <span className="ml-auto hidden text-[12px] text-muted-foreground/60 sm:block">{c.hint}</span>
      </div>
      <div className="flex flex-col gap-2.5">
        {items.map((o) => <OppCard key={o.id} o={o} onOpen={onOpen} busy={busyId != null && busyId === o.oppId} />)}
      </div>
    </section>
  );
}

export default function Opportunities() {
  const [, navigate] = useLocation();
  // NOT gated on business.getMine: getOpportunities resolves the business server-side
  // from the session, so waiting for that query only serialized two independent round
  // trips (and this page already costs several against a remote pooler). Fire both at once.
  const opp = trpc.dashboard.getOpportunities.useQuery();
  const [busyId, setBusyId] = useState<number | null>(null);
  const approve = trpc.dashboard.approveOpportunity.useMutation();

  /**
   * The owner's "yes". Records the approval server-side (which spawns a task with
   * lineage back to the goal it serves) and THEN takes them to the tool that finishes
   * the job, the navigation they already expected.
   *
   * Navigation happens either way. If recording the approval fails, or the growth
   * loop is off, so there's no persisted id to approve, the button still does what
   * it always did rather than trapping the owner on a dead card.
   */
  const onOpen = async (o: Opp) => {
    if (o.oppId == null) { navigate(o.link); return; }
    setBusyId(o.oppId);
    try {
      const r = await approve.mutateAsync({ id: o.oppId });
      void opp.refetch();
      navigate(r.link ?? o.link);
    } catch {
      navigate(o.link);
    } finally {
      setBusyId(null);
    }
  };

  const data = opp.data;
  const hero = data?.hero as { name?: string; goal?: string; needsCount?: number; oppCount?: number } | null | undefined;
  const needsCount = hero?.needsCount ?? 0;

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
        {/* ── Hero: the two actions ── */}
        <div className="mt-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
          {opp.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-8 w-72" />
              <Skeleton className="h-4 w-full max-w-xl" />
            </div>
          ) : (
            <>
              <h1 className="text-[26px] font-bold tracking-tight">
                {greeting()}, {hero?.name ?? "there"}.{" "}
                <span className="text-muted-foreground">Here's what's worth doing.</span>
              </h1>
              {hero?.goal && (
                <p className="mt-1.5 max-w-[68ch] text-[14px] text-muted-foreground">{hero.goal}</p>
              )}
              <p className="mt-2 text-[13px] text-muted-foreground/80">You do two things. Everything else runs itself.</p>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <button
                  onClick={() => navigate("/assistant")}
                  className="flex items-center gap-3 rounded-xl border border-border bg-muted/50 p-3.5 text-left transition hover:border-primary"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                    <Mic className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground/70">1 · Say what you want</span>
                    <span className="block truncate text-[13.5px] text-muted-foreground">Tell your crew what you want…</span>
                  </span>
                  <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
                </button>

                <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/50 p-3.5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-lg font-extrabold tabular-nums" style={{ background: "#c2410c1a", color: "#c2410c" }}>
                    {opp.isError ? "–" : needsCount}
                  </span>
                  <span>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground/70">2 · Approve what matters</span>
                    <span className="block text-[13.5px] text-muted-foreground">
                      {/* Never claim "all clear" from a failed load, see the error branch below. */}
                      {opp.isError
                        ? "Couldn't check just now."
                        : needsCount === 0 ? "All clear, nothing needs you right now." : "things need your yes. Your crew already did the work."}
                    </span>
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/60 pt-3.5 text-[12px] text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span className="font-semibold text-foreground">Your brain</span> finds the opportunities
                <span className="text-muted-foreground/50">·</span>
                <span className="font-semibold text-foreground">your crew</span> does the work
                <span className="text-muted-foreground/50">·</span>
                <span className="font-semibold text-foreground">you</span> approve
                <span className="ml-auto hidden text-muted-foreground/60 md:block">Your team can approve too. It only reaches you when it needs you.</span>
              </div>
            </>
          )}
        </div>

        {/* ── Opportunities by state ── */}
        {opp.isLoading ? (
          <div className="mt-8 space-y-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
          </div>
        ) : opp.isError ? (
          // A failed load is NOT an empty account. This is the post-login home, so
          // rendering "nothing to do" on a dropped request tells an owner with real
          // work waiting that they have none.
          <div className="mt-10 rounded-xl border border-border bg-card p-6 text-center">
            <p className="text-sm font-medium">Couldn't load your opportunities.</p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              The connection dropped, your work is safe, it just didn't come through.
            </p>
            <button
              onClick={() => opp.refetch()}
              disabled={opp.isFetching}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-3.5 py-2 text-[13px] font-medium transition hover:border-primary disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${opp.isFetching ? "animate-spin" : ""}`} />
              {opp.isFetching ? "Retrying…" : "Try again"}
            </button>
          </div>
        ) : (
          <>
            <Section state="available" items={(data?.needs ?? []) as Opp[]} onOpen={onOpen} busyId={busyId} />
            <Section state="in_progress" items={(data?.motion ?? []) as Opp[]} onOpen={onOpen} busyId={busyId} />
            <Section state="done" items={(data?.done ?? []) as Opp[]} onOpen={onOpen} busyId={busyId} />
            <Section state="next" items={(data?.next ?? []) as Opp[]} onOpen={onOpen} busyId={busyId} />
            {!needsCount && !(data?.motion ?? []).length && !(data?.next ?? []).length && (
              <p className="mt-10 text-center text-sm text-muted-foreground">
                No opportunities yet. Tell your crew what you want and they'll get to work.
              </p>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
