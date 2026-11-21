/**
 * WHAT MAY BE DONE TO A DEAL, ITS ROUNDS AND ITS PEOPLE, DECLARED ON THEIR DESCRIPTIONS (deals rebuilt on the descriptions,
 * 10-18). Each operation is an OpSpec with its own behaviour (`run`), run by change_record: the record found by its #id (none
 * for an op that makes one), the patch checked by the op's typed form, the op's rules, then held for his yes or made now by
 * its declared effect (shared/gatedActions.ts), every write through the record's own contract's store, logged there once, all of one call in one change set so
 * "undo" puts every line of it back together.
 *
 * Written fresh on the contracts (deal.ts, listing.ts, termsRound.ts, dealParty.ts) and the schema. A refusal is said in his
 * words and nothing is written.
 */
import { resultLine } from "../../../sendResult";
import { periodFactSchema, periodOnPatch, periodSaid } from "../../../entities/datePrecision";
import { stageSaid } from "./dealWrites";
import { isEndedStage, isLostStage, isWonStage, stageAfter, stageLabel, stageNow, type DealEvent } from "../../../../shared/dealStage";
import { dealUpdateWithTrack, withTrack, withTracks } from "../dealTrackStore";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb } from "../../../db";

import { inList } from "../../../inList";
import { chatMessages, contactTies, customers, dealParties, dealTerms, deals, deliverables, recordChanges } from "../../../../drizzle/schema";
import { currentTransaction, inOneTransaction } from "../../../tenant";
import { currentTurnId } from "../../../_core/turnScope";
import { getBusinessById, updateDeliverable } from "../../../db";
import { dealPaper, isPurchaseKind } from "../../../../shared/dealWords";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { collectNotWrittenOver, heldSaid, RefusedWrite, registerDomainUndo, rowOf, type NotWrittenOver } from "../../../entities/store";
import { CONTACT } from "../../../entities/horizontal/contact";
import { pickFields, provenanceForm, termsBoundTo, type EntityContract, type HeldFact, type Projection } from "../../../entities/defineEntity";
import { PERSON, personOf, samePersonAsk, type Person } from "../../../personMatch";
import { tasksByIds, writeTask } from "../../../taskStore";
import { dealValues } from "../../../taskTies";
import { oneLine, readTrack, reopenTo, stageOfStep, stepOn, trackOf, trackWithStage, withMove, STEP_OF_STAGE, type StageMove } from "../dealStages";
import { LISTING, LISTING_SPEC_FACTS } from "./listing";
import { PROPERTY } from "./property";
import { DEAL, dealEnded, dealInBook, dealOpen, dealOpenWhere } from "./deal";
import { DEAL_PARTY } from "./dealParty";
import { BASIS_TERMS, COUNT_TERMS, TERMS_ROUND, TERM_KEYS, LEASE_TERMS, PURCHASE_TERMS, TERM_LABELS, basisValueOf, readBackSaid, termFields, termsReadBack, unitForTerm, type TermKey, type TermReadBack } from "./termsRound";
import { CLOSING_STORE, DEAL_PARTY_STORE, MARKET_LISTING_STORE, OUR_COMMISSION_STORE, PROPERTY_STORE, TERMS_STORE } from "./index";
import { offerRepliesWithdrawn, signedEffects, signingFellThrough, signingHolds, tieSigning, whoSignedAsk } from "./dealSigning";
import { HISTORY_PAGE_FORM, historyPageOp } from "./dealPage";
import { FROM_FILE_FORM, FROM_FILE_WORKING, fromFileCheck, fromFileOnHold, fromFileRun } from "./dealCounter";
import { termSaid } from "./dealViews";
import { CLOSING } from "./closing";
import {
  CLIENT_ROLE, DEAL_KINDS, DEAL_KIND_PHRASE, DEFAULT_SIDE, LEASE_BASIS_WORDS, LISTING_ROLES, ONE_HOLDER_ROLES, OPPOSITE_SIDE, PARTY_ROLES, PURCHASE_KINDS, roundWhose,
  type DealKind, type DealSide, type LeaseBasis,
  LEASE_BASIS_OF_READ, type ReadBasis,
} from "./vocabularies";
import {
  buildingOf, closingsOf, contractOfKind, db, dealRec, dealRow, dealsOnListing, isListingKind, listingOwnDeal,
  partiesOf, roundRowOf, roundsOf, said, signingOver, stagesOf, storeOfKind, todayFor, topVersion, trackWrite, writeDeal, zoneFor, bothSidesNote, endedWhy, type DealRec,
} from "./dealWrites";
import { nullsStated } from "../../../entities/stated";
import { inputId } from "../../../records/inputId";

// ── Shared ───────────────────────────────────────────────────────────────────────

const refuse = (words: string): never => { throw new RefusedWrite(words); };

/** The deal the row is, read as kept; refused when it is gone. */
async function recOf(businessId: number, row: RecordRow | null): Promise<DealRec> {
  const d = row ? await dealRec(businessId, row.id) : null;
  return d ?? refuse("That deal is not on file. Nothing was changed.");
}
/** A deal in the book (not archived): every op but restore needs one. */
async function inBook(businessId: number, row: RecordRow | null): Promise<DealRec> {
  const d = await recOf(businessId, row);
  if (!dealInBook(d)) refuse(`**${d.title}** is archived. Bring it back first (op restore). Nothing was changed.`);
  return d;
}
/** What an op did, as the doors hand it back: the deal before and after, and the fields that moved. */
async function appliedOn(businessId: number, before: RecordRow, d: DealRec, fields: string[], note?: string[], saidInstead?: string): Promise<Applied> {
  const now = await dealRec(businessId, d.id);
  const after = now ? await dealRow(businessId, d.id, now.kind) : before;
  return {
    before, after, 
    changed: fields.map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") })),
    ...(note?.length ? { note: note.join(" ") } : {}), ...(saidInstead ? { said: saidInstead } : {}),
  };
}
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });


// ── Opening a deal ───────────────────────────────────────────────────────────────

/** The building a new deal is on: the #id given, or the address given made or found (one building per address and town), with the building's facts he stated. */
async function buildingFor(businessId: number, patch: Patch, said: string, lines: string[] = []): Promise<number | null> {
  if (typeof patch.propertyId === "number") {
    if (!(await buildingOf(businessId, patch.propertyId))) refuse(`There is no building #${patch.propertyId} on file. Nothing was opened.`);
    // THE BUILDING'S FACTS HE SAID WITH THE OPEN GO ON THE BUILDING ON FILE (rule 1; rule 2: only the facts given): they were
    // left off in silence when the building came by its #id. One the building refuses is said; the deal still opens (rule 3).
    const given = Object.fromEntries(BUILDING_FACTS_ON_OPEN.filter((k) => patch[k] != null).map((k) => [k, patch[k]]));
    if (Object.keys(given).length) {
      const w = await PROPERTY_STORE.update(businessId, patch.propertyId, given, { said, op: "open" });
      lines.push(w.ok ? `On the building: ${Object.keys(given).map((k) => PROPERTY.fieldLabel(k)).join(", ")}.` : `Not kept on the building: ${w.refused}`);
    }
    return patch.propertyId;
  }
  if (typeof patch.address !== "string" || !patch.address.trim()) return null;
  const facts: Record<string, unknown> = { address: patch.address };
  for (const k of ["city", ...BUILDING_FACTS_ON_OPEN]) if (patch[k] != null) facts[k] = patch[k];
  const w = await PROPERTY_STORE.upsert(businessId, facts, { said, op: "open" });
  if (!w.ok) refuse(w.refused);
  return w.ok ? w.id : null;
}

/** A contact of this business, on file and not merged away. */
async function contactOnFile(businessId: number, contactId: number): Promise<{ id: number; name: string } | null> {
  const [c] = await (await db()).select({ id: customers.id, name: customers.name, deletedAt: customers.deletedAt, mergedIntoId: customers.mergedIntoId })
    .from(customers).where(and(eq(customers.businessId, businessId), eq(customers.id, contactId))).limit(1);
  return c && !c.deletedAt && c.mergedIntoId == null ? { id: c.id, name: c.name } : null;
}

/** Someone put on a deal in a role, through the party's store; the same person in the same role taken off before is put back. */
async function putOn(businessId: number, dealId: number, contactId: number, role: string, isPrimary: boolean | null, note?: string, said?: string, forContactId?: number): Promise<void> {
  const w = await DEAL_PARTY_STORE.create(businessId, { dealId, contactId, role, ...(isPrimary != null ? { isPrimary } : {}), ...(note ? { note } : {}), ...(forContactId != null ? { forContactId } : {}) }, { ifAbsent: true, said, op: "create" });
  if (w.ok) return;
  if (!w.exists) refuse(w.refused);
  // On it already in that role as no main holder: it is that client's contact there now (roles-1027), by the row's own facts.
  if (forContactId == null) return;
  const had = await DEAL_PARTY_STORE.find(businessId, { dealId: [dealId], contactId: [contactId], role: [role] });
  if (!Array.isArray(had)) refuse(had.refused);
  for (const p of had as Array<{ id: number; facts: Record<string, unknown> }>) {
    if (p.facts.isPrimary === true || p.facts.forContactId != null) continue;
    const u = await DEAL_PARTY_STORE.update(businessId, p.id, { forContactId }, { said, op: "contact_of_company" });
    if (!u.ok) refuse(u.refused);
  }
}

/**
 * A COMPANY'S PEOPLE ON ITS DEALS (L132, the owner 10-23: "<person>, owner of <company>" was tied to the company, the deal was
 * opened for the company, and Daniel was on no deal, so "email it to Daniel" found none). Each person tied to a company (contactTies,
 * by their #ids) is on each of that company's open deals in the company's own client role, beside it, never as the primary. By typed
 * ids only. Returns the names put on, for the answer. `onlyDeal`: one deal (its open); `onlyPerson`: one person (their tie).
 */
export async function companyPeopleOnDeals(businessId: number, companyId: number, opts: { onlyDeal?: number; onlyPerson?: number; said?: string } = {}): Promise<string[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // The company's people: its ties through the tie's own contract (2.10 B, contact_tie), then each person through the contact's, not taken off.
  const { CONTACT_TIE, CONTACT } = await import("../../../entities/horizontal/contact");
  const { rowsOf } = await import("../../../entities/store");
  // In the order the ties were made (their #id), as the read before gave them.
  const tied = (await rowsOf<typeof contactTies.$inferSelect>(CONTACT_TIE, businessId, {}, { where: [eq(contactTies.tiedContactId, companyId), isNull(contactTies.removedAt)] }))
    .sort((x, y) => x.id - y.id).map((t) => t.customerId);
  const named = new Map((tied.length ? await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [inArray(customers.id, Array.from(new Set(tied))), isNull(customers.deletedAt)] }) : []).map((c) => [c.id, c.name] as const));
  const people = tied.flatMap((id) => (named.has(id) ? [{ id, name: named.get(id)! }] : []));
  const mine = people.filter((p) => opts.onlyPerson == null || p.id === opts.onlyPerson);
  if (!mine.length) return [];
  const onDeals = await db.select({ dealId: dealParties.dealId, role: dealParties.role }).from(dealParties)
    .innerJoin(deals, and(eq(deals.id, dealParties.dealId), eq(deals.businessId, dealParties.businessId)))
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, companyId), isNull(dealParties.removedAt), dealOpenWhere()));
  const out: string[] = [];
  for (const d of onDeals.filter((x) => opts.onlyDeal == null || x.dealId === opts.onlyDeal)) {
    const kind = (await dealRec(businessId, d.dealId))?.kind;
    if (!kind || d.role !== CLIENT_ROLE[kind as DealKind]) continue;
    for (const p of mine) { await putOn(businessId, d.dealId, p.id, d.role, false, undefined, opts.said, companyId); out.push(p.name ?? `contact #${p.id}`); }
  }
  return Array.from(new Set(out));
}

/** A listing's asking, its fields as the listing's contract declares them (listing.ts asking): one asking per listing. */
const ASKING_FIELDS = LISTING.fieldsOf("asking");

/**
 * THE BUILDING'S FACTS A NEW DEAL MAY COME WITH: every fact of the building's own contract (rule 1, the lifecycle's S34,
 * 10-20: a hand list of three took the size, the kind and the dock doors, and a year built, a parcel size, a ZIP said with the
 * open became a new field on the deal, never the building's own column), less its address and town (found or made by them)
 * and less a name the deal's contracts have themselves (the deal's own notes stay the deal's). Each kept only when he said it.
 */
const BUILDING_FACTS_ON_OPEN = Object.keys(PROPERTY.fields).filter((k) => k !== "address" && k !== "city"
  // Only the facts the building's create form takes (the upload pipeline's own, 0096, are written by its save alone).
  && k in PROPERTY.createShape
  && !(k in DEAL.fields) && !(k in LISTING.fields)) as Array<keyof typeof PROPERTY.createShape & string>;
const BUILDING_OPEN_FIELDS = ["address", "city", ...BUILDING_FACTS_ON_OPEN] as const;
/**
 * THE FACTS OF A NEW DEAL HIS WORD MUST NAME (provenance, entity program phase 1; the old start_deal's gate): a fact passed and
 * not named in `stated`, or given as `inferred`, is not kept: it is taken out before anything is written and asked back.
 * WHICH FACTS IT COVERS IS AS IT WAS (the desk's decision, 10-20: the owner's main complaint is being asked again; the wider
 * gate is written as an alternative for him in night-1019/PROGRESS-W3.md): a listing's space, asking, days and specs; a
 * deal's space size; the building's address, town, size, kind and dock doors. Each named by its fact, its fields the
 * contract's own (fieldsOf), so a part added to one of these facts is gated the day it is added.
 */
const gatedFields = (c: EntityContract, facts: readonly string[]): string[] => facts.flatMap((f) => c.fieldsOf(f));
const LISTING_OPEN_FIELDS = gatedFields(LISTING as unknown as EntityContract, ["suite", "spaceSf", "asking", "availableOn", "agreementStart", "agreementEnd", ...Object.keys(LISTING_SPEC_FACTS)]);
const BUILDING_SAID = gatedFields(PROPERTY as unknown as EntityContract, ["address", "city", "buildingSf", "propertyType", "dockHighDoors"]);
const LISTING_OPEN_PROVENANCE = provenanceForm([[LISTING as unknown as EntityContract, LISTING_OPEN_FIELDS], [PROPERTY as unknown as EntityContract, BUILDING_SAID]]);
const DEAL_OPEN_PROVENANCE = provenanceForm([[DEAL as unknown as EntityContract, gatedFields(DEAL as unknown as EntityContract, ["spaceSf"])], [PROPERTY as unknown as EntityContract, BUILDING_SAID]]);

/** Every field of a round's terms (his words, each figure's number, unit, basis and plain mark, a day): what an opening round takes. */
const OPEN_TERM_FIELDS = TERM_KEYS.flatMap((k) => termFields(k));
const OPENING_FORM = z.object({
  authoredBy: z.enum(["us", "them"]).describe("Whose terms, as he said them: them for the landlord's or seller's asking on a tenant or buyer rep deal; us for his client's offer or a listing's own terms."),
  ...pickFields(TERMS_ROUND.createShape as Record<string, z.ZodTypeAny>, OPEN_TERM_FIELDS),
}).strict();

const OPEN_BASE = {
  // Every fact of the building's own contract he may say with the open (BUILDING_FACTS_ON_OPEN), its address and town below.
  ...pickFields(PROPERTY.createShape as Record<string, z.ZodTypeAny>, BUILDING_FACTS_ON_OPEN),
  address: z.string().trim().min(1).max(300).optional().describe("The building's street address (its number and street), when it has no #id yet: found or made, one per address and town. A place that is no street address (a park, a town alone) is asked for, never passed."),
  city: z.string().trim().min(1).max(120).optional().describe("The building's town, with address."),
  clientId: z.number().int().positive().optional().describe("His client's contact #id: put on the deal in the client's role for its kind."),
  searchId: z.number().int().positive().optional().describe("His client's search this deal is for, by its #id: the search is tied to the deal."),
  opening: OPENING_FORM.optional().describe("The terms he said with the open, as the deal's first round: each term his words VERBATIM with its figure (the round's own fields). The asking a landlord or seller gives on a tenant or buyer rep deal is THEIR opening round (authoredBy them). On a listing the asking is the listing's own (asking fields), never a round; other terms said beside it are."),
};
const OPEN_LISTING_FORM = {
  ...OPEN_BASE,
  companyId: z.number().int().positive().optional().describe("On a listing: the company across the table, by contact #id: the deal is that company's on the listing."),
  ...LISTING_OPEN_PROVENANCE.shape,
};
const OPEN_DEAL_FORM = {
  ...OPEN_BASE,
  clientCompany: z.string().trim().min(1).max(200).optional().describe("The company his client person is with, as said (\"<company>, contact <person>\" is that company, with clientId the person): found or added as a contact, the person tied to it, and the company is the deal's client, the person its contact (L155)."),
  marketListingId: z.number().int().positive().optional().describe("A tenant or buyer rep deal on a listing on the market he pointed at, by its #id: its building, its space and size, its listing broker (as the other side's broker) and its asking (their opening round) come with the deal."),
  ...DEAL_OPEN_PROVENANCE.shape,
};

/** A new deal of either contract: its building, the deal through its store, his client on it; only the facts he said kept. */
async function openDeal(businessId: number, rawPatch: Patch, ctx: ApplyCtx, listing: boolean): Promise<Applied> {
  periodOnPatch(rawPatch, "clientNeedsBy"); // L148: a period said is its first day with its precision
  const kind = String(rawPatch.kind) as DealKind;
  if (listing !== isListingKind(kind)) refuse(`${DEAL_KIND_PHRASE[kind] ?? "That kind"} is opened with ${listing ? "open_deal" : "change_record op open_listing"}. Nothing was opened.`);
  const gate = (listing ? LISTING_OPEN_PROVENANCE : DEAL_OPEN_PROVENANCE).gate(rawPatch);
  const patch = gate.args as Patch;
  const { notWrittenOver, out } = await collectNotWrittenOver(() => openGated(businessId, patch, ctx, kind));
  // A DEAL ON A LISTING ON THE MARKET TAKES ITS BUILDING AND SIZE FROM THAT LISTING (the test lane's T-5, 10-20: he was asked to
  // confirm the address of the building the deal holds by id): a place or size held back as not said is not asked back when
  // the listing he pointed at gave the deal its own.
  // A fact of the deal itself (its suite, its size) the listing gave it is on the deal now, from the listing's own record.
  const placeFacts = new Set([PROPERTY.fields.address?.fact, PROPERTY.fields.city?.fact].filter(Boolean));
  const fromListing = (h: HeldFact) => (rawPatch.marketListingId != null || out.after.fields.marketListingId != null) && h.why === "not said"
    && ((placeFacts.has(h.fact) && out.after.fields.propertyId != null) || (h.fact in DEAL.fields && out.after.fields[h.fact] != null));
  // A FACT ALREADY ON FILE AS GIVEN IS NEVER ASKED BACK (the owner, 10-20: the gate must not ask him for what he already
  // said): a fact held as not named in stated whose every field given is the value the deal, or its building, holds now
  // (read again after the open) is on file, and is not asked. Compared as typed values, field by field; no words read.
  const buildingNow = out.after.fields.propertyId != null ? await PROPERTY_STORE.get(businessId, Number(out.after.fields.propertyId)) : null;
  const buildingFields = buildingNow ? rowOfProjection(PROPERTY as unknown as EntityContract, buildingNow).fields : {};
  const onFileAsGiven = (h: HeldFact): boolean => {
    if (h.why !== "not said") return false;
    const c: EntityContract = h.fact in PROPERTY.facts && !(h.fact in DEAL.fields) && !(h.fact in LISTING.fields) ? PROPERTY as unknown as EntityContract : contractOfKind(kind);
    const stored = c === (PROPERTY as unknown as EntityContract) ? buildingFields : out.after.fields;
    const given = c.fieldsOf(h.fact).filter((f) => rawPatch[f] != null);
    return given.length > 0 && given.every((f) => stored[f] != null && String(stored[f]).trim().toLowerCase() === String(rawPatch[f]).trim().toLowerCase());
  };
  const tail = heldSaid((gate.held as HeldFact[]).filter((h) => !fromListing(h) && !onFileAsGiven(h)), notWrittenOver as NotWrittenOver[], `change_record op update on the deal (or on its building) with that fact, and the fact named in stated, keeps it.`);
  const both = await bothSidesNote(businessId, out.after.id);
  // The Done line names what was kept, never a fact held back (AUDIT-1).
  return { ...out, kept: patch, note: [both, out.note, tail].filter(Boolean).join("\n\n") };
}

/**
 * THE LISTING ON THE MARKET A NEW DEAL'S SPACE IS (RC1, L71), by typed values only: his listings at the deal's building (its #id, else
 * its address and town), the one of its suite by the suite's identity (identity.ts), or, with no suite said, the building's one space;
 * of several, the one this turn read (its own results' ids). None, or several still, is said with their #ids, for Claude to pass.
 */
async function listingOfSpace(businessId: number, patch: Patch, suite: string | null): Promise<{ id: number } | { said: string }> {
  const building = typeof patch.propertyId === "number" ? await PROPERTY_STORE.get(businessId, patch.propertyId) : null;
  const address = building ? String(building.facts.address ?? "") : typeof patch.address === "string" ? patch.address : "";
  const town = building ? (building.facts.city as string | null) ?? null : typeof patch.city === "string" ? patch.city : null;
  if (!address.trim()) return { said: "" };
  const { suiteIdentity, keyBit } = await import("../identity");
  const { listingsAtBuildingsOf } = await import("../listingsTable");
  const here = await listingsAtBuildingsOf(businessId, [{ fields: { address, town } as never }]);
  // His words name no lease type: each listing is compared with the deal's suite at its own lease type (the owner 10-23: a direct lease
  // and a sublease of one suite are two listings, so both fit and he is asked which).
  const fits = keyBit(suite) !== "" ? here.filter((l) => { const f = l.fields as Record<string, unknown>;
    return suiteIdentity({ ...f, address: l.fields.address, town: (f as { town?: unknown }).town ?? null }) === suiteIdentity({ address, town, space: suite, leaseType: f.leaseType }); }) : here;
  if (fits.length === 1) return { id: fits[0].id };
  const read = new Set((await readListingIds()));
  const seen = fits.filter((l) => read.has(l.id));
  if (seen.length === 1) return { id: seen[0].id };
  const where = `${address}${town ? `, ${town}` : ""}${suite ? ` ${suite}` : ""}`;
  if (!fits.length) return { said: `No listing at ${where} is on file, so it is tied to none.${here.length ? `\n${resultLine({ spacesHere: here.map((l) => ({ listingId: l.id, space: l.fields.space ?? null })) }, [{ job: "change_a_record", kind: "deal", args: { op: "update", field: "marketListingId" } }])}` : ""}` };
  return { said: `${fits.length} listings at ${where} are on file, so it is tied to none yet: which one is it?\n${resultLine({ ask: { which: "market_listing", listings: fits.map((l) => ({ listingId: l.id, space: l.fields.space ?? null, sfMin: l.fields.sfMin ?? null })) } }, [{ job: "change_a_record", kind: "deal", args: { op: "update", field: "marketListingId" } }])}` };
}

/** The listings on the market this turn's reads named, by their typed ids (drafts.ts recordsInReads). */
async function readListingIds(): Promise<number[]> {
  const { recordsReadThisTurn } = await import("../../../_core/turnPayload");
  const { recordsInReads } = await import("../../../drafts");
  return recordsInReads(recordsReadThisTurn()).links.filter((l) => l.kind === "listing").map((l) => l.id);
}

async function openGated(businessId: number, patch: Patch, ctx: ApplyCtx, kind: DealKind): Promise<Applied> {
  const listing = isListingKind(kind);
  const { clientId, companyId, searchId, marketListingId, opening, clientCompany, ...rest } = patch as Patch & { clientId?: number; companyId?: number; searchId?: number; marketListingId?: number; opening?: Record<string, unknown>; clientCompany?: string };
  // The building's facts go on the building (buildingFor), never on the deal.
  const facts: Patch = Object.fromEntries(Object.entries(rest).filter(([k]) => (BUILDING_OPEN_FIELDS as readonly string[]).indexOf(k) < 0));
  if (companyId != null && !listing) refuse("A company across the table is a listing's. Put the other side on this deal with op add on a person on a deal. Nothing was opened.");
  // The listing on the market he pointed at: its building, space and size come with the deal (what he said himself stands).
  let market: Projection | null = null;
  /** The deal's building is found or made from the listing's own address (it has no building by id yet). */
  let buildingFromListing = false;
  // THE LISTING IT IS ON, LINKED AT CREATION (RC1, L71: three deals opened in one sentence were tied to no listing, so they had no size
  // and no broker): the one Claude passed by its #id; else the one space at this building and suite among those this turn read; else
  // the one on file by the suite's identity (identity.ts). Several, or none, is said, and the deal opens tied to none.
  let linkLine = "";
  let listingId = marketListingId;
  if (listingId == null && (kind === "tenant_rep" || kind === "buyer_rep")) {
    const found = await listingOfSpace(businessId, patch, typeof facts.suite === "string" ? facts.suite : null);
    if ("id" in found) listingId = found.id;
    else linkLine = found.said;
  }
  if (listingId != null) {
    const marketListingId = listingId;
    if (kind !== "tenant_rep" && kind !== "buyer_rep") refuse("A listing fills a tenant or buyer rep deal. Nothing was opened.");
    market = (await MARKET_LISTING_STORE.get(businessId, marketListingId)) ?? refuse(`There is no listing #${marketListingId}. Nothing was opened.`);
    const mf = market!.facts;
    // Its building by its id (listings.propertyId, 0071) when the listing has one; a listing tied to no building yet gives its address.
    if (patch.propertyId == null && !(typeof patch.address === "string" && patch.address.trim())) {
      if (typeof mf.propertyId === "number") patch.propertyId = mf.propertyId;
      else { patch.address = String(mf.address); if (mf.town && patch.city == null) patch.city = String(mf.town); buildingFromListing = true; }
    }
    // Its suite is the deal's identity (one deal per suite); its size is the listing's, read through it by its #id (RC1: no copy).
    if (facts.suite == null && typeof mf.space === "string" && mf.space.trim()) facts.suite = mf.space.trim();
  }
  // The listing tied to the building made or found from its own address, by id (0071; T-5: it stayed tied to none).
  const tieLines: string[] = [];
  const propertyId = await buildingFor(businessId, patch, ctx.reason, tieLines);
  if (market && buildingFromListing && propertyId != null) {
    const lw = await MARKET_LISTING_STORE.update(businessId, market.id, { propertyId }, { said: ctx.reason, op: "deal" });
    if (!lw.ok) tieLines.push(`The listing was not tied to the building: ${lw.refused}`);
  }
  const client = clientId != null ? (await contactOnFile(businessId, clientId)) ?? refuse(`There is no contact #${clientId}. Nothing was opened.`) : null;
  const company = companyId != null ? (await contactOnFile(businessId, companyId)) ?? refuse(`There is no contact #${companyId}. Nothing was opened.`) : null;
  // His client's own open deal of this kind on this building AND SUITE is the one he means: pointed to, nothing opened. ONE DEAL
  // PER SUITE (the owner's #57, 10-21, trace 3938: a third shortlisted space, 633 Lorimer, was refused for the client's Suite 637
  // deal on the same building, and the 637 deal was then switched to it: two suites in one deal and one letter). Two suites
  // each stated differently are two deals; a suite left blank on either side never differs (sameSpace.ts's rule, #70).
  // His client's own open deal of this kind on this space is the one he means: pointed to, nothing opened. ONE DEAL PER SUITE (the
  // owner's #57, 10-21, trace 3938): the deal identity rule (dealIdentity.ts sameDealOf), the one every open path asks.
  if (client) {
    const suiteNow = typeof facts.suite === "string" ? facts.suite : null;
    const same = await (await import("../dealIdentity")).sameDealOf(businessId, { kind, clientId: client.id, propertyId: propertyId ?? null, suite: suiteNow, listingId: market?.id ?? null });
    if (same) refuse(`${client.name} already has an open ${said(kind)} deal on this ${suiteNow?.trim() ? "suite" : propertyId != null ? "building" : "space"}, #${same.id}. Nothing was opened.`);
  }
  let landlords: Array<{ contactId: number; role: string }> = [];
  if (company && propertyId != null && isListingKind(kind)) {
    // The company's own deal on the listing: one per company; the listing's people come with it.
    const probe = { kind, propertyId, suite: (facts.suite as string | undefined) ?? null, outcome: null, deletedAt: null, id: 0 } as unknown as DealRec;
    const on = await dealsOnListing(businessId, probe);
    const people = await partiesOf(businessId, on.map((x) => x.id));
    const already = people.find((p) => p.contactId === company.id && p.role === LISTING_ROLES[kind].other);
    if (already) refuse(`${company.name} already has a deal on this listing, #${already.dealId}. Nothing was opened.`);
    const own = await listingOwnDeal(businessId, on);
    landlords = own ? people.filter((p) => p.dealId === own.id && p.role === LISTING_ROLES[kind].ours).map((p) => ({ contactId: p.contactId, role: p.role })) : [];
    // A COMPANY'S DEAL ON OUR LISTING IS ON THE LISTING'S OWN SPACE (T-10, 10-20: it opened with no size): its size from the
    // listing's own deal, as kept there, when he gave none for it.
    if (own && facts.spaceSf == null && own.spaceSf != null) facts.spaceSf = own.spaceSf;
    // A company's deal goes on the listing as the listing's kind: one in play of the other listing kind, and none of this kind, is that listing.
    if (!on.some((x) => !dealEnded(x))) {
      const other = kind === "listing_lease" ? "listing_sale" : "listing_lease";
      const theirs = (await dealsOnListing(businessId, { ...probe, kind: other } as DealRec)).filter((x) => !dealEnded(x));
      if (theirs.length) refuse(`The listing at this building and suite is ${DEAL_KIND_PHRASE[other as DealKind]} (**${theirs[0].title}**), so ${company.name}'s deal goes on it as ${DEAL_KIND_PHRASE[other as DealKind]}. Nothing was opened.`);
    }
  }
  const store = storeOfKind(kind);
  const w = await store.create(businessId, { ...facts, ...(propertyId != null ? { propertyId } : {}), ...(market ? { marketListingId: market.id } : {}) }, { said: ctx.reason, op: "open" });
  if (!w.ok) refuse(w.refused);
  if (!w.ok) throw new Error("unreachable");
  if (client) await putOn(businessId, w.id, client.id, CLIENT_ROLE[kind], null, undefined, ctx.reason);
  // THE CLIENT'S COMPANY IS THE CLIENT (L155, the owner 10-25: a company's deal held only its contact person, so its letter read "by" that person): the
  // company he named is found or added, the person tied to it, and it goes on the deal in the client's role beside the person (its
  // contact); deals.ts clientRecordOf then reads it as the client. By the one company rule (leadRules.ts tieToCompany).
  let companyLine = "";
  if (client && typeof clientCompany === "string" && clientCompany.trim() && !listing) {
    const { tieToCompany } = await import("../leadRules");
    const { getDb: dbOf } = await import("../../../db");
    const { customers: cu } = await import("../../../../drizzle/schema");
    const { eq: eqC } = await import("drizzle-orm");
    const db = await dbOf();
    const all = db ? (await db.select({ id: cu.id, name: cu.name, deletedAt: cu.deletedAt, mergedIntoId: cu.mergedIntoId }).from(cu).where(eqC(cu.businessId, businessId))).filter((c) => !c.deletedAt && c.mergedIntoId == null) : [];
    companyLine = (await tieToCompany(businessId, { id: client.id, name: client.name } as never, false, clientCompany.trim(), all as never)).replace(/^- /, ""); // parse-only: our own list mark
    const company = await (await import("../deals")).clientRecordOf(businessId, { id: w.id, kind });
    if (company?.isCompany && company.contactId !== client.id) {
      await putOn(businessId, w.id, company.contactId, CLIENT_ROLE[kind], null, undefined, ctx.reason);
      // ONE PRIMARY PER ROLE (the release lane 10-25: #407 and #415 held two primary tenants): the company is the client, its person
      // stays on in the same role as its contact, never primary (L132's rule, companyPeopleOnDeals).
      const own = (await partiesOf(businessId, [w.id])).find((p) => p.contactId === client.id && p.role === CLIENT_ROLE[kind]); // party-pick-ok: the named client's own row, by its #id
      if (own) { const u = await DEAL_PARTY_STORE.update(businessId, own.id, { isPrimary: false, forContactId: company.contactId }, { said: ctx.reason, op: "contact_of_company" }); if (!u.ok) refuse(u.refused); }
    }
  }
  // Its client's people come with it (L132): each person tied to the client company is on the deal as its client's contact.
  const clientPeople = client ? await companyPeopleOnDeals(businessId, client.id, { onlyDeal: w.id, said: ctx.reason }) : [];
  for (const l of landlords) await putOn(businessId, w.id, l.contactId, l.role, null, undefined, ctx.reason);
  if (company && isListingKind(kind)) await putOn(businessId, w.id, company.id, LISTING_ROLES[kind].other, null, undefined, ctx.reason);
  // His client's search, tied to the deal it is for (searches.dealId), through the search's own store.
  let searchLine = "";
  if (searchId != null) {
    const { SEARCH_STORE } = await import("./index");
    const sw = await SEARCH_STORE.update(businessId, searchId, { dealId: w.id }, { op: "deal", said: ctx.reason });
    searchLine = sw.ok ? "Their search is tied to it." : `Their search #${searchId} was not tied to it: ${sw.refused}`;
    // The documents made for that search (a survey, a client page) are on this deal too now (the desk's L38), through their store.
    if (sw.ok) {
      const { DOCUMENT_STORE } = await import("../../../entities/horizontal/document");
      const { and: andW, eq: eqW, isNull: isNullW } = await import("drizzle-orm");
      const db = await (await import("../../../db")).getDb();
      const forSearch = db ? await db.select({ id: deliverables.id }).from(deliverables).where(andW(eqW(deliverables.businessId, businessId), eqW(deliverables.searchId, searchId), isNullW(deliverables.dealId))) : [];
      for (const d of forSearch) {
        const dw = await DOCUMENT_STORE.write(businessId, d.id, { dealId: w.id, ...(propertyId != null ? { propertyId } : {}) }, { op: "deal", said: ctx.reason });
        if (!dw.ok) console.error(`[deal open] biz=${businessId} document #${d.id} of search #${searchId} not put on deal #${w.id}: ${dw.refused}`);
      }
    }
  }
  // The listing on the market: its broker on the deal as the other side's broker.
  const marketLines: string[] = [];
  if (market) marketLines.push(...(await marketBrokerOn(businessId, w.id, market, ctx.reason)));
  if (companyLine) marketLines.push(`${companyLine} It is the deal's client; ${client!.name} is its contact.`);
  if (clientPeople.length) marketLines.push(`${clientPeople.join(" and ")} ${clientPeople.length === 1 ? "is" : "are"} on it as ${client!.name}'s ${clientPeople.length === 1 ? "contact" : "contacts"}.`);
  // OPENED ON A SPACE ALREADY NO LONGER AVAILABLE (10-23): flagged at once with the listing's own mark, as markSpaceGone flags the
  // deals already on it, so its status and the board say so from the start. The deal is opened as asked; nothing is refused.
  if (market?.facts.offMarketAs) {
    const as = String(market.facts.offMarketAs), on = market.facts.offMarketOn == null ? null : String(market.facts.offMarketOn).slice(0, 10);
    const { dealRec: recOf, writeDeal: flag } = await import("./dealWrites");
    const made = await recOf(businessId, w.id);
    if (made) await flag(businessId, made, {}, "space_gone", { undo: "his", domain: true, columns: { spaceGoneAs: as, spaceGoneOn: on, spaceGoneListingId: market.id }, said: ctx.reason });
    marketLines.push(`That space is marked ${as === "leased" ? "leased" : "no longer available"}${on ? ` (${(await import("../daySaid")).daySaid(on)})` : ""}; the deal is flagged with it.`);
  }
  // THE OPENING ROUND IS THE TERMS HE SAID WITH THE OPEN, NEVER THE LISTING'S ASKING (#110, the owner's engineer 10-22: a flyer's or
  // report's asking rent was saved as the landlord's Round 1, and the deal moved as if they had offered). What the listing on the
  // market asks stays the listing's own asking terms, on that listing (marketListingId), as a listing's own deal keeps its asking
  // on its own columns (Flow 2); rounds start at the first real offer.
  const round = { ...(opening ?? {}) } as Patch;
  const roundTerms = TERM_KEYS.filter((k) => termFields(k).some((f) => round[f] !== undefined));
  let roundLine = "";
  if (roundTerms.length) {
    const r = await newRound(businessId, { ...round, dealId: w.id }, ctx, false, true, opening != null);
    roundLine = r.note ?? "";
  }
  // A listing of our own opens its list of what to collect from the owner (the listing intake's own code), once.
  let intakeLines: string[] = [];
  if (isListingKind(kind) && !company) {
    const biz = (await getBusinessById(businessId)) as { id: number; name: string; timezone?: string | null } | undefined;
    intakeLines = biz ? await (await import("../listingIntake")).openIntakeForDeal({ id: biz.id, name: biz.name, timezone: biz.timezone ?? null }, w.id).catch((e: unknown) => {
      console.error(`[deal open] biz=${businessId} deal ${w.id}: the listing's intake did not start: ${(e as Error)?.message ?? String(e)}`);
      return ["The listing is opened, but its list of what to collect from the owner could not be started just now."];
    }) : ["The listing is opened, but its list of what to collect from the owner could not be started just now."];
  }
  const now = await dealRec(businessId, w.id);
  const stored = (await storeOfKind(kind).get(businessId, w.id)) ?? w.after;
  const after = rowOfProjection(contractOfKind(kind), stored);
  // WHAT IS ON IT, REPEATED BACK FROM THE RECORD AS WRITTEN (L63, the rerun's F2/01: the size and the asking were sent and the reply
  // said "the confirmation didn't repeat them back"): each of these facts the deal holds now, figures first; none passed, none said.
  const keptOn = keptOnDeal(now);
  const paper = await paperNext(businessId, { id: w.id, title: String(w.after.facts.title ?? after.label) }, kind, roundTerms.length > 0);
  const note = [
    `Opened as ${DEAL_KIND_PHRASE[kind]}, at ${said(now?.stage ?? w.after.facts.stage ?? "prospect")}.`,
    ...(keptOn.length ? [`On it now: ${keptOn.join("; ")}.`] : []),
    ...(client ? [`${client.name} is on it as the ${CLIENT_ROLE[kind]}, your client.`] : []),
    ...(company && isListingKind(kind) ? [`${company.name} is on it as the ${LISTING_ROLES[kind].other}.`] : []),
    ...(propertyId == null ? ["No building is on it yet."] : []),
    ...(searchLine ? [searchLine] : []),
    ...(linkLine ? [linkLine] : []),
    ...(market ? [`From the listing at ${String(market.facts.address)}${market.facts.lastFileName ? ` (${String(market.facts.lastFileName)})` : ""}${marketAskingSaid(market, kind) ? `; it asks ${marketAskingSaid(market, kind)}, the listing's asking, no offer yet` : ""}.`] : []),
    ...tieLines,
    ...marketLines,
    ...(roundLine ? [roundLine] : []),
    ...(paper.note ? [paper.note] : []),
    ...intakeLines,
    // Its #id as data, so the next call on it this turn names it (T-8: putting the owner on the new listing needed it).
    resultLine({ deal: { dealId: w.id } }),
  ];
  return { before: EMPTY(after.label), after, changed: w.changed.map((field) => ({ field, after: String(after.fields[field] ?? "") })), note: note.join(" "), ...(paper.next ? { next: paper.next } : {}) };
}

/** A deal's own figures as stored, figures first ("6,000 SF", "asking $2.60/SF/mo NNN"), for the reply that opened it (L63). Pure. */
export function keptOnDeal(d: { spaceSf?: number | null; askingValue?: number | string | null; askingUnit?: string | null; askingBasis?: string | null; askingWords?: string | null; availableOn?: string | Date | null } | null): string[] {
  if (!d) return [];
  const out: string[] = [];
  if (typeof d.spaceSf === "number" && d.spaceSf > 0) out.push(`${Math.round(d.spaceSf).toLocaleString("en-US")} SF`);
  const v = d.askingValue == null ? null : Number(d.askingValue);
  if (v != null && Number.isFinite(v)) {
    const per = d.askingUnit === "per_sf_month" ? "/SF/mo" : d.askingUnit === "per_sf_year" ? "/SF/yr" : d.askingUnit === "per_month" ? " a month" : "";
    const money = v >= 1000 ? `$${Math.round(v).toLocaleString("en-US")}` : `$${v.toFixed(2)}`;
    const basis = d.askingBasis ? ` ${(LEASE_BASIS_WORDS as Record<string, string>)[d.askingBasis] ?? d.askingBasis}` : "";
    out.push(`asking ${money}${per}${basis}`);
  } else if (d.askingWords?.trim()) out.push(`asking "${d.askingWords.trim()}" as said`);
  if (d.availableOn) out.push(`available ${String(d.availableOn).slice(0, 10)}`);
  return out;
}

/** What a listing on the market asks, in figures ("$3.03/SF/mo Full Service", "$3,200,000"), from its typed facts; "" for none. Pure. */
export function marketAskingSaid(m: Projection, kind: string): string {
  const f = m.facts;
  if (isPurchaseKind(kind)) return typeof f.salePrice === "number" && f.salePrice > 0 ? `$${Math.round(f.salePrice).toLocaleString("en-US")}` : "";
  const rlo = typeof f.rentMonthMin === "number" ? f.rentMonthMin : null, rhi = typeof f.rentMonthMax === "number" ? f.rentMonthMax : rlo;
  if (rlo == null) return "";
  const basis = typeof f.leaseBasis === "string" && f.leaseBasis.trim() ? ` ${f.leaseBasis.trim()}` : "";
  return `${rhi != null && rhi !== rlo ? `$${rlo.toFixed(2)} to $${rhi.toFixed(2)}` : `$${rlo.toFixed(2)}`}/SF/mo${basis}`;
}

/** The listing broker of a listing on the market, on the deal as the other side's broker: matched to his contacts or made one. */
async function marketBrokerOn(businessId: number, dealId: number, m: Projection, said_: string): Promise<string[]> {
  const name = typeof m.facts.contact === "string" ? m.facts.contact.trim() : "";
  const phone = typeof m.facts.contactPhone === "string" ? m.facts.contactPhone.trim() : "";
  const email = typeof m.facts.contactEmail === "string" ? m.facts.contactEmail.trim() : "";
  // THE LISTING'S OWN BROKER, BY ITS ID (RC1: the listing holds its broker contact, listings.contactId, from the file that printed it):
  // never found again from the words printed. The number shown on the deal is the one printed on this listing (its reading).
  const byId = typeof m.facts.contactId === "number" ? await contactOnFile(businessId, m.facts.contactId) : null;
  const printed = phone ? `, ${phone} as printed on this listing` : "";
  if (byId) {
    await putOn(businessId, dealId, byId.id, "co_broker", null, undefined, said_);
    // ONE NAME THE CONTACT RULE COULD NOT TELL APART, ASKED ONCE (Flow 11, 0149; personMatch.ts samePersonAsk).
    const same = await samePersonAsk(businessId, [byId.id], said_);
    return [`${byId.name}${printed}, the listing broker, is on it as the other side's broker.`, ...(same ? [same] : [])];
  }
  if (!name) return [];
  // A listing with no broker contact by id (one kept before 0096): found or made by the one contact rule (personMatch.ts).
  const who = await personOf(businessId, { name, ...(email ? { email } : {}), ...(phone ? { phone } : {}) }, said_, PARTY_AGAIN);
  if ("ask" in who) return [`${name}, the listing broker, was not put on it: ${who.ask}`];
  await putOn(businessId, dealId, who.id, "co_broker", null, undefined, said_);
  const same = await samePersonAsk(businessId, [who.id], said_);
  return [`${who.name}${printed}, the listing broker, is on it as the other side's broker${who.made ? " (a new contact)" : ""}.`, ...(who.note ? [who.note] : []), ...(same ? [same] : [])];
}

/**
 * THE NEW DEAL'S PAPER, AS A BUTTON THAT CARRIES THE DEAL (the old start_deal's "Draft the LOI?"): offered only when a form of
 * that paper is on file; with none, or his forms unread, that is said and no button is offered. A management deal has none.
 */
async function paperNext(businessId: number, deal: { id: number; title: string }, kind: string, hasTerms: boolean): Promise<{ note: string; next?: { label: string; say: string } }> {
  if (kind === "management") return { note: "" };
  const paper = dealPaper(kind).name;
  const paperKind = isPurchaseKind(kind) ? "loi_purchase" : "loi_lease";
  const lead = hasTerms ? `No ${paper} is drafted yet.` : `No terms are on it yet, and no ${paper} is drafted.`;
  const forms = await (await import("../docWork")).templatesOf(businessId).catch((e: unknown) => {
    console.error(`[deal open] biz=${businessId} deal ${deal.id}: his forms could not be read: ${(e as Error)?.message ?? String(e)}`);
    return null;
  });
  if (!forms) return { note: `${lead} Your forms could not be read, so no draft is offered.` };
  // His letter of intent of no kind said (loi, L12) fits either kind of deal.
  if (!forms.some((t: { kind?: string | null }) => t.kind === paperKind || t.kind === "loi")) {
    // A WORD FILE OF HIS NOT FILED AS A FORM YET IS NAMED, NEVER "NO FORM" (#121, the engineer 10-22: his "LOI Template.docx" was
    // uploaded and Flow 1 said no LOI form was on file): filing it is his word, with no other yes.
    const waiting = await (await import("../docWork")).unfiledWordUploads(businessId).catch(() => null);
    if (waiting?.length) return { note: `${lead} No ${paper} form is filed yet. Your Word ${waiting.length === 1 ? "file" : "files"} ${waiting.slice(0, 5).map((u) => `"${u.fileName}"`).join(", ")} ${waiting.length === 1 ? "is" : "are"} not filed as a form: say which is your ${paper} form and it is filed.\n${resultLine({ notFiledAsForm: waiting.map((u) => ({ uploadId: u.id, fileName: u.fileName })) }, [{ job: "change_a_record", kind: "template", args: { op: "file", kind: paperKind } }])}` };
    return { note: `${lead} No ${paper} form is on file to draft one on: upload yours, or say which of your forms to use.` };
  }
  return { note: lead, next: { label: `Draft the ${paper}?`, say: `Draft the ${paper} for ${deal.title}` } };
}

// ── A stage, a close, a reopen ───────────────────────────────────────────────────

/**
 * Moves every other deal on the listing a signing took: the companies' deals in play to lost (their open round declined), the
 * listing's own to closed (the stage it had kept, to go back to if the signing falls through). Its lines, the deals it closed
 * as lost, and the listing's own deal.
 */
async function signingTakes(businessId: number, d: DealRec, said_: string): Promise<{ lines: string[]; lost: DealRec[]; own: DealRec | null }> {
  if (!isListingKind(d.kind)) return { lines: [], lost: [], own: null };
  const on = await dealsOnListing(businessId, d);
  const own = await listingOwnDeal(businessId, on);
  const out: string[] = [];
  const lost: DealRec[] = [];
  const now = new Date();
  for (const x of on) {
    if (x.id === d.id || dealEnded(x)) continue;
    if (own && x.id === own.id) {
      await writeDeal(businessId, x, { stage: stageAfter(x.kind, x.stage, "signed") ?? "won", outcome: "won" }, "follows", { undo: "his", domain: true, columns: { closedAt: now, stageTrack: { ...readTrack(x.stageTrack), closedFrom: x.stage } }, said: said_ });
      out.push(`**${x.title}**, the listing itself, is closed with it.`);
      continue;
    }
    await writeDeal(businessId, x, { stage: stageAfter(x.kind, x.stage, "lost") ?? "lost", outcome: "lost" }, "follows", { undo: "his", domain: true, columns: { closedAt: now, stageTrack: { ...readTrack(x.stageTrack), closedFrom: x.stage } }, said: said_ });
    lost.push(x);
    const open = (await roundsOf(businessId, x.id)).filter((r) => ["draft", "sent", "countered"].indexOf(String(r.facts.status)) >= 0).pop();
    if (open) {
      const w = await TERMS_STORE.update(businessId, open.id, { status: "declined" }, { domain: true, op: "decline", said: said_ });
      if (!w.ok) refuse(w.refused);
    }
    out.push(`**${x.title}** is marked lost: the space went to **${d.title}**.`);
  }
  return { lines: out, lost, own: own && own.id !== d.id ? own : null };
}

/** The newest round that is no withdrawn, superseded or declined one, marked accepted (closing a deal accepts what was signed). */
async function acceptLatest(businessId: number, d: DealRec, said_: string): Promise<string> {
  const rounds = (await roundsOf(businessId, d.id)).filter((r) => ["superseded", "declined"].indexOf(String(r.facts.status)) < 0);
  const last = rounds[rounds.length - 1];
  if (!last) return "No terms are recorded on it.";
  if (last.facts.status === "accepted") return `Round ${String(last.facts.version)} stands as agreed.`;
  // ITS DAY WITH IT (D10, the owner's yes 10-21: Bellhaven's round read accepted with no day): the day it is recorded.
  const day = last.facts.acceptedOn ? null : await todayFor(businessId);
  const w = await TERMS_STORE.update(businessId, last.id, { status: "accepted", ...(day ? { acceptedOn: day } : {}) }, { domain: true, op: "status", said: said_ });
  if (!w.ok) refuse(w.refused);
  return `Round ${String(last.facts.version)} is marked agreed${day ? `, accepted ${day}` : ""}.`;
}

const CLOSE_FORM = {
  outcome: z.enum(["won", "lost", "reopen"]).describe("won (signed, closed), lost, or reopen a deal marked closed or lost."),
  escrowClosed: z.boolean().optional().describe("A purchase: true when escrow has closed (a purchase deal not under contract closes only then)."),
  // THE REASON THE OP DESCRIBES, IN ITS FORM (#119, the 10-22 bridge F2/07: "reason = why, in his words" had no field, so his reason
  // was answered "not kept"): kept as the close's own reason on the deal's history.
  reason: z.string().trim().min(1).max(1000).optional().describe("Why, in his words: kept on the deal's history with the close."),
  // THE DAY THE LEASE STARTS, TYPED WITH THE WIN (Flow 11, 0148: "the lease starts December 1" was kept only as a note).
  // A month he said is kept as that month (FIX3, the owner 10-31: every date the model can pass takes a month).
  leaseStartsOn: periodFactSchema("With outcome won, when he says one: when the lease (or purchase) signed starts, a day only when he said the day; kept typed on the deal, as exact as said.").optional(),
};

/** The deal's list of steps as it stands with its stage now (carried forward from its stage, never back), written when it moved. */
async function trackFollowsStage(businessId: number, dealId: number, said_: string): Promise<void> {
  const d = await dealRec(businessId, dealId);
  if (!d) return;
  const { track, changed } = trackWithStage(d.kind, d.stageTrack ?? null, d.stage);
  if (changed) await trackWrite(businessId, d, track, "follows", said_);
}

/**
 * A DEAL CLOSED OR LOST, OPEN AGAIN (op close, outcome reopen): a deal closed won goes back to the stage it was closed from
 * (dealStages.ts reopenTo; its list of steps back with it), a lost one to negotiating (or engaged where it has none). A
 * signing on a listing that stands over it refuses it; a signing it was, reopened, falls through and gives the space back.
 */
async function reopen(businessId: number, d: DealRec, before: RecordRow, ctx: ApplyCtx, why: string): Promise<Applied> {
  const over = await signingOver(businessId, d);
  if (over) refuse(`**${d.title}** is on a listing signed with **${over.title}**, which stands over it. Mark **${over.title}** lost first if that signing fell through. Nothing was changed.`);
  const stages = stagesOf(d.kind);
  // A DEAL MARKED LOST GOES BACK TO THE STAGE IT WAS CLOSED FROM, as one closed won does (account 43, 10-26: an offer marked lost
  // and undone came back at negotiating). The close keeps that stage on its list of steps (closedFrom); a lost deal closed before
  // it was kept goes back to negotiating, as before; a kind with none (management) to its first in play.
  const fallback = stages.indexOf("negotiating") >= 0 ? "negotiating" : stages.indexOf("active") >= 0 ? "active" : stages[0];
  const lostFrom = readTrack(d.stageTrack).closedFrom ? stageNow(d.kind, readTrack(d.stageTrack).closedFrom) : null;
  const back = isWonStage(d.stage) ? reopenTo(d.kind, d.stageTrack ?? null, stages)
    // deal-open-ok: a stage word kept on the track (where it was lost from), not a deal
    : lostFrom && stages.indexOf(lostFrom) >= 0 && !isEndedStage(lostFrom) ? { stage: lostFrom, step: null } : null;
  const to = back?.stage ?? fallback;
  const t = readTrack(d.stageTrack);
  const track = back?.step ? withMove(t, { stage: back.step, at: new Date().toISOString(), reason: "the deal was reopened", by: "deal" }) : t;
  await writeDeal(businessId, d, { stage: to, outcome: null }, "close", { undo: "his", domain: true, columns: { closedAt: null, stageTrack: track }, said: ctx.reason });
  const also: string[] = [`${why} It is open again, at ${stageSaid(d.kind, to)}${isWonStage(d.stage) && !back ? " (where it was closed from is not on file)" : ""}.`];
  if (isWonStage(d.stage)) also.push(...(await signingFellThrough(businessId, d, ctx.reason)));
  return appliedOn(businessId, before, d, ["stage", "outcome"], also);
}

async function closeDeal(businessId: number, row: RecordRow | null, patch: Patch, ctx0: ApplyCtx): Promise<Applied> {
  // His reason, when given in the patch, is the close's reason (#119); else the call's own.
  const ctx: ApplyCtx = typeof patch.reason === "string" && patch.reason.trim() ? { ...ctx0, reason: patch.reason.trim() } : ctx0;
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  const outcome = String(patch.outcome);
  if (outcome === "reopen") {
    if (!dealEnded(d)) refuse(`**${d.title}** is in play at ${stageSaid(d.kind, d.stage)}; there is nothing to reopen.`);
    const was = await endedWhy(businessId, d, (await zoneFor(businessId)));
    const when = `${was.on ? ` on ${was.on}` : ""}${was.why ? ` (${was.why})` : ""}`;
    const back = await reopen(businessId, d, before, ctx, isWonStage(d.stage) ? `**${d.title}** had been closed, won${when}.` : `**${d.title}** had been marked lost${when}.`);
    // A win undone: its held "just leased" posts are withdrawn once this is on file, and said (listingPosts.ts withdrawnLine).
    const t0 = new Date();
    return isWonStage(d.stage) && isListingKind(d.kind) ? { ...back, afterCommit: async () => (await import("../listingPosts")).withdrawnLine(businessId, d.id, t0) } : back;
  }
  // THE ONE STAGE THE CLOSE PUTS IT AT (L29, shared/dealStage.ts stageAfter): won, or lost (a management deal: active, or ended).
  const stage = stageAfter(d.kind, d.stage, outcome === "won" ? "signed" : "lost");
  if (!stage) {
    // ALREADY WON, ITS SPACE SAID (L126, the owner 10-23: "Halcyon's lease is officially signed" on a deal won before a win marked its
    // space): the space's typed state on file, and when its listing still reads available, the one-tap to mark it leased.
    if (outcome === "won" && isWonStage(d.stage)) {
      const space = await wonSpaceSaid(businessId, d);
      if (space) return { before, after: before, wrote: false, changed: [], note: `**${d.title}** is already won. ${space.line}`, ...(space.next ? { next: space.next } : {}) };
    }
    refuse(`**${d.title}** is already ${outcome === "won" ? "won" : "lost"}. Nothing was changed.`);
  }
  const won = outcome === "won";
  if (won && (PURCHASE_KINDS as readonly string[]).indexOf(d.kind) >= 0 && ["under_contract", "closing"].indexOf(stageNow(d.kind, d.stage)) < 0 && patch.escrowClosed !== true) {
    refuse(`**${d.title}** is a purchase at ${stageSaid(d.kind, d.stage)}: a signed purchase agreement puts it under contract, and it closes when escrow closes. Nothing was changed.`);
  }
  const also: string[] = [];
  if (won) {
    const over = await signingOver(businessId, d);
    if (over) refuse(`The space **${d.title}** is on was already signed with **${over.title}**: a suite has one signing. Nothing was changed.`);
    if (isListingKind(d.kind)) {
      const on = await dealsOnListing(businessId, d);
      const own = await listingOwnDeal(businessId, on);
      if (own?.id === d.id && on.some((x) => x.id !== d.id && !dealEnded(x))) {
        refuse(`**${d.title}** is the listing itself, and companies' deals on it are still in play: close the deal of the company that signed. Nothing was changed.`);
      }
      // The listing's own deal with its suite's vacancy still open: who signed is asked, nothing is changed.
      const ask = await whoSignedAsk(businessId, d);
      if (ask) refuse(ask);
    }
    also.push(await acceptLatest(businessId, d, ctx.reason));
  }
  // Where it was closed from is kept on its list of steps (a reopen puts it back there); the reason is the change's own line.
  const kept = { ...readTrack(d.stageTrack), ...(dealEnded(d) ? {} : { closedFrom: d.stage }) };
  // Its first day and how exact it was said (the deal's leaseStartsOnPrecision, 0218); a day keeps none.
  const starts: { leaseStartsOn?: string; leaseStartsOnPrecision?: string } = won && patch.leaseStartsOn != null ? { leaseStartsOn: patch.leaseStartsOn as string } : {};
  if (starts.leaseStartsOn !== undefined) periodOnPatch(starts as Record<string, unknown>, "leaseStartsOn");
  await writeDeal(businessId, d, { stage: stage!, outcome: won ? "won" : "lost", ...starts }, "close", { undo: "his", domain: true, columns: { closedAt: isEndedStage(stage) ? new Date() : null, stageTrack: kept }, said: ctx.reason });
  await trackFollowsStage(businessId, d.id, ctx.reason);
  if (won) {
    if (starts.leaseStartsOn) also.push(`The ${isPurchaseKind(d.kind) ? "purchase" : "lease"} starts ${starts.leaseStartsOnPrecision ? periodSaid(starts.leaseStartsOn, starts.leaseStartsOnPrecision) : (await import("../daySaid")).daySaid(starts.leaseStartsOn)}, kept on the deal.`);
    const took = await signingTakes(businessId, d, ctx.reason);
    also.push(...took.lines);
    if (isListingKind(d.kind)) {
      await tieSigning(businessId, d, took.own, took.lost, ctx.reason);
      also.push(...(await signedEffects(businessId, (await dealRec(businessId, d.id))!, took.lost, ctx.reason)));
    }
    // ITS SPACE IS TAKEN (Flow 11, 10-23): the space's listing on the market marked leased and every other open deal on the space flagged,
    // in this close's change set, so its one undo puts the space back too (spaceGone.ts spaceTakenBySigning).
    also.push(...(await (await import("../spaceGone")).spaceTakenBySigning(businessId, d, await todayFor(businessId), ctx.reason)));
  }
  if (!won) {
    // A signing marked lost falls through: the space is given back.
    if (isWonStage(d.stage)) also.push(...(await signingFellThrough(businessId, d, ctx.reason)));
    else if (isListingKind(d.kind)) also.push(await offerRepliesWithdrawn(businessId, d));
    // Its open closings end with it, their steps kept.
    const day = await todayFor(businessId);
    for (const c of (await closingsOf(businessId, d.id)).filter((c) => c.endedOn == null)) {
      const w = await CLOSING_STORE.update(businessId, c.id, { endedOn: day, endedWhy: `the deal was marked lost${ctx.reason && ctx.reason !== "undo" ? `: ${ctx.reason}` : ""}` }, { op: "end", said: ctx.reason });
      if (!w.ok) refuse(w.refused);
      also.push(`Its closing is ended, its steps kept.`);
    }
  }
  const closed = await appliedOn(businessId, before, d, ["stage", "outcome"], also.filter(Boolean));
  // JUST LEASED (website item 2): a listing of his won drafts its one post, held for his yes, once the win is on file (the post's
  // page names the deal); never before the win, never twice (listingPosts.ts).
  return won && isListingKind(d.kind) ? { ...closed, afterCommit: async () => (await import("../listingPosts")).postForEvent(businessId, d.id, "just_leased", ctx.reason) } : closed;
}

/**
 * A WON DEAL'S SPACE, AS IT STANDS ON FILE (L126): its listing by the signing's rule (spaceGone.ts listingOfDealSpace), said by its typed
 * mark: marked leased (and when), or still reading available, with the one-tap that marks it (op space_leased). Null when the deal is on
 * no listing of the market, or several (said by the signing itself). A management engagement takes no space.
 */
export async function wonSpaceSaid(businessId: number, d: DealRec): Promise<{ line: string; next?: { label: string; say: string } } | null> {
  if (d.kind === "management") return null;
  const sg = await import("../spaceGone");
  const l = await sg.listingOfDealSpace(businessId, d);
  if (!l || "several" in l) return null;
  const { MARKET_LISTING_STORE } = await import("./index");
  const m = await MARKET_LISTING_STORE.get(businessId, l.id);
  const name = (await import("./marketListing")).spaceName(m, l.id);
  if (l.offMarketAs) {
    const on = m?.facts.offMarketOn ? (await import("../daySaid")).daySaid(String(m.facts.offMarketOn).slice(0, 10)) : null;
    return { line: `Its space, **${name}**, is marked ${l.offMarketAs === "leased" ? "leased" : "no longer available"}${on ? ` since ${on}` : ""}.` };
  }
  return { line: `Its space, **${name}**, still reads available on file.\n${resultLine({ spaceStillAvailable: { dealId: d.id } }, [{ job: "change_a_record", kind: "deal", ids: { targetId: d.id }, args: { op: "space_leased" } }])}`,
    next: { label: "Mark leased", say: `Mark the space ${d.title} signed for as leased` } };
}

/** OP space_leased (L126): the space a won deal signed for, marked as the win marks it (spaceGone.ts spaceTakenBySigning), on the day it closed. */
async function spaceLeased(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  if (!isWonStage(d.stage)) refuse(`**${d.title}** is not won: its space is marked when it is won (op close). Nothing was changed.`);
  const closed = d.closedAt ? new Date(d.closedAt as never).toISOString().slice(0, 10) : await todayFor(businessId);
  const lines = await (await import("../spaceGone")).spaceTakenBySigning(businessId, d, closed, ctx.reason);
  if (!lines.length) { const s0 = await wonSpaceSaid(businessId, d); refuse(`${s0?.line.split("\n")[0] ?? `**${d.title}** is on no listing of the market on file.`} Nothing was changed.`); }
  return appliedOn(businessId, before, d, [], lines);
}

async function setStage(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  const stage = String(patch.stage);
  if (dealEnded(d)) refuse(`**${d.title}** is ${stageLabel(d.kind, d.stage).toLowerCase()}: reopen it first (op close, outcome reopen). Nothing was changed.`);
  // deal-open-ok: the stage asked for, refused when it is an ending (only op close ends a deal)
  if (isEndedStage(stage) || stage === "closed") refuse(`A deal is won, lost or ended by op close, with its rules. Nothing was changed.`);
  if (stagesOf(d.kind).indexOf(stage) < 0) refuse(`${stageSaid(d.kind, stage)} is not a stage ${DEAL_KIND_PHRASE[d.kind as DealKind]} has; its stages are ${stagesOf(d.kind).map((x) => stageSaid(d.kind, x)).join(", ")}. Nothing was changed.`);
  await writeDeal(businessId, d, { stage }, "set_stage", { undo: "his", domain: true, said: ctx.reason });
  await trackFollowsStage(businessId, d.id, ctx.reason);
  return appliedOn(businessId, before, d, ["stage"]);
}

// ── Its own list of steps (needs, tours, LOI, terms agreed ...) ──────────────────

/** Every step key any kind's list has (dealStages.ts): the op's typed choice; each deal takes only its own list's. */
const STEP_KEYS = Array.from(new Set(DEAL_KINDS.flatMap((k) => trackOf(k)?.steps.map((x) => x.key) ?? []))) as [string, ...string[]];
const TRACK_FORM = {
  step: z.enum(STEP_KEYS).optional().describe("A step on this deal's own list, by its key (tenant lease: needs, survey, tours, loi, terms_agreed, lease_drafted, redlines, signed, delivery, closed; purchase: offer, contract, due_diligence, close_of_escrow; listing: listing_agreement, package, marketing, offers, loi, lease_or_contract, signed; management: onboarding, active)."),
  reason: z.string().trim().min(1).optional().describe("One line: the event that moved it (needed with step)."),
  by: z.enum(["owner", "claude"]).optional().describe("owner when he asked for this move; claude when the event moved it."),
  status: z.string().trim().min(1).optional().describe("His status for the deal, VERBATIM; kept with a step or alone."),
};

export type TrackMove =
  | { ok: true; title: string; from: string | null; to: string; next: string | null; same: boolean; place: string; pipeline?: { from: string; to: string } }
  | { ok: false; words: string };

/**
 * A DEAL MOVED ON ITS OWN LIST (the old set_deal_stage and the deal page's move, one behaviour): the step on its kind's list,
 * with the reason kept on its history (every move); a closed or lost deal does not move until it is reopened (a closed one only to the
 * step closed means). The deal's stage follows the step (stageOfStep), so the two never disagree. Typed result for both doors.
 */
export async function moveTrack(businessId: number, d: DealRec, stepKey: string, reason: string, by: StageMove["by"], said_: string): Promise<TrackMove> {
  const track = trackOf(d.kind);
  if (!track) return { ok: false, words: `**${d.title}** is ${DEAL_KIND_PHRASE[d.kind as DealKind] ?? "a deal"}, which has no list of steps. Nothing was moved.` };
  const step = stepOn(d.kind, stepKey);
  if (!step) return { ok: false, words: `"${said(stepKey)}" is not a step of ${DEAL_KIND_PHRASE[d.kind as DealKind] ?? "this deal"}: its steps are ${track.steps.map((x) => x.label).join(", ")}. Nothing was moved.` };
  if (isWonStage(d.stage) && step.key !== STEP_OF_STAGE[track.name].won) return { ok: false, words: `**${d.title}** is closed, won, and a closed deal's step does not move. Reopen it first (op close, outcome reopen). Nothing was moved.` };
  if (d.stage === "lost") return { ok: false, words: `**${d.title}** is marked lost, and a lost deal's step does not move. Reopen it first (op close, outcome reopen). Nothing was moved.` };
  const why = oneLine(reason);
  if (!why) return { ok: false, words: `No step was moved on **${d.title}**: no reason was passed (one line, the event that moved it).` };
  // The list as it stands with the deal's stage (seeded from it on the first move).
  const stored = trackWithStage(d.kind, d.stageTrack ?? null, d.stage).track;
  const labelOf = (k: string | null) => (k ? track.steps.find((x) => x.key === k)?.label ?? k : null);
  const at = track.steps.findIndex((x) => x.key === step.key);
  const next = track.steps[at + 1]?.label ?? null;
  const place = `${at + 1} of ${track.steps.length}`;
  if (stored.stage === step.key) return { ok: true, title: d.title, from: labelOf(stored.stage), to: step.label, next, same: true, place };
  await trackWrite(businessId, d, withMove(stored, { stage: step.key, at: new Date().toISOString(), reason: why, by }), "track", said_);
  // The stage at the top follows the step, forward or back.
  const means = stageOfStep(d.kind, d.stage, step.key, stagesOf(d.kind));
  if (means) {
    const now = await dealRec(businessId, d.id);
    if (now) await writeDeal(businessId, now, { stage: means }, "track", { undo: "his", domain: true, said: said_ });
  }
  return { ok: true, title: d.title, from: labelOf(stored.stage), to: step.label, next, same: false, place, ...(means ? { pipeline: { from: d.stage, to: means } } : {}) };
}

/** What a move said: where it is now, what it was, the stage when it moved, what is next. Pure. */
function moveSaid(m: Extract<TrackMove, { ok: true }>, reason: string): string {
  if (m.same) return `**${m.title}** is already at **${m.to}**. Nothing changed.${m.next ? ` Next is ${m.next}.` : ""}`;
  return `**${m.title}** is at **${m.to}** (${m.place}) now${m.from ? `, was ${m.from}` : ""}.${m.pipeline ? ` Its stage is now ${stageSaid("", m.pipeline.to)}, was ${stageSaid("", m.pipeline.from)}.` : ""} ${m.next ? `Next is ${m.next}.` : "That is the last step on its list."} Reason kept: ${oneLine(reason)}`;
}

async function moveOnTrack(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  const lines: string[] = [];
  // His status words are kept on the deal as he said them, with a step or alone.
  if (typeof patch.status === "string" && patch.status.trim()) {
    const words = patch.status.replace(/\s+/g, " ").trim(); // parse-only: whitespace folded, never cut
    await trackWrite(businessId, d, { ...readTrack(d.stageTrack), status: { said: words, at: new Date().toISOString() } }, "track", ctx.reason);
    lines.push(`**${d.title}** status kept: ${words}.`);
  }
  if (patch.step == null) {
    if (!lines.length) refuse("No step and no status were given. Nothing was changed.");
    return appliedOn(businessId, before, d, [], lines);
  }
  const fresh = (await dealRec(businessId, d.id)) ?? d;
  const m = await moveTrack(businessId, fresh, String(patch.step), String(patch.reason ?? ""), patch.by === "owner" ? "owner" : "claude", ctx.reason);
  if (!m.ok) refuse(m.words);
  lines.push(moveSaid(m as Extract<TrackMove, { ok: true }>, String(patch.reason ?? "")));
  return appliedOn(businessId, before, d, (m as { pipeline?: unknown }).pipeline ? ["stage"] : [], lines);
}

/**
 * THE DEAL PAGE'S MOVE (router.ts setTrackStage), the same behaviour as op track: by his hand, in one change set, so "undo"
 * puts it back. The step as the page names it (its key, or its label on this deal's list).
 */
export async function trackOnItsDoor(businessId: number, dealId: number, stage: string, reason: string): Promise<TrackMove> {
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  const d = await dealRec(businessId, dealId);
  if (!d || !dealInBook(d)) return { ok: false, words: d ? "This deal is archived. Bring it back first." : "That deal is gone." };
  const step = stepOn(d.kind, stage);
  return inChangeSet(businessId, changeKeyFor(null), () => moveTrack(businessId, d, step?.key ?? stage, reason, "owner", reason));
}

// ── Its kind ─────────────────────────────────────────────────────────────────────

/** The client's role follows the kind: each person in the old kind's client role takes the new kind's (one row per person and role). */
async function clientRoleFollows(businessId: number, dealId: number, from: DealKind, to: DealKind, said_: string): Promise<string[]> {
  const a = CLIENT_ROLE[from], b = CLIENT_ROLE[to];
  if (a === b) return [];
  const people = await partiesOf(businessId, [dealId]);
  const out: string[] = [];
  for (const p of people.filter((x) => x.role === a)) {
    const twin = people.find((x) => x.contactId === p.contactId && x.role === b);
    const w = twin ? await DEAL_PARTY_STORE.remove(businessId, p.id, { said: said_, op: "set_kind" })
      : await DEAL_PARTY_STORE.update(businessId, p.id, { role: b }, { op: "set_kind", said: said_ });
    if (!w.ok) refuse(w.refused);
    out.push(`${p.name ?? "Its client"} stays on it as the ${b}, where they were the ${a}.`);
  }
  return out;
}

async function kindCheck(businessId: number, row: RecordRow | null, patch: Patch): Promise<string | null> {
  const d = await recOf(businessId, row);
  const to = String(patch.kind) as DealKind;
  if (d.kind === to) return `**${d.title}** is already ${DEAL_KIND_PHRASE[to]}. Nothing was changed.`;
  const held = await signingHolds(businessId, d, "Its kind is not changed");
  if (held) return held;
  const a = CLIENT_ROLE[d.kind as DealKind], b = CLIENT_ROLE[to];
  if (a !== b) {
    const people = await partiesOf(businessId, [d.id]);
    // Everyone in each role, named together: no one of several is picked (the desk 11-02).
    const clients = people.filter((p) => p.role === a);
    const holders = people.filter((p) => p.role === b && !clients.some((c) => c.contactId === p.contactId));
    const names = (ps: typeof people) => ps.map((p) => p.name).filter((n): n is string => !!n).join(" and ");
    if (clients.length && holders.length) return `${names(holders) || "Someone"} ${holders.length === 1 ? "is" : "are"} on **${d.title}** as the ${b} already, and ${names(clients) || "its client"}, its ${a} now, would be the ${b} too. Nothing was changed.`;
  }
  if (patch.stage != null && stagesOf(to).indexOf(String(patch.stage)) < 0) return `${said(patch.stage)} is not a stage ${DEAL_KIND_PHRASE[to]} has; its stages are ${stagesOf(to).map(said).join(", ")}.`;
  return null;
}

async function setKind(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const why = await kindCheck(businessId, row, patch);
  if (why) refuse(why);
  const before = await dealRow(businessId, d.id, d.kind);
  const to = String(patch.kind) as DealKind;
  // The stage it keeps when the new kind has it; else the one he gave; else the new kind's first.
  const stage = patch.stage != null ? String(patch.stage) : stageNow(to, d.stage);
  // A lease listing and a sale listing on one building and suite are one listing: the others on it change with it.
  const siblings = isListingKind(d.kind) && isListingKind(to) ? (await dealsOnListing(businessId, d)).filter((x) => x.id !== d.id) : [];
  const also: string[] = [];
  await writeDeal(businessId, d, { kind: to, stage }, "set_kind", { undo: "his", domain: true, kind: to, said: ctx.reason });
  also.push(...(await clientRoleFollows(businessId, d.id, d.kind as DealKind, to, ctx.reason)));
  for (const x of siblings) {
    const s = stageNow(to, x.stage);
    await writeDeal(businessId, x, { kind: to, stage: s }, "set_kind", { undo: "his", domain: true, kind: to, said: ctx.reason });
    await clientRoleFollows(businessId, x.id, x.kind as DealKind, to, ctx.reason);
    also.push(`**${x.title}**, on the same listing, is ${DEAL_KIND_PHRASE[to]} too.`);
  }
  if (stage !== d.stage) also.push(`${stageSaid(d.kind, d.stage)} is no stage of ${DEAL_KIND_PHRASE[to]}, so it is at ${stageSaid(to, stage)} now.`);
  const rounds = (await roundsOf(businessId, d.id)).length;
  if (rounds) also.push(`Its ${rounds} round${rounds === 1 ? "" : "s"} stay as recorded.`);
  const left = await termsLeftBehind(businessId, d.id, to);
  if (left.length) also.push(`${left.join(", ")} ${left.length === 1 ? "stays" : "stay"} on the rounds already recorded and ${left.length === 1 ? "is" : "are"} not carried into new rounds.`);
  also.unshift(`It is ${DEAL_KIND_PHRASE[to]} now, with us on the ${DEFAULT_SIDE[to]} side.`);
  const both = await bothSidesNote(businessId, d.id);
  if (both) also.unshift(both);
  return appliedOn(businessId, before, { ...d, kind: to }, ["kind", "stage"], also);
}

/** The terms of a deal's latest round that are no term of the new kind: they stay on the rounds, never carried on. */
async function termsLeftBehind(businessId: number, dealId: number, to: DealKind): Promise<string[]> {
  const rounds = await roundsOf(businessId, dealId);
  const last = rounds[rounds.length - 1];
  if (!last) return [];
  const fits = new Set<string>((PURCHASE_KINDS as readonly string[]).indexOf(to) >= 0 ? PURCHASE_TERMS : LEASE_TERMS);
  const f = rowOfProjection(TERMS_ROUND, last).fields;
  return TERM_KEYS.filter((k) => !fits.has(k) && termFields(k).some((x) => f[x] != null)).map((k) => TERM_LABELS[k]);
}

export async function kindHeldNote(businessId: number, row: RecordRow, _op: string, patch: Patch): Promise<string | null> {
  const d = await dealRec(businessId, row.id);
  if (!d) return null;
  const to = String(patch.kind) as DealKind;
  const out: string[] = [`Us on the ${DEFAULT_SIDE[to]} side.`];
  if (isListingKind(d.kind) && isListingKind(to)) {
    const others = (await dealsOnListing(businessId, d)).filter((x) => x.id !== d.id);
    if (others.length) out.push(`The other deal${others.length === 1 ? "" : "s"} on this listing change${others.length === 1 ? "s" : ""} with it: ${others.map((x) => x.title).join("; ")}.`);
  }
  const a = CLIENT_ROLE[d.kind as DealKind], b = CLIENT_ROLE[to];
  const client = a !== b ? (await partiesOf(businessId, [d.id])).filter((p) => p.role === a) : [];
  if (client.length) out.push(`${client.map((p) => p.name ?? "its client").join(" and ")} would be the ${b}.`);
  const left = await termsLeftBehind(businessId, d.id, to);
  if (left.length) out.push(`${left.join(", ")} ${left.length === 1 ? "stays" : "stay"} on the rounds already recorded and ${left.length === 1 ? "is" : "are"} not carried into new rounds.`);
  return out.join(" ");
}

// ── Off the book and back ────────────────────────────────────────────────────────

/** His yes to put a listing of his own on his site (website item 1): only one his site may show (sitePages.ts notForSite), stamped. */
async function showOnSite(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const { notForSite, spaceUrlFor, siteListings } = await import("../sitePages");
  const why = notForSite(d);
  if (why) refuse(`**${d.title}** cannot go on your website: ${why}. Nothing was changed.`);
  if (d.onSiteAt && (patch.showRent == null || Boolean(patch.showRent) === !!d.showRentOnSite)) refuse(`**${d.title}** is on your website already. Nothing was changed.`);
  const before = await dealRow(businessId, d.id, d.kind);
  const { loginColumn } = await import("../../../_core/loginScope");
  await writeDeal(businessId, d, {}, "show_on_site", { undo: "his", domain: true, columns: { onSiteAt: d.onSiteAt ?? new Date(), onSiteBy: d.onSiteBy ?? loginColumn(), ...(patch.showRent != null ? { showRentOnSite: Boolean(patch.showRent) } : {}) }, said: ctx.reason });
  // Its page as the site serves it now: a listing with no building on file has no page (the site lists a space by its address).
  const { ENV } = await import("../../../_core/env");
  const [on] = await siteListings(businessId, d.id);
  const url = on ? await spaceUrlFor((ENV.appUrl || "").replace(/\/+$/, ""), businessId, on) : null; // parse-only: trailing slashes on a URL
  // JUST LISTED (website item 2): the first time it goes on his site, its one post is drafted and held for his yes, once his yes to
  // show it is on file (the post's page names the deal).
  const first = !d.onSiteAt;
  const shown = await appliedOn(businessId, before, d, ["onSiteAt"], [url ? `It is on your website now: ${url}${d.showRentOnSite || patch.showRent ? " (with its asking rent)" : " (Contact for rate)"}.` : "Your yes is kept, but it has no building address on file, so no page shows it yet. Give its address and its page appears."]);
  return first ? { ...shown, afterCommit: async () => (await import("../listingPosts")).postForEvent(businessId, d.id, "just_listed", ctx.reason) } : shown;
}

/** His switch for a listing's asking on its page of his site (website item 1). */
async function siteRent(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  if (!d.onSiteAt) refuse(`**${d.title}** is not on your website. Put it there first (op show_on_site). Nothing was changed.`);
  const on = Boolean(patch.showRent);
  if (on === !!d.showRentOnSite) refuse(`The asking rent on **${d.title}**'s page is ${on ? "shown" : "hidden"} already. Nothing was changed.`);
  const before = await dealRow(businessId, d.id, d.kind);
  await writeDeal(businessId, d, {}, "site_rent", { undo: "his", domain: true, columns: { showRentOnSite: on }, said: ctx.reason });
  return appliedOn(businessId, before, d, ["showRentOnSite"], [on ? "Its page shows the asking rent now." : "Its page says Contact for rate now."]);
}

/** A listing taken off his site at once (website item 1): the stamp cleared, its page answers that it is no longer available. */
async function takeOffSite(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await recOf(businessId, row);
  if (!d.onSiteAt) refuse(`**${d.title}** is not on your website. Nothing was changed.`);
  const before = await dealRow(businessId, d.id, d.kind);
  const t0 = new Date();
  await writeDeal(businessId, d, {}, "take_off_site", { undo: "his", domain: true, columns: { onSiteAt: null, onSiteBy: null }, said: ctx.reason });
  const off = await appliedOn(businessId, before, d, ["onSiteAt"], ["It is off your website now; its page says it is no longer available."]);
  // Its held "just listed" posts are withdrawn once this is on file, and said (listingPosts.ts withdrawnLine).
  return { ...off, afterCommit: async () => (await import("../listingPosts")).withdrawnLine(businessId, d.id, t0) };
}

async function archive(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  const people = (await partiesOf(businessId, [d.id])).length;
  const rounds = (await roundsOf(businessId, d.id)).length;
  // Its closing day is kept when it had one; else the day it left the book.
  // ARCHIVED IS ITS OWN MARK, NEVER AN OUTCOME (L29): the moment it left the book; its stage and outcome stay as they are.
  await writeDeal(businessId, d, {}, "archive", { undo: "his", domain: true, columns: { archivedAt: new Date() }, said: ctx.reason });
  // A listing deal leaving the book: what waits for its companies is withdrawn, and a signing it was gives the space back.
  const also: string[] = [];
  if (isListingKind(d.kind)) {
    if (isWonStage(d.stage)) also.push(...(await signingFellThrough(businessId, { ...d, outcome: "withdrawn" }, ctx.reason)));
    also.push(await offerRepliesWithdrawn(businessId, d));
  }
  return appliedOn(businessId, before, d, ["outcome"], [`Nothing is deleted; it can come back with its ${rounds} round${rounds === 1 ? "" : "s"} and ${people} ${people === 1 ? "person" : "people"} (op restore).`, ...also.filter(Boolean)]);
}

async function restore(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await recOf(businessId, row);
  if (dealInBook(d)) refuse(`**${d.title}** is in the book already. Nothing was changed.`);
  const before = await dealRow(businessId, d.id, d.kind);
  const outcome = isWonStage(d.stage) ? "won" : isLostStage(d.stage) || d.stage === "ended" ? "lost" : null;
  const also: string[] = [];
  await writeDeal(businessId, d, { outcome }, "restore", { undo: "his", domain: true, columns: { archivedAt: null, closedAt: dealEnded(d) ? d.closedAt : null, ...(d.deletedAt ? { deletedAt: null } : {}) }, said: ctx.reason });
  // A signing brought back with nothing signed over it since takes the space again, as his "signed" did.
  if (isWonStage(d.stage) && isListingKind(d.kind)) {
    const now = await dealRec(businessId, d.id);
    const over = now ? await signingOver(businessId, now) : null;
    if (now && over) {
      await writeDeal(businessId, now, { stage: "lost", outcome: "lost" }, "follows", { undo: "his", domain: true, said: ctx.reason });
      also.push(`While it was archived the space was signed with **${over.title}**, so it is back as lost.`);
    } else if (now) {
      const took = await signingTakes(businessId, now, ctx.reason);
      await tieSigning(businessId, now, took.own, took.lost, ctx.reason);
      also.push("It is back as signed: the space is taken again.", ...took.lines, ...(await signedEffects(businessId, now, took.lost, ctx.reason)));
    }
  }
  // Back in play on a listing that was signed meanwhile: it is lost to that signing.
  if (!dealEnded(d)) {
    const over = await signingOver(businessId, { ...d, outcome: null, deletedAt: null });
    if (over) {
      const now = await dealRec(businessId, d.id);
      if (now) await writeDeal(businessId, now, { stage: "lost", outcome: "lost" }, "follows", { undo: "his", domain: true, columns: { closedAt: new Date() }, said: ctx.reason });
      also.push(`The space was signed with **${over.title}** meanwhile, so it is back as lost.`);
    }
  }
  return appliedOn(businessId, before, d, ["outcome"], [`Back in the book at ${stageSaid(d.kind, d.stage)}.`, ...also]);
}

// ── Two deals made one ───────────────────────────────────────────────────────────

const MERGE_FORM = {
  into: z.number().int().positive().describe("The deal that stays, by #id: this one's rounds, people, building and closing move to it; this one is archived."),
  sameCompany: z.boolean().optional().describe("true only when he says two deals on one listing with different companies are one company."),
};

async function merge(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const drop = await inBook(businessId, row);
  const keepId = Number(patch.into);
  if (keepId === drop.id) refuse("Those are the same deal. Nothing to merge.");
  const keep = await dealRec(businessId, keepId);
  if (!keep || !dealInBook(keep)) refuse(`There is no deal #${keepId} in the book. Nothing was merged.`);
  const k = keep as DealRec;
  const before = await dealRow(businessId, drop.id, drop.kind);
  // Two companies' deals on one listing are each company's own: never merged unless he says they are one company.
  let leave: string | null = null;
  if (isListingKind(k.kind) && k.kind === drop.kind && k.propertyId != null && k.propertyId === drop.propertyId) {
    const other = LISTING_ROLES[k.kind].other;
    const people = await partiesOf(businessId, [k.id, drop.id]);
    const x = people.filter((p) => p.dealId === k.id && p.role === other), y = people.filter((p) => p.dealId === drop.id && p.role === other);
    if (x.length && y.length && !x.some((p) => y.some((q) => q.contactId === p.contactId))) {
      if (patch.sameCompany !== true) refuse(`**${k.title}** is the deal with ${x.map((p) => p.name).join(", ")} and **${drop.title}** the deal with ${y.map((p) => p.name).join(", ")}, on one building. Each company's rounds stay on its own deal, so nothing was merged. If one of them is dead, mark it lost.`);
      leave = other;
    }
    if (!x.length !== !y.length) {
      const own = await listingOwnDeal(businessId, await dealsOnListing(businessId, k));
      if (own && (own.id === k.id || own.id === drop.id)) refuse(`One of them is the listing itself and the other a company's own deal on it. Nothing was merged.`);
    }
  }
  for (const d of [k, drop]) {
    const over = await signingOver(businessId, d);
    if (over) refuse(`**${d.title}** is on a listing signed with **${over.title}**, which stands over it: it is not merged while that signing stands.`);
  }
  // The rounds, renumbered after the kept deal's, every one of them (withdrawn ones too).
  const top = await topVersion(businessId, k.id);
  const rounds = await roundsOf(businessId, drop.id, true);
  for (const r of rounds) {
    const w = await TERMS_STORE.update(businessId, r.id, { dealId: k.id, version: top + Number(r.facts.version) }, { domain: true, op: "merge", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
  }
  // The people: each moves unless the kept deal has them in that role already (then they stay on the archived one).
  const people = await partiesOf(businessId, [k.id, drop.id]);
  let moved = 0;
  for (const p of people.filter((q) => q.dealId === drop.id && q.role !== leave)) {
    if (people.some((q) => q.dealId === k.id && q.contactId === p.contactId && q.role === p.role)) continue;
    const w = await DEAL_PARTY_STORE.update(businessId, p.id, { dealId: k.id }, { domain: true, op: "merge", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
    moved++;
  }
  // The facts the kept deal has none of, from the other.
  const keepP = (await storeOfKind(k.kind).get(businessId, k.id))!;
  const dropP = (await storeOfKind(drop.kind).get(businessId, drop.id))!;
  const fill: Record<string, unknown> = {};
  const keepC = contractOfKind(k.kind), dropC = contractOfKind(drop.kind);
  for (const [name, def] of Object.entries(keepC.fields)) {
    if (["kind", "title", "stage", "outcome"].indexOf(def.fact) >= 0 || !dropC.fields[name]) continue;
    const mine = (keepP.facts[def.fact] as Record<string, unknown> | null | undefined), theirs = (dropP.facts[def.fact] as Record<string, unknown> | null | undefined);
    if (mine != null || theirs == null) continue;
    if (def.part) { fill[name] = theirs[def.part] ?? null; continue; }
    fill[name] = theirs;
  }
  for (const k2 of Object.keys(fill)) if (fill[k2] == null) delete fill[k2];
  if (Object.keys(fill).length) await writeDeal(businessId, k, fill, "merge", { undo: "his", domain: true, said: ctx.reason });
  // His notes on the archived deal are kept on the deal that stays, beside its own.
  if (drop.notes?.trim()) {
    const notes = [k.notes?.trim(), drop.notes.trim()].filter(Boolean).join("\n");
    // A fact of the kept deal's contract (another deal's notes), or its bookkeeping (a listing keeps notes beside its facts).
    const kept = (await dealRec(businessId, k.id))!;
    if (keepC.fields.notes) await writeDeal(businessId, kept, { notes }, "merge", { undo: "his", domain: true, said: ctx.reason });
    else await writeDeal(businessId, kept, {}, "merge", { undo: "his", domain: true, columns: { notes }, said: ctx.reason });
  }
  // Its closing moves when the kept deal has no open closing of its own.
  const keepOpen = (await closingsOf(businessId, k.id)).some((c) => c.endedOn == null);
  let closingLeft = false;
  for (const c of await closingsOf(businessId, drop.id)) {
    if (c.endedOn == null && keepOpen) { closingLeft = true; continue; }
    const w = await CLOSING_STORE.update(businessId, c.id, { dealId: k.id, dealTitle: k.title }, { domain: true, op: "merge", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
  }
  await writeDeal(businessId, drop, {}, "merge", { undo: "his", domain: true, columns: { archivedAt: new Date() }, said: ctx.reason });
  // What waits for the listing's companies was written on the deals before the merge.
  const replies = isListingKind(k.kind) ? await offerRepliesWithdrawn(businessId, k) : "";
  const note = [
    `Merged into **${k.title}**: ${rounds.length} round${rounds.length === 1 ? "" : "s"} and ${moved} ${moved === 1 ? "person" : "people"} moved${Object.keys(fill).length ? `, with ${Object.keys(fill).map((f) => keepC.fieldLabel(f)).join(", ")}` : ""}. **${drop.title}** is archived, not deleted.`,
    ...(k.stage === "lost" ? [`**${k.title}** is marked lost, and stays lost with these rounds on it.`] : []),
    ...(closingLeft ? [`**${k.title}** has an open closing of its own, so **${drop.title}**'s stays where it is.`] : []),
    ...(replies ? [replies] : []),
  ];
  return appliedOn(businessId, before, drop, ["outcome"], note);
}

// ── Off-market, and both sides ───────────────────────────────────────────────────

async function markOffMarket(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  if (d.offMarketOn) refuse(`**${d.title}** is off-market already, since ${d.offMarketOn}. Nothing was changed.`);
  const day = await todayFor(businessId);
  const all = await dealsOnListing(businessId, d);
  for (const x of all) if (!x.offMarketOn) await writeDeal(businessId, x, { offMarketOn: day }, "off_market", { undo: "his", domain: true, said: ctx.reason });
  // Every document already made on them asks for the acknowledgment too.
  const docs = await (await db()).select({ id: deliverables.id, offMarket: deliverables.offMarket }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), inList(deliverables.dealId, all.map((x) => x.id))));
  let flagged = 0;
  for (const doc of docs) {
    if (doc.offMarket === true) continue;
    await updateDeliverable(businessId, doc.id, { offMarket: true }, { op: "off_market", said: ctx.reason });
    flagged++;
  }
  return appliedOn(businessId, before, d, ["offMarketOn"], [
    all.length > 1 ? `With all ${all.length} deals on its listing.` : "",
    `Every document link on it asks the reader to acknowledge confidentiality by typing their name${flagged ? `; ${flagged} document${flagged === 1 ? "" : "s"} already made carry the gate now` : ""}.`,
    "This is a recorded acknowledgment, not a signed NDA.",
  ].filter(Boolean));
}

async function recordConsent(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = await inBook(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  const side = (d.side ?? DEFAULT_SIDE[d.kind as DealKind]) as DealSide;
  const opposite = OPPOSITE_SIDE[side];
  if (dealEnded(d) || d.propertyId == null || !opposite) refuse(`**${d.title}** does not put you on both sides of a building. Nothing was changed.`);
  const other = await withTrack(businessId, (await (await db()).select().from(deals).where(and(eq(deals.businessId, businessId), eq(deals.propertyId, d.propertyId!))))
    .find((x) => x.id !== d.id && dealOpen(x) && (x.side ?? DEFAULT_SIDE[x.kind as DealKind]) === opposite));
  if (!other) refuse(`**${d.title}** does not put you on both sides of a building. Nothing was changed.`);
  const o = other as DealRec;
  const on = d.consentedOn ?? o.consentedOn;
  if (on) refuse(`Consent is already recorded (${on}) on **${d.consentedOn ? d.title : o.title}**. Nothing was changed.`);
  const day = await todayFor(businessId);
  await writeDeal(businessId, d, { consentedOn: day }, "consent", { undo: "his", domain: true, said: ctx.reason });
  await writeDeal(businessId, o, { consentedOn: day }, "consent", { undo: "his", domain: true, said: ctx.reason });
  return appliedOn(businessId, before, d, ["consentedOn"], [`Recorded on **${d.title}** and **${o.title}**: both parties consented to the firm on both sides.`]);
}

// ── Correcting its facts ─────────────────────────────────────────────────────────

async function correct(businessId: number, row: RecordRow | null, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const patch = rawPatch;
  // A period he said ("next June": 2027-06) is its first day with its precision (L148), never a day he did not give.
  periodOnPatch(patch, "clientNeedsBy");
  const d = await recOf(businessId, row);
  const before = await dealRow(businessId, d.id, d.kind);
  // A signing holds the deal's building and suite (its size alone may be corrected).
  if ((patch.propertyId !== undefined && patch.propertyId !== d.propertyId) || (patch.suite !== undefined && patch.suite !== d.suite)) {
    const held = await signingHolds(businessId, d, "Its building is not changed");
    if (held) refuse(held);
  }
  // A listing's asking is the listing's: a signed one keeps the asking it was signed under.
  const asking = ASKING_FIELDS.filter((f) => patch[f] !== undefined);
  if (asking.length && isListingKind(d.kind) && isWonStage(d.stage)) refuse(`**${d.title}** is closed, signed, so its asking was not changed. Nothing was changed.`);
  // A name he gives it himself no longer follows its address (stageTrack.titleFrom taken off).
  const t = readTrack(d.stageTrack);
  const ownName = typeof patch.title === "string" && !!t.titleFrom;
  const { titleFrom: _from, ...untitled } = t;
  // Through the one writeDeal (item 2.8 section 10), keeping no column to undo, as before.
  await writeDeal(businessId, d, patch, patch.title != null && Object.keys(patch).length === 1 ? "rename" : "update", { undo: "none", domain: false, said: ctx.reason, ...(ownName ? { columns: { stageTrack: untitled } } : {}) });
  const also: string[] = [];
  // PUT ON ITS LISTING AFTER IT OPENED (L129, the owner 10-23: the client was opened, then put on a listing's suite, and its LOI had no one to
  // address): the listing's own broker goes on the deal as the other side's broker, as an open on the listing puts them (marketBrokerOn).
  if (typeof patch.marketListingId === "number" && patch.marketListingId !== d.marketListingId && (d.kind === "tenant_rep" || d.kind === "buyer_rep")) {
    const m = await MARKET_LISTING_STORE.get(businessId, patch.marketListingId);
    if (m) also.push(...(await marketBrokerOn(businessId, d.id, m, ctx.reason)));
  }
  // WHAT THE CLIENT NEEDS, SAID WITH ITS RISK IN THIS REPLY (Flow 11, 10-23; dealClientNeeds.ts, the one rule): the day or the cap he
  // stated, written above by the deal's store, compared in SQL with the space's available day and the round on the table.
  const capPassed = patch.clientIncreaseCap != null || patch.clientIncreaseCapValue != null;
  if (patch.clientNeedsBy != null || capPassed) {
    const lines = await (await import("./dealClientNeeds")).clientNeedsLines(businessId, d.id, { needsBy: patch.clientNeedsBy != null, increaseCap: capPassed });
    if (lines.length) also.push(`Kept on the deal, typed: ${lines.join(" ")}`);
  }
  // A new name: its closings carry it too.
  if (typeof patch.title === "string" && patch.title !== d.title) {
    for (const c of await closingsOf(businessId, d.id)) {
      if (c.dealTitle === patch.title) continue;
      const cw = await CLOSING_STORE.update(businessId, c.id, { dealTitle: patch.title }, { domain: true, op: "rename", said: ctx.reason });
      if (!cw.ok) refuse(cw.refused);
    }
    // The closing's row on his list (its task) follows the name too, its time kept: a rename is no news about the closing.
    const tasks = await tasksByIds(businessId, (await closingsOf(businessId, d.id)).map((c) => c.taskId));
    for (const t of tasks) {
      await writeTask(businessId, t.id, { title: `Closing: ${patch.title}`.slice(0, 512), ...dealValues({ id: d.id, title: patch.title }) }, { op: "rename", ...(t.updatedAt ? { columns: { updatedAt: t.updatedAt } } : {}) });
    }
  }
  // ONE LISTING, ONE ASKING (the old start_deal's changeAsking): the asking he gives is written on every deal on the listing
  // not signed, each through its own store (a lost one too: reopened, it must not bring an old figure back). It is no round.
  if (asking.length && isListingKind(d.kind)) {
    const ask = Object.fromEntries(asking.map((f) => [f, patch[f]]));
    const others = (await dealsOnListing(businessId, d)).filter((x) => x.id !== d.id && !isWonStage(x.stage));
    for (const x of others) {
      const rec = await dealRec(businessId, x.id);
      if (rec) await writeDeal(businessId, rec, ask, "update", { undo: "none", domain: false, said: ctx.reason });
    }
    if (others.length) also.push(`The asking is the same on the ${others.length === 1 ? "other deal" : `${others.length} other deals`} on this listing: ${others.map((x) => `**${x.title}**`).join("; ")}.`);
    const company = (await partiesOf(businessId, [d.id])).filter((p) => p.role === LISTING_ROLES[d.kind as keyof typeof LISTING_ROLES].other);
    if (company.length) also.push(`No round was recorded on the deal with ${company.map((p) => p.name ?? "the company").join(" and ")}: if it is your counter to them, say it as a counter.`);
  }
  // What waits for the listing's companies names the deal as it was.
  if (isListingKind(d.kind)) also.push(await offerRepliesWithdrawn(businessId, d));
  // A new building can put the firm on both sides of it.
  if (patch.propertyId !== undefined && patch.propertyId !== d.propertyId) {
    const both = await bothSidesNote(businessId, d.id);
    if (both) also.unshift(both);
  }
  // Its letters made before this change are out of date (L153), said so on their cards.
  if (Object.keys(patch).length) await (await import("../loiWork")).markLettersOutOfDate(businessId, d.id, ctx.reason ?? "");
  return appliedOn(businessId, before, d, Object.keys(patch), also.filter(Boolean));
}

// ── The deal's door ops ──────────────────────────────────────────────────────────

/**
 * THE OPEN OF A TENANT REP, BUYER REP OR MANAGEMENT DEAL, AS THE open_deal TOOL TAKES IT (toolgen, 11-04; CODE-MAP [deal] understand, its old
 * path): no op of change_record's any more, so no free-string op reaches it. The tool's facts are made from this form (roundTools.ts
 * OPEN_DEAL_FACTS) and the tool opens the deal by openDeal itself (dealFromTool).
 */
export const OPEN_DEAL_SPEC: OpSpec = {
  effect: "internal", creates: true, contract: DEAL.name, form: OPEN_DEAL_FORM, notOnCard: ["stated", "inferred"],
  describe: "open a tenant rep, buyer rep or management deal for a client; stated names every building fact or size he said",
  run: (biz, _row, patch, ctx) => openDeal(biz, patch, ctx, false),
};

export const DEAL_OPS: Record<string, OpSpec> = {
  open_listing: {
    effect: "internal", creates: true, contract: LISTING.name, form: OPEN_LISTING_FORM, notOnCard: ["stated", "inferred"],
    describe: "open a listing (lease or sale) on a building; with companyId, a company's own deal on that listing; stated names every fact he said (one not named is not kept, and is asked back)",
    example: { say: "we're listing 518 Brindle Court suite B for lease at 2.10 NNN", patch: { kind: "listing_lease", title: "518 Brindle Court Suite B", address: "518 Brindle Court", suite: "Suite B", askingValue: 2.1, askingUnit: "per_sf_month", askingBasis: "nnn", asking: "2.10 NNN", stated: ["address", "suite", "asking"] } },
    run: (biz, _row, patch, ctx) => openDeal(biz, patch, ctx, true),
  },
  update: {
    effect: "internal", correction: true, describe: "correct its facts as he states them: name, suite, space size, building #id, asking, days, specs, source, notes",
    example: { say: "the Wimble deal is 3,600 square feet", patch: { spaceSf: 3600 } },
    run: correct,
  },
  // A STAGE, A KIND, A MERGE AND A CORRECTED TERM ARE HIS OWN BOOK (the owner's policy, 10-23): made at once on his word, said
  // with what changed, whether or not a client, a round or a paper is on the deal; nothing of them reaches anyone.
  set_stage: {
    effect: "internal", describe: "move it along its kind's one list of stages while in play (tenant rep: prospect, touring, offer, negotiating, terms_agreed, closing; a listing and a company's deal on it: prospect, marketing, offer, negotiating, terms_agreed, closing; purchase: prospect, offer_drafted, negotiating, under_contract, closing; management: prospect, active); won, lost and ended only by op close. A round, an agreement, a closing started or a signing moves it by itself", fields: ["stage"],
    example: { say: "move Bayfront to touring", patch: { stage: "touring" } },
    run: setStage,
  },
  track: {
    effect: "internal", describe: "move it on its own list of steps (needs, survey, tours, LOI, terms agreed, lease drafted ...) with a one-line reason, its stage following; or keep his status words for it", form: TRACK_FORM,
    example: { say: "we toured three buildings with Acme today", patch: { step: "tours", reason: "toured three buildings", by: "claude" } },
    run: moveOnTrack,
  },
  history_page: {
    effect: "internal", describe: "write its negotiation up as a page, private until he publishes it (nothing is sent): term by term, the timeline, each letter, where it ended, what to carry into the lease", form: HISTORY_PAGE_FORM,
    example: { say: "write up the Wiegman negotiation as a page", patch: { carry: ["landlord to repaint before move-in"] } },
    run: historyPageOp,
  },
  close: {
    effect: "internal", describe: "mark it won (signed; leaseStartsOn the day the lease starts, when he says one), lost, or reopen it; a win marks its space leased and flags the other open deals on it; a signing on a listing marks the other companies' deals on it lost, closes its vacancy, puts the tenant on the building and holds a \"no longer available\" message to each other company for his yes; reason = why, in his words", form: CLOSE_FORM,
    example: { say: "we lost the Alvarado sale", patch: { outcome: "lost" } },
    run: closeDeal,
  },
  space_leased: {
    effect: "internal", describe: "mark the space a won deal signed for as leased (its listing, its shortlists, the other open deals on it flagged), as the win does: for a deal won before its space was marked", fields: [],
    example: { say: "mark the space Halcyon signed for as leased", patch: {} },
    run: spaceLeased,
  },
  set_kind: {
    effect: "internal", describe: "say what kind of deal it is; its side and its client's role follow", fields: ["kind", "stage"],
    form: { kind: z.enum(DEAL_KINDS).describe("The deal's kind.") },
    check: kindCheck,
    example: { say: "Marshall is a tenant rep deal, not a listing", patch: { kind: "tenant_rep" } },
    run: setKind,
  },
  // HIS LISTINGS ON HIS SITE (the owner, 10-24, website item 1): one by one on his yes; the asking shown only on his switch.
  show_on_site: {
    effect: "outside", describe: "put this listing of his own on his website (a public page with its facts as stored; the asking shows only when showRent is true, else Contact for rate); on his yes only. It leaves the site by itself when won, lost, archived, off market or its space gone",
    form: { showRent: z.boolean().optional().describe("true only when he says to show the asking rent on its page.") },
    example: { say: "put 1450 Harrow Road suite 5 on my website", patch: {} },
    run: showOnSite,
  },
  site_rent: {
    effect: "outside", describe: "show (showRent true) or hide (false) the asking rent on this listing's page of his website; hidden it says Contact for rate",
    form: { showRent: z.boolean().describe("true to show the asking rent on its page, false to hide it.") },
    example: { say: "show the rent on the Harrow Road listing page", patch: { showRent: true } },
    run: siteRent,
  },
  take_off_site: {
    effect: "internal", describe: "take this listing off his website at once (its page answers that it is no longer available); it can go back on his yes",
    example: { say: "take Harrow Road off my website" },
    run: takeOffSite,
  },
  archive: {
    effect: "internal", soft: true, describe: "take it off the book, kept whole (never deleted)",
    example: { say: "archive the Oyster Point deal" },
    run: archive,
  },
  restore: {
    effect: "internal", soft: true, describe: "bring an archived deal back into the book",
    example: { say: "bring back the Oyster Point deal" },
    run: restore,
  },
  merge: {
    effect: "internal", describe: "fold this deal into another (patch.into, the one that stays): rounds, people, building facts and closing move; this one is archived", form: MERGE_FORM,
    example: { say: "#88 is a duplicate of #41", patch: { into: 41 } },
    run: merge,
  },
  off_market: {
    effect: "internal", describe: "mark it off-market, with every deal on its listing: every document link asks for a typed acknowledgment",
    example: { say: "the Bayfront listing is off market" },
    run: markOffMarket,
  },
  consent: {
    effect: "internal", describe: "record that both sides consented in writing to the firm on both sides of the building (both deals)",
    example: { say: "both sides signed the dual agency consent on Bayfront" },
    run: recordConsent,
  },
};

// ── A round of terms ─────────────────────────────────────────────────────────────


/** The round's own facts and every term's fields: what a new round takes beside its deal. */
const TERM_FIELDS = TERM_KEYS.flatMap((k) => termFields(k));

/** A stored or given value, typed, for the equal test: none is null; a day is its YYYY-MM-DD; a figure (numeric, mode number) its number. */
const typedOf = (v: unknown): string | number | boolean | null =>
  v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" || typeof v === "boolean" ? v : String(v);

/**
 * THE ROUND THIS TURN ALREADY SAVED WITH THESE TERMS (2.8b): each round on the deal saved in this chat turn, compared on every term
 * column and whose round it is; the first equal one, or null. A round differing in any column is not the same round.
 */
async function roundOfThisTurn(businessId: number, dealId: number, turn: string, built: Record<string, unknown>): Promise<{ id: number; version: number } | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select().from(dealTerms).where(and(eq(dealTerms.businessId, businessId), eq(dealTerms.dealId, dealId), eq(dealTerms.askedInTurn, turn)));
  const fields = [...TERM_FIELDS, "authoredBy"];
  for (const r of rows as unknown as Array<Record<string, unknown> & { id: number; version: number }>) {
    if (fields.every((f) => typedOf(r[f]) === typedOf(built[f]))) return { id: r.id, version: r.version };
  }
  return null;
}
const ROUND_FORM = {
  status: z.enum(["draft", "sent", "countered"]).optional().describe("draft (default), sent or countered."),
  drop: z.array(z.enum(TERM_KEYS)).min(1).optional().describe("Terms taken off the table on this round (not carried from the round before)."),
  ourCommission: z.string().trim().min(1).optional().describe("His OWN commission or split on the deal, as he said it (\"6%, 50/50 with the listing broker\"): kept privately on the deal, never a term of the offer, in no letter. A commission the other side pays as part of the offer is the commissions term instead."),
  companyId: z.number().int().positive().optional().describe("On a listing: the company whose round this is, by contact #id: it goes on that company's own deal on the listing, whichever of the listing's deals dealId names."),
  then: z.enum(["letter", "signed", "addendum"]).optional().describe("What he asked for next with these terms: letter (draft the letter on them), signed (they signed at them: the deal closes won), addendum (an addendum to the signed lease)."),
};
/** The round ops' working fields that are no term of the round: never shown as a field changed. */
const ROUND_WORKING = ["companyId", "then"];

/** On a listing, the deal a company's round goes on: that company's own deal among the listing's (null when none is theirs). */
async function companyDealOn(businessId: number, d: DealRec, companyId: number): Promise<DealRec | null> {
  if (!isListingKind(d.kind)) return null;
  const on = await dealsOnListing(businessId, d);
  const role = LISTING_ROLES[d.kind].other;
  const theirs = (await partiesOf(businessId, on.map((x) => x.id))).find((p) => p.contactId === companyId && p.role === role);
  return theirs ? on.find((x) => x.id === theirs.dealId) ?? null : null;
}

/**
 * HIS OWN COMMISSION, KEPT PRIVATE ON THE DEAL (the old record_terms ourCommission): one row per deal through its own contract's
 * store (ourCommission.ts), his words as he said them, on the version read. It is no round, no term, in no letter.
 */
async function keepOurCommission(businessId: number, deal: DealRec, words: string, said_: string): Promise<string> {
  const found = await OUR_COMMISSION_STORE.find(businessId, { dealId: [deal.id] });
  if (!Array.isArray(found)) refuse(`Your commission on ${deal.title} could not be read just now; nothing was kept. ${(found as { refused: string }).refused}`);
  const p = (found as Projection[])[0];
  if (p && p.facts.said === words) return `Your commission on **${deal.title}** is already kept as ${words}.`;
  const at = new Date().toISOString();
  const w = p
    ? await OUR_COMMISSION_STORE.update(businessId, p.id, { said: words, at }, { expectVersion: Number(p.bookkeeping.version), op: "said", said: said_ })
    : await OUR_COMMISSION_STORE.create(businessId, { dealId: deal.id, said: words, at }, { op: "said", said: said_ });
  if (!w.ok) refuse(w.refused);
  return `**Kept privately on ${deal.title}**: your commission, ${words}. It is not a term of the offer: it goes in no letter, packet or lease check.`;
}

/**
 * A TERM OF A LEASE LETTER ON A PURCHASE, OR THE OTHER WAY, STOPS ONLY ITSELF (bug 11-02 b, the owner: "one refused or empty field never
 * stops a draft; the draft goes ahead with what saved and lists what didn't"; it refused the whole round, and with it the letter asked
 * for). The terms of the other kind, each taken off the call (`off`), and the line naming them; the rest is recorded. By the deal's
 * stored kind and the round's own term lists (termsRound.ts LEASE_TERMS, PURCHASE_TERMS); no word read. Pure.
 */
function kindFitRefusal(kind: string, keys: string[]): { off: TermKey[]; said: string } | null {
  const purchase = (PURCHASE_KINDS as readonly string[]).indexOf(kind) >= 0;
  const fits = new Set<string>(purchase ? PURCHASE_TERMS : LEASE_TERMS);
  const off = Array.from(new Set(keys.filter((k) => !fits.has(k)))) as TermKey[];
  return off.length ? { off, said: `Not recorded: ${off.map((k) => TERM_LABELS[k]).join(", ")} ${off.length === 1 ? "is" : "are"} no term of ${purchase ? "a purchase" : "a lease"}.` } : null;
}

/** The call with the terms of the other kind taken off: their fields, and their names in drop. Changes `patch`. */
function withoutTerms(patch: Patch, off: TermKey[]): void {
  for (const k of off) for (const f of termFields(k)) delete patch[f];
  if (Array.isArray(patch.drop)) patch.drop = (patch.drop as string[]).filter((k) => off.indexOf(k as TermKey) < 0);
}

/** The terms a patch gives, by term key: each whose words or figure came. */
const termsGiven = (patch: Patch): TermKey[] => TERM_KEYS.filter((k) => termFields(k).some((f) => patch[f] !== undefined));

/**
 * A NEW ROUND (op propose, op settle): checked on the deal; the terms not said carried from the round before (a term whose
 * words changed with no figure given loses the old figure), the ones dropped left off; the round before superseded unless it
 * is the agreed one and this one is not; every agreed round superseded by a new agreed one; the deal moved on to negotiating.
 */
async function newRound(businessId: number, rawPatch: Patch, ctx: ApplyCtx, settle: boolean, atDoor = true, moves = true): Promise<Applied> {
  // ONE TRANSACTION, ONE SAVE AT A TIME PER DEAL AND TURN (2.8b, IMPACT-2.8b): two saves sent in one answer run at once, so the read of
  // what this turn saved and the write are one transaction, behind a lock on the deal and the turn that ends with it.
  if (!currentTransaction()) return inOneTransaction(businessId, () => newRound(businessId, rawPatch, ctx, settle, atDoor, moves));
  const turn = currentTurnId();
  if (turn) {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    await db.execute(sql`select pg_advisory_xact_lock(${Number(rawPatch.dealId)}::int, hashtext(${turn}))`);
  }
  const dealId = Number(rawPatch.dealId);
  // WHOSE ROUND IT IS, AS HE SAID IT (Rule 4, the desk's ruling 10-30: a round with no side said is not taken as ours): an offer or a
  // counter is recorded only with its side, us or them; an agreement has none to say.
  if (!settle && rawPatch.authoredBy !== "us" && rawPatch.authoredBy !== "them") refuse("Whose round this is is not on file: pass authoredBy, us for his client's offer or a listing's own terms, them for the other side's. Nothing was recorded.");
  const d = await dealRec(businessId, dealId);
  if (!d || !dealInBook(d)) refuse(`There is no deal #${dealId} in the book. Nothing was recorded.`);
  let deal = d as DealRec;
  const lead: string[] = [];
  // A COMPANY'S ROUND ON A LISTING GOES ON ITS OWN DEAL (the old record_terms' company check): never on the listing's own
  // deal or another company's; one with no deal of its own on the listing gets one opened first.
  if (rawPatch.companyId != null) {
    const companyId = Number(rawPatch.companyId);
    if (!isListingKind(deal.kind)) refuse("A company's round by its #id is a listing's: on this deal, give the round with dealId alone. Nothing was recorded.");
    let theirs = await companyDealOn(businessId, deal, companyId);
    const who = await rowOf<typeof customers.$inferSelect>(CONTACT, businessId, companyId);
    if (!who) refuse(`There is no contact #${companyId} on file, so nothing was recorded.`);
    // THEIR DEAL ON THE LISTING IS OPENED IN THE SAME CALL (#94, the 10-22 bridge F2/04: two of four offers were turned back with "has
    // no deal of their own on this listing" and saved only on a second call): the company by its #id, on this listing's building
    // and suite, as op open_listing with companyId opens it, in this change set; then the round goes on it.
    if (!theirs) {
      await openDeal(businessId, { kind: deal.kind, title: `${deal.title}, ${who!.name}`.slice(0, 240), ...(deal.propertyId != null ? { propertyId: deal.propertyId } : {}), ...(deal.suite ? { suite: deal.suite } : {}), companyId, stated: [] }, ctx, true);
      theirs = await companyDealOn(businessId, deal, companyId);
      if (!theirs) refuse(`${who!.name}'s own deal on this listing could not be opened, so nothing was recorded.`);
      lead.push(`${who!.name}'s own deal on this listing is opened: **${theirs!.title}**.`);
    }
    if (theirs!.id !== deal.id) { lead.push(`This is ${who!.name}'s round, so it is on their own deal **${theirs!.title}**.`); deal = theirs!; }
  }
  const roundDealId = deal.id;
  // His own commission is private: kept on the deal, and no round is written for it. The same words passed as the
  // commissions term too are his, not the offer's.
  const ours = typeof rawPatch.ourCommission === "string" ? rawPatch.ourCommission.trim() : "";
  const patch: Patch = { ...rawPatch };
  if (ours) {
    lead.push(await keepOurCommission(businessId, deal, ours, ctx.reason));
    if (typeof patch.commissions === "string" && patch.commissions.trim() === ours) for (const f of termFields("commissions" as TermKey)) delete patch[f];
  }
  const fit = kindFitRefusal(deal.kind, [...termsGiven(patch), ...((Array.isArray(patch.drop) ? patch.drop : []) as string[])]);
  if (fit) withoutTerms(patch, fit.off);
  const keys = termsGiven(patch);
  const drop = (Array.isArray(patch.drop) ? patch.drop : []) as TermKey[];
  if (!keys.length && !drop.length) {
    if (ours) {
      const row = { id: 0, label: deal.title, fields: { dealId: roundDealId } };
      return { before: row, after: row, changed: [], said: [...lead, ...(fit ? [fit.said] : [])].join(" ") };
    }
    // Nothing of this kind was given: nothing is recorded, and the letter he asked for is still drafted on the terms on file.
    refuse(`${fit ? `${fit.said} ` : ""}No terms were given. Nothing was recorded.${rawPatch.then === "letter" ? `\n${resultLine({ asked: dealPaper(deal.kind).name }, [{ job: "fill_letter", ids: { dealId: deal.id } }])}` : ""}`);
  }
  if (isListingKind(deal.kind)) {
    const bound = termsBoundTo(LISTING, Object.fromEntries(keys.map((k) => [k, "given"])));
    if (bound) refuse(`On a listing, ${bound.map((b) => TERM_LABELS[b.term as TermKey] ?? b.term).join(", ")} ${bound.length === 1 ? "is" : "are"} the listing's own ${Array.from(new Set(bound.flatMap((b) => b.fields))).map((f) => LISTING.fieldLabel(f)).join(", ")}, kept on the listing (op update on the deal), not in a round. Nothing was recorded.`);
    const over = await signingOver(businessId, deal);
    if (over) refuse(`**${deal.title}** is on a listing signed with **${over.title}**, which stands over it: no round is recorded on it. Nothing was recorded.`);
  }
  /**
   * NEW TERMS ON A DEAL MARKED LOST MEAN IT IS ALIVE AGAIN (the old record_terms and settle_terms, Bugs 182 and 243): said
   * in his own words at this door (change_record), a figure that is not what the deal already says, or terms agreed, reopen
   * it as a step of its own, said first; the same figures again, or a term only dropped, reopen nothing and write nothing.
   */
  if (deal.stage === "lost") {
    const was = await endedWhy(businessId, deal, await zoneFor(businessId));
    const when = `${was.on ? ` on ${was.on}` : ""}${was.why ? ` (${was.why})` : ""}`;
    const rounds = await roundsOf(businessId, roundDealId);
    const standingNow = rounds.length ? rowOfProjection(TERMS_ROUND, rounds[rounds.length - 1]).fields : {};
    const news = keys.filter((k) => termSaid(standingNow, k) !== termSaid(patch, k));
    if (!atDoor || (!news.length && !settle)) refuse(`**${deal.title}** is marked lost${when}. Nothing was changed: ${!atDoor ? "terms from a letter or a file do not reopen it" : keys.length ? "that is what it already says" : "a term is not dropped on a lost deal"}. His new terms, or op close with outcome reopen, carry it on.`);
    const stages = stagesOf(deal.kind);
    const to = stages.indexOf("negotiating") >= 0 ? "negotiating" : stages.indexOf("active") >= 0 ? "active" : stages[0];
    await writeDeal(businessId, deal, { stage: to, outcome: null }, "close", { undo: "his", domain: true, columns: { closedAt: null }, said: ctx.reason });
    lead.push(`**${deal.title}** had been marked lost${when}. It is open again, at ${stageSaid(deal.kind, to)}, and this round is on it.`);
    deal = (await dealRec(businessId, roundDealId)) ?? deal;
  }
  if (isWonStage(deal.stage) && !settle && patch.authoredBy === "them") refuse(`**${deal.title}** is closed, signed: a change to what was agreed is a round of ours. Nothing was recorded.`);
  const rounds = await roundsOf(businessId, roundDealId);
  const last = rounds[rounds.length - 1] ?? null;
  // Carried: every term field of the round before not given now, unless dropped or its words came without a figure.
  const carried: Record<string, unknown> = {};
  if (last) {
    const flat = rowOfProjection(TERMS_ROUND, last).fields;
    for (const k of TERM_KEYS) {
      if (drop.indexOf(k) >= 0) continue;
      const fields = termFields(k);
      if (keys.indexOf(k) >= 0) continue;
      for (const f of fields) if (flat[f] != null) carried[f] = flat[f];
    }
  }
  const given: Record<string, unknown> = {};
  for (const f of TERM_FIELDS) if (patch[f] !== undefined) given[f] = patch[f];
  // EACH FIGURE IN ITS OWN TERM'S UNIT (the desk's rulings 11-02; termsRound.ts unitForTerm): a deposit's "months" is months of rent; a
  // unit its term does not take keeps the term's words and leaves its figure off, named back. One figure never stops the round.
  const unitOff: string[] = [];
  for (const k of TERM_KEYS) {
    const u = given[`${k}Unit`];
    if (u == null) continue;
    const kept = unitForTerm(k, String(u));
    if (kept) { given[`${k}Unit`] = kept; continue; }
    for (const f of [`${k}Value`, `${k}Unit`, `${k}Basis`, `${k}Count`]) delete given[f];
    unitOff.push(TERM_LABELS[k]);
  }
  // A RENT'S BASIS NOT SAID AGAIN STANDS (the test lane's T-6, 10-20: "$1.95 NNN", then "we settled at $1.85" kept no basis and
  // the letter printed no NNN): a new figure in the same unit with no basis given keeps the basis the round before typed, and
  // that is said. A basis given, a figure in another unit, or none typed before, carries nothing.
  const basisCarried: string[] = [];
  if (last) {
    const flat = rowOfProjection(TERMS_ROUND, last).fields;
    for (const k of BASIS_TERMS) {
      const b = `${k}Basis`, u = `${k}Unit`;
      if (given[`${k}Value`] === undefined || given[b] !== undefined || flat[b] == null || flat[u] == null || given[u] !== flat[u]) continue;
      given[b] = flat[b];
      basisCarried.push(`${TERM_LABELS[k]}: ${LEASE_BASIS_WORDS[flat[b] as LeaseBasis] ?? String(flat[b])}, as round ${String(last.facts.version ?? "")} had it`);
    }
  }
  // AN OFFER ON A LISTING CARRIES THE LISTING'S BASIS (RC1, L77: Northgate's $4.00 counter on a Modified Gross listing kept no basis): a
  // base rent with no basis given, and none carried from a round before, takes the basis the listing on the market it is on states, by
  // the deal's #id, and that is said. A basis he gives stands.
  const basisFromListing: string[] = [];
  if (deal.marketListingId != null && given.baseRateValue !== undefined && given.baseRateBasis === undefined) {
    const l = await MARKET_LISTING_STORE.get(businessId, deal.marketListingId);
    const read = l?.facts.leaseBasis as ReadBasis | null | undefined;
    const basis = read ? LEASE_BASIS_OF_READ[read] : undefined;
    if (basis) {
      given.baseRateBasis = basis;
      basisFromListing.push(`${TERM_LABELS.baseRate}: ${LEASE_BASIS_WORDS[basis] ?? basis}, as the listing at ${String(l!.facts.address ?? "")}${l!.facts.space ? ` ${String(l!.facts.space)}` : ""} states it`);
    }
  }
  // AN OFFER ON HIS OWN LISTING CARRIES ITS ASKING'S BASIS (RC1, widened to rounds: Bellhaven's $2.40 on 88 Kestrel, asking $2.60 NNN, kept
  // no basis): a company's deal on his listing, with no basis given and none carried, takes the basis the listing's own deal asks, by
  // that deal's #id, and that is said. A basis he gives stands.
  if (isListingKind(deal.kind) && given.baseRateValue !== undefined && given.baseRateBasis === undefined) {
    const own = await listingOwnDeal(businessId, await dealsOnListing(businessId, deal));
    const basis = own && own.id !== deal.id ? (own.askingBasis as LeaseBasis | null | undefined) : undefined;
    if (basis) {
      given.baseRateBasis = basis;
      basisFromListing.push(`${TERM_LABELS.baseRate}: ${LEASE_BASIS_WORDS[basis] ?? basis}, as your listing ${own!.title} asks it`);
    }
  }
  const authoredBy = settle ? "us" : String(patch.authoredBy);
  const amendment = !settle && authoredBy === "us" && (last?.facts.status === "accepted" || last?.facts.status === "amendment" || (isWonStage(deal.stage) && deal.outcome === "won"));
  // A FIRST OFFER IS NO COUNTER (R1 round 3 item 7, the owner 11-04): ours, with no round of the other side's on file, is said sent, never
  // "countered", by the typed authors of the rounds on file.
  const theirsOnFile = rounds.some((r) => r.facts.authoredBy === "them");
  const asked = String(patch.status ?? "draft");
  const status = settle ? "accepted" : amendment ? "amendment" : asked === "countered" && authoredBy !== "them" && !theirsOnFile ? "sent" : asked;
  // The round before is overtaken, unless it is the agreed one and this one is no agreement.
  const overtakes = last && last.facts.status !== "superseded" && !(last.facts.status === "accepted" && status !== "accepted") && status !== "amendment";
  // THE SAME TERMS SAVED AGAIN IN THE SAME TURN WRITE NO NEW ROUND (2.8b; chat 175): the round as it would be written, the terms
  // carried included, against each round this turn already saved on the deal, typed column against typed column.
  if (turn) {
    const same = await roundOfThisTurn(businessId, roundDealId, turn, { ...carried, ...given, authoredBy });
    if (same) {
      const kept = await TERMS_STORE.get(businessId, same.id);
      const row = kept ? roundRowOf(kept) : EMPTY(`Round ${same.version}`);
      return { before: row, after: row, changed: [], note: `Already saved as round ${same.version} on **${deal.title}** in this message, with the same terms. No new round was written.` };
    }
  }
  const version = (await topVersion(businessId, roundDealId)) + 1;
  const w = await TERMS_STORE.create(businessId, {
    ...carried, ...given, dealId: roundDealId, version, status, authoredBy, ...(turn ? { askedInTurn: turn } : {}),
    ...(patch.note != null ? { note: patch.note } : {}),
    // The day both sides accepted: his, when he gives it; else, on an agreement, the day it is recorded (D10).
    ...(patch.acceptedOn != null ? { acceptedOn: patch.acceptedOn } : status === "accepted" ? { acceptedOn: await todayFor(businessId) } : {}),
    ...(overtakes ? { overtookStatus: last!.facts.status } : {}),
  }, { said: ctx.reason, op: settle ? "settle" : "record" });
  if (!w.ok) refuse(w.refused);
  // Its letters made before this round are out of date (L153), said so on their cards.
  await (await import("../loiWork")).markLettersOutOfDate(businessId, roundDealId, ctx.reason ?? "");
  if (!w.ok) throw new Error("unreachable");
  // EACH TERM READ BACK FROM THE ROUND AS STORED (the owner's rule 5, 10-20): the round's row read again by its #id, every part
  // given compared with the part on file; a term not on file as given is said by name, never "recorded" for the round alone.
  const storedRound = await TERMS_STORE.get(businessId, w.id);
  const readBack = storedRound ? readBackSaid(termsReadBack(given, rowOfProjection(TERMS_ROUND, storedRound).fields))
    : `Round ${version} could not be read back just now, so which terms are on file is not checked.`;
  if (overtakes) {
    const s = await TERMS_STORE.update(businessId, last!.id, { status: "superseded" }, { domain: true, op: "supersede", said: ctx.reason });
    if (!s.ok) refuse(s.refused);
  }
  if (status === "accepted") {
    for (const r of rounds.filter((r) => r.facts.status === "accepted" && r.id !== last?.id)) {
      const s = await TERMS_STORE.update(businessId, r.id, { status: "superseded" }, { domain: true, op: "supersede", said: ctx.reason });
      if (!s.ok) refuse(s.refused);
    }
  }
  // What moved since the round before, kept as the round's own lines (dealTerms.ts noteRoundMoved), in this change set.
  await (await import("../dealTerms")).noteRoundMoved(businessId, w.id, roundDealId, deal.kind, drop);
  // THE ROUND MOVES THE ONE STAGE (L29, shared/dealStage.ts stageAfter): our offer drafted and not sent, an offer or counter on the
  // table, or the terms agreed; forward only, never on a deal over. An amendment moves nothing.
  const also: string[] = [];
  // A DRAFT ROUND NEVER MOVES THE STAGE (R1 round 3 item 7, the owner 11-04); our first round out, with none of theirs on file, is the
  // offer ("our_draft" maps to the offer stage, stageAfter); a round after theirs is negotiating.
  const event: DealEvent | null = status === "accepted" ? "agreed" : status === "draft" ? null : authoredBy !== "them" && !theirsOnFile ? "our_draft" : "round";
  const moved = moves && event && status !== "amendment" ? stageAfter(deal.kind, deal.stage, event) : null;
  if (moved) {
    await writeDeal(businessId, deal, { stage: moved }, "follows", { undo: "his", domain: true, said: ctx.reason });
    also.push(`**${deal.title}** is at ${stageLabel(deal.kind, moved).toLowerCase()} now.`);
  }
  await trackFollowsStage(businessId, deal.id, ctx.reason);
  // Terms agreed: on a list that has the step, the deal is at it (forward only), as the old settle_terms moved it.
  if (status === "accepted" && !dealEnded(deal)) {
    const fresh = await dealRec(businessId, deal.id);
    const list = trackOf(deal.kind);
    if (fresh && list && list.steps.some((x) => x.key === "terms_agreed")) {
      const t = trackWithStage(fresh.kind, fresh.stageTrack ?? null, fresh.stage).track;
      const idx = (k: string | null) => (k ? list.steps.findIndex((x) => x.key === k) : -1);
      if (idx(t.stage) < idx("terms_agreed")) {
        await trackWrite(businessId, fresh, withMove(t, { stage: "terms_agreed", at: new Date().toISOString(), reason: "the terms were agreed", by: "deal" }), "follows", ctx.reason);
        also.push("On its list it is at Terms agreed.");
      }
    }
  }
  const after = roundRowOf(w.after);
  // By party (Flow 11, 10-23; vocabularies.ts roundWhose): "The tenant's round (your side)" on a tenant rep deal is the client's counter.
  const party = ((x: string) => x.charAt(0).toUpperCase() + x.slice(1))(roundWhose(deal.kind, authoredBy));
  const what = settle ? "Recorded as agreed" : amendment ? "Added to the agreed terms" : `${party} round${authoredBy === "them" ? "" : " (your side)"}`;
  const replies = isListingKind(deal.kind) ? await offerRepliesWithdrawn(businessId, deal) : "";
  // WHAT HE ASKED FOR NEXT WITH THESE TERMS (the old record_terms and settle_terms `then`): signed closes the deal won by its
  // own op close, in this same change; a letter or an addendum is the paper's own tool, offered as a button and named for Claude.
  const thenLines: string[] = [];
  let next: Applied["next"];
  if (rawPatch.then === "signed") {
    const now = (await dealRec(businessId, deal.id))!;
    if (dealEnded(now)) thenLines.push(`**${now.title}** is ${isWonStage(now.stage) ? "closed, won" : "marked lost"} already, so it was not closed again.`);
    else thenLines.push((await closeDeal(businessId, await dealRow(businessId, now.id, now.kind), { outcome: "won" }, ctx)).note ?? "");
  } else if (rawPatch.then === "letter" || rawPatch.then === "addendum") {
    const paper = rawPatch.then === "letter" ? dealPaper(deal.kind).name : "addendum";
    next = { label: `Draft the ${paper}?`, say: `Draft the ${paper} for ${deal.title} on these terms` };
    thenLines.push(resultLine({ asked: paper }, [rawPatch.then === "addendum" ? { job: "fill_document", ids: { dealId: deal.id }, args: { document: "addendum" } } : { job: "fill_letter", ids: { dealId: deal.id } }]));
  }
  return {
    before: EMPTY(after.label), after, 
    changed: keys.map((k) => ({ field: k, before: last ? String(rowOfProjection(TERMS_ROUND, last).fields[k] ?? "") : "", after: String(after.fields[k] ?? "") })),
    note: [...lead, `${what}: round ${version} on **${deal.title}**.`, ...(readBack ? [readBack] : []), ...(fit ? [fit.said] : []), ...(unitOff.length ? [`Kept as words, its figure not kept (its unit is no unit of that term): ${unitOff.join(", ")}.`] : []), ...(basisCarried.length ? [`Basis kept from the round before (not said again): ${basisCarried.join("; ")}.`] : []), ...(basisFromListing.length ? [`The basis was not said, so it is the listing's: ${basisFromListing.join("; ")}. Say if their offer is on another basis.`] : []), ...(drop.length ? [`Off the table: ${drop.map((k) => TERM_LABELS[k]).join(", ")}.`] : []), ...also, replies, ...thenLines].filter(Boolean).join(" "),
    ...(next ? { next } : {}),
  };
}

/** The latest round of the round's deal; refused when the round given is not it. */
async function latestOf(businessId: number, row: RecordRow | null, what: string): Promise<{ round: Projection; rounds: Projection[]; deal: DealRec }> {
  if (!row) refuse("Which round? Nothing was changed.");
  const dealId = Number(row!.fields.dealId);
  const deal = await dealRec(businessId, dealId);
  if (!deal) refuse("That round's deal is not on file. Nothing was changed.");
  const rounds = await roundsOf(businessId, dealId);
  const last = rounds[rounds.length - 1];
  if (!last || last.id !== row!.id) refuse(`Only the latest round on **${deal!.title}** is ${what}${last ? ` (round ${String(last.facts.version)}, #${last.id})` : ""}. Nothing was changed.`);
  return { round: last, rounds, deal: deal! };
}

/**
 * THE CARD OF A ROUND THAT WAS UNDONE SAYS SO (the old undo_round's markRoundCardsUndone): the chat keeps every card as sent;
 * the cards of the change that recorded this round (its change set's lines, by the Undo each card names) are marked undone
 * in place, their terms kept, with no button. Nothing is deleted. How many were marked; a failed read or write is said.
 */
async function markRoundCardsUndone(businessId: number, roundId: number): Promise<string> {
  try {
    const d = await db();
    const [line] = await d.select({ key: recordChanges.idempotencyKey }).from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, TERMS_ROUND.changeKind), eq(recordChanges.recordId, roundId), inArray(recordChanges.op, ["record", "settle"])))
      .orderBy(desc(recordChanges.id)).limit(1);
    if (!line?.key) return "";
    // THE CARD READS THE ROUND AS IT STANDS AFTER THE CHANGE (fix round 4, item 6): its status from the round's own record, typed.
    const now = await TERMS_STORE.get(businessId, roundId);
    const stored = (now as { facts?: Record<string, unknown> } | null)?.facts?.status;
    if (typeof stored !== "string") throw new Error(`round #${roundId} could not be read after the change`);
    const status = stored;
    const label = status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " "); // parse-only: a stored enum value said
    const ids = (await d.select({ id: recordChanges.id }).from(recordChanges).where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.idempotencyKey, line.key)))).map((r) => r.id);
    for (const id of ids) {
      // A card names its change by its typed id (DiffCard.changeId); a card from before that, by its Undo's sentence.
      const prompt = `undo change #${id}`;
      const rows = await d.select({ id: chatMessages.id, metadata: chatMessages.metadata }).from(chatMessages)
        .where(and(eq(chatMessages.businessId, businessId), or(
          sql`${chatMessages.metadata} @> ${JSON.stringify({ cards: [{ kind: "diff", changeId: id }] })}::jsonb`,
          sql`${chatMessages.metadata} @> ${JSON.stringify({ cards: [{ kind: "diff", actions: [{ prompt }] }] })}::jsonb`,
        )));
      for (const r of rows) {
        const meta = (r.metadata ?? {}) as { cards?: Array<Record<string, unknown>> };
        const cards = (meta.cards ?? []).map((c) => {
          const mine = c.kind === "diff" && (c.changeId === id || (Array.isArray(c.actions) && (c.actions as Array<{ prompt?: string }>).some((a) => a.prompt === prompt)));
          if (!mine) return c;
          const { approve: _a, ...rest } = c;
          return { ...rest, actions: [], status: { label, tone: "plain" }, note: `This round is ${label.toLowerCase()} now, kept in the deal's history. Nothing has been sent.` };
        });
        await d.update(chatMessages).set({ metadata: { ...meta, cards } } as never).where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.id, r.id)));
      }
    }
    return "";
  } catch (e) {
    console.error(`[round] biz=${businessId} round #${roundId}: its card could not be marked undone: ${(e as Error)?.message ?? String(e)}`);
    return "The earlier card for this round could not be marked as undone just now.";
  }
}

async function withdrawRound(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { round, rounds, deal } = await latestOf(businessId, row, "withdrawn");
  if (round.facts.status === "accepted" && patch.anyway !== true) refuse(`Round ${String(round.facts.version)} on **${deal.title}** is the agreed one: withdrawing it changes what was agreed, not just what was typed. Nothing was changed.`);
  const before = roundRowOf(round);
  const w = await TERMS_STORE.update(businessId, round.id, { status: "withdrawn" }, { domain: true, op: "withdraw", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  const also: string[] = [`Kept in the deal's history. The stage stays at ${said(deal.stage)}.`];
  // The round it overtook goes back to what it was.
  const prior = rounds.filter((r) => r.id !== round.id).pop();
  if (prior && prior.facts.status === "superseded") {
    const was = round.facts.overtookStatus;
    if (was) {
      const p = await TERMS_STORE.update(businessId, prior.id, { status: was }, { domain: true, op: "put_back", said: ctx.reason });
      if (!p.ok) refuse(p.refused);
      also.push(`Round ${String(prior.facts.version)} is back on the table as it was.`);
    } else also.push(`Round ${String(prior.facts.version)} stays marked overtaken: what it was before is not on file.`);
  }
  also.push(await markRoundCardsUndone(businessId, round.id));
  return { before, after: roundRowOf(w.ok ? w.after : round), changed: [{ field: "status", before: String(round.facts.status), after: "withdrawn" }], note: also.filter(Boolean).join(" ") };
}

async function setSide(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  if (!row) refuse("Which round? Nothing was changed.");
  if (row!.fields.authoredBy === patch.authoredBy) {
    const kind = (await dealRec(businessId, Number(row!.fields.dealId)))?.kind;
    refuse(`That round is already ${roundWhose(kind, String(patch.authoredBy))}${patch.authoredBy === "them" ? "" : " (your side)"}. Nothing was changed.`);
  }
  const w = await TERMS_STORE.update(businessId, row!.id, { authoredBy: patch.authoredBy }, { domain: true, op: "set_side", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  const after = roundRowOf((w as { after: Projection }).after);
  return { before: row!, after, changed: [{ field: "authoredBy", before: String(row!.fields.authoredBy), after: String(after.fields.authoredBy) }], note: "Same figures; only who said them changed." };
}

async function correctRound(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { round, deal } = await latestOf(businessId, row, "corrected in place");
  // A TERM'S WORDS CORRECTED WITH NO FIGURE GIVEN (rule 2): the figure on file is never taken off for him; it stays, and he
  // is asked for the figure of the new words (the inventory's S24: it was set to none in silence).
  const onFile = rowOfProjection(TERMS_ROUND, round).fields;
  const ask: string[] = [];
  for (const k of TERM_KEYS) {
    if (patch[k] === undefined) continue;
    const kept = termFields(k).filter((f) => f !== k && patch[f] === undefined && onFile[f] != null);
    if (kept.length) ask.push(TERMS_ROUND.fieldLabel(k));
  }
  // A term of the other kind stops only itself (kindFitRefusal); with none left, nothing is corrected.
  const fit = kindFitRefusal(deal.kind, termsGiven(patch));
  if (fit) withoutTerms(patch, fit.off);
  if (fit && !termsGiven(patch).length) refuse(`${fit.said} Nothing was corrected.`);
  const before = roundRowOf(round);
  const w = await TERMS_STORE.update(businessId, round.id, patch, { op: "correct", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  const after = roundRowOf((w as { after: Projection }).after);
  return {
    before, after, changed: Object.keys(patch).map((f) => ({ field: f, before: String(before.fields[f] ?? ""), after: String(after.fields[f] ?? "") })),
    ...(ask.length || fit ? { note: [fit?.said, ask.length ? `The figure on file for ${ask.join(", ")} stays as it was.\n${resultLine({ ask: { figureFor: ask } }, [{ job: "change_a_record", kind: "deal", args: { op: "update" } }])}` : ""].filter(Boolean).join(" ") } : {}),
  };
}

/**
 * WHAT A NEW ROUND TAKES: its contract's create form (rule 1: a fact added to the round is taken the day it is added), but what
 * the op sets itself, each with why. The ops add the one of these each takes from him (propose its status, settle its day).
 */
const ROUND_SETS_ITSELF: Record<string, string> = {
  version: "the next number on its deal", status: "draft unless he says sent or countered; accepted by settle",
  acceptedOn: "the day both sides accepted, by op settle", acceptedOnPrecision: "how exact that day was said, written with acceptedOn (0218)", overtookStatus: "kept by the round that overtook another, for its undo",
  askedInTurn: "the chat turn that saved it, set by the op (2.8b)",
};
const ROUND_NEW_FIELDS = Object.keys(TERMS_ROUND.createShape).filter((n) => !(n in ROUND_SETS_ITSELF));
/** A round's fields said short: each term by its key, and the parts of its figure by pattern. */
const TERMS_SAID = `each term as <term> (his words VERBATIM) with <term>Value, <term>Unit, <term>Basis (a rent), <term>Plain, <term>Count (how many: ${COUNT_TERMS.join(", ")}: "two 5-year options" is optionPeriodValue 5, optionPeriodUnit years, optionPeriodCount 2), or <term>On (a day) with <term>OnPrecision (how exact that day was said); the terms: ${TERM_KEYS.join(", ")}`;
/**
 * A NEW ROUND ON A DEAL, AS THE save_round TOOL TAKES IT (toolgen, 11-04; CODE-MAP [termsRound] understand, its old path): no op of
 * change_record's any more. save_round's patch is checked against this form and recorded by newRound (roundFromTool); a round from a
 * letter's or a redline's terms takes the same form (roundAtDoor).
 */
export const ROUND_PROPOSE_SPEC: OpSpec = {
    effect: "internal", creates: true, fields: [...ROUND_NEW_FIELDS, "status"], form: ROUND_FORM, notOnCard: ROUND_WORKING, fieldsSaid: `dealId, authoredBy, status, note, drop[], ourCommission, companyId, then; ${TERMS_SAID}`,
    describe: "record a new round on a deal (dealId): a counter, an ask or an offer, each term his words VERBATIM with its figure (a listing broker's new asking for the space, with no offer to his client, is the listing's asking: listing_check op record with rateAmount, never a round); terms not said carry from the round before; authoredBy us or them; on a listing companyId puts a company's round on its own deal; new terms on a deal marked lost reopen it; ourCommission keeps his own fee privately (no round); then letter, signed or addendum for what he asked next",
    example: { say: "they came back at 1.85 NNN, five years", patch: { dealId: 41, authoredBy: "them", baseRate: "1.85 NNN", baseRateValue: 1.85, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn", term: "five years", termValue: 5, termUnit: "years" } },
    run: (biz, _row, patch, ctx) => newRound(biz, patch, ctx, false),
};

export const ROUND_OPS: Record<string, OpSpec> = {
  settle: {
    // HIS WORDS ARE THE YES (D9, the owner's yes 10-21: "we settled at $1.85, five years, three months free" was held for a yes,
    // so no agreed round stood and the letter could not be drafted next). Recording what both sides agreed sends nothing: it is
    // written at once, as he said it.
    effect: "internal", creates: true, fields: [...ROUND_NEW_FIELDS, "acceptedOn"], notOnCard: ROUND_WORKING,
    form: { drop: ROUND_FORM.drop, ourCommission: ROUND_FORM.ourCommission, companyId: ROUND_FORM.companyId, then: ROUND_FORM.then },
    fieldsSaid: `dealId, authoredBy, acceptedOn, note, drop[], ourCommission, companyId, then; ${TERMS_SAID}`,
    describe: "record the terms both sides agreed on a deal (dealId): the agreed round, what the letter states",
    example: { say: "we agreed at 1.80 NNN, 5 years", patch: { dealId: 41, baseRate: "1.80 NNN", baseRateValue: 1.8, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn" } },
    run: (biz, _row, patch, ctx) => newRound(biz, patch, ctx, true),
  },
  from_file: {
    // The figures are Claude's reading of his file, not his word: shown with the file's own words, recorded on his yes.
    effect: "internal", valuesFrom: "file", creates: true, fields: [...ROUND_NEW_FIELDS, "status"], form: FROM_FILE_FORM, notOnCard: FROM_FILE_WORKING,
    fieldsSaid: `dealId, fromFile (the upload's #id), quotes{<term>: the file's words}, authoredBy (us or them, whose terms the file shows), review?, agreement?, found[{key,quote,changed}], added[{label,quote}], dropped[{label,quote}], status, note; ${TERMS_SAID}`,
    describe: "a round read from one of his uploads (an offer letter, their counter or redraft, their full agreement): each term with its figure and the file's own words; review true checks it against what was agreed (or our last letter); shown to him with the file's words and recorded as their round on his yes",
    confirmNote: "On your yes these terms are recorded as their round, as shown.",
    example: { say: "here's their counter on Wiegman, check it against what we agreed", patch: { dealId: 41, fromFile: 230, review: true, baseRate: "1.95 NNN", baseRateValue: 1.95, baseRateUnit: "usd_per_sf_month", baseRateBasis: "nnn", quotes: { baseRate: "Base Rent: $1.95 per square foot per month, NNN" }, found: [{ key: "baseRate", quote: "Base Rent: $1.95 per square foot per month, NNN", changed: true }] } },
    check: fromFileCheck,
    // The held card shows only the terms his yes writes, and names each left out (W1's onHold, 10-20).
    onHold: fromFileOnHold,
    run: (biz, _row, patch, ctx) => fromFileRun(biz, patch, ctx, (round, c) => newRound(biz, round, c, false)),
  },
  set_side: {
    effect: "internal", describe: "say which side a round came from", fields: ["authoredBy"],
    example: { say: "that was their round, not ours, on Wiegman", patch: { authoredBy: "them" } },
    run: setSide,
  },
  correct: {
    effect: "internal", describe: "correct a term recorded wrong on the latest round, in place (a new number from them is a new round, saved with save_round)", correction: true, fieldsSaid: `acceptedOn, note; ${TERMS_SAID}`,
    example: { say: "I typed Wiegman's rate wrong, their last number was one fifty eight", patch: { baseRate: "one fifty eight", baseRateValue: 1.58, baseRateUnit: "usd_per_sf_month" } },
    run: correctRound,
  },
  withdraw: {
    effect: "internal", describe: "withdraw the latest round on a deal (typed in error); kept in its history, the round it overtook back on the table",
    form: { anyway: z.boolean().optional().describe("true only on his word, to withdraw the agreed round.") },
    example: { say: "undo that last round on Wiegman" },
    run: withdrawRound,
  },
};

// ── Who is on a deal ─────────────────────────────────────────────────────────────

const PARTY_FORM = {
  contactId: z.number().int().positive().optional().describe("The contact on file, by #id; or person, for someone named here."),
  person: PERSON.optional().describe("Someone named here and not given by #id: matched to his contacts by their email or number, else by name (several or a different email or number are asked about), or made a new contact."),
  joint: z.boolean().optional().describe("true when he says this person holds the role together with the one on it (a couple buying)."),
  replace: z.boolean().optional().describe("true when he says this person takes the role from the one on it (that one is taken off, kept in his contacts)."),
};

/**
 * WHO A PERSON NAMED HERE IS (the old add_party's rule): the one matcher of every kind (server/personMatch.ts personOf): an
 * email or a number on file decides (personMatch.ts matchPerson, the one contact rule); a name alone is a question, never taken as
 * the one of that name without his word; nobody of that name is a new contact, made through the contact contract's create.
 */
const PARTY_AGAIN = { again: "op add again", idField: "contactId" };

async function addParty(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const dealId = inputId(patch.dealId, "dealId"), role = String(patch.role);
  const d = await dealRec(businessId, dealId);
  if (!d || !dealInBook(d)) refuse(`There is no deal #${dealId} in the book. Nobody was put on it.`);
  const deal = d as DealRec;
  let contact: { id: number; name: string };
  let made = false;
  let numberLine = "";
  if (patch.contactId != null) contact = await contactOnFile(businessId, inputId(patch.contactId, "contactId")) ?? refuse(`There is no contact #${String(patch.contactId)}. Nobody was put on it.`);
  else if (patch.person && typeof patch.person === "object") {
    const who = await personOf(businessId, patch.person as Person, ctx.reason, PARTY_AGAIN);
    if ("ask" in who) refuse(who.ask);
    contact = who as { id: number; name: string };
    made = (who as { made: boolean }).made;
    numberLine = (who as { note?: string }).note ?? "";
  } else return refuse("Who? Give the contact's #id, or the person's name (with their email or number when he gave one). Nobody was put on it.");
  const contactId = contact.id;
  const people = await partiesOf(businessId, [dealId]);
  if (people.some((p) => p.contactId === contactId && p.role === role)) refuse(`${contact.name} is on **${deal.title}** as the ${said(role)} already. Nothing was changed.`);
  if (isListingKind(deal.kind) && role === LISTING_ROLES[deal.kind].other) {
    const on = await dealsOnListing(businessId, deal);
    const theirs = (await partiesOf(businessId, on.map((x) => x.id))).find((p) => p.contactId === contactId && p.role === role && p.dealId !== dealId);
    if (theirs) refuse(`${contact.name} has a deal of their own on this listing, #${theirs.dealId}: one deal per company. Nothing was changed.`);
  }
  const notes: string[] = [];
  // The main one in the role is his to say (BUILD-1031 rule 4): as passed, else not set; code never makes the first holder the main one.
  let primary: boolean | null = typeof patch.isPrimary === "boolean" ? patch.isPrimary : null;
  let note: string | undefined = typeof patch.note === "string" ? patch.note : undefined;
  // Every holder of the role, named together: no one of several is picked to be replaced (the desk 11-02); with several, he says which.
  const holders = (ONE_HOLDER_ROLES as readonly string[]).indexOf(role) >= 0 ? people.filter((p) => p.role === role) : [];
  const heldBy = holders.map((p) => p.name).filter((n): n is string => !!n).join(" and ");
  if (holders.length > 1 && patch.replace === true) refuse(`${heldBy || "Several people"} are each the ${said(role)} on **${deal.title}**. Say which of them ${contact.name} replaces. Nothing was changed.`);
  const holder = holders.length ? holders[0] : undefined; // party-pick-ok: one holder, or several held together and said together below
  if (holder) {
    if (patch.joint === true && patch.replace !== true) { primary = false; note = note ?? `together with ${heldBy || "the other holder"}`; }
    else if (patch.replace === true) {
      const r = await DEAL_PARTY_STORE.remove(businessId, holder.id, { said: ctx.reason, op: "remove" });
      if (!r.ok) refuse(r.refused);
      notes.push(`${holder.name ?? "The one before"} is taken off it, kept in your contacts.`);
    } else refuse(`${heldBy || "Someone"} ${holders.length > 1 ? "are each" : "is"} the ${said(role)} on **${deal.title}**. Say whether ${contact.name} replaces them or holds it together with them. Nothing was changed.`);
  }
  const w = await DEAL_PARTY_STORE.create(businessId, { dealId, contactId, role, ...(primary != null ? { isPrimary: primary } : {}), ...(note ? { note } : {}) }, { said: ctx.reason, op: "create" });
  if (!w.ok) refuse(w.refused);
  const after = rowOfProjection(DEAL_PARTY as unknown as EntityContract, (w as { after: Projection }).after);
  const side = role === CLIENT_ROLE[deal.kind as DealKind] ? ", your client" : (PARTY_ROLES as readonly string[]).indexOf(role) >= 0 && ONE_HOLDER_ROLES.indexOf(role as never) >= 0 ? ", on the other side" : "";
  if (made) notes.unshift(`${contact.name} is a new contact.`);
  if (numberLine) notes.unshift(numberLine);
  // A message to this listing's companies still waiting is about the deal before this person.
  if (isListingKind(deal.kind)) notes.push(await offerRepliesWithdrawn(businessId, deal));
  const both = await bothSidesNote(businessId, dealId);
  // ONE NAME THE CONTACT RULE COULD NOT TELL APART, ASKED ONCE (Flow 11, 0149; personMatch.ts samePersonAsk).
  const same = await samePersonAsk(businessId, [contactId], ctx.reason);
  return { before: EMPTY(after.label), after: { ...after, label: `${contact.name} (${said(role)})` }, changed: [{ field: "role", after: said(role) }], note: [both, `${contact.name} is the ${said(role)} on **${deal.title}**${side}.`, ...notes, same].filter(Boolean).join(" ") };
}

export const PARTY_OPS: Record<string, OpSpec> = {
  add: {
    // The contract's create form; isPrimary only as he says it (joint makes it false), never set by code for the first holder.
    effect: "internal", creates: true, fields: Object.keys(DEAL_PARTY.createShape), form: PARTY_FORM,
    // The person's shape in the op's own line (the test lane's T-8, 10-20: a name passed as words was refused, no shape given).
    fieldsSaid: `dealId, role, contactId (a contact on file) or person {"name":"<as he said it>","email","phone"} (someone named here), joint, replace, isPrimary (true or false only when he says who is the main one), forContactId (the company they are on it for), note`,
    describe: "put someone on a deal in a role (landlord, tenant, buyer, seller, co_broker, vendor, attorney, lender, title, escrow, city, other): a contact by #id, or a person by name (with their email or number when said), matched to his contacts or made a new contact",
    example: { say: "Dana Reyes (#77) is the landlord on Bayfront (#41)", patch: { dealId: 41, contactId: 77, role: "landlord" } },
    run: addParty,
  },
};

// ── Undo of the deal's own ops ───────────────────────────────────────────────────

/**
 * A DEAL'S OP PUT BACK: its facts as they were, through the store of the contract it was then (a kind change goes back
 * through the old kind's contract), with the bookkeeping it moved (when it closed). The other lines of the same call (a
 * client's role, the other deals on a listing, a round accepted or declined) are lines of their own, put back with it.
 */
for (const c of [LISTING, DEAL] as unknown as EntityContract[]) {
  registerDomainUndo(c.changeKind, ["set_stage", "close", "follows", "set_kind", "archive", "restore", "off_market", "consent", "track", "agreement_read", "space_gone", "space_back"], async (businessId, ch) => {
    const d = await dealRec(businessId, ch.recordId);
    if (!d) return { said: "That deal is not on file any more. Nothing was changed.", undone: false };
    const facts = Object.fromEntries(Object.keys(ch.before).filter((k) => c.fields[k]).map((k) => [k, ch.before[k] ?? null]));
    const kind = String(facts.kind ?? d.kind);
    const columns = ((ch.before.$undo ?? {}) as { columns?: Record<string, unknown> }).columns ?? {};
    // A moment kept on the line comes back as its ISO text: the column takes it as a moment again.
    for (const [k, v] of Object.entries(columns)) if ((k === "closedAt" || k === "deletedAt") && typeof v === "string") columns[k] = new Date(v);
    if (!Object.keys(facts).length && !Object.keys(columns).length) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
    // A stage list kept on the line comes back as its columns and rows (dealTrackStore.ts; step 6).
    // deal-write-ok: the undo's own replay, the reverse of what writeDeal kept for his undo (IMPACT-2.8 10.2.5)
    const w = await dealUpdateWithTrack(storeOfKind(kind), businessId, d.id, facts, { domain: true, op: ch.op, columns, clear: nullsStated(facts) });
    if (!w.ok) return { said: w.refused, undone: false };
    // A signing on a listing undone gives the space back; a fall-through undone takes it again (the other deals' own lines
    // are put back by their own undo, beside this one).
    const also: string[] = [];
    const now = await dealRec(businessId, d.id);
    if (now && isListingKind(now.kind) && ch.op === "close") {
      if (isWonStage(d.stage) && !isWonStage(now.stage)) also.push(...(await signingFellThrough(businessId, d, "undo")));
      else if (!isWonStage(d.stage) && isWonStage(now.stage)) {
        const lost: DealRec[] = [];
        for (const x of await dealsOnListing(businessId, { ...now, stage: "lost" })) if (x.stage === "lost" && readTrack(x.stageTrack).lostToDealId === now.id) lost.push(x);
        also.push(...(await signedEffects(businessId, now, lost, "undo")));
      }
    }
    return { said: [`Undone. **${d.title}** is back as it was before that change.`, ...also].join(" "), undone: true };
  });
  // A new deal is not taken back from chat: it is archived instead (op archive), kept whole.
  registerDomainUndo(c.changeKind, ["open"], async () => ({ said: "A new deal is not taken back from chat; nothing was changed. Archive it instead.", undone: false }));
  // A merge moved rounds, people and a closing beside the facts: it is not taken back from chat.
  registerDomainUndo(c.changeKind, ["merge"], async () => ({ said: "A merge of two deals is not taken back from chat. Nothing was changed.", undone: false }));
}
for (const kind of [TERMS_ROUND.changeKind, DEAL_PARTY.changeKind, CLOSING.changeKind]) {
  registerDomainUndo(kind, ["merge"], async () => ({ said: "That came with a merge of two deals, which is not taken back from chat. Nothing was changed.", undone: false }));
}
/** A new round's undo: withdrawn, never deleted (its number is never given again). */
registerDomainUndo(TERMS_ROUND.changeKind, ["record", "settle"], async (businessId, ch) => {
  const w = await TERMS_STORE.update(businessId, ch.recordId, { status: "withdrawn" }, { domain: true, op: "withdraw" });
  if (!w.ok) return { said: w.refused, undone: false };
  const card = await markRoundCardsUndone(businessId, ch.recordId);
  return { said: [`Undone. That round is withdrawn, kept in the deal's history.`, card].filter(Boolean).join(" "), undone: true };
});

// ── The same ops, for the trade's other doors ────────────────────────────────────

/**
 * A DEAL OP RUN FOR ANOTHER DOOR OF THE TRADE (a lead lost closes its deal lost): the op on the deal by its #id, through the
 * same behaviour change_record runs, in one change set; its words back, or the refusal's. Never held: the door that asks
 * has its own yes.
 */
export async function dealOpOnItsDoor(businessId: number, dealId: number, op: keyof typeof DEAL_OPS, patch: Patch, reason: string): Promise<string> {
  return (await dealOpsAtDoor(businessId, dealId, [[op, patch]], reason)).words;
}

/** What a door's run of deal ops did: its words, or the refusal's (nothing of it kept). */
export type DoorResult = { ok: true; words: string; lines: string[] } | { ok: false; words: string };

/**
 * DEAL OPS RUN FOR A DOOR OF THE TRADE, IN ORDER, AS ONE CHANGE (a screen's stage select reopens a deal and moves it on; a
 * prospect signed on a vacancy closes its deal won): each op the same behaviour change_record runs, on the deal as it
 * stands after the one before; a refusal anywhere leaves nothing of the run. Never held: the door that asks has its own yes.
 */
export async function dealOpsAtDoor(businessId: number, dealId: number, steps: Array<[keyof typeof DEAL_OPS, Patch]>, reason: string): Promise<DoorResult> {
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  const d = await dealRec(businessId, dealId);
  if (!d) return { ok: false, words: `There is no deal #${dealId}. Nothing was changed.` };
  try {
    // What belongs after the change is on file (Applied.afterCommit, as change_record runs it): run once the change set has committed.
    const after: Array<() => Promise<string>> = [];
    const lines = await inChangeSet(businessId, changeKeyFor(null), async () => {
      const out: string[] = [];
      for (const [op, patch] of steps) {
        const now = (await dealRec(businessId, dealId))!;
        const row = await dealRow(businessId, now.id, now.kind);
        const a = await DEAL_OPS[op].run!(businessId, row, patch, { turnId: "", reason, idempotencyKey: "", actor: "owner" });
        out.push(a.said ?? [a.note].filter(Boolean).join(" "));
        if (a.afterCommit) after.push(a.afterCommit);
      }
      return out.filter(Boolean);
    });
    for (const then of after) {
      const w = await then().catch((e: unknown) => { console.error(`[deals] biz=${businessId} deal ${dealId}: after the change: ${(e as Error)?.message ?? e}`); return ""; });
      if (w) lines.push(w);
    }
    return { ok: true, words: lines.join(" ") || `**${d.title}**: done.`, lines };
  } catch (e) {
    if (e instanceof RefusedWrite) return { ok: false, words: e.words };
    throw e;
  }
}

/**
 * A STAGE PICKED ON A SCREEN (the Deals page's stage select), by the deal's own ops, the one way a deal is signed: closed is
 * op close won (a signing on a listing takes the space), lost is op close lost, an in-play stage on a deal closed or lost is
 * op close reopen and then op set_stage, and any other is op set_stage. One change; a refusal leaves nothing.
 */
export async function dealStageOnItsDoor(businessId: number, dealId: number, stage: string, reason: string): Promise<DoorResult> {
  const d = await dealRec(businessId, dealId);
  if (!d || !dealInBook(d)) return { ok: false, words: d ? `**${d.title}** is archived. Bring it back first, then set its stage.` : "That deal is gone." };
  if (stage === d.stage) return { ok: true, words: "", lines: [] };
  if (isWonStage(stage)) return dealOpsAtDoor(businessId, dealId, [["close", { outcome: "won" }]], reason);
  if (isLostStage(stage) || stage === "ended") return dealOpsAtDoor(businessId, dealId, [["close", { outcome: "lost" }]], reason);
  if (!dealEnded(d)) return dealOpsAtDoor(businessId, dealId, [["set_stage", { stage }]], reason);
  // Reopened first; moved on only when the stage it reopened at is not the one picked.
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  try {
    const lines = await inChangeSet(businessId, changeKeyFor(null), async () => {
      const ctx: ApplyCtx = { turnId: "", reason, idempotencyKey: "", actor: "owner" };
      const opened = await closeDeal(businessId, await dealRow(businessId, d.id, d.kind), { outcome: "reopen" }, ctx);
      const now = (await dealRec(businessId, dealId))!;
      const moved = now.stage === stage ? null : await setStage(businessId, await dealRow(businessId, now.id, now.kind), { stage }, ctx);
      return [opened.note, moved?.note, moved ? `It is at ${stageSaid(d.kind, stage)} now.` : ""].filter(Boolean) as string[];
    });
    return { ok: true, words: lines.join(" "), lines };
  } catch (e) {
    if (e instanceof RefusedWrite) return { ok: false, words: e.words };
    throw e;
  }
}

/**
 * A DEAL FROM THE STRICT TOOL open_deal (S5, the plan 11-02; capabilities/roundTools.ts): a tenant rep, buyer rep or management deal for a
 * client by #id, opened by op open_deal's own path (openDeal) in this call's change set; its title is the client's name as on file, its side
 * the kind's own (deal.ts derive), and a listing he pointed at by #id puts it on that space.
 */
export async function dealFromTool(businessId: number, input: { clientId: number; kind: string; listingId: number | null; facts: Record<string, unknown> }, reason: string, callId: string | null): Promise<{ ok: boolean; words: string; dealId?: number }> {
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  const client = await rowOf<typeof customers.$inferSelect>(CONTACT, businessId, input.clientId);
  if (!client) return { ok: false, words: `There is no contact #${input.clientId} on file, so no deal was opened.` };
  const key = changeKeyFor(callId);
  try {
    const a = await inChangeSet(businessId, key, () => openDeal(businessId, { kind: input.kind, title: client.name, ...input.facts, clientId: input.clientId, ...(input.listingId != null ? { marketListingId: input.listingId } : {}), stated: Object.keys(input.facts) }, { turnId: "", reason, idempotencyKey: key, actor: "owner" }, false));
    return { ok: true, words: a.note ?? a.said ?? "Opened.", dealId: a.after.id }; // rule4-ok: the op's reply words, not a stored value
  } catch (e) {
    if (e instanceof RefusedWrite) return { ok: false, words: e.words };
    throw e;
  }
}

/**
 * A ROUND FROM THE STRICT TOOL save_round (S4, the plan 11-02; capabilities/roundTools.ts): its typed lists made into the round's own
 * fields by the tool, recorded by op propose's own path (newRound), in this call's change set (its #id, so a repeat is answered once and
 * the change is undone as one). The round read back after it, each part given against the part on file (rule 5).
 */
export async function roundFromTool(businessId: number, patch: Patch, reason: string, callId: string | null): Promise<{ ok: boolean; words: string }> {
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  const form = (await import("../../../records/doors")).opFormOf(TERMS_ROUND, ROUND_PROPOSE_SPEC);
  const parsed = form.safeParse(patch);
  if (!parsed.success) return { ok: false, words: `Nothing was recorded: ${parsed.error.issues.map((i) => `${String(i.path[0] ?? "the round")}: ${i.message}`).join("; ")}.` };
  const key = changeKeyFor(callId);
  try {
    const a = await inChangeSet(businessId, key, () => newRound(businessId, parsed.data as Patch, { turnId: "", reason, idempotencyKey: key, actor: "owner" }, false));
    return { ok: true, words: a.note ?? a.said ?? "Recorded." }; // rule4-ok: the op's reply words, not a stored value
  } catch (e) {
    if (e instanceof RefusedWrite) return { ok: false, words: e.words };
    throw e;
  }
}

/**
 * A ROUND FROM HIS WORDS AND THEIR FIGURES BY TERM (a letter's terms, a redline's changes): each term's words, and its
 * figure's value, unit (a day as `<term>On`), basis and plain mark, made into the round's own fields and recorded by op
 * propose. A key that is no term is refused by the round's form, by name.
 */
export async function roundOnItsDoor(businessId: number, dealId: number, terms: Record<string, string>, figures: Record<string, { value: number | string; unit: string; basis?: string; plain?: boolean; count?: number }> | undefined, from: "us" | "them", note: string | undefined, reason: string): Promise<string> {
  return (await roundAtDoor(businessId, dealId, terms, figures, from, note, reason)).words;
}

/** What a round recorded at a door is: its words, and the round written (its number and the terms that moved), or the refusal. */
export type RoundAtDoor = { ok: true; words: string; version: number; changed: Applied["changed"];
  /** Each term given, read back from the round as stored once the change is made (termsReadBack); null when no round was written or it could not be read. */
  back: TermReadBack | null } | { ok: false; words: string };

/**
 * THE SAME ROUND, TYPED, FOR A DOOR THAT SHOWS IT (the phone's "Record a round", a purchase offer's price): op propose (or op
 * settle with `settle`), with the round's status when the door has one. `reopens`: the terms are his own words at this door
 * (the price he said with a purchase offer), so on a deal marked lost they reopen it as the chat's would; a letter's or a
 * redline's terms never do.
 */
export async function roundAtDoor(
  businessId: number, dealId: number, terms: Record<string, string>,
  figures: Record<string, { value: number | string; unit: string; basis?: string; plain?: boolean; count?: number }> | undefined,
  from: "us" | "them", note: string | undefined, reason: string,
  opts: { reopens?: boolean; settle?: boolean; status?: "draft" | "sent" | "countered" } = {},
): Promise<RoundAtDoor> {
  const patch: Patch = { dealId, ...(opts.settle ? {} : { authoredBy: from }), ...(note ? { note } : {}), ...(opts.status && !opts.settle ? { status: opts.status } : {}) };
  for (const [k, words] of Object.entries(terms)) patch[k] = words;
  for (const [k, f] of Object.entries(figures ?? {})) {
    if (f.unit === "date" && typeof f.value === "string") { patch[`${k}On`] = f.value; continue; } // a period ("2027-06") is made its first day with its precision by the round's record
    patch[`${k}Value`] = Number(f.value);
    patch[`${k}Unit`] = f.unit;
    if (f.basis) patch[`${k}Basis`] = f.basis;
    if (f.plain != null) patch[`${k}Plain`] = f.plain;
    if (f.count != null) patch[`${k}Count`] = f.count;
  }
  const { changeKeyFor, inChangeSet } = await import("../../../entities/store");
  const form = (await import("../../../records/doors")).opFormOf(TERMS_ROUND, opts.settle ? ROUND_OPS.settle : ROUND_PROPOSE_SPEC);
  const parsed = form.safeParse(patch);
  if (!parsed.success) return { ok: false, words: `Nothing was recorded: ${parsed.error.issues.map((i) => `${String(i.path[0] ?? "the round")}: ${i.message}`).join("; ")}.` };
  try {
    const a = await inChangeSet(businessId, changeKeyFor(null), () => newRound(businessId, parsed.data as Patch, { turnId: "", reason, idempotencyKey: "", actor: "owner" }, opts.settle === true, opts.reopens === true));
    // The round read again by its #id after the change (rule 5): every part given against the part on file.
    const stored = a.after.id ? await TERMS_STORE.get(businessId, a.after.id).catch(() => null) : null;
    const back = stored ? termsReadBack(parsed.data as Record<string, unknown>, rowOfProjection(TERMS_ROUND, stored).fields) : null;
    return { ok: true, words: a.note ?? a.said ?? "Recorded.", version: Number(a.after.fields.version ?? 0), changed: a.changed, back }; // rule4-ok: the op's reply words, not a stored value
  } catch (e) {
    if (e instanceof RefusedWrite) return { ok: false, words: e.words };
    throw e;
  }
}
