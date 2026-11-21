/**
 * WHAT IS WRONG WITH A DEAL, AND ITS NEXT STEP, FOR THE DEALS BOARD (the owner's phone redesign, 10-22: "each deal's card with its
 * next step and flags"). Read from typed facts only: the deal its space went to (lostToDealId), its space leased to someone else or
 * taken off the market (deals.spaceGoneAs and spaceGoneOn, 0127, written by spaceGone.ts), the listing it is on no longer in
 * his newest export (listings.notInFileAt), the listing agreement's end day (agreementEnd), and his open steps tied to the deal
 * by its #id (tasks.dealId), with their due days. Each flag a typed kind and its line in his words, dates said as a person
 * writes them. Nothing here writes. Pure but for the clock and zone it is given.
 */

import { dealOpen } from "./deal";

export type DealFlagKind = "space_went_to" | "space_gone" | "listing_not_in_export" | "listing_not_in_latest" | "listing_stale" | "agreement_ended" | "step_overdue";
export type DealFlag = { kind: DealFlagKind; line: string };
export type NextStep = { line: string; on: string | null };

/** A day, YYYY-MM-DD, in a zone. */
export function dayIn(tz: string, at: Date): string {
  return at.toLocaleDateString("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
}

/** "Oct 24", with the year when it is not this year's. Pure. */
export function shortDay(day: string, today: string): string {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}), timeZone: "UTC" });
}

/**
 * THE DEAL'S NEXT STEP AS ITS ROW READS IT (Flow 11, 10-23; dealNextStep.ts: the soonest open step or upcoming booking, read in SQL), with
 * its day in his zone. Null with none.
 */
export function nextOfRead(row: { nextStep?: string | null; nextStepAt?: string | Date | null }, tz: string, today: string): (NextStep & { day: string | null }) | null {
  if (!row.nextStep) return null;
  const day = row.nextStepAt ? dayIn(tz, new Date(row.nextStepAt)) : null;
  return { line: row.nextStep, on: day ? shortDay(day, today) : null, day };
}

/** The flags of one deal, from its typed facts. */
export function flagsOf(
  deal: { kind: string | null; stage: string; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; lostToDealId?: number | null; agreementEnd?: string | Date | null; spaceGoneAs?: string | null; spaceGoneOn?: string | Date | null },
  facts: { lostToTitle: string | null; listingNotInFileAt: Date | string | null; next: { day: string | null } | null; tz: string; today: string;
    /** Plan item a: the day of the newer report covering its listing that does not list it; its listing's newest reading; his weeks to stale. */
    listingNotInLatestSince?: string | null; listingLastSeenAt?: Date | string | null; staleWeeks?: number },
): DealFlag[] {
  const out: DealFlag[] = [];
  const open = dealOpen(deal);
  if (deal.lostToDealId) out.push({ kind: "space_went_to", line: facts.lostToTitle ? `The space went to ${facts.lostToTitle}` : "The space went to another deal" });
  if (deal.spaceGoneAs) {
    const on = deal.spaceGoneOn ? String(deal.spaceGoneOn instanceof Date ? deal.spaceGoneOn.toISOString() : deal.spaceGoneOn).slice(0, 10) : null;
    out.push({ kind: "space_gone", line: `The space was ${deal.spaceGoneAs === "leased" ? "leased" : "taken off the market"}${on ? ` ${shortDay(on, facts.today)}` : ""}` });
  }
  if (facts.listingNotInFileAt) out.push({ kind: "listing_not_in_export", line: `Its listing is not in your newest export, since ${shortDay(dayIn(facts.tz, new Date(facts.listingNotInFileAt)), facts.today)}` });
  // NOT IN THE LATEST REPORT, UNCONFIRMED (plan item a): a newer report covering it does not list it; never said as leased.
  if (open && facts.listingNotInLatestSince) out.push({ kind: "listing_not_in_latest", line: `Its listing is not in your latest report since ${shortDay(String(facts.listingNotInLatestSince).slice(0, 10), facts.today)}, unconfirmed: check with the listing broker` });
  // STALE (plan item a): its listing not seen in a report for his weeks (4).
  if (open && facts.listingLastSeenAt && facts.staleWeeks && !facts.listingNotInLatestSince) {
    const weeks = Math.floor((new Date(`${facts.today}T12:00:00Z`).getTime() - new Date(facts.listingLastSeenAt).getTime()) / (7 * 864e5));
    if (weeks >= facts.staleWeeks) out.push({ kind: "listing_stale", line: `Its listing has not been in a report for ${weeks} weeks` });
  }
  const end = deal.agreementEnd ? String(deal.agreementEnd instanceof Date ? deal.agreementEnd.toISOString() : deal.agreementEnd).slice(0, 10) : null;
  if (open && end && end < facts.today) out.push({ kind: "agreement_ended", line: `The listing agreement ended ${shortDay(end, facts.today)}` });
  if (open && facts.next?.day && facts.next.day < facts.today) out.push({ kind: "step_overdue", line: `The next step was due ${shortDay(facts.next.day, facts.today)}` });
  return out;
}
