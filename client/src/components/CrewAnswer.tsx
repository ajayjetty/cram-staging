// One question, one answer.
//
// A turn used to emit up to five independent cards, noticed / market analysis / partner
// carousel / growth strategy / plan, each written by different code and inserted at
// whatever moment it finished. The owner saw competitor photos land before the reply, the
// answer appear above their own question, and follow-ups arrive with no continuity.
//
// This renders the whole turn as one card in a fixed order, which is also the order an
// owner actually reads in:
//
//   1. the reply         , what I'm saying          (rendered above this, in the bubble)
//   2. the plan steps     , what I did / what's next (rendered above this, in the bubble)
//   3. who's nearby      , partners, if we looked
//   4. the breakdown     , market picture + phased strategy, COLLAPSED by default
//   5. your move         , where the mission stands, and the one button that continues it
//
// Sections are omitted entirely when empty. An empty heading is worse than no heading: it
// implies we looked and found nothing.
//
// Why the breakdown is collapsed: the market "who ranks near you" table and the phased
// strategy appear on nearly every growth answer and are long. Shown in full every time,
// they bury the actionable part (the steps and the nearby partners) under a wall the owner
// has to sit and read. Collapsed, the answer stays scannable and the detail is one click
// away for when they want it.

import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react";
import MarketReport from "@/components/MarketReport";
import PartnerPicks from "@/components/PartnerPicks";
import MissionTrack, { type ActOpts, type MissionPayload } from "@/components/MissionTrack";
import { Button } from "@/components/ui/button";

export type CrewAnswerPayload = {
  market?: any;
  partners?: { mode: "partner" | "customer"; partners: any[] };
  strategy?: any;
  mission?: MissionPayload;
  // Set when the breakdown was carried over from an EARLIER growth turn (this card didn't
  // compute its own), as an epoch ms. Drives the "· as of <date>" label so a re-shown standing
  // is honest about its age. Absent on the turn that actually produced the breakdown.
  breakdownAsOf?: number;
  // Nearby co-marketing partners carried over from an earlier turn. Rendered INSIDE the
  // collapsed breakdown (not the prominent visible carousel that `partners` gets), so the
  // "who to reach" context rides along on every card without a stale action list dominating it.
  breakdownPartners?: { mode: "partner" | "customer"; partners: any[] };
  /**
   * What the owner can press to continue from this answer.
   *
   * Composed server-side and pinned to a real handler, so pressing one runs exactly what
   * was offered, see server/nextMoves.ts. These used to be printed as `Say "…"`, which
   * asked the owner to retype a sentence the crew had already written.
   */
  offers?: Array<{ label: string; prompt: string }>;
};

export default function CrewAnswer({
  payload,
  onAct,
  busy,
}: {
  payload: CrewAnswerPayload;
  onAct: (prompt: string, opts?: ActOpts) => void;
  busy: boolean;
}) {
  // NOTE: `strategy` (the researched plan) is no longer rendered here, it's lifted to the top
  // of the answer in Dashboard.tsx, directly under the verdict/tiles, so the plan leads and the
  // tool-offers fall below it. This component now carries the awareness + continuation only.
  const { market, partners, mission, breakdownAsOf, breakdownPartners, offers } = payload ?? {};
  const [showBreakdown, setShowBreakdown] = useState(false);
  if (!market && !partners?.partners?.length && !mission && !breakdownPartners?.partners?.length && !offers?.length) return null;

  const asOf = breakdownAsOf
    ? new Date(breakdownAsOf).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : "";

  // What sits inside the collapsed section, the market table, the carried partner list, and the
  // strategy. The toggle is labelled from whatever's actually present so it never over-promises.
  const hasCarriedPartners = !!breakdownPartners?.partners?.length;
  // ⚠️ The strategy is NOT part of the breakdown any more.
  //
  // "Give me a growth strategy" produced a reply that described a plan and then hid the
  // plan behind a toggle reading "See the full growth strategy", the owner asked for the
  // one thing the card refused to show. The heavy standing reference (the competitor league
  // table, the carried partner list) still collapses, because that is context the owner did
  // not ask for on this turn.
  const hasBreakdown = !!market || hasCarriedPartners;
  const bits = [
    market ? "where you stand vs nearby competitors" : "",
    hasCarriedPartners ? "nearby partners to reach" : "",
  ].filter(Boolean);
  // parse-only: joining our own labels
  const seeLabel = "See " + bits.join(", ").replace(/, ([^,]+)$/, " & $1");

  return (
    <div className="space-y-3 mt-2">
      {/* Nearby partners stay visible, a short, useful "who to reach" list, not a wall. */}
      {!!partners?.partners?.length && (
        <PartnerPicks partners={partners.partners} mode={partners.mode === "customer" ? "customer" : "partner"} />
      )}
      {/* The heavy analysis, market league table + phased strategy, collapsed by default,
          behind a clearly-labelled row so it's obvious what opening it reveals. */}
      {hasBreakdown && (
        <div>
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 hover:bg-muted/40 px-3 py-2 text-xs font-medium text-foreground/80 transition-colors"
          >
            <span>
              {showBreakdown ? "Hide the breakdown" : `${seeLabel}${asOf ? ` · as of ${asOf}` : ""}`}
            </span>
            {showBreakdown ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
          </button>
          {showBreakdown && (
            <div className="mt-2 space-y-3">
              {market && <MarketReport report={market} onAct={onAct} busy={busy} />}
              {hasCarriedPartners && (
                <PartnerPicks
                  partners={breakdownPartners!.partners}
                  mode={breakdownPartners!.mode === "customer" ? "customer" : "partner"}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Last, always visible, what happens next. This should be the thing still on screen
          when the owner stops reading. */}
      {mission && <MissionTrack mission={mission} onAct={onAct} busy={busy} />}

      {/* The offer, as something to press rather than something to retype. `onAct` sends
          straight to the crew, it does NOT fill the composer, because a button that
          silently types for you and waits is just a slower way to type.

          Capped at two: a third option turns an offer into a decision, and the whole point
          is to make the obvious next step one click rather than a choice. */}
      {/* The proactive half of the answer. These were 28px chips at the very bottom of a
          long card, present, but reading as an afterthought rather than as the crew
          offering to carry on. The mockup puts the next move at full button weight under
          a label, because "what happens next" is the half of the reply the owner acts on. */}
      {!!offers?.length && (
        <div className="pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
            Want me to carry on?
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {offers.map((o, i) => (
              <Button
                key={o.prompt}
                size="sm"
                // First is the recommended one; a second equally-loud button is a fork.
                variant={i === 0 ? "default" : "outline"}
                className="h-9 text-[13px] font-semibold"
                disabled={busy}
                onClick={() => onAct(o.prompt)}
                title={o.prompt}
              >
                {o.label}
                {i === 0 && <ArrowRight className="w-3.5 h-3.5 ml-1.5" />}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
