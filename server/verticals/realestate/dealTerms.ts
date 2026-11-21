/**
 * The negotiation, as versions.
 *
 * A working broker, on the one thing nothing in their stack does: *"You want to know what the last
 * agreed upon terms were when you're negotiating four, five back and forth. You don't
 * have to go back through a channel of emails that has fifty correspondences."*
 *
 * A field that gets overwritten answers that question with whatever happened most
 * recently and silently destroys everything before it. So terms are append-only. Each
 * round is a version, each version records who moved and what moved, and "what was last
 * agreed" is a lookup rather than an archaeology exercise.
 *
 * A letter of intent is not a separate document type in this model. It is these terms, at
 * one version, rendered onto the firm's own letterhead. That is why LOI assembly and the
 * negotiation record are one feature and not two.
 */
import type { DatePrecision } from "../../entities/datePrecision";
import { figureSaid } from "../../entities/display";
import { rowsOf } from "../../entities/store";
import { isPurchaseKind } from "../../../shared/dealWords";
import { figureFirst, figuresOf, sameTerm, squareFeet, type TermFigure, type TermFigures } from "./termFigures";
import { and, eq, gte, isNull } from "drizzle-orm";
import { dealTermChanges, type DealTerm } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { roundParty, roundWhose } from "./entities/vocabularies";
import { advanceStageForRound } from "./deals";
import { BASIS_WORDS, LEASE_TERMS, PURCHASE_TERMS, ROUND_STATUSES, TERM_KEYS, TERM_LABELS, TERM_STATUSES, TERMS_ROUND, TERMS_ROUND_CHANGE, WORD_TERMS, termFields } from "./entities/termsRound";
import { TERMS_STORE } from "./entities";
import { changeKeyFor, currentChangeKey, inChangeSet, registerDomainUndo, RefusedWrite, type Written } from "../../entities/store";
import { customSaid, type CustomRead } from "../../entities/customFields";
import type { Projection } from "../../entities/defineEntity";
import { currentToolCallId } from "../../_core/toolCallScope";

/**
 * THE TERMS A ROUND NEGOTIATES ARE THE ROUND CONTRACT'S (G3.10, 10-17; entities/termsRound.ts): the lease letter's fields
 * and the purchase letter's, each with its own typed columns. A round's terms are read and passed as his words by term
 * (Terms) with the figure Claude read from each beside them (termFigures.ts TermFigures); both are made from, and written
 * to, the round's typed columns through its store. There is no "other": a term with no field is refused by name.
 */
export type LeaseTerms = Partial<Record<(typeof LEASE_TERMS)[number], string>>;
type PurchaseTerms = Partial<Record<(typeof PURCHASE_TERMS)[number], string>>;

export type Terms = Record<string, string | undefined>;

/**
 * A TERM'S NAME IN WORDS: our own key said as words ("tiAllowance" read as "Ti allowance" only where no label is kept), never
 * his sentence. Every term a round keeps has its label (TERM_LABELS); this is for a key Claude passed that is no term. Pure.
 */
export function humanTerm(field: string): string {
  // parse-only: our own key or enum shown as words, or words back to the key
  const words = field.trim().replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : field;
}

/**
 * A term's label inside a sentence: lower case, a word written in capitals kept as written (the test lane's night run,
 * 10-13, T2 7: "TI allowance" read "ti allowance"). Our own labels, never his words. Pure.
 */
export function labelInSentence(label: string): string {
  // parse-only: capitals kept in our own labels, display
  return label.split(" ").map((w) => (w.length > 1 && w === w.toUpperCase() && /[A-Z]/.test(w) ? w : w.toLowerCase())).join(" ");
}

export const LEASE_FIELD_LABELS: Record<keyof LeaseTerms, string> = Object.fromEntries(LEASE_TERMS.map((k) => [k, TERM_LABELS[k]])) as Record<keyof LeaseTerms, string>;

export const PURCHASE_FIELD_LABELS: Record<keyof PurchaseTerms, string> = Object.fromEntries(PURCHASE_TERMS.map((k) => [k, TERM_LABELS[k]])) as Record<keyof PurchaseTerms, string>;

/**
 * A change between rounds. `removed` marks a term the owner explicitly dropped.
 *
 * Rounds written before carry-forward stored every unrepeated term as `to: null`, with no
 * flag. Those were never removals, only silence, and anything reading history must not
 * treat an unflagged null as one.
 */
export type Change = { field: string; label: string; from: string | null; to: string | null; removed?: true };

// ── Field names ───────────────────────────────────────────────────────────────────

/*
 * A TERM IS KEPT UNDER THE KEY CLAUDE TYPED, one of the template's field keys (LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS;
 * a new round (op propose) names them). The alias table that turned other names ("asking", "offer") into these keys is gone (rule 14,
 * 10-17); rounds stored under those names were copied once onto the template's keys (drizzle/pending/g9c-typedreads-copy.ts).
 */

const isSale = (kind?: string | null) => isPurchaseKind(kind);

/**
 * A round's COMPLETE terms: what stood before, plus what was said, minus what was dropped.
 *
 * ⚠️ A round used to be stored as only what was said in it. "They came back at a dollar
 * eighty, two months free" never mentioned the term, so the five-year term read as deleted,
 * and accepting that round erased it from "last agreed". The other side had not removed it;
 * they simply didn't repeat it. Silence keeps a term. Only an explicit removal drops one.
 */
/** The note an open writes on the facts it carried from the listing and the client. */
const CARRIED_NOTE = "Filled from ";
export function isCarriedRow(row: { note?: string | null }): boolean {
  return (row.note ?? "").startsWith(CARRIED_NOTE);
}

/**
 * THE LISTING'S ASKING IS A FIGURE OF OURS FOR EVERYONE, NOT AN OFFER TO A COMPANY (Bugs 242
 * and 277). It stays the first round of the listing's first deal, so every reader of "the
 * terms as they stand" keeps showing the listing's rate; but it does not move the pipeline (a
 * listing with only an asking is being marketed, not negotiated), and a company's first
 * figure after it is THEIR OFFER, not a counter. A row is the asking when it carries this
 * note, and only then (g12: rows written before the note existed were marked once by the migration's copy).
 */
export const ASKING_NOTE = "The listing's asking.";
/**
 * TERMS FROM HIS LISTING AGREEMENT (the desk, 10-13): kept on a listing as part of its asking round (T2, so a fill again
 * reads them), their note says where they came from, after the asking's own mark. Our own fixed words; none of his is read.
 */
export const FROM_LISTING_AGREEMENT = "From his listing agreement.";
/** A round written from his listing agreement, by its own note's mark. Pure. */
// parse-only: our own FROM_LISTING_AGREEMENT marker on a stored row
export const fromListingAgreement = (r: { note?: string | null }): boolean => String(r.note ?? "").includes(FROM_LISTING_AGREEMENT);

/**
 * THE TERMS HIS LISTING AGREEMENT BROUGHT, BY NAME, in the order its rounds first said them; the rate or the price
 * aside, which stay the asking (as the deal's status view reads them, 10-13). For a screen to show them as the agreement's. Pure.
 */
export function listingAgreementFields(rows: Array<{ note?: string | null; terms?: unknown }>): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (!fromListingAgreement(r)) continue;
    for (const [k, v] of Object.entries((r.terms ?? {}) as Record<string, unknown>)) {
      // parse-only: membership in a typed list of ids, keys or enum values
      if (k !== "baseRate" && k !== "purchasePrice" && String(v ?? "").trim() && !out.includes(k)) out.push(k);
    }
  }
  return out;
}

/**
 * WHEN SOMEONE WAS LAST SPOKEN TO ON A DEAL, BY ITS ROUNDS (the test lane's night questions on stable-38, 10-12, #43):
 * a listing's own asking and the facts filled in at the open are nobody speaking to anyone ("last spoken to 63 days
 * ago" of a listing's owner nobody spoke to). The newest other round's moment, or null. Pure.
 */
export function lastSpokenRoundMs(rounds: Array<{ createdAt: Date | string; note?: string | null; authoredBy?: string | null; terms?: unknown }>): number | null {
  const spoken = rounds.filter((r) => !isCarriedRow(r) && !isAskingRow(r));
  return spoken.length ? Math.max(...spoken.map((r) => new Date(r.createdAt).getTime())) : null;
}

/** The listing's asking round, by its own mark (ASKING_NOTE). No figure or word of a round is compared to decide it. Pure. */
export function isAskingRow(row: { note?: string | null }): boolean {
  return (row.note ?? "").startsWith(ASKING_NOTE);
}

/**
 * WHAT EACH ROUND IS CALLED ON A SCREEN (Bug 301). The Deals page and the deal's panel named a
 * round by its number and who wrote it, so a listing's asking read "Round 1, your offer" and a
 * company's first offer "Round 2", while the chat said "Your asking rent" and "Their opening
 * offer". The names are worked out HERE, once, in the chat's own words, and the screens print
 * them: the listing's asking is the asking and is not a round; the first figure from either
 * side is an opening offer (or, off a listing, their opening ask); the same side moving twice
 * with no answer between is a revision; anything else is a counter. "Round N" is our word, not
 * a broker's, and is not said. The asking round is known by its own mark. Rounds oldest first. Pure.
 */
/** The note the settled round carries (the settle door's mark on the round both sides settled on): ours, and how that round is known. */
const SETTLED_NOTE = "Settled";

export function roundNames(
  kind: string | null | undefined,
  rounds: Array<{ id: number; authoredBy?: string | null; note?: string | null; terms?: unknown }>,
): Map<number, string> {
  const listed = kind === "listing_lease" || kind === "listing_sale";
  const out = new Map<number, string>();
  let real = 0;
  let last: "us" | "them" | null = null;
  for (const r of rounds) {
    // His listing agreement's terms, kept on the asking's round (FROM_LISTING_AGREEMENT): called that, not the asking
    // (the open bug #15, 10-13: the panel read them as "Your asking rent").
    if (listed && fromListingAgreement(r)) { out.set(r.id, "Your listing agreement"); continue; }
    if (listed && isAskingRow(r)) { out.set(r.id, kind === "listing_sale" ? "Your asking price" : "Your asking rent"); continue; }
    // The facts filled in when the deal was opened (from the listing or the search) are nobody's offer.
    if (isCarriedRow(r)) { out.set(r.id, "Filled in at the open"); continue; }
    real += 1;
    const side = r.authoredBy === "them" ? "them" : "us";
    // THE ROUND BOTH SIDES SETTLED ON IS THE AGREED TERMS, NOBODY'S OFFER (the test lane's Flow 1, 10-14: "we settled at $1.85"
    // read "Your revised offer"). Known by the note the settle door writes on it, our own mark.
    if (r.note === SETTLED_NOTE) { out.set(r.id, "Agreed terms"); last = side; continue; }
    // BY PARTY, NEVER US OR THEM (Flow 11, 10-23; vocabularies.ts roundParty, the one rule): "Tenant's counter" on a tenant rep deal is
    // our client's; "Landlord's counter" the other side's. A tenant or buyer offers; a landlord or seller asks.
    const party = roundParty(kind, side);
    const P = party ? `${party.charAt(0).toUpperCase()}${party.slice(1)}'s` : side === "them" ? "Their" : "Your";
    const word = party === "landlord" || party === "seller" ? "ask" : "offer";
    out.set(r.id, real === 1 ? `${P} opening ${word}` : last === side ? `${P} revised ${word}` : `${P} counter`);
    last = side;
  }
  return out;
}

function mergeRound(previous: Terms | null | undefined, said: Terms, removed: string[] = []): Terms {
  const out: Terms = { ...(previous ?? {}) };
  for (const [k, v] of Object.entries(said)) {
    if (!(v ?? "").trim()) continue;
    // His words as said; a rate's unit and basis ride on its typed figure (termFigures.ts), never carried as words.
    out[k] = v;
  }
  for (const k of removed) delete out[k];
  return out;
}

/**
 * Rebuild each round's complete terms from history, oldest first.
 *
 * This is what makes rounds written before carry-forward read correctly without rewriting
 * them: a partial old row folds onto what came before it, and a full new row simply
 * restates it. Only a flagged removal drops a term; the unflagged nulls old rows carry
 * were silence, not removal.
 */
export function foldRounds<T extends { terms: unknown; changes?: unknown; figures?: unknown }>(
  rounds: T[],
  /** No longer read: rounds are stored under the template's keys. Kept so callers need not change. */
  _dealKind?: string | null,
): Array<T & { fullTerms: Terms; fullFigures: TermFigures }> {
  let acc: Terms = {};
  return rounds.map((r) => {
    // Stored under the template's keys (the one-time copy moved older names onto them).
    const removed = ((r.changes ?? []) as Change[]).filter((c) => c.removed).map((c) => c.field);
    acc = mergeRound(acc, (r.terms ?? {}) as Terms, removed);
    // A round's figures are stored complete (addVersion); a round from before them has none.
    return { ...r, fullTerms: { ...acc }, fullFigures: figuresOf(r.figures) };
  });
}

/**
 * What moved between two rounds.
 *
 * Computed at WRITE time and stored, not derived on read. The labels come from the
 * template the realtor actually uses, and if that template changes we do not want last
 * year's history silently re-labelled into words nobody used at the time.
 */
function diffTerms(
  before: Terms | null | undefined,
  after: Terms,
  labels: Record<string, string> = {},
  /**
   * The figures Claude read from each round's words (migration 0023). A term both rounds give a
   * figure is compared by that figure: "5 yrs" then "five years", both 60 months, is unchanged
   * (the realtor's run, 10-05: it was read back as a changed term). His words only when a side
   * has no figure. No word is read for a number here.
   */
  figures: { before?: TermFigures; after?: TermFigures } = {},
): Change[] {
  const out: Change[] = [];
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after)]));
  for (const field of keys) {
    const from = (before?.[field] ?? "").trim();
    const to = (after[field] ?? "").trim();
    if (from === to) continue;
    if (from && to && sameTerm({ words: from, figure: figures.before?.[field] }, { words: to, figure: figures.after?.[field] })) continue;
    out.push({
      field,
      label: labels[field] ?? humanTerm(field),
      from: from || null,
      to: to || null,
    });
  }
  return out;
}

/** One line per change, for a feed entry or an email. "Base rate: $1.52 → $1.45". */
export function describeChanges(changes: Change[]): string {
  if (!changes.length) return "Nothing changed.";
  return changes.map((c) => {
    if (c.from === null) return `${c.label} set to ${c.to}`;
    // Only a flagged removal is one. An unflagged null is an old round's silence.
    if (c.to === null) return c.removed ? `${c.label} removed` : `${c.label} not restated`;
    return `${c.label}: ${c.from} → ${c.to}`;
  }).join("; ");
}

export { TERM_STATUSES };
/**
 * A ROUND UNDONE IS KEPT, MARKED WITHDRAWN, NEVER DELETED (the owner's rule 5, 10-15: undoing a round deleted the row).
 * A withdrawn round is not on the deal: every reader of the deal's rounds (listVersions, versionsByDeal) leaves it out;
 * only the history (withdrawnVersions) shows it, said as withdrawn. Set by removeVersion only, never by a status passed in.
 */
export const WITHDRAWN = "withdrawn" as const;
/** Every status a round on the deal has: all but withdrawn. */
const ON_THE_DEAL: string[] = ROUND_STATUSES.filter((x) => x !== WITHDRAWN);
type TermStatus = (typeof TERM_STATUSES)[number];
/** A round that is no longer on the table: overtaken by a later round, or the company's offer declined when another company signed (Flow 2, 10-06). Pure. */
export const isClosedRound = (status: string | null | undefined): boolean => status === "superseded" || status === "declined";

// ── The round's typed columns, through its store (G3.10) ─────────────────────────

/**
 * A ROUND AS EVERY READER TAKES IT (G3.10): the round's own facts, and its terms read from their typed columns through the
 * store's projection, in the shape the readers, the web and the phone always took: his words by term (`terms`) and the
 * figure Claude read from each beside them (`figures`: number, unit, a rent's basis said as he reads it, the plain mark).
 */
export type Round = Pick<DealTerm, "id" | "businessId" | "dealId" | "version" | "status" | "authoredBy" | "acceptedOn" | "overtookStatus" | "note" | "createdAt">
  & { terms: Terms; figures: TermFigures;
    /** What moved in the round, its typed lines in order (dealTermChanges; step 6). */
    changes: Change[];
    /** The terms he added fields for (G3.12, typed custom fields on the round), by field name: label, type, unit and typed value. */
    custom: Record<string, CustomRead> };

/** A round's projection as a Round, with its lines of what moved (changesOf). Pure. */
export function roundOf(p: Projection, changes: Change[]): Round {
  const f = p.facts;
  const terms: Terms = {};
  const figures: TermFigures = {};
  for (const k of TERM_KEYS) {
    if (WORD_TERMS.indexOf(k) >= 0) { if (typeof f[k] === "string") terms[k] = f[k] as string; continue; }
    const m = f[k] as { value: number | null; unit: string | null; basis: string | null; words: string | null } | null;
    if (!m || m.words == null) continue;
    terms[k] = m.words;
    const plain = f[`${k}Plain`];
    // A day, kept as a real date (`<term>On`), read as the figure every reader takes: unit date, the day as YYYYMMDD.
    const on = f[`${k}On`];
    if (typeof on === "string") {
      // How exact it was said (0182): a period is its first day with its precision, written as the period, never as a day he did not give.
      const precision = f[`${k}OnPrecision`];
      const confirm = f[`${k}OnConfirm`];
      figures[k] = { value: Number(on.split("-").join("")), unit: "date", ...(typeof plain === "boolean" ? { plain } : {}), ...(typeof precision === "string" && precision !== "day" ? { precision: precision as DatePrecision } : {}), ...(typeof confirm === "boolean" ? { confirm } : {}) };
      continue;
    }
    if (m.value == null || m.unit == null) continue;
    const count = f[`${k}Count`];
    figures[k] = {
      value: m.value, unit: m.unit as TermFigure["unit"],
      ...(m.basis ? { basis: BASIS_WORDS[m.basis as keyof typeof BASIS_WORDS] } : {}),
      ...(typeof plain === "boolean" ? { plain } : {}),
      ...(typeof count === "number" ? { count } : {}),
    };
  }
  const b = p.bookkeeping as Partial<DealTerm>;
  return {
    id: p.id, businessId: Number(b.businessId), dealId: f.dealId as number, version: f.version as number, status: f.status as string,
    authoredBy: f.authoredBy as string, acceptedOn: (f.acceptedOn as string | null) ?? null, overtookStatus: (f.overtookStatus as string | null) ?? null,
    changes, note: (f.note as string | null) ?? null, createdAt: b.createdAt as Date,
    terms, figures, custom: p.custom ?? {},
  };
}

/** A store write that must be made: its refusal thrown (RefusedWrite), so the change set it is in leaves nothing. */
function must(w: Written): Extract<Written, { ok: true }> {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w;
}

/** Work on a round as one change set: one transaction, every line under the call's key (or the set it is in). */
function inOneSet<T>(businessId: number, work: () => Promise<T>): Promise<T> {
  return inChangeSet(businessId, currentChangeKey() ?? changeKeyFor(currentToolCallId()), work);
}

/**
 * WHAT MOVED IN EACH ROUND, FROM ITS TYPED LINES (dealTermChanges; step 6, 10-19): by round id, in order, the lines a rewrite
 * took off left out. A read that fails throws.
 */
async function changesOf(businessId: number, roundIds: number[]): Promise<Map<number, Change[]>> {
  const out = new Map<number, Change[]>();
  if (!roundIds.length) return out;
  // Through the line's contract store; a line a rewrite took off (removedAt, its contract keeps no removal) left out.
  const rows = (await rowsOf<typeof dealTermChanges.$inferSelect>(TERMS_ROUND_CHANGE, businessId, { roundId: roundIds }, { where: [isNull(dealTermChanges.removedAt)] }))
    .sort((x, y) => x.dealTermId - y.dealTermId || x.position - y.position);
  for (const r of rows) {
    const c: Change = { field: r.field, label: r.label ?? "", from: r.fromWords, to: r.toWords, ...(r.removed ? { removed: true as const } : {}) };
    const list = out.get(r.dealTermId);
    if (list) list.push(c); else out.set(r.dealTermId, [c]);
  }
  return out;
}

/**
 * A ROUND'S LINES OF WHAT MOVED, WRITTEN AS TYPED ROWS (step 6): each line at its place, in the change set the round is
 * written in; a line the round no longer has (a rewrite with fewer) is marked taken off, never deleted (rule 5).
 */
async function writeChanges(businessId: number, roundId: number, changes: Change[]): Promise<void> {
  // Through the round change's own store (2.10 B, termsRoundChange; entities/childSync.ts), in the transaction the round is written in.
  const store = (await import("../../entities/store")).storeOf((await import("./entities/termsRound")).TERMS_ROUND_CHANGE as never);
  await (await import("../../entities/childSync")).syncChildRows(store, businessId, "roundId", roundId,
    changes.map((c) => ({ field: c.field, label: c.label || null, from: c.from, to: c.to, removed: c.removed === true })), {}, "a round's lines of what moved");
}

/**
 * WHAT MOVED IN A ROUND WRITTEN BY ITS OP, KEPT AS ITS LINES (the lifecycle's history, 10-20): the round's op (entities/dealOps.ts
 * newRound: propose, settle, from_file) writes the round through its store and no line of what moved, so the deal's page and
 * the phone showed every round since as moving nothing. The round as stored against the round before it on the deal (by
 * number, a withdrawn one left out), compared as diffTerms compares (by figure where both have one, else his words), each term
 * he dropped marked so; written in the change set the round is written in. The lines written.
 */
export async function noteRoundMoved(businessId: number, roundId: number, dealId: number, dealKind: string | null | undefined, dropped: readonly string[]): Promise<Change[]> {
  const rounds = await listVersions(businessId, dealId);
  const at = rounds.findIndex((r) => r.id === roundId);
  if (at < 0) return [];
  const before = at > 0 ? rounds[at - 1] : null, now = rounds[at];
  const labels = isSale(dealKind) ? PURCHASE_FIELD_LABELS : LEASE_FIELD_LABELS;
  const changes = diffTerms(before?.terms ?? null, now.terms, labels, { before: before?.figures ?? {}, after: now.figures })
    .map((c) => (dropped.indexOf(c.field) >= 0 ? { ...c, removed: true as const } : c));
  await writeChanges(businessId, roundId, changes);
  return changes;
}

/** One projection as a Round, with its lines read. */
async function roundRead(businessId: number, p: Projection): Promise<Round> {
  return roundOf(p, (await changesOf(businessId, [p.id])).get(p.id) ?? []);
}

/** The rounds matching the contract's own search (store.ts find), each a Round, by deal and number. A read that fails throws. */
async function roundsWhere(businessId: number, filter: Record<string, unknown>): Promise<Round[]> {
  const found = await TERMS_STORE.find(businessId, filter);
  if ("refused" in found) throw new Error(`the rounds could not be read: ${found.refused}`);
  const lines = await changesOf(businessId, found.map((p) => p.id));
  return found.map((p) => roundOf(p, lines.get(p.id) ?? [])).sort((a, b) => a.dealId - b.dealId || a.version - b.version);
}

/** The deal's rounds: every one on the deal, a withdrawn (undone) round left out. */
export async function listVersions(businessId: number, dealId: number): Promise<Round[]> {
  return roundsWhere(businessId, { dealId: [dealId], status: ON_THE_DEAL });
}

/** The deal's withdrawn rounds, for the history only: kept, said as withdrawn, never as live or agreed. */
export async function withdrawnVersions(businessId: number, dealId: number): Promise<Round[]> {
  return roundsWhere(businessId, { dealId: [dealId], status: [WITHDRAWN] });
}

/** One round of this business by its id, on the deal or withdrawn; null when there is none. */
async function roundById(businessId: number, id: number): Promise<Round | null> {
  const p = await TERMS_STORE.get(businessId, id);
  return p ? roundRead(businessId, p) : null;
}

/**
 * Every round of every deal in one query, grouped by deal.
 *
 * The pipeline used to call listVersions once per deal, so twelve deals were twelve round
 * trips to the pooler before the page could draw; on local dev that was six seconds.
 */
export async function versionsByDeal(businessId: number): Promise<Map<number, Round[]>> {
  const out = new Map<number, Round[]>();
  for (const r of await roundsWhere(businessId, { status: ON_THE_DEAL })) {
    const list = out.get(r.dealId);
    if (list) list.push(r); else out.set(r.dealId, [r]);
  }
  return out;
}

/**
 * Where a negotiation stands, from its folded rounds: what was last agreed, and what is
 * on the table after it (and from whom). One reading, used by the pipeline cards and by
 * "where are we on Oak Grove?", so the two can never tell the broker different things.
 */
export function standing<T extends { status: string; version: number; authoredBy: string; createdAt: Date; fullTerms: Terms }>(rounds: T[]) {
  const accepted = [...rounds].reverse().find((r) => r.status === "accepted") ?? null;
  // A DETAIL ADDED AFTER AGREEMENT IS AN AMENDMENT, NEVER AN OFFER ON THE TABLE (the desk, 10-13, from the tester's #3572:
  // a closing date given on a deal settled and won was filed as "Your revised offer"). Rows kept as amendments, and a
  // draft of ours after the agreed round with no round of theirs after it (one kept before amendments were), fold into
  // the agreed terms and are listed apart; the rounds count leaves them out.
  const isAmendment = (r: T): boolean => r.status === "amendment"
    || (!!accepted && r.version > accepted.version && r.authoredBy !== "them" && r.status === "draft"
      && !rounds.some((x) => x.version > accepted.version && x.version < r.version && x.authoredBy === "them"));
  const amendments = rounds.filter(isAmendment);
  const real = rounds.filter((r) => !isAmendment(r));
  const latest = real[real.length - 1];
  const lastAmendment = accepted ? [...amendments].reverse().find((a) => a.version > accepted.version) : undefined;
  const agreed = accepted && lastAmendment && !real.some((r) => r.version > accepted.version)
    ? { ...accepted, fullTerms: lastAmendment.fullTerms, ...((lastAmendment as { fullFigures?: unknown }).fullFigures ? { fullFigures: (lastAmendment as { fullFigures?: unknown }).fullFigures } : {}) } as T
    : accepted;
  const onTable = latest && latest.status !== "accepted" && !isClosedRound(latest.status) && (!agreed || latest.version > agreed.version) ? latest : null;
  return { rounds: real.length, agreed, onTable, amendments };
}

/** The one line a card shows for a set of terms: the rent or price, and the term. */
export const termHeadline = (t: Record<string, string | undefined>): string | null =>
  // rule4-ok: a round's price: its base rent on a lease, its purchase price on a sale; a deal has one of the two
  [t.baseRate ?? t.purchasePrice, t.term].filter((x) => x && String(x).trim()).join(" · ") || null;

/**
 * THE NUMBERS ON A DEAL'S ROW (Improvement 8): the rate or price, the size, and whose turn it
 * is, so the list says where each deal stands without opening it. The terms on the table
 * first, then the agreed ones; the size from the terms, else the building on file.
 *   Your move              the other side's terms are on the table
 *   Their move             ours are, sent
 *   Your draft, not sent   ours are, a draft not sent yet: still ours to send (pass 2, N12, trace 4133: deal #400's only round,
 *                          our $3,200,000 offer, was a draft, the board said "Their move", and the reply said the offer was out)
 *   Agreed                 the last round was accepted and nothing is on the table after it
 */
type DealNumbers = { rate: string | null; size: string | null; turn: "yours" | "theirs" | "agreed" | null; turnLabel: string | null };

export function dealNumbers(
  s: { onTable: { authoredBy: string; status?: string; fullTerms: Terms; fullFigures?: TermFigures } | null; agreed: { fullTerms: Terms; fullFigures?: TermFigures } | null },
  buildingSf?: number | null,
): DealNumbers {
  const r = s.onTable ?? s.agreed;
  const t = (r?.fullTerms ?? {}) as Record<string, string | undefined>;
  // The figure Claude read, said as figures ("$1.95/SF/mo NNN"); his words only when no figure is kept (the test lane's
  // Flow 1, 8e: the list read "Tenant rep · a dollar ninety-five NNN", the words as stored).
  const rateField = t.baseRate != null ? "baseRate" : "purchasePrice";
  const words = (t[rateField] ?? "").trim();
  const rate = words ? figureFirst(words, r?.fullFigures?.[rateField]).value : null;
  // The size is the premises' figure Claude read (square feet), else the building on file; never read from words.
  const sf = squareFeet(r?.fullFigures?.premises);
  const size = sf != null ? figureSaid(sf, "sf") : buildingSf ? figureSaid(buildingSf, "sf") : null;
  const ourDraft = !!s.onTable && s.onTable.authoredBy !== "them" && s.onTable.status === "draft";
  const turn = s.onTable ? (s.onTable.authoredBy === "them" || ourDraft ? "yours" : "theirs") : s.agreed ? "agreed" : null;
  const turnLabel = ourDraft ? "Your draft, not sent" : turn === "yours" ? "Your move" : turn === "theirs" ? "Their move" : turn === "agreed" ? "Agreed" : null;
  return { rate, size, turn, turnLabel };
}

/** The latest round, with its COMPLETE terms carried forward, never just what it said. */
/**
 * OUR SIDE'S NEWEST ROUND, ITS TERMS AS THEY STOOD AT IT (the plan 11-02, step 3: "our letter reads our side's round", the audit's row 1: after
 * the landlord's counter our LOI printed his $4.05): the newest round on the deal that is ours (authoredBy us), folded as at that round; null
 * when none is ours. By the round's typed side; no word read.
 */
export async function ourLatestVersion(businessId: number, dealId: number, dealKind?: string | null) {
  const ours = foldRounds(await listVersions(businessId, dealId), dealKind).filter((r) => r.authoredBy === "us");
  const last = ours[ours.length - 1];
  return last ? { ...last, terms: last.fullTerms } : null;
}

export async function latestVersion(businessId: number, dealId: number, dealKind?: string | null) {
  const all = foldRounds(await listVersions(businessId, dealId), dealKind);
  const last = all[all.length - 1];
  return last ? { ...last, terms: last.fullTerms } : null;
}

/**
 * The answer to the question that started all of this: what was last AGREED?
 *
 * Deliberately not the latest version. A counter nobody accepted is the latest thing that
 * happened and is precisely not what was agreed, and confusing the two is how somebody
 * negotiates against a position their client already rejected.
 */
export async function lastAgreed(businessId: number, dealId: number, dealKind?: string | null) {
  // Folded, so an accepted round that only restated two terms still carries the ones it
  // did not repeat. `terms` IS the complete agreement, which is what every caller wants.
  const all = foldRounds(await listVersions(businessId, dealId), dealKind);
  const hit = [...all].reverse().find((v) => v.status === "accepted");
  return hit ? { ...hit, terms: hit.fullTerms } : null;
}

/** A round's status set by a door that may (the Accept button, a settled round): with the stage it moves, as one change set. */
export async function setVersionStatus(businessId: number, id: number, status: TermStatus) {
  await inOneSet(businessId, async () => {
    const p = await TERMS_STORE.get(businessId, id);
    if (!p) return;
    if (status === "accepted") await advanceStageForRound(businessId, p.facts.dealId as number, "accepted");
    must(await TERMS_STORE.update(businessId, id, { status }, { domain: true, op: "status" }));
  });
}

/** The deal a round is on, or null when the round is not this business's. */
export async function dealOfVersion(businessId: number, id: number): Promise<number | null> {
  const p = await TERMS_STORE.get(businessId, id);
  return p ? (p.facts.dealId as number) : null;
}

/** The line a withdrawal adds under the round's note: when, by whom (the person signed in, or the crew) and what it was. */
const withdrawnMark = (status: string, by: number | null) => `Withdrawn ${new Date().toISOString()} by ${by != null ? `user ${by}` : "the crew"}; it was ${status}.`;

/** The day both sides accepted, put on one round of this business through its store. True when the round took it. */
export async function setRoundAcceptedOn(businessId: number, roundId: number, iso: string): Promise<boolean> {
  return inOneSet(businessId, async () => {
    const w = await TERMS_STORE.update(businessId, roundId, { acceptedOn: iso }, { op: "accepted_on" });
    if (!w.ok && w.missing) return false;
    must(w);
    return true;
  });
}

/**
 * A PAST ROUND'S TERMS ARE READ ONLY (bug 11-02 b, the owner: "a past round must never change. Past rounds are read-only."): the words
 * that refuse a write of terms on a round that is not its deal's latest, or null when it is the latest. By the rounds' typed numbers on
 * the deal; a round is changed only by its own lifecycle (overtaken, agreed, declined, withdrawn), never in its terms.
 */
export async function pastRoundRefusal(businessId: number, roundId: number): Promise<string | null> {
  const r = await roundById(businessId, roundId);
  if (!r) return "That round is not on file. Nothing was changed.";
  const later = (await listVersions(businessId, r.dealId)).filter((x) => x.version > r.version);
  return later.length ? `Round ${r.version} is a past round: round ${later[later.length - 1].version} stands over it, and a past round's terms stay as recorded. Nothing was changed.` : null;
}

/**
 * THE ROUND'S OWN CHANGES PUT BACK BY ITS OWN RULES ("undo change #N", store.ts registerDomainUndo; G3.10):
 *  - a round recorded (op record) is withdrawn, kept and marked, never deleted (rule 5), as a round's op withdraw does; the rounds it
 *    overtook and the stage it moved are their own lines in the same change set, and go back with it;
 *  - a correction (op correct) puts back each term's columns as they were and the round's own entries for them.
 */
registerDomainUndo(TERMS_ROUND.changeKind, ["record"], async (businessId, ch) => {
  const r = await roundById(businessId, ch.recordId);
  if (!r || r.status === WITHDRAWN) return { said: "That round is not on the deal any more. Nothing was changed.", undone: false };
  const mark = withdrawnMark(r.status, null);
  const w = await TERMS_STORE.update(businessId, ch.recordId, { status: WITHDRAWN, note: r.note ? `${r.note}\n${mark}` : mark }, { domain: true, op: "withdraw" });
  return w.ok ? { said: `Undone: round ${r.version} is withdrawn, kept in the history and off the deal.`, undone: true } : { said: w.refused, undone: false };
});
registerDomainUndo(TERMS_ROUND.changeKind, ["correct"], async (businessId, ch) => {
  // A PAST ROUND IS READ ONLY (bug 11-02 b, the owner: "a past round must never change"): a correction is undone only while its round is
  // still the deal's latest; once a later round stands over it, its terms stay as recorded (pastRoundRefusal).
  const past = await pastRoundRefusal(businessId, ch.recordId);
  if (past) return { said: past, undone: false };
  const fields = Object.keys(ch.before).filter((k) => k !== "$undo" && TERMS_ROUND.fields[k]);
  const undo = (ch.before.$undo ?? null) as { changes?: unknown } | null;
  const w = await TERMS_STORE.update(businessId, ch.recordId, Object.fromEntries(fields.map((f) => [f, ch.before[f] ?? null])), { clear: fields.filter((f) => ch.before[f] == null), domain: true, op: "correct" });
  if (!w.ok) return { said: w.refused, undone: false };
  // The round's own lines as they were (kept on the change line, $undo), written back as its typed lines.
  if (undo && Array.isArray(undo.changes)) await writeChanges(businessId, ch.recordId, undo.changes as Change[]);
  const terms = TERM_KEYS.filter((k) => termFields(k).some((f) => fields.indexOf(f) >= 0));
  return { said: `Undone. Round ${String(w.after.facts.version)}: ${terms.map((k) => labelInSentence(TERM_LABELS[k])).join(", ")} back as ${terms.length === 1 ? "it was" : "they were"}.`, undone: true };
});

/** The timeline from rounds already read, so a caller that also needs "last agreed" reads them once. */
export function timelineFrom(rows: Round[], dealKind?: string | null) {
  const versions = foldRounds(rows, dealKind);
  // What each round is called, for a screen (Bug 301).
  const names = roundNames(dealKind, rows);
  // Rounds already stored with a field name for a label ("baseRate") read with the
  // template's label instead. Fixed on read, so history needs no rewrite.
  const labels: Record<string, string> = isSale(dealKind) ? PURCHASE_FIELD_LABELS : LEASE_FIELD_LABELS;
  const relabel = (cs: Change[]) => cs.map((c) => (!c.label || c.label === c.field) && labels[c.field] ? { ...c, label: labels[c.field] } : c);
  // A ROUND REPLACED ONLY BY HIS LISTING AGREEMENT IS NOT REPLACED (the desk, 10-13, the open bug #15: the asking $1.75
  // read "Replaced by a later round" under the agreement's round). Said as it stands, on read; no stored row changes.
  const onlyAgreementAfter = (i: number) => versions.slice(i + 1).length > 0 && versions.slice(i + 1).every((x) => fromListingAgreement(x as { note?: string | null }));
  const statusOf = (v: (typeof versions)[number], i: number) => (v.status === "superseded" && onlyAgreementAfter(i) ? "draft" : v.status);
  return versions.map((v, i) => ({ v, status: statusOf(v, i) })).reverse().map(({ v, status }) => ({
    // The deal screen needs the row id to accept a round and the terms to show them.
    // Without these it rendered "asking: undefined" and its accept button sent no id.
    id: v.id,
    // COMPLETE terms as of this round, carried forward, never just what was said in it.
    terms: v.fullTerms as Record<string, unknown>,
    /** The figure Claude read from each term, when the round has one (termFigures.ts). */
    figures: v.fullFigures,
    version: v.version,
    status,
    authoredBy: v.authoredBy,
    at: v.createdAt,
    /** Written from his listing agreement (its terms are the agreement's, not an offer or the asking). */
    fromAgreement: fromListingAgreement(v as { note?: string | null }),
    summary: describeChanges(relabel((v.changes ?? []) as Change[])),
    changes: relabel((v.changes ?? []) as Change[]),
    note: v.note,
    /** The terms he added fields for, each a line, figures first (G3.12; customFields.ts customSaid). */
    custom: customSaid((v as { custom?: Record<string, CustomRead> }).custom),
    name: names.get(v.id) ?? `${((w) => w.charAt(0).toUpperCase() + w.slice(1))(roundWhose(dealKind, v.authoredBy))} ${v.authoredBy === "them" ? "counter" : "offer"}`,
  }));
}
