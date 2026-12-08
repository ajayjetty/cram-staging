/**
 * THE LISTING, ONE CONTRACT (entity contracts, 10-17; the owner's 518 Brindle Court turn, trace #3816: "available March 1"
 * and "two dock doors" had no field on the deal's open op and went into the terms as words).
 *
 * A listing is a deal of a listing kind (deals.kind listing_lease or listing_sale): every fact the audit found on it, each
 * typed and bound to its column on deals. The deal's op open_listing takes the create form's facts, its op update the
 * update form's and the agreement days; the readers (the deal's status view, the flyer, the listing page, the deal list) read the
 * projection. Terms a negotiation round may not carry on a listing, because they are these facts, are `termKeys`.
 */
import { z } from "zod";
import { deals } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { asCopies, fact, part } from "../../../entities/facts";
import { DEAL_SHARED_FACTS } from "./dealShared";
import { DEAL_NEXT_STEP_READS } from "./dealNextStep";
import { ASKING_UNITS, DEAL_OUTCOMES, DEAL_STAGES, DEFAULT_SIDE, POWER_PHASES, LEASE_BASES, LISTING_KINDS, RESTROOM_KINDS, SPACE_TYPES } from "./vocabularies";
import { dealSizeNow } from "../../../entities/follows";

/**
 * A LISTING'S SPECS AS HE STATES THEM, EACH ITS OWN TYPED FACT (step 6, 10-19; rule 14; they were parts of one JSON value,
 * deals.specs, until migration 0052): figures as numbers, kinds from their lists, the voltages as numbers and the phase from
 * its list (the desk, 10-17: no fact kept as words). The doors that serve the space are a count per door kind, each its own
 * column (doors whose kind he did not say counted apart); the restrooms a count and a kind. listingSpecs.ts says them and
 * the flyer prints them. Each keeps the name it was searched by as a part (clearHeightFt, powerAmps, powerVolts...).
 */
const SPEC_DOORS = "The doors that serve THIS SPACE (the whole building's dock-high count is the building's dockHighDoors), as a count";
const VOLTS_ITEM = z.number().positive().describe("A voltage, a number.");
export const LISTING_SPEC_FACTS = {
  spaceType: fact.enum({ label: "kind of space", short: "space", column: deals.spaceType, vocabulary: SPACE_TYPES, open: "space_type", describe: "The kind of space; ask him when his words do not say." }),
  clearHeightFt: { ...fact.number({ label: "clear height", short: "ft clear", column: deals.clearHeightFt, unit: "ft", describe: "Clear height, feet: \"16 ft clear\" is 16." }), ownOf: "his own listing's clear height, as he lists it; a market listing's is the file's" },
  spaceDoorsDockHigh: fact.integer({ label: "dock-high doors for the space", column: deals.spaceDoorsDockHigh, unit: "count", min: 1, describe: `${SPEC_DOORS} of dock-high doors.` }),
  spaceDoorsGradeLevel: fact.integer({ label: "grade-level doors for the space", column: deals.spaceDoorsGradeLevel, unit: "count", min: 1, describe: `${SPEC_DOORS} of grade-level doors.` }),
  spaceDoorsDriveIn: fact.integer({ label: "drive-in doors for the space", column: deals.spaceDoorsDriveIn, unit: "count", min: 1, describe: `${SPEC_DOORS} of drive-in doors.` }),
  spaceDoorsRail: fact.integer({ label: "rail doors for the space", column: deals.spaceDoorsRail, unit: "count", min: 1, describe: `${SPEC_DOORS} of rail doors.` }),
  spaceDoorsKindNotSaid: fact.integer({ label: "doors for the space, kind not said", column: deals.spaceDoorsKindNotSaid, unit: "count", min: 1, describe: `${SPEC_DOORS} of doors whose kind his words do not say (ask him the kind).` }),
  parkingSpaces: { ...fact.integer({ label: "parking spaces", column: deals.parkingSpaces, unit: "count", min: 1, describe: "Parking spaces." }), ownOf: "his own listing's parking, as he lists it; a market listing's is the file's" },
  powerAmps: { ...fact.number({ label: "power", short: "amps", column: deals.powerAmps, unit: "amps", describe: "Amps." }), ownOf: "his own listing's power, as he lists it; a market listing's is the file's" },
  powerVolts: { ...fact.list({ label: "voltage", column: deals.powerVolts, item: VOLTS_ITEM, describe: "The voltages, numbers: \"120/208V\" is [120,208]; ask him when his words do not say." }),
    schema: part(z.array(VOLTS_ITEM).min(1).describe("The voltages, numbers: \"120/208V\" is [120,208]; ask him when his words do not say."), { label: "voltage", unit: "volts", short: "V" }) },
  powerPhase: fact.enum({ label: "power phase", short: "phase", column: deals.powerPhase, vocabulary: POWER_PHASES, open: "power_phase", describe: "single or three; ask him when his words do not say." }),
  restroomCount: fact.integer({ label: "restrooms", column: deals.restroomCount, unit: "count", min: 1, describe: "How many restrooms." }),
  restroomKind: fact.enum({ label: "kind of restroom", column: deals.restroomKind, vocabulary: RESTROOM_KINDS, open: "restroom_kind", describe: `${RESTROOM_KINDS.join(", ")}; ask him when his words do not say.` }),
  officeSf: fact.number({ label: "office size", short: "office", column: deals.officeSf, unit: "sq_ft", describe: "Office SF." }),
  warehouseSf: fact.number({ label: "warehouse size", short: "warehouse", column: deals.warehouseSf, unit: "sq_ft", describe: "Warehouse SF." }),
};
/** The spec facts' names, in the order they are said. */
export const LISTING_SPEC_FIELDS = Object.keys(LISTING_SPEC_FACTS) as Array<keyof typeof LISTING_SPEC_FACTS>;

export const LISTING = defineEntity({
  name: "listing",
  label: "listing",
  owner: "realestate",
  table: deals,
  version: deals.version,
  // RC1: the deals table is read through either contract (one search reads both): a deal on a listing on the market reads its size through
  // it by #id unless one was said for it; a listing of his own has no listing on the market, so its own size is its size.
  follows: { spaceSf: dealSizeNow(deals.spaceSf, deals.marketListingId, deals.businessId) },
  // ITS NEXT STEP, READ BY ITS #ID (Flow 11, 10-23; dealNextStep.ts, the one rule): the soonest open step or upcoming booking.
  reads: DEAL_NEXT_STEP_READS,
  idColumn: deals.id,
  tenantColumn: deals.businessId,
  scope: { column: deals.kind, values: LISTING_KINDS },
  changeKind: "listing_facts",
  // A deal's outcome follows its one stage (L29): said on a change card by the stage alone.
  cardLeavesOut: ["outcome"],
  labelField: "title", identity: ["title"],
  // HIS LISTING IS A DEAL OF HIS (one row of deals): the facts it shares with the deal are the deal's own columns (build-1031 Rule 5).
  facts: asCopies({
    kind: fact.enum({ label: "kind of listing", column: deals.kind, vocabulary: LISTING_KINDS, describe: "listing_lease or listing_sale." }),
    title: fact.text({ label: "name", column: deals.title, maxLength: 240, describe: "The listing's name: its address, with its suite." }),
    stage: fact.enum({ label: "stage", column: deals.stage, vocabulary: DEAL_STAGES, describe: "Where the listing is in its stages." }),
    // The building, suite, space size, consent day and source are every deal's facts, declared once (dealShared.ts; G3.1).
    propertyId: DEAL_SHARED_FACTS.propertyId,
    suite: DEAL_SHARED_FACTS.suite,
    spaceSf: DEAL_SHARED_FACTS.spaceSf,
    asking: fact.money({
      label: "asking", columns: { value: deals.askingValue, unit: deals.askingUnit, basis: deals.askingBasis, words: deals.askingWords },
      units: ASKING_UNITS, bases: LEASE_BASES, basesOpen: "lease_basis",
      describe: "The listing's own asking.",
      say: {
        value: "The asking as a number: \"$2.10 a foot NNN\" is 2.1; \"4.1 million\" is 4100000.",
        unit: "per_sf_month, per_sf_year, per_month or total (a sale price). Ask him when his words do not say.",
        basis: "A lease asking's basis; none on a sale. Ask him when his words do not say.",
        words: "The asking in his words, VERBATIM (\"4.25 full service\"); with askingValue and askingUnit.",
      },
    }),
    availableOn: fact.date({ label: "available from", short: "available", column: deals.availableOn, precision: deals.availableOnPrecision, describe: "A lease listing's available-from day, YYYY-MM-DD (\"available March 1\")." }),
    agreementStart: fact.date({ label: "listing agreement start", column: deals.agreementStart, precision: deals.agreementStartPrecision, describe: "The listing agreement's effective day, YYYY-MM-DD." }),
    agreementEnd: fact.date({ label: "listing agreement end", column: deals.agreementEnd, precision: deals.agreementEndPrecision, describe: "The listing agreement's expiry day, YYYY-MM-DD." }),
    // The specs he states, each its own fact (the flyer prints them).
    ...LISTING_SPEC_FACTS,
    outcome: fact.enum({ label: "outcome", column: deals.outcome, vocabulary: DEAL_OUTCOMES, describe: "How the listing ended or left the book: won, lost, or withdrawn (archived)." }),
    consentedOn: DEAL_SHARED_FACTS.consentedOn,
    leaseStartsOn: DEAL_SHARED_FACTS.leaseStartsOn,
    offMarketOn: DEAL_SHARED_FACTS.offMarketOn,
    sourceKind: DEAL_SHARED_FACTS.sourceKind,
    sourceContactId: DEAL_SHARED_FACTS.sourceContactId,
  }, (k) => (["consentedOn", "leaseStartsOn", "offMarketOn", "outcome", "sourceKind", "spaceSf", "stage", "suite"].indexOf(k) >= 0 ? `deal.${k}` : null)),
  create: {
    required: ["kind", "title"],
    forbidden: { outcome: "a listing is opened in play; it is closed by change_record op close, or archived by op archive", offMarketOn: "marked by change_record op off_market" },
    derive: (f) => ({ side: DEFAULT_SIDE[f.kind as keyof typeof DEFAULT_SIDE] }),
  },
  update: {
    forbidden: {
      kind: "a listing's kind changes by change_record op set_kind, which moves its side and its client with it",
      stage: "a stage moves by change_record op set_stage or op close, with the rules of its stages",
      outcome: "a listing is closed by change_record op close, and archived or brought back by op archive and op restore",
      offMarketOn: "marked by change_record op off_market, with every deal on its listing and its documents",
    },
    // The side we are on follows the kind (deals.ts kindChange), on a kind change and on its undo.
    derive: (f, changed) => (changed.indexOf("kind") >= 0 && f.kind ? { side: DEFAULT_SIDE[f.kind as keyof typeof DEFAULT_SIDE] } : {}),
  },
  // Every fact, each spec among them, is searched from its type (defineEntity.ts); none is left out.
  rules: [
    (f, c) => (c.touched("availableOn", "kind") && f.kind === "listing_sale" && f.availableOn ? "an available-from day is a lease listing's; this listing is for sale." : null),
    (f, c) => (c.touched("agreementStart", "agreementEnd") && f.agreementStart && f.agreementEnd && String(f.agreementEnd) < String(f.agreementStart) ? `the listing agreement's end (${String(f.agreementEnd)}) is before its start (${String(f.agreementStart)}).` : null),
    (f, c) => (c.touched("askingValue", "askingUnit") && (f.askingValue == null) !== (f.askingUnit == null) ? "an asking needs its number and its unit together (askingValue and askingUnit)." : null),
    (f, c) => (c.touched("askingBasis", "kind") && f.kind === "listing_sale" && f.askingBasis ? "a sale's asking has no lease basis." : null),
    (f, c) => (c.touched("askingValue", "askingBasis") && f.kind === "listing_lease" && f.askingValue != null && !f.askingBasis ? "a lease asking needs its basis (askingBasis: nnn, gross, modified_gross, full_service or industrial_gross)." : null),
  ],
  termKeys: {
    premises: ["suite", "spaceSf"],
    use: ["spaceType"],
    rentalCommencement: ["availableOn"],
    listingStarts: ["agreementStart"],
    listingEnds: ["agreementEnd"],
    asking: ["asking", "askingValue", "askingUnit", "askingBasis"],
    askingRate: ["asking", "askingValue", "askingUnit", "askingBasis"],
    askingRent: ["asking", "askingValue", "askingUnit", "askingBasis"],
    askingPrice: ["asking", "askingValue", "askingUnit"],
  },
});

