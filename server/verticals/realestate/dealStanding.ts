/**
 * WHERE A DEAL STANDS, AS ONE FACT, AND WHAT IT IS CALLED (a tester's live case, 10-07: "who has
 * the <street> listing" got "three open deals" when the listing's own deal and one company's were
 * closed and the other company's was lost; the team read named them with no stage, and two of
 * the names were "(Corliss Audio)" with nothing before the parentheses).
 *
 * Every tool that names deals on a building or a listing says each one's standing from here:
 *
 *   lost               deals.stage is lost, or it was closed with a lost or withdrawn outcome
 *   closed won         deals.stage is closed; or its stage track is at its closing step
 *   signed             its stage track is at a signed step or past it, short of closed
 *   under negotiation  deals.stage is negotiating or under contract; or the track is at a
 *                      negotiating step (LOI, offers, terms, lease drafted, redlines, contract)
 *   open               anything else still in the book
 *
 * and the group a list puts it in: open (open, under negotiation), closed (signed, closed won),
 * lost. Exact comparisons of stored keys; no words are read for meaning. Pure.
 */
import { isLostStage, isWonStage, stageNow } from "../../../shared/dealStage";

export type StandingSay = "open" | "under negotiation" | "signed" | "closed won" | "lost";
export type StandingGroup = "open" | "closed" | "lost";
export type Standing = { say: StandingSay; group: StandingGroup };

const GROUP_OF: Record<StandingSay, StandingGroup> = {
  open: "open", "under negotiation": "open", signed: "closed", "closed won": "closed", lost: "lost",
};
/** The stages that are the negotiation, on the one list (L29). Data. */
const NEGOTIATING_STAGES = new Set(["offer", "offer_drafted", "negotiating", "terms_agreed", "under_contract", "closing"]);

/**
 * The standing of one deal, FROM ITS ONE STAGE ONLY (L29, shared/dealStage.ts: the working list of steps no longer decides it, so
 * the board, the status and this never disagree): won, lost (or ended), under negotiation, or open. Pure.
 */
export function dealStanding(d: { stage: string; outcome?: string | null; stageTrack?: unknown; kind?: string | null }): Standing {
  const at = (say: StandingSay): Standing => ({ say, group: GROUP_OF[say] });
  const stage = stageNow(d.kind ?? null, d.stage);
  if (isLostStage(stage) || stage === "ended") return at("lost");
  if (isWonStage(stage)) return at("closed won");
  if (NEGOTIATING_STAGES.has(stage)) return at("under negotiation");
  return at("open");
}

/** Whether the deal is still open work: open or under negotiation. Pure. */

// parse-only: a title that is nothing but "(Company)", the company kept.
const ONLY_COMPANY = /^\(([^()]*)\)$/;

/**
 * A deal's name as the owner reads it. A title with nothing before its parentheses ("(Corliss
 * Audio)"), or no title at all, reads as the address with the company, the address, or the
 * company; with none of those, "deal #<id>". Any other title is kept as it is. Pure.
 */
export function dealName(title: string | null | undefined, on: { id?: number; address?: string | null; company?: string | null } = {}): string {
  const t = String(title ?? "").trim();
  const only = ONLY_COMPANY.exec(t);
  if (t && !only) return t;
  const company = (only?.[1] ?? "").trim() || String(on.company ?? "").trim();
  const address = String(on.address ?? "").trim();
  if (address && company) return `${address} (${company})`;
  return address || company || (on.id != null ? `deal #${on.id}` : "a deal with no name");
}

/** Deals put in their groups, open first, then closed, then lost; each group in the order given. Pure. */
export function byStanding<T extends { stage: string; outcome?: string | null; stageTrack?: unknown }>(rows: T[]): Array<{ group: StandingGroup; rows: T[] }> {
  const order: StandingGroup[] = ["open", "closed", "lost"];
  return order.map((group) => ({ group, rows: rows.filter((r) => dealStanding(r).group === group) })).filter((g) => g.rows.length > 0);
}

/** How a group is headed in a list. Data. */
export const GROUP_HEAD: Record<StandingGroup, string> = {
  open: "Open (in play)",
  closed: "Closed (signed or closed won)",
  lost: "Lost",
};
