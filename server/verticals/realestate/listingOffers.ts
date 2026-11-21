/**
 * THE OFFERS ON ONE LISTING, SIDE BY SIDE (New feature 70; the plan is at the top of
 * the plan, 10-01).
 *
 * On a listing each company's negotiation is its own deal (listingDeals.ts). Two rounds of ONE
 * deal could be compared; competing offers could not. This reads every deal on the listing and
 * says them next to each other: the asking figure, then for each company where its deal stands,
 * the terms AS THEY STAND between the two sides and who moved last, the round before that, and
 * what the deal still lacks. A round carries forward what was not mentioned, so the newest
 * round is the state of the negotiation, not one side's own words: it is never called "their
 * offer" (the independent read, 10-01: a free month we offered was shown, and emailed, as theirs).
 *
 * ONE COMPARABLE FIGURE, AND ONLY FROM CLAUDE'S FIGURES: a lease's rate over its whole term with
 * the free months taken out, shown WITH THE SUM THAT MADE IT. Only when the round carries a typed
 * figure for the rate per foot, the term and the free rent (termFigures.ts); a rent that steps up
 * has none. It is stored nowhere: it is never a term.
 *
 * NOTHING RANKS THE OFFERS. No score and no rule picks one: which to take is the owner's, and
 * Claude's to talk through from these facts.
 *
 * A MESSAGE TO EACH COMPANY, HELD. Either the fixed request for a best and final offer (with
 * the day he said), or his own words, or both. One message a company with a deal in play, held
 * on one record. Each carries that request and the terms as they stand with THAT company only.
 *
 * WHAT IS KEPT OUT OF IT. The listing is named from the building's own row (its street, this
 * suite, its town), never from a deal's name, which he can rename to carry a company. No code
 * reads the message for another company's name or figure (the audit, 10-05): each message is
 * written by code from that company's own deal and his words, and held for his yes, where he reads it.
 *
 * WHAT A MESSAGE RESTS ON IS CHECKED WHEN IT IS SENT. Each held message carries a mark of the
 * deal it was written from: its company, its rounds, the terms as they stood, the listing's
 * name. At his "send it" the deal is read again, and a message whose mark no longer matches
 * does not go (stillStands, called from heldSend.ts). So a round undone, corrected or settled,
 * a company replaced, a deal archived or renamed, by ANY door, cannot send a stale message.
 * The doors that write a round also withdraw what is waiting, so he hears of it early.
 */
import { modelText, printSaid, readResult } from "../../records/renderRecords";
import { isWonStage } from "../../../shared/dealStage";
import { months, ratePerSfMonth, squareFeet, termOnRound, wordsWithFigure, type TermFigures } from "./termFigures";
import { zoneOf } from "./zone";
import { randomUUID } from "node:crypto";
import { getBusinessById, getCustomersByBusinessId, getTasksByBusiness, getTasksOfKind } from "../../db";
import { completeTask } from "../../taskStore";
import { safeZone } from "../../timezone";
import { dealOfCall } from "./dealWork";
import { getDeal, getProperty, listDeals } from "./deals";
import { LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS, foldRounds, isCarriedRow, isClosedRound, listVersions, humanTerm } from "./dealTerms";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { byTask, heldRowsOf, insertHeldTask, withdrawHeldOn, type HeldTaskValues } from "./heldSendStore";
import { forClaude } from "../../whichOne";
import { LISTING_ROLES, dealsOnListing, enquirersOf, isListing, currentListingAsking, listingSuiteSize, roundsLessAsking, suiteKey, type Enquirer, type ListingDeal } from "./listingDeals";
import { namePossessive } from "../../../shared/possessive";
import { dealOpen } from "./entities/deal";

type Biz = { id: number; name: string; timezone?: string | null; email?: string | null };
type Terms = Record<string, string>;

export const OFFER_REPLY_TITLE_PREFIX = "Offer replies: ";

/** One listing, as a key a held record carries: its kind, its building row and its suite. Never matched by a title. Pure. */
export const listingKeyOf = (deal: { kind: string; propertyId?: number | null; title: string; suite: string | null; id?: number }): string =>
  // A deal with no building row is a listing of its own: keyed by itself, so one such deal's round never withdraws another's messages.
  `${deal.kind}|${deal.propertyId ?? (deal.id ? `d${deal.id}` : 0)}|${suiteKey(deal.suite)}`;

// ── The comparable figure (pure) ─────────────────────────────────────────────────

/**
 * A lease's rate over its whole term with the free months taken out, and the sum that made it, from
 * Claude's figures (termFigures.ts; the owner 10-05: no figure is read from words). Null unless the
 * rate (per SF), the term and the free rent each have a figure and the free months are fewer than the
 * term. In the rate's own unit. Rounded to the cent. For the answer only; never stored. Pure.
 */
export function comparable(terms: Terms, figures: TermFigures = {}): { figure: string; how: string } | null {
  // A rent that steps up over the term is not one rate over it (the read, 10-01).
  if (String(terms.annualIncrease ?? "").trim()) return null;
  const r = figures.baseRate;
  const rate = r && (r.unit === "usd_per_sf_month" || r.unit === "usd_per_sf_year") ? r.value : null;
  const term = months(figures.term);
  const free = months(figures.freeRent);
  if (rate == null || term == null || free == null || free <= 0 || free >= term) return null;
  const over = Math.round(((rate * (term - free)) / term) * 100) / 100;
  return { figure: `$${over.toFixed(2)}`, how: `$${rate.toFixed(2)} for ${term - free} of ${term} months is $${over.toFixed(2)} over the whole term, in the rate's own unit` };
}

/**
 * WHAT A LEASE COMES TO OVER ITS WHOLE TERM, IN DOLLARS (Flow 2, 10-05: "which one is better over the
 * whole term" had no answer, the building's 6,500 SF passed at the open never being read). The rate per
 * SF times the size times the months paid (the term less the free months), with the sum that made it.
 * Only from Claude's figures: the rate per SF, the term in months, the free rent in months when the
 * round has free rent, and the size: the round's own premises figure, else the building's size on file
 * when the round names no premises. A rent that steps up has none. For the answer only. Pure.
 */
export function overTerm(terms: Terms, figures: TermFigures = {}, buildingSf?: number | null, suite = false, /** The size is the listed space's, kept on the listing's deals (a listing on no suite). */ space = false, /** Where a size not on the round came from, said beside it (calculate: the size Claude gave). */ sizeSaid?: string): { total: string; how: string; months: number; perYear: string } | null {
  if (String(terms.annualIncrease ?? "").trim()) return null;
  const rate = ratePerSfMonth(figures.baseRate);
  const term = months(figures.term);
  const hasFree = !!String(terms.freeRent ?? "").trim();
  const free = hasFree ? months(figures.freeRent) : 0;
  const premisesSaid = !!String(terms.premises ?? "").trim();
  const size = premisesSaid ? squareFeet(figures.premises) : buildingSf ?? null;
  if (rate == null || term == null || free == null || size == null || size <= 0 || free >= term) return null;
  const paid = term - free;
  const total = Math.round(rate * size * paid);
  const per = figures.baseRate!.unit === "usd_per_sf_year" ? `$${figures.baseRate!.value.toFixed(2)}/SF/yr ÷ 12` : `$${rate.toFixed(2)}/SF/mo`;
  // A year of it on average over the whole term, free months included: totals over terms of different lengths are not on one footing (Flow 2, 10-06).
  const perYear = Math.round((total * 12) / term);
  return {
    total: `$${total.toLocaleString("en-US")}`,
    how: `${per} × ${size.toLocaleString("en-US")} SF${premisesSaid ? "" : sizeSaid ? ` (${sizeSaid})` : suite ? " (the suite's size on file)" : space ? " (the space's size on file)" : " (the building's size on file)"} × ${paid} month${paid === 1 ? "" : "s"} paid${free ? ` (${term} less ${free} free)` : ""} = $${total.toLocaleString("en-US")}`,
    months: term,
    perYear: `$${perYear.toLocaleString("en-US")}`,
  };
}

// ── One company's deal, as the side by side reads it ─────────────────────────────

export type Standing = { by: "them" | "us"; terms: Terms; /** Claude's figures on the round (termFigures.ts). */ figures?: TermFigures; on: Date | string; /** Recorded as agreed by both sides. */ agreed?: boolean; /** Declined or overtaken: no longer on the table (Flow 2, 10-06). */ closed?: boolean };
export type OfferRow = {
  deal: ListingDeal;
  /** Whether the company has made an offer at all: a round from their side. */
  offered: boolean;
  /** The newest round, whoever made it: the terms as they stand between the two sides, and who moved last. */
  latest: Standing | null;
  /** The newest round from the other side before it. */
  before: Standing | null;
  /** Who a message to this company goes to: the first party on the other side with an address. */
  contact: { id: number; name: string; email: string } | null;
  /** The others on the company's side of the deal, who are NOT written to. */
  alsoOn: string[];
  /** How many rounds the deal has (the facts carried at its opening are not one). */
  rounds: number;
  /** The size of the space on file: the building's own row on a listing of the whole building; on a suite, the suite's size kept on its listing's deals, never the building's. */
  buildingSf?: number | null;
  /** buildingSf is the suite's (Flow 2 bridge, 10-06). */
  suiteSize?: boolean;
  /** buildingSf is the listed space's, kept on the listing's deals, on a listing of no suite (the test lane's T-10, 10-20). */
  spaceSize?: boolean;
};

const labelsFor = (kind: string): Record<string, string> => (kind === "listing_sale" ? PURCHASE_FIELD_LABELS : LEASE_FIELD_LABELS);
const filled = (terms: Terms): Terms => Object.fromEntries(Object.entries(terms).filter(([, v]) => String(v ?? "").trim()));
/** What a broker reads first when offers are side by side: the money and the term. */
const FIRST = ["baseRate", "purchasePrice", "term", "freeRent", "premises", "tiAllowance", "securityDeposit", "earnestMoney", "inspectionDays", "closingDays"];

/**
 * A round's terms as he reads them: the money first, each under its own label, in his words, with
 * Claude's figure beside a term when the round has one (termFigures.ts; the owner 10-05). Pure.
 */
export function sayTerms(kind: string, terms: Terms, figures: TermFigures = {},
  /**
   * His own reply, the figure first (the test lane's Flow 2, 10-15: the side by side read "term five years." and "term
   * three." with the 60 and 36 months typed on the rounds): as the deal's panel says a term (termOnRound). Left out, a
   * message to a company, his words first, as before.
   */
  figureFirst = false): string {
  const kept = filled(terms);
  const labels = labelsFor(kind);
  // parse-only: field keys
  const order = [...FIRST, ...Object.keys(labels).filter((k) => !FIRST.includes(k))];
  const keys = Object.keys(kept).sort((a, b) => (order.indexOf(a) < 0 ? 999 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 999 : order.indexOf(b)));
  return keys.map((k) => `${(labels[k] ?? humanTerm(k)).toLowerCase()} ${figureFirst ? termOnRound(k, String(kept[k]), figures, labels[k] ?? humanTerm(k)) : wordsWithFigure(String(kept[k]), figures[k])}`).join(" · ");
}

/** What a company's deal still lacks before it can be weighed against the others. Pure. */
export function lacks(kind: string, row: OfferRow): string[] {
  const roles = LISTING_ROLES[kind];
  const t = row.latest?.terms ?? {};
  const has = (k: string) => !!String(t[k] ?? "").trim();
  const out: string[] = [];
  if (!row.deal.other.length) out.push(`no ${roles?.other ?? "company"} on it`);
  if (!row.offered) out.push("no offer from them yet");
  else if (kind === "listing_sale") { if (!has("purchasePrice")) out.push("no price"); }
  else {
    if (!has("baseRate")) out.push("no rate");
    if (!has("term")) out.push("no term");
    if (!has("premises") && !row.buildingSf) out.push("no size");
  }
  if (row.deal.other.length && !row.contact) out.push("no email on file for them");
  return out;
}

/** Whether a signing stands over another deal on its listing: that deal was already open when it was signed. A date that cannot be read counts as standing. Pure. */
export function standsOverDeal(signed: Pick<ListingDeal, "closedAt">, other: Pick<ListingDeal, "openedAt">): boolean {
  const t = (d: Date | string | null | undefined) => { const n = d == null ? NaN : new Date(d).getTime(); return Number.isNaN(n) ? null : n; };
  const [at, opened] = [t(signed.closedAt), t(other.openedAt)];
  return at == null || opened == null || at >= opened;
}

/** The side by side, as the reply. Pure: the rows, the asking, the day words. */
export function sayOffers(kind: string, listing: string, asking: string | null, rows: OfferRow[], day: (d: Date | string) => string): string {
  const live = rows.filter((r) => dealOpen(r.deal));
  const rest = rows.filter((r) => !dealOpen(r.deal));
  // WHO MOVED LAST, in those words: "their move" read as whose turn it is, the opposite (the read, 10-01).
  const move = (st: Standing) => (st.agreed ? "agreed" : st.closed ? "declined" : st.by === "them" ? "they moved last" : "you moved last");
  // parse-only: underscores in a stored stage, for display
  const stage = (d: ListingDeal) => (isWonStage(d.stage) ? (d.other.length ? "signed" : kind === "listing_sale" ? "sold" : "leased") : d.stage.replace(/_/g, " "));
  // The newest signing: on a space let again, the tenant who has it now, not the one before (the read, 10-01).
  // A company's signing: the listing's own deal, closed with it (Flow 2, 10-06), names no company.
  const signed = [...rows].reverse().find((r) => isWonStage(r.deal.stage) && r.deal.other.length);
  const one = (r: OfferRow): string[] => {
    const who = r.deal.other.length ? r.deal.other.map((o) => o.name).join(" and ") : "Nobody yet";
    const cmp = r.latest && kind !== "listing_sale" ? comparable(r.latest.terms, r.latest.figures) : null;
    const total = r.latest && kind !== "listing_sale" ? overTerm(r.latest.terms, r.latest.figures, r.buildingSf, !!r.suiteSize, !!r.spaceSize) : null;
    const sizeOnFile = kind !== "listing_sale" && r.buildingSf && !String(r.latest?.terms.premises ?? "").trim();
    // A DEAL OUT OF PLAY NEEDS NOTHING (the test lane's questions on stable-38, 10-12: a lost company's deal still read
    // "Still needed: no offer from them yet; no email on file for them").
    const need = dealOpen(r.deal) ? lacks(kind, r) : [];
    return [
      `- **${who}** (#${r.deal.id}, ${stage(r.deal)})`,
      ...(r.latest ? [`  - As it stands (${move(r.latest)}, ${day(r.latest.on)}): ${sayTerms(kind, r.latest.terms, r.latest.figures, true) || "nothing I could read"}.`] : []),
      ...(r.before ? [`  - Before that (${move(r.before)}, ${day(r.before.on)}): ${sayTerms(kind, r.before.terms, r.before.figures, true) || "nothing I could read"}.`] : []),
      ...(sizeOnFile && !total ? [`  - Size: ${r.buildingSf!.toLocaleString("en-US")} SF, the ${namePossessive(r.suiteSize ? "suite" : r.spaceSize ? "space" : "building")} size on file.`] : []),
      ...(cmp ? [`  - Over the term, as it stands: ${cmp.how}. Worked out here, not kept on the deal.`] : []),
      ...(total ? [`  - Rent over the whole term, as it stands: ${total.how}. Over its ${total.months} months that is ${total.perYear} a year on average. Worked out here, not kept on the deal.`] : []),
      ...(need.length ? [`  - Still needed: ${need.join("; ")}.`] : []),
    ];
  };
  const word = kind === "listing_sale" ? "price" : "rent";
  return [
    `**Offers on ${listing}**: ${live.length} deal${live.length === 1 ? "" : "s"} in play${rest.length ? `, ${rest.length} signed or lost` : ""}. ${asking ? `Asking ${word}: ${asking}.` : `No asking ${word} is on file for it.`}`,
    // Said only while every deal in play was already open when it was signed: a space let before and on the market again is not "taken" by its last tenant.
    ...(signed && !live.some((r) => !standsOverDeal(signed.deal, r.deal)) ? [`This space is taken: ${kind === "listing_sale" ? "sold" : "leased"} to ${signed.deal.other.map((o) => o.name).join(" and ") || "the party on deal"} (#${signed.deal.id}).`] : []),
    ...live.flatMap(one),
    ...(rest.length ? ["Signed or lost:", ...rest.flatMap(one)] : []),
    ...termsDiffer(kind, live),
    ...(live.length > 1 ? ["Each line is the terms as they stand on that deal: a term nobody has changed carries from the round before. Nothing here ranks them: which to take is yours."] : []),
  ].join("\n");
}

/**
 * THE TERMS ARE NOT THE SAME LENGTH (Flow 2, 10-06: 84 months of rent were set against 60 and one
 * offer called ahead over the full term). Said as a fact when the deals in play with a total over
 * the term run for different numbers of months: each one's months, its total, and its year on
 * average. No ranking. Empty when the lengths are the same or fewer than two have a total. Pure.
 */
export function termsDiffer(kind: string, live: OfferRow[]): string[] {
  if (kind === "listing_sale") return [];
  const each = live.map((r) => ({ who: r.deal.other.map((o) => o.name).join(" and ") || r.deal.title, t: r.latest ? overTerm(r.latest.terms, r.latest.figures, r.buildingSf, !!r.suiteSize, !!r.spaceSize) : null }))
    .filter((x): x is { who: string; t: NonNullable<ReturnType<typeof overTerm>> } => !!x.t);
  if (each.length < 2 || new Set(each.map((x) => x.t.months)).size < 2) return [];
  return [`The terms are not the same length, so each total above covers a different number of months: ${each.map((x) => `${x.who} ${x.t.months} months, ${x.t.total} in all, ${x.t.perYear} a year on average`).join("; ")}.`];
}

// ── The listing's name ───────────────────────────────────────────────────────────

/**
 * The listing's name AS HE SEES IT: its oldest deal's name with any bracketed ending taken off
 * (a second company's deal is named "<listing> (<company>)"). For his own reply only. A message
 * to a company never uses it: he can rename a deal to carry a company (outsideName). Pure.
 */
export function listingName(deals: Array<Pick<ListingDeal, "id" | "title">>): string {
  const first = [...deals].sort((a, b) => a.id - b.id)[0];
  let name = (first?.title ?? "").trim();
  // parse-only: the bracketed company ending our own deal names carry
  while (/\s*\([^()]*\)\s*$/.test(name)) name = name.replace(/\s*\([^()]*\)\s*$/, "").trim();
  return name;
}

/** The listing's name from the building's own row: its street, THIS listing's suite, its town. Pure. */
export function addressName(street: string, city: string | null | undefined, suite: string): string {
  // The street as the building's row keeps it; the suite is the deal's own column (g12), never read out of the street.
  const bare = street.trim();
  const town = String(city ?? "").trim();
  // The suite goes with the street, before anything after a comma: "60 Offer Way Suite 100, Sunnyvale".
  const at = bare.indexOf(",");
  const line = (suite ? (at >= 0 ? `${bare.slice(0, at).trim()} ${suite}${bare.slice(at)}` : `${bare} ${suite}`) : bare).trim();
  // The town is added unless the row's address already gives it: after a comma, or as its last
  // words ("100 Main St Sunnyvale"). "100 Sunnyvale Ave" is a street, not the town.
  const low = bare.toLowerCase(), t = town.toLowerCase();
  // parse-only: whether an address already carries its typed town, for how it is written
  const has = town && (low.split(",").slice(1).some((part) => part.trim().startsWith(t)) || new RegExp(`(?:^|\\s)${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:,?\\s+[a-z]{2})?(?:\\s+\\d{5}(?:-\\d{4})?)?$`).test(low));
  return town && !has ? `${line}, ${town}` : line;
}

/**
 * What the listing is called in a message to a company: the building's own row, never a deal's
 * name. A first deal renamed "Bright Dental, 10 Probe Way Suite 100" put that name in another
 * company's subject line, and on a signing it said who took the space (the read, 10-01).
 * ONE NAME A LISTING: read from the listing's first deal, whichever deal the question came from,
 * so a message written from one deal and checked from another names the listing the same way
 * (two deals writing "Suite 100" and "suite 100" refused each other's messages).
 * `fromRecord` is false when the deal has no building row and its name is all there is: that
 * name is then checked word by word against the other companies (leaks).
 */
export async function outsideName(businessId: number, rows: OfferRow[]): Promise<{ name: string; fromRecord: boolean }> {
  const first = [...rows].sort((x, y) => x.deal.id - y.deal.id)[0]?.deal;
  if (!first) return { name: "", fromRecord: false };
  const p = first.propertyId ? ((await getProperty(businessId, first.propertyId)) as { address?: string | null; city?: string | null } | null) : null;
  const street = String(p?.address ?? "").trim();
  if (street) return { name: addressName(street, p?.city, first.suite), fromRecord: true };
  return { name: listingName(rows.map((r) => r.deal)) || first.title, fromRecord: false };
}

// ── The messages (pure) ───────────────────────────────────────────────────────────

/** Words too common in a lease or a firm's name to mark a company out. */
export const REQUESTS = {
  /** With one company on the listing it does not speak of "each party": that would claim others he did not (the read, 10-01). */
  best_and_final: (by: string, many = true) => `We are asking ${many ? "each party for its" : "for your"} best and final offer${by ? ` by ${by}` : ""}.`,
} as const;

/** The message one company gets: the request or his words, and the terms as they stand with THEM. Pure. */
export function offerMessage(bizName: string, listing: string, to: string, request: string, standing: string, offered: boolean): string {
  // parse-only: ending punctuation
  const line = request.trim().replace(/[.!?]*$/, ".");
  return [
    `Hello ${to},`,
    `Thank you for your ${offered ? "offer on" : "interest in"} ${listing}. ${line.charAt(0).toUpperCase()}${line.slice(1)}`,
    ...(standing ? [`For reference, the terms as they stand between us: ${standing}.`] : []),
    bizName,
  ].join("\n\n");
}

// ── Reading the listing ──────────────────────────────────────────────────────────

type Version = { authoredBy: string; status?: string | null; note?: string | null; createdAt: Date | string; fullTerms: Terms };

/**
 * Every deal on a deal's listing, each with the terms as they stand, the round before, and who to write to.
 * `ownRoundsOnly`: a deal's terms are that deal's own rounds, never the listing's asking kept as a round of ours (the
 * activity report, the test lane 10-15: a company put on the listing's own deal was shown the asking as its terms).
 */
export async function offersOn(businessId: number, deal: { id: number; kind: string; title: string; suite: string | null; propertyId?: number | null }, opts: { ownRoundsOnly?: boolean } = {}): Promise<OfferRow[]> {
  const onListing = await dealsOnListing(businessId, deal.kind, [deal.propertyId], deal.suite, deal.id);
  const contacts = (await getCustomersByBusinessId(businessId)) as Array<{ id: number; name: string; email: string | null }>;
  // The building's size, from its own row: every deal on the listing is on it.
  const sizes = new Map<number, number | null>();
  for (const id of Array.from(new Set(onListing.map((d) => d.propertyId).filter((x): x is number => x != null)))) {
    const p = (await getProperty(businessId, id)) as { buildingSf?: number | null } | null;
    sizes.set(id, p?.buildingSf ?? null);
  }
  const suiteSf = listingSuiteSize(onListing);
  const rows: OfferRow[] = [];
  for (const d of onListing) {
    const folded = foldRounds(await listVersions(businessId, d.id), deal.kind) as unknown as Version[];
    // Every round is the negotiation, whoever opened it: a proposal of ours made first was
    // dropped from the reading (the read, 10-01). Only the facts carried at the deal's opening
    // are not a round; the asking round is known by its own mark.
    const carriedOff = folded.filter((r) => !isCarriedRow(r));
    const rounds = opts.ownRoundsOnly ? roundsLessAsking(carriedOff, deal.kind) : carriedOff;
    const last = rounds[rounds.length - 1];
    const by = (r: Version): "them" | "us" => (r.authoredBy === "them" ? "them" : "us");
    // The round just before, whoever made it (break 67, 10-05: "Before that" skipped our counter and went to their offer).
    const prior = rounds.length > 1 ? rounds[rounds.length - 2] : undefined;
    const withEmail = d.other.map((o) => contacts.find((c) => c.id === o.contactId)).find((c) => !!c?.email);
    rows.push({
      deal: d,
      offered: rounds.some((r) => by(r) === "them"),
      latest: last ? { by: by(last), terms: filled(last.fullTerms), figures: (last as { fullFigures?: TermFigures }).fullFigures ?? {}, on: last.createdAt, ...(last.status === "accepted" ? { agreed: true } : {}), ...(isClosedRound(last.status) ? { closed: true } : {}) } : null,
      before: prior ? { by: by(prior), terms: filled(prior.fullTerms), figures: (prior as { fullFigures?: TermFigures }).fullFigures ?? {}, on: prior.createdAt } : null,
      contact: withEmail?.email ? { id: withEmail.id, name: withEmail.name, email: withEmail.email } : null,
      alsoOn: d.other.filter((o) => o.contactId !== withEmail?.id).map((o) => o.name),
      rounds: rounds.length,
      // A suite is not the whole building: the building's size is never a suite's; a suite's own is kept on its listing's deals (Flow 2 bridge, 10-06).
      // On no suite, the listed space's size kept on the listing's deals first (T-10: a company's deal opened on the listing
      // carries none, the listing's own 6,000 SF stood unread), else the building's own row.
      buildingSf: d.suite ? suiteSf : suiteSf ?? (d.propertyId != null ? sizes.get(d.propertyId) ?? null : null),
      ...(d.suite ? { suiteSize: true } : suiteSf != null ? { spaceSize: true } : {}),
    });
  }
  return rows;
}

// ── What a held message rests on ─────────────────────────────────────────────────

/** How one company's deal stood when a message to it was written: its listing's name, who it is with, who is written to, its rounds and the terms as they stand. Pure. */
export function stampOf(kind: string, row: OfferRow, listing: string): string {
  return JSON.stringify([
    listing, dealOpen(row.deal), row.contact?.id ?? 0, (row.contact?.email ?? "").toLowerCase(), row.deal.other.map((o) => o.contactId).sort((a, b) => a - b), row.rounds,
    row.latest ? [row.latest.by, !!row.latest.agreed, sayTerms(kind, row.latest.terms, row.latest.figures)] : null,
  ]);
}

/**
 * Whether a held message to a company on a listing may still go: null when it may, else why
 * not, in words for the reply. Read at the moment of sending (heldSend.ts), so it holds
 * whichever door changed the deal since.
 *  - An offer reply: the deal is still in the book and still stands exactly as it did.
 *  - A "no longer available": the signing it tells of still stands, that company's deal is
 *    still closed by it, and the company is still on that deal.
 */
export async function stillStands(businessId: number, draft: Pick<HeldDraft, "rests" | "recipients" | "to">): Promise<string | null> {
  const rests = draft.rests;
  if (!rests) return null;
  // An activity report's email rests on other things (New feature 71): still published, still the listing's own landlord, at this address.
  if (rests.stamp.startsWith("report:")) return (await import("./listingReport")).reportEmailStands(businessId, draft);
  const deal = (await listDeals(businessId)).find((d) => d.id === rests.dealId);
  if (!deal) return "the deal it was written for is no longer in the book, so it was not sent";
  const rows = await offersOn(businessId, deal);
  const row = rows.find((r) => r.deal.id === deal.id);
  if (!row) return "the deal it was written for could not be read, so it was not sent";
  if (rests.winnerId != null) {
    const winner = rows.find((r) => r.deal.id === rests.winnerId);
    if (!winner || !isWonStage(winner.deal.stage)) return "the signing it tells of no longer stands, so it was not sent";
    if (row.deal.stage !== "lost") return "that company's deal is open again, so it was not sent";
    if (!row.deal.other.some((o) => o.contactId === draft.recipients[0]?.id)) return "that company is no longer on the deal, so it was not sent";
    // An address corrected since it was written: it does not go to the old one (the read, 10-01).
    let people: Array<{ id: number; email: string | null }>;
    try { people = (await getCustomersByBusinessId(businessId)) as typeof people; } catch (e) {
      console.error(`[offer reply] biz=${businessId} contacts could not be read at the send: ${(e as Error)?.message ?? e}`);
      return "their address on file could not be read just now, so it was not sent";
    }
    const now = people.find((c) => c.id === draft.recipients[0]?.id)?.email ?? "";
    if (draft.to && now.trim().toLowerCase() !== draft.to.trim().toLowerCase()) return "their address on file has changed since this was written, so it was not sent to the old one. Ask for it again";
    return null;
  }
  const outside = await outsideName(businessId, rows);
  const now = stampOf(deal.kind, row, outside.name);
  // A reply held before the recipient's address was part of the mark: checked on everything
  // else, and its address against the one it was written to, so it is not refused for a
  // change that never happened (the read, 10-01).
  const before = (() => { try { const a = JSON.parse(now) as unknown[]; return JSON.stringify([...a.slice(0, 3), ...a.slice(4)]); } catch { return ""; } })();
  const sameAddress = !draft.to || (row.contact?.email ?? "").trim().toLowerCase() === draft.to.trim().toLowerCase();
  if (now !== rests.stamp && !(before === rests.stamp && sameAddress)) {
    return "the deal has changed since this was written (a round, the company on it or its address, its stage or the listing's name), so it was not sent. Ask for the messages again and they are written from the deal as it stands";
  }
  return null;
}

/** The task and its held messages, written together (heldSendStore.ts insertHeldTask); its id, or null when it could not be written. */
export async function madeHeld(businessId: number, values: HeldTaskValues, drafts: HeldDraft[]): Promise<number | null> {
  return insertHeldTask(businessId, values, drafts).catch((e: unknown) => {
    console.error(`[listing] biz=${businessId}: held messages could not be kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
}

/** One held email to a company on a listing, or null when there is nobody to write to. `rests` is what it is checked against when sent. */
export function heldEmail(row: OfferRow, title: string, subject: string, body: string, replyTo: string | null, rests: NonNullable<HeldDraft["rests"]>): HeldDraft | null {
  if (!row.contact) return null;
  return {
    id: randomUUID(), kind: "offer_reply",
    title, description: subject,
    channel: "email", to: row.contact.email, subject, body,
    recipients: [{ id: row.contact.id, name: row.contact.name, email: row.contact.email }],
    held: true,
    rests,
    ...(replyTo ? { replyTo } : {}),
  };
}

export type HeldRow = { id: number; title: string; status: string; description: string | null; recordKind: string | null; listingKey: string | null; dealId: number | null; /** Read strictly only: the addresses its held messages were sent to (heldSendStore.ts), lowercased. */ sentTo?: string[] };
/** The two kinds of held record kept for a listing (server/taskRecord.ts); each keeps the listing's key on the task's typed column. */
export type HeldKind = "offerReplies" | "taken";
/** What a held record says it is for: the listing's own key, and for a signing the deal that took the suite (typed columns, step 6). Null for a row of another kind. Pure. */
export const heldKey = (t: Pick<HeldRow, "recordKind" | "listingKey" | "dealId">, kind: HeldKind): { listingKey?: string; dealId?: number } | null =>
  t.recordKind === kind ? { ...(t.listingKey ? { listingKey: t.listingKey } : {}), ...(t.dealId != null ? { dealId: t.dealId } : {}) } : null;

/**
 * The held records of one kind for one listing, found by the row's typed kind and the listing's own key on the record,
 * never by its title. A read that fails is thrown, always: a caller would otherwise take "none is waiting" as a fact
 * and leave a message waiting or hold a second one (the desk, 10-10; strict for every caller, G8 10-17). `_strict` is
 * kept for old callers.
 */
export async function heldFor(businessId: number, kind: HeldKind, listingKey: string, _strict?: boolean): Promise<HeldRow[]> {
  const rows = ((await getTasksOfKind(businessId, kind)) as unknown as HeldRow[]).filter((t) => heldKey(t, kind)?.listingKey === listingKey);
  // What went, from the held messages' rows marked sent; a failed read is thrown, as the tasks' is.
  const sent = byTask(await heldRowsOf(businessId, { taskIds: rows.map((t) => t.id), status: ["sent"] }));
  return rows.map((t) => ({ ...t, sentTo: (sent.get(t.id) ?? []).map((r) => r.draft.to.trim().toLowerCase()) }));
}

/** Said in place of "withdrawn" when what is waiting for a listing's companies could not be read or withdrawn (the desk, 10-10). */
export const OFFER_REPLIES_NOT_READ = "The messages to the companies on this listing that may be waiting for your yes could not be read or withdrawn just now. Each is checked again when it is sent, and one written before this change will not go.";

/**
 * The messages to a listing's companies that are still waiting for his yes are withdrawn: the
 * terms in them are no longer the latest, a deal on the listing was lost or signed, or he has
 * asked for them again. Returns how many were withdrawn.
 */
export async function withdrawOfferReplies(businessId: number, listingKey: string): Promise<number> {
  // A read that fails, or a withdraw whose write fails, is thrown (strict for every caller, G8 10-17).
  const waiting = (await heldFor(businessId, "offerReplies", listingKey)).filter((t) => t.status === "pending");
  let withdrawn = 0;
  for (const t of waiting) { await withdrawHeldOn(businessId, [t.id]); await completeTask(businessId, t.id, "crew", { trade: true }); withdrawn += 1; }
  return withdrawn;
}

/** The line a door says for what was waiting for a listing's companies: withdrawn, or that it could not be read. Never throws. */
export async function offerRepliesWithdrawnLine(businessId: number, listingKey: string): Promise<string> {
  try { return withdrawnLine(await withdrawOfferReplies(businessId, listingKey)); }
  catch (e) {
    console.error(`[offer replies] biz=${businessId}: what is waiting for the listing's companies could not be read or withdrawn: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return OFFER_REPLIES_NOT_READ;
  }
}

/**
 * For any door that changes a listing deal (a round undone, corrected or settled, a company
 * replaced, a deal archived): what was waiting for this listing is withdrawn, and the line that
 * says so. "" for a deal that is not a listing or when nothing was waiting. Never throws. The
 * check at sending (stillStands) is the net under every door; this is the early word.
 */
export async function offerRepliesStale(businessId: number, deal: { kind: string; title: string; suite: string | null; propertyId?: number | null } | null | undefined): Promise<string> {
  if (!deal || !isListing(deal.kind)) return "";
  return offerRepliesWithdrawnLine(businessId, listingKeyOf(deal));
}

/** The line that says so, for a reply; empty when none was waiting. */
export const withdrawnLine = (n: number): string => (n ? `The message${n === 1 ? "" : "s"} to the companies on this listing that ${n === 1 ? "was" : "were"} still waiting for your yes ${n === 1 ? "is" : "are"} withdrawn: what ${n === 1 ? "it says" : "they say"} is no longer the latest.` : "");

// ── compare_offers ───────────────────────────────────────────────────────────────

/** compare_offers: the deals on one listing side by side; with `ask` or `say`, a message to each company drafted and held. */
export async function execCompareOffers(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  // parse-only: case and spacing of a typed ask enum
  const askRaw = typeof args.ask === "string" ? args.ask.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  // parse-only: whitespace
  const words = typeof args.say === "string" ? args.say.replace(/\s+/g, " ").trim() : "";
  const writing = !!askRaw || !!words;
  const ref = typeof args.deal === "string" ? args.deal.trim() : "";
  // Reading may find the listing by his words; a message is drafted only on the listing Claude named (Bug 121's rule).
  const found = await dealOfCall(biz.id, ref || undefined, undefined, args.dealId as never, writing ? "write" : "read");
  if ("ask" in found) return found.ask;
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return "I could not find that deal on the record.";
  // parse-only: underscores in a stored kind, for display
  if (!isListing(deal.kind)) return `**${deal.title}** is a ${deal.kind.replace(/_/g, " ")} deal. Offers side by side are for a listing, where each company has its own deal.`;

  const full = (await getBusinessById(biz.id)) as { timezone?: string | null; email?: string | null } | null;
  const tz = safeZone(biz.timezone ?? full?.timezone);
  const day = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: tz });
  const rows = await offersOn(biz.id, deal);
  const listing = listingName(rows.map((r) => r.deal)) || deal.title;
  const asking = currentListingAsking(rows.map((r) => r.deal))?.words ?? null;
  // The listing's own deal (our client's, with no company and no offer on it) is not an offer: it is left out of the side by side (Flow 2, 10-06).
  const offerRows = rows.filter((r) => r.deal.other.length || r.offered);
  let side = sayOffers(deal.kind, listing, asking, offerRows, day);
  // A RATE A YEAR BESIDE ONE A MONTH (Improvement 82, rateUnits.ts): each company's rate in both units,
  // from Claude's figures, each with its own unit. A rate kept only as words is left out of it.
  if (deal.kind !== "listing_sale") {
    const { unitLines } = await import("./rateUnits");
    const rated = offerRows.filter((r) => r.latest?.figures?.baseRate && (r.latest.figures.baseRate.unit === "usd_per_sf_month" || r.latest.figures.baseRate.unit === "usd_per_sf_year")).map((r) => {
      const f = r.latest!.figures!.baseRate;
      return { dealId: r.deal.id, who: r.deal.other.map((o) => o.name).join(" and ") || r.deal.title, rate: f.value, said: String(r.latest!.terms.baseRate ?? ""), unit: (f.unit === "usd_per_sf_year" ? "year" : "month") as "year" | "month" };
    });
    const lines = unitLines(rated);
    if (lines.length) side = [side, "", ...lines].join("\n");
  }
  // THE OFFERS SIDE BY SIDE ARE PRINTED BY CODE (plan 11-03, 2.3); the result carries the same lines as data.
  printSaid("compare_offers", side);
  // Claude reads the offers' own text, every record's #id kept (1dg); the screen's lines drop them.
  if (!writing) return readResult(modelText(side), { kind: "compare_offers" });

  // What each company is asked: the fixed request with the day he said, his own words, or both.
  // The day as Claude passes it, said in the request as it is (the owner, 10-05: no pattern reads it).
  // A day or a time Claude passed as YYYY-MM-DD[THH:MM] is said as a person reads it, in his zone (break 64, 10-05).
  const { sayIsoForPeople } = await import("./isoDay");
  // The deadline as Claude typed it (A2, 10-06: "by Friday at 5" was in none of the notes): `by`, or `deadline`
  // under its own name; kept as passed on the held record and said back. An ISO day or time reads as a person reads it (parse-only).
  const byRaw = [args.by, args.deadline].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  // parse-only: whitespace
  const byKept = byRaw ? byRaw.replace(/\s+/g, " ").trim() : "";
  const by = byKept ? sayIsoForPeople(byKept, tz) : "";
  const byLine = by ? `The deadline in each message: ${by}.` : "";
  if (askRaw && !(askRaw in REQUESTS)) return [side, "", `I can ask each company for its best and final offer (ask: best_and_final), or pass on your own words (say). "${askRaw}" is neither, so nothing was drafted.`].join("\n");

  // A deal put back in play on a space another company has signed for is not written to (the
  // read, 10-01: a best and final went out on a leased suite). Said by name, below.
  // Whether a signing stands over a deal is the deal's own signing rule (entities/dealWrites.ts signingOver).
  const { dealRec, signingOver } = await import("./entities/dealWrites");
  const taken: string[] = [];
  const unchecked: string[] = [];
  const live: OfferRow[] = [];
  for (const r of rows.filter((x) => dealOpen(x.deal) && x.deal.other.length)) {
    const who = r.deal.other.map((o) => o.name).join(" and ");
    const theirs = await dealRec(biz.id, r.deal.id).catch((e: unknown) => { console.error(`[offers] biz=${biz.id} deal #${r.deal.id} could not be read: ${(e as Error)?.message ?? e}`); return null; });
    // A check that could not be made writes nothing, and says that, not that the space is taken.
    const frozen = theirs ? await signingOver(biz.id, theirs).then((x) => !!x, (e: unknown) => { console.error(`[offers] biz=${biz.id} deal #${r.deal.id} could not be checked: ${(e as Error)?.message ?? e}`); return undefined; }) : undefined;
    if (frozen === undefined) unchecked.push(who);
    else if (frozen) taken.push(who);
    else live.push(r);
  }
  const fixed = askRaw ? REQUESTS[askRaw as keyof typeof REQUESTS](by, live.length > 1) : "";
  // Both: the fixed request, then his own words as their own sentence (they were dropped without a word; the read, 10-01).
  const request = [fixed, fixed && words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : words].filter(Boolean).join(" ");
  // To a company the listing is named from the building's own row, never from a deal's name.
  const outside = await outsideName(biz.id, rows);
  const enquired = await enquirersOf(biz.id, deal.propertyId);
  const drafts: HeldDraft[] = [];
  const shown: string[] = [];
  const yours: string[] = [];
  const notWritten: string[] = [];
  for (const r of live) {
    const who = r.deal.other.map((o) => o.name).join(" and ");
    const standing = r.offered && r.latest ? sayTerms(deal.kind, r.latest.terms, r.latest.figures) : "";
    const subject = `${r.offered ? "Your offer on" : "About"} ${outside.name}`;
    const body = offerMessage(biz.name, outside.name, r.contact?.name ?? who, request, standing, r.offered);
    // Held for his yes, as every message to a company is: he reads it before it goes (the owner, 10-05:
    // no code checker reads a message for another company's figures).
    const draft = heldEmail(r, "Offer reply", subject, body, biz.email ?? full?.email ?? null, { dealId: r.deal.id, stamp: stampOf(deal.kind, r, outside.name) });
    if (draft) {
      drafts.push(draft); shown.push(`**To ${who}** (email ${draft.to}):`, `"${body}"`);
      if (r.alsoOn.length) notWritten.push(`${r.alsoOn.join(" and ")} ${r.alsoOn.length === 1 ? "is" : "are"} on the deal with ${r.contact?.name ?? who} and ${r.alsoOn.length === 1 ? "was" : "were"} not written to: this goes to ${draft.to} only.`);
    } else yours.push(`**To ${who}** (no email on file, so this one is yours to send):`, `"${body}"`);
  }
  const notes = [
    ...(taken.length ? [`No message was written for ${taken.join("; ")}: the space is taken, and a signing stands on it.`] : []),
    ...(unchecked.length ? [`No message was written for ${unchecked.join("; ")}: I could not check whether the space is taken just now. Ask again in a moment.`] : []),
    ...notWritten,

    ...(!live.length && !taken.length && !unchecked.length ? ["No company has a deal in play on this listing, so there is nobody to write to."] : []),
  ];
  // Asked again, the earlier messages still waiting are withdrawn: he is never left with two to send.
  const key = listingKeyOf(deal);
  const replaced = drafts.length ? await withdrawOfferReplies(biz.id, key) : 0;
  if (!drafts.length) return [side, "", ...yours, ...notes, ...(yours.length && byLine ? [byLine] : []), yours.length ? "Nothing was sent from here." : "Nothing was drafted."].join("\n");

  const taskId = await madeHeld(biz.id, {
    title: `${OFFER_REPLY_TITLE_PREFIX}${outside.name}, ${drafts.length} compan${drafts.length === 1 ? "y" : "ies"}`,
    description: [`A message to each company with a deal in play on ${outside.name}. Each holds the terms as they stand with that company only.`, "", heldDraftsBlock(drafts, "Offer replies drafted", await zoneOf(biz.id))].join("\n"),
    recordKind: "offerReplies", listingKey: key, ...(byKept ? { replyBy: byKept } : {}),
  }, drafts);
  if (taskId == null) return [side, "", "I could not keep those messages just now. Nothing was drafted and nothing was sent."].join("\n");
  return [
    side, "",
    `${drafts.length} message${drafts.length === 1 ? "" : "s"} drafted, one a company, each with the terms as they stand with that company only. Read ${drafts.length === 1 ? "it" : "each"} before you send:`,
    ...shown, ...yours, ...notes,
    ...(byLine ? [byLine] : []),
    ...(replaced ? [`The earlier message${replaced === 1 ? "" : "s"} to these companies that ${replaced === 1 ? "was" : "were"} still waiting ${replaced === 1 ? "is" : "are"} withdrawn.`] : []),
    // say-ok: held send waiting for his yes (outbound protection)
    `Nothing has been sent. ${drafts.length === 1 ? "It is" : "They are"} held as #${taskId}; say "send ${drafts.length === 1 ? "it" : "them"}" when you want ${drafts.length === 1 ? "it" : "them"} to go. A message goes only while its deal still stands as it does now: after a new round or any other change, ask for ${drafts.length === 1 ? "it" : "them"} again.`,
  ].join("\n");
}
