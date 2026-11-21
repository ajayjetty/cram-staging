/**
 * Customer chats (New feature 36): every conversation a customer started on the business's
 * website or by email, kept. The agent answers customers by itself from what the business
 * knows; one that needs the owner (a booking, a price, a complaint) is marked "Needs you" and
 * also shows under Waiting for you on Today. The owner answers here, and the customer sees it
 * where they asked: on the website, or by email.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { NotRead } from "./NotRead";
import { MoreButton } from "./MoreButton";
import { moreCount } from "@shared/moreLine";

type Row = { id: number; channel: string; who: string; status: string; last: string; lastFrom: string; at: string; unread: boolean };
type Msg = { id: number; sender: string; body: string; at: string };

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
const fromWord: Record<string, string> = { visitor: "Customer", agent: "Assistant", owner: "You" };

function chosenFromUrl(): number | null {
  const c = Number(new URLSearchParams(window.location.search).get("c"));
  return Number.isFinite(c) && c > 0 ? c : null;
}

export function Chats() {
  // The newest 50 first; the "N more" tap reads every one.
  const [all, setAll] = useState(false);
  const list = trpc.customerChats.list.useQuery(all ? { all: true } : undefined, { refetchInterval: 15_000, placeholderData: (prev) => prev });
  const [open, setOpen] = useState<number | null>(chosenFromUrl);
  const chat = trpc.customerChats.get.useQuery({ id: open ?? 0 }, { enabled: open != null, refetchInterval: 10_000 });
  const reply = trpc.customerChats.reply.useMutation();
  const setStatus = trpc.customerChats.setStatus.useMutation();
  const [text, setText] = useState("");
  const rows = ((list.data as { chats?: Row[] } | undefined)?.chats ?? []);
  const more = moreCount((list.data as { total?: number } | undefined)?.total ?? rows.length, rows.length);
  // The account's own forwarding address, once email in is set up.
  const inbox = (list.data as { inbox?: string | null } | undefined)?.inbox ?? null;
  const view = chat.data as { conversation: { id: number; channel: string; who: string; email: string | null; phone: string | null; status: string }; messages: Msg[] } | undefined;

  useEffect(() => { if (open == null && rows.length) setOpen(rows[0].id); }, [rows.length]);

  const send = async () => {
    const t = text.trim();
    if (!t || open == null) return;
    try {
      await reply.mutateAsync({ id: open, text: t });
      setText("");
      await Promise.all([chat.refetch(), list.refetch()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "It did not send. Try again in a moment.");
    }
  };
  const close = async (status: "open" | "closed") => {
    if (open == null) return;
    await setStatus.mutateAsync({ id: open, status }).catch((e) => toast.error(e instanceof Error ? e.message : "That was not changed. Try again in a moment."));
    await Promise.all([chat.refetch(), list.refetch()]);
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-4 py-8 sm:px-8">
        <h1 className="text-[20px] font-medium tracking-tight">Customer chats</h1>
        <p className="mt-1 text-[13px] opacity-50">
          Your customers writing to you on your website{inbox ? " or by email" : ""}. The assistant answers from what you have told it; anything that commits you waits here for you.
        </p>
        {inbox && (
          <p className="mt-2 text-[13px] opacity-70">
            To answer email here too, forward your business email to{" "}
            <button
              className="font-mono text-[12px] underline underline-offset-2"
              onClick={() => { void navigator.clipboard?.writeText(inbox).then(() => toast.success("Address copied")).catch(() => toast.error("The address could not be copied. Select it and copy it by hand.")); }}
              title="Copy"
            >
              {inbox}
            </button>
          </p>
        )}

        {list.isLoading ? (
          <div className="py-12 text-[13px] opacity-40">Reading your chats…</div>
        ) : list.isError && !rows.length ? (
          <NotRead what="Your customer chats" />
        ) : !rows.length ? (
          <p className="mt-6 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-4 text-[13px] opacity-60">
            No chats yet. When a customer writes to you on your website{inbox ? " or by email" : ""}, the conversation shows here.
          </p>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-[300px_1fr]">
            <div className="flex flex-col">
              {rows.map((r, i) => (
                <button
                  key={r.id}
                  onClick={() => setOpen(r.id)}
                  className={`flex flex-col gap-0.5 px-3 py-2.5 text-left transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""} ${open === r.id ? "bg-[var(--shell-hover)]" : ""}`}
                >
                  <span className="flex items-center gap-2 text-[14px]">
                    <span className={`min-w-0 flex-1 truncate ${r.unread ? "font-medium" : ""}`}>{r.who}</span>
                    {r.channel === "email" && <span className="rounded border border-[var(--shell-line)] px-1 py-px text-[10.5px] opacity-60">Email</span>}
                    {r.status === "waiting" && <span className="rounded bg-[var(--shell-fg)] px-1.5 py-px text-[11px] text-[var(--shell-bg)]">Needs you</span>}
                    <span className="text-[11px] opacity-45">{when(r.at)}</span>
                  </span>
                  <span className="truncate text-[12px] opacity-55">{fromWord[r.lastFrom] ? `${fromWord[r.lastFrom]}: ` : ""}{r.last}</span>
                </button>
              ))}
              <MoreButton n={more} busy={all && list.isFetching} onClick={() => setAll(true)} />
            </div>

            <div className="min-w-0 rounded-xl border border-[var(--shell-line)] p-4">
              {!view ? (
                // A chat whose load failed says so; "Reading it…" for good reads as a chat that never arrives.
                <p className="text-[13px] opacity-50">{open == null ? "Pick a chat." : chat.isError ? "That chat could not be read just now. Try again in a moment." : "Reading it…"}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-medium">{view.conversation.who}</span>
                    <span className="text-[12px] opacity-50">{[view.conversation.email, view.conversation.phone].filter(Boolean).join(" · ")}</span>
                    <span className="flex-1" />
                    {view.conversation.status === "closed"
                      ? <button className="text-[12px] opacity-60 hover:opacity-100" onClick={() => void close("open")}>Reopen</button>
                      : <button className="text-[12px] opacity-60 hover:opacity-100" onClick={() => void close("closed")}>Mark done</button>}
                  </div>
                  <div className="mt-3 flex max-h-[55vh] flex-col gap-2 overflow-y-auto">
                    {view.messages.map((m) => (
                      <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14px] ${m.sender === "visitor" ? "self-start bg-[var(--shell-hover)]" : m.sender === "owner" ? "self-end bg-[var(--shell-fg)] text-[var(--shell-bg)]" : "self-end border border-[var(--shell-line)]"}`}>
                        <div className="mb-0.5 text-[11px] opacity-60">{fromWord[m.sender] ?? m.sender} · {when(m.at)}</div>
                        <div className="whitespace-pre-wrap">{m.body}</div>
                      </div>
                    ))}
                  </div>
                  <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                    <input
                      className="min-w-0 flex-1 rounded-md border border-[var(--shell-line)] bg-transparent px-3 py-2 text-[14px]"
                      placeholder={view.conversation.channel === "email" ? "Reply to the customer (it goes to them by email)" : "Reply to the customer (they see it on your website)"}
                      value={text} onChange={(e) => setText(e.target.value)}
                    />
                    <button className="rounded-md bg-[var(--shell-fg)] px-3 py-2 text-[13px] text-[var(--shell-bg)] disabled:opacity-40" disabled={reply.isPending || !text.trim()}>
                      Send
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
