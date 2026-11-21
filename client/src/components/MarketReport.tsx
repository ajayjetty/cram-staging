// The local market analysis, rendered as a report.
//
// Same data the crew was already emitting as loose bullets, but an owner who asks "run a
// geo analysis on my business" is asking for the thing a consultant hands over: where they
// sit on their own street, who lives there, a named league table, and one thing to do
// about it. A flat list of alarms is not that, however accurate each alarm is.
//
// The table is the centrepiece and gets real table markup: these are named businesses with
// real ratings and review counts, and a reader needs to scan down a column to compare them.

import { Button } from "@/components/ui/button";
import { MapPin, TrendingUp, Users, Sparkles, ArrowRight } from "lucide-react";

type TableRow = {
  name: string;
  rating: number | null;
  reviewCount: number;
  isSelf: boolean;
  threat: "apex" | "strong" | "quality" | "low" | "self";
  threatWhy: string;
};

type Report = {
  businessName: string;
  address: string | null;
  sections: Array<{ title: string; intro: string; points: string[] }>;
  table: { rows: TableRow[]; selfRank: number; total: number; leaderName: string; reviewGap: number; takeaway: string } | null;
  takeaway: string;
  nextStep: { label: string; prompt: string } | null;
  planStep?: { label: string; prompt: string };
  attribution: string | null;
};

/** Colour + wording per threat tier. Describes a MEASUREMENT, never a judgement about how
 *  someone runs their business, these are real named competitors. */
const THREAT: Record<TableRow["threat"], { dot: string; label: string }> = {
  apex: { dot: "bg-red-500", label: "Leads the area" },
  strong: { dot: "bg-amber-400", label: "Close behind" },
  quality: { dot: "bg-sky-400", label: "Well rated, smaller" },
  low: { dot: "bg-muted-foreground/40", label: "Low volume" },
  self: { dot: "bg-primary", label: "You" },
};

const SECTION_ICON: Record<string, any> = {
  "Local competitive landscape": MapPin,
  "AI search visibility": Sparkles,
};

export default function MarketReport({
  report,
  onAct,
  busy,
}: {
  report: Report;
  onAct: (prompt: string) => void;
  busy: boolean;
}) {
  if (!report) return null;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden max-w-2xl">
      <div className="px-4 pt-3.5 pb-2 border-b border-border/60">
        <h3 className="font-semibold text-sm">Local market analysis</h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          {report.businessName}
          {report.address ? ` · ${report.address}` : ""}
        </p>
      </div>

      <div className="p-4 space-y-4">
        {report.sections.map((s) => {
          const Icon = SECTION_ICON[s.title] ?? Users;
          return (
            <div key={s.title}>
              <div className="flex items-center gap-1.5 mb-1">
                <Icon className="w-3.5 h-3.5 text-primary" />
                <h4 className="text-xs font-semibold uppercase tracking-wide">{s.title}</h4>
              </div>
              {s.intro && <p className="text-[11px] text-muted-foreground mb-1.5">{s.intro}</p>}
              <ul className="space-y-1">
                {s.points.map((p, i) => (
                  <li key={i} className="text-xs leading-relaxed flex gap-2">
                    <span className="text-muted-foreground/50 shrink-0">•</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}

        {/* The league table. Real table markup, this is a column an owner scans. */}
        {report.table && report.table.rows.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-primary" />
              <h4 className="text-xs font-semibold uppercase tracking-wide">Who ranks where</h4>
            </div>
            {/* Wide content scrolls inside its own box rather than pushing the page sideways. */}
            <div className="overflow-x-auto rounded-lg border border-border/60">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wide text-muted-foreground border-b border-border/60">
                    <th className="text-left font-medium px-2.5 py-1.5">Business</th>
                    <th className="text-right font-medium px-2 py-1.5 whitespace-nowrap">Reviews</th>
                    <th className="text-right font-medium px-2 py-1.5">Rating</th>
                    <th className="text-left font-medium px-2.5 py-1.5 whitespace-nowrap">Standing</th>
                  </tr>
                </thead>
                <tbody>
                  {report.table.rows.map((r) => (
                    <tr
                      key={r.name}
                      className={`border-b border-border/40 last:border-0 ${r.isSelf ? "bg-primary/[0.07]" : ""}`}
                    >
                      <td className={`px-2.5 py-1.5 ${r.isSelf ? "font-semibold" : ""}`}>{r.name}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.reviewCount.toLocaleString()}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.rating ?? "-"}</td>
                      <td className="px-2.5 py-1.5">
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={r.threatWhy}>
                          <span className={`w-1.5 h-1.5 rounded-full ${THREAT[r.threat].dot}`} />
                          <span className="text-[11px] text-muted-foreground">{THREAT[r.threat].label}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* The close: one sentence, then the offer to act on it. */}
        {report.takeaway && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wide text-amber-400/90 font-medium mb-1">The takeaway</p>
            <p className="text-xs leading-relaxed">{report.takeaway}</p>
            {/* Two ways forward: fix the single biggest thing, or have the whole report
                turned into a sequenced plan. Without the second button the owner has to
                type "give me an action plan based on the above", which is how an
                unrequested landing page got built. */}
            <div className="flex items-center gap-2 mt-2.5 flex-wrap">
              {report.nextStep && (
                <Button size="sm" className="h-7 text-xs" disabled={busy} onClick={() => onAct(report.nextStep!.prompt)}>
                  {report.nextStep.label} <ArrowRight className="w-3 h-3 ml-1.5" />
                </Button>
              )}
              {report.planStep && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => onAct(report.planStep!.prompt)}>
                  {report.planStep.label}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Required verbatim by the Census API terms wherever their figures appear, in the
          product itself, not buried in a terms page. */}
      {report.attribution && (
        <div className="px-4 py-2 border-t border-border/60">
          <p className="text-[10px] text-muted-foreground/70 leading-snug">{report.attribution}</p>
        </div>
      )}
    </div>
  );
}
