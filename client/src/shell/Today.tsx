/**
 * Today, on the web, in four tabs (New feature 1
 * Same server call the phone reads (`mobile.today`), same buttons, so a task done here and
 * one done on the phone are the same row.
 *
 *   Tasks             the open tasks, by priority then due date, each with who does it
 *   Reminders         "remind me ..." items: they stay until Done or Snooze
 *   Waiting for you   work held for the owner's yes, and changes waiting for their word
 *   Done              everything that finished, who finished it and when
 *   This week         what went out, by kind, and what came of it (New feature 22)
 */
import { ConfirmSendModal, type PendingConfirmation } from "@/components/ConfirmSendModal";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { opensAt, toReadShown, TO_READ_UNDER, type ToReadItem } from "./toRead";
import { NotRead } from "./NotRead";
import { MoreButton } from "./MoreButton";
import { moreCount } from "@shared/moreLine";
import { PART_NOT_READ, tabShows, type TodayPart } from "./todayParts";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { crewByAgentType } from "@shared/crew";
import { MORNING_ASK } from "@shared/knowledge";
import type { Activation } from "@shared/activation";

/** `held`: a step held for his yes. Its card says what goes and that it waits; no crew member's name is put in front of it. */
type Approval = { id: number; agentType: string | null; title: string; description: string; blast?: string | null; held?: boolean;
  /** What it needs before it can go (no address yet): said in Approve's place; absent from an older server. */
  needs?: string };
type TaskRow = {
  id: number; title: string; detail: string; priority: "high" | "medium" | "low";
  kind: "we_do" | "needs_you" | "manager_only"; kindLabel: string; due: string | null; overdue: boolean;
  dayOnly?: string;
  /** A due day said as a period, as the server says it ("June 2027, said Oct 28, to confirm"). */
  daySaid?: string;
  /** Done asks this first (a lead: signed or lost), and the answer is recorded. */
  doneAsks?: { question: string; choices: Array<{ key: string; label: string }> };
};
type ReminderRow = { id: number; title: string; detail: string; at: string | null; rang: boolean; dayOnly?: string; daySaid?: string };
type Held = { id: number; title: string; line: string; kind: string; at: string; /** Its record can no longer be found: no yes, only his no. */ gone?: boolean };
type DoneRow = { id: number; what: string; whoLabel: string; at: string; link: string | null };
type WeekKind = { key: string; label: string; done: number; lines: string[]; cameOf: string | null };
/** `held`: a step held for his yes with no approval card of its own; it reads the same plain way as a card. */
type HeldSend = { id: string; what: string; to: string; note: string; at: string; held?: boolean; /** What it needs before it can go: said in Approve's place. */ needs?: string };
type WaitingChat = { id: number; channel?: string; who: string; last: string; at: string };
type ToFill = { id: string; what: string; blanks: Array<{ name: string; wants: string | null }>; fillSay: string; at: string };
type TodayData = {
  business: { id: number; name: string };
  /** The next steps from his last reply (Improvement 46): each button sends its sentence. */
  next?: Array<{ label: string; say: string; why: string }>;
  /** One thing he has not tried, a new one each day (Improvement 112). */
  tip?: { flow: string; say: string } | null;
  /** Getting started (New feature 88): connect first, then three quick wins. Null once all are done. */
  activation?: Activation | null;
  briefing: { content: string; createdAt: string; open?: { label: string; url: string }; ask?: string } | null;
  approvals: Approval[];
  pending: { count: number; topPick: { headline: string } | null; restCount: number };
  tasks?: TaskRow[];
  reminders?: ReminderRow[];
  held?: Held[];
  sends?: HeldSend[];
  blanks?: ToFill[];
  chats?: WaitingChat[];
  done?: DoneRow[];
  /** How many Done lines there are in all; `done` holds the newest 60 until the "N more" tap. */
  doneTotal?: number;
  week?: { days: number; since: string; kinds: WeekKind[] } | null;
  /** The parts of Today whose read failed just now, when any (the server names them; never shown as empty). */
  notRead?: TodayPart[];
};

type Tab = "tasks" | "reminders" | "waiting" | "done" | "week";
const TABS: Array<{ key: Tab; label: string }> = [
  { key: "tasks", label: "Tasks" },
  { key: "reminders", label: "Reminders" },
  { key: "waiting", label: "Waiting for you" },
  { key: "done", label: "Done" },
  { key: "week", label: "This week" },
];

const who = (agentType: string | null) => crewByAgentType(agentType)?.name ?? "Crew";

/** "Mon 9:00 AM", or "Today 9:00 AM" / "Tomorrow ...". A day kept with no time ("2026-10-14") reads as the day, "no time set". */
function whenLabel(iso: string | null, dayOnly?: string): string {
  if (dayOnly) {
    const [y, m, d] = dayOnly.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
    const name = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff === -1 ? "Yesterday"
      : day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(day.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
    return `${name}, no time set`;
  }
  if (!iso) return "";
  const d = new Date(iso);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const name = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff === -1 ? "Yesterday"
    // Another year says its year (the test lane's Flow 4, 10-14: a lease's end, "Rings Sun, May 4", was 2031).
    : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
  return `${name} ${time}`;
}

function agoLabel(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function tabFromUrl(): Tab | null {
  const t = new URLSearchParams(window.location.search).get("tab");
  return TABS.some((x) => x.key === t) ? (t as Tab) : null;
}

export function Today({ onAsk }: { onAsk: (s: string) => void }) {
  // The Done tab's "N more" tap reads every Done line (bug 5); until then, Today as it always read.
  const [allDone, setAllDone] = useState(false);
  const today = trpc.mobile.today.useQuery(allDone ? { allDone: true } : undefined, { refetchInterval: 30_000, placeholderData: (prev) => prev });
  // To read (Bug 495): what was filed for him to read, none of it waiting on a yes. The phone's Today has had it.
  // The first few show; the "N more" tap shows every one (bug 5), reading past the newest 50.
  const [readAll, setReadAll] = useState(false);
  const reading = trpc.dashboard.getReviewQueue.useQuery(readAll ? { all: true } : undefined, { refetchInterval: 30_000, placeholderData: (prev) => prev });
  const resolveRead = trpc.dashboard.resolveReview.useMutation();
  const toRead = toReadShown((reading.data?.items ?? []) as ToReadItem[], { total: reading.data?.total, all: readAll });
  // Getting started, hidden on this device when he says so (New feature 88). It comes back nowhere else.
  // Hidden per phase (New feature 93): hiding getting started does not hide the core flows after it.
  const [hidden, setHidden] = useState<Set<string>>(() => { try { return new Set(["start", "flows"].filter((p) => localStorage.getItem(`oj-hide-${p}`) === "1")); } catch { return new Set(); } });
  const runNow = trpc.taskQueue.runNow.useMutation();
  const setStatus = trpc.taskQueue.updateMineStatus.useMutation();
  const answerDone = trpc.taskQueue.answerDone.useMutation();
  // The row whose Done is asking its question (a lead: signed or lost).
  const [asking, setAsking] = useState<number | null>(null);
  const setPriority = trpc.taskQueue.setMinePriority.useMutation();
  const snooze = trpc.taskQueue.snoozeMine.useMutation();
  const approve = trpc.tasks.approve.useMutation();
  const reject = trpc.tasks.reject.useMutation();
  const answerHeld = trpc.mobile.answerHeld.useMutation();
  // Getting started's review step, texted to his own phone first (New feature 88).
  const toMe = trpc.mobile.textReviewToMe.useMutation({ onSuccess: (r) => { setToMeSaid(r.say); void today.refetch(); } });
  const [toMeSaid, setToMeSaid] = useState<string | null>(null);
  const heldSent = trpc.tasks.heldSent.useMutation();
  // A held send that stops at choosing its recipients opens the picker (New feature 32).
  const [confirmSend, setConfirmSend] = useState<{ taskId: number; pending: PendingConfirmation } | null>(null);
  const sendHeld = trpc.sent.approve.useMutation();
  const skipHeld = trpc.sent.skip.useMutation();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(tabFromUrl);
  const data = today.data as TodayData | null | undefined;

  const tasks = data?.tasks ?? [];
  const reminders = data?.reminders ?? [];
  const held = data?.held ?? [];
  const sends = data?.sends ?? [];
  const toFill = data?.blanks ?? [];
  const chats = data?.chats ?? [];
  const done = data?.done ?? [];
  const waiting = (data?.approvals.length ?? 0) + held.length + sends.length + toFill.length + chats.length + (reading.data?.total ?? 0);
  // Which parts could not be read just now: named by the server, and what is filed to read is its own question.
  const not = new Set<TodayPart>(data?.notRead ?? []);
  if (reading.isError) not.add("waiting");
  const partLine = <p className="mt-3 text-[12px] opacity-75" role="status">{PART_NOT_READ}</p>;
  const [, go] = useLocation();
  const [values, setValues] = useState<Record<string, string>>({});
  /** The filled blanks as one sentence into the conversation, as the letter's card does. */
  const redraft = (f: ToFill) => {
    const said = f.blanks.map((b) => [b.name, (values[`${f.id}|${b.name}`] ?? "").trim()] as const).filter(([, v]) => v);
    if (!said.length) { toast("Fill at least one blank first."); return; }
    onAsk(`${f.fillSay} ${said.map(([n, v]) => `${n} ${v}`).join(", ")}`);
  };
  // Nothing chosen: open on what needs the owner, if anything does.
  const shown: Tab = tab ?? (waiting ? "waiting" : "tasks");
  const focus = Number(new URLSearchParams(window.location.search).get("focus")) || null;

  const pick = (t: Tab) => {
    setTab(t);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("tab", t);
      u.searchParams.delete("focus");
      window.history.replaceState(null, "", u.toString());
    } catch { /* the tab still changes */ }
  };
  useEffect(() => { if (focus) document.getElementById(`today-row-${focus}`)?.scrollIntoView({ block: "center" }); }, [focus, data]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); await today.refetch(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Try again in a moment."); }
    finally { setBusy(null); }
  };

  const doIt = (t: TaskRow) => act(`run-${t.id}`, async () => {
    const r = await runNow.mutateAsync({ taskId: t.id }) as { ran: boolean; held?: boolean; note?: string };
    // Three outcomes, three sentences, as on the phone: "Done" for all three is the lie
    // that makes an owner stop believing the receipts.
    if (r.ran && r.held) toast.success("Ready for you: it's prepared and waiting on your yes.");
    else if (r.ran) toast.success(r.note ?? "Done.");
    else toast(r.note ?? "This one's yours: the crew can't do it for you.");
  });
  const answerLead = (t: TaskRow, choice: string) => act(`done-${t.id}`, async () => {
    const r = await answerDone.mutateAsync({ taskId: t.id, choice });
    setAsking(null);
    toast(r.text.split("\n")[0]);
  });
  const markDone = (id: number, title: string) => act(`done-${id}`, async () => {
    await setStatus.mutateAsync({ taskId: id, status: "done" });
    toast.success(`Done: ${title}`);
  });
  const reprioritise = (t: TaskRow, priority: TaskRow["priority"]) => act(`prio-${t.id}`, async () => {
    await setPriority.mutateAsync({ taskId: t.id, priority });
  });
  const later = (r: ReminderRow, minutes: number, said: string) => act(`snooze-${r.id}`, async () => {
    await snooze.mutateAsync({ taskId: r.id, minutes });
    toast(`Snoozed ${said}: ${r.title}`);
  });
  const yes = (a: Approval) => act(`yes-${a.id}`, async () => {
    const r = await approve.mutateAsync({ taskId: a.id }) as { success?: boolean; text?: string; confirm?: PendingConfirmation } | undefined;
    // A step held in the conversation runs on this yes and says what it did (New feature 32).
    if (r?.confirm) { setConfirmSend({ taskId: a.id, pending: r.confirm }); return; }
    if (r?.text) (r.success === false ? toast.error : toast)(r.text.split("\n")[0]);
    else toast.success(`Approved: ${a.title}`);
  });
  const notNow = (a: Approval) => act(`no-${a.id}`, async () => {
    const r = await reject.mutateAsync({ taskId: a.id }) as { success?: boolean } | undefined;
    toast(r?.success === false ? "That one was already answered." : `Set aside: ${a.title}`);
  });
  const send = (h: HeldSend) => act(`send-${h.id}`, async () => {
    const r = await sendHeld.mutateAsync({ id: h.id }) as { note?: string };
    toast.success(r.note ?? `Sent: ${h.what}`);
  });
  const skip = (h: HeldSend) => act(`skip-${h.id}`, async () => {
    await skipHeld.mutateAsync({ id: h.id });
    toast(`Not sent: ${h.what}`);
  });
  const answer = (h: Held, a: "yes" | "no") => act(`held-${h.id}`, async () => {
    const r = await answerHeld.mutateAsync({ id: h.id, answer: a }) as { text: string };
    toast(r.text.split("\n")[0]);
  });

  const date = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const btn = "rounded-md border border-[var(--shell-line)] px-2.5 py-1 text-[12px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40";
  const btnMain = "rounded-md bg-[var(--shell-fg)] px-2.5 py-1 text-[12px] text-[var(--shell-bg)] transition hover:opacity-90 disabled:opacity-40";
  const count: Record<Tab, number> = { tasks: tasks.length, reminders: reminders.length, waiting, done: 0, week: 0 };
  const week = (data?.week?.kinds ?? []).filter((k) => k.done || k.cameOf);
  const opener = data?.briefing?.content.split("\n\n")[0] ?? "";

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[860px] px-4 py-8 sm:px-8">
        <h1 className="text-[20px] font-medium tracking-tight">Today</h1>
        <p className="mt-1 text-[13px] opacity-75">{date}</p>

        {today.isLoading ? (
          <div className="py-12 text-[13px] opacity-75">Reading your day…</div>
        ) : !data ? (
          <div className="py-12 text-[13px] opacity-75">Could not read your day just now.</div>
        ) : (
          <>
            {data.briefing && (opener || data.briefing.open) && (
              <p className="mt-5 whitespace-pre-line text-[14px] leading-relaxed">
                {opener}
                {data.briefing.open && <> <a className="underline underline-offset-2" href={data.briefing.open.url} target="_blank" rel="noreferrer">{data.briefing.open.label}</a></>}
              </p>
            )}
            {/* The one question at the end of the morning brief (the owner's knowledge feed, 10-22): his answer is kept in his knowledge. */}
            {data.briefing && (
              <p className="mt-3 text-[14px] leading-relaxed">
                <span className="font-medium">{data.briefing.ask ?? MORNING_ASK}</span>{" "}
                <span className="opacity-75">Tell me in the chat and it goes in your knowledge.</span>
              </p>
            )}

            {/* The next steps, always in view (Improvement 46): one press continues the work. */}
            {!!data.next?.length && (
              <div className="mt-5 rounded-lg border border-[var(--shell-line)] px-4 py-3">
                <div className="text-[12px] font-medium uppercase tracking-wide opacity-75">Next</div>
                <div className="mt-2 flex flex-col gap-2">
                  {data.next.map((n) => (
                    <div key={n.say} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {/* Each button names its own deal or record (the owner's screen, 10-10: two deals gave the same button
                          twice, "Read their counter", with nothing to tell them apart): the button is the sentence it sends. */}
                      <button className={`${btnMain} text-left`} onClick={() => onAsk(n.say)}>{n.say || n.label}</button>
                      {n.why && <span className="min-w-0 text-[12px] opacity-75">{n.why}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Getting started (New feature 88): connect first, then three quick wins, each ticked from the records. */}
            {data.activation && !hidden.has(data.activation.phase ?? "start") && (
              <div className="mt-5 rounded-lg border border-[var(--shell-line-strong)] px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[12px] font-medium uppercase tracking-wide opacity-75">{data.activation.title ?? "Getting started"} · {data.activation.doneCount} of {data.activation.total}</div>
                  <button className="text-[12px] opacity-75 hover:opacity-90" onClick={() => { const phase = data.activation?.phase ?? "start"; setHidden((h) => new Set([...Array.from(h), phase])); try { localStorage.setItem(`oj-hide-${phase}`, "1"); } catch { /* the card simply comes back */ } }}>Hide</button>
                </div>
                <ol className="mt-2 flex flex-col gap-2">
                  {data.activation.steps.map((st, i) => (
                    <li key={st.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className={`text-[13px] ${st.done ? "line-through opacity-75" : ""}`}>{i + 1}. {st.label}</span>
                      {!st.done && (st.say || st.go) && (
                        <button className={btnMain} onClick={() => (st.say ? onAsk(st.say) : st.go && go(st.go))}>{st.say ? "Do it" : "Open"}</button>
                      )}
                      {!st.done && st.toMe && (
                        <button className={btnMain} disabled={toMe.isPending} onClick={() => toMe.mutate()}>{toMe.isPending ? "Texting…" : "Text it to me"}</button>
                      )}
                      {!st.done && <span className="min-w-0 text-[12px] opacity-75">{st.why}</span>}
                    </li>
                  ))}
                </ol>
                {toMeSaid && <div className="mt-2 text-[12px] opacity-70">{toMeSaid}</div>}
              </div>
            )}

            {/* One thing he has not tried yet (Improvement 112): pressing it says the sentence. */}
            {data.tip && (
              <div className="mt-4 rounded-lg border border-dashed border-[var(--shell-line)] px-4 py-3">
                <div className="text-[12px] font-medium uppercase tracking-wide opacity-75">Something you have not tried</div>
                {/* Our own grouping ("Office admin: closings") is not shown: the sentence says what it is (the screen pass, 10-13). */}
                <button className="mt-2 text-left text-[14px] underline decoration-[var(--shell-line-strong)] underline-offset-4 transition hover:opacity-80" onClick={() => onAsk(data.tip!.say)}>
                  "{data.tip.say}"
                </button>
              </div>
            )}

            {/* One row that scrolls sideways on a phone (the screen pass, 10-12, #11: the tabs wrapped onto two rows). */}
            <div role="tablist" className="mt-6 flex gap-1 overflow-x-auto whitespace-nowrap border-b border-[var(--shell-line)] [scrollbar-width:none]">
              {TABS.map((t) => (
                <button
                  key={t.key} role="tab" aria-selected={shown === t.key}
                  className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] transition ${shown === t.key ? "border-[var(--shell-fg)] font-medium" : "border-transparent opacity-75 hover:opacity-100"}`}
                  onClick={() => pick(t.key)}
                >
                  {t.label}{count[t.key] ? <span className={`ml-1.5 text-[11px] ${t.key === "waiting" ? "rounded-full bg-[var(--shell-fg)] px-1.5 py-px text-[var(--shell-bg)]" : "opacity-75"}`}>{count[t.key]}</span> : null}
                </button>
              ))}
            </div>

            {shown === "tasks" && (
              <Section>
                {tabShows(tasks.length, not.has("tasks")) === "not read" ? (
                  <NotRead what="Your tasks" />
                ) : !tasks.length ? (
                  <Empty>No open tasks. Say "add call the supplier, high priority" in the conversation and it lands here.</Empty>
                ) : tasks.map((t, i) => (
                  <Row key={t.id} id={t.id} first={i === 0} focused={focus === t.id}>
                    {/* At a phone's width the name takes the whole line and its buttons go under it (the screen pass, 10-13:
                        the name was squeezed into a narrow column beside High, Do it and Done). */}
                    <span className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <span className="block text-[14px]">{t.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                        <Badge tone={t.priority === "high" ? "strong" : "plain"}>{t.priority === "high" ? "High" : t.priority === "low" ? "Low" : "Medium"}</Badge>
                        <Badge tone="plain">{t.kindLabel}</Badge>
                        {t.daySaid ? <span className="opacity-75">Due {t.daySaid}</span>
                          : t.due && <span className={t.overdue ? "text-red-600 dark:text-red-400" : "opacity-75"}>{t.overdue ? "Overdue: " : "Due "}{whenLabel(t.due, t.dayOnly)}</span>}
                        {t.detail && <span className="min-w-0 truncate opacity-75">{t.detail}</span>}
                      </span>
                    </span>
                    <select
                      aria-label="Priority" className={`${btn} bg-transparent`} disabled={busy !== null} value={t.priority}
                      onChange={(e) => void reprioritise(t, e.target.value as TaskRow["priority"])}
                    >
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    {t.kind !== "manager_only" && <button className={btnMain} disabled={busy !== null} onClick={() => void doIt(t)}>Do it</button>}
                    {t.doneAsks && asking === t.id ? (
                      <span className="flex basis-full flex-wrap items-center gap-1.5 text-[13px]">
                        <span className="opacity-70">{t.doneAsks.question}</span>
                        {t.doneAsks.choices.map((c) => (
                          <button key={c.key} className={btn} disabled={busy !== null} onClick={() => void answerLead(t, c.key)}>{c.label}</button>
                        ))}
                        <button className={btn} disabled={busy !== null} onClick={() => setAsking(null)}>Not now</button>
                      </span>
                    ) : (
                      <button className={btn} disabled={busy !== null} onClick={() => (t.doneAsks ? setAsking(t.id) : void markDone(t.id, t.title))}>Done</button>
                    )}
                  </Row>
                ))}
                {tabShows(tasks.length, not.has("tasks")) === "rows, part not read" && partLine}
              </Section>
            )}

            {shown === "reminders" && (
              <Section>
                {tabShows(reminders.length, not.has("tasks")) === "not read" ? (
                  <NotRead what="Your reminders" />
                ) : !reminders.length ? (
                  <Empty>No reminders. Say "remind me tomorrow at 9 to call Sam" and it rings on your phone then.</Empty>
                ) : reminders.map((r, i) => (
                  <Row key={r.id} id={r.id} first={i === 0} focused={focus === r.id}>
                    {/* As a task's row: at a phone's width the name takes its line and Snooze, Tomorrow and Done go under it. */}
                    <span className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <span className="block text-[14px]">{r.title}</span>
                      <span className="mt-0.5 block text-[12px] opacity-75">
                        {[r.daySaid ? r.daySaid : r.dayOnly ? whenLabel(null, r.dayOnly) : r.at ? `${r.rang ? "Rang" : "Rings"} ${whenLabel(r.at)}` : "No time set", r.detail].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <button className={btn} disabled={busy !== null} onClick={() => void later(r, 60, "an hour")}>Snooze 1 h</button>
                    <button className={btn} disabled={busy !== null} onClick={() => void later(r, 24 * 60, "a day")}>Tomorrow</button>
                    <button className={btnMain} disabled={busy !== null} onClick={() => void markDone(r.id, r.title)}>Done</button>
                  </Row>
                ))}
                {tabShows(reminders.length, not.has("tasks")) === "rows, part not read" && partLine}
              </Section>
            )}

            {shown === "waiting" && (
              <Section>
                {tabShows(waiting, not.has("waiting")) === "not read" ? (
                  <NotRead what="What is waiting for you" />
                ) : !waiting ? (
                  <Empty>Nothing is waiting on you.</Empty>
                ) : (
                  <>
                    {data.approvals.map((a, i) => (
                      <Row key={`a-${a.id}`} first={i === 0}>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px]">{a.title}</span>
                          <span className="mt-0.5 block text-[12px] opacity-75">
                            {(a.held ? [a.description, a.blast] : [who(a.agentType), a.blast, a.description]).filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        {a.needs
                          ? <span className="max-w-[260px] text-[12px] opacity-70">{a.needs}</span>
                          : <button className={btnMain} disabled={busy !== null} onClick={() => void yes(a)}>Approve</button>}
                        <button className={btn} disabled={busy !== null} onClick={() => void notNow(a)}>Not now</button>
                      </Row>
                    ))}
                    {held.map((h, i) => (
                      <Row key={`h-${h.id}`} first={i === 0 && !data.approvals.length}>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px]">{h.title}</span>
                          <span className="mt-0.5 block text-[12px] opacity-75">{`${h.kind} · ${h.line} · asked ${agoLabel(h.at)}`}</span>
                        </span>
                        {!h.gone && <button className={btnMain} disabled={busy !== null} onClick={() => void answer(h, "yes")}>Yes, go ahead</button>}
                        <button className={btn} disabled={busy !== null} onClick={() => void answer(h, "no")}>No, leave it</button>
                      </Row>
                    ))}
                    {chats.map((c, i) => (
                      <Row key={`c-${c.id}`} first={i === 0 && !data.approvals.length && !held.length}>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px]">{c.who} {c.channel === "email" ? "by email" : "on your website"}</span>
                          <span className="mt-0.5 block truncate text-[12px] opacity-75">{`${c.last} · ${agoLabel(c.at)}`}</span>
                        </span>
                        <button className={btnMain} onClick={() => go(`/app/chats?c=${c.id}`)}>Open</button>
                      </Row>
                    ))}
                    {toFill.map((f, i) => (
                      <div key={`f-${f.id}`} className={`py-3 ${i === 0 && !data.approvals.length && !held.length && !chats.length ? "" : "border-t border-[var(--shell-line)]"}`}>
                        <span className="block text-[14px]">{f.what}</span>
                        <span className="mt-0.5 block text-[12px] opacity-75">{`${f.blanks.length} blank${f.blanks.length === 1 ? "" : "s"} · drafted ${agoLabel(f.at)}`}</span>
                        <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                          {f.blanks.map((b) => (
                            <input
                              key={b.name} aria-label={b.name}
                              className="rounded-md border border-[var(--shell-line)] bg-transparent px-2 py-1 text-[13px]"
                              placeholder={b.wants ? `${b.name}: ${b.wants}` : b.name}
                              value={values[`${f.id}|${b.name}`] ?? ""}
                              onChange={(e) => setValues({ ...values, [`${f.id}|${b.name}`]: e.target.value })}
                            />
                          ))}
                        </div>
                        <button className={`${btnMain} mt-2`} disabled={busy !== null} onClick={() => redraft(f)}>Redraft it filled</button>
                      </div>
                    ))}
                    {sends.map((h, i) => (
                      <Row key={`s-${h.id}`} first={i === 0 && !data.approvals.length && !held.length && !toFill.length && !chats.length}>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px]">{h.what}</span>
                          <span className="mt-0.5 block text-[12px] opacity-75">{(h.held ? [h.note, "Waiting for your yes."] : [`to ${h.to}`, h.note, `held ${agoLabel(h.at)}`]).filter(Boolean).join(" · ")}</span>
                        </span>
                        {h.needs
                          ? <span className="max-w-[260px] text-[12px] opacity-70">{h.needs}</span>
                          : <button className={btnMain} disabled={busy !== null} onClick={() => void send(h)}>{h.held ? "Approve" : "Send"}</button>}
                        <button className={btn} disabled={busy !== null} onClick={() => void skip(h)}>Not now</button>
                      </Row>
                    ))}
                    {toRead.rows.length > 0 && (
                      <div className={data.approvals.length || held.length || chats.length || toFill.length || sends.length ? "mt-4 border-t border-[var(--shell-line)] pt-3" : ""}>
                        <p className="text-[12px] font-medium opacity-75">To read</p>
                        <p className="mt-0.5 text-[12px] opacity-75">{TO_READ_UNDER}</p>
                        {toRead.rows.map((r, i) => {
                          const at = opensAt(r);
                          const settle = async (outcome: "done" | "dismissed") => {
                            try { await resolveRead.mutateAsync({ id: r.id, outcome }); await reading.refetch(); }
                            catch (e) { toast.error(e instanceof Error ? e.message : "Try again in a moment."); }
                          };
                          return (
                            <Row key={`r-${r.id}`} first={i === 0}>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[14px]">{r.title}</span>
                                <span className="mt-0.5 block whitespace-pre-line text-[12px] opacity-75">{[r.summary, r.createdAt ? `filed ${agoLabel(r.createdAt as never)}` : ""].filter(Boolean).join(" · ")}</span>
                              </span>
                              {at.url && <a className={btn} href={at.url} target="_blank" rel="noreferrer">Open</a>}
                              {at.link && <button className={btn} onClick={() => go(at.link!)}>Open</button>}
                              <button className={btnMain} disabled={resolveRead.isPending} onClick={() => void settle("done")}>Read it</button>
                              <button className={btn} disabled={resolveRead.isPending} onClick={() => void settle("dismissed")}>Not relevant</button>
                            </Row>
                          );
                        })}
                        <MoreButton n={toRead.more} busy={readAll && reading.isFetching} onClick={() => setReadAll(true)} />
                      </div>
                    )}
                  </>
                )}
                {data.pending.count > 0 && (
                  <p className="mt-3 text-[12px] opacity-75">
                    {data.pending.topPick
                      ? `Also waiting: ${data.pending.topPick.headline}${data.pending.count > 1 ? `, and ${data.pending.count - 1} more` : ""}.`
                      : `${data.pending.count} more draft${data.pending.count === 1 ? "" : "s"} waiting for a look.`}
                  </p>
                )}
                {tabShows(waiting, not.has("waiting")) === "rows, part not read" && partLine}
              </Section>
            )}

            {shown === "done" && (
              <Section>
                {tabShows(done.length, not.has("done")) === "not read" ? (
                  <NotRead what="What was finished" />
                ) : !done.length ? (
                  <Empty>Nothing finished yet. Everything the crew, you or your account manager finish shows here.</Empty>
                ) : done.map((d, i) => (
                  <Row key={d.id} first={i === 0}>
                    <span className="min-w-0 flex-1 text-[13px]">
                      <span className="block">{d.link ? (
                        // A link outside the app (the proof of work our team did) opens beside it.
                        // parse-only: URL scheme
                        /^https?:\/\//.test(d.link)
                          ? <a className="underline underline-offset-2" href={d.link} target="_blank" rel="noreferrer">{d.what}</a>
                          : <a className="underline-offset-2 hover:underline" href={d.link}>{d.what}</a>
                      ) : d.what}</span>
                      <span className="mt-0.5 block text-[12px] opacity-75">{d.whoLabel} · {agoLabel(d.at)}</span>
                    </span>
                  </Row>
                ))}
                <MoreButton n={data?.doneTotal == null ? 0 : moreCount(data.doneTotal, done.length)} busy={allDone && today.isFetching} onClick={() => setAllDone(true)} />
                {tabShows(done.length, not.has("done")) === "rows, part not read" && partLine}
              </Section>
            )}

            {shown === "week" && (
              <Section>
                {tabShows(week.length, not.has("week")) === "not read" ? (
                  <NotRead what="This week" />
                ) : !week.length ? (
                  <Empty>Nothing went out in the last {data?.week?.days ?? 7} days: no campaigns, emails, texts, review requests, posts or visibility checks.</Empty>
                ) : week.map((k, i) => (
                  <Row key={k.key} first={i === 0}>
                    <span className="min-w-0 flex-1 text-[13px]">
                      <span className="block font-medium">{k.label} {k.key === "records" ? null : <span className="font-normal opacity-75">{k.done}</span>}</span>
                      {k.lines.length ? <span className="mt-0.5 block text-[12px] opacity-70">{k.lines.join(" · ")}</span> : null}
                      {k.cameOf ? <span className="mt-0.5 block text-[12px] opacity-75">{k.cameOf}</span> : null}
                    </span>
                  </Row>
                ))}
                {tabShows(week.length, not.has("week")) === "rows, part not read" && partLine}
              </Section>
            )}

            <button className="mt-8 text-[12px] opacity-75 transition hover:opacity-100" onClick={() => onAsk("What should I do first today?")}>
              Ask "What should I do first today?"
            </button>
          </>
        )}
        <ConfirmSendModal
          pending={confirmSend?.pending ?? null}
          onDone={() => {
            const done = confirmSend;
            setConfirmSend(null);
            if (done) void heldSent.mutateAsync({ taskId: done.taskId }).then(() => today.refetch()).catch(() => today.refetch());
          }}
          onCancel={() => setConfirmSend(null)}
        />
      </div>
    </div>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return <section className="mt-4 flex flex-col">{children}</section>;
}

function Row({ first, children, id, focused }: { first: boolean; children: React.ReactNode; id?: number; focused?: boolean }) {
  return (
    <div
      id={id ? `today-row-${id}` : undefined}
      className={`flex flex-wrap items-center gap-2 py-3 sm:flex-nowrap ${first ? "" : "border-t border-[var(--shell-line)]"} ${focused ? "rounded-md bg-[var(--shell-hover)] px-2" : ""}`}
    >
      {children}
    </div>
  );
}

function Badge({ tone, children }: { tone: "strong" | "plain"; children: React.ReactNode }) {
  return (
    <span className={`rounded px-1.5 py-px text-[11px] ${tone === "strong" ? "bg-[var(--shell-fg)] text-[var(--shell-bg)]" : "border border-[var(--shell-line)] opacity-70"}`}>
      {children}
    </span>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-4 text-[13px] opacity-75">{children}</p>;
}
