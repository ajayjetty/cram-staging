// The named agents working in the background, in their own lane above the composer.
//
// Modelled on Claude Code's background-agent indicator: a slow document build (the survey,
// the LOI) runs in its own lane after the turn returns, so the chat stays live, you ask
// other things and get normal answers while it works. This is how the owner SEES that work
// is still going: a named crew member (Wren · Research), its task, and a ticking timer.
//
// It never sits over a message or the composer, it takes its own row and only reflows the
// layout. One agent shows inline; two or more collapse to "N agents working" with stacked
// faces and expand on a tap.

import { useEffect, useState } from "react";
import { Loader2, ChevronRight, ChevronDown } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { CrewAvatar } from "@/components/CrewAvatar";
import { crewByAgentType } from "@shared/crew";

type Agent = { id: number; label: string; agentType: string; elapsedSeconds: number };

/** A local second-ticker, so the timer moves between polls without re-fetching. */
function useTick(active: boolean): number {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
  return 0;
}

const mmss = (s: number): string => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

function AgentRow({ a, extra, inset }: { a: Agent; extra: number; inset?: boolean }) {
  const who = crewByAgentType(a.agentType);
  return (
    <div className={`flex items-center gap-2.5 ${inset ? "pl-1" : ""}`}>
      {who ? <CrewAvatar member={who} size={20} /> : <span className="h-5 w-5 rounded-full bg-muted" />}
      {who && <span className="shrink-0 text-[12px] font-medium text-foreground">{who.name}</span>}
      <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{a.label}</span>
      <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground/80">{mmss(a.elapsedSeconds + extra)}</span>
      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-500" />
    </div>
  );
}

export default function BackgroundAgents() {
  const [open, setOpen] = useState(false);
  const q = trpc.dashboard.getRunningAgents.useQuery(undefined, {
    // Fast while something runs, slow when idle, never a busy poll on a quiet account.
    refetchInterval: (query) => ((query.state.data?.agents?.length ?? 0) > 0 ? 1200 : 3000),
  });
  const agents: Agent[] = q.data?.agents ?? [];
  useTick(agents.length > 0);
  // Seconds since this data was fetched, added to the server's elapsed so the timer keeps
  // moving between the ~1.2s polls. Both are real durations, no cross-clock diffing.
  const extra = q.dataUpdatedAt ? Math.max(0, Math.floor((Date.now() - q.dataUpdatedAt) / 1000)) : 0;

  // Collapse the tray on its own when the work all lands.
  useEffect(() => { if (agents.length < 2) setOpen(false); }, [agents.length]);

  if (!agents.length) return null;

  // One agent: inline, named, no menu.
  if (agents.length === 1) {
    return (
      <div className="mx-auto mb-1.5 max-w-3xl rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-1.5">
        <AgentRow a={agents[0]} extra={extra} />
      </div>
    );
  }

  // Two or more: collapsed to one line with stacked faces; tap to expand.
  const longest = agents.reduce((m, a) => Math.max(m, a.elapsedSeconds), 0);
  return (
    <div className="mx-auto mb-1.5 max-w-3xl overflow-hidden rounded-lg border border-amber-500/20 bg-amber-500/[0.06]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left"
        aria-expanded={open}
      >
        <span className="flex shrink-0">
          {agents.slice(0, 4).map((a, i) => {
            const who = crewByAgentType(a.agentType);
            return (
              <span key={a.id} className="rounded-full ring-1 ring-card" style={{ marginLeft: i ? -7 : 0 }}>
                {who ? <CrewAvatar member={who} size={20} /> : <span className="block h-5 w-5 rounded-full bg-muted" />}
              </span>
            );
          })}
        </span>
        <span className="flex-1 text-[12px] font-medium text-foreground">{agents.length} agents working</span>
        <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground/80">{mmss(longest + extra)}</span>
        {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      </button>
      {open && (
        <div className="space-y-1.5 border-t border-amber-500/15 px-3 py-2">
          {agents.map((a) => <AgentRow key={a.id} a={a} extra={extra} inset />)}
        </div>
      )}
    </div>
  );
}
