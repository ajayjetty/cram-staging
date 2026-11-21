import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { AlertTriangle, Star, Megaphone, Share2, Sparkles, ChevronRight, ArrowRight } from "lucide-react";

const PENDING_ICONS: Record<string, React.ElementType> = {
  alert: AlertTriangle, star: Star, megaphone: Megaphone, share: Share2,
};

/**
 * One thing to do, and an honest note about the rest.
 *
 * WHY THIS CHANGED
 *
 * This card used to list the whole approval queue as counts. On a real account that read:
 *
 *     3 review replies to approve
 *     54 campaign drafts to review
 *     64 social posts to approve
 *
 * A hundred and twenty-one decisions, in no particular order, with no way in. An owner with
 * ten spare minutes cannot start on that, so they close the tab, and everything the crew
 * built sits there proving nothing. A count is a chore; it tells you how far behind you are
 * and not one thing about what to do.
 *
 * So the server picks the one that matters (server/pendingActions.ts, oldest unanswered
 * complaint first, then a reply already written, then something finished that just needs
 * publishing) and names it with the real name and date. That is a decision a person can
 * finish before their coffee goes cold.
 *
 * NOTHING IS HIDDEN. The count of what is being held back is stated plainly and one click
 * opens all of it. A card that quietly buried 120 items would be worse than the wall it
 * replaced, and this deliberately does NOT promise to bring the next one tomorrow, because
 * nothing here guarantees that yet.
 */
export default function PrioritiesCard() {
  const [, navigate] = useLocation();
  const [showAll, setShowAll] = useState(false);
  const pending = trpc.dashboard.getPendingActions.useQuery(undefined, { refetchInterval: 30000 });
  const approvals = (pending.data?.items ?? []) as Array<{ key: string; icon: string; label: string; link: string }>;
  const top = pending.data?.topPick as
    | { key: string; headline: string; why: string; cta: string; link: string }
    | null
    | undefined;
  const restCount = pending.data?.restCount ?? 0;

  if (!approvals.length) return null;

  // No pick (a queue shaped in a way the picker doesn't rank): the server's own list.
  if (!top) return <RowList approvals={approvals} navigate={navigate} />;

  const Icon = PENDING_ICONS[approvals.find((a) => a.key === top.key)?.icon ?? "alert"] ?? Sparkles;

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      <div className="px-4 py-3">
        <h2 className="font-semibold text-sm">One thing needs you</h2>
      </div>

      <div className="px-4 pb-4 border-t border-border pt-3">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Icon className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-foreground leading-snug">{top.headline}</p>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{top.why}</p>
            <button
              onClick={() => navigate(top.link)}
              className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              {top.cta} <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {restCount > 0 && (
        <div className="border-t border-border">
          <button
            onClick={() => setShowAll((v) => !v)}
            className="w-full px-4 py-2.5 text-left text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {showAll
              ? "Hide the rest"
              : `${restCount} other ${restCount === 1 ? "thing is" : "things are"} waiting, they'll keep.`}
          </button>
          {showAll && <RowList approvals={approvals.filter((a) => a.key !== top.key)} navigate={navigate} bare />}
        </div>
      )}
    </div>
  );
}

function RowList({
  approvals, navigate, bare,
}: {
  approvals: Array<{ key: string; icon: string; label: string; link: string }>;
  navigate: (to: string) => void;
  bare?: boolean;
}) {
  const rows = approvals.map((it) => {
    const Icon = PENDING_ICONS[it.icon] ?? Sparkles;
    return (
      <button
        key={it.key}
        onClick={() => navigate(it.link)}
        className="group w-full flex items-center gap-3 px-4 py-3 border-t border-border text-left hover:bg-muted/40 transition-colors"
      >
        <span className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
          <Icon className="w-3.5 h-3.5" />
        </span>
        <span className="flex-1 min-w-0 text-sm">{it.label}</span>
        <span className="shrink-0 inline-flex items-center gap-0.5 text-xs text-muted-foreground group-hover:text-primary transition-colors">
          Review <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </button>
    );
  });

  if (bare) return <>{rows}</>;

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3">
        <h2 className="font-semibold text-sm">Your crew's priorities</h2>
        <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-primary/15 text-primary text-xs font-semibold">
          {approvals.length}
        </span>
      </div>
      {rows}
    </div>
  );
}
