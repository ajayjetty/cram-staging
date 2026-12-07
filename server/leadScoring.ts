/**
 * WHICH LEADS ARE LIKELY TO BECOME DEALS, FROM WHAT WAS KNOWN AT THE TIME. The same learner as deal scoring (dealScoring.ts
 * scoreHistories), with the same rule: a lead is read as it stood `snapshotDays` after it was added, from records dated at or
 * before that moment, and never from anything filled in once it became a deal.
 *
 * A lead is a contact. It "converts" when it is first put on a deal. One that has not converted within `windowDays` of being
 * added counts as not converted; one younger than that, and not yet on a deal, is open and is scored. Pure.
 */
import { scoreHistories, type Options, type ScoreResult, type Scorable } from "./dealScoring";

export type LeadHistory = Scorable & {
  kind: string | null;
  source: string | null;
  /** Each change to the contact on the record of changes: when, and which fields it set. */
  edits: Array<{ at: Date; fields: string[] }>;
  tasks: Date[];
  notes: Date[];
  /** Messages sent to the contact's address or number. */
  sends: Date[];
};

const DAY = 86_400_000;

/** A lead as it stood at `at`, from records dated at or before it. Pure. */
export function leadFactsAt(h: LeadHistory, at: Date): Record<string, number | string> {
  const t = at.getTime();
  const seen = (d: Date) => d.getTime() <= t;
  const edits = h.edits.filter((e) => seen(e.at));
  const set = new Set(edits.flatMap((e) => e.fields));
  return {
    daysKnown: Math.max(0, (t - h.openedAt.getTime()) / DAY),
    edits: edits.length,
    tasks: h.tasks.filter(seen).length,
    notes: h.notes.filter(seen).length,
    sends: h.sends.filter(seen).length,
    hasEmail: set.has("email") ? 1 : 0,
    hasPhone: set.has("phone") ? 1 : 0,
    // rule4-ok: a blank kind or source is its own category to the model, said as not stated; never shown as a value
    kind: h.kind ?? "not stated",
    // rule4-ok: a blank kind or source is its own category to the model, said as not stated; never shown as a value
    source: h.source ?? "not stated",
  };
}

/** Leads with their outcome set from when, if ever, they were first put on a deal. Pure. */
export function withOutcome<H extends Omit<LeadHistory, "endedAt" | "won"> & { firstDealAt: Date | null }>(leads: H[], now: Date, windowDays: number): LeadHistory[] {
  return leads.map(({ firstDealAt, ...l }) => {
    const deadline = l.openedAt.getTime() + windowDays * DAY;
    if (firstDealAt && firstDealAt.getTime() <= deadline) return { ...l, endedAt: firstDealAt, won: true } as LeadHistory;
    if (now.getTime() > deadline) return { ...l, endedAt: new Date(deadline), won: false } as LeadHistory;
    return { ...l, endedAt: null, won: null } as LeadHistory;
  });
}

export function scoreLeads(history: LeadHistory[], o: Options = {}): ScoreResult {
  return scoreHistories(history, leadFactsAt, o, { finished: "lead with a known outcome", finishedPlural: "leads with a known outcome", outcomes: "converted and not converted", item: "lead" });
}
