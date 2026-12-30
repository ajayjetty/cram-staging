/**
 * THE RIGHT PANEL AS THE WORKSPACE OF THIS CHAT (the owner's priority, 10-21, #87 and M18; asked for many times): always open
 * beside the chat on a desk's width, it says the state of everything done in this chat, top to bottom:
 *   1. NOW            what is happening this moment, in plain words, with its clock: only this chat's work.
 *   2. DONE           each record this chat made or changed, newest first, one line each, opened on a tap; a held one with its
 *                     yes and no.
 *   3. NEXT           two to four next steps Claude chose for what is on file now, each sending its sentence.
 *   4. WHILE YOU WAIT what he can do with the work still running once it lands, in Claude's words.
 * Every line from stored, typed state or the turn's own steps; never a tool's name, an id or a code word (rule 9), no em dash.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { skipToken } from "@tanstack/react-query";
import type { PanelContent } from "./Panel";
import { useInFlight } from "./inflight";
import type { ReadsView } from "./reportReads";
import { nowLines, type RunningWork } from "./workspaceLines";
import { actionButton, btn, DocChip } from "@/lib/looks";
export type { RunningWork } from "./workspaceLines";

/** One beat a second while something runs, so every clock in the panel goes on. */
function useBeat(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** 1. NOW: this chat's work this moment, or that nothing is running in it. */
export function NowPart({ thread, reads, work, workAt, current: currentDeal, onOpenDeal }: {
  /** The chat on screen: its number, or "new" for a conversation being started (L110: the panel said nothing ran while its first answer was written). */
  thread: number | "new" | null; reads: ReadsView | null | undefined; work: readonly RunningWork[]; workAt: number;
  /** The deal this chat worked on last (server/workspace.ts current), shown live under the running lines (spec B3). */
  current?: number; onOpenDeal?: (id: number) => void;
}) {
  const fly = useInFlight();
  // The answer being written belongs to this chat only when it was asked here (inflight.ts pendingThread).
  const ownTurn = fly.busy && !!fly.working && !fly.working.done && thread != null && fly.pendingThread === thread;
  const progress = trpc.dashboard.getRunProgress.useQuery({ runId: fly.working?.runId ?? "" }, {
    enabled: ownTurn, refetchInterval: 1000, refetchIntervalInBackground: false, refetchOnWindowFocus: false,
  });
  const steps = (progress.data?.steps ?? []) as Array<{ label: string; status: string }>;
  const current = [...steps].reverse().find((s) => s.status === "running") ?? steps[steps.length - 1];
  // THE CLOCK STOPS WHEN THE ANSWER IS IN (#97, the owner 10-22): the server marks the turn done when its reply is written, which
  // is on screen before the request itself returns (the turn's last work after the reply); the line goes then.
  const answering = ownTurn && !(progress.data as { done?: boolean } | undefined)?.done;
  const turn = answering ? { since: fly.working!.since, step: current?.label ?? null } : null;
  const numbered = typeof thread === "number" ? thread : null;
  const lines0 = nowLines({ thread: numbered, turn, reads, work, workAt, now: Date.now() });
  const now = useBeat(lines0.length > 0);
  const lines = nowLines({ thread: numbered, turn, reads, work, workAt, now });
  // AN EMPTY SLOT IS HIDDEN (screen-rules M4, the owner 11-04: "Nothing is running in this chat" was filler).
  if (!lines.length && currentDeal == null) return null;
  return (
    <section aria-label="Now" className="mb-5">
      <div className="text-[11px] font-medium uppercase tracking-wide opacity-75">Now</div>
      {lines.length ? (
        <ul className="mt-1.5 space-y-1">
          {lines.map((l) => (
            <li key={l.key} className="flex items-start gap-2 text-[13px] leading-snug">
              <span className="mt-[6px] h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-500" aria-hidden="true" />
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        null
      )}
      {currentDeal != null ? <CurrentDeal deal={currentDeal} onOpenDeal={onOpenDeal} /> : null}
    </section>
  );
}

type QuickRows = Array<{ name: string; meta?: string; right?: string; heading?: boolean; deal?: number; open?: string; act?: { label: string; say: string } }>;

/** Rows read by code from his records (server/quickQuestions.ts), each opening its deal or its own address; headings as small caps. */
function RecordRows({ rows, onOpenDeal, onAsk }: { rows: QuickRows; onOpenDeal?: (id: number) => void; /** A date-driven row's action: its sentence into the chat, held there for his yes. */ onAsk?: (say: string) => void }) {
  return (
    <ul className="divide-y divide-[var(--shell-line)]">
      {rows.map((r, i) => r.heading ? (
        <li key={`${r.name}-${i}`} className="pb-1 pt-3 text-[11px] font-medium opacity-75 first:pt-0">{r.name}</li>
      ) : (
        <li key={`${r.name}-${i}`}>
          <button
            className="flex w-full items-baseline justify-between gap-3 py-1.5 text-left disabled:cursor-default"
            disabled={!r.open && r.deal == null}
            onClick={() => (r.open ? window.open(r.open, "_blank", "noopener") : r.deal != null ? onOpenDeal?.(r.deal) : undefined)}
          >
            <span className="min-w-0">
              <span className="block text-[13px] leading-snug">{r.name}</span>
              {r.meta ? <span className="mt-0.5 block text-[12px] opacity-75">{r.meta}</span> : null}
            </span>
            {r.right ? <span className="shrink-0 text-[12px] tabular-nums opacity-70">{r.right}</span> : null}
          </button>
          {r.act && onAsk ? <button onClick={() => onAsk(r.act!.say)} className={`mb-1.5 ${btn("secondary").className}`}>{r.act.label}</button> : null}
        </li>
      ))}
    </ul>
  );
}

/** NOW, THE DEAL LIVE (spec B3): its stage, next step and latest round's terms, read by code (no model call); asked again on a change. */
function CurrentDeal({ deal, onOpenDeal }: { deal: number; onOpenDeal?: (id: number) => void }) {
  const a = trpc.dashboard.quickAnswer.useQuery({ id: "now_deal", subject: deal }, { refetchInterval: 20000, refetchOnWindowFocus: true });
  if (!a.data) return null;
  return <div className="mt-2 rounded-lg border border-[var(--shell-line)] px-3 py-2"><RecordRows rows={a.data.rows} onOpenDeal={onOpenDeal} /></div>;
}

/**
 * THE USAGE METER (spec A6), at the top of the panel: this account's spend this period against its budget, figures first. Read from
 * our own usage rows; no model call. Nothing shown when it cannot be read.
 */
export function UsageMeter() {
  const m = trpc.dashboard.usageMeter.useQuery(undefined, { refetchInterval: 60000, refetchOnWindowFocus: true });
  if (!m.data) return null;
  const { spentUsd, capUsd, period } = m.data;
  const pct = capUsd > 0 ? Math.min(100, Math.round((spentUsd / capUsd) * 100)) : 0;
  const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <section aria-label="Usage" className="mb-4">
      <div className="flex items-baseline justify-between text-[12px]">
        <span><span className="font-medium tabular-nums">{usd(spentUsd)}</span><span className="opacity-75"> of {usd(capUsd)} used {period === "day" ? "today" : "this month"}</span></span>
        <span className="tabular-nums opacity-75">{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--shell-line)]">
        <div className="h-full rounded-full bg-[#C96442] dark:bg-[#E08A6A]" style={{ width: `${pct}%` }} />
      </div>
    </section>
  );
}

/** AT MOST THREE ROWS OF EACH ALERT IN THE PANEL (the owner 11-05), the rest behind "See all (N)". */
const ALERT_ROWS = 3;
/** The Needs you rows by their heading, in order. Pure. */
function alertGroups(rows: QuickRows): Array<{ heading: string; rows: QuickRows }> {
  const out: Array<{ heading: string; rows: QuickRows }> = [];
  for (const r of rows) { if (r.heading) out.push({ heading: r.name, rows: [] }); else if (out.length) out[out.length - 1].rows.push(r); else out.push({ heading: "Needs you", rows: [r] }); }
  return out.filter((g) => g.rows.length);
}

/** COMING UP (spec A3, B3): tours, follow-ups and offers expiring, today through six days on, read by code; each row opens its page. */
export function ComingUpPart({ onOpenDeal, onAsk, onOpenPanel }: { onOpenDeal: (id: number) => void; onAsk: (say: string) => void; onOpenPanel: (c: PanelContent) => void }) {
  const a = trpc.dashboard.quickAnswer.useQuery({ id: "coming_up" }, { refetchInterval: 60000, refetchOnWindowFocus: true });
  // NEEDS YOU (v6 date-driven): each dated row with the one action that moves it on; the action goes into the chat, held for his yes.
  const due = trpc.dashboard.quickAnswer.useQuery({ id: "needs_you" }, { refetchInterval: 60000, refetchOnWindowFocus: true });
  // Only what is there: a part with nothing on file is not shown, and with nothing at all the slot is hidden (screen-rules M4).
  const rows = a.data?.rows ?? [];
  const dueRows = due.data?.rows ?? [];
  if (a.isError && due.isError) return <Part title="Coming up"><p className="text-[13px] opacity-75">Coming up could not be read just now.</p></Part>;
  const has = (x: QuickRows) => x.some((r) => !r.heading);
  if (!has(rows) && !has(dueRows)) return null;
  return (
    <Part title="Coming up">
      {has(dueRows) ? <><div className="pb-1 text-[11px] font-medium opacity-75">Needs you</div>{alertGroups(dueRows).map((g) => (
        <div key={g.heading} className="mb-2">
          <RecordRows rows={[{ name: g.heading, heading: true }, ...g.rows.slice(0, ALERT_ROWS)]} onOpenDeal={onOpenDeal} onAsk={onAsk} />
          {g.rows.length > ALERT_ROWS ? <button className="mt-0.5 text-[12px] underline underline-offset-2 opacity-75 hover:opacity-100"
            onClick={() => onOpenPanel({ title: g.heading, kind: "list", rows: g.rows.map((r) => ({ name: r.name, ...(r.meta ? { meta: r.meta } : {}), ...(r.right ? { right: r.right } : {}) })) })}>See all ({g.rows.length})</button> : null}
        </div>
      ))}</> : null}
      {has(rows) ? <RecordRows rows={rows} onOpenDeal={onOpenDeal} /> : null}
    </Part>
  );
}

/** The workspace of this chat as the server reads it (server/workspace.ts), asked again every few seconds while work runs. */
export function useChatWorkspace(thread: number | null, running: boolean) {
  // A new chat (no number yet) asks for nothing, so chat 0's state is never shown on it (L117).
  // While skipped, automatic refetches stay off too: an imperative refetch of a skipToken query rejects with
  // Missing queryFn and the global error subscriber logs it (issue #10). The first argument keeps the exact
  // ternary that scripts/check-links-ids.ts greps for.
  const ready = thread != null;
  return trpc.dashboard.chatWorkspace.useQuery(thread != null ? { thread } : skipToken, {
    refetchOnWindowFocus: ready,
    refetchInterval: ready ? (running ? 4000 : 20000) : false,
    // Another chat's state is never shown while this one's loads.
    placeholderData: (prev, prevQuery) => ((prevQuery?.queryKey?.[1] as { input?: { thread?: number } } | undefined)?.input?.thread === thread ? prev : undefined),
  });
}
type Workspace = NonNullable<ReturnType<typeof useChatWorkspace>["data"]>;

/**
 * 4. WHILE YOU WAIT: while work this chat started still runs, what he can do with what it brings once it lands, in Claude's words
 * from the answer that started it. Shown only while that work runs; nothing of how the work is done.
 */
export function WaitPart({ ws, running }: { ws: Workspace | undefined; running: boolean }) {
  const ahead = ws?.ahead ?? [];
  if (!running || !ahead.length) return null;
  return (
    <Part title="While you wait">
      <ul className="space-y-1">
        {ahead.map((a) => <li key={a} className="text-[13px] leading-snug">{a}</li>)}
      </ul>
    </Part>
  );
}

/** A part's heading. */
function Part({ title, children }: { title: string; children: React.ReactNode }) {
  // Each section folds and unfolds on its own header (the owner 11-05).
  const [open, setOpen] = useState(true);
  return (
    <section aria-label={title} className="mb-5">
      <button className="text-[11px] font-medium uppercase tracking-wide opacity-75 hover:opacity-80" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{title} {open ? "▾" : "▸"}</button>
      {open ? <div className="mt-1.5">{children}</div> : null}
    </section>
  );
}

/**
 * 2. DONE IN THIS CHAT (1gb, the owner's agreed rule): one short line by code of what this chat did, grouped by record ("Drafted the
 * letter of intent, held an email to the tenant"), collapsed. Opened, each record once: what has its own address (a document, a website, a page) opens there, a deal opens in
 * the deal panel; no field lists. One that waits for his yes carries its Yes and No right there, and is shown open (it needs him).
 */
export function DonePart({ ws, onOpenDeal, onOpenPanel, onAnswered, documentsOnly = false }: {
  ws: Workspace | undefined; onOpenDeal: (id: number) => void; onOpenPanel: (c: PanelContent) => void; onAnswered: () => void;
  /**
   * THE DOCUMENTS ALONE, ABOVE WHAT IS OPEN (the plan 11-02, step 10: the letters' Open buttons went when the answer finished and the
   * deal opened on the right): what this chat made or changed that opens as a document, kept reachable whatever is open.
   */
  documentsOnly?: boolean;
}) {
  const answerChange = trpc.mobile.answerHeld.useMutation();
  const approve = trpc.tasks.approve.useMutation();
  const reject = trpc.tasks.reject.useMutation();
  // A message held on the one send path: its yes and no are the sent log's, the same row and action Today uses (Today.tsx sendHeld).
  const sendHeld = trpc.sent.approve.useMutation();
  const skipHeld = trpc.sent.skip.useMutation();
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const answer = async (d: Workspace["done"][number], yes: boolean) => {
    if (!d.held) return;
    setBusy(d.key);
    try {
      if (d.held.kind === "send") {
        if (yes) { const r = await sendHeld.mutateAsync({ id: d.held.id }); toast.message(r.note); }
        else { await skipHeld.mutateAsync({ id: d.held.id }); toast.message("Left as it was. Nothing was sent."); }
      } else if (d.held.kind === "change") {
        const r = await answerChange.mutateAsync({ id: d.held.id, answer: yes ? "yes" : "no" });
        toast.message(r.text.split("\n")[0]);
      } else if (yes) {
        const r = await approve.mutateAsync({ taskId: d.held.id }) as { success?: boolean; text?: string } | undefined;
        toast.message(r?.text?.split("\n")[0] || (r?.success ? "Done." : "That did not go through."));
      } else {
        await reject.mutateAsync({ taskId: d.held.id });
        toast.message("Left as it was. Nothing was sent.");
      }
      onAnswered();
    } catch (e) {
      toast.error((e as Error)?.message || "That did not go through.");
    } finally {
      setBusy(null);
    }
  };
  const all = ws?.done ?? [];
  if (documentsOnly) {
    // THE FILES SLOT (screen-rules 1 and 4): every file this chat made, in one spot: its name, its type, then Open and Download, the
    // same two buttons in the same order. A website or a page has no file: Open only, saying live or draft.
    const files = all.filter((d) => d.open);
    if (!files.length) return null;
    // EACH FILE NAMED, WITH ITS LAST TIME (screen-rules N3): one row per document (the server folds its earlier drafts behind it).
    const nameOf = (d: (typeof files)[number]) => d.did ? `${d.did.what.charAt(0).toUpperCase()}${d.did.what.slice(1)}${d.did.name ? `: ${d.did.name}` : ""}` : d.line;
    const timeOf = (at: number) => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return (
      <Part title="Files">
        <ul className="divide-y divide-[var(--shell-line)]">
          {files.map((d) => (
            <li key={d.key} className="flex items-center gap-2.5 py-2">
              {d.open!.look ? <DocChip look={d.open!.look} size={28} /> : null}
              <div className="min-w-0 flex-1">
                <div className="text-[13px] leading-snug">{nameOf(d)}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] opacity-75">
                  {d.open!.file ? <span className="font-medium">{d.open!.file.type}</span> : null}
                  <span>{timeOf(d.at)}</span>
                </div>
                {d.earlier?.length ? <EarlierVersions earlier={d.earlier} timeOf={timeOf} /> : null}
              </div>
              <a href={d.open!.url} target="_blank" rel="noreferrer" className={`shrink-0 ${btn("secondary").className}`}>{d.open!.state === "live" ? "Open live" : d.open!.state === "draft" ? "Open draft" : "Open"}</a>
              {d.open!.file ? <a href={d.open!.file.download} className={`shrink-0 ${btn("secondary").className}`}>Download</a> : null}
            </li>
          ))}
        </ul>
      </Part>
    );
  }
  if (!all.length) return null;
  // THE JOB, AS NUMBERED STEPS (screen-rules 2, the owner 11-04): what this chat did, oldest first, each done; what waits for his yes is
  // the step he is on, with its Yes and No; the next step is named last (its button is the chat's next card, one place).
  const steps = [...all].sort((a, b) => a.at - b.at);
  const next = ws?.next?.[0]?.label;
  void open; void setOpen;
  return (
    <Part title="This job">
      <ol className="space-y-1.5">
        {steps.map((d, i) => (
          <li key={d.key} className="flex items-start gap-2.5">
            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${d.held ? "bg-[#C96442] text-white dark:bg-[#E08A6A]" : "border border-[var(--shell-line-strong)] opacity-75"}`}>{d.held ? i + 1 : "✓"}</span>
            <div className="min-w-0 flex-1">
              <button className="block w-full text-left disabled:cursor-default" disabled={d.deal == null} onClick={() => (d.deal != null ? onOpenDeal(d.deal) : undefined)}>
                <div className={`text-[13px] leading-snug ${d.held ? "font-medium" : ""}`}>{d.line}</div>
                {d.meta ? <div className="mt-0.5 text-[12px] opacity-75">{d.meta}</div> : null}
              </button>
              {d.held ? (
                <div className="mt-1.5 flex gap-2">
                  <button disabled={busy === d.key} onClick={() => void answer(d, true)} className={btn("primary").className} style={btn("primary").style}>Yes</button>
                  <button disabled={busy === d.key} onClick={() => void answer(d, false)} className={btn("secondary").className}>No</button>
                </div>
              ) : null}
            </div>
          </li>
        ))}
        {next ? (
          <li className="flex items-start gap-2.5 opacity-75">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--shell-line-strong)] text-[11px]">{steps.length + 1}</span>
            <div className="text-[13px] leading-snug">Next: {next}</div>
          </li>
        ) : null}
      </ol>
    </Part>
  );
}

/** A document's earlier drafts, folded (screen-rules N3): a count to open; opened, each by its time with its Open. */
function EarlierVersions({ earlier, timeOf }: { earlier: Array<{ at: number; url: string }>; timeOf: (at: number) => string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-[11.5px] opacity-75 hover:opacity-100">
        {earlier.length} earlier {earlier.length === 1 ? "version" : "versions"}
      </button>
      {open ? (
        <ul className="mt-1 space-y-0.5">
          {earlier.map((e) => (
            <li key={e.url + e.at} className="text-[11.5px]"><a href={e.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{timeOf(e.at)}</a></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
