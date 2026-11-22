/**
 * Support inside the shell (New feature 35): the owner writes to our team, not to their crew.
 * The same two procedures the old /support page calls (support.list, support.send), drawn in
 * the shell's own style so it does not look like a different product. Our replies also ring
 * the owner's phone.
 */
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { NotRead } from "./NotRead";

type Msg = { id: number; message: string; at: string; fromUs?: boolean };

const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export function Support() {
  const utils = trpc.useUtils();
  // Read again every five seconds while it is open: our reply appears as we send it (New feature 59).
  const thread = trpc.support.list.useQuery(undefined, { refetchInterval: 5_000 });
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const send = trpc.support.send.useMutation({
    onSuccess: async () => { setDraft(""); await utils.support.list.invalidate(); },
    onError: (e) => toast.error(e.message || "It did not send. Try again in a moment."),
  });
  const messages = (thread.data ?? []) as Msg[];

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  const doSend = () => {
    const message = draft.trim();
    if (!message || send.isPending) return;
    send.mutate({ message });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-[720px] flex-1 flex-col px-4 sm:px-8">
        <div className="shrink-0 pb-2 pt-8">
          <h1 className="text-[20px] font-medium tracking-tight">Support</h1>
          <p className="mt-1 text-[13px] opacity-75">
            Write to the Cram team. A person reads every message; our reply shows here, on your phone and by email.
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-4">
          {thread.isLoading ? (
            <div className="py-12 text-[13px] opacity-75">Reading your messages…</div>
          ) : thread.isError && !messages.length ? (
            <NotRead what="Your messages" />
          ) : !messages.length ? (
            <p className="rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-4 text-[13px] opacity-75">
              No messages yet. Tell us what you need.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14px] ${m.fromUs ? "self-start bg-[var(--shell-hover)]" : "self-end bg-[var(--shell-fg)] text-[var(--shell-bg)]"}`}
                >
                  <div className="mb-0.5 text-[11px] opacity-75">{m.fromUs ? "Cram" : "You"} · {when(m.at)}</div>
                  <div className="whitespace-pre-wrap break-words">{m.message}</div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <form className="flex shrink-0 gap-2 border-t border-[var(--shell-line)] py-4" onSubmit={(e) => { e.preventDefault(); doSend(); }}>
          <textarea
            className="min-h-[44px] min-w-0 flex-1 resize-none rounded-md border border-[var(--shell-line)] bg-transparent px-3 py-2 text-[14px]"
            placeholder="What do you need? A person reads this."
            value={draft} onChange={(e) => setDraft(e.target.value)} rows={2}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doSend(); } }}
          />
          <button className="self-end rounded-md bg-[var(--shell-fg)] px-3 py-2 text-[13px] text-[var(--shell-bg)] disabled:opacity-40" disabled={send.isPending || !draft.trim()}>
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
