import { useState } from "react";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { Skeleton } from "@/components/ui/skeleton";
import { SlidingNumber } from "@/components/motion/sliding-number";
import { type IndustryProfile, type StatDef, type SnapshotKey, METRIC_COLORS } from "@/lib/industryProfile";

// Each metric drills into the page that owns it (restores the click-through the old tiles had).
const SNAPSHOT_ROUTE: Record<SnapshotKey, string> = {
  newContacts: "/contacts",
  avgRating: "/reputation",
  appointments: "/appointments",
  calls: "/receptionist",
  reviewsReplied: "/reputation",
  campaigns: "/marketer",
};

const RANGES = [
  { key: "7d", label: "7d", header: "This week" },
  { key: "30d", label: "30d", header: "This month" },
  { key: "all", label: "All", header: "All time" },
] as const;

type Range = (typeof RANGES)[number]["key"];

/**
 * The dashboard's analytics card, six colored, industry-labeled metrics for a chosen
 * window. Labels/icons/accent come from the business's `IndustryProfile`; the values
 * come from `dashboard.getSnapshot`. No fabricated deltas, the numbers stand alone.
 */
export function AnalyticsCard({ profile, compact }: { profile: IndustryProfile; compact?: boolean }) {
  const [range, setRange] = useState<Range>("7d");
  const [, navigate] = useLocation();
  // keep the prior data on screen while a new range loads → no skeleton flash on toggle
  const snap = trpc.dashboard.getSnapshot.useQuery({ range }, { placeholderData: (prev) => prev });
  const Icon = profile.icon;
  const header = RANGES.find((r) => r.key === range)!.header;

  const valueOf = (s: StatDef) => {
    const raw = snap.data ? (snap.data as unknown as Record<SnapshotKey, number | null>)[s.key] : undefined;
    if (s.rate) return raw == null ? "-" : String(raw);
    return String(raw ?? 0);
  };

  // Compact: one slim strip of the same six metrics, numbers you glance at, not a full block
  // eating the first screen. Same data, same drill-through, same range toggle (small).
  if (compact) {
    return (
      <div className="flex items-center gap-x-4 gap-y-2 flex-wrap rounded-xl border border-border bg-card px-3.5 py-2.5">
        {profile.stats.map((s, i) => {
          const c = METRIC_COLORS[i % METRIC_COLORS.length];
          const SIcon = s.icon;
          return (
            <button
              key={s.key}
              onClick={() => navigate(SNAPSHOT_ROUTE[s.key])}
              className="group flex items-center gap-1.5 text-left"
              title={`Open ${s.label}`}
            >
              <SIcon className={`w-4 h-4 shrink-0 ${c.text}`} />
              {snap.data === undefined
                ? <Skeleton className="h-4 w-5 rounded" />
                : <SlidingNumber value={valueOf(s)} className="text-sm font-bold leading-none" />}
              <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors">{s.label}</span>
            </button>
          );
        })}
        <div className="ml-auto inline-flex gap-0.5 bg-muted/60 rounded-lg p-0.5 shrink-0">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className={`text-[11px] font-medium px-2 py-0.5 rounded-md transition-colors ${range === r.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-5">
        <div className="flex items-center gap-2">
          <span className="text-[15px] font-medium">{header}</span>
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full ${profile.accent.bg} ${profile.accent.text}`}>
            <Icon className="w-3 h-3" /> {profile.label}
          </span>
        </div>
        <div className="relative inline-flex gap-0.5 bg-muted/60 rounded-lg p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className="relative text-xs font-medium px-2.5 py-1 rounded-md"
            >
              {range === r.key && (
                <motion.span
                  layoutId="range-hl"
                  className="absolute inset-0 rounded-md bg-background shadow-sm"
                  transition={{ type: "spring", bounce: 0.2, duration: 0.4 }}
                />
              )}
              <span className={`relative z-10 transition-colors ${range === r.key ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{r.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5">
        {profile.stats.map((s, i) => {
          const c = METRIC_COLORS[i % METRIC_COLORS.length];
          const SIcon = s.icon;
          return (
            <button
              key={s.key}
              onClick={() => navigate(SNAPSHOT_ROUTE[s.key])}
              className="group flex items-center gap-3 text-left rounded-lg -m-1.5 p-1.5 transition-colors hover:bg-muted/50"
              title={`Open ${s.label}`}
            >
              <span className={`inline-flex items-center justify-center w-9 h-9 rounded-[10px] shrink-0 ${c.bg} ${c.text}`}>
                <SIcon className="w-[18px] h-[18px]" />
              </span>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground mb-0.5 truncate group-hover:text-foreground transition-colors">{s.label}</div>
                {snap.data === undefined
                  ? <Skeleton className="h-6 w-10 rounded-md" />
                  : <SlidingNumber value={valueOf(s)} className="text-[22px] font-bold leading-none" />}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
