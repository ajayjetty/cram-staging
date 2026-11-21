/**
 * A DEAL'S ONE STAGE (L29, the owner's design 10-22): one stored stage per deal (deals.stage), one fixed list per kind of deal,
 * one function that moves it on events, one label map every screen, answer and card reads. Web, phone and server import this
 * file; it imports nothing.
 *
 *   tenant lease (tenant_rep):                     prospect, touring, offer, negotiating, terms_agreed, closing, won, lost
 *   a listing (listing_lease, listing_sale) and
 *   the companies' deals on it:                    prospect, marketing, offer, negotiating, terms_agreed, closing, won, lost
 *   purchase (buyer_rep):                          prospect, offer_drafted, negotiating, under_contract, closing, won, lost
 *   management:                                    prospect, active, ended
 *
 * The outcome is only won or lost; an archived deal is its own mark (deals.archivedAt), not an outcome.
 * "engaged" and "closed" are the words stored before migration 0119: they are read as the stage they were (legacyStage) and
 * never written. Pure.
 */

export const DEAL_KIND_LIST = ["listing_lease", "listing_sale", "tenant_rep", "buyer_rep", "management"] as const;
type Kind = (typeof DEAL_KIND_LIST)[number];

/** Every stage any kind takes, in no kind's order. */
export const STAGE_WORDS = ["prospect", "touring", "marketing", "offer", "offer_drafted", "negotiating", "terms_agreed", "under_contract", "closing", "won", "lost", "active", "ended"] as const;
export type Stage = (typeof STAGE_WORDS)[number];
/** The words stored before 0119, read as the stage they were and never written. */
export const LEGACY_STAGE_WORDS = ["engaged", "closed"] as const;

/** Each kind's own stages, in order. */
export const STAGE_LIST: Record<Kind, readonly Stage[]> = {
  tenant_rep: ["prospect", "touring", "offer", "negotiating", "terms_agreed", "closing", "won", "lost"],
  listing_lease: ["prospect", "marketing", "offer", "negotiating", "terms_agreed", "closing", "won", "lost"],
  listing_sale: ["prospect", "marketing", "offer", "negotiating", "terms_agreed", "closing", "won", "lost"],
  buyer_rep: ["prospect", "offer_drafted", "negotiating", "under_contract", "closing", "won", "lost"],
  management: ["prospect", "active", "ended"],
};

/** THE ONE LABEL MAP: each stage as every screen, answer and card says it. */
export const STAGE_LABEL: Record<Stage, string> = {
  prospect: "Prospect", touring: "Touring", marketing: "Marketing", offer: "Offer", offer_drafted: "Offer drafted",
  negotiating: "Negotiating", terms_agreed: "Terms agreed", under_contract: "Under contract", closing: "Closing",
  won: "Won", lost: "Lost", active: "Active", ended: "Ended",
};

const kindOf = (kind: string | null | undefined): Kind => ((DEAL_KIND_LIST as readonly string[]).indexOf(String(kind)) >= 0 ? kind as Kind : "tenant_rep");

/**
 * A STORED STAGE AS THE STAGE IT IS: a word of the lists as it is; one stored before 0119 as what it was ("closed" won, or on a
 * management deal active; "engaged" a prospect, on a listing marketing, on a management deal active). Typed values only. Pure.
 */
export function stageNow(kind: string | null | undefined, stored: string | null | undefined): Stage {
  const k = kindOf(kind);
  const s = String(stored ?? "prospect");
  if (s === "closed") return k === "management" ? "active" : "won";
  if (s === "engaged") return k === "listing_lease" || k === "listing_sale" ? "marketing" : k === "management" ? "active" : "prospect";
  if ((STAGE_WORDS as readonly string[]).indexOf(s) >= 0) {
    // A word of another kind's list (stored before 0119: touring on a listing, under contract on a sale listing): its place here.
    if ((STAGE_LIST[k] as readonly string[]).indexOf(s) >= 0) return s as Stage;
    if (s === "touring") return k === "buyer_rep" ? "prospect" : "marketing";
    if (s === "under_contract") return "closing";
    if (s === "marketing") return "prospect";
    if (s === "active") return k === "management" ? "active" : "prospect";
    if (s === "ended") return "lost";
    return k === "management" ? "active" : "prospect";
  }
  return "prospect";
}

/** Won: signed (stored "closed" before 0119). Pure. */
export const isWonStage = (s: string | null | undefined): boolean => s === "won" || s === "closed";
/** Lost. Pure. */
export const isLostStage = (s: string | null | undefined): boolean => s === "lost";
/** Over: won, lost, or a management deal ended. An active management deal is in play. Pure. */
export const isEndedStage = (s: string | null | undefined): boolean => isWonStage(s) || isLostStage(s) || s === "ended";
/** The stages a deal of no kind in particular is over at, for a query's "not in" (with the word stored before 0119). */
export const ENDED_STAGE_WORDS = ["won", "lost", "ended", "closed"] as const;

/** A stage in his words, by the one label map. Pure. */
export function stageLabel(kind: string | null | undefined, stored: string | null | undefined): string {
  return STAGE_LABEL[stageNow(kind, stored)];
}

/** Whether a stage is on a kind's own list. Pure. */
export const onListOf = (kind: string | null | undefined, stage: string): boolean => (STAGE_LIST[kindOf(kind)] as readonly string[]).indexOf(stage) >= 0;

/**
 * WHAT HAPPENED ON A DEAL, TYPED: the events that move its stage.
 *   showing        a tour held
 *   our_draft      our offer or letter drafted, not sent
 *   round          an offer or a counter on the table (sent by us, or theirs)
 *   agreed         the terms agreed (a round accepted or settled)
 *   closing        the closing started
 *   signed         signed (closed won)
 *   lost           lost, or a competing deal signed
 *   engaged        his agreement with the client signed (a lead signed)
 */
export type DealEvent = "showing" | "our_draft" | "round" | "agreed" | "closing" | "signed" | "lost" | "engaged";

/**
 * THE ONE FUNCTION THAT MOVES A STAGE ON AN EVENT: the stage the event puts the deal at, or null when it does not move it (the
 * deal is past it already, or over: a won, lost or ended deal moves only by a reopen). Forward only, on the kind's own list. Pure.
 */
export function stageAfter(kind: string | null | undefined, stored: string | null | undefined, event: DealEvent): Stage | null {
  const k = kindOf(kind);
  const now = stageNow(k, stored);
  const list = STAGE_LIST[k];
  const purchase = k === "buyer_rep";
  const target: Stage | null =
    event === "signed" ? (k === "management" ? "active" : "won")
      : event === "lost" ? (k === "management" ? "ended" : "lost")
        : event === "showing" ? (k === "tenant_rep" ? "touring" : null)
          : event === "our_draft" ? (purchase ? "offer_drafted" : k === "management" ? null : "offer")
            : event === "round" ? (k === "management" ? null : "negotiating")
              : event === "agreed" ? (purchase ? "under_contract" : k === "management" ? "active" : "terms_agreed")
                : event === "closing" ? (k === "management" ? null : "closing")
                  : event === "engaged" ? (k === "listing_lease" || k === "listing_sale" ? "marketing" : k === "management" ? "active" : null)
                    : null;
  if (!target || target === now) return null;
  // Over is over: only a reopen moves it (and the close's own won and lost are the close's).
  if (isEndedStage(now)) return null;
  if (event === "signed" || event === "lost") return target;
  const at = (list as readonly string[]).indexOf(now), to = (list as readonly string[]).indexOf(target);
  return to > at ? target : null;
}
