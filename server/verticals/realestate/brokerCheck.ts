/**
 * CHECK AVAILABILITY AND TERMS WITH EACH LISTING BROKER (New feature 64; the plan is
 * Next Phase - Planning Phase/PLAN-new-feature-64-check-with-listing-brokers.md).
 *
 * Between a client's shortlist and the tour, the broker asks each listing broker: is it still
 * available, is the rate still what the export says, when can it be occupied, and what the
 * export does not state. The app said what to verify (New feature 46) and stopped there.
 *
 *   - check_listings drafts ONE message to each listing broker on the client's shortlist (a
 *     broker with two listings on it gets one message naming both) and HOLDS them on one record
 *     on his list. Nothing leaves until he says send (approve_send). With `status` it reads
 *     where every listing stands: confirmed, asked and not answered, held, or not asked.
 *   - what a broker answers is kept on the listing by the listing broker's answer's own ops
 *     (entities/answerOps.ts: change_record kind listing_check), and goes on every client page that shows it.
 *
 * THE CLIENT IS NEVER NAMED TO THE BROKER. The message says "a client". Its wording is fixed and
 * filled from the listing's own row: no model writes it, no figure is in it that the listing
 * does not state, and nothing from the client's needs goes into it (what is asked beyond the
 * three standing questions is a fixed list of the listing's own unstated fields). His own
 * extra question is sent as he said it, unless it carries the client's name: then it is left
 * out and he is told. And no message is held at all if the client's name is anywhere in it.
 *
 * Claude passes typed fields; no code reads the sentence for them. In an answer, the rate is a
 * figure he said and the day a date he said, because a client reads both; anything longer is
 * his note, which no client sees.
 */
import { resultLine } from "../../sendResult";
import { backgroundWriteFailed } from "../../notRead";
import { randomUUID } from "node:crypto";
import { zoneOf as zoneOfBiz } from "./zone";
import { getBusinessById, getCustomersByBusinessId, getDeliverablesByBusinessId, getTasksOfKind, insertFeedItem } from "../../db";
import { readDocumentValues } from "./documentValues";
import { brokerCheckListings } from "../../../drizzle/schema";
import { inOneTransaction } from "../../tenant";
import { safeZone } from "../../timezone";
import { agentTypeFor } from "../../../shared/workOwners";
import { withoutEmDashes } from "../../../shared/noDashes";
import { allAnswers, answerForOwner, answerIdOf, availabilityAnswered, availableSaid, latestAnswer, type BrokerAnswer, type ListingAnswers } from "./brokerAnswers";
import { BROKER_TEXTS } from "./brokerCheckChoices";
import { rentText, sfText, type ClientPageProperty } from "./clientPage";
import { keyOfProperty } from "./clientPageRefresh";
import { listingsChosen, surveyChosen, surveyIn, withSurveyValues } from "./clientPageWork";
import { listingIdsOf } from "./listingForms";
import { nameOfSearch } from "./clientSearch";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { byTask, heldRowsOf, insertHeldTask, type HeldRow } from "./heldSendStore";
import { names } from "./listingsTable";
import { pickRequirement } from "./scoreWork";
import { needsNote } from "./typedArgs";
import { forClaude } from "../../whichOne";
import { propertiesOf } from "./tourWork";
import { namePossessive } from "../../../shared/possessive";
import { kindOf } from "./propertyKinds";

type Biz = { id: number; name: string; timezone?: string | null; email?: string | null };

export const BROKER_CHECK_TITLE_PREFIX = "Broker check: ";
/** An answer this recent is not asked for again unless he names the listing. */
const FRESH_DAYS = 14;
/** How long a sent check waits for an answer before it is something to chase, and may be asked again. */
export const CHASE_AFTER_DAYS = 3;
const DAY_MS = 86_400_000;

/** One listing on a check: its key, how it was named, who was asked, and the held message it is in (none when there was nobody to ask). */
export type CheckedListing = {
  key: string; address: string; broker: string; draftId: string | null;
  /** Its message was written for him to send from his own phone: the app holds and sends nothing, and it counts as asked from the day it was written. */
  yours?: true;
};
export type BrokerCheck = { searchId: number; client: string; at: string; listings: CheckedListing[] };
export type CheckTask = BrokerCheck & { taskId: number; status: string; /** The messages held on its task (heldSendStore.ts). */ held: HeldRow[] };

const text = (v: unknown, max = 200): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : ""); // parse-only: whitespace tidy
const flagged = (v: unknown) => v === true || (typeof v === "string" && ["true", "yes"].includes(v.trim().toLowerCase())); // parse-only: coercing a typed yes/no argument
const digits = (s: string | null | undefined) => String(s ?? "").split("").filter((c) => c >= "0" && c <= "9").join("");
const sayDay = (at: Date | string, tz: string) => new Date(at).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: tz });
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const low = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

// ── Who to ask, and the words ────────────────────────────────────────────────────

/**
 * A number's ten digits: the country's 1 dropped, and what follows the tenth digit (an
 * extension) left off, so "(555) 010-0001 x123" is the same line as "555.010.0001". "" when
 * there are fewer than ten. Pure.
 */
export function phoneTen(phone: string | null | undefined): string {
  const d = digits(phone);
  const body = d.length >= 11 && d.startsWith("1") ? d.slice(1) : d;
  return body.length >= 10 ? body.slice(0, 10) : "";
}
const sayPhone = (ten: string) => `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;

/** A listing's broker as he would say it: "Pat Example (Made Up Realty)". Empty when the export states neither. Pure. */
export const brokerName = (p: Pick<ClientPageProperty, "contact" | "leasingCompany">): string =>
  [p.contact, p.leasingCompany ? (p.contact ? `(${p.leasingCompany})` : p.leasingCompany) : null].filter(Boolean).join(" ");

const who = (p: Pick<ClientPageProperty, "contact" | "leasingCompany">) => `${low(p.contact)}|${low(p.leasingCompany)}`;

/**
 * The listings grouped by their broker, in the shortlist's order. One broker is one PERSON at
 * one company: two agents who share an office line are two messages, each about their own
 * listings. A listing of the same person with no number on its row joins the ones that have
 * it. Listings with no name at all but one number are one message to that number. A listing
 * with no broker stated and no number is in `nobody`. Pure.
 */
export function groupByBroker(listings: ClientPageProperty[]): { groups: Array<{ key: string; listings: ClientPageProperty[] }>; nobody: ClientPageProperty[] } {
  const groups: Array<{ key: string; listings: ClientPageProperty[] }> = [];
  const nobody: ClientPageProperty[] = [];
  for (const p of listings) {
    const named = who(p) !== "|";
    const key = named ? who(p) : phoneTen(p.contactPhone) ? `tel:${phoneTen(p.contactPhone)}` : "";
    if (!key) { nobody.push(p); continue; }
    const g = groups.find((x) => x.key === key);
    if (g) g.listings.push(p); else groups.push({ key, listings: [p] });
  }
  return { groups, nobody };
}

/** The first number any of one broker's listings carries. Pure. */
export const numberOf = (listings: ClientPageProperty[]): string => listings.map((p) => phoneTen(p.contactPhone)).find(Boolean) ?? "";

/**
 * What a listing's own row does not state, of a fixed list: parking for any space; clear height
 * and dock doors where the space's stored use is the kind industrial or flex, read whole (propertyKinds.kindOf), never
 * searched for a word in it (the owner's rule 14). Read from the listing, never from the
 * client's needs: a need is the client's own words ("food-grade space for their bakery") and
 * tells a broker who is asking. Pure.
 */
export function notStated(p: Pick<ClientPageProperty, "parking" | "clearHeightFt" | "dockDoors" | "spaceUse">): string[] {
  const kind = kindOf(p.spaceUse).kind;
  const industrial = kind === "industrial" || kind === "flex";
  return [
    p.parking == null ? "parking" : "",
    industrial && p.clearHeightFt == null ? "clear height" : "",
    industrial && p.dockDoors == null ? "dock doors" : "",
  ].filter(Boolean);
}

/** His own question as a sentence: one that ends with a question mark as he said it; anything else asked for. Pure. */
export function askSentence(ask: string): string {
  const t = ask.trim();
  if (t.endsWith("?")) return t.charAt(0).toUpperCase() + t.slice(1);
  const bare = t.endsWith(".") ? t.slice(0, -1) : t;
  // say-ok: words of the message to a listing broker, written for him to send himself
  return `Also, could you tell me ${bare}?`;
}

/**
 * THE TERM, AS HIS SHEET STATES IT (Improvement 101): said back for the broker to confirm, with the
 * lease type as the sheet writes it. No word in the cell decides it is a sublet (the owner's rule,
 * 10-05). Nothing is asked when the sheet gives no term. Pure.
 */
export function termAsk(p: { leaseType?: string | null; leaseTerm?: string | null }): string[] {
  const term = (p.leaseTerm ?? "").trim();
  const type = (p.leaseType ?? "").trim();
  if (!term) return [];
  return [type ? `My sheet shows it as ${type}, term ${term}: is that right?` : `My sheet shows a term of ${term}: is that right?`];
}

/**
 * WHAT A BROKER ALREADY TOLD HIM ABOUT A LISTING (the bridge run, 10-05: a re-check asked Leocadia
 * whether "$1.55 to $1.98" was still the rate, though she had answered $1.85 two days before). The
 * rate and the day from the newest answers that gave them, each with the day it was said and
 * whether it is recent enough not to ask again.
 */
export type Known = { rate?: { said: string; day: string; fresh: boolean }; on?: { said: string; day: string; fresh: boolean } };

/** What is on file for one listing, from its answers. Null when nothing is. Pure. */
export function knownOf(a: ListingAnswers | null | undefined, nowMs: number, tz: string): Known | null {
  const all = a?.answers ?? [];
  const fresh = (at: string) => nowMs - new Date(at).getTime() < FRESH_DAYS * DAY_MS;
  const rate = [...all].reverse().find((x) => x.rate);
  const on = [...all].reverse().find((x) => x.availableOn);
  if (!rate && !on) return null;
  return {
    ...(rate ? { rate: { said: rate.rate!, day: sayDay(rate.at, tz), fresh: fresh(rate.at) } } : {}),
    ...(on ? { on: { said: availableSaid(on.availableOn), day: sayDay(on.at, tz), fresh: fresh(on.at) } } : {}),
  };
}

/**
 * THE MESSAGE TO ONE BROKER, about their own listings only. Fixed wording, filled from each
 * listing's row: the size and the rate are said only when the listing states them, and the
 * client is "a client", never named. `asks` are his own questions, already checked to be his
 * words. A rate or a day a broker already gave is said back as theirs, and not asked again while
 * it is recent (`known`, by the listing's key). One paragraph, no line that starts with a dash (a
 * held block is split on those). Pure.
 */
export function brokerMessage(
  from: string, listings: ClientPageProperty[], unit: "month" | "year" | null, asks: string[] = [], known: Map<string, Known> = new Map(),
): string {
  // A first name; a title ("Dr.") is not one, so the whole name is used.
  const contact = (listings.find((p) => p.contact)?.contact ?? "").trim();
  const first = contact.split(" ")[0] ?? "";
  const greet = !contact ? "there" : first.endsWith(".") ? contact : first;
  const k = (p: ClientPageProperty) => known.get(keyOfProperty(p)) ?? {};
  const sheetRent = (p: ClientPageProperty) => [rentText(p, unit), p.leaseStructure].filter(Boolean).join(" ");
  const parts: string[] = [`Hi ${greet}, this is ${from}.`];
  if (listings.length === 1) {
    const p = listings[0];
    const { rate, on } = k(p);
    const rent = sheetRent(p);
    const missing = notStated(p);
    parts.push(
      `I have a client looking at ${p.address}${sfText(p) ? ` (${sfText(p)})` : ""}. Is it still available?`,
      rate ? (rate.fresh ? `I have the asking rate as ${rate.said} from ${rate.day}.` : `I last had ${rate.said} on ${rate.day}: is that still the asking rate?`)
        : rent ? `My sheet shows ${rent}: is that still the asking rate?` : "What is the asking rate?",
      on?.fresh ? `I have it as available ${on.said} from ${on.day}.` : "When could a tenant take occupancy?",
      ...termAsk(p),
      // say-ok: words of the message to a listing broker, written for him to send himself
      ...(missing.length ? [`My sheet does not show ${list(missing)}; could you tell me?`] : []),
    );
  } else {
    const facts = (p: ClientPageProperty) => {
      const { rate } = k(p);
      const sheet = [sfText(p), rate ? "" : sheetRent(p)].filter(Boolean);
      return [sheet.length ? `${sheet.join(", ")} on my sheet` : "", rate ? `${rate.said} as of ${rate.day}` : ""].filter(Boolean).join("; ");
    };
    const allRates = listings.every((p) => k(p).rate?.fresh);
    const allDays = listings.every((p) => k(p).on?.fresh);
    parts.push(
      `I have a client looking at these listings of yours: ${listings.map((p) => `${p.address}${facts(p) ? ` (${facts(p)})` : ""}`).join("; ")}.`,
      `Are they still available${allRates ? "" : ", and are those still the asking rates"}?${allDays ? "" : " When could a tenant take occupancy at each?"}`,
      ...listings.flatMap((p) => termAsk(p).map((t) => `For ${p.address}: ${t.charAt(0).toLowerCase()}${t.slice(1)}`)),
      // say-ok: words of the message to a listing broker, written for him to send himself
      ...listings.filter((p) => notStated(p).length).map((p) => `For ${p.address} my sheet does not show ${list(notStated(p))}; could you tell me?`),
    );
  }
  parts.push(...asks.map(askSentence), "Thank you.");
  // No long dash goes out, and none opens a line.
  return withoutEmDashes(parts.join(" ")).replace(/^\s*[—–]\s*/gm, ""); // parse-only: em dash punctuation
}

/** Every way the client is named on file: the name, and each part of a label like "Jordan Pell - med spa". Pure. */
export const clientNames = (client: string, label: string): string[] =>
  Array.from(new Set([client, ...label.split(" - ")].map((x) => x.trim()).filter((x) => x.length >= 3 && low(x) !== "this client")));
/** Does this text carry the client's name? Pure. */
export const namesClient = (t: string, clients: string[]): boolean => clients.some((c) => low(t).includes(low(c))); // owner-held: namesClient: the client's name never reaches a listing broker (privacy guard)

// ── The checks on file ───────────────────────────────────────────────────────────

/**
 * Every broker check on the business's list, newest first, each with its held-message rows. A failed read throws:
 * it is never an empty list (G8, 10-17), and never "nothing was sent".
 */
export async function brokerChecks(businessId: number): Promise<CheckTask[]> {
  // The check's own values on its task's typed columns, each listing a row of brokerCheckListings (step 6, 10-19).
  const rows = (await getTasksOfKind(businessId, "brokerCheck")).filter((t) => t.searchId != null && t.checkClient != null && t.checkedAt != null);
  const held = byTask(await heldRowsOf(businessId, { taskIds: rows.map((t) => t.id) }));
  const listed = await checkListingsOf(businessId, rows.map((t) => t.id));
  const out: CheckTask[] = rows.map((t) => ({
    searchId: t.searchId!, client: t.checkClient!, at: t.checkedAt!.toISOString(), listings: listed.get(t.id) ?? [],
    taskId: t.id, status: t.status, held: held.get(t.id) ?? [],
  }));
  return out.sort((a, b) => b.taskId - a.taskId);
}

/** The listings on these checks, each check's in its order. Throws when unread. */
async function checkListingsOf(businessId: number, taskIds: number[]): Promise<Map<number, CheckedListing[]>> {
  const out = new Map<number, CheckedListing[]>();
  if (!taskIds.length) return out;
  // Through the listing row's own store (2.10 B, tasks), each check's in its order.
  const { rowsOf } = await import("../../entities/store");
  const { BROKER_CHECK_LISTING } = await import("./entities/brokerCheckListing");
  const rows = (await rowsOf<typeof brokerCheckListings.$inferSelect>(BROKER_CHECK_LISTING, businessId, { taskId: taskIds })).sort((a, b) => a.taskId - b.taskId || a.position - b.position);
  for (const r of rows) {
    const list = out.get(r.taskId) ?? [];
    list.push({ key: r.listingKey, address: r.address, broker: r.broker, draftId: r.draftId, ...(r.yours ? { yours: true as const } : {}) });
    out.set(r.taskId, list);
  }
  return out;
}


export type Standing =
  /** `answer` is the one that said whether it is available; `later` a newer one (a rate, a note) that did not. */
  | { state: "confirmed"; answer: BrokerAnswer; later?: BrokerAnswer }
  /** The broker answered (a rate, a note) without saying whether it is available: not confirmed (Bug 325). */
  | { state: "partly"; answer: BrokerAnswer }
  | { state: "asked"; at: Date; taskId: number; broker: string; searchId: number; /** Written for him to send, not sent from here. */ yours?: boolean }
  | { state: "held"; taskId: number; broker: string; searchId: number }
  | { state: "not asked" };

/**
 * Where one listing stands: the newest answer when it came after the last time it was asked;
 * else asked and not answered; else drafted and held; else not asked. Pure.
 */
export function standingOf(key: string, checks: CheckTask[], answers: Map<string, ListingAnswers>): Standing {
  const answer = latestAnswer(answers.get(key));
  // `drafted`: when the check that asked was written, which is before or when it was sent.
  let asked: { at: Date; drafted: Date; taskId: number; broker: string; searchId: number; yours?: boolean } | null = null;
  let held: { taskId: number; broker: string; searchId: number } | null = null;
  for (const c of checks) {
    const l = c.listings.find((x) => x.key === key);
    if (!l?.draftId) continue;
    // Written for him to send from his own phone: asked as of the day it was written.
    if (l.yours) {
      const at = new Date(c.at);
      if (!asked || at > asked.at) asked = { at, drafted: at, taskId: c.taskId, broker: l.broker, searchId: c.searchId, yours: true };
      continue;
    }
    const row = c.held.find((x) => x.draftId === l.draftId);
    if (row?.status === "sent") {
      // A row marked sent with no time on it (copied from an old record) is treated as sent when the check was drafted.
      const at = row.sentAt ?? new Date(c.at);
      if (!asked || at > asked.at) asked = { at, drafted: new Date(c.at), taskId: c.taskId, broker: l.broker, searchId: c.searchId };
    } else if (c.status !== "done" && row?.status === "held") held ??= { taskId: c.taskId, broker: l.broker, searchId: c.searchId };
  }
  // The sent stamp is the START of the minute it went in, so an answer recorded after the send
  // is never read as before it. (One recorded seconds BEFORE a send in the same minute reads as
  // an answer to it: the worst that does is not chase a broker who answered a minute early.)
  // AN ANSWER RECORDED WHILE THE CHECK WAS STILL HELD IS AN ANSWER TO IT (found 10-10 by a test that failed once
  // in a crowded run: 300 Fixture Ave, answered while its message was held, read "asked ..., no answer on file
  // yet" after the message went. The rule of 10-01, an answered listing stays confirmed when the rest of the
  // check is sent later, held only when the answer and the send fell in the same clock minute, by the stamp
  // above; on a real account they never do). An answer counts from when the check that asked was WRITTEN, when
  // that is before its send: the broker answered what that check asks. A check written after the answer is a
  // new ask, and the answer is before it, as now.
  const askedFrom = asked ? Math.min(asked.at.getTime(), asked.drafted.getTime()) : 0;
  if (answer && (!asked || new Date(answer.at).getTime() >= askedFrom)) {
    // Confirmed when ANY answer since it was asked said whether it is available (Bug 325): a
    // later answer that is only a rate or his note does not unsay it, and one that never said it
    // is not confirmed.
    const since = (answers.get(key)?.answers ?? []).filter((x) => new Date(x.at).getTime() >= askedFrom);
    // The answer carried is the one that confirmed it: its day is the day it was confirmed (the
    // two weeks before it is asked again count from that day), and a newer rate or note is said after it.
    const said = [...since].reverse().find(availabilityAnswered);
    if (!said) return { state: "partly", answer };
    // Of what came after it: the newest rate, which is the one a client's page shows; else the newest.
    const after = since.slice(since.indexOf(said) + 1);
    const later = [...after].reverse().find((x) => x.rate) ?? after[after.length - 1];
    return { state: "confirmed", answer: said, ...(later ? { later } : {}) };
  }
  if (held) return { state: "held", ...held };
  if (asked) return { state: "asked", ...asked };
  return { state: "not asked" };
}

/**
 * WHAT A CONFIRMED LISTING WAS CONFIRMED AS (the bridge run, 10-05: a leased listing was counted as
 * "1 confirmed"). Confirmed means the broker answered whether it is available; that answer may be
 * that it is, that it is gone, or that a lease is pending on it. Read from the typed field. Pure.
 */
export type Said = "available" | "gone" | "pending";
export const saidOf = (s: Standing): Said | null =>
  s.state !== "confirmed" ? null : s.answer.available === "no" ? "gone" : s.answer.available === "pending" ? "pending" : "available";

const standingLine = (address: string, s: Standing, tz: string): string =>
  s.state === "confirmed" ? `- ${address}: ${saidOf(s) === "gone" ? "no longer available, the broker said" : saidOf(s) === "pending" ? "a lease is pending, the broker said" : "confirmed available"}. ${answerForOwner(s.answer, tz, false)}.${s.later ? ` Since then, with availability not said again: ${answerForOwner(s.later, tz, false)}.` : ""}`
    : s.state === "partly" ? `- ${address}: ${s.answer.rate ? "rate given" : "answered"}, availability not said. ${answerForOwner(s.answer, tz, false)}.`
    : s.state === "asked" ? `- ${address}: ${s.yours ? `a message to ${s.broker || "the listing broker"} was written for you on ${sayDay(s.at, tz)}` : `asked ${s.broker || "the listing broker"} on ${sayDay(s.at, tz)}`}, no answer on file yet.` // rule4-ok: names the role when the broker's name is not on file
      : s.state === "held" ? `- ${address}: a message to ${s.broker || "the listing broker"} is drafted and held as #${s.taskId}, not sent.` // rule4-ok: names the role when the broker's name is not on file
        : `- ${address}: not asked.`;

async function zoneOf(biz: Biz): Promise<{ tz: string; email: string | null }> {
  const full = (await getBusinessById(biz.id)) as { timezone?: string | null; email?: string | null } | null;
  return { tz: safeZone(biz.timezone ?? full?.timezone), email: biz.email ?? full?.email ?? null };
}

// ── check_listings ───────────────────────────────────────────────────────────────

type Doc = { id: number; kind: string; status: string; searchId: number | null; createdAt?: unknown };

/**
 * THE CLIENT'S SHORTLIST, BY THE CLIENT'S ID (the bridge runs, 10-05, 36 and 48: "Bramblewick has no
 * client page or survey" with its survey on file). A page or a survey was found only when its stored
 * needs were word for word the client's needs now, so a change of needs after the survey lost it.
 * Each page and survey carries the id of the client it was made for: the newest page of that client,
 * else the newest survey of that client. One that carries no client id (made before ids were kept)
 * is not found: a document is never matched to a client by the words of its needs (10-16).
 */
export async function shortlistOf(businessId: number, search: { id: number }, includeGone: boolean): Promise<{ from: string; list: ClientPageProperty[]; unit: "month" | "year" | null }> {
  const docs: Doc[] = await getDeliverablesByBusinessId(businessId);
  const theirs = docs.filter((d) => d.status !== "withdrawn" && d.status !== "failed" && d.searchId === search.id)
    .sort((a, b) => b.id - a.id);
  // The newest page's places and its rents' unit, from its own typed rows (documentValues.ts).
  const pages = theirs.filter((d) => d.kind === "client_page");
  const pageValues = await readDocumentValues(businessId, pages.map((d) => d.id), ["pageRows", "clientPage"]);
  const page = pages.find((d) => pageValues.get(d.id)?.pageRows);
  if (page) {
    const v = pageValues.get(page.id)!;
    return { from: "the client page", list: (v.pageRows ?? []).filter((p) => includeGone || !p.gone), unit: v.clientPage?.rentUnit ?? null };
  }
  // Each survey with its places as shown, read typed (clientPageWork.ts withSurveyValues).
  for (const d of await withSurveyValues(businessId, theirs.filter((x) => x.kind === "availability_survey"))) {
    const survey = surveyIn([d], search.id);
    if (!survey) continue;
    const got = await surveyChosen(businessId, survey);
    return { from: "the survey", unit: got.unit, list: propertiesOf(got) };
  }
  return { from: "", list: [], unit: null };
}

/** The listings on this client's own broker checks, in the order they were asked, each once. Pure. */
export function listingsOnChecks(checks: CheckTask[], searchId: number): Array<{ key: string; address: string }> {
  const out: Array<{ key: string; address: string }> = [];
  for (const c of [...checks].filter((x) => x.searchId === searchId).sort((a, b) => a.taskId - b.taskId)) {
    for (const l of c.listings) if (!out.some((o) => o.key === l.key)) out.push({ key: l.key, address: l.address });
  }
  return out;
}

/** The answers on file by their ids, as data (2.10), so a wrong one can be taken back: withdraw on the listing check is the next step. Pure. */
const answerIdsNote = (rows: Array<{ key: string; address: string }>, answers: Map<string, ListingAnswers>, tz: string): string => {
  const onFile = rows.flatMap((r) => (answers.get(r.key)?.answers ?? []).map((a) => ({ address: r.address, at: sayDay(a.at, tz), answerId: answerIdOf(a) })));
  return onFile.length ? `\n${resultLine({ answersOnFile: onFile }, [{ job: "change_a_record", kind: "listing_check", args: { op: "withdraw" } }])}` : "";
};

/** check_listings: one held message to each listing broker on a client's shortlist; or, with `status`, where each listing stands. */
export async function execCheckListings(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  const { tz, email } = await zoneOf(biz);
  const reading = flagged(args.status);
  // WHOSE CHECK IT IS, BY ITS SEARCH'S #ID ONLY (G3.14d): without it the searches are listed with their ids.
  const picked = await pickRequirement(biz.id, "", { searchId: args.searchId, use: reading ? "read" : "write" });
  if (picked.found === "several") return picked.question;
  if (picked.found === "none") return `No client is on file to check listings for. Nothing was drafted.${needsNote()}`;
  const client = nameOfSearch(picked.search);
  /**
   * THE LISTINGS ARE CLAUDE'S (the audit, 10-05; step 6, the owner's order 10-21): the listings it passed by id, exactly
   * those. Never the client's newest page or survey, never a top N. Reading where checks stand with none passed reads the
   * listings this client's own checks asked about (what is on file).
   */
  let from = "", shortlist: ClientPageProperty[] = [], unit: "month" | "year" | null = null;
  let unknown: string[] = [];
  const ids = listingIdsOf(args.listings);
  try {
    const got = ids.length ? await listingsChosen(biz.id, ids) : null;
    if (got) { shortlist = propertiesOf(got); unit = got.unit; unknown = got.unknown; from = "the listings chosen"; }
  } catch { return `I could not read your market exports just now, so nothing was ${reading ? "checked" : "checked or drafted"}. That is a fault on our side. Try again in a moment.`; }
  /** Why no listing was checked, as data (2.10): none of the ids passed found, or none passed; the ids not his listings; check_listings next. */
  const noneChecked = (why: "none_found" | "none_given") => `\n${resultLine({ notChecked: why, notHisListings: unknown }, [{ job: "check_listings" }])}`;
  const [checks, answers] = [await brokerChecks(biz.id), await allAnswers(biz.id)];
  /**
   * WHERE THE CHECKS STAND IS READ OVER EVERY LISTING THIS CLIENT'S CHECKS ASKED ABOUT (the bridge
   * run, 10-05, 48: "nothing to read" with a check for the client on file). With no listings passed,
   * the shortlist and then each listing a check of this client named that the shortlist does not.
   */
  const toRead: Array<{ key: string; address: string }> = shortlist.map((p) => ({ key: keyOfProperty(p), address: p.address }));
  if (reading && !ids.length) {
    const asked = listingsOnChecks(checks, picked.search.id).filter((l) => !toRead.some((r) => r.key === l.key));
    if (asked.length) { toRead.push(...asked); from = from ? `${from} and ${namePossessive(client)} broker checks` : `${namePossessive(client)} broker checks`; }
  }
  if (!shortlist.length && !toRead.length) {
    return `${ids.length ? "None of the listings chosen is on file now" : reading ? `No broker check for ${client} is on file, and no listings were chosen` : `No listings were chosen to check for ${client}`}, so ${reading ? "there is nothing to read" : "nothing was drafted"}.` +
      noneChecked(ids.length ? "none_found" : "none_given");
  }
  /** Ids passed that are not his listings, told to Claude at the end of the reply. */
  const unknownNote = unknown.length ? `\n${resultLine({ leftOut: unknown, why: "not_his_listings" })}` : "";

  if (reading) {
    const standings = toRead.map((r) => standingOf(r.key, checks, answers));
    const rows = toRead.map((r, i) => standingLine(r.address, standings[i], tz));
    const n = (state: Standing["state"]) => standings.filter((x) => x.state === state).length;
    const c = (said: Said) => standings.filter((x) => saidOf(x) === said).length;
    return [
      `**Broker checks for ${client}**, the ${toRead.length} listing${toRead.length === 1 ? "" : "s"} on ${from}: ${c("available")} confirmed available, ${c("gone") ? `${c("gone")} no longer available, ` : ""}${c("pending") ? `${c("pending")} with a lease pending, ` : ""}${n("partly") ? `${n("partly")} answered without saying whether it is available, ` : ""}${n("asked")} asked and not answered, ${n("held")} held, ${n("not asked")} not asked.`,
      ...rows,
    ].join("\n") + unknownNote + answerIdsNote(toRead, answers, tz);
  }

  // Exactly the listings passed by id (step 6).
  const chosen: ClientPageProperty[] = shortlist;
  if (!chosen.length) return `Nothing was drafted for ${client}.`;


  // Never two messages held for one listing (a duplicate send): one held is left alone, its message waits for his yes.
  // Asked or answered lately is a fact on file Claude reads before it passes the listings (step 6).
  const skipped: string[] = [];
  const now = Date.now();
  const elsewhere = (searchId: number) => (searchId !== picked.search.id ? " (in a check made for another client, so this client's own questions are not in it)" : "");
  const toAsk = chosen.filter((p) => {
    const s = standingOf(keyOfProperty(p), checks, answers);
    if (s.state === "held") { skipped.push(`${p.address}: already drafted and held as #${s.taskId}${elsewhere(s.searchId)}`); return false; }
    return true;
  });

  // His own questions as Claude typed them, and never one that carries the client's name.
  const clients = clientNames(client, picked.search.label);
  const asks = (Array.isArray(args.ask) ? (args.ask as unknown[]) : typeof args.ask === "string" ? [args.ask] : []).map((a) => text(a, Infinity)).filter(Boolean);
  const namesThem = asks.filter((a) => namesClient(a, clients));
  const hisAsks = asks.filter((a) => !namesClient(a, clients));

  const { groups, nobody } = groupByBroker(toAsk);
  // What a broker already said of these listings: said back, not asked again while recent.
  const known = new Map(toAsk.map((p) => [keyOfProperty(p), knownOf(answers.get(keyOfProperty(p)), now, tz)] as const).filter((x): x is [string, Known] => !!x[1]));
  const ownPhone = BROKER_TEXTS === "his_own_phone";
  // A broker with no number on the export may still be a contact on file with an address.
  const contacts = groups.some((g) => !numberOf(g.listings))
    ? ((await getCustomersByBusinessId(biz.id)) as Array<{ id: number; name: string; email: string | null }>) : [];
  /** Held for his yes: an email always; a text only when texts go from the app. */
  const drafts: HeldDraft[] = [];
  /** Written for him to send from his own phone: nothing is held and nothing is ever sent. */
  const written: string[] = [];
  const listings: CheckedListing[] = [];
  const shownHeld: string[] = [];
  const shownWritten: string[] = [];
  const noWay: string[] = [];
  const refused: string[] = [];
  for (const g of groups) {
    const p0 = g.listings.find((p) => p.contact || p.leasingCompany) ?? g.listings[0]; // rule4-ok: picks which listing to take the broker's name from
    const whoName = brokerName(p0) || "the listing broker";
    const ten = numberOf(g.listings);
    const contact = !ten && p0.contact ? contacts.filter((c) => low(c.name) === low(p0.contact) && !!c.email) : [];
    const emailTo = contact.length === 1 ? contact[0].email! : "";
    const none = () => { for (const p of g.listings) listings.push({ key: keyOfProperty(p), address: p.address, broker: brokerName(p0), draftId: null }); };
    const body = brokerMessage(biz.name, g.listings, unit, hisAsks, known);
    const subject = `Availability: ${g.listings.map((p) => p.address).join(", ")}`.slice(0, 180);
    // THE LAST CHECK BEFORE ANYTHING IS KEPT: the client's name is in nothing a broker reads.
    if (namesClient(`${body} ${subject}`, clients)) { refused.push(whoName); none(); continue; }
    const about = g.listings.map((p) => p.address).join("; ");

    // A TEXT, when texts are his to send: written, never held, never sent. No number is needed
    // to write it; with none on the export it is said, and the words are still his to use.
    if (ownPhone && !emailTo) {
      const id = randomUUID();
      const where = ten ? sayPhone(ten) : "no number on the export";
      for (const p of g.listings) listings.push({ key: keyOfProperty(p), address: p.address, broker: brokerName(p0), draftId: id, yours: true });
      shownWritten.push(`**To ${whoName}** (${where}), about ${about}:`, `"${body}"`);
      written.push(`To ${whoName} (${where}): "${body}"`);
      continue;
    }
    const to = !ownPhone && ten ? sayPhone(ten) : emailTo;
    if (!to) { noWay.push(`${whoName} (${about})`); none(); continue; }
    const channel: "sms" | "email" = !ownPhone && ten ? "sms" : "email";
    const draft: HeldDraft = {
      id: randomUUID(), kind: "broker_check",
      title: `Availability check to ${whoName}`,
      description: `Asking ${whoName} about ${about}`,
      channel, to, body,
      ...(channel === "email" ? { subject } : {}),
      recipients: [{ id: contact[0]?.id ?? 0, name: whoName, email: channel === "email" ? to : "", phone: channel === "sms" ? to : undefined }],
      held: true,
      ...(email ? { replyTo: email } : {}),
    };
    drafts.push(draft);
    for (const p of g.listings) listings.push({ key: keyOfProperty(p), address: p.address, broker: brokerName(p0), draftId: draft.id });
    shownHeld.push(`**To ${whoName}** (${channel === "email" ? `email ${to}` : `text ${to}`}), about ${about}:`, `"${body}"`);
  }
  for (const p of nobody) listings.push({ key: keyOfProperty(p), address: p.address, broker: "", draftId: null });

  const notes = [
    ...(skipped.length ? [`Left as they are: ${skipped.join("; ")}.`] : []),
    ...(nobody.length ? [`The export states no listing broker for ${nobody.map((p) => p.address).join("; ")}, so there is nobody to ask.`] : []),
    ...(noWay.length ? [`No number is on the export and no email is on file for ${noWay.join("; ")}, so no message was drafted. Give me a number or an email for them and I will.`] : []),
    ...(namesThem.length ? [`Left out, because it names ${client} and a broker is never told who the client is: "${namesThem.join('"; "')}". Say it without the name and I will ask it.`] : []),
    ...(refused.length ? [`No message was kept for ${refused.join("; ")}: ${namePossessive(client)} name would have been in it.`] : []),
  ];
  const total = drafts.length + written.length;
  const skippedNote = skipped.length ? `\n${resultLine({ alreadyHeld: skipped })}` : "";
  if (!total) return [`Nothing new was ${ownPhone ? "written" : "drafted"} for ${client}.`, ...notes].join("\n") + unknownNote + skippedNote;

  const check: BrokerCheck = { searchId: picked.search.id, client, at: new Date().toISOString(), listings };
  const title = `${BROKER_CHECK_TITLE_PREFIX}${client}, ${total} broker${total === 1 ? "" : "s"}`.slice(0, 512);
  // The task and its held rows together, by the id the insert returned.
  // The task, its held rows and the check's listings together, by the id the insert returned (one transaction).
  const taskId = await inOneTransaction(biz.id, async () => {
    const id = await insertHeldTask(biz.id, {
      title,
      description: [
        `Client: ${client} (search #${picked.search.id}), named in no message below.`,
        `Listings: ${listings.map((l) => l.address).join("; ")}`,
        ...(written.length ? ["", "Written for you to send from your own phone. Nothing was sent from here, and nothing will be.", ...written] : []),
        ...(drafts.length ? ["", heldDraftsBlock(drafts, "Broker check drafted", await zoneOfBiz(biz.id))] : []),
      ].join("\n"),
      recordKind: "brokerCheck", searchId: check.searchId, checkClient: check.client.slice(0, 255), checkedAt: new Date(check.at),
    }, drafts);
    // Each listing a row through its own store (2.10 B, tasks), in the check's transaction.
    const { madeRow, storeOf } = await import("../../entities/store");
    const { BROKER_CHECK_LISTING } = await import("./entities/brokerCheckListing");
    for (let position = 0; position < check.listings.length; position++) {
      const l = check.listings[position];
      madeRow(storeOf(BROKER_CHECK_LISTING), await storeOf(BROKER_CHECK_LISTING).add(biz.id, { taskId: id, position, listingKey: l.key, address: l.address, broker: l.broker, draftId: l.draftId, yours: l.yours ?? null }));
    }
    return id;
  }).catch((e: unknown) => {
    console.error(`[brokerCheck] biz=${biz.id}: the check could not be kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  if (taskId == null) return `I could not keep those messages just now. Nothing was ${ownPhone ? "written down" : "drafted"} and nothing was sent.`;
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: written.length
      ? `💬 Wrote ${total} message${total === 1 ? "" : "s"} to listing brokers for ${client}, for you to send from your own phone${drafts.length ? ` (${drafts.length} by email, held for your approval)` : ""}: nothing sent.`
      : `💬 Drafted ${drafts.length} message${drafts.length === 1 ? "" : "s"} to listing brokers for ${client}: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  console.log(`[brokerCheck] biz=${biz.id} search=${picked.search.id} ${written.length} written, ${drafts.length} held as #${taskId}, ${listings.length} listings`);

  const many = total > 1;
  const asked = listings.filter((l) => l.draftId).length;
  const heldMany = drafts.length > 1;
  return [
    `**Availability check for ${client}**: ${total} message${many ? "s" : ""} to ${many ? "listing brokers" : "the listing broker"} about ${asked} listing${asked === 1 ? "" : "s"} on ${from}. The client's name is in ${many ? "none of them" : "no part of it"}. Read ${many ? "each" : "it"} before you send: a question of your own goes as you said it.`,
    ...(written.length ? ["", `Written for you to send from your own phone (${written.length}):`, ...shownWritten] : []),
    ...(drafts.length ? ["", written.length ? `By email, held for your yes (${drafts.length}):` : "", ...shownHeld].filter((l, k) => l !== "" || k === 0) : []),
    "",
    ...notes,
    ...(written.length ? [`Nothing was sent from here, and nothing will be: copy ${written.length > 1 ? "each" : "it"} into a text of your own. ${written.length > 1 ? "They are" : "It is"} on your list as #${taskId}.`] : []),
    // say-ok: held send waiting for his yes (outbound protection)
    ...(drafts.length ? [`${written.length ? `The email${heldMany ? "s are" : " is"}` : `Nothing has been sent. ${heldMany ? "They are" : "It is"}`} held as #${taskId}; say "send ${heldMany ? "them" : "it"}" when you want ${heldMany ? "them" : "it"} to go.${!ownPhone ? " A text only reaches a number that takes texts: for an office line you will be told it did not go." : ""}`] : []),
    "",
    resultLine({}, [{ job: "change_a_record", kind: "listing_check", args: { op: "record" } }]),
  ].join("\n") + unknownNote + skippedNote;
}

// ── Today: a check nobody answered ───────────────────────────────────────────────

type CheckGap = { key: string; priority: "aging"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string } };

/** Listings asked about CHASE_AFTER_DAYS or more ago with no answer since, counted by broker. Pure. */
export function brokerCheckGapFrom(checks: CheckTask[], answers: Map<string, ListingAnswers>, nowMs: number, tz: string): CheckGap | null {
  const waiting = new Map<string, { broker: string; addresses: string[]; at: Date; client: string }>();
  const seen = new Set<string>();
  for (const c of checks) {
    for (const l of c.listings) {
      if (seen.has(l.key)) continue;
      seen.add(l.key);
      const s = standingOf(l.key, checks, answers);
      if (s.state !== "asked" || nowMs - s.at.getTime() < CHASE_AFTER_DAYS * DAY_MS) continue;
      const w = waiting.get(l.broker) ?? { broker: l.broker, addresses: [], at: s.at, client: c.client };
      w.addresses.push(l.address);
      if (s.at < w.at) w.at = s.at;
      waiting.set(l.broker, w);
    }
  }
  if (!waiting.size) return null;
  const rows = Array.from(waiting.values());
  const names_ = rows.map((w) => `${w.broker || "a listing broker"} about ${w.addresses.join("; ")} (asked ${sayDay(w.at, tz)})`); // rule4-ok: names the role when the broker's name is not on file
  return {
    key: "broker-check-unanswered", priority: "aging", count: rows.length, names: names_,
    said: `${rows.length} listing broker${rows.length === 1 ? " has" : "s have"} not answered an availability check: ${names_.join("; ")}.`,
    next: { tool: "change_record", say: forClaude("change_record {\"kind\":\"listing_check\",\"op\":\"record\",\"patch\":{\"listingId\":<the listing's #id>, ...what the broker said}} keeps what a broker said on the listing."), press: `Where do the broker checks stand for ${rows[0].client}?`, label: "Where they stand" },
  };
}

export async function brokerCheckGap(businessId: number, nowMs: number, tz: string): Promise<CheckGap | null> {
  const checks = await brokerChecks(businessId);
  if (!checks.length) return null;
  return brokerCheckGapFrom(checks, await allAnswers(businessId), nowMs, tz);
}
