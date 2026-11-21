/**
 * ON A LISTING, EACH COMPANY'S NEGOTIATION IS ITS OWN DEAL (Bugs 177, 178, 180; the owner,
 * 10-01: "It should be its own deal, and then it closes, and then it freezes that address").
 *
 * A round knows "us" or "them" only, and on a listing "them" is more than one company. A
 * dental group offered on a suite and we countered; a robotics company then offered on the
 * same suite, and the app recorded it as the dental group's counter, carrying our counter to
 * the dentist into it. The only way round it was a separate deal, and that put the robotics
 * company on as the landlord.
 *
 * The shape: the landlord (or seller) is our client on every deal on the listing; each
 * company that wants the space has its own deal on it, with only its own rounds. This file
 * holds what that needs and nothing else: which deals are one listing's, who each is with
 * (by contact id), and the listing's asking figure. Opening a deal and
 * recording a round call into it; tenant rep, buyer rep and management deals never reach it.
 *
 * A LISTING IS A SUITE, not a street: the same kind of deal on the same building row (which
 * is keyed by street and town) and the same suite. Suite 100 and Suite 200 of one building are
 * two listings, and 100 Main St in two towns are two buildings (the independent read, 10-01:
 * one suite's asking and one suite's company were carried onto the other).
 *
 * No pattern reads the owner's sentence for a company. Claude passes it in typed fields
 * (`companyId` and `company` on a round, `companyId` on the deal's op open_listing), and
 * who it is, is its contact id: a name alone only lists the parties it could be, with their ids.
 */
import { isWonStage } from "../../../shared/dealStage";
import { ASKING_BASES, ASKING_UNITS, listArchivedDeals, listDeals, partiesByDeal, partiesFor, updateDeal, type AskingBasis, type AskingUnit, type DealAsking } from "./deals";
import { inList } from "../../inList";
import { leasings } from "./leasingRules";
import { ASKING_NOTE, isAskingRow } from "./dealTerms";
import type { FigureUnit, TermFigures } from "./termFigures";
import { forClaude } from "../../whichOne";
import { contactsRead } from "../../contactsRead";
import { namedExactly } from "../../resolver";
import { namePossessive } from "../../../shared/possessive";
import { dealOpen } from "./entities/deal";

/** On each listing kind: the role our client holds, and the role of the company the deal is with. */
export const LISTING_ROLES: Record<string, { ours: "landlord" | "seller"; other: "tenant" | "buyer" }> = {
  listing_lease: { ours: "landlord", other: "tenant" },
  listing_sale: { ours: "seller", other: "buyer" },
};
export const isListing = (kind: string | null | undefined): boolean => !!kind && kind in LISTING_ROLES;

// ── Who a party is: by its contact id ────────────────────────────────────────────

/**
 * WHO A PARTY IS, IS ITS CONTACT ID (g9a, the owner's rule 14, 10-17). Two names were once compared by their words to
 * decide they were one company: "Pacific Dental" and "Pacific Dental Lab" were joined, the landlord dropped and the lab
 * put on as both. Now a party is the contact Claude names by its #id (contactId, companyId), or a new contact Claude
 * says is new. A name alone only LISTS the parties and contacts it could be, each with its id, for Claude to choose;
 * nothing here decides that two names are one.
 */

/** One party of a listing's deals, with the deal it is on: what a name is listed against. */
type PartyOnListing = { contactId: number; name: string; dealId: number; dealTitle: string; side: "ours" | "other" };

/** Every party on these deals, ours and the other side, each with its deal. Pure. */
const partiesOnListing = (deals: Array<Pick<ListingDeal, "id" | "title" | "other"> & { ours?: ListingDeal["ours"] }>): PartyOnListing[] =>
  deals.flatMap((d) => [
    ...(d.ours ?? []).map((p) => ({ contactId: p.contactId, name: p.name, dealId: d.id, dealTitle: d.title, side: "ours" as const })),
    ...d.other.map((p) => ({ contactId: p.contactId, name: p.name, dealId: d.id, dealTitle: d.title, side: "other" as const })),
  ]);

/**
 * The parties a name could be, listed for Claude by id; never chosen (item 2.8): those of that whole name exactly as stored
 * (resolver.ts namedExactly), else every party, for Claude to read. Pure.
 */
const partiesToRead = (parties: PartyOnListing[], name: string): PartyOnListing[] => {
  const named = namedExactly(parties, (p) => p.name, name);
  return named.length ? named : parties;
};

/** The parties as lines for Claude: each contact's #id, name and the deal it is on. Pure. */
const partyLines = (parties: PartyOnListing[]): string =>
  parties.map((p) => `- contact #${p.contactId} ${p.name}, on deal #${p.dealId} ${p.dealTitle}`).join("\n");

// ── The suite ────────────────────────────────────────────────────────────────────

/**
 * THE SUITE IS ITS OWN COLUMN (g12, the owner's rule 10-16): deals.suite holds the suite as Claude typed it ("Suite 200"),
 * written by the deal's open and update ops. Nothing reads a deal's name or an address for it. Two suites are one when their
 * typed text is: compared without case or extra spaces, nothing more. "" when the deal has none. Pure.
 */
export const suiteKey = (s: string | null | undefined): string => String(s ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");

// ── The asking figure, kept on the deal ──────────────────────────────────────────

/**
 * THE LISTING'S CURRENT ASKING IS THE DEAL'S TYPED COLUMNS (g12, the owner's rule 10-16): askingValue, askingUnit and
 * askingBasis as Claude typed them, and askingWords, his words, for display only. The asking round in dealTerms
 * (ASKING_NOTE) is the negotiation's history; the current asking is read here and nowhere else. Null when none is kept.
 */
type AskingCols = { askingWords?: string | null; askingValue?: number | string | null; askingUnit?: string | null; askingBasis?: string | null };
function dealAsking(deal: AskingCols | null | undefined): DealAsking | null {
  const words = String(deal?.askingWords ?? "").trim();
  if (!words) return null;
  const n = deal?.askingValue == null ? null : Number(deal.askingValue);
  return {
    words, value: n != null && Number.isFinite(n) ? n : null,
    // parse-only: a typed unit enum
    unit: (ASKING_UNITS as readonly string[]).includes(String(deal?.askingUnit)) ? deal!.askingUnit as AskingUnit : null,
    // parse-only: a typed basis enum
    basis: (ASKING_BASES as readonly string[]).includes(String(deal?.askingBasis)) ? deal!.askingBasis as AskingBasis : null,
  };
}
/** The figure unit a listing's asking unit is, as a round's figures name it (termFigures.ts). */
const ASKING_FIGURE_UNIT: Record<AskingUnit, FigureUnit> = { per_sf_month: "usd_per_sf_month", per_sf_year: "usd_per_sf_year", per_month: "usd_per_month", total: "usd" };

/**
 * A LISTING'S OWN ASKING AS THE TERMS A READER SHOWS (the listing slice, 10-17): his words under the term a round keeps a
 * rate or a price in (baseRate on a lease, purchasePrice on a sale), and the typed figure beside them, read from the deal's
 * asking columns. The readers that showed the asking from its round (the deal's status view, the deal list, the letters) read this first;
 * a listing kept before the columns, with its asking only in a round, still shows that round. Null when none is kept. Pure.
 */
function askingAsTerms(deal: AskingCols & { kind?: string | null }): { terms: Record<string, string>; figures: TermFigures } | null {
  if (!isListing(deal.kind)) return null;
  const a = dealAsking(deal);
  if (!a) return null;
  const key = deal.kind === "listing_sale" ? "purchasePrice" : "baseRate";
  return { terms: { [key]: a.words }, figures: a.value != null && a.unit ? { [key]: { value: a.value, unit: ASKING_FIGURE_UNIT[a.unit], plain: false } } : {} };
}

type RoundLike = { note?: string | null; terms?: unknown; figures?: unknown; fullTerms?: unknown; fullFigures?: unknown };
type DealForAsking = AskingCols & { id: number; kind?: string | null; businessId?: number; updatedAt?: Date | string | null; createdAt?: Date | string | null };

/** A round with the listing's own asking from its columns over the rate or price it carried. Pure. */
function withAskingOver<R extends RoundLike>(r: R, ask: { terms: Record<string, string>; figures: TermFigures }): R {
  const out: Record<string, unknown> = {
    ...r,
    terms: { ...((r.terms ?? {}) as object), ...ask.terms },
    figures: { ...((r.figures ?? {}) as object), ...ask.figures },
  };
  if ("fullTerms" in r) out.fullTerms = { ...((r.fullTerms ?? {}) as object), ...ask.terms };
  if ("fullFigures" in r) out.fullFigures = { ...((r.fullFigures ?? {}) as object), ...ask.figures };
  return out as R;
}

/**
 * The listing's own asking as the readers that list rounds show it, FOR DISPLAY ONLY and never stored: the asking from the
 * deal's columns, marked as the asking (ASKING_NOTE), ours, the listing's first. Pure.
 */
function askingStandIn<R>(deal: DealForAsking, ask: { terms: Record<string, string>; figures: TermFigures }): R {
  const at = deal.createdAt ?? deal.updatedAt ?? new Date(0);
  return {
    id: 0, businessId: deal.businessId ?? 0, dealId: deal.id, version: 1, status: "draft", authoredBy: "us", note: ASKING_NOTE,
    terms: ask.terms, figures: ask.figures, fullTerms: ask.terms, fullFigures: ask.figures, acceptedOn: null, createdAt: at,
  } as unknown as R;
}

/** The listing's own deal, by its people: no company (tenant or buyer) on it. Pure. */
export const isOwnListingDeal = (kind: string | null | undefined, people: Array<{ role: string | null }>): boolean =>
  isListing(kind) && !people.some((p) => p.role === LISTING_ROLES[String(kind)]?.other);

/**
 * A DEAL'S ROUNDS AS EVERY READER SHOWS THEM, THE LISTING'S OWN ASKING FROM ITS COLUMNS FIRST (the listing slice, 10-17;
 * the one helper every reader of the rounds uses). A listing keeps its asking on the deal and writes no round for it:
 *  - its newest asking round (kept before the columns, or holding the terms said beside the asking) shows the columns'
 *    rate or price;
 *  - the listing's own deal with no round at all shows the asking as it did when the asking was a round (a stand-in for
 *    display, marked as the asking, never written);
 *  - a company's deal, and any deal with no asking kept, is shown as it is. An older listing whose asking is only its
 *    round still shows that round. Rounds oldest first; the rows are not changed. Pure.
 */
export function roundsWithListingAsking<R extends RoundLike>(deal: DealForAsking, rounds: R[], own: boolean): R[] {
  const ask = askingAsTerms(deal);
  if (!ask) return rounds;
  if (!rounds.length) return own ? [askingStandIn<R>(deal, ask)] : rounds;
  let newest = -1;
  rounds.forEach((r, i) => { if (isAskingRow(r)) newest = i; });
  return newest < 0 ? rounds : rounds.map((r, i) => (i === newest ? withAskingOver(r, ask) : r));
}

/** The newest round as a reader shows it (latestVersion's row), the listing's own asking from its columns first. Pure. */
export function roundWithListingAsking<R extends RoundLike>(deal: DealForAsking, round: R | null | undefined, own: boolean): R | null {
  const ask = askingAsTerms(deal);
  if (!ask) return round ?? null;
  if (!round) return own ? askingStandIn<R>(deal, ask) : null;
  return isAskingRow(round) ? withAskingOver(round, ask) : round;
}

/**
 * One deal's rounds as readers show them (roundsWithListingAsking), its people read to tell the listing's own deal from a
 * company's. A deal that is no listing, or keeps no asking, is returned as it is, with nothing more read. A failed read throws.
 */
export async function shownRoundsOf<R extends RoundLike>(businessId: number, deal: DealForAsking, rounds: R[]): Promise<R[]> {
  if (!askingAsTerms(deal)) return rounds;
  return roundsWithListingAsking(deal, rounds, isOwnListingDeal(deal.kind, await partiesFor(businessId, deal.id)));
}

/** One deal's newest round as readers show it (roundWithListingAsking), its people read the same way. A failed read throws. */
export async function shownLatestOf<R extends RoundLike>(businessId: number, deal: DealForAsking, round: R | null | undefined): Promise<R | null> {
  if (!askingAsTerms(deal)) return round ?? null;
  return roundWithListingAsking(deal, round, isOwnListingDeal(deal.kind, await partiesFor(businessId, deal.id)));
}

/** Many deals' rounds as readers show them, the listings' people read in one query. A failed read throws. */
export async function shownRoundsByDeal<R extends RoundLike>(businessId: number, deals: DealForAsking[], byDeal: Map<number, R[]>): Promise<Map<number, R[]>> {
  const asking = deals.filter((d) => askingAsTerms(d));
  if (!asking.length) return byDeal;
  const people = await partiesByDeal(businessId, asking.map((d) => d.id));
  const out = new Map(byDeal);
  for (const d of asking) out.set(d.id, roundsWithListingAsking(d, byDeal.get(d.id) ?? [], isOwnListingDeal(d.kind, people.get(d.id) ?? [])));
  return out;
}

/** A listing's asking changed, as a letter's "behind its deal" check reads a round (loiWork.ts behindBy). */
type AskingChange = { version: number; at: Date; authoredBy: "us"; figures: TermFigures; changes: Array<{ field: string; label: string; from: string | null; to: string | null }> };

/**
 * EACH CHANGE OF A LISTING'S OWN ASKING, FROM THE RECORD OF CHANGES (the listing slice, 10-17): the asking lives on the deal
 * and no longer writes a round, so a letter or a form made before it changed is told it is behind from the listing store's
 * own logged rows (recordChanges, kind listing_facts), the typed asking field before and after, by its time. No word is read.
 * Newest first, by deal id; deals that are no listing are not read. A failed read throws.
 */
export async function askingChangesByDeal(businessId: number, deals: Array<{ id: number; kind?: string | null }>): Promise<Map<number, AskingChange[]>> {
  const out = new Map<number, AskingChange[]>();
  const listings = deals.filter((d) => isListing(d.kind));
  if (!listings.length) return out;
  const { getDb } = await import("../../db");
  const { recordChanges } = await import("../../../drizzle/schema");
  const { LISTING } = await import("./entities");
  const { and, desc, eq, inArray } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ recordId: recordChanges.recordId, before: recordChanges.before, after: recordChanges.after, createdAt: recordChanges.createdAt }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, LISTING.changeKind), eq(recordChanges.status, "applied"), inList(recordChanges.recordId, listings.map((d) => d.id))))
    .orderBy(desc(recordChanges.id));
  const kindOf = new Map(listings.map((d) => [d.id, d.kind] as const));
  for (const r of rows) {
    const before = (r.before ?? {}) as Record<string, unknown>;
    const after = (r.after ?? {}) as Record<string, unknown>;
    if (!("asking" in after) || after.asking === (before.asking ?? null)) continue;
    const sale = kindOf.get(r.recordId) === "listing_sale";
    const field = sale ? "purchasePrice" : "baseRate";
    out.set(r.recordId, [...(out.get(r.recordId) ?? []), {
      version: 0, at: new Date(r.createdAt as unknown as string), authoredBy: "us", figures: {},
      changes: [{ field, label: sale ? "Asking price" : "Asking rent", from: before.asking == null ? null : String(before.asking), to: after.asking == null ? null : String(after.asking) }],
    }]);
  }
  return out;
}

/** A deal's timeline (newest first) with its asking's changes in among its rounds, by time. Pure. */
export function withAskingChanges<T extends { at: unknown }>(timeline: T[], changes: AskingChange[] | undefined): T[] {
  if (!changes?.length) return timeline;
  return [...timeline, ...(changes as unknown as T[])].sort((a, b) => new Date(b.at as string).getTime() - new Date(a.at as string).getTime());
}

/** The asking as he said it, for a line he reads; null when none is kept. Pure. */
export const askingWordsOf = (deal: AskingCols | null | undefined): string | null => dealAsking(deal)?.words ?? null;

/**
 * A DEAL'S ROUNDS LESS THE LISTING'S ASKING (the test lane's night #41, 10-12: the asking, kept as a round of ours,
 * read as our offer "waiting on them 63 days"). The asking round is known by its own mark (dealTerms ASKING_NOTE).
 * Any other deal's rounds are returned as they are. Pure.
 */
export function roundsLessAsking<T extends { note?: string | null; authoredBy?: string | null; terms?: unknown }>(rounds: T[], kind: string | null | undefined): T[] {
  if (!isListing(kind)) return rounds;
  return rounds.filter((r) => !isAskingRow(r));
}

// ── The listing's days, kept on the deal ─────────────────────────────────────────

/** The day said: "April 1, 2027". Pure. */
export const daySaid = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

// ── A suite's size, kept on the deal ────────────────────────────────────────────

/**
 * THE SIZE OF THE SPACE A DEAL IS ON IS ITS OWN NUMBER (the owner, 10-16, #3798/#3801: Suite A's 2,400 SF was kept as a
 * line of text in the deal's notes, the flyer could not read it, and printed the building's 6,000 from a note). The deal's
 * spaceSf column holds Claude's typed spaceSf (g13): a suite's own size, or the building's on a whole-building deal. Nothing
 * else is read for it: no notes, no title, no building row. Null when none was given.
 */

/** A deal's size: its own spaceSf, else the building's for a deal on no suite (lists only; step 3 of the owner's plan). Pure. */
export const dealSizeFrom = (deal: { suite: string | null; spaceSf?: number | null }, buildingSf: number | null | undefined): number | null =>
  deal.spaceSf ?? (suiteKey(deal.suite) ? null : buildingSf ?? null);

/** The space's size on one listing: the newest deal on it that has one. Pure. */
export const listingSuiteSize = (deals: Array<Pick<ListingDeal, "id" | "spaceSf">>): number | null =>
  [...deals].sort((a, b) => b.id - a.id).map((d) => d.spaceSf).find((n): n is number => n != null) ?? null;

/** The size of the space a deal is on: its spaceSf, and nothing else. Pure. */
export const spaceSizeOf = (deal: { spaceSf?: number | null }): { sf: number | null; suite: boolean } =>
  ({ sf: deal.spaceSf ?? null, suite: deal.spaceSf != null });

/**
 * The space's size written onto a deal, and onto every deal on its suite's listing (as the asking is), so each
 * reads the same. Returns the ids written. A read or a write that fails throws (G8): never a size said as set that is not.
 */
export async function setSuiteSize(businessId: number, deal: { id: number; kind: string; suite: string | null; propertyId?: number | null }, sf: number): Promise<number[]> {
  const onListing = isListing(deal.kind) && suiteKey(deal.suite) ? await dealsOnListing(businessId, deal.kind, [deal.propertyId], deal.suite, deal.id) : [];
  const ids = Array.from(new Set([deal.id, ...onListing.map((d) => d.id)]));
  // A LISTING'S SPACE SIZE IS THE LISTING'S FACT (phase 1): through the listing store on each of its deals, one change line
  // each with what it was, in the change set or transaction the caller is in, all or none. Another kind of deal keeps its
  // size on the deal as before (its own contract is Phase 3).
  if (isListing(deal.kind)) {
    const { LISTING } = await import("./entities");
    const { RefusedWrite, applyChanges } = await import("../../entities/store");
    const r = await applyChanges(businessId, ids.map((id) => ({ entity: LISTING, id, patch: { spaceSf: Math.round(sf) } })), { op: "fix" });
    if (!r.ok) throw new RefusedWrite(r.refused);
    return ids;
  }
  const done: number[] = [];
  for (const id of ids) {
    await updateDeal(businessId, id, { spaceSf: Math.round(sf) });
    done.push(id);
  }
  return done;
}

/**
 * THE BUILDING'S LANDLORD FROM ITS LISTING (Flow 2 bridge, 10-06): a notice on his form left [LANDLORD]
 * blank though the landlord was on the building's listing deal. Our client on a listing deal on this
 * building (the landlord, or the seller of a sale listing): the listing's own deal first (listingOwnId),
 * newest listing first; else the newest listing deal with our client on it. Null when none. A failed read throws (G8).
 */
export async function listingLandlordOf(businessId: number, propertyId: number | null | undefined): Promise<string | null> {
  if (propertyId == null) return null;
  const rows = (await listDeals(businessId)).filter((d) => d.propertyId === propertyId && isListing(d.kind));
  if (!rows.length) return null;
  const people = await partiesByDeal(businessId, rows.map((d) => d.id));
  const on = (d: { id: number; kind: string }, side: "ours" | "other") => ((people.get(d.id) ?? []) as Array<{ role: string; contactId: number; name: string | null }>)
    .filter((p) => p.role === LISTING_ROLES[d.kind][side] && !!p.name).map((p) => ({ contactId: p.contactId, name: p.name as string }));
  // One listing is one kind, building row and suite: each listing's own deal, newest listing first.
  const groups = new Map<string, typeof rows>();
  for (const d of rows) {
    const key = `${d.kind}|${suiteKey((d as { suite?: string | null }).suite)}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const owns = Array.from(groups.values())
    .map((g) => g.find((d) => d.id === listingOwnId(g.map((x) => ({ id: x.id, other: on(x, "other") })))))
    .filter((d): d is (typeof rows)[number] => !!d)
    .sort((a, b) => b.id - a.id);
  for (const d of [...owns, ...[...rows].sort((a, b) => b.id - a.id)]) {
    const ours = on(d, "ours");
    if (ours.length) return ours.map((p) => p.name).join(" and ");
  }
  return null;
}

// ── One listing's deals, and who each is with ────────────────────────────────────

export type ListingDeal = {
  id: number; title: string; kind: string | null; stage: string; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; notes: string | null; spaceSf: number | null; propertyId: number | null;
  /** The day it was marked off-market (deals.offMarketOn), or null. */
  offMarketOn: string | null;
  /** The suite as typed (deals.suite); "" for none. */
  suite: string;
  /** The listing's current asking on this deal (deals' asking columns; dealAsking). */
  asking: DealAsking | null;
  /** Our client on it: the landlord or the seller. */
  ours: Array<{ contactId: number; name: string }>;
  /** The company the deal is with: the tenant or the buyer. */
  other: Array<{ contactId: number; name: string }>;
  /** When the deal was opened, and when it was closed as won or lost: which deals a signing stands over is read from these. */
  openedAt?: Date | string | null;
  closedAt?: Date | string | null;
};
/**
 * The listing's OWN deal: the first opened on the listing, while it has no company on it. It is
 * our client's (the landlord's or seller's) and takes no company's terms; each company has its own
 * deal beside it (Flow 2, 10-06). Null when the first deal has a company (one opened before this
 * rule, or a listing whose first deal named the company). Pure.
 */
export function listingOwnId(deals: Array<Pick<ListingDeal, "id" | "other">>): number | null {
  const first = [...deals].sort((a, b) => a.id - b.id)[0];
  return first && !first.other.length ? first.id : null;
}


/**
 * The deals on one listing, oldest first: the same kind on the same building row(s) and the
 * same suite, whatever their stage (a lost deal is still that company's deal; an archived one
 * is not read). `alsoId` is one deal read with them whatever its building.
 *
 * EVERY READ IS STRICT (G8, 10-17; the desk, 10-10): a failed read throws, for every caller. Softened in here, a
 * failed read came back as "no other deal on this listing", and no caller's own catch ever heard of it.
 * `_strict` is kept only so the calls that still pass it compile; it changes nothing.
 */
export async function dealsOnListing(businessId: number, kind: string, propertyIds: Iterable<number | null | undefined>, suite: string | null | undefined, alsoId?: number, _strict?: boolean): Promise<ListingDeal[]> {
  const roles = LISTING_ROLES[kind];
  const ids = new Set(Array.from(propertyIds).filter((n): n is number => typeof n === "number"));
  if (!roles || (!ids.size && alsoId == null)) return [];
  const rows = (await listDeals(businessId))
    .filter((d) => d.id === alsoId || (d.kind === kind && d.propertyId != null && ids.has(d.propertyId) && suiteKey(d.suite) === suiteKey(suite)))
    .sort((a, b) => a.id - b.id);
  const people = await partiesByDeal(businessId, rows.map((d) => d.id));
  const named = (dealId: number, role: string) => ((people.get(dealId) ?? []) as Array<{ role: string; contactId: number; name: string | null }>)
    .filter((p) => p.role === role && !!p.name).map((p) => ({ contactId: p.contactId, name: p.name as string }));
  return rows.map((d) => ({ id: d.id, title: d.title, kind: d.kind, stage: d.stage, outcome: d.outcome ?? null, archivedAt: d.archivedAt ?? null, deletedAt: d.deletedAt ?? null, notes: d.notes ?? null, offMarketOn: d.offMarketOn ?? null, spaceSf: d.spaceSf ?? null, propertyId: d.propertyId ?? null, suite: d.suite?.trim() ?? "", asking: dealAsking(d), ours: named(d.id, roles.ours), other: named(d.id, roles.other),
    openedAt: (d as { openedAt?: Date | null }).openedAt ?? null, closedAt: (d as { closedAt?: Date | null }).closedAt ?? null }));
}

/**
 * The ARCHIVED deals on one listing (the same kind, building row(s) and suite), with who each is
 * with. dealsOnListing never reads them, so a company whose own deal was archived got a second
 * deal on the listing (Bug 300). A failed read throws, for every caller (G8; Bug 696: a door that opens a deal
 * when none is found must not take a failed read for "none"). `_strict` changes nothing; old calls still pass it.
 */
export async function archivedOnListing(businessId: number, kind: string, propertyIds: Iterable<number | null | undefined>, suite: string | null | undefined, _strict?: boolean): Promise<Array<{ id: number; title: string; stage: string; notes: string | null; other: Array<{ contactId: number; name: string }> }>> {
  const roles = LISTING_ROLES[kind];
  const ids = new Set(Array.from(propertyIds).filter((n): n is number => typeof n === "number"));
  if (!roles || !ids.size) return [];
  const rows = (await listArchivedDeals(businessId))
    .filter((d) => d.kind === kind && d.propertyId != null && ids.has(d.propertyId) && suiteKey(d.suite) === suiteKey(suite) && !(d as { deletedAt?: Date | null }).deletedAt);
  if (!rows.length) return [];
  const people = await partiesByDeal(businessId, rows.map((d) => d.id));
  return rows.map((d) => ({
    id: d.id, title: d.title, stage: d.stage, notes: d.notes ?? null,
    other: ((people.get(d.id) ?? []) as Array<{ role: string; contactId: number; name: string | null }>)
      .filter((p) => p.role === roles.other && !!p.name).map((p) => ({ contactId: p.contactId, name: p.name as string })),
  }));
}

/**
 * The listing's asking figure. A new figure is written to every deal on the listing that is
 * not closed as won, so they all carry the same one; read from a deal in play first (the
 * newest), then from the newest deal of any stage. Pure.
 */
export const currentListingAsking = (deals: Array<Pick<ListingDeal, "asking" | "kind" | "stage" | "outcome" | "archivedAt" | "deletedAt">>): DealAsking | null => {
  const kept = (rows: typeof deals) => [...rows].reverse().map((d) => d.asking).find((a): a is DealAsking => !!a) ?? null;
  return kept(deals.filter((d) => dealOpen(d))) ?? kept(deals);
};

// ── Whose round it is ────────────────────────────────────────────────────────────

type WhoseRound =
  /** Record it on this deal. `putOn` is the company to put on the deal as the other side, when it has none yet. `note` is one more line for the reply. */
  | { go: true; putOn?: string; note?: string }
  /**
   * Not this deal's company: nothing is written HERE, and the reply says where it goes. When
   * Claude typed the company, the caller does the rest in the same call (Bug 274): `there` is
   * that company's own deal on the listing, `open` the company whose own deal is to be opened.
   */
  | { go: false; reply: string; there?: number; open?: string; listingOwn?: true };

/** Someone who enquired about the building: the person, and the company they are with when he gave one. */
export type Enquirer = { name: string; company?: string };

/**
 * The company a round is from or to, as Claude passed it: its contact by #id (companyId), its name, and whether Claude
 * says it is a company not on file (confirmed). Who it is, is the id; the name is said, and alone only lists who it could be.
 */
type RoundCompany = { name: string; id?: number | null; isNew?: boolean; said?: boolean };

/**
 * Whether a round said on one listing deal belongs on it. Pure: the deal, its listing's deals (every stage), and the
 * company Claude named. WHO THE COMPANY IS, IS ITS CONTACT ID (g9a, rule 14): no name is compared to decide it.
 *
 *  - By its id, the company is our client, or the company this deal is with: recorded.
 *  - By its id, it is a company with its own deal on the listing: not recorded here; that deal is named, and a lost
 *    one is said to be lost (a round on it reopens it).
 *  - By its name alone, beside parties on the listing it could be: nothing is recorded; each is listed with its
 *    contact id, and Claude calls again with companyId, or confirmed: true for another company.
 *  - This deal is the LISTING'S OWN (the first opened on the listing, with no company on it): it is our client's and
 *    never takes a company's terms (Flow 2, 10-06). The company's own deal beside it is named, or opened by the caller
 *    (`open`). A company's terms with no company typed are not recorded either; our own figure (the asking) is.
 *  - This deal has nobody on the other side yet and is not the listing's own: recorded; the company goes on it.
 *  - Anyone else: not recorded. How its own deal is opened is said.
 *  - No company named: recorded on this deal. His sentence is not read for a name (the removal pass, 10-05).
 */
function whoseRound(
  kind: string,
  deal: ListingDeal,
  siblings: ListingDeal[],
  company: RoundCompany | null,
  /** The round is the company's side (their offer, terms agreed with them), not our own figure. */
  theirs = false,
): WhoseRound {
  const roles = LISTING_ROLES[kind];
  if (!roles) return { go: true };
  const others = siblings.filter((s) => s.id !== deal.id);
  const withNames = deal.other.map((p) => p.name);
  const withWhom = withNames.length ? `the deal with ${withNames.join(" and ")}` : `a deal with no ${roles.other} on it yet`;
  /** How to say "it is this deal's company after all": its contact id. */
  const afterAll = deal.other.length ? ` If this round is ${namePossessive(withNames.join(" and "))} after all, call again with companyId ${deal.other[0].contactId}.` : "";
  /** Claude's own instruction, in the paragraph that never reaches the owner (Bug 341). */
  const forClaude = (s: string) => (s.trim() ? `\n\n[For you, not the owner: ${s.trim()}]` : "");
  const elsewhere = (at: ListingDeal) => {
    const who = at.other.map((p) => p.name).join(" and ");
    const where = at.stage === "lost" ? `${namePossessive(who)} deal on this listing is **${at.title}**, marked lost; a round recorded there reopens it.`
      : isWonStage(at.stage) ? `${namePossessive(who)} deal on this listing is **${at.title}**, and it is closed.`
        : `${who} has its own deal on this listing: **${at.title}**.`;
    return `**${deal.title}** is ${withWhom}, so nothing was recorded on it. ${where}${forClaude(`${isWonStage(at.stage) ? "" : `Record this round there: call again with dealId ${at.id}.`}${afterAll}`)}`;
  };

  const named = (company?.name ?? "").trim();
  const id = company?.id ?? null;
  /** Claude named the company itself, in its typed fields: only then is a round carried to that company's own deal by the caller. */
  const typed = !!named || id != null;
  /** The listing's own deal: the first opened on it, with no company on it. Our client's, never a company's (Flow 2, 10-06). */
  const listingOwn = listingOwnId([deal, ...others]) === deal.id;
  const whose = deal.ours.length ? `${namePossessive(deal.ours.map((p) => p.name).join(" and "))}` : `the ${namePossessive(roles.ours)}`;
  const ownLine = `**${deal.title}** (#${deal.id}) is the listing itself, ${whose} as the ${roles.ours}, so nothing was recorded on it: each company's terms go on that company's own deal beside it.`;
  if (!typed) {
    if (listingOwn && theirs) {
      return { go: false, reply: `${ownLine} Which company are these terms from?${forClaude(`the same call again with companyId (the company's contact #id) or company: "<the company>" (and dealId ${deal.id}) puts them on that company's own deal, opened beside the listing when it has none. If he did not say which company, ask him.`)}` };
    }
    return { go: true };
  }
  if (id != null) {
    if (deal.ours.some((p) => p.contactId === id) || deal.other.some((p) => p.contactId === id)) return { go: true };
    const at = others.find((s) => s.other.some((p) => p.contactId === id));
    if (at) return { go: false, reply: elsewhere(at), ...(!isWonStage(at.stage) ? { there: at.id } : {}), ...(listingOwn ? { listingOwn: true as const } : {}) };
  } else if (!company?.isNew) {
    // A NAME ALONE IS LISTED, NEVER MATCHED: the parties on this listing it could be, each by its contact id.
    const could = partiesToRead(partiesOnListing([deal, ...others]), named);
    if (could.length) {
      return { go: false, reply: `Nothing was recorded on **${deal.title}**: "${named}" could be one of the parties on this listing, and I do not decide that by the name.`
        + forClaude(`on this listing:\n${partyLines(could)}\nIf it is one of these, call again with companyId <that contact's #id>. If it is another company, call again with company: "${named}" and confirmed: true. Ask him only if you cannot tell.`) };
    }
  }
  const opensAs = named || (id != null ? `contact #${id}` : "");
  if (!withNames.length) {
    if (listingOwn) {
      return {
        go: false,
        reply: `${ownLine} ${opensAs} has no deal on this listing yet.${forClaude(`Open its own deal (change_record {"kind":"deal","op":"open_listing","patch":{"kind":"${kind}","title":"<its name>","propertyId":${deal.propertyId},${deal.suite ? `"suite":"${deal.suite}",` : ""}"companyId":${id ?? `<${opensAs}'s contact #id>`}}}; the ${roles.ours} is carried), then record these terms on it.`)}`,
        open: opensAs,
        listingOwn: true,
      };
    }
    return { go: true, putOn: opensAs };
  }
  const open = `change_record {"kind":"deal","op":"open_listing","patch":{"kind":"${kind}","title":"<its name>","propertyId":${deal.propertyId},${deal.suite ? `"suite":"${deal.suite}",` : ""}"companyId":${id ?? `<${opensAs}'s contact #id>`}}}`;
  return {
    go: false,
    // What he reads, in plain words; what Claude is to call, in its own paragraph that never reaches him (Bug 341).
    reply: `**${deal.title}** is ${withWhom}, so nothing was recorded on it: on a listing each company has its own deal, with only its own rounds. ${opensAs} has no deal on this listing yet.`
      + forClaude(`Open its own deal (${open}; the ${roles.ours} is carried), then record this round on it.${afterAll}`),
    // The company Claude typed, on no deal of this listing: its own deal, opened by the caller (Bug 274).
    open: opensAs,
  };
}

/** Who enquired about a building, from its vacancies: each prospect, with the company they are with. A failed read throws, never nobody. */
export async function enquirersOf(businessId: number, propertyId: number | null | undefined): Promise<Enquirer[]> {
  if (!propertyId) return [];
  return (await leasings(businessId))
    .filter((l) => l.propertyId === propertyId).flatMap((l) => l.prospects).map((p) => ({ name: p.name, ...(p.company ? { company: p.company } : {}) }));
}

/**
 * Claude's typed company for a listing round: its contact #id (companyId), its name as said, and confirmed: true for a
 * company not on file (g9a). No word of his is read to check it. Null when neither id nor name was passed.
 */
export const typedCompany = (company: unknown, companyId?: unknown, confirmed?: unknown): RoundCompany | null => {
  const name = typeof company === "string" ? company.trim() : "";
  // parse-only: our own #id digits as Claude passed them
  const idText = String(companyId ?? "").replace(/^#/, "").trim();
  const id = /^\d+$/.test(idText) ? Number(idText) : null; // parse-only: our own #id digits
  if (!name && id == null) return null;
  const isNew = confirmed === true || String(confirmed ?? "").trim().toLowerCase() === "true";
  return { name, ...(id != null ? { id } : {}), ...(isNew ? { isNew } : {}) };
};

/**
 * The check for any tool that writes a round on a listing deal: the deal read with its listing, and whose round this
 * is. A deal that is not a listing always goes.
 */
export async function checkRound(
  businessId: number,
  deal: { id: number; kind: string; title: string; suite: string | null; propertyId?: number | null },
  company: RoundCompany | null,
  /** The round is the company's side: their offer, or terms agreed with them. On the listing's own deal it needs a company. */
  theirs = false,
): Promise<WhoseRound> {
  if (!isListing(deal.kind)) return { go: true };
  // A CHECK THAT CANNOT BE MADE STOPS THE WRITE (Bug 696, the desk, 10-10): the listing's deals unread answered "go",
  // so a round was written with no look at whose deal this is. Now nothing is written and that is said.
  const unread = { go: false as const, reply: `The deals on this listing could not be read, so nothing was recorded on **${deal.title}**.` };
  const failed = (what: string) => (e: unknown) => { console.error(`[check round] biz=${businessId} deal #${deal.id}: ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); return null; };
  const onListing = await dealsOnListing(businessId, deal.kind, [deal.propertyId], deal.suite, deal.id).catch(failed("the deals on its listing"));
  if (!onListing) return unread;
  const mine = onListing.find((d) => d.id === deal.id);
  if (!mine) return { go: true };
  // The company Claude named by its contact #id is that contact, under its name on file; an id that is no contact is said.
  if (company?.id != null) {
    const contacts = await contactsRead<{ id: number; name: string }>(businessId).catch(failed("your contacts"));
    if (!contacts) return { go: false, reply: `Your contacts could not be read just now, so nothing was recorded on **${deal.title}**.` };
    const c = contacts.find((x) => x.id === company!.id);
    if (!c) return { go: false, reply: `Nothing was recorded on **${deal.title}**.${forClaude(`there is no contact #${company.id}. Pass the company's contact #id from a list, or its name with confirmed: true for a company not on file.`)}` };
    company = { ...company, name: company.name.trim() || c.name };
  }
  const whose = whoseRound(deal.kind, mine, onListing, company, theirs);
  // Not this deal's company, and no deal of theirs in the book: one archived is brought back, never a second opened (Bug 300).
  // By the company's contact id; a name alone lists the archived deals' parties it could be.
  if (!whose.go && whose.there == null && company && (company.id != null || company.name.trim())) {
    const archived = await archivedOnListing(businessId, deal.kind, [deal.propertyId], deal.suite).catch(failed("the archived deals on its listing"));
    if (!archived) return unread;
    if (company.id != null) {
      const shelved = archived.find((d) => d.other.some((p) => p.contactId === company.id));
      if (shelved) return { go: false, reply: archivedDealReply(company.name.trim() || shelved.other[0].name, shelved.title) };
    } else if (!company.isNew) {
      const could = partiesToRead(partiesOnListing(archived).filter((p) => p.side === "other"), company.name);
      if (could.length) {
        return { go: false, reply: `Nothing was recorded on **${deal.title}**: "${company.name.trim()}" could be a company whose deal on this listing is archived.${forClaude(`archived on this listing:\n${partyLines(could)}\nIf it is one of these, call again with companyId <that contact's #id> (its archived deal is then named). If it is another company, call again with confirmed: true.`)}` };
      }
    }
  }
  return whose;
}

/** A company's own deal on a listing is archived: what is said, and nothing opened or recorded (Bug 300). Pure. */
const archivedDealReply = (company: string, title: string): string =>
  `${namePossessive(company)} own deal on this listing, ${title}, is archived. Nothing was opened or recorded.\n${JSON.stringify({ data: { archived: { title } }, next: [{ job: "change_a_record", kind: "deal", args: { op: "restore" } }, { job: "save_round" }] })}`;
