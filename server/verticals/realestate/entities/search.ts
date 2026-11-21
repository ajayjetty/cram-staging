/**
 * A CLIENT'S SEARCH, ONE CONTRACT (entity contracts, G3.11, 10-17).
 *
 * What one tenant or buyer client is looking for. Two halves, each typed:
 *  - THE SAYS, as kept since 10-16: Claude's typed reading of each say in the order said, each part in its own column (a
 *    searchSays row, its place rules and named needs rows of their own: SEARCH_SAY below, 0046), each need's class, a later
 *    say winning (a searchNeedClasses row each), and his own words as words for display (`said`). The requirement reader
 *    reads them (requirement.ts readRequirement), assembled by searchParts.ts; nothing reads his words for a value.
 *  - THE REQUIREMENT AS IT STANDS, a typed column per value (rule 14): the space size range, the most rent per square foot,
 *    the most a month and a buyer's price (each money with its unit and basis), the kinds of space, the towns, the move-in
 *    day and the must-have counts (clear height, dock doors, parking). Each is worked out from the says in the same write
 *    (searchParts.ts), never given on its own, so the two halves cannot drift. Its place rules and its named needs are rows
 *    of their own (SEARCH_PLACE_RULE, SEARCH_FEATURE_NEED); its lists are typed lists (text[]). They match the listing contract's searchable
 *    facts by name and unit, so a search runs against listings through the listing's own search (listingFilterOf).
 *
 * Whose search it is, is the client's CONTACT BY ID (clientContactId; design 2.6); the deal its needs are for, by id. A
 * name is never written as a reference: a name only narrows the searches shown with their ids. Every write goes through
 * SEARCH_STORE (scoreWork.ts holds the doors: remember, tie, archive, restore, rename, focus, hand off). Never deleted
 * (rule 5): archived by status.
 */
import { DATE_PRECISIONS } from "../../../entities/datePrecision";
import { z } from "zod";
import { sameValue } from "../../../../shared/sameValue";
import { searchFeatureNeeds, searchNeedClasses, searchPlaceRules, searchSayFeatures, searchSayPlaceRules, searchSays, searches } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { asOwn, fact, isIsoDay, part, type Col } from "../../../entities/facts";
import { contactNow } from "../../../entities/follows";
import { FEATURE_KEYS, FIELD_TESTS, TIE_DAY_PRECISIONS, kindsCriterion, tiedCriterion, type FieldTie, budgetShown, locationCriterion, moveInCriterion, readRequirement, requirementOf, townsUnderRules, type PlaceRule, type ReadCriterion, type ReadRequirement, type Requirement, type TypedCriteria } from "../requirement";
import { DOOR_KINDS, LEASE_BASES, LEASE_BASIS_OF_READ, READ_BASES, USE_KINDS, type LeaseBasis } from "./vocabularies";

export const SEARCH_STATUSES = ["active", "archived"] as const;
export const NEED_CLASSES = ["must", "preference", "flexible", "unknown"] as const;
export const PLACE_RULES = ["not_south_of", "not_north_of", "not_east_of", "not_west_of", "within"] as const;
export const COUNTED = ["clearHeightFt", "dockDoors", "parkingSpaces"] as const;

/** The stored counts a named need may be counted from (requirement.ts SUMMABLE's names). */
export const COUNTED_FROM = ["dock doors", "grade doors", "parking"] as const;

/** The says' structure names (requirement.ts STRUCTURE_CHOICE's values) and the one list of lease bases, both ways. */
const BASIS_OF: Record<string, LeaseBasis> = LEASE_BASIS_OF_READ;
const STRUCTURE_OF = Object.fromEntries(Object.entries(BASIS_OF).map(([k, v]) => [v, k])) as Record<LeaseBasis, string>;

/** A named need beyond the figures (requirement.ts features): its key, its name as said, the counts it is the sum of, the least, its class. */
export const FEATURE_NEED = z.object({
  key: z.string().min(1).describe("The need's key: one of the named features (grade-door, hood...) or its own name."),
  label: z.string().min(1).describe("Its name as said back."),
  countedFrom: z.array(z.enum(COUNTED_FROM)).optional().describe("The stored counts of his listings it is the sum of."),
  atLeast: z.number().optional().describe("The least those counts must come to."),
  field: z.string().min(1).max(160).optional().describe("Tied to a field of his listings: a listing column's name, or a field on file by its key."),
  test: z.enum(FIELD_TESTS).optional().describe("How it is checked on that field: match, at_least, at_most, within_days, present or lease_through."),
  valueNumber: z.number().optional().describe("The figure it is checked against (at_least, at_most, within_days, or a matched number)."),
  valueText: z.string().optional().describe("The value it is matched against, as stored on the field."),
  valueBool: z.boolean().optional().describe("The yes or no it is matched against."),
  valueDate: z.string().optional().describe("The day it is checked against, YYYY-MM-DD (lease_through)."),
  valueDatePrecision: z.enum(TIE_DAY_PRECISIONS).optional().describe("How exact that day is as said: day, month, season, quarter, half, third or year (the period's first day kept; 0215)."),
  class: z.enum(NEED_CLASSES).describe("must, preference, flexible or unknown (asked of the client, never scored)."),
}).strict();

/** A named need's field tie, from its typed parts; undefined when it is tied to none. Pure. */
export function tieOfNeed(f: { field?: string | null; test?: string | null; valueNumber?: number | null; valueText?: string | null; valueBool?: boolean | null; valueDate?: string | Date | null; valueDatePrecision?: string | null }): FieldTie | undefined {
  if (!f.field || !f.test || !(FIELD_TESTS as readonly string[]).includes(f.test)) return undefined; // parse-only: membership in a typed list, our own keys or ids
  return {
    field: f.field, test: f.test as FieldTie["test"],
    ...(f.valueNumber != null ? { number: f.valueNumber } : {}), ...(f.valueText != null ? { text: f.valueText } : {}), ...(f.valueBool != null ? { yes: f.valueBool } : {}), ...(f.valueDate != null ? { day: (f.valueDate instanceof Date ? f.valueDate.toISOString() : String(f.valueDate)).slice(0, 10) } : {}),
    ...(f.valueDate != null && f.valueDatePrecision && f.valueDatePrecision !== "day" && (TIE_DAY_PRECISIONS as readonly string[]).includes(f.valueDatePrecision) ? { dayPrecision: f.valueDatePrecision as NonNullable<FieldTie["dayPrecision"]> } : {}), // parse-only: membership in a typed list
  };
}
/** A field tie as a named need's typed parts. Pure. */
export const partsOfTie = (t: FieldTie | undefined): { field?: string; test?: FieldTie["test"]; valueNumber?: number; valueText?: string; valueBool?: boolean; valueDate?: string; valueDatePrecision?: FieldTie["dayPrecision"] } =>
  // rule4-ok: a tied need's day kept with no precision is a day, by its declaration (a need kept before 0215 was a day)
  !t ? {} : { field: t.field, test: t.test, ...(t.number != null ? { valueNumber: t.number } : {}), ...(t.text != null ? { valueText: t.text } : {}), ...(t.yes != null ? { valueBool: t.yes } : {}), ...(t.day != null ? { valueDate: t.day, valueDatePrecision: t.dayPrecision ?? "day" } : {}) };
/** A place rule (requirement.ts PlaceRule), typed: worked out from coordinates by code. */
export const PLACE_RULE = z.object({
  rule: z.enum(PLACE_RULES), of: z.string().min(1), miles: z.number().positive().optional(),
  at: z.object({ lat: z.number(), lon: z.number() }).strict().optional(),
}).strict();

/** His words, every say, kept as words; may be empty (a say made only of typed criteria). Never read for a value. */
const saidFact = fact.words({ label: "what was said", column: searches.said, maxLength: Number.MAX_SAFE_INTEGER, notFor: ["sizeMinSf", "sizeMaxSf", "rentValue", "budgetValue", "priceValue", "moveInBy", "clearHeightFt", "dockDoors", "parkingSpaces", "kinds", "areas"], describe: "His own words, every say, kept as words for display; never read for a value." });
saidFact.schema = z.string().describe(saidFact.describe);
/** His words, one per say, in order (D18): for display; never read for a value. */
const saysFact = fact.list({ label: "what was said each time", column: searches.saidSays, item: z.string(), describe: "His own words, one per say, in the order said: for display; never read for a value." });
/** The words of the says kept before Claude's reading was kept, as written: for Claude to read, never read for a value. */
const unreadFact = fact.words({ label: "needs as written", column: searches.unreadWords, maxLength: Number.MAX_SAFE_INTEGER, notFor: ["sizeMinSf", "rentValue", "areas"], describe: "The words of a search kept before Claude's reading was kept, as written." });

// THE KINDS OF SPACE ITS USE IS, FROM THE LIST A LISTING'S KINDS ARE TYPED BY (m-1030 M4, 10-30): the search's list had no "medical", so a
// medical office need could only be kept as office, and every office space met it. The same list as the listings' (USE_KINDS), which
// holds every kind the old list had: a search kept before reads as it did.
const kindsFact = fact.list({ label: "kinds of space", column: searches.kindKeys, item: z.enum(USE_KINDS), describe: "The kinds of space the client's use takes, each from the one list: medical office is medical only (the owner, 11-02: a plain office space does not count)." });
part(kindsFact.schema, { label: "kind of space" });
const classFact = (label: string, column: Col) =>
  fact.enum({ label: `how much the ${label} matters`, column, vocabulary: NEED_CLASSES, describe: `The ${label}'s class: must, preference, flexible or unknown.` });
const tolerance = (label: string, column: Col) =>
  fact.number({ label: `${label} give`, column, unit: "percent", min: 0, describe: `How far a must-have ${label} gives either way, percent ("about" is 10).` });
const flagFact = (label: string, column: Col, describe: string) => fact.boolean({ label, column, describe });
const wordList = (label: string, column: Col, describe: string) => fact.list({ label, column, item: z.string().min(1), describe });

/** Why each value of the requirement as it stands is never given on its own. */
const WORKED_OUT = "worked out from the says (the search's op open and op add pass the criteria; searchParts.ts writes it); one value, one door";
/** How a need is weighed, never a fact to find a client by. */
const WEIGHED = "how a need is weighed, not a fact to find a client by";

/** The requirement's facts, each worked out from the says (searchParts.ts writes them with the says); none is given on a form. */
const REQUIREMENT_FACTS = [
  "sizeMinSf", "sizeMaxSf", "sizeAbout", "sizeTolerancePct", "sizeClass",
  "rent", "rentFloor", "rentAround", "rentStretch", "rentTolerancePct", "rentClass",
  "budget", "budgetAllIn", "budgetAround", "budgetStretch", "budgetTolerancePct", "budgetClass",
  "price", "priceMin", "priceStretchTo", "priceClass",
  "clearHeightFt", "clearHeightPreferFt", "clearHeightClass", "dockDoors", "dockDoorsPrefer", "dockDoorsClass", "parkingSpaces", "parkingPrefer", "parkingClass",
  "areas", "areasBetween", "downtownAreas", "areasClass", "moveInBy", "moveInClass",
  "kinds", "otherKinds", "uses", "exclusions", "placeRules", "features", "notUsed", "conflicts", "unreadWords",
] as const;
/** The requirement's facts kept in rows of their own, not columns of the search (0046): its place rules and its named needs. */
const ROW_FACTS = ["placeRules", "features"] as const;
/** The requirement's facts kept in the search's own columns. */
const COLUMN_FACTS = REQUIREMENT_FACTS.filter((k) => (ROW_FACTS as readonly string[]).indexOf(k) < 0) as Array<Exclude<(typeof REQUIREMENT_FACTS)[number], (typeof ROW_FACTS)[number]>>;
const forbiddenAll = { ...(Object.fromEntries(COLUMN_FACTS.map((k) => [k, WORKED_OUT])) as Record<(typeof COLUMN_FACTS)[number], string>),
  // His words for the move-in day and whether it is still to be made a day (0182): kept by the search's op with the day.
  moveInBySaid: "kept by the search's op with the move-in day", moveInByConfirm: "kept by the search's op with the move-in day" };

/** A search's needs that share a name with a space's figures (build-1031 Rule 5): each the client's own need, not a space's fact. */
const SEARCH_OWN: Record<string, string> = {
  clearHeightFt: "a need: the least clear height the client asks for, not a space's figure",
  dockDoors: "a need: the least dock doors the client asks for, not a space's figure",
  parkingSpaces: "a need: the parking the client asks for, not a space's figure",
  budget: "the client's monthly budget for a space, not a repair's",
  price: "the price the client will pay for a purchase, not a page's",
};

export const SEARCH = defineEntity({
  name: "client_search",
  label: "client search",
  plural: "client searches",
  owner: "realestate",
  table: searches,
  // RC1, the owner 10-23: no copies. A brief named for its client is called as the client's contact holds the name now, by its #id.
  follows: { label: contactNow(searches.clientContactId, searches.businessId, "name", searches.label) },
  idColumn: searches.id,
  tenantColumn: searches.businessId,
  changeKind: "client_search_facts",
  labelField: "label", identity: ["label"],
  // THE OLD JSON COLUMNS, KEPT ON FILE AND READ BY NOTHING (0046 moved each into typed columns and rows; the schema's own notes; build-1031
  // Rule 1B: every column is in the registry): never loaded by a read through the contract.
  unread: [searches.criteria, searches.needs, searches.criteriaAsFirstStored, searches.kinds, searches.areas, searches.downtownAreas, searches.otherKinds,
    searches.uses, searches.exclusions, searches.placeRules, searches.features, searches.notUsed, searches.conflicts,
    // Who it was given to and who opened it (a login), and the old notes row it was copied from once: kept, read by nothing.
    searches.assignedTo, searches.createdBy, searches.fromNoteId],
  facts: asOwn({
    label: fact.text({ label: "name", column: searches.label, maxLength: 200, match: "whole", describe: "What the search is called: the client's name, else the use heard, else its own criteria." }),
    status: fact.enum({ label: "status", column: searches.status, vocabulary: SEARCH_STATUSES, describe: "active (on the book) or archived (set down; brought back by its #id)." }),
    clientContactId: fact.ref({ label: "client", column: searches.clientContactId, to: "contact", describe: "The client's contact, by #id." }),
    dealId: fact.ref({ label: "deal", column: searches.dealId, to: "deal", describe: "The deal these needs are for, by #id." }),
    said: saidFact,
    saidSays: saysFact,
    // The space: a range, said as about or not, how far a must gives, and how much it matters.
    sizeMinSf: fact.number({ label: "least space", short: "SF at least", column: searches.sizeMinSf, unit: "sq_ft", describe: "The least square feet the client needs." }),
    sizeMaxSf: fact.number({ label: "most space", short: "SF at most", column: searches.sizeMaxSf, unit: "sq_ft", describe: "The most square feet the client will take." }),
    sizeAbout: flagFact("space said as about", searches.sizeAbout, "Said as about or around (\"about 10,000 SF\")."),
    sizeTolerancePct: tolerance("space", searches.sizeTolerancePct),
    sizeClass: classFact("space", searches.sizeClass),
    // The rent per square foot: the most, a floor, ranked around a figure or a cap, can stretch, its give and class.
    rent: fact.money({
      label: "most rent", columns: { value: searches.rentValue, unit: searches.rentUnit, basis: searches.rentBasis },
      units: ["per_sf_month"] as const, bases: LEASE_BASES, basesOpen: "lease_basis", describe: "The most rent per square foot.",
      say: { value: "The most rent, a number: \"under $2.10 a foot\" is 2.1.", unit: "per_sf_month.", basis: "The lease basis it was said against." },
    }),
    rentFloor: fact.money({
      label: "least rent", columns: { value: searches.rentFloorValue, unit: searches.rentFloorUnit },
      units: ["per_sf_month"] as const, describe: "The lower end of a rent band.",
      say: { value: "The lower end of the rent, a number.", unit: "per_sf_month." },
    }),
    rentAround: flagFact("rent said as around", searches.rentAround, "Said as around: it ranks and rules nothing out."),
    rentStretch: flagFact("rent can stretch", searches.rentStretch, "The rent can stretch."),
    rentTolerancePct: tolerance("rent", searches.rentTolerancePct),
    rentClass: classFact("rent", searches.rentClass),
    // The most a month.
    budget: fact.money({
      label: "most a month", columns: { value: searches.budgetValue, unit: searches.budgetUnit, basis: searches.budgetBasis },
      units: ["per_month"] as const, bases: LEASE_BASES, basesOpen: "lease_basis", describe: "The most the client pays a month.",
      say: { value: "The most a month, a number: \"$20k a month\" is 20000.", unit: "per_month.", basis: "The lease basis it was said against." },
    }),
    budgetAllIn: flagFact("a month all-in", searches.budgetAllIn, "The monthly budget is all-in: base rent and the charges together."),
    budgetAround: flagFact("a month said as around", searches.budgetAround, "Said as around: it ranks and rules nothing out."),
    budgetStretch: flagFact("a month can stretch", searches.budgetStretch, "The monthly budget can stretch for the right one."),
    budgetTolerancePct: tolerance("monthly budget", searches.budgetTolerancePct),
    budgetClass: classFact("monthly budget", searches.budgetClass),
    // A buyer's price.
    price: fact.money({
      label: "most price", columns: { value: searches.priceValue, unit: searches.priceUnit },
      units: ["total"] as const, describe: "A buyer's most for a purchase.",
      say: { value: "The most for a purchase, dollars: \"3.2 million\" is 3200000.", unit: "total." },
    }),
    priceMin: fact.number({ label: "least price", column: searches.priceMin, unit: "usd", describe: "A buyer's least for a purchase, dollars." }),
    priceStretchTo: fact.number({ label: "price can stretch to", column: searches.priceStretchTo, unit: "usd", describe: "How far a buyer's most can stretch, dollars." }),
    priceClass: classFact("price", searches.priceClass),
    // The counts: the least needed, the figure preferred, the class.
    clearHeightFt: fact.number({ label: "clear height", short: "ft clear", column: searches.clearHeightFt, unit: "ft", describe: "The least clear height, feet." }),
    clearHeightPreferFt: fact.number({ label: "clear height preferred", column: searches.clearHeightPreferFt, unit: "ft", describe: "The clear height they would rather have, feet." }),
    clearHeightClass: classFact("clear height", searches.clearHeightClass),
    dockDoors: fact.integer({ label: "dock doors", short: "docks", column: searches.dockDoors, unit: "count", min: 0, describe: "The least dock doors." }),
    dockDoorsPrefer: fact.integer({ label: "dock doors preferred", column: searches.dockDoorsPrefer, unit: "count", min: 0, describe: "The dock doors they would rather have." }),
    dockDoorsClass: classFact("dock doors", searches.dockDoorsClass),
    parkingSpaces: fact.integer({ label: "parking spaces", short: "parking", column: searches.parkingSpaces, unit: "count", min: 0, describe: "The least parking spaces." }),
    parkingPrefer: fact.integer({ label: "parking preferred", column: searches.parkingPrefer, unit: "count", min: 0, describe: "The parking they would rather have." }),
    parkingClass: classFact("parking", searches.parkingClass),
    // Where, and when.
    areas: wordList("towns", searches.towns, "The towns the client will take, each by its name, as said."),
    areasBetween: flagFact("between the two towns", searches.areasBetween, "Between the two towns: the towns in between count too."),
    downtownAreas: wordList("downtown towns", searches.downtownTowns, "The towns said as downtown, each one of the towns."),
    areasClass: classFact("location", searches.areasClass),
    moveInBy: fact.date({ label: "move-in by", short: "in by", column: searches.moveInBy, precision: searches.moveInByPrecision, describe: "The day the client must be in by, YYYY-MM-DD." }),
    // HOW EXACT THE MOVE-IN DAY WAS SAID, AND WHEN (L65, 0172): said with the day ("spring 2027 (said Oct 22)"); written by the search's op.
    moveInByPrecision: fact.enum({ label: "move-in by, exact to", column: searches.moveInByPrecision, vocabulary: DATE_PRECISIONS, describe: "How exact the move-in day was said: day, month, season, quarter or year." }),
    moveInBySaidOn: fact.date({ label: "move-in by, said on", column: searches.moveInBySaidOn, precision: searches.moveInBySaidOnPrecision, describe: "The day he said the move-in day." }),
    // HIS WORDS FOR IT, AND WHETHER IT IS STILL TO BE MADE A DAY (0182): written by the search's op with the day.
    moveInBySaid: fact.text({ label: "move-in by, as said", column: searches.moveInBySaid, maxLength: 200, describe: "His words for the move-in day, exactly as he said them (\"by spring\")." }),
    moveInByConfirm: fact.boolean({ label: "move-in by, to confirm", column: searches.moveInByConfirm, describe: "True while the move-in day is a period still to be made a day." }),
    moveInClass: classFact("move-in", searches.moveInClass),
    // What it is for, what is ruled out, the named needs, and what was said and not used.
    kinds: kindsFact,
    otherKinds: wordList("other kinds of space", searches.otherKindWords, "The kinds of space of his exports chosen to rank, off the one list."),
    uses: wordList("uses", searches.useWords, "Every use the client has, as said."),
    exclusions: wordList("not wanted", searches.notWanted, "What the client does not want, as said."),
    // The place rules and the named needs are rows of their own: SEARCH_PLACE_RULE and SEARCH_FEATURE_NEED below.
    notUsed: wordList("figures not used", searches.figuresNotUsed, "Figures passed that were not in his words, as said back."),
    conflicts: wordList("figures in conflict", searches.figuresInConflict, "Two figures for one need, as said back; neither used."),
    unreadWords: unreadFact,
  }, SEARCH_OWN),
  // The says, the classes and the requirement as it stands are written together by searchParts.ts (writeSearch), in one
  // transaction: the says and classes as rows, the requirement worked out from them into these columns and rows.
  // ITS CLIENT (build-1031 Rule 1C, the desk's ruling 10-30): a client search is always a client's; with no client named the turn asks which.
  links: { required: [["clientContactId"]] },
  // THE SAYS ARE NOT ON ITS CARD (the desk 11-04, rule 9: a stored note printed "search 1744 / deal 422" on screen): what was said each
  // time is how the needs came in, kept and read, never a cell of the card; each need is its own cell.
  display: { hide: { saidSays: "how the needs came in, kept and read; each need is its own cell" } },
  create: {
    required: ["label", "said"],
    forbidden: { status: "a new search is on the book; it is archived and brought back by its own doors", ...forbiddenAll },
  },
  update: {
    forbidden: { status: "a search is archived and brought back by its own doors (scratch that, restore)", ...forbiddenAll },
  },
  search: {
    exclude: {
      sizeAbout: WEIGHED, sizeTolerancePct: WEIGHED, rentAround: WEIGHED, rentStretch: WEIGHED, rentTolerancePct: WEIGHED, rentFloor: WEIGHED,
      budgetAllIn: WEIGHED, budgetAround: WEIGHED, budgetStretch: WEIGHED, budgetTolerancePct: WEIGHED, priceStretchTo: WEIGHED,
      clearHeightPreferFt: WEIGHED, dockDoorsPrefer: WEIGHED, parkingPrefer: WEIGHED, areasBetween: WEIGHED,
      sizeClass: WEIGHED, rentClass: WEIGHED, budgetClass: WEIGHED, priceClass: WEIGHED, clearHeightClass: WEIGHED, dockDoorsClass: WEIGHED,
      parkingClass: WEIGHED, areasClass: WEIGHED, moveInClass: WEIGHED,
    },
  },
});

// ── THE SAYS, THE CLASSES AND THE REQUIREMENT'S ROWS, EACH A ROW OF ITS OWN (0046, 10-19; rule 14) ─────────────────────
// Until 0046 these were JSON on the search (criteria, needs, placeRules, features). Each is a child of the search now, by
// id, in the order it was in (`position`), written only with the search by searchParts.ts in the search's transaction.
// Never deleted (rule 5): a row a later write no longer holds (an undo) is marked `removedAt`.

const searchParent = () => SEARCH as unknown as EntityContract;
/** A list of choices, with what one of them is called (a list fact searched by its type says its items by this name). */
function named<F extends { schema: z.ZodTypeAny }>(f: F, label: string): F {
  part(f.schema, { label });
  return f;
}
const position = (column: Col) => fact.integer({ label: "order", column, unit: "count", min: 0, describe: "Its place in the order it was said." });
const MARKED = "taken off by an undo; kept, never deleted (rule 5)";
const PARTS_ONLY = "written with the client search only (its op open and op add)";

/** ONE SAY ON A CLIENT'S SEARCH, each part of Claude's typed reading in its own column (requirement.ts TypedCriteria). */
export const SEARCH_SAY = defineEntity({
  name: "client_search_say",
  label: "say on a client search", plural: "says on client searches",
  owner: "realestate",
  table: searchSays,
  idColumn: searchSays.id,
  tenantColumn: searchSays.businessId,
  changeKind: "client_search_say",
  labelField: "client", identity: ["client"],
  parent: { fact: "searchId", to: searchParent, read: "whole" },
  removable: { column: searchSays.removedAt, why: MARKED },
  facts: {
    searchId: fact.ref({ label: "client search", column: searchSays.searchId, to: "client_search", describe: "The client search it was said on, by #id." }),
    position: position(searchSays.position),
    // THE CHAT IT WAS SAID IN (0112, #118): written when the say is made, never by a later say.
    threadId: fact.integer({ label: "said in the chat", column: searchSays.threadId, unit: "count", min: 0, describe: "The conversation it was said in, by its number (0: the first chat, from 1ei-a); none: not known." }),
    // WHO MADE THIS SAY (0224, plan 11-03 2.3b): "him" in a chat; none: not known, printed as his.
    madeBy: fact.enum({ label: "made by", column: searchSays.madeBy, vocabulary: ["him"] as const, describe: "him: said in a chat (his login or his chat's thread); none: not known, printed as his." }),
    typed: fact.boolean({ label: "read by Claude", column: searchSays.typed, describe: "false: a say kept before Claude's reading was kept (its words only)." }),
    client: fact.text({ label: "client", column: searchSays.client, maxLength: Number.MAX_SAFE_INTEGER, describe: "Whose needs these are, the client Claude typed, as typed." }),
    unnamed: fact.boolean({ label: "no client named", column: searchSays.unnamed, describe: "Filed with no client's name." }),
    sizeMinSf: fact.number({ label: "least space", column: searchSays.sizeMinSf, unit: "sq_ft", min: 0, describe: "The least square feet said." }),
    sizeMaxSf: fact.number({ label: "most space", column: searchSays.sizeMaxSf, unit: "sq_ft", min: 0, describe: "The most square feet said." }),
    sizeApprox: fact.boolean({ label: "space said as about", column: searchSays.sizeApprox, describe: "The size was said as about." }),
    sizeGives: fact.boolean({ label: "space floor gives", column: searchSays.sizeGives, describe: "An old search's: the floor gives by a tenth." }),
    sizeTolerancePct: fact.number({ label: "space band", column: searchSays.sizeTolerancePct, unit: "percent", min: 0, describe: "The give or take said on the size, percent (0189)." }),
    rentMax: fact.number({ label: "most rent", column: searchSays.rentMax, unit: "usd_per_sf_per_month", min: 0, describe: "The most rent, dollars per square foot a month (the unit of every rent said)." }),
    rentFrom: fact.number({ label: "least rent", column: searchSays.rentFrom, unit: "usd_per_sf_per_month", min: 0, describe: "The lower end of the rent, dollars per square foot a month." }),
    rentStructure: fact.enum({ label: "rent basis", column: searchSays.rentStructure, vocabulary: READ_BASES, open: "lease_basis_said", describe: "The lease structure the rent was said against." }),
    rentApprox: fact.boolean({ label: "rent said as about", column: searchSays.rentApprox, describe: "An old search's: the rent gives by a tenth." }),
    rentAround: fact.boolean({ label: "rent said as around", column: searchSays.rentAround, describe: "Said as around: it ranks and rules nothing out." }),
    rentTolerancePct: fact.number({ label: "rent band", column: searchSays.rentTolerancePct, unit: "percent", min: 0, describe: "The give or take said on the rent, percent (0189): a cap that gives by it." }),
    budgetMax: fact.number({ label: "most a month", column: searchSays.budgetMax, unit: "usd_per_month", min: 0, describe: "The most a month, dollars." }),
    budgetAllIn: fact.boolean({ label: "a month all-in", column: searchSays.budgetAllIn, describe: "The monthly budget is all-in." }),
    budgetStructure: fact.enum({ label: "a month's basis", column: searchSays.budgetStructure, vocabulary: READ_BASES, open: "lease_basis_said", describe: "The lease structure the budget was said against." }),
    budgetApprox: fact.boolean({ label: "a month said as about", column: searchSays.budgetApprox, describe: "An old search's: the budget gives by a tenth." }),
    budgetAround: fact.boolean({ label: "a month said as around", column: searchSays.budgetAround, describe: "Said as around: it ranks and rules nothing out." }),
    priceMin: fact.number({ label: "least price", column: searchSays.priceMin, unit: "usd", min: 0, describe: "A buyer's least, dollars." }),
    priceMax: fact.number({ label: "most price", column: searchSays.priceMax, unit: "usd", min: 0, describe: "A buyer's most, dollars." }),
    priceStretch: fact.number({ label: "price can stretch to", column: searchSays.priceStretch, unit: "usd", min: 0, describe: "How far a buyer's most can stretch, dollars." }),
    stretch: fact.boolean({ label: "can stretch", column: searchSays.stretch, describe: "The money said can stretch." }),
    towns: fact.list({ label: "towns", column: searchSays.towns, item: z.string(), describe: "The towns said, each by its name." }),
    downtown: fact.list({ label: "downtown towns", column: searchSays.downtown, item: z.string(), describe: "The towns said as downtown." }),
    between: fact.boolean({ label: "between the two towns", column: searchSays.between, describe: "Between the two towns." }),
    uses: fact.list({ label: "uses", column: searchSays.uses, item: z.string(), describe: "Every use said, as passed." }),
    kinds: fact.list({ label: "kinds of space", column: searchSays.kinds, item: z.string(), describe: "The kinds of space to rank, as passed." }),
    counted: named(fact.list({ label: "counts said", column: searchSays.counted, item: z.enum(COUNTED), describe: "The needs with a count or a height said, in the order said." }), "count said"),
    clearHeightFt: fact.number({ label: "clear height", column: searchSays.clearHeightFt, unit: "ft", min: 0, describe: "The clear height needed, feet." }),
    clearHeightPreferFt: fact.number({ label: "clear height preferred", column: searchSays.clearHeightPreferFt, unit: "ft", min: 0, describe: "The clear height preferred, feet." }),
    dockDoors: fact.number({ label: "dock doors", column: searchSays.dockDoors, unit: "count", min: 0, describe: "The dock doors needed." }),
    dockDoorsPrefer: fact.number({ label: "dock doors preferred", column: searchSays.dockDoorsPrefer, unit: "count", min: 0, describe: "The dock doors preferred." }),
    parkingSpaces: fact.number({ label: "parking", column: searchSays.parkingSpaces, unit: "count", min: 0, describe: "The parking needed." }),
    parkingPrefer: fact.number({ label: "parking preferred", column: searchSays.parkingPrefer, unit: "count", min: 0, describe: "The parking preferred." }),
    moveIn: fact.date({ label: "move-in by", column: searchSays.moveIn, precision: searchSays.moveInPrecision, describe: "The day they must be in by, YYYY-MM-DD." }),
    notWanted: fact.list({ label: "not wanted", column: searchSays.notWanted, item: z.string(), describe: "What the client does not want, as said." }),
    drops: fact.list({ label: "taken away", column: searchSays.drops, item: z.string(), describe: "Needs and exclusions taken away, by name." }),
    leftOut: fact.list({ label: "figures not used", column: searchSays.leftOut, item: z.string(), describe: "Figures passed that are not in his words." }),
    unsettled: fact.list({ label: "figures in conflict", column: searchSays.unsettled, item: z.string(), describe: "An old search's contradiction, as read back then." }),
  },
  create: { required: ["searchId", "position", "typed"] },
  update: { forbidden: { searchId: "a say stays on its search", position: "a say keeps its place in the order" } },
});

/** The rule and place of a place rule, and an address's point (requirement.ts PlaceRule), as facts over its columns. */
const placeRuleFacts = (t: typeof searchSayPlaceRules | typeof searchPlaceRules) => ({
  position: position(t.position),
  rule: fact.enum({ label: "rule", column: t.rule, vocabulary: PLACE_RULES, describe: "not_south_of, not_north_of, not_east_of, not_west_of or within." }),
  of: fact.text({ label: "place", column: t.of, maxLength: Number.MAX_SAFE_INTEGER, describe: "The town or street address it is of." }),
  miles: fact.number({ label: "miles", column: t.miles, unit: "count", describe: "Within this many miles." }),
  atLat: fact.number({ label: "latitude", column: t.atLat, unit: "count", min: -90, describe: "An address's point, found by code: latitude." }),
  atLon: fact.number({ label: "longitude", column: t.atLon, unit: "count", min: -180, describe: "An address's point, found by code: longitude." }),
});
/** A named need's key, its name as said, the stored counts it is the sum of and the least, as facts over its columns. */
const featureFacts = (t: typeof searchSayFeatures | typeof searchFeatureNeeds) => ({
  position: position(t.position),
  key: fact.text({ label: "need", column: t.key, maxLength: 160, describe: "The need's key: one of the named features (grade-door, hood...) or its own name." }),
  label: fact.text({ label: "name", column: t.label, maxLength: Number.MAX_SAFE_INTEGER, describe: "Its name as said back." }),
  countedFrom: named(fact.list({ label: "counted from", column: t.countedFrom, item: z.enum(COUNTED_FROM), describe: "The stored counts of his listings it is the sum of." }), "count it is the sum of"),
  atLeast: fact.number({ label: "at least", column: t.atLeast, unit: "count", min: 0, describe: "The least those counts must come to." }),
  field: fact.text({ label: "field it is checked on", column: t.field, maxLength: 160, describe: "Tied to a field of his listings: a listing column's name, or a field on file by its key." }),
  test: fact.enum({ label: "how it is checked", column: t.test, vocabulary: FIELD_TESTS, describe: "match, at_least, at_most, within_days, present or lease_through." }),
  valueNumber: fact.number({ label: "the figure it needs", column: t.valueNumber, unit: "count", min: Number.MIN_SAFE_INTEGER, describe: "The figure it is checked against, in the field's own unit (days for within_days)." }),
  valueText: fact.text({ label: "the value it needs", column: t.valueText, maxLength: Number.MAX_SAFE_INTEGER, describe: "The value it is matched against, as stored on the field." }),
  valueBool: fact.boolean({ label: "whether it needs it", column: t.valueBool, describe: "The yes or no it is matched against." }),
  valueDate: fact.date({ label: "the day it needs", column: t.valueDate, precision: t.valueDatePrecision, describe: "The day it is checked against, YYYY-MM-DD (lease_through, 0211)." }),
  valueDatePrecision: fact.enum({ label: "how exact that day is", column: t.valueDatePrecision, vocabulary: TIE_DAY_PRECISIONS, describe: "day, month, season, quarter, half, third or year (the period's first day kept; 0215)." }),
});

/** A PLACE RULE SAID IN ONE SAY. */
export const SEARCH_SAY_PLACE_RULE = defineEntity({
  name: "client_search_say_place_rule",
  label: "place rule said", plural: "place rules said",
  owner: "realestate",
  table: searchSayPlaceRules,
  idColumn: searchSayPlaceRules.id,
  tenantColumn: searchSayPlaceRules.businessId,
  changeKind: "client_search_say_place_rule",
  labelField: "of", identity: ["of"],
  parent: { fact: "sayId", to: () => SEARCH_SAY as unknown as EntityContract, read: "whole" },
  removable: { column: searchSayPlaceRules.removedAt, why: MARKED },
  facts: { sayId: fact.ref({ label: "say", column: searchSayPlaceRules.sayId, to: "client_search_say", describe: "The say it was said in, by #id." }), ...placeRuleFacts(searchSayPlaceRules) },
  create: { required: ["sayId", "position", "rule", "of"] },
  update: { forbidden: { sayId: "a rule stays on its say", position: "a rule keeps its place in the order" } },
});

/** A NAMED NEED SAID IN ONE SAY. */
export const SEARCH_SAY_FEATURE = defineEntity({
  name: "client_search_say_feature",
  label: "named need said", plural: "named needs said",
  owner: "realestate",
  table: searchSayFeatures,
  idColumn: searchSayFeatures.id,
  tenantColumn: searchSayFeatures.businessId,
  changeKind: "client_search_say_feature",
  labelField: "label", identity: ["label"],
  parent: { fact: "sayId", to: () => SEARCH_SAY as unknown as EntityContract, read: "whole" },
  removable: { column: searchSayFeatures.removedAt, why: MARKED },
  facts: { sayId: fact.ref({ label: "say", column: searchSayFeatures.sayId, to: "client_search_say", describe: "The say it was said in, by #id." }), ...featureFacts(searchSayFeatures) },
  create: { required: ["sayId", "position", "key", "label"] },
  update: { forbidden: { sayId: "a need stays on its say", position: "a need keeps its place in the order" } },
});

/** EACH NEED'S CLASS ON A CLIENT'S SEARCH, by the need's code, a later say winning. */
export const SEARCH_NEED_CLASS = defineEntity({
  name: "client_search_need_class",
  label: "class of a need", plural: "classes of the needs",
  owner: "realestate",
  table: searchNeedClasses,
  idColumn: searchNeedClasses.id,
  tenantColumn: searchNeedClasses.businessId,
  changeKind: "client_search_need_class",
  labelField: "need", identity: ["need"],
  parent: { fact: "searchId", to: searchParent, read: "whole" },
  removable: { column: searchNeedClasses.removedAt, why: MARKED },
  facts: {
    searchId: fact.ref({ label: "client search", column: searchNeedClasses.searchId, to: "client_search", describe: "The client search, by #id." }),
    position: position(searchNeedClasses.position),
    need: fact.text({ label: "need", column: searchNeedClasses.need, maxLength: 200, describe: "The need's code: sizeSf, rentPerSf, location, feature:grade-door..." }),
    class: fact.enum({ label: "how much it matters", column: searchNeedClasses.class, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown." }),
  },
  create: { required: ["searchId", "position", "need", "class"] },
  update: { forbidden: { searchId: "a class stays on its search", position: "a class keeps its place", need: "another need is another class" } },
});

/** A PLACE RULE OF THE REQUIREMENT AS IT STANDS, worked out from the says. */
export const SEARCH_PLACE_RULE = defineEntity({
  name: "client_search_place_rule",
  label: "place rule", plural: "place rules",
  owner: "realestate",
  table: searchPlaceRules,
  idColumn: searchPlaceRules.id,
  tenantColumn: searchPlaceRules.businessId,
  changeKind: "client_search_place_rule",
  labelField: "of", identity: ["of"],
  parent: { fact: "searchId", to: searchParent, read: "whole" },
  removable: { column: searchPlaceRules.removedAt, why: MARKED },
  facts: { searchId: fact.ref({ label: "client search", column: searchPlaceRules.searchId, to: "client_search", describe: "The client search, by #id." }), ...placeRuleFacts(searchPlaceRules) },
  create: { required: ["searchId", "position", "rule", "of"] },
  update: { forbidden: { searchId: PARTS_ONLY, position: PARTS_ONLY } },
});

/** A NAMED NEED OF THE REQUIREMENT AS IT STANDS, worked out from the says, with its class. */
export const SEARCH_FEATURE_NEED = defineEntity({
  name: "client_search_feature_need",
  label: "named need", plural: "named needs",
  owner: "realestate",
  table: searchFeatureNeeds,
  idColumn: searchFeatureNeeds.id,
  tenantColumn: searchFeatureNeeds.businessId,
  changeKind: "client_search_feature_need",
  labelField: "label", identity: ["label"],
  parent: { fact: "searchId", to: searchParent, read: "whole" },
  removable: { column: searchFeatureNeeds.removedAt, why: MARKED },
  facts: {
    searchId: fact.ref({ label: "client search", column: searchFeatureNeeds.searchId, to: "client_search", describe: "The client search, by #id." }),
    ...featureFacts(searchFeatureNeeds),
    class: { ...fact.enum({ label: "how much it matters", column: searchFeatureNeeds.class, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown (asked of the client, never scored)." }), ownOf: "this feature need's own class; a need class row's is that need's" },
  },
  create: { required: ["searchId", "position", "key", "label", "class"] },
  update: { forbidden: { searchId: PARTS_ONLY, position: PARTS_ONLY } },
});

/** Every child contract of a client search, for the module to register. */
export const SEARCH_CHILDREN = [SEARCH_SAY, SEARCH_SAY_PLACE_RULE, SEARCH_SAY_FEATURE, SEARCH_NEED_CLASS, SEARCH_PLACE_RULE, SEARCH_FEATURE_NEED];

type Cls = (typeof NEED_CLASSES)[number];
type Money<U extends string> = { value: number; unit: U; basis?: LeaseBasis | null } | null;
/** THE REQUIREMENT AS IT STANDS, typed, as the contract's facts hold it (projection facts); null: not said. */
export type RequirementFacts = {
  sizeMinSf: number | null; sizeMaxSf: number | null; sizeAbout: boolean | null; sizeTolerancePct: number | null; sizeClass: Cls | null;
  rent: Money<"per_sf_month">; rentFloor: Money<"per_sf_month">; rentAround: boolean | null; rentStretch: boolean | null; rentTolerancePct: number | null; rentClass: Cls | null;
  budget: Money<"per_month">; budgetAllIn: boolean | null; budgetAround: boolean | null; budgetStretch: boolean | null; budgetTolerancePct: number | null; budgetClass: Cls | null;
  price: Money<"total">; priceMin: number | null; priceStretchTo: number | null; priceClass: Cls | null;
  clearHeightFt: number | null; clearHeightPreferFt: number | null; clearHeightClass: Cls | null;
  dockDoors: number | null; dockDoorsPrefer: number | null; dockDoorsClass: Cls | null;
  parkingSpaces: number | null; parkingPrefer: number | null; parkingClass: Cls | null;
  areas: string[] | null; areasBetween: boolean | null; downtownAreas: string[] | null; areasClass: Cls | null;
  moveInBy: string | null; moveInClass: Cls | null;
  /** How exact the move-in day was said, and when (L65/L148, 0172): read beside it, never its own requirement. */
  moveInByPrecision?: string | null; moveInBySaidOn?: string | null;
  kinds: Array<(typeof USE_KINDS)[number]> | null; otherKinds: string[] | null; uses: string[] | null; exclusions: string[] | null;
  placeRules: PlaceRule[] | null; features: Array<z.infer<typeof FEATURE_NEED>> | null;
  notUsed: string[] | null; conflicts: string[] | null; unreadWords: string | null;
};
/**
 * The requirement's facts as a projection holds them, typed. Pure. A search's own projection holds its place rules and
 * named needs only once searchParts.ts has put its rows with it (withParts); a document's copy holds them itself.
 */
export function requirementOfFacts(f: Record<string, unknown>): RequirementFacts {
  const t = Object.fromEntries(REQUIREMENT_FACTS.map((k) => [k, f[k] ?? null])) as RequirementFacts;
  // The move-in day's precision and the day it was said ride with it, so it is said as he said it (L148).
  return { ...t, moveInByPrecision: (f.moveInByPrecision as string | null) ?? null, moveInBySaidOn: f.moveInBySaidOn == null ? null : String(f.moveInBySaidOn).slice(0, 10) };
}

type Crit = ReadCriterion & { tolerance?: number; mustHave?: boolean; flexible?: boolean };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const yes = (v: unknown): true | null => (v === true ? true : null);
const list = <T,>(v: T[] | undefined | null): T[] | null => (v && v.length ? v : null);
const pct = (t: unknown): number | null => (typeof t === "number" ? Math.round(t * 1000) / 10 : null);
const omitArea = (c: TypedCriteria | null): TypedCriteria | null => {
  if (!c) return c;
  const { area: _a, ...rest } = c;
  return rest;
};
/** A need's class in a reading with the classes applied: unknown when it is asked, else by what the reading made of it. */
function classIn(r: ReadRequirement, attribute: string): Cls | null {
  if ((r.asks ?? []).some((c) => c.attribute === attribute)) return "unknown";
  const c = (r.criteria as Crit[]).find((x) => x.attribute === attribute);
  return !c ? null : c.mustHave ? "must" : c.flexible ? "flexible" : "preference";
}

/**
 * THE REQUIREMENT AS IT STANDS, FROM THE SAYS (pure): the reader's own reading of them (readRequirement: a later say wins
 * per need, a drop takes a need away, one end of a size said again keeps the other, a class later wins), each part of each
 * need typed: its figures, how it was said (about, around, all-in, can stretch), how far a must gives, and its class. The
 * towns are kept as said; the place rules apply to them on every read, as the reader does. Throws on a value the reader
 * holds that has no typed place (a lease structure off the list, a budget not read back as its figure): our fault, said.
 */
export function requirementFactsOf(req: Requirement): RequirementFacts {
  const r = readRequirement(req);
  // The same says without their place rules: the towns as said, and each need in the order it was first said.
  const bare = readRequirement({ criteria: (req.criteria ?? []).map(omitArea), needs: {}, said: req.said });
  const cOf = (a: string) => [...(r.criteria as Crit[]), ...((r.asks ?? []) as Crit[])].find((c) => c.attribute === a);
  const basis = (s: unknown): LeaseBasis | null => {
    if (s == null) return null;
    // A basis of his business's own (item 10) is the same word on both lists: kept as written.
    return (BASIS_OF[String(s)] ?? String(s)) as LeaseBasis;
  };
  const size = cOf("sizeSf");
  const rent = cOf("rentPerSf");
  const budget = cOf("monthlyBudget");
  const says = (req.criteria ?? []).filter((c): c is TypedCriteria => c != null);
  const lastBudget = budget ? [...says].reverse().find((s) => s.budget)?.budget : undefined;
  let budgetStretch: true | null = null;
  if (budget) {
    if (!lastBudget) throw new Error("a monthly budget on a client search has no figure in its says");
    const allIn = !!budget.allIn;
    if (budget.required === budgetShown(lastBudget.max, allIn, true)) budgetStretch = true;
    else if (budget.required !== budgetShown(lastBudget.max, allIn, false)) throw new Error("a monthly budget on a client search is not read back as its figure");
  }
  const price = cOf("salePrice");
  const counted = (a: string) => cOf(a);
  const loc = (bare.criteria as Crit[]).find((c) => c.attribute === "location");
  const kindsAll = r.kinds ?? [];
  const onList = (k: string) => (USE_KINDS as readonly string[]).indexOf(k) >= 0;
  const features = (bare.criteria as Crit[]).filter((c) => c.attribute.startsWith("feature:")).map((c) => {
    const cls = classIn(r, c.attribute);
    if (!cls) return null;
    return {
      key: c.attribute.slice(8), label: c.label,
      ...(c.sumOf?.length ? { countedFrom: c.sumOf as Array<(typeof COUNTED_FROM)[number]> } : {}),
      ...(c.sumAtLeast != null ? { atLeast: c.sumAtLeast } : {}),
      ...partsOfTie(c.tie),
      class: cls,
    };
  }).filter((x): x is NonNullable<typeof x> => x != null);
  const ch = counted("clearHeightFt"), dd = counted("dockDoors"), pk = counted("parkingSpaces");
  return {
    sizeMinSf: size?.direction === "higher" ? num(size.required) : null,
    sizeMaxSf: size?.direction === "higher" ? num(size.upTo) : num(size?.required),
    sizeAbout: yes(size?.approx), sizeTolerancePct: pct(size?.tolerance), sizeClass: classIn(r, "sizeSf"),
    rent: rent && num(rent.required) != null ? { value: rent.required as number, unit: "per_sf_month", basis: basis(rent.structure) } : null,
    rentFloor: rent && num(rent.atLeast) != null ? { value: rent.atLeast as number, unit: "per_sf_month" } : null,
    rentAround: yes(rent?.around), rentStretch: yes(rent?.stretch), rentTolerancePct: pct(rent?.tolerance), rentClass: classIn(r, "rentPerSf"),
    budget: budget && lastBudget ? { value: lastBudget.max, unit: "per_month", basis: basis(budget.structure) } : null,
    budgetAllIn: yes(budget?.allIn), budgetAround: yes(budget?.around), budgetStretch, budgetTolerancePct: pct(budget?.tolerance), budgetClass: classIn(r, "monthlyBudget"),
    price: price && num(price.required) != null ? { value: price.required as number, unit: "total" } : null,
    priceMin: num(price?.atLeast), priceStretchTo: num(price?.stretchTo), priceClass: classIn(r, "salePrice"),
    clearHeightFt: num(ch?.required), clearHeightPreferFt: num(ch?.preferred), clearHeightClass: classIn(r, "clearHeightFt"),
    dockDoors: num(dd?.required), dockDoorsPrefer: num(dd?.preferred), dockDoorsClass: classIn(r, "dockDoors"),
    parkingSpaces: num(pk?.required), parkingPrefer: num(pk?.preferred), parkingClass: classIn(r, "parkingSpaces"),
    areas: list(loc?.cities), areasBetween: yes(loc?.between), downtownAreas: list(loc?.downtown), areasClass: classIn(r, "location"),
    moveInBy: typeof cOf("availableBy")?.by === "string" && isIsoDay(cOf("availableBy")!.by) ? cOf("availableBy")!.by! : null, moveInClass: classIn(r, "availableBy"),
    // How exact it was said, in the same write as the day (T6, 11-02); none read: the precision on file stays as it is (rule 5).
    ...(cOf("availableBy")?.byPrecision ? { moveInByPrecision: cOf("availableBy")!.byPrecision! } : {}),
    kinds: list(kindsAll.filter(onList) as Array<(typeof USE_KINDS)[number]>), otherKinds: list(kindsAll.filter((k) => !onList(k))),
    uses: list(r.uses), exclusions: list(r.exclusions), placeRules: list(r.area),
    features: list(features), notUsed: list(r.dropped), conflicts: list(r.conflicts), unreadWords: r.asWritten ?? null,
  };
}

/**
 * THE READING OF A REQUIREMENT, FROM ITS TYPED FACTS (pure): what scoring and every reader of a stored search score and say
 * by, made from the columns alone; the says are not read. Each need is made as the reader makes it (requirement.ts: the same
 * builders for the towns, the move-in day and a monthly budget's words), the place rules applied to the towns, then its
 * class: a must rules out (giving by its tolerance), a preference and a flexible need rank, an unknown is asked of the
 * client and never scored. The needs come in one order: size, rent, a month, price, clear height, dock doors, parking,
 * location, move-in, then the named needs as first said.
 */
export function readingOfFacts(t: RequirementFacts): ReadRequirement {
  const criteria: Crit[] = [];
  const asks: Crit[] = [];
  const add = (cls: Cls | null, base: Crit, tolPct: number | null = null) => {
    if (!cls) return;
    if (cls === "unknown") { asks.push(base); return; }
    if (cls === "must") criteria.push({ ...base, mustHave: true, ...(tolPct != null ? { tolerance: tolPct / 100 } : {}) });
    else criteria.push({ ...base, ...(cls === "flexible" ? { flexible: true } : {}) });
  };
  if (t.sizeClass) {
    add(t.sizeClass, t.sizeMinSf != null
      ? { attribute: "sizeSf", label: "size", direction: "higher", weight: 3, required: t.sizeMinSf, ...(t.sizeMaxSf != null ? { upTo: t.sizeMaxSf } : {}), ...(t.sizeAbout ? { approx: true } : {}) }
      : { attribute: "sizeSf", label: "size", direction: "lower", weight: 3, required: t.sizeMaxSf as number, ...(t.sizeAbout ? { approx: true } : {}) }, t.sizeTolerancePct);
  }
  if (t.rentClass && t.rent) {
    add(t.rentClass, {
      attribute: "rentPerSf", label: "rent per square foot", direction: "lower", weight: 3, required: t.rent.value,
      ...(t.rentFloor ? { atLeast: t.rentFloor.value } : {}), ...(t.rent.basis ? { structure: STRUCTURE_OF[t.rent.basis] ?? t.rent.basis } : {}),
      ...(t.rentStretch ? { stretch: true } : {}), ...(t.rentAround ? { around: true } : {}),
    }, t.rentTolerancePct);
  }
  if (t.budgetClass && t.budget) {
    add(t.budgetClass, {
      attribute: "monthlyBudget", label: "monthly budget", direction: "lower", weight: 3, required: budgetShown(t.budget.value, !!t.budgetAllIn, !!t.budgetStretch),
      ...(t.budget.basis ? { structure: STRUCTURE_OF[t.budget.basis] ?? t.budget.basis } : {}), ...(t.budgetAllIn ? { allIn: true } : {}), ...(t.budgetAround ? { around: true } : {}),
    }, t.budgetTolerancePct);
  }
  if (t.priceClass) {
    add(t.priceClass, {
      attribute: "salePrice", label: "price", direction: "lower", weight: 3,
      ...(t.price ? { required: t.price.value } : {}), ...(t.priceMin != null ? { atLeast: t.priceMin } : {}), ...(t.priceStretchTo != null ? { stretchTo: t.priceStretchTo } : {}),
    });
  }
  for (const [attribute, label, weight, value, prefer, cls] of [
    ["clearHeightFt", "clear height", 2, t.clearHeightFt, t.clearHeightPreferFt, t.clearHeightClass],
    ["dockDoors", "dock doors", 2, t.dockDoors, t.dockDoorsPrefer, t.dockDoorsClass],
    ["parkingSpaces", "parking", 1, t.parkingSpaces, t.parkingPrefer, t.parkingClass],
  ] as const) {
    // A need whose fact is a count (its unit on this contract): present or absent with no figure, at least it with one (Criterion.count).
    const count = (SEARCH.facts[attribute] as { unit?: string }).unit === "count";
    add(cls, { attribute, label, direction: "higher", weight, ...(value != null ? { required: value } : {}), ...(prefer != null ? { preferred: prefer } : {}), ...(count ? { count: true } : {}) });
  }
  if (t.areasClass && t.areas?.length) {
    const loc = locationCriterion(t.areas, !!t.areasBetween, t.downtownAreas ?? []);
    add(t.areasClass, t.placeRules?.length ? townsUnderRules(loc, t.placeRules) : loc);
  }
  if (t.moveInClass && t.moveInBy) add(t.moveInClass, moveInCriterion(t.moveInBy, t.moveInByPrecision, t.moveInBySaidOn));
  // The kinds of space their use is, each from the one list: a must, judged against a listing's typed kinds (Stable 1.0 item 2).
  if (t.kinds?.length) criteria.push(kindsCriterion(t.kinds));
  for (const f of t.features ?? []) {
    const tie = tieOfNeed(f);
    if (tie) { add(f.class, tiedCriterion(f.key, f.label, tie)); continue; }
    add(f.class, { attribute: `feature:${f.key}`, label: f.label, direction: "match", weight: 1, required: f.label, ...(f.countedFrom?.length ? { sumOf: f.countedFrom } : {}), ...(f.atLeast != null ? { sumAtLeast: f.atLeast } : {}) });
  }
  const kinds = [...(t.kinds ?? []), ...(t.otherKinds ?? [])];
  return {
    criteria, dropped: t.notUsed ?? [], notUnderstood: [],
    ...(t.conflicts?.length ? { conflicts: t.conflicts } : {}),
    ...(t.exclusions?.length ? { exclusions: t.exclusions } : {}),
    ...(t.uses?.length ? { use: t.uses.join(" or "), uses: t.uses } : {}),
    ...(kinds.length ? { kinds } : {}),
    ...(t.placeRules?.length ? { area: t.placeRules } : {}),
    ...(asks.length ? { asks } : {}),
    ...(t.unreadWords ? { asWritten: t.unreadWords } : {}),
  };
}

/** The requirement's facts kept in the search's columns, as the contract's flat fields, each checked against its own field's schema. */
export function requirementFields(t: RequirementFacts): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const k of COLUMN_FACTS) {
    const v = t[k];
    const f = SEARCH.facts[k];
    if (f.kind === "money") {
      const m = v as { value: number; unit: string; basis?: string | null } | null;
      fields[`${k}Value`] = m?.value ?? null;
      fields[`${k}Unit`] = m?.unit ?? null;
      if (f.columns.basis) fields[`${k}Basis`] = m?.basis ?? null;
    } else fields[k] = v;
  }
  for (const [name, v] of Object.entries(fields)) {
    if (v == null) continue;
    // A worked-out value not of its fact's type is our fault, never written: thrown, so the write fails whole and is said.
    const ok = SEARCH.fields[name].schema.safeParse(v);
    if (!ok.success) throw new Error(`the ${SEARCH.fieldLabel(name)} worked out for a client search is not of its type (${ok.error.issues[0]?.message ?? "no"})`);
  }
  return fields;
}

/** The requirement's facts kept in the searches columns, by column key (the copy writes these too). Pure. */
export function columnsOfFacts(t: RequirementFacts): Record<string, unknown> {
  const cols: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(requirementFields(t))) cols[SEARCH.fields[name].key] = v;
  return cols;
}

/** The kind of door each stored door count is (requirement.ts SUMMABLE's names to the listing's door kinds). */
const DOOR_OF_COUNT: Partial<Record<(typeof COUNTED_FROM)[number], (typeof DOOR_KINDS)[number]>> = { "dock doors": "dock_high", "grade doors": "grade_level" };
/** The named needs, by their typed key, that are one of a listing's typed parts: the door kind each is. */
const DOOR_OF_FEATURE: Partial<Record<(typeof FEATURE_KEYS)[number], (typeof DOOR_KINDS)[number]>> = { "grade-door": "grade_level" };
/** The listing's filter of each door kind's count (its own typed column, entities/listing.ts; step 6). */
const DOOR_FILTER: Record<(typeof DOOR_KINDS)[number], string> = {
  dock_high: "spaceDoorsDockHighMin", grade_level: "spaceDoorsGradeLevelMin", drive_in: "spaceDoorsDriveInMin", rail: "spaceDoorsRailMin",
};

/**
 * A named need as the listing contract's filter (its generated name and value), or null when no typed part of a listing
 * holds it. By the need's typed key (a grade-level door) or the ONE stored count it is the sum of (dock doors, grade doors,
 * parking), at least its figure (one door when none was said). A need summed from two counts has no one filter. Pure.
 */
export function listingFilterOfNeed(f: z.infer<typeof FEATURE_NEED>): [string, unknown] | null {
// rule4-ok: a feature need with no count said asks for one of it: the need's own words, not a record value
  const least = f.atLeast ?? 1;
  const from = f.countedFrom ?? [];
  if (from.length === 1) {
    if (from[0] === "parking") return f.atLeast != null ? ["parkingSpacesMin", f.atLeast] : null;
    const kind = DOOR_OF_COUNT[from[0]];
    return kind ? [DOOR_FILTER[kind], least] : null;
  }
  if (from.length > 1) return null;
  const kind = DOOR_OF_FEATURE[f.key as (typeof FEATURE_KEYS)[number]];
  return kind ? [DOOR_FILTER[kind], least] : null;
}

/**
 * THE SEARCH, RUN AGAINST HIS LISTINGS THROUGH THE LISTING'S OWN SEARCH (pure): each MUST of the requirement as the listing
 * contract's filter of the same fact (LISTING.searchShape), with its give, as scoring rules out: the space size range, the
 * asking within the most rent per SF a month (or, for a buyer, the most price, up to what it can stretch to), available on
 * or before the move-in day, and at least the clear height, dock-high doors and parking. Nothing that only ranks is a
 * filter: a preference, a flexible need, a rent said as around, the kinds of space (they rank and rule nothing out). What
 * has no listing filter (the towns, a monthly budget, the named needs, the place rules, what is not wanted) and what only
 * ranks are named, never dropped unseen.
 */
export function listingFilterOf(t: RequirementFacts): { filter: Record<string, unknown>; notSearched: string[]; ranksOnly: string[] } {
  const filter: Record<string, unknown> = {};
  const notSearched: string[] = [];
  const ranksOnly: string[] = [];
  const must = (c: Cls | null, label: string) => {
    if (c === "must") return true;
    if (c) ranksOnly.push(label);
    return false;
  };
  const give = (p: number | null) => (p ?? 0) / 100;
  if (must(t.sizeClass, "space")) {
    const g = give(t.sizeTolerancePct);
    if (t.sizeMinSf != null) filter.spaceSfMin = Math.round(t.sizeMinSf * (1 - g));
    const cap = t.sizeMaxSf ?? (t.sizeAbout && g && t.sizeMinSf != null ? t.sizeMinSf : null);
    if (cap != null) filter.spaceSfMax = Math.round(cap * (1 + g));
  }
  if (t.rent && !t.rentAround && must(t.rentClass, "rent")) {
    filter.askingValueMax = Math.round(t.rent.value * (1 + give(t.rentTolerancePct)) * 10000) / 10000;
    filter.askingUnit = t.rent.unit;
  } else if (t.rent && t.rentAround && t.rentClass) ranksOnly.push("rent");
  if (!t.rent && must(t.priceClass, "price") && (t.price || t.priceMin != null)) {
    filter.askingUnit = "total";
// rule4-ok: his stretch is the cap when he said one, else his price: both his own words
    if (t.price) filter.askingValueMax = t.priceStretchTo ?? t.price.value;
    if (t.priceMin != null) filter.askingValueMin = t.priceMin;
  }
  if (t.moveInBy && must(t.moveInClass, "move-in")) filter.availableOnMax = t.moveInBy;
  if (t.clearHeightFt != null && must(t.clearHeightClass, "clear height")) filter.clearHeightFtMin = t.clearHeightFt;
  if (t.dockDoors != null && must(t.dockDoorsClass, "dock doors")) filter[DOOR_FILTER.dock_high] = t.dockDoors;
  if (t.parkingSpaces != null && must(t.parkingClass, "parking")) filter.parkingSpacesMin = t.parkingSpaces;
  if (t.kinds?.length || t.otherKinds?.length) ranksOnly.push("kinds of space");
  if (t.areas?.length) notSearched.push("towns");
  if (t.budget && t.budgetClass) notSearched.push("most a month");
  if (t.placeRules?.length) notSearched.push("place rules");
  if (t.exclusions?.length) notSearched.push("what is not wanted");
  // A NAMED NEED THAT IS A LISTING FACT IS SEARCHED BY IT (by its typed key or the one stored count it is the sum of, never
  // by its name's words): a grade-level door, or a need counted from one kind of door or from parking.
  for (const f of t.features ?? []) {
    if (f.class === "unknown") continue;
    const by = listingFilterOfNeed(f);
    if (!by) { notSearched.push(f.label); continue; }
    if (f.class !== "must") { ranksOnly.push(f.label); continue; }
    const [name, value] = by;
    // One filter of one name: a second kind of door is not searched beside the first, and is said.
    if (filter[name] !== undefined) { notSearched.push(f.label); continue; }
    filter[name] = value;
  }
  return { filter, notSearched, ranksOnly: Array.from(new Set(ranksOnly)) };
}

/**
 * A DOCUMENT'S COPY OF THE CLIENT'S NEEDS (G3.11): from 10-17 a survey or a client page keeps the requirement as its columns
 * held it when it was made (`{ typed }`). A document made before keeps the says it kept, and is left as it is (it is what
 * was sent): read by its own shape, worked out once by the same contract function the store writes the columns with.
 */
export type RequirementCopy = { typed: RequirementFacts };
export const copyOfRequirement = (t: RequirementFacts): RequirementCopy => ({ typed: t });
/** A document's copy, read by its shape; `classed`: the copy holds Claude's classes (one made before 10-05 has none). Null: none kept. Pure. */
export function factsOfCopy(v: unknown): { facts: RequirementFacts; classed: boolean } | null {
  const typed = v && typeof v === "object" ? (v as { typed?: unknown }).typed : undefined;
  if (typed && typeof typed === "object") return { facts: requirementOfFacts(typed as Record<string, unknown>), classed: true };
  const old = requirementOf(v);
  return old ? { facts: requirementFactsOf(old), classed: Object.keys(old.needs ?? {}).length > 0 } : null;
}
/** A document's copy as its reading; null when none is kept. Pure. */
export const readingOfCopy = (v: unknown): ReadRequirement | null => {
  const c = factsOfCopy(v);
  return c ? readingOfFacts(c.facts) : null;
};
/** The same requirement, value for value (facts read back from jsonb in another key order are the same). Pure. */
export const sameRequirementFacts = (a: RequirementFacts | null | undefined, b: RequirementFacts | null | undefined): boolean =>
  !!a && !!b && sameValue(a, b);
