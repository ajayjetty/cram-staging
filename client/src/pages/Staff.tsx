/**
 * /staff, our team's own view (New feature 33, with New feature 30; Next Phase - Planning Phase/PLAN-staff.md).
 * A superadmin sees every account, an account manager the ones assigned to it.
 *
 *   The queue      tasks only our team can do, across my accounts, each with its brief (the steps,
 *                  what is needed, what done looks like). Done needs a proof link and a note; code
 *                  checks the link, and one of us marks it Verified (New feature 61)
 *   Customers      one row each: last active, messages this week, model cost this month against
 *                  its cap, open support, tasks for our team, turns that did not finish, and
 *                  Step in (New feature 60)
 *   One account    its support thread to write in, its four Today tabs as the owner sees them,
 *                  its recent chat and its turns
 *   Cost           a superadmin sees what each account's model calls cost today and this week,
 *                  by day, and what each owner message cost (Telemetry 1)
 *   Corrections    each account's corrections this week, and in one account each correction with
 *                  what it replaced and whether the old fact was found (Telemetry 2)
 *   Asked for      what owners asked for, grouped by topic; a superadmin puts one on the list
 *                  every account sees, in our own title and one line, or marks it built (New feature 8)
 *   Support        owners' messages to us, live: the thread, who of us has it, how long the first
 *                  reply took, what it was about, and the week's read (New feature 59). A notice's
 *                  link, /staff?support=12, opens that account's thread.
 */
import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import SupportDesk from "@/components/staff/SupportDesk";
import Enquiries from "@/components/staff/Enquiries";

/** The brief our team works from (New feature 61): typed fields kept on the task. */
type Brief = { steps: string[]; needs: string; done: string; check: "none" | "link_loads" | "page_has_schema" };
type Queue = { taskId: number; businessId: number; business: string; title: string; detail: string; due: string | null; createdAt: string; brief: Brief | null };
type Finished = {
  taskId: number; businessId: number; business: string; title: string;
  /** Null: it was closed another way (by the owner, or in conversation), with no proof. */
  proof: { link: string; note: string | null; check: { ok: boolean; found: string }; by: { id: number; name: string }; at: string } | null;
  verified: { by: { id: number; name: string }; at: string } | null;
  closedBy: string | null; closedAt: string | null;
};
type Cost = { micros: number; calls: number };
/** An account's model spend this period (today, or this month) against its cap (Cost 10). */
type Cap = { spentUsd: number; capUsd: number; lifted: boolean; pct: number; over: boolean; warn: boolean; month: string; period?: "day" | "month" };
type Account = {
  id: number; name: string; tasks: number; reminders: number; manager: number; cost: { today: number; week: number } | null; corrections: number; cap: Cap | null;
  /** One row per customer (New feature 60): the owner's last message, this week's messages and unfinished turns, an open support thread. */
  lastActive: string | null; messagesWeek: number; failedWeek: number; support: "waiting" | "answered" | null;
};
/** "today", "yesterday", "5 days ago": how long since the owner wrote. The server's words (server/staffRows.ts). */
function ago(iso: string | null): string {
  if (!iso) return "never";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}
/** The model key's balance, as its provider reports it (Bug 124). */
type Credit =
  | { readable: true; provider: string; keyLimit: number | null; keyUsed: number | null; keyLeft: number | null; accountLeft: number | null; left: number | null; level: "ok" | "low" | "empty" | "unknown"; warnUnder: number; readAt: string }
  | { readable: false; why: string; readAt: string };
const usd = (n: number | null) => (n == null ? "not stated" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
type Correction = { traceId: number; at: string; said: string; was: string; now: string; applied: boolean };
type DayCost = { day: string; chat: number; other: number; calls: number };
/** Millionths of a dollar, as money. The same words the server uses (server/turnCost.ts). */
const dollars = (micros: number) => (micros <= 0 ? "$0.00" : micros < 5_000 ? "under a cent" : `$${(micros / 1e6).toFixed(2)}`);
type TodayLike = {
  tasks?: Array<{ id: number; title: string; priority: string; kindLabel: string; due: string | null; overdue: boolean }>;
  reminders?: Array<{ id: number; title: string; at: string | null; rang: boolean }>;
  approvals: Array<{ id: number; title: string }>;
  held?: Array<{ id: number; title: string; line: string }>;
  sends?: Array<{ id: string; what: string; to: string }>;
  done?: Array<{ id: number; what: string; whoLabel: string; at: string }>;
};
type AccountView = {
  business: { id: number; name: string };
  today: TodayLike | null;
  chat: Array<{ id: number; role: string; content: string; at: string; cost: Cost | null }>;
  costByDay: DayCost[] | null;
  corrections: Correction[];
  turns: Array<{ id: number; message: string; outcome: string; ms: number | null; tools: string[]; at: string; corrections: number }>;
  /** What could not be read for this view: said, never shown as none. */
  unread?: string[];
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

export default function Staff() {
  const me = trpc.staff.me.useQuery();
  const overview = trpc.staff.overview.useQuery(undefined, { enabled: !!me.data?.staff, refetchInterval: 60_000 });
  const [open, setOpen] = useState<number | null>(null);
  // A notice's link (/staff?support=12) opens that account's support thread.
  const [supportFor] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get("support") ?? 0) || null);
  // And /staff?enquiry=12 opens on that website enquiry (Improvement 48).
  const [enquiryFor] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get("enquiry") ?? 0) || null);
  const account = trpc.staff.account.useQuery({ businessId: open ?? 0 }, { enabled: open != null });
  const complete = trpc.staff.completeTask.useMutation();
  const verify = trpc.staff.verifyTask.useMutation();
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [proofs, setProofs] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);

  if (me.isLoading) return <Page><p className="text-sm text-muted-foreground">Checking who you are…</p></Page>;
  if (!me.data?.staff) return <Page><p className="text-sm">This page is for our team. Sign in with a staff login.</p></Page>;

  const data = overview.data as { accounts: Account[]; queue: Queue[]; finished: Finished[]; credit: Credit | null; capUsd: number | null; capStops?: boolean; capPeriod?: "day" | "month"; platformCap?: Cap | null; visitorChat?: { spentTodayUsd: number | null; dailyUsd: number } | null; unread?: string[] } | undefined;
  const capStops = data?.capStops !== false;
  const capDay = data?.capPeriod === "day";
  /** Every account together, when the cap counts the whole platform: each row shows its share of it. */
  const platform = data?.platformCap ?? null;
  const view = account.data as AccountView | undefined;
  /** Open one account: its panel and its support thread, and bring them into view. */
  const stepIn = (id: number) => {
    setOpen(id);
    requestAnimationFrame(() => document.getElementById("account")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const markDone = async (q: Queue) => {
    const proof = proofs[q.taskId]?.trim() ?? "";
    if (!proof) { toast.error("Done needs proof: paste the link to the finished work."); return; }
    setBusy(q.taskId);
    try {
      const r = await complete.mutateAsync({ businessId: q.businessId, taskId: q.taskId, note: notes[q.taskId]?.trim() || undefined, proof });
      // What code found at the proof, said either way.
      if (r.check.ok) toast.success(`Done for ${q.business}: ${q.title}. Checked: ${r.check.found}.`);
      else toast.warning(`Done for ${q.business}: ${q.title}. Our check: ${r.check.found}. It waits below to be verified.`);
      await overview.refetch();
      if (open === q.businessId) await account.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try again in a moment.");
    } finally {
      setBusy(null);
    }
  };

  const markVerified = async (f: Finished) => {
    setBusy(f.taskId);
    try {
      await verify.mutateAsync({ businessId: f.businessId, taskId: f.taskId });
      toast.success(`Verified: ${f.title}`);
      await overview.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try again in a moment.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page>
      <h1 className="text-xl font-semibold">Staff</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {me.data.superAdmin ? "Every account." : "The accounts assigned to you."} Read only, except the queue and Support.
      </p>

      {!!data?.unread?.length && (
        <p className="mt-2 text-sm text-amber-800">Could not be read just now, so not shown: {data.unread.join("; ")}.</p>
      )}
      {data?.credit && <CreditLine credit={data.credit} capUsd={data.capUsd} day={capDay} platform={!!platform} />}
      {data?.visitorChat && (
        <p className="mt-1 text-xs text-muted-foreground">
          Website visitor chat today: {data.visitorChat.spentTodayUsd == null ? "spend not readable" : usd(data.visitorChat.spentTodayUsd)} of {usd(data.visitorChat.dailyUsd)} of model calls; past that it offers a person and calls no model.
        </p>
      )}
      {platform && <PlatformLift cap={platform} stops={capStops} onDone={() => void overview.refetch()} />}

      {/* What the website's contact form sent: people who are not customers yet (superadmins). */}
      {me.data.superAdmin && <Enquiries initial={enquiryFor} />}

      {/* Owners' messages to us, live, for the same accounts (New features 35 and 59). */}
      <h2 id="support" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Support</h2>
      <div className="mt-2">
        <SupportDesk initialBusiness={supportFor} />
      </div>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">
        The queue{data?.queue.length ? ` · ${data.queue.length}` : ""}
      </h2>
      {!data ? (
        <p className="mt-2 text-sm text-muted-foreground">Reading…</p>
      ) : !data.queue.length ? (
        <p className="mt-2 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Nothing only an account manager can do is waiting.</p>
      ) : (
        <div className="mt-2 divide-y rounded-lg border">
          {data.queue.map((q) => (
            <div key={q.taskId} className="flex flex-col gap-3 p-3 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{q.title}</div>
                <div className="text-xs text-muted-foreground">
                  {[q.business, q.due ? `due ${when(q.due)}` : "", `asked ${when(q.createdAt)}`].filter(Boolean).join(" · ")}
                </div>
                {q.brief ? (
                  <div className="mt-2 text-sm">
                    <ol className="list-decimal space-y-0.5 pl-5">
                      {q.brief.steps.map((step, i) => <li key={i}>{step}</li>)}
                    </ol>
                    <div className="mt-1.5 text-xs"><span className="font-medium">You need:</span> {q.brief.needs || "nothing beyond this task"}</div>
                    <div className="text-xs"><span className="font-medium">Done looks like:</span> {q.brief.done}</div>
                    <div className="text-xs text-muted-foreground">
                      On your proof link we check: {q.brief.check === "page_has_schema" ? "the page loads and carries schema" : "the page loads"}.
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 text-xs text-amber-600">No brief was written for this one (it was filed before briefs, or handed over from the owner's own list).</div>
                )}
                {q.detail && <div className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{q.detail}</div>}
              </div>
              <div className="flex shrink-0 flex-col gap-2 lg:w-72">
                <Input
                  className="h-9" placeholder="Proof: the link to the finished work" inputMode="url"
                  value={proofs[q.taskId] ?? ""} onChange={(e) => setProofs({ ...proofs, [q.taskId]: e.target.value })}
                />
                <Textarea
                  className="min-h-[36px]" rows={1} placeholder="What you did (the owner sees this)"
                  value={notes[q.taskId] ?? ""} onChange={(e) => setNotes({ ...notes, [q.taskId]: e.target.value })}
                />
                <Button size="sm" disabled={busy !== null || !(proofs[q.taskId] ?? "").trim()} onClick={() => void markDone(q)}>
                  {busy === q.taskId ? "Checking the proof…" : "Done"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* What our team finished, with its proof (New feature 61): one of us verifies each. */}
      {!!data?.finished.length && (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">
            Our team's tasks finished, last 30 days · {data.finished.filter((f) => f.proof && !f.verified).length} to verify
          </h2>
          <div className="mt-2 divide-y rounded-lg border">
            {data.finished.map((f) => (
              <div key={f.taskId} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{f.title}</div>
                  {f.proof ? (
                    <>
                      <div className="text-xs text-muted-foreground">
                        {[f.business, `done by ${f.proof.by.name}`, when(f.proof.at), f.proof.note ?? ""].filter(Boolean).join(" · ")}
                      </div>
                      <div className="mt-0.5 truncate text-xs">
                        <a className="underline underline-offset-2" href={f.proof.link} target="_blank" rel="noreferrer">{f.proof.link}</a>
                      </div>
                      <div className={`text-xs ${f.proof.check.ok ? "text-muted-foreground" : "font-medium text-amber-600"}`}>
                        Our check: {f.proof.check.found}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs font-medium text-amber-600">
                      {[f.business, `closed with no proof${f.closedBy === "owner" ? ", by the owner" : f.closedBy === "crew" ? ", in conversation" : ""}`, f.closedAt ? when(f.closedAt) : ""].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>
                {!f.proof ? null : f.verified ? (
                  <span className="shrink-0 text-xs text-muted-foreground">Verified by {f.verified.by.name}, {when(f.verified.at)}</span>
                ) : (
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void markVerified(f)}>Verified</Button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* One row per customer (New feature 60): the accounts that need us come first. */}
      <h2 className="mt-10 text-sm font-medium uppercase tracking-wide text-muted-foreground">Customers{data ? ` · ${data.accounts.length}` : ""}</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        First: a customer waiting on our reply, then work only we can do, then turns that did not finish. What each pays is not recorded yet, so it is not shown.
      </p>
      <div className="mt-2 overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Customer</th>
              <th className="px-3 py-2 font-medium">Last active</th>
              <th className="px-3 py-2 font-medium">Messages, 7 days</th>
              {me.data.superAdmin && <th className="px-3 py-2 font-medium">{capDay ? "Model cost, today" : "Model cost, this month"}</th>}
              <th className="px-3 py-2 font-medium">Support</th>
              <th className="px-3 py-2 font-medium">For our team</th>
              <th className="px-3 py-2 font-medium">Did not finish, 7 days</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {(data?.accounts ?? []).map((a) => (
              <tr key={a.id} className={open === a.id ? "bg-muted" : ""}>
                <td className="px-3 py-2">
                  <div className="font-medium">{a.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {a.tasks} {a.tasks === 1 ? "task" : "tasks"} · {a.reminders} {a.reminders === 1 ? "reminder" : "reminders"}
                    {a.corrections ? ` · ${a.corrections} ${a.corrections === 1 ? "correction" : "corrections"} this week` : ""}
                  </div>
                </td>
                <td className="px-3 py-2" title={a.lastActive ? when(a.lastActive) : "The owner has not written to the assistant yet"}>{ago(a.lastActive)}</td>
                <td className="px-3 py-2">{a.messagesWeek}</td>
                {me.data.superAdmin && (
                  <td className={`px-3 py-2 ${a.cap?.over ? "font-medium text-red-600" : a.cap?.warn ? "font-medium text-amber-600" : ""}`}>
                    {a.cap ? (platform ? usd(a.cap.spentUsd) : `${usd(a.cap.spentUsd)} of ${usd(a.cap.capUsd)}${a.cap.lifted ? " (lifted)" : ""}`) : "not read"}
                    <div className="text-xs text-muted-foreground">
                      {platform ? (a.cap ? `${platform.spentUsd > 0 ? Math.round((a.cap.spentUsd / platform.spentUsd) * 100) : 0}% of ${capDay ? "today's" : "this month's"} total` : "")
                        : a.cap?.over ? (capStops ? "at its limit, its chat is stopped" : "at its limit, nothing is stopped (alert only)") : a.cap ? `${Math.round(a.cap.pct * 100)}%` : ""}
                      {a.cost && !capDay ? ` · ${dollars(a.cost.today)} today` : ""}
                    </div>
                  </td>
                )}
                <td className={`px-3 py-2 ${a.support === "waiting" ? "font-medium text-primary" : ""}`}>
                  {a.support === "waiting" ? "Waiting on us" : a.support === "answered" ? "Answered, not done" : "None open"}
                </td>
                <td className={`px-3 py-2 ${a.manager ? "font-medium" : "text-muted-foreground"}`}>{a.manager ? `${a.manager} ${a.manager === 1 ? "task" : "tasks"}` : "Nothing"}</td>
                <td className={`px-3 py-2 ${a.failedWeek ? "font-medium text-amber-600" : "text-muted-foreground"}`}>{a.failedWeek || "None"}</td>
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant={open === a.id ? "default" : "outline"} onClick={() => stepIn(a.id)}>Step in</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.accounts.length && <p className="p-3 text-sm text-muted-foreground">No accounts are assigned to you yet.</p>}
      </div>

      {/* Step in: the account as its owner sees it, and its support thread to write in. */}
      <section id="account" className="mt-8 min-w-0">
        {open == null ? (
          <p className="text-sm text-muted-foreground">Step in to an account to see its Today, chat and turns, and to write to its owner.</p>
        ) : (
          <>
            <div className="mb-6">
              <SupportDesk initialBusiness={open} className="h-[460px]" only />
            </div>
            {account.isLoading || !view ? (
              <p className="text-sm text-muted-foreground">Reading the account…</p>
            ) : (
              <>
                <AccountPanel view={view} />
                {me.data.superAdmin && (() => {
                  const cap = data?.accounts.find((a) => a.id === open)?.cap;
                  return cap && !platform ? <CapLift businessId={open!} name={view.business.name} cap={cap} stops={capStops} onDone={() => void overview.refetch()} /> : null;
                })()}
              </>
            )}
          </>
        )}
      </section>

      <AskedFor superAdmin={!!me.data.superAdmin} />
    </Page>
  );
}

/** The model key's balance and the monthly cap, for a superadmin (Bug 124, Cost 10). */
function CreditLine({ credit, capUsd, day, platform }: { credit: Credit; capUsd: number | null; day: boolean; platform: boolean }) {
  const at = new Date(credit.readAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const tone = credit.readable && credit.level === "empty" ? "border-red-300 bg-red-50 text-red-800"
    : credit.readable && credit.level === "low" ? "border-amber-300 bg-amber-50 text-amber-900" : "";
  return (
    <div className={`mt-4 rounded-lg border px-4 py-3 text-sm ${tone}`}>
      <div className="font-medium">
        {credit.readable
          ? credit.level === "empty" ? `The model key is out of credit: ${usd(credit.left)} left. Every account is down for the assistant.`
            : credit.level === "low" ? `The model key is running low: ${usd(credit.left)} left.`
              : `Model key: ${usd(credit.left)} left.`
          : "Model key: the balance cannot be read."}
      </div>
      <div className="mt-0.5 text-xs opacity-80">
        {credit.readable
          ? `${credit.provider}. This key: ${usd(credit.keyUsed)} used${credit.keyLimit != null ? ` of a ${usd(credit.keyLimit)} limit` : ", no limit set"}. The whole account: ${usd(credit.accountLeft)} left. We are warned under ${usd(credit.warnUnder)} and when it is empty. Read at ${at}.`
          : `${credit.why}. Read at ${at}.`}
        {capUsd != null ? ` ${platform ? "All accounts together may spend" : "Each account may spend"} ${usd(capUsd)} of model calls ${day ? "a day (Pacific, from midnight)" : "a month"}; we are told at 80% and at the limit.` : ""}
      </div>
    </div>
  );
}

/** Raise one account's cap for this month. A superadmin's; logged under their name. */
function CapLift({ businessId, name, cap, stops, onDone }: { businessId: number; name: string; cap: Cap; stops: boolean; onDone: () => void }) {
  const lift = trpc.staff.liftCap.useMutation();
  const day = cap.period === "day";
  const [to, setTo] = useState("");
  const save = async () => {
    // parse-only: money typed into a field, to a number
    const n = Number(to.replace(/[$,\s]/g, ""));
    // The server says what figure it must beat (the standing limit and what is already spent):
    // a figure above the old limit and under the spend used to be saved and called a success.
    if (!Number.isFinite(n) || n <= 0) { toast.error("Type the new limit in dollars."); return; }
    try {
      const r = await lift.mutateAsync({ businessId, capUsd: n });
      const now = (r as { cap?: Cap | null }).cap;
      if (now?.over) toast.error(`${name} is still at its limit: ${usd(now.spentUsd)} spent of ${usd(now.capUsd)}.`);
      else toast.success(`${name} may spend ${usd(now?.capUsd ?? n)} ${day ? "today" : "this month"}.`);
      setTo("");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try again in a moment.");
    }
  };
  return (
    <Block title={`Model spend ${day ? "today" : "this month"} (${cap.month}, Pacific)`} className="mt-6">
      <p className="text-sm">
        {usd(cap.spentUsd)} of {usd(cap.capUsd)}{cap.lifted ? " (lifted by us)" : ""}, {Math.round(cap.pct * 100)}%.
        {cap.over ? (stops ? " At its limit: the chat answers that the limit is reached and runs nothing." : " At its limit: we were told, and nothing is stopped (alert only).") : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input className="h-8 w-40" placeholder="New limit, in dollars" value={to} onChange={(e) => setTo(e.target.value)} />
        <Button size="sm" variant="outline" disabled={lift.isPending} onClick={() => void save()}>{day ? "Lift for today" : "Lift for this month"}</Button>
      </div>
    </Block>
  );
}

type Ask = {
  topic: string; accounts: number; times: number; voters: number; wording: string[]; lastAt: string | null;
  published: { id: number; title: string; description: string; status: "open" | "planned" | "built" } | null;
};
const LISTED: Record<string, string> = { planned: "On the list", built: "Built", open: "Not listed" };

/**
 * What owners asked for, across my accounts, one line per topic. The owners' wording stays on
 * this page. What a superadmin publishes here is all any account sees of it: our title and line.
 */
function AskedFor({ superAdmin }: { superAdmin: boolean }) {
  const asks = trpc.staff.asks.useQuery();
  const publish = trpc.staff.publishAsk.useMutation();
  const [draft, setDraft] = useState<Record<string, { title: string; description: string }>>({});
  const rows = (asks.data ?? []) as Ask[];

  const save = async (a: Ask, status: "open" | "planned" | "built") => {
    const d = draft[a.topic] ?? { title: a.published?.title ?? "", description: a.published?.description ?? "" };
    if (!d.title.trim()) { toast.error("Give it a title first: this is what every account reads."); return; }
    try {
      await publish.mutateAsync({ topic: a.topic, title: d.title.trim(), description: d.description.trim() || undefined, status });
      toast.success(status === "open" ? "Taken off the list" : status === "planned" ? "On the list for every account" : "Marked built");
      await asks.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try again in a moment.");
    }
  };

  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Asked for{rows.length ? ` · ${rows.length}` : ""}</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        One line per topic: accounts that asked, times asked, accounts that voted. {superAdmin ? "A title here is what every account sees; their words never are." : "A superadmin puts one on the list."}
      </p>
      {asks.isLoading ? (
        <p className="mt-2 text-sm text-muted-foreground">Reading…</p>
      ) : !rows.length ? (
        <p className="mt-2 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Nobody has asked for anything it cannot do yet.</p>
      ) : (
        <div className="mt-2 divide-y rounded-lg border">
          {rows.map((a) => {
            const d = draft[a.topic] ?? { title: a.published?.title ?? "", description: a.published?.description ?? "" };
            return (
              <div key={a.topic} className="flex flex-col gap-2 p-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{a.topic}</div>
                  <div className="text-xs text-muted-foreground">
                    {[`${a.accounts} ${a.accounts === 1 ? "account" : "accounts"} asked`, `${a.times} ${a.times === 1 ? "time" : "times"}`,
                      `${a.voters} voted`, LISTED[a.published?.status ?? "open"], a.lastAt ? `last ${when(a.lastAt)}` : ""].filter(Boolean).join(" · ")}
                  </div>
                  {a.wording.map((w, i) => <div key={i} className="mt-1 truncate text-xs italic text-muted-foreground">"{w}"</div>)}
                </div>
                {superAdmin && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input className="h-8 sm:w-56" placeholder="Title every account sees" value={d.title}
                      onChange={(e) => setDraft({ ...draft, [a.topic]: { ...d, title: e.target.value } })} />
                    <Input className="h-8 min-w-0 flex-1" placeholder="One line (optional)" value={d.description}
                      onChange={(e) => setDraft({ ...draft, [a.topic]: { ...d, description: e.target.value } })} />
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" disabled={publish.isPending} onClick={() => void save(a, "planned")}>On the list</Button>
                      <Button size="sm" variant="outline" disabled={publish.isPending} onClick={() => void save(a, "built")}>Built</Button>
                      {a.published && a.published.status !== "open" && (
                        <Button size="sm" variant="ghost" disabled={publish.isPending} onClick={() => void save(a, "open")}>Take off</Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AccountPanel({ view }: { view: AccountView }) {
  const t = view.today;
  return (
    <div>
      <h2 className="text-lg font-semibold">{view.business.name}</h2>
      {!!view.unread?.length && (
        <p className="mt-1 text-sm text-amber-800">Could not be read just now, so not shown: {view.unread.join("; ")}.</p>
      )}
      {!t ? (
        <p className="mt-2 text-sm text-muted-foreground">Could not read its Today.</p>
      ) : (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <Block title={`Tasks · ${t.tasks?.length ?? 0}`}>
            {(t.tasks ?? []).map((x) => <Line key={x.id} main={x.title} sub={[x.priority, x.kindLabel, x.due ? `${x.overdue ? "overdue" : "due"} ${when(x.due)}` : ""].filter(Boolean).join(" · ")} />)}
          </Block>
          <Block title={`Reminders · ${t.reminders?.length ?? 0}`}>
            {(t.reminders ?? []).map((x) => <Line key={x.id} main={x.title} sub={x.at ? `${x.rang ? "rang" : "rings"} ${when(x.at)}` : "no time"} />)}
          </Block>
          <Block title={`Waiting for them · ${t.approvals.length + (t.held?.length ?? 0) + (t.sends?.length ?? 0)}`}>
            {t.approvals.map((x) => <Line key={`a${x.id}`} main={x.title} sub="needs their yes" />)}
            {(t.held ?? []).map((x) => <Line key={`h${x.id}`} main={x.title} sub={x.line} />)}
            {(t.sends ?? []).map((x) => <Line key={`s${x.id}`} main={x.what} sub={`held, to ${x.to}`} />)}
          </Block>
          <Block title="Done">
            {(t.done ?? []).map((x) => <Line key={x.id} main={x.what} sub={`${x.whoLabel} · ${when(x.at)}`} />)}
          </Block>
        </div>
      )}

      {view.costByDay && (
        <Block title="What it cost, by day (Pacific)" className="mt-6">
          {!view.costByDay.length ? <p className="text-sm text-muted-foreground">No model calls in the last two weeks.</p> : view.costByDay.map((d) => (
            <Line key={d.day} main={`${d.day}: ${dollars(d.chat + d.other)}`}
              sub={`chat ${dollars(d.chat)} · work that ran on its own ${dollars(d.other)} · ${d.calls} ${d.calls === 1 ? "call" : "calls"}`} />
          ))}
        </Block>
      )}

      <Block title={`Corrections, last two weeks · ${view.corrections.length}`} className="mt-6">
        {!view.corrections.length ? <p className="text-sm text-muted-foreground">None marked.</p> : view.corrections.map((c, i) => (
          <Line key={`${c.traceId}-${i}`} main={`${c.now || "(no new fact)"} (was: ${c.was})`}
            sub={`${c.applied ? "the old fact was archived" : "no earlier fact matched, so the old one still stands"} · turn #${c.traceId} · ${when(c.at)}`} />
        ))}
      </Block>

      <Block title="Recent chat" className="mt-6">
        {view.chat.map((m) => (
          <div key={m.id} className="border-t py-2 text-sm first:border-t-0">
            <span className="mr-2 text-xs uppercase text-muted-foreground">{m.role === "user" ? "Owner" : "Crew"}</span>
            <span className="whitespace-pre-line">{m.content}</span>
            {m.cost && (
              <div className="mt-0.5 text-xs text-muted-foreground">
                {m.cost.calls ? `this message cost about ${dollars(m.cost.micros)} (${m.cost.calls} ${m.cost.calls === 1 ? "call" : "calls"})` : "no model calls"}
              </div>
            )}
          </div>
        ))}
      </Block>

      <Block title="Recent turns" className="mt-6">
        {view.turns.map((x) => (
          <Line key={x.id} main={x.message} sub={[x.outcome, x.tools.join(", "), x.ms != null ? `${Math.round(x.ms / 1000)} s` : "", x.corrections ? `${x.corrections} ${x.corrections === 1 ? "correction" : "corrections"}` : "", when(x.at)].filter(Boolean).join(" · ")} />
        ))}
      </Block>
    </div>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">{children}</div>;
}

function Block({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border p-3 ${className}`}>
      <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}

function Line({ main, sub }: { main: string; sub: string }) {
  return (
    <div className="border-t py-1.5 first:border-t-0">
      <div className="truncate text-sm">{main}</div>
      {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** Every account's model spend together this period, and the lift for it (MODEL_CAP_SCOPE=platform). A superadmin's. */
function PlatformLift({ cap, stops, onDone }: { cap: Cap; stops: boolean; onDone: () => void }) {
  const lift = trpc.staff.liftPlatformCap.useMutation();
  const [to, setTo] = useState("");
  const day = cap.period === "day";
  const save = async () => {
    // parse-only: money typed into a field, to a number
    const n = Number(to.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(n) || n <= 0) { toast.error("Type the new limit in dollars."); return; }
    try {
      const r = await lift.mutateAsync({ capUsd: n });
      const now = (r as { cap?: Cap | null }).cap;
      if (now?.over) toast.error(`All accounts are still at the limit: ${usd(now.spentUsd)} spent of ${usd(now.capUsd)}.`);
      else toast.success(`All accounts together may spend ${usd(now?.capUsd ?? n)} ${day ? "today" : "this month"}.`);
      setTo("");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try again in a moment.");
    }
  };
  return (
    <Block title={`All accounts together, ${day ? "today" : "this month"} (${cap.month}, Pacific)`} className="mt-4">
      <p className={`text-sm ${cap.over ? "font-medium text-red-600" : cap.warn ? "font-medium text-amber-600" : ""}`}>
        {usd(cap.spentUsd)} of {usd(cap.capUsd)}{cap.lifted ? " (lifted by us)" : ""}, {Math.round(cap.pct * 100)}%.
        {cap.over ? (stops ? ` At the limit: every account's chat and the crew's own work wait until ${day ? "midnight" : "the month ends"}.` : " At the limit: we were told, and nothing is stopped (alert only).") : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input className="h-8 w-40" placeholder="New limit, in dollars" value={to} onChange={(e) => setTo(e.target.value)} />
        <Button size="sm" variant="outline" disabled={lift.isPending} onClick={() => void save()}>{day ? "Lift for today" : "Lift for this month"}</Button>
      </div>
    </Block>
  );
}
