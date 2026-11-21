// The result card for a RESEARCH goal, and only a research goal.
//
// WHY A SEPARATE CARD
//
// An acting goal's report leads with what the crew made: the page, the offer, the email. A
// research goal makes nothing; its whole output is what it found and what that means. Given
// the acting card, a research run showed a 55-word paragraph, three rating tiles that had
// nothing to do with the question, and a "your move" line in eleven-point green, while the
// actual findings sat in the crew panel at a size nobody reads.
//
// So this card is the brief, laid out to be read in the order a decision is read:
//   the verdict → the numbers it turns on → one line per step → what would change it → the
//   buttons. Everything on it comes from `metadata.researchBrief`, which the server built
//   from the four stored evidence steps. Nothing is composed here.
//
// The crew panel on the right is untouched: every step, every source, still there. "Step n"
// on a row scrolls to that step in the panel.

import { useState } from "react";
import { ChevronDown, ChevronUp, Coins, FileText, Globe, MapPin, Sparkles, Archive, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

export type ResearchBriefPayload = {
  verdict: "go" | "not_yet" | "go_if";
  headline: string;
  confidence: "solid" | "thin";
  sourceCount: number;
  tiles: Array<{ value: string; label: string; sub?: string; from: number }>;
  findings: Array<{ n: number; title: string; text: string; sources: number }>;
  wouldChange: string[];
  nextMoves: string[];
  fullText: string;
  moveId: number | null;
  topic: string;
};

const VERDICT: Record<ResearchBriefPayload["verdict"], { text: string; cls: string }> = {
  go: { text: "Worth doing", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
  go_if: { text: "Worth doing, on a condition", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
  not_yet: { text: "Not yet", cls: "bg-rose-500/10 text-rose-400 border-rose-500/25" },
};

// One icon per step of the fixed method: what's true, who nearby, the numbers, what it takes.
const STEP_ICON = [Globe, MapPin, Coins, FileText];

export default function ResearchResult({
  brief,
  cardId,
  busy,
  onAsk,
}: {
  brief: ResearchBriefPayload;
  /** The feed card's id, so "Step n" scrolls inside THIS card's crew panel. */
  cardId: string;
  busy?: boolean;
  onAsk: (prompt: string) => void;
}) {
  const [showFull, setShowFull] = useState(false);
  const [parked, setParked] = useState(false);
  const utils = trpc.useUtils();
  // "Park it" = keep as done. The decide step is ticked, which closes the goal as done -
  // the research stays on the record, reopenable from past goals, and nothing is dropped.
  const park = trpc.dashboard.setGoalStep.useMutation({
    onSuccess: () => { setParked(true); utils.dashboard.invalidate(); toast.success("Parked, the research stays in your past goals."); },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  const v = VERDICT[brief.verdict];

  const jumpTo = (n: number) => {
    const el = document.querySelector<HTMLElement>(`[data-focus-id="${cardId}"] [data-crew-step="${n}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const goPrompt = brief.nextMoves.length
    ? `Go ahead with ${brief.topic}, start with: ${brief.nextMoves.join("; ")}`
    : `Go ahead, build the plan to start ${brief.topic}`;
  const checkPrompt = brief.wouldChange[0]
    ? `Before I decide on ${brief.topic}: find out, ${brief.wouldChange[0]}`
    : "";

  return (
    <div className="space-y-3">
      {/* The verdict. First thing read, and the sentence carries the reason and the blocker. */}
      <div>
        <div className="flex items-center gap-2 flex-wrap mb-1.5">
          <span className={`text-[11px] font-bold rounded-full border px-2 py-0.5 ${v.cls}`}>{v.text}</span>
          <span className="text-[11px] text-muted-foreground">Research · {brief.topic}</span>
          <span className="ml-auto text-[11px] text-muted-foreground">
            Evidence: {brief.confidence} · {brief.sourceCount} source{brief.sourceCount === 1 ? "" : "s"}
          </span>
        </div>
        <p className="text-[15px] font-medium leading-snug text-foreground">{brief.headline}</p>
      </div>

      {/* The numbers it turns on. Each one names the step it came from; a number the steps
          did not find is simply not here. */}
      {!!brief.tiles.length && (
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>
          {brief.tiles.map((t, i) => (
            <button
              key={i}
              onClick={() => jumpTo(t.from)}
              className="rounded-lg bg-muted/40 px-2.5 py-2 text-left hover:bg-muted/60"
              title={`From step ${t.from}`}
            >
              <div className="text-[11px] text-muted-foreground leading-tight">{t.label}</div>
              <div className="text-[20px] font-semibold leading-tight mt-0.5 text-foreground">{t.value}</div>
              <div className="text-[10px] text-muted-foreground/80 mt-0.5 truncate">{t.sub ? `${t.sub} · ` : ""}step {t.from}</div>
            </button>
          ))}
        </div>
      )}

      {/* One line per step, at reading size. This is what the crew panel had and nobody read. */}
      {!!brief.findings.length && (
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">What I found</div>
          <div className="divide-y divide-border/60 border-t border-border/60">
            {brief.findings.map((f) => {
              const Icon = STEP_ICON[f.n - 1] ?? Search;
              return (
                <div key={f.n} className="grid grid-cols-[18px_minmax(0,1fr)_auto] gap-2.5 items-start py-2">
                  <Icon className="w-4 h-4 mt-0.5 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-[13px] leading-relaxed text-foreground/95">{f.text}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {f.title}{f.sources ? ` · ${f.sources} source${f.sources === 1 ? "" : "s"}` : ""}
                    </p>
                  </div>
                  <button onClick={() => jumpTo(f.n)} className="text-[11px] text-primary hover:underline whitespace-nowrap mt-0.5">
                    Step {f.n} →
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* The honest part of a "not yet": what would flip it. */}
      {!!brief.wouldChange.length && (
        <div className="rounded-lg bg-muted/40 px-3 py-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">What would change the answer</div>
          {brief.wouldChange.map((w, i) => (
            <p key={i} className="text-[13px] leading-relaxed text-foreground/95">• {w}</p>
          ))}
        </div>
      )}

      {/* The full brief, folded. The verdict and the rows above are the summary; this is the
          whole thing for the owner who wants to read it end to end. */}
      <div>
        <button onClick={() => setShowFull((s) => !s)} className="inline-flex items-center gap-1 text-[12px] text-primary hover:underline">
          {showFull ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showFull ? "Hide the full brief" : "Read the full brief"}
        </button>
        {showFull && (
          <div className="mt-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2">
            <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">{brief.fullText}</p>
          </div>
        )}
      </div>

      {/* Yes is a button. So is the thing that would flip the answer, and so is leaving it. */}
      <div className="flex items-center gap-2 flex-wrap pt-1">
        <Button size="sm" className="h-7 text-xs" disabled={busy || parked} onClick={() => onAsk(goPrompt)}>
          <Sparkles className="w-3 h-3 mr-1.5" /> Go ahead, build the plan
        </Button>
        {checkPrompt && (
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || parked} onClick={() => onAsk(checkPrompt)}>
            <Search className="w-3 h-3 mr-1.5" /> Check what would change it
          </Button>
        )}
        {brief.moveId != null && (
          <button
            disabled={park.isPending || parked}
            onClick={() => park.mutate({ moveId: brief.moveId!, done: true })}
            className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <Archive className="w-3 h-3" /> {parked ? "Parked" : park.isPending ? "Parking…" : "Park it"}
          </button>
        )}
        <span className="ml-auto text-[11px] text-muted-foreground">Every step and its sources are in the panel on the right</span>
      </div>
    </div>
  );
}
