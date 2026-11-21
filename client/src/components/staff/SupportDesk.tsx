import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { Inbox, LifeBuoy, Loader2, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * THE SUPPORT DESK (New feature 59): our side of the support channel, as a part of /staff and
 * as the whole of /support-ops. Threads on the left, the chosen one on the right with a
 * composer, and the week's read under them.
 *
 * LIVE: the open thread is read again every four seconds and the list every ten, so a
 * customer's new words appear without a reload. Our reply lands in their app, on their phone
 * and by email (server/support.ts).
 *
 * Each thread says where it stands (waiting on us, answered, done), whose account it is, who
 * of us has it, how long the first reply took and, once done, what it was about. The server
 * decides who may see which account; this component only draws what it is given.
 */

const STATUS_WORD: Record<string, string> = { waiting: "Waiting on us", answered: "Answered", closed: "Done" };
const KIND_WORD: Record<string, string> = { bug: "A bug", how_to: "How do I", request: "A request", billing: "Billing", other: "Other", not_named: "Not named", open: "Still open" };
type Filter = "open" | "waiting" | "closed" | "all";

function when(at: string): string {
  const t = new Date(at).getTime();
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Minutes as a person says them: "12 min", "3 h 5 min", "2 days". */
export function span(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "";
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 1440) {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes - h * 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.round(minutes / 1440);
  return `${d} ${d === 1 ? "day" : "days"}`;
}

function Thread({ businessId, myId }: { businessId: number; myId: number | null }) {
  const utils = trpc.useUtils();
  // Read again every five seconds while it is open: the customer's words arrive as they send them.
  const desk = trpc.support.opsDesk.useQuery({ businessId }, { refetchInterval: 5_000 });
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const refresh = () => Promise.all([utils.support.opsDesk.invalidate({ businessId }), utils.support.opsThreads.invalidate(), utils.support.opsWeek.invalidate()]);

  const reply = trpc.support.reply.useMutation({
    // Only what was sent is cleared: words typed while it was going are kept.
    onSuccess: async (_r, sent) => { setDraft((d) => (d.trim() === sent.message ? "" : d)); await refresh(); },
    onError: (e) => toast.error(e.message || "Could not send the reply."),
  });
  const setStatus = trpc.support.opsSetStatus.useMutation({
    onSuccess: async (r) => {
      const kind = (r as { kind?: { kind: string; about: string | null } | null }).kind;
      if (kind) toast.success(`Done. Filed as: ${KIND_WORD[kind.kind] ?? kind.kind}${kind.about ? `, ${kind.about}` : ""}.`);
      await refresh();
    },
    onError: (e) => toast.error(e.message || "Could not save that."),
  });
  const take = trpc.support.opsTake.useMutation({
    onSuccess: refresh,
    onError: (e) => toast.error(e.message || "Could not save that."),
  });

  const count = desk.data?.messages.length ?? 0;
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [count]);

  const doReply = () => {
    const message = draft.trim();
    if (!message || reply.isPending) return;
    reply.mutate({ businessId, message });
  };

  const d = desk.data;
  const status = d?.status ?? "waiting";
  const facts = d && d.messages.length ? [
    STATUS_WORD[status] ?? status,
    d.takenBy ? `${d.takenBy.id === myId ? "You have" : `${d.takenBy.name} has`} it` : "Nobody has it yet",
    d.firstReplyMinutes != null ? `first reply in ${span(d.firstReplyMinutes)}` : d.waitingMinutes != null ? `waiting ${span(d.waitingMinutes)}` : "",
    d.doneMinutes != null ? `done in ${span(d.doneMinutes)}` : "",
    status === "closed" ? `about: ${d.kind ? `${KIND_WORD[d.kind] ?? d.kind}${d.about ? `, ${d.about}` : ""}` : "not named"}` : "",
  ].filter(Boolean) : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-start gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-foreground">{d?.business.name ?? `Business #${businessId}`}</div>
          <div className="text-[11px] text-muted-foreground">
            Business #{businessId}{facts.length ? ` · ${facts.join(" · ")}` : ""}. Your reply lands in their app, on their phone and by email.
          </div>
        </div>
        {d && d.messages.length > 0 && status !== "closed" && d.takenBy?.id !== myId && (
          <Button variant="outline" size="sm" disabled={take.isPending} onClick={() => take.mutate({ businessId })}>Take it</Button>
        )}
        <Button
          variant="outline" size="sm" disabled={setStatus.isPending || !d?.messages.length}
          onClick={() => setStatus.mutate({ businessId, status: status === "closed" ? "open" : "closed" })}
        >
          {setStatus.isPending ? "Saving…" : status === "closed" ? "Reopen" : "Mark done"}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {desk.isLoading ? (
          <div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : desk.error ? (
          <p className="text-sm text-muted-foreground">
            {/* parse-only: an API error code */}
            {["NOT_FOUND", "FORBIDDEN"].includes(desk.error.data?.code ?? "") ? "That thread is not one of your accounts." : "Could not read the thread just now. It will try again by itself."}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {d && !d.messages.length && <p className="text-sm text-muted-foreground">No support messages with this account yet. Write below to start one.</p>}
            {(d?.messages ?? []).map((m) => (
              <div key={m.id} className={`flex flex-col ${m.fromUs ? "items-end" : "items-start"}`}>
                <div className="max-w-[85%]">
                  <div
                    className={
                      m.fromUs
                        ? "whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary/10 px-4 py-2.5 text-sm text-foreground"
                        : "whitespace-pre-wrap break-words rounded-2xl rounded-bl-md border border-border bg-muted px-4 py-2.5 text-sm text-foreground"
                    }
                  >
                    {m.message}
                  </div>
                  <div className={`mt-1 text-[11px] text-muted-foreground ${m.fromUs ? "pr-1 text-right" : "pl-1"}`}>
                    {m.fromUs ? "us" : "them"} · {when(m.at)}
                  </div>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-border p-3">
        <div className="flex items-end gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doReply(); } }}
            placeholder="Reply as the Cram team…"
            rows={2}
            className="min-h-[44px] flex-1 resize-none rounded-xl"
          />
          <Button onClick={doReply} disabled={!draft.trim() || reply.isPending} size="icon" className="h-11 w-11 shrink-0 rounded-xl" aria-label="Send reply">
            {reply.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The week's support, plainly: by kind, by account, the slowest first replies, the most recent. */
function Week({ onOpen }: { onOpen: (businessId: number) => void }) {
  const week = trpc.support.opsWeek.useQuery(undefined, { refetchInterval: 300_000 });
  const w = week.data;
  if (!w) return null;
  if (!w.total) return <p className="px-4 py-3 text-xs text-muted-foreground">This week: no support threads.</p>;
  return (
    <div className="grid gap-4 px-4 py-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <div className="font-medium text-foreground">This week · {w.total}</div>
        {w.byKind.map((k) => <div key={k.kind} className="text-muted-foreground">{KIND_WORD[k.kind] ?? k.kind}: {k.n}</div>)}
      </div>
      <div>
        <div className="font-medium text-foreground">By account</div>
        {w.byAccount.map((a) => (
          <button key={a.businessId} className="block text-left text-muted-foreground hover:text-foreground" onClick={() => onOpen(a.businessId)}>{a.business}: {a.n}</button>
        ))}
      </div>
      <div>
        <div className="font-medium text-foreground">Slowest first replies</div>
        {w.slowest.map((x, i) => (
          <button key={i} className="block max-w-full truncate text-left text-muted-foreground hover:text-foreground" onClick={() => onOpen(x.businessId)} title={x.firstWords}>
            {x.waiting ? `waiting ${span(x.minutes)}` : span(x.minutes)} · {x.business}
          </button>
        ))}
      </div>
      <div>
        <div className="font-medium text-foreground">Most recent</div>
        {w.recent.map((x, i) => (
          <button key={i} className="block max-w-full truncate text-left text-muted-foreground hover:text-foreground" onClick={() => onOpen(x.businessId)} title={x.firstWords}>
            {when(x.startedAt)} · {x.business} · {x.state === "done" ? (x.kind ? KIND_WORD[x.kind] : "done") : x.state}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * `only`: one account's thread and nothing else (no list, no weekly read), for the staff page's
 * Step in. An account that has never written shows an empty thread we can open ourselves.
 */
export default function SupportDesk({ initialBusiness = null, className = "h-[620px]", only = false }: { initialBusiness?: number | null; className?: string; only?: boolean }) {
  const { user } = useAuth();
  const myId = (user as { id?: number } | null)?.id ?? null;
  const [selected, setSelected] = useState<number | null>(initialBusiness);
  const [filter, setFilter] = useState<Filter>("open");
  const threads = trpc.support.opsThreads.useQuery(undefined, { refetchInterval: 15_000, enabled: !only });

  // A link from a notice (/staff?support=12) opens that thread, whatever the filter shows.
  useEffect(() => { if (initialBusiness != null) setSelected(initialBusiness); }, [initialBusiness]);

  const all = threads.data ?? [];
  const matches = (t: (typeof all)[number], f: Filter) => f === "all" || (f === "open" ? t.status !== "closed" : t.status === f);
  const rows = all.filter((t) => matches(t, filter));

  if (only) {
    return (
      <div className={`flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-background ${className}`}>
        {initialBusiness != null && <Thread key={initialBusiness} businessId={initialBusiness} myId={myId} />}
      </div>
    );
  }

  return (
    <div className={`flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-background ${className}`}>
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <LifeBuoy className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold text-foreground">Support</span>
        <span className="text-xs text-muted-foreground">the accounts you look after, newest activity first; it refreshes by itself</span>
        <span className="flex-1" />
        {(["open", "waiting", "closed", "all"] as const).map((f) => (
          <button
            key={f} onClick={() => setFilter(f)}
            className={`rounded-md px-2 py-1 text-xs ${filter === f ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {f === "open" ? "Open" : f === "waiting" ? "Waiting on us" : f === "closed" ? "Done" : "All"} · {all.filter((t) => matches(t, f)).length}
          </button>
        ))}
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-72 shrink-0 overflow-y-auto border-r border-border">
          {threads.isLoading ? (
            <div className="flex h-32 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-8 text-center">
              <Inbox className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{all.length ? "Nothing in this view." : "No support threads yet."}</p>
            </div>
          ) : (
            rows.map((t) => (
              <button
                key={t.businessId} onClick={() => setSelected(t.businessId)}
                className={`block w-full border-b border-border px-4 py-3 text-left transition-colors hover:bg-muted/60 ${t.businessId === selected ? "bg-muted" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {t.waitingOnUs && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" title="Last word is theirs: waiting on us" />}
                    <span className="truncate text-sm font-medium text-foreground">{t.businessName}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{when(t.lastAt)}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">{t.lastFromUs ? "us: " : ""}{t.lastMessage}</div>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground/70">
                  {[
                    STATUS_WORD[t.status] ?? t.status,
                    t.takenBy ?? "nobody has it",
                    t.waitingMinutes != null ? `waiting ${span(t.waitingMinutes)}` : "",
                    t.status === "closed" && t.kind ? KIND_WORD[t.kind] ?? t.kind : "",
                  ].filter(Boolean).join(" · ")}
                </div>
              </button>
            ))
          )}
        </aside>
        <main className="min-h-0 min-w-0 flex-1">
          {selected != null ? (
            <Thread key={selected} businessId={selected} myId={myId} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <LifeBuoy className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Pick a thread to read and reply.</p>
            </div>
          )}
        </main>
      </div>
      <div className="shrink-0 border-t border-border"><Week onOpen={setSelected} /></div>
    </div>
  );
}
