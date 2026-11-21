import { trpc } from "@/lib/trpc";
import { AlertTriangle, CheckCircle2, Loader2, PauseCircle } from "lucide-react";

/**
 * What the crew is doing, while it is doing it.
 *
 * Long work moved off the request, which is right: a ninety-second document should not
 * hold a browser open, and a timeout used to be indistinguishable from a failure. But it
 * left a gap. The owner asks for something, gets told it has started, and then hears
 * nothing. Silence after a request reads as failure whether or not anything failed, and
 * the owner's next move is to ask again, which starts a second copy of the same job.
 *
 * So this card exists to answer one question: did that actually work? It shows only work
 * that is still open or finished recently enough to still be that answer, and it puts
 * anything wanting the owner at the top.
 *
 * It renders nothing at all when nothing is happening. A permanent empty panel reading
 * "no active jobs" is furniture, and the owner learns to stop looking at it, which is
 * exactly the wrong habit for the one place that tells them something broke.
 */
export default function OpenWorkCard() {
  const work = trpc.dashboard.getOpenWork.useQuery(undefined, {
    // Often enough to feel live while something is running, not so often that it is a
    // poll on an idle account.
    refetchInterval: 15000,
  });

  const items = work.data?.items ?? [];
  if (!items.length) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-3 text-sm font-medium text-muted-foreground">What the crew is doing</h3>
      <ul className="space-y-2.5">
        {items.map(item => (
          <li key={item.id} className="flex items-start gap-2.5">
            <Icon state={item.state} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{item.label}</p>
              <p className={`text-xs ${item.needsYou ? "text-destructive" : "text-muted-foreground"}`}>
                {item.said}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Icon({ state }: { state: string }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0";
  if (state === "running") return <Loader2 className={`${cls} animate-spin text-primary`} />;
  if (state === "done") return <CheckCircle2 className={`${cls} text-muted-foreground`} />;
  if (state === "failed") return <AlertTriangle className={`${cls} text-destructive`} />;
  // Stopped: not spinning, deliberately. A spinner on work that will never finish is the
  // one thing this card must never show.
  return <PauseCircle className={`${cls} text-destructive`} />;
}
