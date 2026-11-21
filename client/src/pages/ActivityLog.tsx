import DashboardLayout from "@/components/DashboardLayout";
import { CrewAvatar } from "@/components/CrewAvatar";
import { CREW, crewByAgentType, type CrewMember } from "@shared/crew";
import { trpc } from "@/lib/trpc";
import { prefetchFeedLink } from "@/lib/feedNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocation } from "wouter";
import { useMemo, useState } from "react";
import { ArrowUpRight, Loader2, Send, Target } from "lucide-react";
import { toast } from "sonner";

/**
 * The Activity Log, everything the crew did, who did it, when, and for which goal.
 * Data source: dashboard.activity (dashboardFeed minus the owner's own messages).
 * Mockup: "Next Phase - Planning Phase/new-assistant-ui-and-proposed-answer-format.html",
 * the Activity Log tab.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

type RangeKey = "this_week" | "last_week" | "last_30";

const RANGES: Array<{ key: RangeKey; label: string }> = [
  { key: "this_week", label: "This week" },
  { key: "last_week", label: "Last week" },
  { key: "last_30", label: "Last 30 days" },
];

/** Monday 00:00 local, the week as an owner reads a calendar, not a rolling 7 days. */
function startOfWeek(now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  d.setDate(d.getDate() - dow);
  return d;
}

function rangeBounds(key: RangeKey, now = new Date()): { from: Date; to?: Date } {
  const weekStart = startOfWeek(now);
  if (key === "this_week") return { from: weekStart };
  if (key === "last_week") return { from: new Date(weekStart.getTime() - 7 * DAY_MS), to: weekStart };
  return { from: new Date(now.getTime() - 30 * DAY_MS) };
}

type ActivityEntry = {
  id: number;
  agentType: string;
  content: string;
  createdAt: string | Date;
  missionId: number | null;
  metadata: unknown;
};

function entryTime(e: ActivityEntry): number {
  const t = new Date(e.createdAt).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** First line, markdown noise stripped, tight enough for a log row. */
function firstLine(content: string | null | undefined): string {
  if (!content) return "";
  const lines = content.split("\n").map((l) => l.replace(/[*_#`]/g, "").trim()).filter(Boolean); // parse-only: markdown syntax
  let line = lines[0] ?? "";
  // A first line ending in a colon is a header into a list ("Scoring against:").
  // Alone it reads as a truncation; carry the first item so the row says something.
  if (/:$/.test(line) && lines[1]) { // parse-only: trailing colon
    line = `${line} ${lines[1].replace(/^[-–•]\s*/, "")}${lines.length > 2 ? " …" : ""}`; // parse-only: list bullet
  }
  return line.length > 140 ? line.slice(0, 137) + "…" : line;
}

/** Today / Yesterday / "Friday, Aug 21", the day header for a group. */
function dayLabel(t: number, now = new Date()): string {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= startOfToday) return "Today";
  if (t >= startOfToday - DAY_MS) return "Yesterday";
  return new Date(t).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

function timeLabel(t: number): string {
  return new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** Neutral disc for an agentType no crew member signs (e.g. "user"-adjacent oddities). */
function NeutralAvatar({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 select-none items-center justify-center rounded-full bg-muted"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
    </span>
  );
}

function EntryRow({
  entry,
  goalTitle,
  onOpen,
}: {
  entry: ActivityEntry;
  goalTitle?: string;
  onOpen: (entry: ActivityEntry) => void;
}) {
  const member = crewByAgentType(entry.agentType);
  const t = entryTime(entry);
  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      className="group flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-muted/40"
    >
      {member ? <CrewAvatar member={member} size={32} /> : <NeutralAvatar size={32} />}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground/90 leading-snug">
          {member && <span className="font-semibold text-foreground">{member.name} </span>}
          <span>{firstLine(entry.content)}</span>
        </p>
        {goalTitle && (
          <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground">
            <Target className="h-3 w-3" /> Goal: {goalTitle}
          </span>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-1 pt-0.5 text-xs text-muted-foreground">
        {timeLabel(t)}
        <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
    </button>
  );
}

export default function ActivityLog() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [question, setQuestion] = useState("");
  const [memberId, setMemberId] = useState<string | null>(null); // null = All
  const [rangeKey, setRangeKey] = useState<RangeKey>("this_week");

  // The from/to pair only changes when the picked range does, a stable input keeps
  // React Query from refetching on every render just because `new Date()` moved.
  const bounds = useMemo(() => rangeBounds(rangeKey), [rangeKey]);
  const query = useMemo(
    () => ({ from: bounds.from.toISOString(), ...(bounds.to ? { to: bounds.to.toISOString() } : {}) }),
    [bounds],
  );

  // Fetched UNFILTERED by agent: one crew member signs several agentTypes (Maya =
  // marketer + social + paid_ads), so member filtering happens here, not in SQL.
  const activity = trpc.dashboard.activity.useQuery(query, { refetchInterval: 30000 });
  const goals = trpc.dashboard.listGoals.useQuery();

  const goalTitles = useMemo(() => {
    const map = new Map<number, string>();
    for (const g of goals.data?.goals ?? []) {
      if (g) map.set(g.id, g.title);
    }
    return map;
  }, [goals.data]);

  const entries = (activity.data?.entries ?? []) as ActivityEntry[];
  const member = memberId ? CREW.find((m) => m.id === memberId) : null;
  const visible = member ? entries.filter((e) => member.agentTypes.includes(e.agentType)) : entries; // parse-only: membership in a typed list, our own keys or ids

  // Summary over the WHOLE range (all members), in crew display names, the mockup's
  // "Your crew logged 14 updates this week, Maya 6, Theo 4…" line.
  const summary = useMemo(() => {
    if (!entries.length) return null;
    const byMember = new Map<string, number>();
    for (const e of entries) {
      const name = crewByAgentType(e.agentType)?.name ?? "Crew";
      byMember.set(name, (byMember.get(name) ?? 0) + 1);
    }
    const parts = Array.from(byMember.entries()).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`);
    const rangeWord = rangeKey === "this_week" ? "this week" : rangeKey === "last_week" ? "last week" : "in the last 30 days";
    return `Your crew logged ${entries.length} update${entries.length === 1 ? "" : "s"} ${rangeWord}, ${parts.join(", ")}.`;
  }, [entries, rangeKey]);

  // Day groups, newest day first; the server already returns entries newest-first.
  const groups = useMemo(() => {
    const out: Array<{ label: string; items: ActivityEntry[] }> = [];
    for (const e of visible) {
      const label = dayLabel(entryTime(e));
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(e);
      else out.push({ label, items: [e] });
    }
    return out;
  }, [visible]);

  // ANSWER HERE, don't hand off.
  //
  // Every question typed on this page navigated to the Assistant, so asking "what did my
  // agents do last week?" threw away the page the owner was reading to show the answer
  // somewhere else. Claude answers the activity question from the records like any other
  // turn, there is no reason to move the owner to collect it.
  //
  // Same `dashboard.chat` mutation as everywhere else: one build path, and the exchange is
  // still recorded in the Assistant, so opening the thread shows the full conversation.
  const [answer, setAnswer] = useState<{ q: string; text: string } | null>(null);
  const askChat = trpc.dashboard.chat.useMutation({
    onSuccess: (r: { reply?: string }, vars: { message: string }) =>
      setAnswer({ q: vars.message, text: r?.reply ?? "" }),
    onError: (e: { message: string }) => toast.error(e.message),
  });

  const ask = () => {
    const q = question.trim();
    if (!q || askChat.isPending) return;
    setAnswer(null);
    askChat.mutate({ message: q, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  };

  const openEntry = (entry: ActivityEntry) => {
    const link = (entry.metadata as { link?: unknown } | null)?.link;
    const to = typeof link === "string" && link ? link : `/assistant?focus=${entry.id}`;
    // Start the destination's fetch NOW rather than on mount, otherwise the page lands on
    // the tab and the row only appears once its query returns, which is the multi-second
    // pause a deep-link is supposed to avoid.
    prefetchFeedLink(utils, to);
    navigate(to);
  };

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-3xl px-2 py-6">
        <div className="mb-4">
          <h1 className="text-2xl font-bold text-foreground">Your crew's activity</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Everything they did, who did it, and what came of it.
          </p>
        </div>

        {/* Ask bar, plain language beats filters; hands off to the Assistant deep-link. */}
        <div className="mb-4 flex items-center gap-2">
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") ask(); }}
            placeholder="What did my agents do last week?"
            aria-label="Ask about your crew's activity"
          />
          <Button onClick={ask} disabled={!question.trim() || askChat.isPending} className="shrink-0 gap-1.5">
            {askChat.isPending
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : <Send className="h-3.5 w-3.5" />}
            Ask
          </Button>
        </div>

        {/* The answer, in place. Kept plain text on purpose: this is a reply to a question
            about the log, not a crew card with actions hanging off it. The link is the way
            through to the full thread for anyone who wants to keep talking. */}
        {(askChat.isPending || answer) && (
          <div className="mb-4 rounded-xl border border-border bg-card p-3">
            {answer && <p className="mb-1 text-[11px] text-muted-foreground">You asked: {answer.q}</p>}
            {askChat.isPending ? (
              <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the log...
              </p>
            ) : (
              <>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{answer!.text}</p>
                <button
                  type="button"
                  onClick={() => navigate("/assistant")}
                  className="mt-2 text-xs font-medium text-primary hover:underline"
                >
                  Continue in Assistant &rsaquo;
                </button>
              </>
            )}
          </div>
        )}

        {/* Member chips + range */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMemberId(null)}
            className={`rounded-full border px-3 py-1 text-sm transition-colors ${
              memberId === null
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            All
          </button>
          {CREW.map((m: CrewMember) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMemberId(memberId === m.id ? null : m.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm transition-colors ${
                memberId === m.id
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              <CrewAvatar member={m} size={16} /> {m.name}
            </button>
          ))}
          <select
            value={rangeKey}
            onChange={(e) => setRangeKey(e.target.value as RangeKey)}
            className="ml-auto rounded-full border border-border bg-card px-3 py-1 text-sm text-muted-foreground focus:outline-none"
            aria-label="Time range"
          >
            {RANGES.map((r) => (
              <option key={r.key} value={r.key}>{r.label}</option>
            ))}
          </select>
        </div>

        {summary && <p className="mb-4 text-sm text-muted-foreground">{summary}</p>}

        {activity.isLoading ? (
          <div className="space-y-3" aria-busy>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4">
                <div className="h-8 w-8 animate-pulse rounded-full bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">Nothing logged in this range.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <section key={g.label} className="rounded-2xl border border-border bg-card p-3">
                <h2 className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {g.label}
                </h2>
                <div className="divide-y divide-border/60">
                  {g.items.map((e) => (
                    <EntryRow key={e.id} entry={e} goalTitle={e.missionId != null ? goalTitles.get(e.missionId) : undefined} onOpen={openEntry} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
