/**
 * WHAT A LISTING BROKER SAID ABOUT A LISTING, KEPT ON THE LISTING (New feature 64; the plan is
 * Next Phase - Planning Phase/PLAN-new-feature-64-check-with-listing-brokers.md).
 *
 * The export says what a listing was asking on the day it was pulled. Between the shortlist and
 * the tour the broker is asked: still available, the rate, the day. This file keeps each answer
 * against THE LISTING (not the client: what Pat says about 100 Test Way is true for everyone it
 * is shown to), with its date, the earlier answers kept as history.
 *
 * One typed row per answer (listingChecks, LISTING_CHECK_STORE; G3.15b, rule 14), keyed by the listing's own key (the same
 * key the listings table and a client page use): the rate as its figure and its lease structure, the facts as figures. It
 * was one notes row of our own JSON per listing; scripts/copy-g3-15b-1018.ts copied those. Every answer is kept (the old
 * newest-twenty cut is gone, rule 1); one taken back is marked, never deleted. No model call.
 *
 * ONLY WHAT HE SAID. A rate is kept when its figure is in his sentence, a day when it is a
 * date he said, a note when it is his words in order. Nothing is worked out.
 *
 * A CLIENT READS THE RATE AND THE DAY (on the page and the survey), so each is held to its
 * form: a figure with at most its lease structure, and a date or "now". Anything longer is his
 * note, which no client sees ("1.95 but the landlord will take 1.80" must never reach a page).
 */
import { propertyKey } from "./exportInventory";
import { asPeriod, periodSaid } from "../../entities/datePrecision";
import { LISTING_CHECK_STORE } from "./entities/teamWork";
import type { Projection } from "../../entities/defineEntity";

/** When a space can be occupied as the broker said it, in words: a day as a day, a month as the month ("February 2029", FIX3), now, or a
 *  count of days as said. Pure. */
export function availableSaid(v: string | null | undefined): string {
  const s = String(v ?? "").trim();
  const p = asPeriod(s);
  if (!p || !/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return s; // parse-only: our own typed day and month forms; "now" and "30 days" as said
  return p.precision === "day" ? new Date(`${p.day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : periodSaid(p.day, p.precision);
}

export type BrokerAnswer = {
  /** Its own id, what Claude passes to take it back (withdraw). An answer kept before ids has none: its `at` is its id. */
  id?: string;
  /** When he told us, ISO. */
  at: string;
  /** Who said it, as he named them. */
  from?: string;
  available?: "yes" | "no" | "pending";
  /** The rate: the figure he said and nothing else, with its structure when he gave one: "$2.10", "$2.10 NNN". A client reads it. */
  rate?: string;
  /** When it can be occupied: a date he said, or "now". Nothing longer: a client reads it. */
  availableOn?: string;
  /** Anything else, his words. Never shown to a client. */
  note?: string;
  /**
   * THE LISTING'S FACTS THE BROKER STATED, AS FIGURES (the test lane's r_lead_survey, 10-12: "two dock-high doors and
   * 20 foot clear" was kept only as his words, so no ranking or survey could see it). Claude's typed numbers; read over
   * the export's blanks (brokerFacts), and said as the broker's.
   */
  facts?: BrokerFacts;
};
/** The facts a client's needs check, as the export names them (requirement.ts). */
export type BrokerFacts = { dockDoors?: number; clearHeightFt?: number; parkingSpaces?: number; sizeSf?: number };
export const BROKER_FACT_KEYS = ["dockDoors", "clearHeightFt", "parkingSpaces", "sizeSf"] as const;
export type ListingAnswers = {
  address: string; answers: BrokerAnswer[];
  /** Answers taken back (a wrong listing, a wrong figure), kept with the day they were taken back. No page or count reads them. */
  withdrawn?: Array<BrokerAnswer & { withdrawnAt: string }>;
};

/** The id Claude passes back for an answer: its own, else its time (an answer kept before ids). Pure. */
export const answerIdOf = (a: BrokerAnswer): string => a.id ?? a.at;

const keyOf = (listingKey: string) => listingKey.slice(0, 200);

/** A kept rate said as a client reads it: "$2.10 NNN". The figure with its cents. Pure. */
export function sayRate(amount: number, basis?: string | null): string {
  const figure = Number(amount.toFixed(2)) === amount ? amount.toFixed(2) : String(amount);
  return `$${figure}${basis ? ` ${basis}` : ""}`;
}

/** One answer's row as the answer the readers name. Pure. */
export function answerOfRow(p: Projection): BrokerAnswer & { withdrawnAt?: string } {
  const f = p.facts;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const facts: BrokerFacts = {};
  for (const k of BROKER_FACT_KEYS) { const v = num(f[k]); if (v !== undefined) facts[k] = v; }
  const rate = num(f.rateAmount);
  const withdrawn = p.bookkeeping.withdrawnAt;
  return {
    id: String(f.answerKey), at: new Date(String(f.answeredAt)).toISOString(),
    ...(f.fromName ? { from: String(f.fromName) } : {}),
    ...(f.available ? { available: f.available as BrokerAnswer["available"] } : {}),
    ...(rate !== undefined ? { rate: sayRate(rate, f.rateBasis as string | null) } : {}),
    ...(f.availableOn ? { availableOn: String(f.availableOn) } : {}),
    ...(f.note ? { note: String(f.note) } : {}),
    ...(Object.keys(facts).length ? { facts } : {}),
    ...(withdrawn ? { withdrawnAt: new Date(withdrawn as string).toISOString() } : {}),
  };
}

/** An answer as its typed columns. Pure. */
function factsOfAnswer(listingKey: string, address: string, a: BrokerAnswer, listingId?: number | null): Record<string, unknown> {
  const rate = rateParts(a.rate);
  return {
    listingKey: keyOf(listingKey), address: address.slice(0, 512) || listingKey, ...(listingId != null ? { listingId } : {}), answerKey: answerIdOf(a), answeredAt: new Date(a.at).toISOString(),
    ...(a.from ? { fromName: a.from } : {}), ...(a.available ? { available: a.available } : {}),
    ...(rate ? { rateAmount: rate.perSf, ...(rate.basis ? { rateBasis: rate.basis } : {}) } : {}),
    ...(a.availableOn ? { availableOn: a.availableOn } : {}), ...(a.note ? { note: a.note } : {}),
    ...(a.facts ?? {}),
  };
}

/** Every answer of this business, taken back ones too (marked); with `of`, those of one listing and answer id. A failed read THROWS. */
async function answerRows(businessId: number, of: { listingKey?: string; answerKey?: string } = {}): Promise<Projection[]> {
  const found = await LISTING_CHECK_STORE.find(businessId, {}, { withRemoved: true });
  if (!Array.isArray(found)) throw new Error(found.refused);
  // By the typed key columns, compared whole (a key is our own id, never his words).
  return found.filter((r) => (of.listingKey == null || r.facts.listingKey === of.listingKey) && (of.answerKey == null || r.facts.answerKey === of.answerKey));
}

/** Every listing's answers for a business, by the listing's key. One read. A failed read THROWS: it is never "no answers". */
export async function allAnswers(businessId: number): Promise<Map<string, ListingAnswers>> {
  const out = new Map<string, ListingAnswers>();
  const rows = (await answerRows(businessId)).sort((a, b) => String(a.facts.answeredAt).localeCompare(String(b.facts.answeredAt)) || a.id - b.id);
  for (const r of rows) {
    const key = String(r.facts.listingKey);
    const l = out.get(key) ?? { address: String(r.facts.address ?? ""), answers: [] };
    const a = answerOfRow(r);
    if (a.withdrawnAt) l.withdrawn = [...(l.withdrawn ?? []), a as BrokerAnswer & { withdrawnAt: string }];
    else { delete a.withdrawnAt; l.answers.push(a); }
    l.address = String(r.facts.address ?? l.address);
    out.set(key, l);
  }
  return out;
}

/** One answer added to a listing's record; the earlier ones stay. False when it could not be written. */
export async function addAnswer(businessId: number, listingKey: string, address: string, answer: BrokerAnswer, /** The listing it is about, by #id (RC1). */ listingId?: number | null): Promise<boolean> {
  try {
    const w = await LISTING_CHECK_STORE.create(businessId, factsOfAnswer(listingKey, address, answer, listingId));
    if (!w.ok) console.error(`[listing check] biz=${businessId}: the answer was refused: ${w.refused}`);
    return w.ok;
  } catch (e) {
    console.error(`[listing check] biz=${businessId}: the answer could not be written: ${(e as Error)?.message ?? e}`);
    return false;
  }
}

/**
 * A RATE OR A DAY ADDED TO AN ANSWER ON FILE, BY ITS ID (the test lane, 10-10: a rate that could not be kept the
 * first time was kept, on the call again, as a second answer with no broker's name: two answers on file for one
 * thing the broker said). Only a part the answer does not have is set (`set`); one it has is never written over
 * (`had`, with what it holds): to change it the answer is taken back and recorded again. Null when this listing
 * has no answer of that id; false when it could not be written.
 */
export async function addToAnswer(businessId: number, listingKey: string, answerId: string, parts: { rate?: string; availableOn?: string }): Promise<{ answer: BrokerAnswer; set: Array<"rate" | "availableOn">; had: Array<"rate" | "availableOn"> } | null | false> {
  try {
    const [row] = (await answerRows(businessId, { listingKey: keyOf(listingKey), answerKey: answerId })).filter((r) => !r.bookkeeping.withdrawnAt);
    if (!row) return null;
    const was = answerOfRow(row);
    delete was.withdrawnAt;
    const set: Array<"rate" | "availableOn"> = [];
    const had: Array<"rate" | "availableOn"> = [];
    const next: BrokerAnswer = { ...was };
    for (const k of ["rate", "availableOn"] as const) {
      if (!parts[k]) continue;
      if (was[k]) had.push(k); else { next[k] = parts[k]; set.push(k); }
    }
    if (set.length) {
      // parse-only: membership in a typed list of ids, keys or enum values
      const rate = set.includes("rate") ? rateParts(next.rate) : null;
      // parse-only: membership in a typed list of ids, keys or enum values
      const patch = { ...(rate ? { rateAmount: rate.perSf, ...(rate.basis ? { rateBasis: rate.basis } : {}) } : {}), ...(set.includes("availableOn") ? { availableOn: next.availableOn } : {}) };
      const w = await LISTING_CHECK_STORE.update(businessId, row.id, patch);
      if (!w.ok) { console.error(`[listing check] biz=${businessId}: the answer's ${set.join(" and ")} was refused: ${w.refused}`); return false; }
    }
    return { answer: next, set, had };
  } catch (e) {
    console.error(`[listing check] biz=${businessId}: the answer could not be changed: ${(e as Error)?.message ?? e}`);
    return false;
  }
}

const sayDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: tz });

/** The newest answer on a listing, or null. Pure. */
export const latestAnswer = (a: ListingAnswers | null | undefined): BrokerAnswer | null => (a?.answers.length ? a.answers[a.answers.length - 1] : null);

/**
 * What an answer confirmed, as the words a CLIENT may read: whether it is available, the rate
 * and the day, as the broker gave them. Never the note (his own, and it may be about the
 * negotiation), never who said it. Pure.
 */
export function confirmedFacts(a: BrokerAnswer): string {
  return [
    a.available === "yes" ? "still available" : a.available === "no" ? "no longer available" : a.available === "pending" ? "a lease is pending on it" : "",
    // "No longer available" is the whole answer for a client: a rate beside it reads as an offer.
    a.rate && a.available !== "no" ? `asking ${a.rate}` : "",
    a.availableOn && a.available !== "no" ? `available ${availableSaid(a.availableOn)}` : "",
  ].filter(Boolean).join(", ");
}

/**
 * WHETHER THE BROKER ANSWERED IF THE SPACE IS AVAILABLE (Bug 325). "Confirmed" means this and
 * nothing less: an answer with only a rate marked the space confirmed, and Claude's own reply
 * said the check showed it confirmed, though the broker never said it is still there. Still
 * available, gone, a lease pending, or the day it can be occupied is an answer about
 * availability; a rate, or his note, is not. Read from the typed fields, never from words. Pure.
 */
export function availabilityAnswered(a: BrokerAnswer): boolean {
  return a.available === "yes" || a.available === "no" || a.available === "pending" || !!a.availableOn;
}

/** What a client reads of a listing's answers, and what a page marks with it. */
export type ClientView = {
  /** The day of the answer the line is written from. */
  at: string;
  line: string;
  /** The broker said whether it is available. False: the line is a rate or "answered", and a page shows it grey, not green. */
  confirmed: boolean;
  /** His newest word on availability is that it is gone. */
  gone: boolean;
  /** The answer that said whether it is available, when one did. */
  said: BrokerAnswer | null;
};

/**
 * WHAT A CLIENT READS OF A LISTING'S ANSWERS (Bug 325). One place, for a page, a survey and the
 * reply that records an answer. The newest answer that says whether the space is available is
 * what was confirmed, on its own day. A later answer that is only a rate does not unsay it and
 * is not lost: its rate is said after it, with its own day ("Asking $2.25 as of October 6.").
 * With no word on availability on file, the newest rate (else the newest answer) is said as the
 * broker's, and that availability was not said. His note is never in it. Pure.
 */
export function clientView(a: ListingAnswers | null | undefined, tz: string): ClientView | null {
  const all = a?.answers ?? [];
  if (!all.length) return null;
  let at = -1;
  for (let i = all.length - 1; i >= 0 && at < 0; i--) if (availabilityAnswered(all[i])) at = i;
  let later: BrokerAnswer | null = null;
  for (let i = all.length - 1; i > at && !later; i--) if (all[i].rate) later = all[i];
  if (at < 0) {
    const shown = later ?? all[all.length - 1];
    return { at: shown.at, line: confirmedLine(shown, tz), confirmed: false, gone: false, said: null };
  }
  const said = all[at];
  const gone = said.available === "no";
  // "No longer available" is the whole answer for a client: a rate given after it is not shown.
  const line = later && !gone
    ? `${confirmedLine({ ...said, rate: undefined }, tz)} Asking ${later.rate} as of ${sayDay(later.at, tz)}.`
    : confirmedLine(said, tz);
  return { at: said.at, line, confirmed: true, gone, said };
}

/**
 * "Confirmed with the listing broker on October 2: still available, asking 2.10." For a client's
 * eyes. With no word on availability it is not said as confirmed: "From the listing broker on
 * October 2: asking $2.10. Whether it is still available was not said." Pure.
 */
export function confirmedLine(a: BrokerAnswer, tz: string): string {
  const facts = confirmedFacts(a);
  if (!availabilityAnswered(a)) {
    return `${facts ? `From the listing broker on ${sayDay(a.at, tz)}: ${facts}` : `The listing broker answered on ${sayDay(a.at, tz)}`}. Whether it is still available was not said.`;
  }
  return `Confirmed with the listing broker on ${sayDay(a.at, tz)}${facts ? `: ${facts}` : ""}.`;
}

/** The same answer for the owner: who said it and his own note with it, and that availability was not said when it was not. Pure. */
export function answerForOwner(a: BrokerAnswer, tz: string, sayUnanswered = true): string {
  const facts = confirmedFacts(a);
  const parts = [facts, sayUnanswered && !availabilityAnswered(a) ? "availability not said" : "", a.note ? `"${a.note}"` : ""].filter(Boolean);
  return `${sayDay(a.at, tz)}${a.from ? `, ${a.from}` : ""}: ${facts || a.note ? parts.join("; ") : "an answer with nothing I could keep"}`;
}

// ── What a page and a survey read ────────────────────────────────────────────────

/** The listing's key from what a page or an export row holds: the same function the listings table uses. */
export const answerKey = (address: string, zip: string | null | undefined): string => propertyKey({ label: address, attributes: { postcode: zip ?? null } });

/** The words a page shows on a listing the broker said is gone. */
export const goneLine = (a: BrokerAnswer, tz: string): string => `No longer available: the listing broker said so on ${sayDay(a.at, tz)}.`;

/**
 * A page's properties with the listing broker's newest answer on each that has one, for a page
 * being made now: the line, and "no longer available" marked as it is on a page that was
 * already there. With no answer on file for any of them, the SAME array comes back untouched,
 * so a business that never recorded an answer gets the page it always got.
 */
export async function withConfirmed<P extends { address: string; zip: string | null }>(businessId: number, properties: P[], tz: string): Promise<P[]> {
  const answers = await allAnswers(businessId);
  if (!answers.size) return properties;
  return properties.map((p) => {
    const c = clientView(answers.get(answerKey(p.address, p.zip)), tz);
    if (!c) return p;
    return c.gone && c.said
      ? { ...p, confirmed: { at: c.at, line: c.line, gone: true }, gone: goneLine(c.said, tz) }
      : { ...p, confirmed: { at: c.at, line: c.line, ...(c.confirmed ? {} : { unsaid: true }) } };
  });
}

/** A listing in his exports, as the listings table holds it: its id (what Claude passes back), its key, and whether the address has more than one listing. */
export type ListingOnFile = { id: number; key: string; address: string; town: string | null; zip: string | null; several: boolean };

/** Every listing on file for a business, in one read. Empty when the table is not there or the read fails. */
export async function listingsOnFile(businessId: number): Promise<ListingOnFile[]> {
  try {
    // Through the listing's contract, its key, address, town and ZIP only (fix 4: every listing was read whole, with its cells, for these).
    const { listingFactsOnly } = await import("./marketStore");
    const rows = (await listingFactsOnly(businessId, ["propertyKey", "address", "town", "zip"])).sort((a, b) => a.id - b.id)
      .map((p) => ({ id: p.id, key: String(p.facts.propertyKey ?? ""), address: String(p.facts.address ?? ""), town: (p.facts.town as string | null) ?? null, zip: (p.facts.zip as string | null) ?? null }));
    // A listing's key is "<building>#<its space>" (listingRows.ts): known by its building's key, with more than one
    // listing when another listing has that building's key.
    const building = (k: string) => k.split("#")[0];
    const rowsAt = new Map<string, number>();
    for (const r of rows) rowsAt.set(building(r.key), (rowsAt.get(building(r.key)) ?? 0) + 1);
    return rows.map((r) => ({ id: r.id, key: building(r.key), address: r.address, town: r.town ?? null, zip: r.zip ?? null, several: (rowsAt.get(building(r.key)) ?? 0) > 1 }));
  } catch {
    return [];
  }
}

/**
 * The rows a listing broker said are no longer available (Improvement 68): a survey leaves them
 * off, as a client page marks them gone. Not where the address has more than one listing on the
 * export: which space is gone is not known (brokerCheck says the same). By index, with the day
 * it was said. Empty when no answer is on file; a failed read throws.
 */
export async function goneListings(businessId: number, rows: Array<{ address: string; zip: string | null }>, tz: string): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const answers = await allAnswers(businessId);
  if (!answers?.size) return out;
  const several = new Set((await listingsOnFile(businessId)).filter((l) => l.several).map((l) => l.key));
  const counts = new Map<string, number>();
  for (const r of rows) { const k = answerKey(r.address, r.zip); counts.set(k, (counts.get(k) ?? 0) + 1); }
  rows.forEach((r, i) => {
    const k = answerKey(r.address, r.zip);
    if (several.has(k) || (counts.get(k) ?? 0) > 1) return;
    const c = clientView(answers.get(k), tz);
    if (c?.gone && c.said) out.set(i, sayDay(c.said.at, tz));
  });
  return out;
}

/**
 * The facts listing brokers stated for each row, newest answer first for each fact, by the row's index (not where the
 * address has more than one listing: which space is not known, as goneListings). Empty when none is on file; a failed
 * read throws. Pure over what it reads.
 */
export type BrokerSaid = { facts: BrokerFacts; at: string; from?: string; /** The newest asking rate a broker gave, as kept ("$3.75 NNN"). */ rate?: string };
export async function brokerFacts(businessId: number, rows: Array<{ address: string; zip: string | null }>): Promise<Map<number, BrokerSaid>> {
  const out = new Map<number, BrokerSaid>();
  const answers = await allAnswers(businessId);
  if (!answers?.size) return out;
  const several = new Set((await listingsOnFile(businessId)).filter((l) => l.several).map((l) => l.key));
  rows.forEach((r, i) => {
    const k = answerKey(r.address, r.zip);
    if (several.has(k)) return;
    const all = [...(answers.get(k)?.answers ?? [])].sort((a, b) => b.at.localeCompare(a.at));
    const said = all.filter((a) => a.facts && Object.keys(a.facts).length);
    // THE BROKER'S ASKING RATE FILLS THE RANKING'S RENT TOO (the test lane, 10-14: "asking $3.75 NNN" was recorded and
    // the ranking still said "no rent listed"): the newest answer that gave one.
    const rated = all.find((a) => a.rate);
    if (!said.length && !rated) return;
    const facts: BrokerFacts = {};
    for (const a of said) for (const f of BROKER_FACT_KEYS) if (facts[f] === undefined && a.facts![f] !== undefined) facts[f] = a.facts![f];
    const first = said[0] ?? rated!;
    out.set(i, { facts, at: first.at, ...(first.from ? { from: first.from } : {}), ...(rated ? { rate: rated.rate } : {}) });
  });
  return out;
}

/**
 * The figure and the lease structure of a kept rate, from the form sayRate writes it in ("$3.75 NNN", "$3.75",
 * "$3.75 triple net"): the figure Claude typed, never read out of a sentence. Null when it is not that form. Pure.
 */
export function rateParts(rate: string | undefined): { perSf: number; basis?: string } | null {
  if (!rate || rate.charAt(0) !== "$") return null;
  const [figure, ...rest] = rate.slice(1).trim().split(" ");
  const n = Number(figure.split(",").join(""));
  if (!figure || !Number.isFinite(n) || n <= 0) return null;
  const basis = rest.join(" ").trim();
  return { perSf: n, ...(basis ? { basis } : {}) };
}

/** One option with what its listing broker stated filled into the export's blanks; the export's own figures stand. Each filled one is named on `brokerSaid`. Pure. */
export function filledFromBroker<T extends { label: string; attributes: Record<string, unknown> }>(o: T, s: BrokerSaid | undefined): T {
  if (!s) return o;
  const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
  const filled: string[] = BROKER_FACT_KEYS.filter((k) => s.facts[k] !== undefined && blank(o.attributes[k]));
  const add: Record<string, unknown> = Object.fromEntries(filled.map((k) => [k, s.facts[k as keyof BrokerFacts]]));
  const rate = rateParts(s.rate);
  if (rate && ["rentPerSf", "rentPerSfMin", "rentPerSfMax"].every((k) => blank(o.attributes[k]))) {
    add.rentPerSf = rate.perSf; filled.push("rentPerSf");
    if (rate.basis && blank(o.attributes.leaseStructure)) { add.leaseStructure = rate.basis; filled.push("leaseStructure"); }
  }
  if (!filled.length) return o;
  return { ...o, attributes: { ...o.attributes, ...add, brokerSaid: filled } };
}

/** Options with what their listing brokers stated filled into the export's blanks (filledFromBroker). */
export async function withBrokerFacts<T extends { label: string; attributes: Record<string, unknown> }>(businessId: number, options: T[]): Promise<T[]> {
  const said = await brokerFacts(businessId, options.map((o) => ({ address: o.label, zip: typeof o.attributes.postcode === "string" ? o.attributes.postcode : null })));
  if (!said.size) return options;
  return options.map((o, i) => filledFromBroker(o, said.get(i)));
}

/** For a survey's rows, by address and ZIP: the line for each listing with an answer, by its index. Empty when none has one. */
export async function confirmedLines(businessId: number, rows: Array<{ address: string; zip: string | null }>, tz: string): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const answers = await allAnswers(businessId);
  if (!answers.size) return out;
  rows.forEach((r, i) => { const c = clientView(answers.get(answerKey(r.address, r.zip)), tz); if (c) out.set(i, c.line); });
  return out;
}
