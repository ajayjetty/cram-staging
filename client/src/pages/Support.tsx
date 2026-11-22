import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { LifeBuoy, Loader2, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * Support, the owner talks to the Cram team, not to their crew.
 *
 * A real two-sided thread now: the owner's messages on the right, our replies
 * (rows flagged `fromUs` by the server) on the left in the muted style every chat
 * on earth uses for "the other person". Still no fake "we're typing…" theatre, no
 * bot, a reply bubble exists only when a human actually wrote one. The thread
 * appends optimistically so the message is on screen the instant Send is pressed,
 * and reconciles with the server on settle.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

type Msg = { id: number; message: string; at: string; fromUs?: boolean };

function dayLabel(t: number, now = new Date()): string {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= startOfToday) return "Today";
  if (t >= startOfToday - DAY_MS) return "Yesterday";
  return new Date(t).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

function timeLabel(t: number): string {
  return new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export default function SupportPage() {
  const utils = trpc.useUtils();
  const thread = trpc.support.list.useQuery();
  const [draft, setDraft] = useState("");
  // Messages shown before the server confirms them. Negative ids so they can never
  // collide with a real row; cleared once the list refetch brings the real one back.
  const [pending, setPending] = useState<Msg[]>([]);
  const endRef = useRef<HTMLDivElement>(null);

  const send = trpc.support.send.useMutation({
    onSuccess: async () => {
      await utils.support.list.invalidate();
      setPending([]);
    },
    onError: (e, vars) => {
      // The optimistic bubble was a promise we could not keep; take it back down and
      // put the words back in the box so nothing the owner typed is lost.
      setPending((p) => p.filter((m) => m.message !== vars.message));
      setDraft((d) => (d.trim() ? d : vars.message));
      toast.error(e.message || "Could not send. Try again.");
    },
  });

  const messages: Msg[] = [...(thread.data ?? []), ...pending];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const doSend = () => {
    const message = draft.trim();
    if (!message || send.isPending) return;
    setPending((p) => [...p, { id: -Date.now(), message, at: new Date().toISOString() }]);
    setDraft("");
    send.mutate({ message });
  };

  // Day headers, computed inline while rendering: a header appears whenever the day
  // changes from the previous message.
  let lastDay = "";

  return (
    <DashboardLayout fullHeight>
      <div className="flex h-full min-h-0 flex-col">
        <div className="mx-auto flex h-full min-h-0 w-full max-w-2xl flex-col px-4">
          <div className="shrink-0 pb-2 pt-6">
            <h1 className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <LifeBuoy className="h-5 w-5 text-primary" /> Support
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              We read every message. Replies land right here, and by email for anything urgent.
            </p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto py-4">
            {thread.isLoading ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                  <LifeBuoy className="h-6 w-6 text-muted-foreground" />
                </span>
                <p className="max-w-xs text-sm text-muted-foreground">
                  No messages yet. Tell us what you need and a human reads it today.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {messages.map((m) => {
                  const t = new Date(m.at).getTime();
                  const day = dayLabel(t);
                  const showDay = day !== lastDay;
                  lastDay = day;
                  const ours = !!m.fromUs; // ours = the Cram team's reply
                  return (
                    <div key={m.id} className={`flex flex-col gap-2 ${ours ? "items-start" : "items-end"}`}>
                      {showDay && (
                        <div className="w-full py-2 text-center text-[11px] font-medium uppercase tracking-wider text-muted-foreground/60">
                          {day}
                        </div>
                      )}
                      <div className={`max-w-[85%] ${m.id < 0 ? "opacity-75" : ""}`}>
                        {ours && (
                          <div className="mb-0.5 pl-1 text-[11px] font-medium text-muted-foreground">Cram</div>
                        )}
                        <div
                          className={
                            ours
                              ? "whitespace-pre-wrap break-words rounded-2xl rounded-bl-md border border-border bg-muted px-4 py-2.5 text-sm text-foreground"
                              : "whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary/10 px-4 py-2.5 text-sm text-foreground"
                          }
                        >
                          {m.message}
                        </div>
                        <div className={`mt-1 text-[11px] text-muted-foreground ${ours ? "pl-1 text-left" : "pr-1 text-right"}`}>
                          {m.id < 0 ? "Sending…" : timeLabel(t)}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-border py-4">
            <div className="flex items-end gap-2">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    doSend();
                  }
                }}
                placeholder="What do you need? A human reads this."
                rows={2}
                className="min-h-[44px] flex-1 resize-none rounded-xl"
              />
              <Button
                onClick={doSend}
                disabled={!draft.trim() || send.isPending}
                size="icon"
                className="h-11 w-11 shrink-0 rounded-xl"
                aria-label="Send message"
              >
                {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
