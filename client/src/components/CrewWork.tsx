// "What each agent did", built from the plan steps a turn already carries.
//
// ⚠️ Steps do NOT carry an agent today, that is real server work (see the planning
// README, "agent tags on plan steps"). Until they do, the agent is inferred from the
// artifact's own route through `crewByPath`: a microsite link is Theo's because Theo owns
// /microsites in the roster. That is the same mapping the sidebar uses, so an attribution
// here can never disagree with the workroom the owner lands in.
//
// When a step produced nothing linkable there is nothing to infer from, and it is signed by
// Jett, who planned it, rather than guessing at a specialist.

import { crewByPath, crewByAgentType, CREW, type CrewMember } from "@shared/crew";
import { showsProse } from "@/lib/stepProse";
import { CrewAvatar } from "@/components/CrewAvatar";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

const JETT = CREW.find((m) => m.id === "jett");

export type WorkStep = {
  n: number;
  title: string;
  state: "running" | "now" | "owner" | "next";
  /** The crew member who owned this step, so the face is right even when there's no link. */
  agentType?: string | null;
  evidence?: string;
  artifacts?: Array<{ label: string; link?: string; cta?: string }>;
};

/** The crew member who owns the route this artifact points at. */
export function agentForLink(link?: string): CrewMember | undefined {
  if (!link) return undefined;
  return crewByPath(link.split("?")[0]);
}

/** Render **bold** spans inline; whitespace-pre-wrap on the container keeps the line breaks. */
export function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    const m = /^\*\*([^*]+)\*\*$/.exec(part);
    return m
      ? <strong key={i} className="font-semibold text-foreground/90">{m[1]}</strong>
      : <span key={i}>{part}</span>;
  });
}

const BADGE: Record<string, { text: string; cls: string }> = {
  now: { text: "Done", cls: "text-emerald-400 bg-emerald-500/10" },
  running: { text: "Working", cls: "text-sky-400 bg-sky-500/10" },
  owner: { text: "Needs you", cls: "text-amber-400 bg-amber-500/10" },
  next: { text: "Next", cls: "text-muted-foreground bg-muted" },
};

export type BriefSource = { name: string; found: string; status: "ok" | "empty" | "failed"; billed?: boolean };

const DOT: Record<string, string> = {
  ok: "bg-emerald-400",
  empty: "bg-muted-foreground",
  failed: "bg-amber-400",
};

export default function CrewWork({
  steps,
  sources,
  onOpen,
  onPrefetch,
}: {
  steps: WorkStep[];
  /** What was consulted before answering, the receipt behind the numbers. */
  sources?: BriefSource[];
  onOpen?: (link: string) => void;
  onPrefetch?: (link: string) => void;
}) {
  const rows = steps.filter((s) => (s.artifacts?.length ?? 0) > 0 || s.state !== "next");
  const checked = sources ?? [];
  if (!rows.length && !checked.length) return null;

  return (
    <div className="space-y-3">
      {/* WHAT I CHECKED, first. A panel that lists only what was MADE proves the crew was
          busy; the sources are what make the numbers in the reply believable. A source that
          found nothing or failed is listed too, silence would read as "not looked at". */}
      {!!checked.length && (
        <div className="pb-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
            What I checked
          </div>
          <div className="space-y-1.5">
            {checked.map((c, i) => (
              <div key={i} className="flex gap-2">
                <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${DOT[c.status] ?? DOT.empty}`} />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-snug">
                    {c.name}
                    {c.billed && <span className="ml-1.5 text-[10px] text-muted-foreground">· billed</span>}
                  </div>
                  <div className="text-[11px] text-muted-foreground leading-snug">{c.found}</div>
                </div>
              </div>
            ))}
          </div>
          {!!rows.length && <div className="mt-3 border-t border-border/60" />}
        </div>
      )}
      {rows.map((s) => {
        const first = s.artifacts?.[0];
        // Attribution from the move's OWN agent, falling back to the artifact route only when a
        // step carries no agent (older data), then to Jett. An analysis step with no link still
        // shows Theo.
        const who = crewByAgentType(s.agentType) ?? agentForLink(first?.link) ?? JETT;
        const badge = BADGE[s.state] ?? BADGE.next;
        // "Done" is a completed step (state "now"), not "a step that left a link". An analysis
        // step reports its whole result in the evidence and has nothing to open, it is still done.
        const produced = s.state === "now";
        return (
          <div key={s.n} data-crew-step={s.n} className="flex gap-2.5 scroll-mt-24">
            {who ? <CrewAvatar member={who} size={24} /> : <div className="w-6 h-6" />}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs">
                  <b className="font-semibold text-foreground">{who?.name ?? "Jett"}</b>
                  <span className="text-muted-foreground"> · {who?.role ?? "Account Manager"}</span>
                </span>
                <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 ${produced ? badge.cls : BADGE.next.cls}`}>
                  {produced ? badge.text : BADGE[s.state]?.text ?? "Next"}
                </span>
              </div>
              <div className="text-[13px] font-medium leading-snug mt-0.5">{s.title}</div>
              {/* One home per paragraph, see client/src/lib/stepProse.ts. The row itself
                  always stays, badge and all, so the panel still accounts for every step. */}
              {s.evidence && showsProse(s, "panel") && (
                <div className="text-[11px] text-emerald-400/80 mt-0.5">{s.evidence}</div>
              )}
              {s.artifacts?.map((a, i) => (
                <div key={i} className="mt-1.5 rounded-lg border border-border/60 bg-background/40 px-2.5 py-1.5">
                  {a.label && <p className="text-xs text-muted-foreground leading-snug whitespace-pre-wrap">{renderInline(a.label)}</p>}
                  {a.link && onOpen && (
                    <button
                      onMouseEnter={() => a.link && onPrefetch?.(a.link)}
                      onClick={() => a.link && onOpen(a.link)}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    >
                      {a.cta || "Open"} <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
