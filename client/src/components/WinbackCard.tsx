import { trpc } from "@/lib/trpc";
import { type PendingConfirmation } from "@/components/ConfirmSendModal";
import { UserRoundX, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

// The owner's lapse window, a gym might pick 2 weeks, a dentist 6 months, a mechanic a year.
const PRESETS: { label: string; days: number }[] = [
  { label: "2 weeks", days: 14 },
  { label: "1 month", days: 30 },
  { label: "3 months", days: 90 },
  { label: "6 months", days: 180 },
  { label: "1 year", days: 365 },
];

function windowLabel(days: number): string {
  return PRESETS.find((x) => x.days === days)?.label ?? `${days} days`;
}

/**
 * "Win back lapsed customers", surfaces customers who haven't visited in longer than the
 * business's own lapse window (owner-set here), and drafts a comeback email that routes through
 * the existing recipient-picker/approve-send flow via `onPending`.
 */
export default function WinbackCard({ onPending }: { onPending: (p: PendingConfirmation) => void }) {
  const utils = trpc.useUtils();
  const wb = trpc.retention.winback.useQuery(undefined, { refetchOnWindowFocus: false });
  const setThreshold = trpc.retention.setWinbackThreshold.useMutation({
    onSuccess: () => utils.retention.winback.invalidate(),
  });
  const draft = trpc.retention.draftWinback.useMutation({
    onSuccess: (res) => {
      if (res?.pending) onPending(res.pending as PendingConfirmation);
      else toast.info("None of your lapsed customers have an email on file yet.");
    },
    onError: () => toast.error("Couldn't draft the win-back just now."),
  });

  if (wb.isLoading) return null; // stay quiet until we know, no flash of an empty card
  // A read that failed is said, never drawn as nobody having lapsed (piece 3 of the sweep, 10-10).
  if (wb.isError) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4" role="status">
        <h2 className="font-semibold text-sm">Win back lapsed customers</h2>
        <p className="mt-1 text-xs text-muted-foreground">Who has lapsed could not be read just now. Try again in a moment.</p>
      </div>
    );
  }

  const thresholdDays = wb.data?.thresholdDays ?? 90;
  const count = wb.data?.count ?? 0;
  const candidates = wb.data?.candidates ?? [];
  const busy = setThreshold.isPending || wb.isFetching;

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <UserRoundX className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold text-sm">Win back lapsed customers</h2>
            <p className="text-xs text-muted-foreground">
              No visit in over <span className="font-medium text-foreground">{windowLabel(thresholdDays)}</span>
            </p>
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground shrink-0">
          Lapsed after
          <select
            value={thresholdDays}
            disabled={busy}
            onChange={(e) => setThreshold.mutate({ days: Number(e.target.value) })}
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground disabled:opacity-60"
          >
            {(PRESETS.some((p) => p.days === thresholdDays)
              ? PRESETS
              : [...PRESETS, { label: windowLabel(thresholdDays), days: thresholdDays }]
            ).map((p) => (
              <option key={p.days} value={p.days}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {count === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No one's lapsed at {windowLabel(thresholdDays)}, your list is warm. 🎉
        </p>
      ) : (
        <>
          <p className="mt-3 text-sm">
            <span className="font-semibold">{count}</span> {count === 1 ? "customer hasn't" : "customers haven't"} been back, best regulars first:
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {candidates.map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-xs"
                title={`${c.totalVisits} visit${c.totalVisits === 1 ? "" : "s"} · last seen ${c.daysSince} days ago`}
              >
                {c.name}
                {c.totalVisits > 1 && <span className="text-muted-foreground">· {c.totalVisits}×</span>}
              </span>
            ))}
            {count > candidates.length && (
              <span className="self-center text-xs text-muted-foreground">+{count - candidates.length} more</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => draft.mutate()}
            disabled={draft.isPending}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors"
          >
            {draft.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Draft a comeback offer
          </button>
        </>
      )}
    </div>
  );
}
