import { safeZone } from "../../timezone";
/**
 * EACH DEAL SHOWS ITS OWN STAGES (the owner approved, 10-06).
 *
 * The stage lists are data, one per kind of deal. A deal's place on its list is Claude's to set
 * (the deal's op set_stage) when a real event happens, with a one-line reason, and the owner's to move back
 * from the deal page or by asking. Code only checks that the stage is on that deal's list, keeps
 * it with its full history, and shows it. Nothing here reads words for meaning; nothing moves a
 * stage on its own.
 *
 * Kept on the deal as typed columns and rows of its own (step 6, 10-19; dealTrackStore.ts; it was the JSON value
 * deals.stageTrack, migration 0025): the step, and its moves [{ stage, at, reason, by: "claude" | "owner" }], newest last.
 *
 * Separate from `deals.stage` (prospect, negotiating, closed, lost...), which is the book's
 * coarse state that lists, filters and closings read. This is the working track.
 *
 * Pure: no database here (the deal's op track writes it: entities/dealOps.ts moveTrack).
 */
import { dealPaper, isPurchaseKind } from "../../../shared/dealWords";
import { isEndedStage, isWonStage, stageLabel, stageNow } from "../../../shared/dealStage";

type StageStep = { key: string; label: string };
type TrackName = "tenant_lease" | "tenant_purchase" | "landlord_listing" | "property_management";

const TRACKS: Record<TrackName, { label: string; steps: StageStep[] }> = {
  tenant_lease: {
    label: "tenant lease",
    steps: [
      { key: "needs", label: "Needs taken" },
      { key: "survey", label: "Survey" },
      { key: "tours", label: "Tours" },
      { key: "loi", label: "LOI back and forth" },
      { key: "terms_agreed", label: "Terms agreed" },
      { key: "lease_drafted", label: "Lease drafted" },
      { key: "redlines", label: "Redlines" },
      { key: "signed", label: "Signed" },
      { key: "delivery", label: "Delivery and rent start" },
      { key: "closed", label: "Closed" },
    ],
  },
  tenant_purchase: {
    label: "purchase",
    steps: [
      { key: "offer", label: "Offer" },
      { key: "contract", label: "Contract and disclosures" },
      { key: "due_diligence", label: "Due diligence" },
      { key: "close_of_escrow", label: "Close of escrow" },
    ],
  },
  landlord_listing: {
    label: "listing",
    steps: [
      { key: "listing_agreement", label: "Listing agreement" },
      { key: "package", label: "Package (NDA first if off-market)" },
      { key: "marketing", label: "Marketing" },
      { key: "offers", label: "Offers" },
      { key: "loi", label: "LOI" },
      { key: "lease_or_contract", label: "Lease or contract" },
      { key: "signed", label: "Signed" },
    ],
  },
  property_management: {
    label: "property management",
    steps: [
      { key: "onboarding", label: "Onboarding" },
      { key: "active", label: "Active" },
    ],
  },
};

/**
 * Which list each deal kind follows (the kinds in deals.ts DEAL_KINDS). A sale listing follows the
 * listing track, as a lease listing does: its "lease or contract" step is the purchase contract.
 */
const TRACK_OF_KIND: Record<string, TrackName> = {
  tenant_rep: "tenant_lease",
  buyer_rep: "tenant_purchase",
  listing_lease: "landlord_listing",
  listing_sale: "landlord_listing",
  management: "property_management",
};

export function trackOf(kind: string | null | undefined): { name: TrackName; label: string; steps: StageStep[] } | null {
  const name = TRACK_OF_KIND[String(kind ?? "")];
  if (!name) return null;
  // A SALE LISTING'S PAPER IS A PURCHASE OFFER AND A PURCHASE CONTRACT (the owner, 10-10: "why would there be lease
  // on something else?"). It follows the listing's list of stages, whose two paper stages were written in a
  // lease's words for both kinds: on a listing for sale they read "LOI" and "Lease or contract". The stage's key
  // and its place are the same; only what it is CALLED follows the deal's stored kind (shared/dealWords.ts
  // dealPaper, the same name the deal's buttons use).
  if (name === "landlord_listing" && isPurchaseKind(kind)) {
    const paper = dealPaper(kind).name;
    return { name, label: TRACKS[name].label, steps: TRACKS[name].steps.map((s) => (s.key === "loi" ? { ...s, label: `${paper[0].toUpperCase()}${paper.slice(1)}` } : s.key === "lease_or_contract" ? { ...s, label: "Purchase contract" } : s)) };
  }
  return { name, ...TRACKS[name] };
}

/** Who moved it: Claude, the owner, or "deal": carried from the deal's own stage (deals.stage) by STEP_OF_STAGE. */
export type StageMove = { stage: string; at: string; reason: string; by: "claude" | "owner" | "deal" };
/** Their full agreement read against the agreed terms (the round's op from_file with agreement: true): the upload, by its id, and when. */
/** `scanned`: their agreement was a scan, its terms read off its pages by Claude (documentLimits SCAN_CHECK). */
export type AgreementRead = { uploadId: number; fileName: string; at: string; scanned?: true };
/**
 * A SHOWING ON A COMPANY'S OWN DEAL (R11, the owner's go 10-12: the realtor's "the restaurant toured" on a company's deal
 * on his listing had nowhere to go; Claude opened a second record for the company on a vacancy). Held or ahead. `at` is
 * the moment it was or will be; `day` alone when only its day was said; neither when he did not say when it was held,
 * and it is said as not known, never a day made up. `on` is the day it was recorded. dealShowings.ts writes it.
 */
/** `attendees`: who attends, by contact id (one of the deal's parties or a person tied to a company party), with the name on file when booked. */
/**
 * A showing on a deal. `cancelled` and `no_show` (G3.6): its calendar entry was cancelled or missed by a door of the calendar
 * (change_record, the Appointments screen), and the showing followed it; kept, never removed.
 */
export type DealShowing = { id: number; status: "held" | "booked" | "cancelled" | "no_show"; at?: string; day?: string; on: string; feedback?: string; appointmentId?: number; attendees?: Array<{ contactId: number; name: string }> };
export type StageTrack = { stage: string | null; history: StageMove[]; agreementRead?: AgreementRead;
  /** The deal's pipeline stage at the moment it was closed or marked lost (deals.ts setDealStage): where a reopen puts it back. */
  closedFrom?: string;
  /** The deal's showings, oldest first (DealShowing). Kept through every stage write: each one reads the record whole. */
  showings?: DealShowing[];
  /**
   * HIS STATUS FOR THE DEAL, IN HIS WORDS (the realtor's #3744, 10-15: "qualified prospect, tour requested" on a
   * company's deal on his listing went into a memory note). Typed by Claude through the deal's stage op, kept as
   * said with the moment it was set; the deal's status view says it. No stage is read from it.
   */
  status?: DealStatusSaid;
  /** The statuses a close replaced (deals.ts setDealStage), oldest first, each with when it was replaced: kept, never wiped. */
  statusHistory?: Array<DealStatusSaid & { until: string }>;
  /**
   * THE TIES OF A SIGNING ON A LISTING, TYPED (the desk, 10-15: the listing's own deal and the company's deal that let it
   * were tied only by a line of words in the notes). On the listing's own deal, the deal whose signing let the space;
   * on that deal, the listing's own deal. Written at a signing (entities/dealSigning.ts tieSigning), taken off when it falls through.
   */
  letDealId?: number;
  listingId?: number;
  /**
   * ON A COMPANY'S DEAL A SIGNING CLOSED AS LOST: the deal whose signing took the space (deals rebuilt on the descriptions,
   * 10-18; it was a "Lost: leased to ..." line in the notes). Read when that signing falls through, to name the deals it freed.
   */
  lostToDealId?: number;
  /**
   * THE DEAL'S NAME IS THE CLIENT AND THE AREA, UNTIL IT HAS AN ADDRESS (the test lane's B01, 10-16: a buyer's deal kept
   * "Quade Fixture Works - Hayward / San Leandro" after its building was known). Set by the deal's open op on a deal opened with no
   * address; the write that first gives it a building names it by the address and keeps `titleFollowedAddress`. A name
   * he gives it himself takes it off: his names never change.
   */
  titleFrom?: "client_area";
  titleFollowedAddress?: { from: string; to: string; at: string } };
type DealStatusSaid = { said: string; at: string };

/** The showings kept on a deal's stored record, read defensively: a broken entry is left out. Pure. */
function readShowings(v: unknown): DealShowing[] {
  const list = Array.isArray(v) ? v : [];
  return list.filter((x): x is DealShowing => !!x && typeof x === "object" && typeof (x as DealShowing).id === "number" && ["held", "booked", "cancelled", "no_show"].indexOf(String((x as DealShowing).status)) >= 0 && typeof (x as DealShowing).on === "string")
    .map((x) => ({ id: x.id, status: x.status, on: x.on, ...(typeof x.at === "string" && x.at ? { at: x.at } : {}), ...(typeof x.day === "string" && x.day ? { day: x.day } : {}),
      ...(typeof x.feedback === "string" && x.feedback ? { feedback: x.feedback } : {}), ...(typeof x.appointmentId === "number" ? { appointmentId: x.appointmentId } : {}),
      ...((() => { const a = (Array.isArray(x.attendees) ? x.attendees : []).filter((p) => !!p && typeof p.contactId === "number" && typeof p.name === "string"); return a.length ? { attendees: a.map((p) => ({ contactId: p.contactId, name: p.name })) } : {}; })()) }));
}

/** The stored jsonb, read defensively (null, a string, a broken shape all read as nothing set). */
export function readTrack(v: unknown): StageTrack {
  let o: unknown = v;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
  const r = (o && typeof o === "object" ? o : {}) as { stage?: unknown; history?: unknown; agreementRead?: unknown; closedFrom?: unknown; showings?: unknown; status?: unknown; letDealId?: unknown; listingId?: unknown; lostToDealId?: unknown; titleFrom?: unknown; titleFollowedAddress?: unknown; statusHistory?: unknown };
  const idOf = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  const letDealId = idOf(r.letDealId), listingId = idOf(r.listingId), lostToDealId = idOf(r.lostToDealId);
  const history = (Array.isArray(r.history) ? r.history : [])
    .filter((h): h is StageMove => !!h && typeof h === "object" && typeof (h as StageMove).stage === "string")
    .map((h) => ({ stage: h.stage, at: String(h.at ?? ""), reason: String(h.reason ?? ""), by: h.by === "owner" ? "owner" as const : h.by === "deal" ? "deal" as const : "claude" as const }));
  const a = r.agreementRead as Partial<AgreementRead> | null | undefined;
  const read = a && typeof a === "object" && typeof a.uploadId === "number" && a.uploadId > 0
    ? { agreementRead: { uploadId: a.uploadId, fileName: String(a.fileName ?? ""), at: String(a.at ?? ""), ...(a.scanned === true ? { scanned: true as const } : {}) } } : {};
  const showings = readShowings(r.showings);
  const st = r.status as Partial<DealStatusSaid> | null | undefined;
  const status = st && typeof st === "object" && typeof st.said === "string" && st.said.trim() ? { status: { said: st.said, at: String(st.at ?? "") } } : {};
  return { stage: typeof r.stage === "string" && r.stage ? r.stage : null, history, ...read, ...(typeof r.closedFrom === "string" && r.closedFrom ? { closedFrom: r.closedFrom } : {}), ...(showings.length ? { showings } : {}), ...status,
    ...(letDealId != null ? { letDealId } : {}), ...(listingId != null ? { listingId } : {}), ...(lostToDealId != null ? { lostToDealId } : {}),
    ...(r.titleFrom === "client_area" ? { titleFrom: "client_area" as const } : {}),
    ...((() => { const h = (Array.isArray(r.statusHistory) ? r.statusHistory : []).filter((x): x is DealStatusSaid & { until: string } => !!x && typeof x === "object" && typeof (x as DealStatusSaid).said === "string").map((x) => ({ said: x.said, at: String(x.at ?? ""), until: String(x.until ?? "") })); return h.length ? { statusHistory: h } : {}; })()),
    ...((() => { const t = r.titleFollowedAddress as { from?: unknown; to?: unknown; at?: unknown } | null | undefined; return t && typeof t === "object" && typeof t.from === "string" && typeof t.to === "string" ? { titleFollowedAddress: { from: t.from, to: t.to, at: String(t.at ?? "") } } : {}; })()) };
}

/** The stored value with their agreement's read kept on it; the stage and its moves as they were. */
export function withAgreementRead(stored: unknown, read: AgreementRead): StageTrack {
  return { ...readTrack(stored), agreementRead: read };
}

/**
 * THE LEASE IS DRAFTED, AS THE DEAL'S RECORD SAYS IT (Flow 1 on the bridge, 10-06: opening the closing left
 * "lease drafted" to do right after the landlord's draft was read). Their agreement read against the
 * agreed terms, or the deal moved to its lease step or past it (tenant lease: Lease drafted; listing:
 * Lease or contract). Null when the record says neither. Pure.
 */
export function leaseDraftedOn(kind: string, stored: unknown): { read?: AgreementRead; stage?: string } | null {
  const s = readTrack(stored);
  if (s.agreementRead) return { read: s.agreementRead };
  const t = trackOf(kind);
  if (!t || !s.stage) return null;
  const leaseStep = t.name === "tenant_lease" ? "lease_drafted" : t.name === "landlord_listing" ? "lease_or_contract" : null;
  const at = t.steps.findIndex((x) => x.key === s.stage);
  const bar = leaseStep ? t.steps.findIndex((x) => x.key === leaseStep) : -1;
  return bar >= 0 && at >= bar ? { stage: t.steps[at].label } : null;
}

// parse-only: a key or a label as typed, lower-cased with every run of other characters one underscore.
const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** The step Claude named, by its key or its label, on this kind's list; null when it is not on it. */
export function stepOn(kind: string, given: unknown): StageStep | null {
  const t = trackOf(kind);
  const g = norm(String(given ?? ""));
  if (!t || !g) return null;
  // By its key, by what it is called on this kind's list, or by what the list's own stage is called (a stage of a
  // sale listing named "LOI" is still that stage: Claude's typed name, matched whole, never his words).
  const base = TRACKS[t.name].steps;
  return t.steps.find((s, i) => s.key === g || norm(s.label) === g || norm(base[i].label) === g) ?? null;
}

/** How a move the deal's own stage placed begins its reason, as written below (the one place it is written). */
const DEAL_IS = "the deal is ";

/** One line of a move, for the page and the history: "Oct 6: terms agreed at $2.10", or "Oct 6, you: ..." for his own. */
function moveLine(m: StageMove, tz?: string | null): string {
  const d = new Date(m.at);
  const day = Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: safeZone(tz) });
  // A STEP THE DEAL'S OWN STAGE PLACED SAYS WHAT IT MEANS FOR HIM (the owner's screen, 10-10: "Oct 10, from the
  // deal's stage: the deal is negotiating" was a line of how the step got there). "Oct 10: negotiating": the day
  // and the stage, from the reason as this file writes it (stepFromDealStage: "the deal is <stage>").
  if (m.by === "deal") {
    // parse-only: our own prefix written into the stage reason
    const stage = m.reason.startsWith(DEAL_IS) ? m.reason.slice(DEAL_IS.length) : m.reason;
    return [day, stage].filter(Boolean).join(": ");
  }
  // WHO MOVED IT IS SAID FOR HIM, NEVER THE MODEL'S NAME (the owner's screen, 10-14: "Oct 9, Claude: Purchase
  // agreement signed..."). His own move reads "you"; one made in the chat says only the day and why.
  if (m.by === "owner") return `${day ? `${day}, ` : ""}you${m.reason ? `: ${m.reason}` : ""}`;
  return [day, m.reason].filter(Boolean).join(": ");
}

/** The line of a step past where the deal is now that it was once moved to: "marked Oct 9, then moved back". Pure. */
function movedBackLine(m: StageMove, tz?: string | null): string {
  const d = new Date(m.at);
  const day = Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: safeZone(tz) });
  return `marked${day ? ` ${day}` : ""}, then moved back`;
}

type TrackView = {
  track: TrackName;
  label: string;
  steps: Array<StageStep & { state: "done" | "now" | "next" | "later"; moves: string[] }>;
  current: StageStep | null;
  next: StageStep | null;
  history: Array<StageMove & { label: string; line: string }>;
};

/**
 * WHERE THE DEAL'S OWN STAGE PUTS IT ON ITS LIST (B3 on the bridge, 10-06: the deal's status read said "under
 * contract" and "Stage (purchase): none set yet; the first is Offer" in one reply). Data: for each
 * list, the deal's stage (deals.ts STAGES) and the step it means. A stage with no entry is before
 * the list starts (a prospect) or off it (lost). Compared exactly; no words read.
 */
export const STEP_OF_STAGE: Record<TrackName, Record<string, string>> = {
  // The one stage's place on each working list (L29, shared/dealStage.ts STAGE_LIST): the list follows the stage, never leads it.
  tenant_lease: { touring: "tours", offer: "loi", negotiating: "loi", terms_agreed: "terms_agreed", closing: "lease_drafted", won: "closed" },
  tenant_purchase: { offer_drafted: "offer", negotiating: "offer", under_contract: "contract", closing: "due_diligence", won: "close_of_escrow" },
  landlord_listing: { marketing: "marketing", offer: "offers", negotiating: "loi", terms_agreed: "lease_or_contract", closing: "lease_or_contract", won: "signed" },
  property_management: { active: "active" },
};

/**
 * THE PIPELINE STAGE A STEP MEANS, STEP_OF_STAGE read the other way (the realtor, 10-09: his purchase was moved
 * back to Offer on its own list and the line at the top still said "under contract"; the two are two fields and
 * the stage tool moved only one). For a deal moved to `stepKey`: the stage of its kind that means that step, or,
 * for a step no stage means (Due diligence; a lease's Redlines), the stage of the nearest step before it that one
 * does (Due diligence is under contract; Redlines is negotiating). Null, so the stage is left as it is, when the
 * deal's stage already means that, when no step at or before it has a stage of this kind, or when the deal is
 * closed or lost. Closed is never returned: closing a deal is the close's own work, with its outcome, so a step
 * that means closed gives the stage of the step before it. Compared exactly; no words read. Pure.
 */
export function stageOfStep(kind: string, dealStage: string | null | undefined, stepKey: string, /** The kind's own stages, in order (deals.ts STAGES). */ stagesOfKind: readonly string[]): string | null {
  const now = String(dealStage ?? "");
  if (isEndedStage(now)) return null;
  const means = stagesMeaning(kind, stepKey, stagesOfKind);
  // parse-only: typed stage keys
  return !means.length || means.includes(now) ? null : means[0];
}

/** The stages in play that mean `stepKey`, or, for a step no stage means, those of the nearest step before it. Pure. */
function stagesMeaning(kind: string, stepKey: string, stagesOfKind: readonly string[]): string[] {
  const t = trackOf(kind);
  if (!t) return [];
  const map = STEP_OF_STAGE[t.name];
  // deal-open-ok: a stage of the kind's own list, not a deal: which list stages a step can mean
  const inPlay = stagesOfKind.filter((st) => !isEndedStage(st) && map[st]);
  for (let i = t.steps.findIndex((x) => x.key === stepKey); i >= 0; i--) {
    const means = inPlay.filter((st) => map[st] === t.steps[i].key);
    if (means.length) return means;
  }
  return [];
}

/**
 * WHERE A DEAL CLOSED WON GOES BACK TO WHEN IT IS REOPENED (Bug 503; the owner's yes, 10-09: "reopen" works on a
 * deal closed won by mistake, and puts it back at the stage it was closed from). The stage kept when it was closed
 * (closedFrom) when there is one. For a deal closed before that was kept: the stage its stored step means, taking
 * the step before the close when the close itself carried the step to the end. Null when neither is on the deal:
 * where it was closed from does not exist, and the caller says so. `step`: the step to put its list back to, when
 * the close had carried it to the end. Pure.
 */
export function reopenTo(kind: string, stored: unknown, stagesOfKind: readonly string[]): { stage: string; step: string | null } | null {
  const s = readTrack(stored);
  const t = trackOf(kind);
  const endStep = t ? STEP_OF_STAGE[t.name].won ?? null : null;
  const last = s.history[s.history.length - 1];
  const carriedToEnd = !!endStep && s.stage === endStep && last?.by === "deal" && last.stage === endStep;
  const before = carriedToEnd ? s.history[s.history.length - 2]?.stage ?? null : null;
  // parse-only: typed stage keys; deal-open-ok: a stage of the kind's own list, not a deal: where a reopen can step back to
  const inPlay = (st: string) => !isEndedStage(st) && stagesOfKind.includes(st);
  // Where it was closed from, as the stage it is on the one list (a word stored before 0119 read as what it was).
  const from = s.closedFrom ? stageNow(kind, s.closedFrom) : null;
  if (from && inPlay(from)) {
    const step = s.stage === endStep ? before ?? (t ? STEP_OF_STAGE[t.name][from] ?? null : null) : null;
    return { stage: from, step };
  }
  const at = carriedToEnd ? before : s.stage;
  const means = at ? stagesMeaning(kind, at, stagesOfKind) : [];
  return means.length ? { stage: means[0], step: carriedToEnd ? before : null } : null;
}

/**
 * The track as it stands with the deal's own stage: the stored track when Claude or the owner set
 * it; otherwise (nothing set, or only carried from the deal's stage) the step the deal's stage maps
 * to, forward only, kept as a move "from the deal's stage". `changed` says the stored value should
 * be written. Pure.
 */
export function trackWithStage(kind: string, stored: unknown, dealStage: string | null | undefined, at = new Date().toISOString()): { track: StageTrack; changed: boolean } {
  const s = readTrack(stored);
  const t = trackOf(kind);
  const key = t ? STEP_OF_STAGE[t.name][stageNow(kind, dealStage)] : undefined;
  if (!t || !key) return { track: s, changed: false };
  const last = s.history[s.history.length - 1];
  const carried = !s.stage || (last?.by === "deal" && last.stage === s.stage);
  // A CLOSED DEAL IS AT ITS LIST'S END, whoever set its step before (the test lane's questions on stable-38, 10-12: a
  // signed listing read "is at closed" and "Stage (listing): Marketing, 3 of 7; next is Offers"). Forward only, as ever.
  if (!carried && !isWonStage(dealStage)) return { track: s, changed: false };
  const idx = (k: string | null) => (k ? t.steps.findIndex((x) => x.key === k) : -1);
  if (idx(key) <= idx(s.stage)) return { track: s, changed: false };
  // parse-only: typed stage keys
  return { track: withMove(s, { stage: key, at, reason: `${DEAL_IS}${stageLabel(kind, dealStage).toLowerCase()}`, by: "deal" }), changed: true };
}

/** What the deal page and the phone draw: every step in order, the current one, the next, the moves. */
export function trackView(kind: string, stored: unknown, tz?: string | null,
  /** The deal is lost: nothing on its list is next. */ over = false): TrackView | null {
  const t = trackOf(kind);
  if (!t) return null;
  const s = readTrack(stored);
  const at = s.stage ? t.steps.findIndex((x) => x.key === s.stage) : -1;
  const current = at >= 0 ? t.steps[at] : null;
  const next = over ? null : t.steps[at + 1] ?? null;
  // ONLY WHAT HAPPENED IS DONE (the owner's Flow 2 screen, 10-07: an offer deal read "1. Listing agreement done,
  // 2. Package done, 3. Marketing done, 4. Offers now" with no listing agreement in, nothing packaged and nothing
  // marketed; and a lost deal read "1. Listing agreement next"). A step before the current one is done when
  // the deal was moved to it (a move on its record); one it was never at is shown with no mark.
  const reached = new Set(s.history.map((m) => m.stage));
  const labelOf = (k: string) => t.steps.find((x) => x.key === k)?.label ?? k;
  return {
    track: t.name,
    label: t.label,
    steps: t.steps.map((step, i) => ({
      ...step,
      state: i === at ? "now" : i < at ? (reached.has(step.key) ? "done" : "later") : i === at + 1 && !over ? "next" : "later",
      // A STEP PAST WHERE THE DEAL IS NOW NEVER READS AS DONE (the owner's screen, 10-14: a purchase closed by
      // mistake and moved back to Contract 12ms later read "2. Contract now" and "4. Close of escrow, Oct 9:
      // closed"). Its moves are history the deal was moved back from: said once, as moved back.
      moves: i > at
        ? s.history.filter((m) => m.stage === step.key).slice(-1).map((m) => movedBackLine(m, tz))
        : s.history.filter((m) => m.stage === step.key).map((m) => moveLine(m, tz)),
    })),
    current,
    next,
    history: s.history.map((m) => ({ ...m, label: labelOf(m.stage), line: moveLine(m, tz) })),
  };
}

/** The new stored value after a move: the stage, and the move kept at the end of its history (every move is kept, rule 1). */
export function withMove(stored: unknown, move: StageMove): StageTrack {
  const s = readTrack(stored);
  return { ...s, stage: move.stage, history: [...s.history, move] };
}

/** One line: the reason as Claude wrote it, whole, its lines joined. */
export function oneLine(reason: unknown): string {
  return String(reason ?? "").split("\n").map((l) => l.trim()).filter(Boolean).join(" ");
}
