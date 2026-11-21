// "Where do I stand?", the one competitive question an owner actually asks.
//
// The league table already existed, but only inside a full GEO report: the owner had to run
// an analysis and read a page of output to find out whether they were ahead or behind. This
// puts the same table one click from the dashboard.
//
// OPEN BY DEFAULT: the ranking is the one competitive answer an owner wants on sight, so it
// shows at load. The query is throttled to at most once an hour (staleTime), so an open card
// costs one cached Places lookup a day, and the owner can still collapse it.

import { useState } from "react";
import { ChevronDown, Loader2, TrendingUp } from "lucide-react";
import { trpc } from "@/lib/trpc";

type Row = {
  name: string;
  rating: number | null;
  reviewCount: number;
  isSelf: boolean;
  threat: "apex" | "strong" | "quality" | "low" | "self";
  threatWhy: string;
};

/** Describes a MEASUREMENT, never a judgement about how someone runs their business -
 *  every row here is a real, named local business. Same vocabulary as MarketReport. */
const THREAT: Record<Row["threat"], { dot: string; label: string }> = {
  apex: { dot: "bg-red-500", label: "Leads the area" },
  strong: { dot: "bg-amber-400", label: "Close behind" },
  quality: { dot: "bg-sky-400", label: "Well rated, smaller" },
  low: { dot: "bg-muted-foreground/40", label: "Low volume" },
  self: { dot: "bg-primary", label: "You" },
};

export default function StandingCard() {
  const [open, setOpen] = useState(true);
  // Opens at load, but the request is throttled by staleTime, so an open card costs at most
  // one cached Places lookup an hour, not one per dashboard visit.
  const q = trpc.dashboard.standing.useQuery(undefined, { enabled: open, staleTime: 60 * 60 * 1000 });
  const data = q.data;

  return (
    <div className="rounded-2xl border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 p-4 text-left"
      >
        <TrendingUp className="w-4 h-4 text-primary shrink-0" />
        <span className="text-sm font-semibold text-foreground flex-1 min-w-0">
          {/* Once we know the answer, the button IS the answer, an owner shouldn't have to
              open a card to learn a fact that fits in its own label. */}
          {data?.table
            // `total` is everyone ranked; `rows` is only what fits on the card. Counting
            // the rows produced "You're 7th of 6 nearby".
            ? `You're ${ordinal(data.table.selfRank)} of ${data.table.total} nearby`
            : "See where you stand nearby"}
        </span>
        <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="px-4 pb-4">
          {q.isLoading && (
            <p className="text-xs text-muted-foreground py-4 text-center inline-flex items-center justify-center gap-1.5 w-full">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Looking up your neighbours…
            </p>
          )}

          {/* Not enough of a market to rank is a real answer, not an error. */}
          {!q.isLoading && !data && (
            <p className="text-xs text-muted-foreground py-3">
              Not enough comparable businesses nearby to rank yet.
            </p>
          )}

          {data?.table && (
            <>
              <p className="text-xs text-foreground/80 mb-2.5">{data.table.takeaway}</p>
              {/* Wide content scrolls in its own box rather than pushing the page sideways. */}
              <div className="overflow-x-auto rounded-lg border border-border/60">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-muted-foreground border-b border-border/60">
                      <th className="text-left font-medium py-1.5 px-2">Business</th>
                      <th className="text-right font-medium py-1.5 px-2">Reviews</th>
                      <th className="text-right font-medium py-1.5 px-2">Rating</th>
                      <th className="text-left font-medium py-1.5 px-2 whitespace-nowrap">Standing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.table.rows as Row[]).map((r, i) => (
                      <tr key={`${r.name}-${i}`} className={`border-b border-border/40 last:border-0 ${r.isSelf ? "bg-primary/5" : ""}`}>
                        <td className={`py-1.5 px-2 ${r.isSelf ? "font-semibold text-foreground" : "text-foreground/80"}`}>{r.name}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{r.reviewCount}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{r.rating ?? "-"}</td>
                        <td className="py-1.5 px-2 whitespace-nowrap" title={r.threatWhy}>
                          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                            <span className={`w-1.5 h-1.5 rounded-full ${THREAT[r.threat].dot}`} />
                            {THREAT[r.threat].label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.density?.summary && (
                <p className="text-[11px] text-muted-foreground mt-2">{data.density.summary}</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};
