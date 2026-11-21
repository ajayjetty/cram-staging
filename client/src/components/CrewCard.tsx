// The assistant's answer card: one reply, one crew panel behind an arrow.
//
// Shape comes from the planning mockup (`Next Phase - Planning Phase/
// new-assistant-ui-and-proposed-answer-format.html`). Two rules from that work are load
// bearing and easy to undo by accident:
//
//  1. **Jett answers everything.** Whatever the job, the owner talks to one person and the
//     crew works behind him. Maya/Theo/Ana/Rio are named INSIDE the panel, never as the
//     voice of the reply.
//  2. **One bordered container, not three.** The reply, the arrow and the crew panel own no
//     border and no radius of their own. Three separately-bordered boxes was the first
//     attempt: the crew list is taller than a short reply, so it hung below the message like
//     a ledge and the rounded corners stopped meeting. Columns inside one card cannot
//     disagree about height or shape.
//
// The panel is collapsed by default: what the crew DID is a receipt, and only the part that
// needs the owner belongs in front of them.

import { useState, type ReactNode } from "react";
import { ChevronRight, Users } from "lucide-react";
import { CREW, type CrewMember } from "@shared/crew";
import { CrewAvatar } from "@/components/CrewAvatar";

const JETT: CrewMember | undefined = CREW.find((m) => m.id === "jett");

export default function CrewCard({
  time,
  children,
  crew,
  crewCount,
  checkedCount,
  crewOpen,
}: {
  /** Rendered under the header, the reply and anything that needs the owner. */
  children: ReactNode;
  time?: string | number | Date;
  /** "What each agent did". Omitted entirely when there is nothing to show, an empty
   *  panel behind an arrow is worse than no arrow, because the owner opens it once and
   *  learns the arrow is a lie. */
  crew?: ReactNode;
  crewCount?: number;
  /** How many sources were consulted before answering. Renders the receipt line. */
  checkedCount?: number;
  /**
   * Start with the crew panel open.
   *
   * Right for a run report and wrong for everything else. On an ordinary reply the panel is
   * a receipt you consult; on a report of a five-step run it IS the answer, four ticks and
   * one amber line, the whole run readable at a glance. Behind an arrow, the owner reads
   * the prose, sees no accounting, and has to discover that a column exists.
   */
  crewOpen?: boolean;
}) {
  const [open, setOpen] = useState(!!crewOpen);
  const hasCrew = !!crew && (crewCount === undefined || crewCount > 0);

  return (
    <div className="flex-1 min-w-0 w-full">
      <div className="flex items-center gap-2 mb-1">
        {JETT ? <CrewAvatar member={JETT} size={22} /> : null}
        <span className="text-xs font-medium text-foreground">Jett</span>
        <span className="text-xs text-muted-foreground">· Account Manager</span>
        {time && (
          <span className="text-xs text-muted-foreground/50">
            {new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
      </div>

      <div
        className={`flex items-stretch overflow-hidden rounded-xl border bg-card transition-colors
          max-h-[calc(100vh-12rem)] ${open ? "border-primary/40" : "border-border"} max-md:flex-col max-md:max-h-none`}
      >
        <div className={`${crewOpen ? "flex-[1_1_48%]" : "flex-[1_1_58%]"} min-w-0 overflow-y-auto px-6 py-5 text-sm leading-relaxed break-words [overflow-wrap:anywhere]`}>
          {children}
          {/* The receipt line. Lives here rather than in the caller because opening the
              panel is this component's state, and a "see what I read" that cannot open
              what it names would be worse than not offering it. */}
          {hasCrew && !!checkedCount && (
            <div className="mt-3 text-[11px] text-muted-foreground">
              Checked {checkedCount} source{checkedCount === 1 ? "" : "s"}.{" "}
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="text-primary hover:underline font-medium"
              >
                See what I read
              </button>
            </div>
          )}
        </div>

        {hasCrew && (
          <>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              title="See what each agent did"
              className={`shrink-0 w-11 flex flex-col items-center justify-center gap-2 border-l bg-muted/30 transition-colors
                max-md:w-auto max-md:flex-row max-md:border-l-0 max-md:border-t max-md:py-2
                ${open ? "border-l-primary/40 text-primary bg-primary/10 max-md:border-t-primary/40" : "border-l-border text-muted-foreground hover:text-foreground hover:bg-primary/5"}`}
            >
              <ChevronRight
                className={`w-4 h-4 transition-transform ${
                  open ? "rotate-180 max-md:-rotate-90" : "max-md:rotate-90"
                }`}
              />
              <span className="text-[10px] font-bold uppercase tracking-wider [writing-mode:vertical-rl] rotate-180 max-md:[writing-mode:horizontal-tb] max-md:rotate-0">
                the crew
              </span>
            </button>

            {/* Wider on a run report: that panel carries four sources AND a row per step,
                and at 42% each finding wrapped onto three lines, the column that exists to
                be scanned became the hardest thing on the card to read. */}
            {open && (
              <div className={`${crewOpen ? "flex-[1_1_52%]" : "flex-[1_1_42%]"} min-w-0 overflow-y-auto px-5 py-5 border-l border-primary/40 bg-card max-md:border-l-0 max-md:border-t max-md:border-t-primary/40`}>
                <div className="flex items-center gap-2 text-xs font-bold mb-2.5">
                  <Users className="w-3.5 h-3.5 text-primary" /> What each agent did
                </div>
                {crew}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
