/**
 * THE AVAILABILITY SURVEY (step 5, the owner's order 10-21: Claude decides, the app executes): exactly the listings Claude
 * passes by #id, in that order, each from its own record, with the client's needs from the search Claude passes by id as the
 * cover note. Code ranks none, counts none and leaves none off; it composes, gates and files it in Documents.
 */
import { backgroundWriteFailed } from "../../notRead";
import { DOCUMENTS_WHERE } from "../../../shared/newDocument";
import { resultLine, resultText } from "../../sendResult";
import { and } from "drizzle-orm";
import { getBusinessById } from "../../db";
import { safeZone } from "../../timezone";
import { confirmedLines, withBrokerFacts } from "./brokerAnswers";
import { workerView } from "../../workerView";
import { updateDeliverable } from "../../db";
import { publishDeliverable, statusFrom } from "../../deliverables/publish";
import { composeAvailabilitySurvey, coverBasis, type SurveyInputs, type SurveyProperty, SPACE_NOT_NUMBERED } from "./availabilitySurvey";
import { saidSearchId, listArchivedSearches, listSearches, pickRequirement, readingOfSearch, typedOf, type PickedRequirement, spaceSaid } from "./scoreWork";
import { listingIdsOf } from "./listingForms";
import { listingsOfIds } from "./listingSearch";
import { goneOfMark, optionOfListing } from "./listingsTable";
import type { ComparableOption } from "../../../shared/capabilities";
import { heldBecause, ONLY_YOU_SAID, onlyUntilShared } from "./docWork";
import { fileDocument } from "./documentValues";
/** The gate's result in the shape heldBecause reads (the hold's columns it writes). */
const sections0 = (gate: { confidentiality?: { said?: string } | null }) => ({ heldSaid: gate.confidentiality?.said ?? null });
import { clientOf, isNamedSearch, nameOfSearch } from "./clientSearch";
import { copyOfRequirement } from "./entities";
import { ENV } from "../../_core/env";
import { replyWithCard } from "./cardText";
import { agentTypeFor } from "../../../shared/workOwners";
import type { DiffCard } from "../../../shared/cards";
import { documentSlug } from "./docSlug";
import { addTurnShown } from "../../_core/turnPayload";



type Biz = { id: number; name: string };

/** A parsed export row → one survey property. Only what the row actually stated. */
function toProperty(
  o: { label: string; attributes: Record<string, number | string | null> },
  rentUnit: "month" | "year" | undefined,
): SurveyProperty {
  const a = o.attributes;
  // The client reads a rate as money, to the cent, WITH its unit, CoStar quotes monthly,
  // and "$3.75/SF" with no period reads as yearly to a tenant. Built from the numeric
  // band, NOT from a.rentPerSf: scoring mutates that field into a display string
  // ("$3.00/SF/mo (asking …)"), and wrapping that again gave "$$3.00/SF/mo…/SF".
  const unit = rentUnit === "year" ? "/SF/yr" : rentUnit === "month" ? "/SF/mo" : "/SF";
  const money = (n: number) => `$${n.toFixed(2)}`;
  // EACH END AS THE LISTING STATES IT (Rule 4, BUILD-1031: empty means unknown): an end not stated is not taken from the other.
  const rMin = typeof a.rentPerSfMin === "number" ? a.rentPerSfMin : null;
  const rMax = typeof a.rentPerSfMax === "number" ? a.rentPerSfMax : null;
  const rate = rMin == null && rMax == null ? null
    // "to" between the two ends, never a long dash (Bug 281): the client reads this cell.
    : rMin != null && rMax != null ? (rMax !== rMin ? `${money(rMin)} to ${money(rMax)}${unit}` : `${money(rMin)}${unit}`)
    : rMin != null ? `from ${money(rMin)}${unit}` : `up to ${money(rMax!)}${unit}`;
  // The Services column is how a tenant knows NNN from Full Service, dropping it hid the
  // single fact that decides whether an asking rate is comparable to their budget.
  const serviceType = typeof a.leaseStructure === "string" && a.leaseStructure ? a.leaseStructure : null;
  const bits = [
    a.clearHeightFt != null ? `${a.clearHeightFt}' clear` : null,
    a.dockDoors != null ? `${a.dockDoors} dock doors` : null,
    a.yearBuilt != null ? `built ${a.yearBuilt}` : null,
    typeof a.spaceUse === "string" && a.spaceUse ? a.spaceUse : null,
  ].filter(Boolean).join(", ");
  return {
    address: o.label,
    ...(typeof a.listingId === "string" ? { listingId: a.listingId } : {}),
    ...(typeof a.city === "string" && a.city.trim() ? { town: a.city.trim() } : {}),
    ...(typeof (o as { file?: unknown }).file === "string" ? { sourceFile: (o as unknown as { file: string }).file } : {}),
    status: "Active",
    propertyDescription: bits || null,
    spaces: [{
      // The space by its own name when its row gives one (Bug 400: every space read "Available").
      // An unnamed space is said as that, beside the named ones (the owner's survey, 10-07 night: "space 3393" beside "Available").
      label: typeof a.space === "string" && a.space.trim() ? spaceSaid(a.space) : SPACE_NOT_NUMBERED,
      // A split availability band survives into the survey as the band it is.
      // Each end as stated; one not stated is unknown, never the other end (Rule 4).
      sfMin: typeof a.sizeSfMin === "number" ? a.sizeSfMin : null,
      sfMax: typeof a.sizeSfMax === "number" ? a.sizeSfMax : null,
      rate,
      // The rate as figures, with its unit, from the listing's own columns: what the survey's ranges are made of.
      rateMin: rMin, rateMax: rMax, rateUnit: rentUnit === "year" || rentUnit === "month" ? rentUnit : null,
      // The largest contiguous size the listing's row states (the survey's Max Contig. column was always empty).
      ...(typeof a.maxContigSf === "number" && a.maxContigSf > 0 ? { maxContiguousSf: a.maxContigSf } : {}),
      serviceType,
      // The basis Claude named for the Services word at import (listing leaseBasis), what the survey's kinds of rent go by.
      ...(typeof a._basis === "string" && a._basis.trim() ? { basis: a._basis.trim() } : {}),
      // When it is free, in the export's own words (Improvement 27): this column was always blank.
      // A space marked no longer available says that in its place, never its old day (10-23; listingsTable.ts goneOfMark).
      dateAvailable: goneOfMark(a._offMarketAs, a._offMarketOn)?.gone ?? (typeof a.availability === "string" && a.availability ? a.availability : null),
      // The Lease Type column, always blank before: the export's lease type and its term (Improvement 101).
      leaseType: [typeof a.leaseType === "string" ? a.leaseType.trim() : "", typeof a.leaseTerm === "string" && a.leaseTerm.trim() ? `${typeof a.leaseType === "string" && a.leaseType.trim() ? "t" : "T"}erm ${a.leaseTerm.trim()}` : ""].filter(Boolean).join(", ") || null,
    }],
  };
}

/**
 * THE NAME PRINTED ON A SURVEY (Bug 329). Claude's typed `printedName` when it passed one (a
 * rename: "change the name on the survey from Juniper Kitchen to Ravi Kitchen"), else the
 * client's own name on file. It is only ever the words on the document: it never finds, picks
 * or asks about a client, so a new name cannot land on another client who shares its first word.
 */
export function surveyPrintedName(searchName: string | null, printedName: unknown): string | null {
  const typed = typeof printedName === "string" ? printedName.trim() : "";
  return typed || searchName;
}

/** A survey for nobody named and on no named search: "Survey, <day made>" in his zone (the desk's ruling 11-02 (3)). Pure. */
export function datedSurveyTitle(madeAt: Date, tz?: string | null): string {
  return `Survey, ${madeAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: safeZone(tz) })}`;
}

/** A survey's title: "<client> survey, <day made>" in his zone (W2); null for a survey for nobody named. Pure. */
export function surveyTitle(who: string | null | undefined, madeAt: Date, tz?: string | null): string | null {
  const name = (who ?? "").trim();
  return name ? `${name} survey, ${madeAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: safeZone(tz) })}` : null;
}

/**
 * WHOSE SURVEY (step 5, the owner's order 10-21: Claude decides, the app executes): the client's search Claude passed by its
 * id, or none. A name passed as client is the name printed, never looked up; with neither, the survey is for nobody named.
 */
async function surveyClient(biz: Biz, args: Record<string, unknown>): Promise<{ ask: string } | { picked: PickedRequirement; forName: string | null }> {
  const clientArg = typeof args?.client === "string" ? args.client.trim() : "";
  if (!saidSearchId(args?.searchId)) return { picked: { found: "none" }, forName: clientArg || null };
  const picked = await pickRequirement(biz.id, "", { searchId: args.searchId });
  if (picked.found === "several") return { ask: picked.question };
  return { picked, forName: clientArg || null };
}

/** No listing ids passed: nothing is chosen for him, and nothing is built. */
const NO_LISTINGS_SURVEY = resultText("No survey was made.", { made: false, needs: ["listings"] }, [{ job: "match" }, { job: "survey_for_search" }]);
const noneOfTheIds = (ids: Array<string | number>) => resultLine({ notSurveyed: { notHisListings: ids } }, [{ job: "survey_for_search" }]);

/**
 * What the survey would answer without building anything, said in the turn instead of in a job
 * (the module's askFirst): whose survey it is, no listings passed, or listings named that are not his.
 * Null when it can be built. Reads only.
 */
export async function surveyAskFirst(biz: Biz, args: Record<string, unknown>): Promise<string | null> {
  const who = await surveyClient(biz, args);
  if ("ask" in who) return who.ask;
  const chosenIds = listingIdsOf(args?.listings);
  if (!chosenIds.length) return NO_LISTINGS_SURVEY;
  const got = await listingsOfIds(biz.id, chosenIds);
  if (!got.rows.length) return noneOfTheIds(chosenIds);
  return notFitAsk(biz.id, args, got.rows);
}

/**
 * A PLACE THAT DOES NOT FIT THE CLIENT'S NEEDS NOW IS SAID BEFORE THE SURVEY IS MADE (the real run's T14, 10-30: "make a survey of the four
 * spaces" was built from a ranking of Oct 29 that read each building by its whole size range, and two of the four have no single space as
 * large as the client's minimum). With a search, each place passed is judged against its needs now by match.ts matchListings, the one
 * path match and compare take; one judged not a fit is said with why, and nothing is made. Nothing is dropped by code: Claude passes the
 * places again without it, or keepNotFit with the ones he asked to keep. Null when every place fits or no search is passed. Reads only.
 */
async function notFitAsk(businessId: number, args: Record<string, unknown>, rows: Array<{ id: number | string; fileName: string; fields: unknown }>): Promise<string | null> {
  if (!saidSearchId(args?.searchId)) return null;
  const { searchById } = await import("./scoreWork");
  const search = await searchById(businessId, Number(args.searchId));
  if (!search) return null;
  const { matchListings } = await import("./match");
  const kept = new Set(listingIdsOf(args?.keepNotFit).map(Number));
  const judged = matchListings(search, rows.map((r) => ({ id: Number(r.id), fileName: r.fileName, fields: r.fields as never })));
  const out = judged.notFit.filter((r) => !kept.has(r.listingId));
  if (!out.length) return null;
  return resultLine({ notFit: out.map((r) => ({ listingId: r.listingId, address: r.address, ...(r.space ? { space: spaceSaid(r.space) } : {}), ...(r.reason ? { reason: r.reason } : {}) })), searchLabel: search.label }, [{ job: "survey_for_search" }, { job: "survey_for_search", args: { keepNotFit: out.map((r) => r.listingId) } }]);
}

/**
 * THE CURRENT VERSION OF A SURVEY, BY CODE (the owner's BUILD-1031 Rule 6): from any version's #id, the survey that replaced it
 * (supersededById), and so on to the one that stands; with its version number, 1 for the first of its line. Null: no such survey of his.
 */
export async function currentSurveyOf(businessId: number, raw: unknown): Promise<{ id: number; version: number } | null> {
  let id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  const db = await (await import("../../db")).getDb();
  if (!db) throw new Error("Database not available");
  const { deliverables } = await import("../../../drizzle/schema");
  const { and, eq } = await import("drizzle-orm");
  const one = async (x: number) => (await db.select({ id: deliverables.id, by: deliverables.supersededById }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, x), eq(deliverables.kind, "availability_survey"))).limit(1))[0];
  let row = await one(id);
  if (!row) return null;
  const seen = new Set<number>();
  while (row.by != null && !seen.has(row.id)) { seen.add(row.id); const next = await one(row.by); if (!next) break; row = next; }
  id = row.id;
  // Its version: 1 plus the earlier ones that lead to it.
  let version = 1;
  const back = new Set<number>([id]);
  for (let at = id; ;) {
    const [before] = await db.select({ id: deliverables.id }).from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.supersededById, at), eq(deliverables.kind, "availability_survey"))).limit(1);
    if (!before || back.has(before.id)) break;
    back.add(before.id); version += 1; at = before.id;
  }
  return { id, version };
}

/** One of his surveys that stands now (not withdrawn, failed or replaced), by its #id; null otherwise. */
export async function surveyStanding(businessId: number, raw: unknown): Promise<{ id: number; status: string | null; searchId: number | null; dealId: number | null; clientName: string | null } | null> {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  const db = await (await import("../../db")).getDb();
  if (!db) throw new Error("Database not available");
  const { deliverables } = await import("../../../drizzle/schema");
  const { and, eq, isNull } = await import("drizzle-orm");
  const [d] = await db.select({ id: deliverables.id, status: deliverables.status, searchId: deliverables.searchId, dealId: deliverables.dealId, clientName: deliverables.clientName }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, id), eq(deliverables.kind, "availability_survey"), isNull(deliverables.supersededById))).limit(1);
  return d && d.status !== "withdrawn" && d.status !== "failed" && d.status !== "superseded" ? d : null;
}

/** The preferred or backup mark Claude typed for each listing, by the listing's #id (W4). Pure. */
function rolesOf(raw: unknown): Map<number, "preferred" | "backup"> {
  const out = new Map<number, "preferred" | "backup">();
  for (const r of Array.isArray(raw) ? raw : []) {
    const id = Number((r as { listingId?: unknown })?.listingId);
    const role = (r as { role?: unknown })?.role;
    if (Number.isInteger(id) && id > 0 && (role === "preferred" || role === "backup")) out.set(id, role);
  }
  return out;
}

/**
 * WHAT CODE READS FOR A SURVEY'S PLACES (W4), from records only:
 *  - asOf: the report's own date for each listing's newest file (businessDocuments.reportDate by listings.lastDocumentId, the listing
 *    contract's lastFileDay), a calendar day with no zone; none when the report printed no date (Rule 4: never the upload time);
 *  - toured: the listings a held showing is on file for, on a deal of the search's client (the client and the people tied to it) opened
 *    on that listing; null for a survey for nobody named (nothing to read it against);
 *  - followUps: the search's open tasks (pending or in progress, not removed), oldest first; none for a survey for nobody named.
 */
async function surveyMarks(businessId: number, listingIds: number[], search: { id: number; clientContactId?: number | null } | null, tz: string):
  Promise<{ asOf: Map<number, string>; toured: Set<number> | null; followUps: Array<{ id: number; title: string }> }> {
  const db = await (await import("../../db")).getDb();
  if (!db) throw new Error("Database not available");
  const { listings, tasks, deals, dealParties, dealShowings } = await import("../../../drizzle/schema");
  const { and, eq, inArray, isNull, asc } = await import("drizzle-orm");
  const ids = listingIds.filter((n) => Number.isInteger(n) && n > 0);
  const asOf = new Map<number, string>();
  if (ids.length) {
    const { sql: q } = await import("drizzle-orm");
    const day = q<string | null>`(select to_char(d."reportDate", 'YYYY-MM-DD') from "businessDocuments" d where d."id" = ${listings.lastDocumentId} and d."businessId" = ${listings.businessId})`;
    for (const r of await db.select({ id: listings.id, day }).from(listings).where(and(eq(listings.businessId, businessId), inArray(listings.id, ids)))) {
      if (r.day) asOf.set(r.id, r.day);
    }
  }
  if (!search) return { asOf, toured: null, followUps: [] };
  let toured: Set<number> | null = null;
  if (search.clientContactId != null) {
    const { tiesOf } = await import("../../contactEntities");
    const people = [Number(search.clientContactId), ...((await tiesOf(businessId, [Number(search.clientContactId)])).get(Number(search.clientContactId)) ?? []).map((t) => Number(t.contactId))];
    // Through each record's own store (2.10 B): the client's people's deal parties, those deals' held showings, then those deals' spaces.
    const { storeOf, rowsOf } = await import("../../entities/store");
    const { DEAL_PARTY } = await import("./entities/dealParty");
    const { DEAL_SHOWING } = await import("./entities/dealTrack");
    const { DEAL } = await import("./entities/deal");
    const { LISTING } = await import("./entities/listing");
    const parties = ids.length ? await storeOf(DEAL_PARTY as never).find(businessId, { contactId: people }) : [];
    if (!Array.isArray(parties)) throw new Error(`the deal parties could not be read: ${parties.refused}`);
    const dealIds = Array.from(new Set(parties.map((p) => Number(p.facts.dealId))));
    const shown = dealIds.length ? await storeOf(DEAL_SHOWING as never).find(businessId, { dealId: dealIds, status: ["held"] }) : [];
    if (!Array.isArray(shown)) throw new Error(`the showings could not be read: ${shown.refused}`);
    const showed = Array.from(new Set(shown.map((x) => Number(x.facts.dealId))));
    // Every deal of either contract (a listing deal and any other), as the read before took them all.
    const onDeals = showed.length ? (await Promise.all([DEAL, LISTING].map((c) => rowsOf<{ id: number; marketListingId: number | null }>(c, businessId, {}, { where: [inArray(deals.id, showed)] })))).flat() : [];
    const held = onDeals.filter((d) => d.marketListingId != null && ids.includes(Number(d.marketListingId))).map((d) => ({ listingId: d.marketListingId })); // parse-only: membership in a typed list of ids
    toured = new Set(held.map((h) => Number(h.listingId)));
  }
  const open = await db.select({ id: tasks.id, title: tasks.title }).from(tasks)
    .where(and(eq(tasks.businessId, businessId), eq(tasks.searchId, search.id), inArray(tasks.status, ["pending", "in_progress"]), isNull(tasks.removedAt))).orderBy(asc(tasks.id));
  return { asOf, toured, followUps: open };
}

export async function execMakeSurvey(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  // THE DEAL IT IS FOR, BY THE ID CLAUDE PASSED (the test lane's W27, 10-16: dealId 7 was passed and the survey was kept
  // with no deal, so the deal read "the survey is not on this deal"). Kept as its dealId column, which a deal's documents read.
  const dealSaid = String(args?.dealId ?? "").trim().replace(/^#/, ""); // parse-only: the # in front of an id
  const dealNo = dealSaid ? Number(dealSaid) : null;
  const forDeal = dealNo && Number.isInteger(dealNo) && dealNo > 0 ? await (await import("./deals")).getDeal(biz.id, dealNo) : null;
  if (dealSaid && !forDeal) return `There is no deal #${dealSaid} on file, so no survey was made.`;
  const who0 = await surveyClient(biz, args);
  if ("ask" in who0) return who0.ask;
  const { picked, forName } = who0;
  // The survey this one is a new version of (W4), by the #id edit_survey passed: one of his surveys that stands now.
  const replaces = await surveyStanding(biz.id, args?.replaces);
  if (args?.replaces != null && !replaces) return "That survey is not among his current surveys, so no new version was made.";
  const useClient = picked.found === "one";
  // The client's needs from their search's typed columns (G3.11); the survey keeps that copy as it was made.
  const needs = picked.found === "one" ? typedOf(picked.search) : null;
  const requirement = needs ? copyOfRequirement(needs) : null;
  const searchWho = picked.found === "one" ? nameOfSearch(picked.search) : forName;
  // A rename changes only the name printed on the document (Bug 329): the search, its needs and
  // the properties are the ones `client` or `searchId` named, and the printed name is never looked up.
  const who = surveyPrintedName(searchWho, args?.printedName);
  const full = await getBusinessById(biz.id);

  /**
   * THE LISTINGS CLAUDE CHOSE, EXACTLY, IN THE ORDER PASSED (step 5, the owner's order 10-21): code ranks none, counts none,
   * leaves none off and takes nothing from the screen. What is on file about each (a broker's answer, a doubted rent) is
   * Claude's to read with query_records before it passes them.
   */
  const chosenIds = listingIdsOf(args?.listings);
  if (!chosenIds.length) return NO_LISTINGS_SURVEY;
  const got = await listingsOfIds(biz.id, chosenIds);
  if (!got.rows.length) return noneOfTheIds(chosenIds);
  // What a listing broker stated goes into the export's blanks, as the broker's (a listing broker's answer's facts).
  const chosen: ComparableOption[] = await withBrokerFacts(biz.id, got.rows.map(optionOfListing));
  const toRow = (o: { label: string; attributes: Record<string, number | string | null> }) => toProperty(o, "month");
  const publicText = got.rows.map((r) => JSON.stringify(r.fields)).join("\n");
  // The export it is built from, recorded so the survey can say when a newer one came in (Improvement 6).
  const sourceFile: string | null = Array.from(new Set(got.rows.map((r) => r.fileName).filter(Boolean))).join(", ") || null;
  const countWords = got.unknown.length ? `${chosen.length} propert${chosen.length === 1 ? "y" : "ies"}; not among his listings: ${got.unknown.join(", ")}` : "";

  // The other clients on file by name (Bug 60): the survey never names one of them. A read that fails THROWS (G8):
  // an empty list here would let another client's name onto the survey, so nothing is made.
  const book = [...await listSearches(biz.id), ...await listArchivedSearches(biz.id)];
  const mine = picked.found === "one" ? picked.search.id : null;
  // Named by the client Claude typed for each (the audit, 10-05), never by how a label looks.
  const otherClients = Array.from(new Set(book.filter((s) => s.id !== mine && isNamedSearch(s))
    .flatMap((s) => [s.label, clientOf(s.criteria) ?? ""]).map((n) => n.trim()).filter(Boolean)));
  // What a listing broker has confirmed about any of these, as each property's note (New
  // feature 64). Only once an answer is on file for one of them: then the others say they are
  // not yet confirmed. With none, the survey is exactly as it was.
  // THE BRIEF'S FITS, TRADE-OFFS AND COVERAGE (feature 1, 10-24): for a survey made for a client's search, each place against the client's
  // needs and against the other places on it, and the reports it rests on, worked out by code from typed values (shortlistLines.ts).
  const brief = picked.found === "one" ? await (async () => {
    const { shortlistLinesOf } = await import("./shortlistLines");
    const { answerFooter } = await import("../../answerFooter");
    // ONE JUDGE (check R5-tradeoffs-one-judge): each place's verdict per need is match's own.
    const { judgedOf } = await import("./match");
    const judged = await judgedOf(biz.id, picked.search.id, got.rows.map((r) => ({ id: Number(r.id), fileName: String(r.fileName ?? ""), fields: r.fields })));
    if (!judged) throw new Error(`client search #${picked.search.id} is not on file: the survey's trade-offs cannot be judged`);
    const lines = shortlistLinesOf(chosen.map((o, i) => ({ listingId: Number(got.rows[i]?.id), option: o, judged: judged.get(Number(got.rows[i]?.id))! })), "month");
    // ITS FOOTER NAMES ITS OWN FILE (B4, the owner's build-1030: survey 1489's footer read "From 8 market reports: Belmont, San Carlos and
    // Redwood City; ..." from every report covering the client's towns; its spaces came from one file): the files its rows came from.
    return { lines, basedOn: answerFooter({ from: got.rows.map((r) => String(r.fileName ?? "")), forClient: true }) || null };
  })() : null;
  const confirmed = await confirmedLines(
    biz.id, chosen.map((o) => ({ address: o.label, zip: typeof o.attributes.postcode === "string" ? o.attributes.postcode : null })),
    safeZone((full as { timezone?: string | null } | null)?.timezone),
  );
  // WHAT CODE READS FOR EACH PLACE AND FOR THE CLIENT (the owner's BUILD-1031, W4): the day of the report its availability is from, whether a
  // held showing of it is on file for the client, and the search's open tasks; the preferred or backup mark is Claude's, typed from his words.
  const marks = await surveyMarks(biz.id, got.rows.map((r) => Number(r.id)), picked.found === "one" ? picked.search : null, safeZone((full as { timezone?: string | null } | null)?.timezone));
  const roles = rolesOf(args?.roles);
  const inputs: SurveyInputs = {
    title: "Availability Survey",
    presentedBy: biz.name,
    // The client's needs as they stood when it was made: the search's typed columns, copied (G3.11).
    requirement: requirement ?? null,
    // The cover opens with their name (Bug 122): since Bug 112 the brief carries only their
    // needs, so the name has to be given, or the note says "Dear Client".
    clientName: who && !(useClient && picked.found === "one" && !isNamedSearch(picked.search) && who === searchWho) ? who : null,
    properties: chosen.map((o, i) => {
      const row = confirmed.size ? { ...toRow(o), notes: confirmed.get(i) ?? "Not yet confirmed with the listing broker." } : toRow(o);
      const l = brief?.lines[i];
      const id = Number(got.rows[i]?.id);
      const marked = { ...row, ...(roles.get(id) ? { shortlistRole: roles.get(id)! } : {}), ...(marks.toured ? { toured: marks.toured.has(id) } : {}), ...(marks.asOf.get(id) ? { availableAsOf: marks.asOf.get(id)! } : {}) };
      return l ? { ...marked, ...(l.meets.length ? { fits: l.meets } : {}), ...(l.tradeOffs.length ? { tradeOffs: l.tradeOffs } : {}) } : marked;
    }),
    ...(brief?.basedOn ? { basedOn: brief.basedOn } : {}),
    ...(marks.followUps.length ? { followUps: marks.followUps.map((t) => t.title) } : {}),
    otherClients,
  };

  // The CLIENT in the link, not the document's generic title. Every survey is called
  // "Availability Survey", so keying the URL on the title named them all the same thing;
  // the half a recipient actually needs is who it is for, and that is already in `who`.
  const slug = documentSlug("availability_survey", who ?? inputs.title);
  // With the mark of what its cover note is written from, so a note added since makes a new one.
  const basis = await coverBasis(workerView(full ?? (biz as never)), inputs);
  // Filed with the records it was made from in their columns (its search, its deal), the name its cover prints, and its own
  // values typed: who presents it, the export it was made from, its cover's mark, its places as shown, the needs then.
  // ITS TITLE NAMES WHOSE IT IS AND WHEN (the owner's BUILD-1031, W2: every survey was "Availability Survey"): "<client> survey,
  // <day made>" in his zone; with no client named, the search's own stored name and the day; with neither, "Survey" and the day (the
  // desk's ruling 11-02 (3): no name nobody gave). The cover still prints inputs.title.
  const zoneOfBiz = (full as { timezone?: string | null } | null)?.timezone;
  const searchName = picked.found === "one" ? String((picked.search as { label?: string | null }).label ?? "").trim() : "";
  const recordTitle = surveyTitle(who, new Date(), zoneOfBiz) ?? surveyTitle(searchName, new Date(), zoneOfBiz) ?? datedSurveyTitle(new Date(), zoneOfBiz);
  const row = await fileDocument({
    businessId: biz.id, kind: "availability_survey", title: recordTitle,
    status: "draft", slug,
    // Its deal: the one named, else the deal its search is for (D12, the owner's yes 10-21: survey #1460 was made for search #1732,
    // whose deal is #394, and had no deal, so the deal did not find it).
    ...(mine ? { searchId: mine } : {}), ...(forDeal ? { dealId: (forDeal as { id: number }).id } : picked.found === "one" && picked.search.dealId != null ? { dealId: picked.search.dealId } : {}), clientName: inputs.clientName ?? null,
  }, {
    survey: { presentedBy: inputs.presentedBy ?? null, sourceName: sourceFile || null, coverBasis: basis || null, basedOn: inputs.basedOn ?? null,
      followUps: marks.followUps.map((t) => t.title), followUpTaskIds: marks.followUps.map((t) => t.id), properties: inputs.properties },
    requirement: needs ?? null,
  });
  // HIS PHOTOS OF ITS PLACES, KEPT ON IT (tracker 21-25 T1, TRACE item 9): each place's photos by its typed space or building, so the
  // survey shows them, and shows the same ones after he adds more.
  if (row) {
    const { photosForPlaces, keepPhotos } = await import("./spacePhotos");
    await keepPhotos(biz.id, row.id, await photosForPlaces(biz.id, chosenIds.map(Number)));
  }

  try {
    // Its figures by Postgres, from the survey as just filed (L43+).
    const figures = await (await import("./documentFigures")).surveyFigures(biz.id, row.id);
    const sections = await composeAvailabilitySurvey(workerView(full ?? (biz as never)), inputs, figures);
    // Only he can open it until he sends it or shares its link (the test lane, 10-14).
    const gate = await publishDeliverable({ outbound: true, heldUntilShared: true,
      businessId: biz.id, deliverableId: row.id, sections: sections as never,
      checkText: (sections as { checkText?: string }).checkText ?? "",
      // The export is the survey's public source: its figures are not leaks (Bug 59).
      publicText,
    });
    const status = statusFrom(gate);
    // A NEW VERSION OF A SURVEY (W4 edit_survey): the one it replaces is marked replaced by this one, kept, never deleted. Only the
    // version he asked to change is replaced; a survey made for a search stands beside the one before it (tracker 21-25 T3).
    const replacing = replaces;
    if (replacing) {
      await updateDeliverable(biz.id, replacing.id, { status: "superseded", supersededById: row.id, supersededFrom: replacing.status ?? "draft", supersededAt: new Date() } as never, { op: "supersede", said });
      await (await import("./filedPaper")).markDocumentCards(biz.id, replacing.id, row.id).catch((e) => backgroundWriteFailed("marking the earlier survey's card replaced", e));
    }
    // Held only until he shares it: nothing private in it and no legal flag (docWork.onlyUntilShared).
    const onlyHim = status !== "ready" && !gate.confidentiality?.needsOwner && !gate.legalHold;
    // READY, AS A LABEL, AT THE SURVEY'S ONE DOOR (the owner's general rule, 10-31; the desk's FIX2 ask): made and filed, it opens now, so
    // its message says "ready" from this label, with its #id and title; held for his review it is labeled held too. A survey runs behind the
    // conversation, so the job collects these (routers.ts capabilityJob) for the message it posts.
    const { labelJudgment } = await import("../../_core/judgmentLabels");
    labelJudgment("ready", "document", [row.id], [recordTitle]);
    if (status !== "ready" && !onlyHim) labelJudgment("held", "document", [row.id], [recordTitle]);
    // The message shows the FILE, not directions to it. "It is in Deals → Documents"
    // with no link left the owner hunting through tabs for a document one tap away.
    const base = `${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}`; // parse-only: a URL's trailing slash
    const count = countWords || `${sections.summary.propertyCount} properties, ${sections.summary.spaceCount} spaces`;
    // Its spaces are what is on screen now, in the order shown, each by its listing's #id (item 2.8: kept with the conversation).
    addTurnShown(got.rows.map((r) => ({ kind: "market_listing", id: Number(r.id) })).filter((r) => Number.isInteger(r.id) && r.id > 0));

    // The survey comes back as a CARD with Open + Download buttons, not a raw URL in a
    // sentence. It has an HTML page (unlike the LOI), so Open shows it and the PDF button
    // hands over the file a broker attaches to an email.
    const card: DiffCard = {
      kind: "diff",
      title: "Availability Survey",
      subtitle: requirement && who ? `Built for ${who}` : "Client-ready shortlist",
      status: status === "ready" ? { label: "Ready to send", tone: "good" } : onlyHim ? { label: "Only you can see it", tone: "gap" } : { label: "Held for review", tone: "gap" },
      changes: [{ field: "Included", after: count }],
      links: [
        { label: "Open", url: base, primary: true, icon: "open" },
        { label: "Download PDF", url: `${base}.pdf`, icon: "download" },
      ],
      // No code-written next step on the card (the audit, 10-05): which deal, on which property, of
      // which kind, is Claude's to offer and the owner's to say.
      // Held: why, in the gate's words, and the step that releases it (Bug 58).
      note: onlyHim
        ? `${ONLY_YOU_SAID} Nothing has been sent.`
        : status !== "ready"
        // say-ok: confidentiality hold, held for his look because it repeats something private
        ? `Held for your review: ${heldBecause(sections0(gate))} Nothing has been sent. Once you have looked, say "release it" and it is ready to send.`
        : "Nothing has been sent.",
      agent: agentTypeFor("availability_report"),
    };
    // The link rides in the TEXT, card or no card. The card's Open/PDF buttons exist only
    // on the web; on the phone this sentence is the entire reply, and shortening it to
    // "**Availability survey ready**, the top 2." handed the owner a document he had no
    // way to open. replyWithCard derives the link lines from the card itself, so no future
    // edit to this prose can drop them again.
    // Why it is held, in the gate's words, and the step that releases it (Bug 114: "came back
    // clean. Held for your review" gave no reason).
    const reason = heldBecause(sections0(gate)).trim();
    // say-ok: confidentiality hold, held for his look because it repeats something private
    const heldLine = onlyHim
      ? `${ONLY_YOU_SAID} Nothing has been sent.`
      // say-ok: confidentiality hold, held for his look because it repeats something private
      : `Held for your review${reason ? `: ${reason}` : "."} Nothing has been sent. Once you have looked, say "release it" and it is ready to send.`;
    const carded = replyWithCard(card, [
      `**Availability survey ready**: ${count}.`,
      [
        // Rule 3 (BUILD-1031): only what the record holds, whose survey it is; nothing code did not read.
        requirement && who ? `Built for ${who}.` : "",
        status === "ready" ? "Nothing has been sent." : heldLine,
      ].filter(Boolean).join(" "),
    ]);
    if (carded) return carded;

    const lines = [
      `**Availability survey ready**: ${count}.`,
      requirement && who ? `Built for ${who}.` : "",
      "",
      `Open it: ${base}`,
      `PDF: ${base}.pdf`,
      status === "ready"
        ? `Also in ${DOCUMENTS_WHERE}, ready to send.`
        : heldLine,
    ].filter(Boolean);
    return lines.join("\n");
  } catch (e: unknown) {
    await updateDeliverable(biz.id, row.id, { status: "failed" } as never).catch((e) => backgroundWriteFailed("marking the survey as failed", e));
    return `I could not finish the survey: ${e instanceof Error ? e.message : "something went wrong"}. Try again in a moment.`;
  }
}

/**
 * A SURVEY, BY ITS TYPED INPUTS (survey_for_search, S8 as the desk ruled it 11-02; hard rule 1: nothing he asks for is cut): the places he
 * named, in his order, each one matching calls not a fit kept on it with its verdict (keepNotFit; the survey's lines say each place's
 * misses, shortlistLines.ts); with none named, THE SHORTLIST KEPT FOR THE SEARCH, every group in its order (the fits, then the spaces whose
 * size fits with the rent not on file, each labelled), else matching's own shortlist of it now. No search and no places: asked in the turn,
 * nothing written.
 * A DOCUMENT JOB WRITES NOTHING OF THE CLIENT'S SEARCH (tracker 21-25 T3, TRACE item 10): matching here only reads (matchFor), no ranking is
 * kept, the search is not touched, and a survey already standing on it stays as it is, beside this one, each with its date.
 */
export async function execSurvey(biz: Biz, input: { searchIds: number[]; placeIds: number[]; printedName: string; dealIds: number[] }, said: string): Promise<string> {
  const searchId = input.searchIds[0] ?? null;
  if (searchId == null && !input.placeIds.length) return resultText("No survey was made yet: which client is it for, or which places?", { made: false, needs: ["searchIds", "placeIds"] }, [{ job: "survey_for_search" }]);
  let places = input.placeIds;
  let notFit: number[] = [];
  if (searchId != null) {
    const { matchFor, keptOf } = await import("./match");
    const out = await matchFor(biz.id, { searchId });
    if ("refused" in out) return out.refused;
    const fits = out.fit.map((r) => r.listingId);
    if (!places.length) {
      // The shortlist kept for the search, in its order, every group; none kept: matching's shortlist of it now, read only.
      const { readKept } = await import("./rankingKept");
      const kept = await readKept(biz.id, searchId);
      const keptIds = (kept?.rows ?? []).flatMap((r) => (typeof r.listingId === "number" && !r.goneAs ? [r.listingId] : []));
      places = keptIds.length ? keptIds : keptOf(out).map((k) => k.id);
      if (!places.length) return resultText(`No space fits ${out.searchLabel}'s needs now, so no survey was made.`, { made: false, fits: 0 }, [{ job: "match" }, { job: "survey_for_search", args: { by: "placeIds" } }]);
    }
    notFit = places.filter((id) => fits.indexOf(id) < 0);
  }
  return execMakeSurvey(biz, {
    listings: places.map(String), ...(searchId != null ? { searchId } : {}), ...(input.dealIds.length ? { dealId: input.dealIds[0] } : {}),
    ...(input.printedName.trim() ? { printedName: input.printedName.trim() } : {}),
    ...(notFit.length ? { keepNotFit: notFit } : {}),
  }, said);
}

