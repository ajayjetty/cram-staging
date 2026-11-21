import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { Loader2, Mail, Phone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * WEBSITE ENQUIRIES (Improvement 48): what the site's contact form sent, for superadmins.
 *
 * Each one says who, their business and trade, how to reach them, what they want, how long ago
 * and who of us has it. Nothing is sent to an enquirer from this screen: "Reply by email" opens
 * your own mail, addressed to them. Read again every thirty seconds. A notice's link
 * (/staff?enquiry=12) opens on that one.
 */

type Row = {
  id: number; name: string; business: string; trade: string; email: string; phone: string; wants: string;
  at: string; done: boolean; takenBy: { id: number; name: string } | null;
};

function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} h ago`;
  const d = Math.round(min / 1440);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

export default function Enquiries({ initial }: { initial: number | null }) {
  const { user } = useAuth();
  const myId = (user as { id?: number } | null)?.id ?? null;
  const list = trpc.staff.enquiries.useQuery(undefined, { refetchInterval: 30_000 });
  const take = trpc.staff.takeEnquiry.useMutation();
  const setDone = trpc.staff.setEnquiryDone.useMutation();
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const cameFor = useRef<HTMLLIElement>(null);
  const rows = (list.data ?? []) as Row[];
  const open = rows.filter((r) => !r.done);
  const done = rows.filter((r) => r.done);

  // The one a notice pointed at is brought into view once, when the list first arrives.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !initial || !rows.length) return;
    scrolled.current = true;
    if (rows.find((r) => r.id === initial)?.done) setShowDone(true);
    requestAnimationFrame(() => cameFor.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }, [initial, rows]);

  const act = async (id: number, work: () => Promise<unknown>, said: string) => {
    setBusy(id);
    try {
      await work();
      toast.success(said);
      await list.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Try again in a moment.");
    } finally {
      setBusy(null);
    }
  };

  const card = (r: Row) => (
    <li
      key={r.id}
      ref={r.id === initial ? cameFor : undefined}
      className={`rounded-lg border p-3 text-sm ${r.id === initial ? "border-primary" : "border-border"} ${r.done ? "opacity-70" : ""}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 break-words font-medium">
          {r.name}
          {r.business ? <span className="font-normal text-muted-foreground">{`, ${r.business}`}</span> : null}
          {r.trade ? <span className="font-normal text-muted-foreground">{` · ${r.trade}`}</span> : null}
        </p>
        <p className="shrink-0 text-xs text-muted-foreground">
          {ago(r.at)}
          {r.done ? " · Done" : r.takenBy ? (r.takenBy.id === myId ? " · You have it" : ` · ${r.takenBy.name} has it`) : " · Nobody has it yet"}
        </p>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words">{r.wants}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="outline">
          <a href={`mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent("Your enquiry to Cram")}`}>
            <Mail className="mr-1 h-3.5 w-3.5" />Reply by email
          </a>
        </Button>
        {r.phone ? (
          <Button asChild size="sm" variant="outline">
            <a href={/* parse-only: phone digits for a tel: link */ `tel:${r.phone.replace(/[^\d+]/g, "")}`}><Phone className="mr-1 h-3.5 w-3.5" />{r.phone}</a>
          </Button>
        ) : null}
        <span className="min-w-0 break-all text-xs text-muted-foreground">{r.email}</span>
        <span className="ml-auto flex gap-2">
          {/* Not offered on one that is already yours. */}
          {!r.done && r.takenBy?.id !== myId && (
            <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => act(r.id, () => take.mutateAsync({ id: r.id, over: !!r.takenBy }), "It is yours.")}>
              {r.takenBy ? "Take it over" : "Take it"}
            </Button>
          )}
          <Button
            size="sm" variant={r.done ? "outline" : "default"} disabled={busy === r.id}
            onClick={() => act(r.id, () => setDone.mutateAsync({ id: r.id, done: !r.done }), r.done ? "Open again." : "Done.")}
          >
            {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : r.done ? "Open again" : "Done"}
          </Button>
        </span>
      </div>
    </li>
  );

  return (
    <section id="enquiries" className="mt-8">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
        Website enquiries{open.length ? ` · ${open.length}` : ""}
      </h2>
      {list.isLoading ? (
        <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
      ) : list.error ? (
        <p className="mt-2 text-sm text-destructive">The enquiries could not be read. Reload to try again.</p>
      ) : (
        <>
          {open.length ? (
            <ul className="mt-2 space-y-2">{open.map(card)}</ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Nobody is waiting. What the website's contact form sends shows here, and rings your phone.</p>
          )}
          {done.length > 0 && (
            <div className="mt-2">
              <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setShowDone((v) => !v)}>
                {showDone ? "Hide the done ones" : `Show the last ${done.length} done`}
              </button>
              {showDone && <ul className="mt-2 space-y-2">{done.map(card)}</ul>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
