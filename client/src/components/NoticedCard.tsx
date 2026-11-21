// "Here's what I noticed", the crew opening the conversation instead of waiting for it.
//
// An owner shouldn't have to know the right question to ask. The crew can already read the
// account, so it should say what it found and offer to act, in the owner's own numbers:
//
//   "2 reviews of 3★ or below have no reply from you."   [Draft the replies]
//
// Everything here is computed from real rows (server/observations.ts), nothing is
// inferred by a model, so it can state a specific fact without risking telling someone
// to fix a problem they don't have.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { AlertTriangle, Sparkles, ChevronDown, ChevronUp, Check } from "lucide-react";

type Observation = {
  key: string;
  severity: "urgent" | "opportunity" | "housekeeping";
  noticed: string;
  soWhat: string;
  fixPrompt: string;
  fixLabel: string;
};

const TONE: Record<Observation["severity"], { dot: string; label: string }> = {
  urgent: { dot: "bg-red-500", label: "Needs you" },
  opportunity: { dot: "bg-amber-400", label: "Worth doing" },
  housekeeping: { dot: "bg-muted-foreground/50", label: "Tidy up" },
};

export default function NoticedCard({
  onAct,
  busy,
}: {
  /** Sends the fix straight back through the orchestrator, same path as typing it. */
  onAct: (prompt: string) => void;
  busy: boolean;
}) {
  const obs = trpc.dashboard.observations.useQuery(undefined, { refetchOnWindowFocus: true });
  const [expanded, setExpanded] = useState(false);
  // Dismissed for this session only. A gap that's still real tomorrow is still worth
  // raising tomorrow, persisting a dismissal would quietly hide a genuine problem.
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [acted, setActed] = useState<string[]>([]);

  // parse-only: observation keys dismissed
  const items = (obs.data ?? []).filter((o: Observation) => !dismissed.includes(o.key));
  if (obs.isLoading || !items.length) return null;

  // Three at a glance. A wall of everything wrong with your business is not a briefing,
  // it's a demoralising audit, the rest are one click away.
  const shown = expanded ? items : items.slice(0, 3);
  const hidden = items.length - shown.length;

  return (
    <div className="rounded-xl border border-border bg-card/60 p-3.5">
      <div className="flex items-center gap-2 mb-2.5">
        <Sparkles className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-semibold">Here's what I noticed</h3>
        <span className="text-[11px] text-muted-foreground">
          {items.length === 1 ? "1 thing" : `${items.length} things`}
        </span>
      </div>

      <div className="space-y-1.5">
        {shown.map((o: Observation) => {
          // parse-only: observation keys acted on
          const done = acted.includes(o.key);
          return (
            <div key={o.key} className="rounded-lg border border-border/60 bg-background/40 px-3 py-2.5">
              <div className="flex items-start gap-2.5">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${TONE[o.severity].dot}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">{o.noticed}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{o.soWhat}</p>
                  <div className="flex items-center gap-2 mt-2">
                    {done ? (
                      <span className="text-[11px] text-emerald-400 inline-flex items-center gap-1">
                        <Check className="w-3 h-3" /> On it, see the reply above
                      </span>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          className="h-7 text-xs"
                          disabled={busy}
                          onClick={() => { setActed((a) => [...a, o.key]); onAct(o.fixPrompt); }}
                        >
                          {o.fixLabel}
                        </Button>
                        <button
                          className="text-[11px] text-muted-foreground hover:text-foreground"
                          onClick={() => setDismissed((d) => [...d, o.key])}
                        >
                          Not now
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {o.severity === "urgent" && <AlertTriangle className="w-3.5 h-3.5 text-red-400/80 shrink-0" />}
              </div>
            </div>
          );
        })}
      </div>

      {(hidden > 0 || expanded) && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          {expanded ? <><ChevronUp className="w-3 h-3" /> Show less</> : <><ChevronDown className="w-3 h-3" /> {hidden} more</>}
        </button>
      )}
    </div>
  );
}
