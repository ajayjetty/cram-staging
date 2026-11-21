// The in-app Daily Briefing card, the morning digest from Jett (goals spec, Feature C;
// structure per "Next Phase - Planning Phase/daily-briefing.html", In-app view).
//
// Renders a BriefingPayload, the DETERMINISTIC digest the server assembles
// (server/briefing.ts) and stores on the feed row as `metadata.kind === "daily_briefing"`.
// This component decides nothing and fetches nothing: it is a pure rendering of the
// payload, so the feed (PR 2 mounts it there), the email, and the manual button can never
// disagree about what happened. It makes no page assumptions and renders standalone.

import { MORNING_ASK } from "@shared/knowledge";
import { useLocation } from "wouter";
import { ChevronRight } from "lucide-react";
import { CREW, crewByAgentType, type CrewMember } from "@shared/crew";
import { CrewAvatar } from "@/components/CrewAvatar";
// Type-only import from the server module, the repo's established pattern for sharing
// server-defined shapes with the client (see micrositeFields.tsx, ClipEditor.tsx).
import type { BriefingPayload } from "../../../server/briefing";

const JETT: CrewMember = CREW.find((m) => m.id === "jett") ?? CREW[0];

/** The crew member who signs this agentType, Jett fronts anything unattributed. */
const memberFor = (agentType: string): CrewMember => crewByAgentType(agentType) ?? JETT;

function SectionLabel({ children, badge }: { children: React.ReactNode; badge?: number }) {
  return (
    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
      {children}
      {badge !== undefined && badge > 0 && (
        <span className="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-bold normal-case">
          {badge}
        </span>
      )}
    </div>
  );
}

function Row({ agentType, children, action }: { agentType: string; children: React.ReactNode; action?: React.ReactNode }) {
  const member = memberFor(agentType);
  return (
    <div className="flex items-start gap-2.5 py-2 border-t border-border/60 first:border-t-0">
      <CrewAvatar member={member} size={28} />
      <div className="flex-1 min-w-0 text-sm leading-snug">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export default function DailyBriefing({
  payload,
  generatedAt,
  onRun,
  runningTaskId,
}: {
  payload: BriefingPayload;
  /** When the briefing was posted (the feed row's createdAt); falls back to dateISO. */
  generatedAt?: string | number | Date;
  /**
   * Press "Do it" on a task. Passed IN rather than called from here, because this
   * component is a pure rendering of the payload and has to stay that way, the feed,
   * the email and the manual button can never be allowed to disagree about the facts.
   * Without a handler the list still renders; it just has no buttons.
   */
  onRun?: (taskId: number) => void;
  /** The task currently running, so its button can say so. */
  runningTaskId?: number | null;
}) {
  const [, navigate] = useLocation();
  const when = generatedAt ? new Date(generatedAt) : new Date(`${payload.dateISO}T08:00:00`);
  const dateLabel = isNaN(when.getTime())
    ? payload.dateISO
    : when.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

  const week = payload.week ?? {};
  const stats: Array<{ n: string; l: string }> = [];
  if (week.newCustomers !== undefined) stats.push({ n: String(week.newCustomers), l: "New contacts" });
  if (week.callsHandled !== undefined) stats.push({ n: String(week.callsHandled), l: "Calls handled" });
  if (week.rating != null) stats.push({ n: `${week.rating}★`, l: "Avg rating" });
  if (week.promosSent !== undefined) stats.push({ n: String(week.promosSent), l: "Campaigns" });

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      {/* Header, Jett fronts the briefing, per the mockup. */}
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border/60 bg-gradient-to-b from-primary/10 to-transparent">
        <CrewAvatar member={JETT} size={40} />
        <div className="min-w-0">
          <h2 className="font-semibold text-[15px] leading-tight">Your morning briefing</h2>
          <div className="text-xs text-muted-foreground mt-0.5">from Jett · your Account Manager</div>
        </div>
        <div className="ml-auto text-right text-[11px] text-muted-foreground/70 leading-snug shrink-0">{dateLabel}</div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* The opener, the one warm line; every fact below it is deterministic. */}
        <p className="text-sm leading-relaxed">{payload.opener}</p>

        <div>
          <SectionLabel>
            {payload.since.length
              ? `Since yesterday · your crew did ${payload.since.length} thing${payload.since.length === 1 ? "" : "s"}`
              : "Since yesterday"}
          </SectionLabel>
          {payload.since.length ? (
            payload.since.map((s, i) => (
              <Row key={i} agentType={s.agentType}>
                <span>
                  <b className="font-semibold">{memberFor(s.agentType).name}</b> {s.line}
                </span>
                {s.outcome && (
                  <div className="text-xs mt-0.5 text-emerald-600 dark:text-emerald-400 font-medium">{s.outcome}</div>
                )}
              </Row>
            ))
          ) : (
            <div className="py-2 text-sm text-muted-foreground">Quiet day, nothing new since yesterday.</div>
          )}
        </div>

        {payload.needsYes.length > 0 && (
          <div>
            <SectionLabel badge={payload.needsYes.length}>Needs your yes</SectionLabel>
            {payload.needsYes.map((n, i) => (
              <Row
                key={i}
                agentType="system"
                action={
                  <button
                    type="button"
                    onClick={() => navigate(n.link)}
                    className="text-xs font-semibold rounded-lg px-2.5 py-1 border border-border hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    Review
                  </button>
                }
              >
                {n.label}
              </Row>
            ))}
          </div>
        )}

        <div>
          <SectionLabel>Today's plan</SectionLabel>
          {payload.today.length ? (
            payload.today.map((t, i) => (
              <Row key={i} agentType={t.agentType}>
                <span>
                  <b className="font-semibold">{memberFor(t.agentType).name}</b> {t.line}
                </span>
              </Row>
            ))
          ) : (
            <div className="py-2 text-sm text-muted-foreground">Nothing on the calendar today.</div>
          )}
        </div>

        {(payload.yourList ?? []).length > 0 && (
          <div>
            <SectionLabel badge={(payload.yourList ?? []).length}>Your list</SectionLabel>
            {(payload.yourList ?? []).map((t) => (
              <Row
                key={t.taskId}
                agentType="system"
                action={
                  onRun && (
                    <button
                      type="button"
                      disabled={runningTaskId === t.taskId}
                      onClick={() => onRun(t.taskId)}
                      className="text-xs font-semibold rounded-lg px-2.5 py-1 border border-border hover:border-primary/50 hover:text-primary transition-colors disabled:opacity-50"
                    >
                      {runningTaskId === t.taskId ? "Working…" : "Do it"}
                    </button>
                  )
                }
              >
                <span className="font-semibold">{t.title}</span>
                <div className={`text-[11.5px] mt-0.5 ${
                  t.level === "urgent" ? "text-red-600 dark:text-red-400"
                  : t.level === "soon" ? "text-amber-600 dark:text-amber-400"
                  : "text-muted-foreground"}`}>
                  {t.reason}{t.captured ? " · you mentioned this" : ""}
                </div>
              </Row>
            ))}
          </div>
        )}

        {stats.length > 0 && (
          <div>
            <SectionLabel>Your week so far</SectionLabel>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {stats.map((s) => (
                <div key={s.l} className="rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5">
                  <div className="text-lg font-bold tabular-nums leading-none">{s.n}</div>
                  <div className="text-[10.5px] text-muted-foreground mt-1">{s.l}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* The one question at the end of the morning brief (the owner's knowledge feed, 10-22). */}
      <div className="px-4 pb-3 text-sm"><span className="font-semibold">{MORNING_ASK}</span> <span className="text-muted-foreground">Tell me in the chat and it goes in your knowledge.</span></div>

      <div className="flex items-center gap-2 px-4 py-3 border-t border-border/60 bg-muted/30">
        <button
          type="button"
          onClick={() => navigate("/activity")}
          className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline"
        >
          Open full activity <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <span className="ml-auto text-[11px] text-muted-foreground/70">Arrives each morning at 8:00</span>
      </div>
    </div>
  );
}
