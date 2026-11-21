/**
 * HIS MARKET, ONE CONTRACT PER TABLE (G3.14b, 10-17): the listings his market exports and reports hold (`listings`, one
 * row per listing), what each file said of each listing (`listingHistory`, one row per file and listing: the listing's
 * history), and the signed leases and closed sales of his comps files (`comps`).
 *
 * ONE DEFINITION OF EACH FIELD (the owner's lifecycle rule 1, 10-20): every part of a listing's reading is declared once, as a
 * fact, in readingFacts below, for both tables (a listing, and each file's reading of it: the same names, labels, units and
 * lines; a column's own type and length decide integer or figure and the longest text). Everything else is made from it:
 * the names a file's column may be given (COLUMN_NAMES: the facts a file states), the reading's type (ListingFieldsTyped),
 * the listing's typed values and its history's, what the import writes, the ranking's option and the fields a need may be
 * tied to. A fact added there is a column name, a part of the reading, a column saved, read back and compared; his own
 * fields (customFields.ts) need no line here at all. A name that is neither is refused out loud, never dropped.
 *
 * The import (listingsTable.ts writeReportRows -> writeFileRows, compsStore.ts) writes through these stores only, one change set per row; a row
 * a later read no longer has is MARKED (removedAt), never deleted (rule 5). Every reader reads the typed rows through the
 * stores; nothing reads a file's text for its listings again.
 */
import { z } from "zod";
import { sql } from "drizzle-orm";
import { comps, listingCells, listingHistory, listings } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { asCopies, fact, part, type Col, type Unit } from "../../../entities/facts";
import { READ_BASES, USE_KINDS } from "./vocabularies";
import { CONTIG_OF, EXTRA, PIPELINE, RENT_UNITS } from "../uploadV2/handback";
import { DATE_PRECISIONS } from "../../../entities/datePrecision";
import { listingWordsNow } from "../../../entities/follows";
import { addressKeyOf } from "../identity";

/** Why a listing's street key is never passed, searched or shown: code derives it with its building (0196, build-1031 Rule 1C). */
const STREET_KEY = "made from its own address with its building, never given";

/** A space's facts whose home is its building (build-1031 Rule 5, the desk 10-30): the building's own fact each is a copy of. */
const ON_BUILDING: Record<string, string> = { town: "property.city", zip: "property.postalCode", buildingSf: "property.buildingSf", yearBuilt: "property.yearBuilt" };

const WHOLE = Number.MAX_SAFE_INTEGER;
const FROM_FILE = "kept from the file's row; not a filter";
const READ_FROM_FILES = "written only by the import of his files: what a file states, never his own words";

type ListingTable = typeof listings | typeof listingHistory;
/** A column's longest text: its own length (a varchar), else whole. Read off the table's own declaration. Pure. */
const lengthOf = (c: Col): number => (c as unknown as { length?: number }).length ?? WHOLE;
/** Whether a column keeps whole numbers (an integer column), read off the table's own declaration. Pure. */
const wholeColumn = (c: Col): boolean => (c as unknown as { columnType?: string }).columnType === "PgInteger";

/** Where a report's row stands in its report, each its own fact (report<Part>): the Market Report Reader's own placing. */
const REPORT_PLACE = { page: "reportPage", listing: "reportListing", place: "reportPlace" } as const;
export type ReportPlace = Partial<Record<keyof typeof REPORT_PLACE, string | null>>;

/**
 * EVERY PART OF A LISTING'S READING, DECLARED ONCE, FOR EITHER TABLE (the owner's lifecycle rule 1). `stated`: what a file's
 * column states (each one a column name: COLUMN_NAMES); `perMonth` and `asRead`: what the import works out from them (the
 * rents per SF per month, the unit the file quoted, what a word was said to mean, the largest contiguous size); `kept`: the
 * import's own (which reading wrote it, where in a report it stands); `marks`: his own marks and the files it is in, never
 * a file's value. `onListing`: the listing's table, whose words facts are searched whole.
 */
function readingFacts(t: ListingTable, onListing: boolean) {
  const c = (k: string): Col => (t as unknown as Record<string, Col>)[k];
  const words = (k: string, label: string, describe: string, searched?: "whole") =>
    fact.text({ label, column: c(k), maxLength: lengthOf(c(k)), ...(onListing && searched ? { match: searched } : {}), describe });
  const figure = (k: string, label: string, unit: Unit, describe: string) =>
    wholeColumn(c(k)) ? fact.integer({ label, column: c(k), unit, min: 0, describe }) : fact.number({ label, column: c(k), unit, min: 0, describe });
  // Hotfix 11-03: zod's own email pattern has lookaheads, which Anthropic refuses in a tool's schema (every turn failed); this pattern has none.
  const emailOf = (k: string, label: string, describe: string) =>
    ({ ...words(k, label, describe), schema: z.string().trim().toLowerCase().email({ pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ }).max(lengthOf(c(k))).describe(describe) });
  const said = (k: string, label: string, describe: string) => fact.words({ label, column: c(k), maxLength: WHOLE, notFor: [], describe });
  const stated = {
    address: words("address", "address", "The listing's address, as the file writes it.", "whole"),
    town: words("town", "town", "The listing's town.", "whole"),
    zip: words("zip", "ZIP code", "The listing's ZIP code.", "whole"),
    spaceUse: words("spaceUse", "space use", "The file's space-use word, as written.", "whole"),
    spaceUseKinds: fact.list({ label: "kinds of space", column: c("spaceUseKinds"), item: z.enum(USE_KINDS), describe: "The kinds of space the space-use word names, as Claude read it." }),
    sfMin: figure("sfMin", "smallest space", "sq_ft", "The smallest space available, SF."),
    sfMax: figure("sfMax", "largest space", "sq_ft", "The largest space available, SF."),
    rentMin: figure("rentMin", "lowest asking rent as quoted", "usd", "The lowest asking rent per SF, in the file's own unit (rentUnit)."),
    rentMax: figure("rentMax", "highest asking rent as quoted", "usd", "The highest asking rent per SF, in the file's own unit (rentUnit)."),
    leaseStructure: words("leaseStructure", "lease structure", "The file's lease structure word, as written.", "whole"),
    leasingCompany: words("leasingCompany", "leasing company", "The listing's leasing company.", "whole"),
    leaseBasis: fact.enum({ label: "lease basis", column: c("leaseBasis"), vocabulary: READ_BASES, open: "lease_basis_said", describe: "The basis the lease structure quotes, as Claude named it for the file." }),
    leaseType: words("leaseType", "lease type", "The file's lease type, as written (direct, sublet).", "whole"),
    leaseTerm: words("leaseTerm", "lease term", "The file's lease term, as written.", "whole"),
    // THE LEASE KIND AND A SUBLEASE'S END, TYPED (0211, the owner's FIX2 rule 1): "Sublet" and "Thru Dec 2028" were words only, so a need
    // that a sublease run through Feb 2029 could not be judged.
    leaseKind: fact.enum({ label: "lease kind", column: c("leaseKind"), vocabulary: ["direct", "sublease"] as const, describe: "direct or sublease, as the file states the lease type (a sublet is a sublease); none when it does not say." }),
    subleaseEndsOn: fact.date({ label: "sublease runs through", column: c("subleaseEndsOn"), precision: c("subleaseEndsOnPrecision"), describe: "The day a sublease runs through, YYYY-MM-DD: the first day of the month the file names (\"Thru Dec 2028\" is 2028-12-01); none for a direct lease or when not said." }),
    availability: words("availability", "availability", "When it is free, as the file writes it.", "whole"),
    availableBy: fact.date({ label: "available by", column: c("availableBy"), precision: c("availablePrecision"), describe: "The day it is free, YYYY-MM-DD, as Claude said the file's availability word means, counted from the file's date." }),
    clearHeightFt: figure("clearHeightFt", "clear height", "ft", "Its clear height, feet."),
    dockDoors: figure("dockDoors", "dock doors", "count", "How many dock doors the file states."),
    gradeDoors: words("gradeDoors", "grade-level doors", "The file's grade-level door column, as written."),
    gradeDoorCount: figure("gradeDoorCount", "grade-level doors, a count", "count", "How many grade-level doors the file states: 0 when it says none (0189). Tie a need for grade-level loading to this count."),
    yearBuilt: figure("yearBuilt", "year built", "year", "The year it was built."),
    parkingSpaces: figure("parkingSpaces", "parking spaces", "count", "How many parking spaces the file states."),
    buildingSf: figure("buildingSf", "building size", "sq_ft", "The whole building's size, SF."),
    floor: words("floor", "floor", "The floor, as the file writes it.", "whole"),
    contact: words("contact", "listing contact", "The listing broker or contact, as the file writes it.", "whole"),
    contactPhone: words("contactPhone", "contact phone", "The contact's phone, as the file writes it."),
    // THE CONTACT'S EMAIL, AS AN ADDRESS (0095; the bridge run of 10-22, F7/10: a report's broker email had no field, was kept as
    // words, and email_person refused it as not on file). Checked as an address and kept in lower case, as a contact's email is
    // (contact.ts); a cell that is no address is kept as written and said (listingRows.ts). email_person reads it as on file.
    contactEmail: emailOf("contactEmail", "contact email", "The listing contact's email address, as the file writes it."),
    timeOnMarket: words("timeOnMarket", "time on market", "Its time on the market, as the file writes it."),
    space: words("space", "suite or space", "The space's own name or number (suite, unit), as the file writes it.", "whole"),
    opexMonth: figure("opexMonth", "operating charges per SF a month", "usd_per_sf_per_month", "The NNN or operating charges per SF per month, whatever the file's unit."),
    // THE SUITE'S POWER, ONE TYPED PLACE (0110, #93): his word in chat and a file's column land here; a suite with none takes its
    // building's (the building's powerAmps), so a search reads the suite's, else the building's.
    powerAmps: figure("powerAmps", "electrical service", "amps", "The suite's electrical service in amps, a number (\"400A\" is 400). A suite with none takes its building's (propertyId.powerAmps): a search for at least N amps is anyOf [[powerAmps gte N], [powerAmps is_empty, propertyId.powerAmps gte N]]."),
    salePrice: figure("salePrice", "asking price", "usd", "A sale listing's asking price for the whole property, dollars."),
    // WHETHER THE SPACE CAN BE DIVIDED (0195, build-1030 M1): "Divisible: No" was kept only among the extras, so a space that must be
    // taken whole was judged by its range. True, false, or none when the file does not say.
    divisible: fact.boolean({ label: "divisible", column: c("divisible"), describe: "Whether the space can be divided, as the file states it: false means it is taken whole." }),
  };
  const perMonth = {
    rentMonthMin: figure("rentMonthMin", "lowest asking rent per SF a month", "usd_per_sf_per_month", "The lowest asking rent per SF per month, whatever the file's unit."),
    rentMonthMax: figure("rentMonthMax", "highest asking rent per SF a month", "usd_per_sf_per_month", "The highest asking rent per SF per month, whatever the file's unit."),
  };
  const asRead = {
    rentUnit: fact.enum({ label: "rent quoted per", column: c("rentUnit"), vocabulary: ["month", "year"] as const, describe: "month or year: the unit the file quoted its rents in." }),
    meantYes: fact.list({ label: "has, as he said", column: c("meantYes"), item: z.string(), describe: "The readings Claude said a column's word means it has." }),
    meantNo: fact.list({ label: "has not, as he said", column: c("meantNo"), item: z.string(), describe: "The readings Claude said a column's word means it has not." }),
    maxContigSf: figure("maxContigSf", "largest contiguous size", "sq_ft", "The largest contiguous size its row states, SF."),
    // WHOSE FIGURE THE LARGEST CONTIGUOUS SIZE IS (0221, plan 11-02 step 5): a file's "Building Contig SF" is the building's figure.
    maxContigSfOf: fact.enum({ label: "largest contiguous is the", column: c("maxContigSfOf"), vocabulary: CONTIG_OF, describe: "Whose figure the largest contiguous size is: suite (the suite's own), floor (its floor's) or building (its building's, as a file's Building Contig SF column gives it)." }),
    // WHERE ITS TOWN CAME FROM (0195, build-1030 M2): the file's own city, or its ZIP by the US postal table when the file names none.
    townSource: fact.enum({ label: "town from", column: c("townSource"), vocabulary: ["file", "zip"] as const, describe: "file: the town is the file's own city; zip: the file names no town, so it is the town of its ZIP." }),
    // THE UPLOAD PIPELINE'S TYPED VALUES BESIDE THE CORE ONES (0096): the rent's quoted unit, the size and rent exactly as printed,
    // how exact the day it is free is, the page it was read from, every other fact of the document, and its contact.
    rentQuoteUnit: fact.enum({ label: "rent quoted in", column: c("rentQuoteUnit"), vocabulary: RENT_UNITS, describe: "The unit the file quoted the rent in: per SF a month or a year, or the whole space a month or a year." }),
    sfRaw: said("sfRaw", "size as printed", `The size exactly as the file prints it.${onListing ? " Once he states a newer size, that size, marked as the size now." : ""}`),
    rentRaw: said("rentRaw", "rent as printed", `The rent exactly as the file prints it.${onListing ? " Once he states another asking, that asking, marked as the asking now." : ""}`),
    availablePrecision: fact.enum({ label: "available by, exact to", column: c("availablePrecision"), vocabulary: DATE_PRECISIONS, describe: `How exact the day it is free is: day, month, season, quarter, half, third or year (a file's reading gives day, month, quarter or year).${onListing ? " None for a day he stated in chat." : ""}` }),
    sourcePage: fact.integer({ label: "page", column: c("sourcePage"), unit: "count", min: 1, describe: "The page of the file it was read from." }),
    contactId: fact.ref({ label: "contact", column: c("contactId"), to: "contact", describe: "The listing contact as a contact of his, by #id." }),
  };
  const kept = {
    reader: fact.integer({ label: "reading", column: c("reader"), unit: "count", min: 0, describe: "Which reading of the file wrote it (READER)." }),
    // WHICH PIPELINE WROTE IT (0096; the owner, 10-22: no silent routing): its name, the parser's version and the job.
    pipeline: fact.enum({ label: "written by", column: c("pipeline"), vocabulary: [PIPELINE] as const, describe: "The pipeline that wrote it." }),
    parserVersion: fact.integer({ label: "parser", column: c("parserVersion"), unit: "count", min: 0, describe: "The parser that read it (parser_cache.id)." }),
    pipelineJobId: fact.integer({ label: "job", column: c("pipelineJobId"), unit: "count", min: 0, describe: "The job that wrote it." }),
    // EVERY OTHER FACT OF THE FILE (0096), kept by key: on a listing, each key's first value on file stays and a new key is added
    // (listingsTable.ts planListing merges them, rule 2), so it is the import's own write, never a fill of the whole object.
    extras: fact.object({ label: "other facts", column: c("extras"), shape: z.object({}).catchall(EXTRA), describe: "Every other fact the file states of it, each {value, unit, basis, raw, page}." }),
    ...(Object.fromEntries(Object.entries(REPORT_PLACE).map(([k, col]) => [col, said(col, `report's ${k}`, `The Market Report Reader's own reading of the report's ${k}, as read.`)])) as Record<(typeof REPORT_PLACE)[keyof typeof REPORT_PLACE], ReturnType<typeof said>>),
  };
  const marks = {
    lat: fact.number({ label: "latitude", column: c("lat"), unit: "count", min: -90, describe: "Its point on the map: latitude." }),
    lon: fact.number({ label: "longitude", column: c("lon"), unit: "count", min: -180, describe: "Its point on the map: longitude." }),
    geo: fact.enum({ label: "placed on the map", column: c("geo"), vocabulary: ["census", "none"] as const, describe: "census when placed from its address, none when it could not be." }),
    setAsideAt: fact.datetime({ label: "set aside", column: c("setAsideAt"), describe: "When he set it aside: out of every list while set, kept." }),
    inFiles: fact.list({ label: "in files", column: c("inFiles"), item: z.string(), describe: "Every file it is in, by name." }),
  };
  return { stated, perMonth, asRead, kept, marks };
}
type Reading = ReturnType<typeof readingFacts>;
const ON_LISTING = readingFacts(listings, true);
const ON_HISTORY = readingFacts(listingHistory, false);
part(ON_LISTING.stated.spaceUseKinds.schema, { label: "kinds of space" });

/** The facts a file's column states, by name: the names a file's columns may be given (the upload op name, a report's line). */
export type ColumnName = keyof Reading["stated"];
export const COLUMN_NAMES = Object.keys(ON_LISTING.stated) as ColumnName[];
/**
 * THE NAMES STORED MAPS WERE WRITTEN IN BEFORE THE COLUMN NAMES WERE THE FACTS' OWN (live accounts' maps since 10-05, and the
 * names a report's read is still told while its instruction is held): each read as the fact it always fed, so a stored map
 * reads as it was written. No new name is ever added here: a new column is a new fact.
 */
export const STORED_COLUMN_NAMES = { city: "town", postcode: "zip", clearHeight: "clearHeightFt", parking: "parkingSpaces", opex: "opexMonth" } as const satisfies Record<string, ColumnName>;
/** A column name as given (a fact's own, or one a stored map was written in) as the fact it feeds; null when it is neither. Pure. */
export function columnNameOf(name: string): ColumnName | null {
  if (Object.prototype.hasOwnProperty.call(ON_LISTING.stated, name)) return name as ColumnName;
  return Object.prototype.hasOwnProperty.call(STORED_COLUMN_NAMES, name) ? STORED_COLUMN_NAMES[name as keyof typeof STORED_COLUMN_NAMES] : null;
}
/** Each column name with its line for Claude: the fact's own (listingForms.ts COLUMN_MAP_FORM). */
export const LISTING_COLUMNS = Object.fromEntries(COLUMN_NAMES.map((k) => [k, { fact: k, say: ON_LISTING.stated[k].describe }])) as Record<ColumnName, { fact: ColumnName; say: string }>;
/**
 * THE TWO RANGES A FILE MAY WRITE IN ONE CELL ("3,800 - 4,600"): the size (the contract's own size range) and the rent as
 * quoted (whose ends per month are the rent range). The heading named for both ends holds both.
 */
export const ONE_CELL_RANGES: ReadonlyArray<readonly [ColumnName, ColumnName]> = [["sfMin", "sfMax"], ["rentMin", "rentMax"]];
const RANGE_END = new Set<string>(ONE_CELL_RANGES.flat());

/**
 * WHAT THE COMPARISON ENGINE CALLS A FACT ON A ROW (shared/capabilities ComparableOption, read by the scorer, the survey and
 * the client pages): the fact's own name, but where the engine was named before the contract (its town is "city", its ZIP
 * "postcode", its grade-level door count the feature "feature:grade-door" (FIX2 rule 1: the typed count, not the file's words), its charges "opexPerSf", its sizes and rents per month the
 * ranges' "sizeSf*" and "rentPerSf*"). A vocabulary of the engine's, never a list of which facts are compared.
 */
const COMPARED_AS: Partial<Record<ColumnName, string>> = { town: "city", zip: "postcode", gradeDoorCount: "feature:grade-door", opexMonth: "opexPerSf", sfMin: "sizeSfMin", sfMax: "sizeSfMax", rentMin: "rentPerSfMin", rentMax: "rentPerSfMax" };
export const comparedName = (k: ColumnName): string => COMPARED_AS[k] ?? k;

/** A column's fact, as the contract types it. */
const factOf = (k: ColumnName) => ON_LISTING.stated[k] as { kind: string; label: string; describe: string; vocabulary?: readonly string[] };
/** Whether a column's fact is a figure (a number) or not, from its own kind. Pure. */
export const partIsFigure = (k: ColumnName): boolean => factOf(k).kind === "integer" || factOf(k).kind === "number";
/** A column's fact's kind (text, integer, number, enum, list, date) and its choices, from the contract. Pure. */
export const columnKindOf = (k: ColumnName): { kind: string; choices?: readonly string[] } => ({ kind: factOf(k).kind, ...(factOf(k).vocabulary ? { choices: factOf(k).vocabulary } : {}) });

/**
 * THE FIELDS OF A LISTING A CLIENT'S NEED CAN BE TIED TO (requirement.ts FieldTie; the restaurant ranking, 10-20): every fact
 * a file states but its address and its lists, by its name, its label and its kind (from the fact itself), and every field on
 * file for his listings (customFields.ts), by its key and its type. What the comparison engine reads it as (`reads`): the
 * fact's compared name, or `custom:<key>`. A field on file by a column's name is the column.
 */
export type TieField = { name: string; label: string; reads: string; kind: "number" | "words" | "day" | "yes_no" | "choice"; choices?: string[] };
export const CUSTOM_READS = "custom:";
/**
 * A KEY OF THE OTHER FACTS (extras, #93): a need is tied to it as "extras.<key>" (the answers' views read it the same way,
 * extras->'<key>'), read on the listing, else on its building, where the upload and chat keep it (otherFacts.ts).
 */
export const EXTRA_FIELD = "extras.";
export const EXTRA_READS = "extra:";
/** One key of the account's other facts: on suites or buildings, the kind of value it holds and its usual unit. */
export type ExtraKeyOnFile = { key: string; on: "suite" | "property"; kind: "number" | "words" | "yes_no"; unit: string | null };
export function tieFields(onFile: Array<{ key: string; label: string; type: string; choices: string[] | null }>, others: ExtraKeyOnFile[] = []): TieField[] {
  const KIND_OF_FACT: Record<string, TieField["kind"]> = { integer: "number", number: "number", date: "day", enum: "choice", text: "words" };
  const out: TieField[] = COLUMN_NAMES.filter((k) => k !== "address" && KIND_OF_FACT[factOf(k).kind]).map((k) => {
    const f = factOf(k);
    return { name: k, label: f.label, reads: comparedName(k), kind: KIND_OF_FACT[f.kind], ...(f.vocabulary ? { choices: [...f.vocabulary] } : {}) };
  });
  const KIND: Record<string, TieField["kind"]> = { integer: "number", number: "number", money: "number", date: "day", boolean: "yes_no", enum: "choice", text: "words" };
  for (const d of onFile) {
    if (columnNameOf(d.key)) continue;
    out.push({ name: d.key, label: d.label, reads: `${CUSTOM_READS}${d.key}`, kind: KIND[d.type] ?? "words", ...(d.choices?.length ? { choices: d.choices } : {}) });
  }
  // The other facts' keys, each once (a key on both suites and buildings is read on the suite, else its building).
  const seen = new Set<string>();
  for (const x of others) {
    if (seen.has(x.key)) continue;
    seen.add(x.key);
    out.push({ name: `${EXTRA_FIELD}${x.key}`, label: `${x.key.split("_").join(" ")}${x.unit ? ` (${x.unit})` : ""}${x.on === "property" ? ", the building's" : ""}`, reads: `${EXTRA_READS}${x.key}`, kind: x.kind });
  }
  return out;
}
/** What the comparison engine reads a tied field as: a fact's compared name, an other fact's `extra:<key>`, else the field on file's `custom:<key>`. Pure. */
export function readsOfTieField(name: string): string {
  // parse-only: our own "extras.<key>" field name
  if (name.startsWith(EXTRA_FIELD)) return `${EXTRA_READS}${name.slice(EXTRA_FIELD.length)}`;
  const k = columnNameOf(name);
  return k && k !== "address" ? comparedName(k) : `${CUSTOM_READS}${name}`;
}

/**
 * WHAT A ROW'S FACTS STATE, BY FACT NAME, from the comparison engine's reading of the row (its attributes, by each fact's
 * compared name): words as written, a figure as a number, none stated as null. The address and the two ends of a range are
 * placed by their own readers. Pure.
 */
export function columnValuesOf(attrs: Record<string, unknown>): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const k of COLUMN_NAMES) {
    if (k === "address" || RANGE_END.has(k)) continue;
    const v = attrs[comparedName(k)];
    out[k] = partIsFigure(k)
      ? (typeof v === "number" && Number.isFinite(v) ? v : null)
      : (v == null || String(v).trim() === "" ? null : String(v).trim());
  }
  return out;
}

/** Every part of a reading the import writes, by name (stated, worked out, its own), and his marks. */
const READING_PARTS = [...Object.keys(ON_LISTING.stated), ...Object.keys(ON_LISTING.perMonth), ...Object.keys(ON_LISTING.asRead), ...Object.keys(ON_LISTING.kept)];
/** The parts kept apart from the plain values: what a word meant, when he set it aside, where in a report. */
const SHAPED = new Set<string>(["meantYes", "meantNo", "setAsideAt", ...Object.values(REPORT_PLACE)]);
/**
 * HIDDEN AND UNSEARCHED: the rent as quoted (its unit is the file's, either month or year: the rent per SF per month is the
 * one shown), what the import worked out for itself, the import's own and his marks.
 */
const LISTING_HIDDEN: Record<string, string> = Object.fromEntries(
  ["rentMin", "rentMax", ...Object.keys(ON_LISTING.asRead), ...Object.keys(ON_LISTING.kept), ...Object.keys(ON_LISTING.marks)].map((k) => [k, FROM_FILE]));
/**
 * HIS OWN MARKS ON A LISTING, NO PART OF ANY FILE'S READING (Improvement 47; records.ts set_aside): its point on the map and
 * his setting it aside. The import never writes them, so a new file never moves them (rule 2).
 */
export const LISTING_MARKS = ["lat", "lon", "geo", "setAsideAt", "offMarketAs", "offMarketOn", "offMarketCheckId"] as const;
/** A reading's facts without his marks on the listing (LISTING_MARKS). Pure. */
export const withoutMarks = (facts: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(facts).filter(([k]) => (LISTING_MARKS as readonly string[]).indexOf(k) < 0));

/**
 * A LISTING'S WHOLE READING, EVERY PART TYPED BY ITS FACT (listingsTable.ts ListingFields is this): what one row of his file
 * states, as the facts above type them; on the listing, the newest file's, with every file it is in. Beside the facts, the
 * shapes they are kept in (what a word meant, set aside, where in a report) and the file's own cells (LISTING_CELL rows).
 */
type ValueOf<F> = F extends { schema: infer S } ? (S extends z.ZodTypeAny ? z.infer<S> : never) : never;
type Parts = Reading["stated"] & Reading["perMonth"] & Reading["asRead"] & Reading["kept"] & Reading["marks"];
type PlainPart = Exclude<keyof Parts, "address" | "meantYes" | "meantNo" | "setAsideAt" | (typeof REPORT_PLACE)[keyof typeof REPORT_PLACE]>;
/** The values a listing shows of its reading (LISTING_VALUE_FACTS), as a type: what a file states and its rents per month. */
export type ListingValueKey = Exclude<keyof Reading["stated"] | keyof Reading["perMonth"], "address" | "rentMin" | "rentMax">;
/** Every part a file states, its rents per month and the unit it quoted: on every reading, none as null. The rest where kept. */
type OnEveryReading = Exclude<keyof Reading["stated"] | keyof Reading["perMonth"] | "rentUnit", "address">;
export type ListingFieldsTyped = { address: string } & { [K in OnEveryReading]: ValueOf<Parts[K]> | null } & { [K in Exclude<PlainPart, OnEveryReading>]?: ValueOf<Parts[K]> | null } & {
  /** What Claude said a column's word means where it is no count: "yes" (it has it) or "no", by the reading it feeds. */
  meant?: Record<string, "yes" | "no"> | null;
  /** Set aside on his word (records.ts listing, set_aside): out of every list while set, kept. */
  setAside?: { at: string } | null;
  /** His mark that the space is no longer available (spaceGone.ts): leased or not_available, and the day; carried by readingOf. */
  offMarketAs?: string | null;
  offMarketOn?: string | null;
  /** The Market Report Reader's own placing of a report's row (REPORT_PLACE). */
  report?: ReportPlace | null;
  /** On a file's reading only (SNAPSHOT_ONLY): the row came from the upload pipeline's per-page fallback. */
  fromFallback?: boolean | null;
  /** The file's own row, heading by heading, as written (LISTING_CELL kind row). */
  row?: Array<[string, string]> | null;
  /** The cells under a column named for a figure that hold no figure ("Call", "TBD"), heading and cell as written (G3.14b). */
  notTyped?: Array<[string, string]> | null;
  /**
   * THE SAME CELLS, BY WHAT THEY WOULD HAVE BEEN (the owner, 10-19): the listing's fact (or his field, by its key and label) each
   * would have fed, and the cell exactly as written, one for each cell of notTyped, in its order (LISTING_CELL fact, fieldKey,
   * fieldLabel). Said on the record as "in the file, not understood: <as written>", never as not stated.
   */
  notUnderstood?: Array<{ fact?: string | null; field?: string | null; label?: string | null; asWritten: string }> | null;
};

/**
 * COLUMNS OF THE TWO TABLES NO PART OF A READING HOLDS ANY MORE, KEPT ON FILE AND READ BY NOTHING (the owner's lifecycle rule 1,
 * 10-20): a rent the floor of 10-05 to 10-07 set aside (no code has set it since 10-07; a file read again brings the rent back),
 * and the report reader's parts no read has written since the read by Claude (10-18). Their rows stay (rule 5).
 */
// "fields": the reading's old object (step 6 typed each part into its own column), written as {} and read by nothing (build-1031 Rule 1B).
const unreadOf = (t: ListingTable): Col[] => (["fields", "rentMisreadMin", "rentMisreadMax", "rentMisreadUnit", "rentMisreadMonthMin", "rentMisreadMonthMax", "reportWhole",
  "reportState", "reportScanned"] as const).map((k) => (t as unknown as Record<string, Col>)[k]);

/** Where a listing's reading came from (0081): one of his files, or what he said in chat. */
export const LISTING_SOURCES = ["file", "chat"] as const;
/** What kind of file a reading is from (0187): a market report or export, or a listing broker's own flyer. */
export const LISTING_SOURCE_KINDS = ["report", "broker_flyer"] as const;

/**
 * A SPACE'S NAME IN ANY LINE: its label as the store gives it, which already carries its suite (labelWith, ba05f7ea4). The one place a line
 * names a space; no line adds the suite after it again (the release lane's live-copy check, 10-25: "679 Lorimer Street, 210B, suite 210B").
 */
export function spaceName(p: { label?: unknown } | null | undefined, id?: number): string {
  const label = String(p?.label ?? "").trim();
  return label || (id != null ? `listing #${id}` : "the space");
}

/** Where a feature of a listing can come from (0213): a file's reading (report), or what he said in chat and on whose word. */
export const FEATURE_SOURCES = ["report", "broker_confirmed", "client_said", "owner_said", "toured"] as const;
/** The sources of a reading said in chat (a file's reading is the report). */
export const SAID_SOURCES = ["broker_confirmed", "client_said", "owner_said", "toured"] as const;
/** How a source is said beside its feature. */
export const SOURCE_SAID: Record<(typeof FEATURE_SOURCES)[number], string> = { report: "from the report", broker_confirmed: "confirmed by the broker", client_said: "said by the client", owner_said: "your word", toured: "seen on a tour" };
/**
 * THE FACTS OF ONE FEATURE, BY THE COMPARISON ENGINE'S NAME FOR IT (comparedName; requirement.ts SUMMABLE): the grade-level door's count
 * and its words, dock doors, clear height, power. A need tied to or counted from that name reads each one's value and its source.
 */
export const FEATURE_FAMILY: Record<string, readonly (typeof FEATURE_SOURCED)[number][]> = {
  "feature:grade-door": ["gradeDoorCount", "gradeDoors"], gradeDoorCount: ["gradeDoorCount", "gradeDoors"], gradeDoors: ["gradeDoorCount", "gradeDoors"],
  dockDoors: ["dockDoors"], clearHeightFt: ["clearHeightFt"], powerAmps: ["powerAmps"],
};
/** The sources that confirm a feature: the listing broker's word, or a tour. */
export const CONFIRMING_SOURCES: readonly string[] = ["broker_confirmed", "toured"];
/** The features whose source is kept (0213): the grade-level door's words and count, dock doors, clear height, power. */
export const FEATURE_SOURCED = ["gradeDoors", "gradeDoorCount", "dockDoors", "clearHeightFt", "powerAmps"] as const;
const FEATURE_SOURCE_FACTS = Object.fromEntries(FEATURE_SOURCED.flatMap((f) => [
  [`${f}Source`, fact.enum({ label: `${f} from`, column: (listings as unknown as Record<string, never>)[`${f}Source`], vocabulary: FEATURE_SOURCES, describe: "Where its value comes from: report, broker_confirmed, client_said, owner_said or toured." })],
  [`${f}Via`, fact.ref({ label: `${f} relayed by`, column: (listings as unknown as Record<string, never>)[`${f}Via`], to: "contact", describe: "The contact who relayed its value, by #id." })],
])) as Record<string, ReturnType<typeof fact.enum> | ReturnType<typeof fact.ref>>;

export const MARKET_LISTING = defineEntity({
  name: "market_listing",
  // A SPACE BY ITS ADDRESS AND ITS SUITE (the owner 10-24: a document's card named a space by its street only): its stored space beside
  // the address wherever a card or a link names it; a listing with no space is its address.
  labelWith: (said, facts) => { const space = String(facts.space ?? "").trim(); return space ? `${said}, ${space}` : said; },
  // "listing", never "on the market" (the owner 10-24: on a leased suite the label read as available); leased is said by its mark.
  label: "listing",
  plural: "listings",
  owner: "realestate",
  table: listings,
  idColumn: listings.id,
  tenantColumn: listings.businessId,
  changeKind: "market_listing",
  // L96, L97, RC1 (one value read everywhere): the rent, the size and the day it is free as printed while they say the value now;
  // once a value he stated in chat is the value and no reading prints its words beside it, the value now (follows.ts
  // listingWordsSql, the same SQL as v_suites, 0145). The columns keep the words.
  follows: listingWordsNow(),
  // THE DAY ITS NEWEST FILE IS AS OF, READ FROM THE ONE PLACE THAT OWNS IT (build-1031, the desk's ruling 10-30: a report's date is a
  // date, not a time): that document's own report date, as a day; none when the report prints none (Rule 4: never its upload's time).
  reads: {
    lastFileDay: { label: "newest file's day", describe: "The day the newest file that lists it is as of, as that report prints it (YYYY-MM-DD); none when the report gives no date.",
      sql: sql`(select to_char(d."reportDate", 'YYYY-MM-DD') from "businessDocuments" d where d."id" = ${listings.lastDocumentId} and d."businessId" = ${listings.businessId})` },
  },
  // A space of its building (N1, the owner's yes 10-21): a field he added that the space has none of is its building's.
  fieldsFrom: { fact: "propertyId", entity: "property", label: "the building" },
  // Its other facts are its extras, where the upload keeps them; a fact said in chat goes there too (#93, otherFacts.ts).
  otherFacts: "extras",
  // The upload's extras key power is the one typed power fact (0110, #93).
  otherFactsAs: { power: "powerAmps" },
  labelField: "address", identity: ["address", "space"],
  // ONE HOME PER FACT (build-1031 Rule 5, the desk 10-30): a space's town, ZIP, building size and year built are its building's; the
  // listing keeps the file's own as read (the views and reads take the building's, 0204).
  facts: asCopies({
    propertyKey: fact.text({ label: "listing key", column: listings.propertyKey, maxLength: 320, describe: "The listing's own key: its address with its suite and ZIP, and its space when a building has several." }),
    // Its building by a real foreign key (migration 0071): never read off its address.
    propertyId: fact.ref({ label: "building", column: listings.propertyId, to: "property", describe: "The building the listing is a space of, by its #id: named by Claude on the read of a market report." }),
    // Its building's street key, derived below from its own address whenever it is on a building (0196, build-1031 Rule 1C).
    streetKey: { ...fact.text({ label: "street key", column: listings.streetKey, maxLength: 300, describe: "The street part of its own address, kept with its building so the database holds it to the building at its own address (0196)." }), copyOf: "property.streetKey" },
    // Every part of a file's reading, each in its own column (migrations 0042, 0054; rule 14): declared once, above.
    ...ON_LISTING.stated, ...ON_LISTING.perMonth, ...ON_LISTING.asRead, ...ON_LISTING.kept, ...ON_LISTING.marks,
    files: fact.integer({ label: "files", column: listings.files, unit: "count", min: 0, describe: "How many of his files list it." }),
    lastDocumentId: fact.ref({ label: "newest file", column: listings.lastDocumentId, to: "upload", describe: "The newest upload that lists it, by #id." }),
    lastFileName: fact.text({ label: "newest file's name", column: listings.lastFileName, maxLength: 255, match: "whole", describe: "The newest file's name." }),
    firstSeenAt: fact.datetime({ label: "first seen", column: listings.firstSeenAt, describe: "When a file first listed it." }),
    lastSeenAt: fact.datetime({ label: "last seen", column: listings.lastSeenAt, describe: "When the newest reading of it came in: a file, or what he said." }),
    // A FILE READ AGAIN THAT NO LONGER LISTS IT (0081; the owner, 10-21: "listing belongs to listing, not a document"): a typed fact
    // Claude reads and reasons on; the listing stays his, whatever its files say.
    notInFileId: fact.ref({ label: "no longer in", column: listings.notInFileId, to: "upload", describe: "A file of his, read again, that no longer lists it, by #id." }),
    notInFileAt: fact.datetime({ label: "no longer in a file since", column: listings.notInFileAt, describe: "When that file was read again without it." }),
    // NOT IN THE LATEST REPORT (plan item a, 0184): set by freshness.ts when a newer report covering it does not list it; never leased.
    notInLatestDocId: fact.ref({ label: "not in the latest report", column: listings.notInLatestDocId, to: "upload", describe: "A newer report of his covering its town, kind and size that does not list it, by #id: unconfirmed, never leased." }),
    notInLatestSince: fact.date({ label: "not in the latest report since", column: listings.notInLatestSince, precision: listings.notInLatestSincePrecision, describe: "The day of the newer report that does not list it." }),
    // THE SAME SPACE AS AN OLDER LISTING, MARKED (0083, #70): the listing kept, and when. A marked one is in no list (listed below).
    sameAsId: fact.ref({ label: "the same space as", column: listings.sameAsId, to: "market_listing", describe: "The older listing of his that is the same space, by #id: this one is marked and in no list." }),
    sameAsAt: fact.datetime({ label: "marked the same space", column: listings.sameAsAt, describe: "When it was marked the same space as the listing kept." }),
    // THE DAY ITS CURRENT VALUES ARE AS OF (0100): its newest file's own date, else that file's upload time.
    sourceAsOf: fact.datetime({ label: "as of", column: listings.sourceAsOf, describe: "When the newest file its values are from is as of." }),
    // NO LONGER AVAILABLE (L52, 0127): his mark on the listing, no part of a file's reading; written by spaceGone.ts only.
    // FIRST ON EVERY LISTING CARD, IN WORDS (L145, the owner 10-24: 610B's card read "Upon negotiation" with no leased mark).
    offMarketAs: fact.enum({ label: "no longer available", column: listings.offMarketAs, vocabulary: ["leased", "not_available"] as const, describe: "leased, or not_available: out of every available-suite list while set, kept.",
      said: { leased: "leased", not_available: "no longer available" } }),
    offMarketOn: { ...fact.date({ label: "no longer available since", column: listings.offMarketOn, precision: listings.offMarketOnPrecision, describe: "The day it was leased or stopped being available, YYYY-MM-DD." }), ownOf: "the day this space on the market was marked no longer available; a deal's or his own listing's is theirs" },
    offMarketCheckId: fact.ref({ label: "said by", column: listings.offMarketCheckId, to: "listing_check", describe: "The listing broker's answer that said it, by #id." }),
    // ONE SUITE, SEVERAL ENTRIES OF ONE FILE THAT DISAGREE (L67, 0128): written by the upload's save only.
    sourcesDiffer: fact.list({ label: "the file's entries differ on", column: listings.sourcesDiffer, item: z.string(), describe: "The fields (sfMin, rentMonthMin, leaseBasis, ...) on which the file's several entries of this suite disagree; each entry is a reading of it." }),
    sourcesDifferDocId: fact.ref({ label: "entries differ in", column: listings.sourcesDifferDocId, to: "upload", describe: "The file whose entries of it differ, by #id." }),
    // TWO FILES OF THE SAME DAY THAT DISAGREE (plan item c, 0187): written by the upload's save only (sourceTrust.ts).
    sameDayDiffer: fact.list({ label: "files of the same day differ on", column: listings.sameDayDiffer, item: z.string(), describe: "The fields (sfMin, rentMonthMin, leaseBasis, ...) on which two files of the same day disagree about this suite; both readings are kept." }),
    sameDayDifferDocId: fact.ref({ label: "differs from", column: listings.sameDayDifferDocId, to: "upload", describe: "The other file of the same day, by #id." }),
    mayBeSameAs: fact.list({ label: "may be the same space as", column: listings.mayBeSameAs, item: z.number().int().positive(), describe: "The listings (#ids) this space with no suite label may be, for his check; kept apart until he says." }),
    // WHERE EACH FEATURE COMES FROM (0213): written from the reading that gave the value (listingsTable.ts), never by the model directly.
    ...FEATURE_SOURCE_FACTS,
  }, (k) => ON_BUILDING[k] ?? null),
  sourcesOf: { facts: Object.fromEntries(FEATURE_SOURCED.map((f) => [f, { source: `${f}Source`, via: `${f}Via` }])) as never, confirms: CONFIRMING_SOURCES },
  keptByDoors: Object.fromEntries(FEATURE_SOURCED.flatMap((f) => [[`${f}Source`, "written from the reading that gave its value (listingsTable.ts)"], [`${f}Via`, "written from the reading that gave its value (listingsTable.ts)"]])) as never,
  // A listing marked the same space as another is in no list or count of the kind (#70); the one kept is.
  listed: { empty: [listings.sameAsId] },
  unread: unreadOf(listings),
  // ITS BUILDING'S STREET KEY (build-1031 Rule 1C, 0196): made here from its own address whenever it is on a building, so the database's
  // foreign key (0197) holds it to the building at its own address only, whichever path writes it.
  // ITS BUILDING (build-1031 Rule 1C, the desk's ruling 10-30): a space is always on the building at its own address; the one write path
  // puts it there (listingsTable.ts), made from its own address when none is on file.
  links: { required: [["propertyId"]] },
  create: { required: ["propertyKey", "address", "firstSeenAt", "lastSeenAt"], forbidden: { streetKey: STREET_KEY }, derive: (f) => ({ streetKey: f.propertyId != null ? addressKeyOf(String(f.address ?? "")) : null }) },
  update: {
    forbidden: { propertyKey: "a listing's key is its identity: another key is another listing", streetKey: STREET_KEY },
    derive: (f, changed) => (changed.some((k) => k === "propertyId" || k === "address") ? { streetKey: f.propertyId != null ? addressKeyOf(String(f.address ?? "")) : null } : {}),
  },
  search: { exclude: { ...LISTING_HIDDEN, streetKey: STREET_KEY, sourceAsOf: "the record's own machinery", mayBeSameAs: "listings by #id, read with the listing for his check" } },
  ranges: {
    size: { min: "sfMin", max: "sfMax", label: "size" },
    rent: { min: "rentMonthMin", max: "rentMonthMax", label: "asking rent", basis: "leaseBasis" },
  },
  // Its card in a list (the owner's test, 10-18): figures first, then where, when and who; the listing whole on a tap. Its
  // suite and floor beside them (the owner's test, 10-20: every space's floor was on file and no list showed it).
  display: { readingsByFile: { kind: "listing_snapshot", link: "listingId", file: "documentId", names: { lastFileName: "fileName", lastDocumentId: "documentId", sourceAsOf: "observedAt" }, day: "lastFileDay",
    // A read of a shortlist's spaces is read from the report that shortlist kept (build-1031 Rule 6), by code.
    pinnedBy: async (businessId: number, ids: number[]) => (await import("../rankingKept")).shortlistSourceOf(businessId, ids) }, wholeReadLeavesOut: { inFiles: "every file that ever listed it: a read names the file its values are from (lastFileName, lastFileDay); select inFiles to list them all" }, asWritten: "the cells of his file not understood, put on each listing found by the listing door (records.ts) from its LISTING_CELL rows", hide: { propertyKey: "its key, made from its address and space", streetKey: STREET_KEY, sourceAsOf: "the record's own machinery", ...LISTING_HIDDEN }, card: ["offMarketAs", "size", "rent", "space", "floor", "town", "availability", "notInLatestSince", "leasingCompany", "contact", "contactPhone"] },
  removable: {
    column: listings.removedAt,
    why: "taken off only on his word, by a mark with the moment; the row and its history stay (rule 5). A file that no longer lists it never takes it off: that is said on it (notInFileId)",
  },
});

/** A reading's own facts that no listing keeps (0096): whether the upload pipeline's per-page fallback read the row. */
const SNAPSHOT_ONLY = {
  fromFallback: fact.boolean({ label: "read by the page fallback", column: listingHistory.fromFallback, describe: "True when the row came from the per-page fallback, not the parser." }),
  // A READING SAID IN CHAT: WHERE WHAT HE SAID COMES FROM (0213), as Claude typed it on the change; none on a file's reading (its source is the report).
  saidSource: fact.enum({ label: "said from", column: listingHistory.saidSource, vocabulary: SAID_SOURCES, describe: "broker_confirmed (the listing broker confirmed it), client_said, owner_said (he said it, no other source named) or toured." }),
  saidVia: fact.ref({ label: "relayed by", column: listingHistory.saidVia, to: "contact", describe: "The contact who relayed it (his client's representative, say), by #id." }),
};
/** Every part of a file's reading as a fact of listingHistory: the same facts as the listing's (readingFacts), on its columns. */
const SNAPSHOT_READING_FACTS = { ...ON_HISTORY.stated, ...ON_HISTORY.perMonth, ...ON_HISTORY.asRead, ...ON_HISTORY.kept, ...ON_HISTORY.marks, ...SNAPSHOT_ONLY };
/** A file's reading is history: none of its parts is searched or shown as a field of its own (as `fields` was not). */
const SNAPSHOT_HIDDEN = Object.fromEntries(Object.keys(SNAPSHOT_READING_FACTS).map((k) => [k, READ_FROM_FILES]));

export const LISTING_SNAPSHOT = defineEntity({
  name: "listing_snapshot",
  label: "listing as a file stated it",
  plural: "listings as a file stated them",
  owner: "realestate",
  table: listingHistory,
  idColumn: listingHistory.id,
  tenantColumn: listingHistory.businessId,
  changeKind: "listing_snapshot",
  labelField: "fileName", identity: ["fileName"],
  parent: { fact: "listingId", to: () => MARKET_LISTING as never, read: { apart: "a listing's readings are its history, each file's reading, read by kind listing_snapshot" } },
  facts: {
    listingId: fact.ref({ label: "listing", column: listingHistory.listingId, to: "market_listing", describe: "The listing it is a reading of, by #id." }),
    propertyKey: { ...fact.text({ label: "listing key", column: listingHistory.propertyKey, maxLength: 320, describe: "The listing's key in the file." }), copyOf: "market_listing.propertyKey" },
    documentId: fact.ref({ label: "file", column: listingHistory.documentId, to: "upload", describe: "The upload that states it, by #id; none when he said it in chat." }),
    fileName: fact.text({ label: "file name", column: listingHistory.fileName, maxLength: 255, describe: "The file's name; none when he said it in chat." }),
    // WHERE THE READING CAME FROM (0081): one of his files, or what he said in chat (change_record), with its change set.
    source: fact.enum({ label: "from", column: listingHistory.source, vocabulary: LISTING_SOURCES, describe: "file (one of his files) or chat (what he said)." }),
    changeKey: fact.text({ label: "change set", column: listingHistory.changeKey, maxLength: 64, describe: "A chat reading's change set on the record of changes." }),
    sourceKind: { ...fact.enum({ label: "kind of file", column: listingHistory.sourceKind, vocabulary: LISTING_SOURCE_KINDS, describe: "report (a market report or export) or broker_flyer (a listing broker's own flyer), from what the file was named." }), ownOf: "the kind of file this reading came from; a deal's or his listing's source is theirs" },
    observedAt: fact.datetime({ label: "as of", column: listingHistory.observedAt, describe: "When the file came in, or when he said it: what it says was true then." }),
    // What the file's row states, each part typed (step 6; it was the object fact `fields`). Each a reading kept as the file stated it: a
    // copy of the listing's fact (its building's, for a building's facts), its home (build-1031 Rule 5).
    ...asCopies(SNAPSHOT_READING_FACTS, (k) => ON_BUILDING[k] ?? (k in MARKET_LISTING.facts ? `market_listing.${k}` : null)),
  },
  unread: unreadOf(listingHistory),
  create: { required: ["propertyKey", "source", "observedAt", "address"] },
  update: {
    forbidden: {
      propertyKey: "a reading belongs to its listing key in its file",
      documentId: "a reading belongs to the file that states it",
      source: "a reading stays where it came from",
      changeKey: "a chat reading stays on the change it was said in",
    },
  },
  search: { exclude: SNAPSHOT_HIDDEN },
  display: { hide: { changeKey: "the change set's own key on the record of changes", propertyKey: "its listing's key, made from the address and space", ...SNAPSHOT_HIDDEN } },
  removable: {
    column: listingHistory.removedAt,
    why: "a row the same file, read again, no longer has is taken off by a mark with the moment, never deleted (rule 5); read again with it, it is put back",
  },
});

export const COMP_KINDS = ["lease", "sale"] as const;

export const COMP = defineEntity({
  name: "comp",
  label: "comp",
  owner: "realestate",
  table: comps,
  idColumn: comps.id,
  tenantColumn: comps.businessId,
  // The day as the file wrote it before G3.14b, kept and read by nothing: the day is dealOn (build-1031 Rule 1B).
  unread: [comps.dealDate],
  changeKind: "comp",
  labelField: "address", identity: ["address"],
  facts: {
    documentId: fact.ref({ label: "file", column: comps.documentId, to: "upload", describe: "The comps file it came from, by #id." }),
    fileName: { ...fact.text({ label: "file name", column: comps.fileName, maxLength: 255, describe: "The file's name." }), ownOf: "the comps file this closed deal was read from" },
    rowNo: fact.integer({ label: "row", column: comps.rowNo, unit: "count", min: 1, describe: "Its row under the file's headings (1 is the first)." }),
    kind: fact.enum({ label: "kind of comp", column: comps.kind, vocabulary: COMP_KINDS, describe: "lease (a signed lease) or sale (a closed sale)." }),
    address: { ...fact.text({ label: "address", column: comps.address, maxLength: 320, describe: "Its address." }), ownOf: "the closed deal's own address, as the comps file prints it" },
    // Searched as a whole value (query_records kind comp, filter town): the comp's own search, no hand filter (rule 1).
    town: { ...fact.text({ label: "town", column: comps.town, maxLength: 120, match: "whole", describe: "Its town." }), ownOf: "the closed deal's own town" },
    sizeSf: fact.integer({ label: "size", column: comps.sizeSf, unit: "sq_ft", min: 0, describe: "Its size, SF." }),
    rentYear: fact.number({ label: "starting rent a year", column: comps.rentYear, unit: "usd_per_year", min: 0, describe: "A lease's starting rent per SF per year." }),
    price: fact.number({ label: "price", column: comps.price, unit: "usd", min: 0, describe: "A sale's price, dollars." }),
    pricePerSf: fact.number({ label: "price a foot", column: comps.pricePerSf, unit: "usd", min: 0, describe: "A sale's price per SF, dollars." }),
    dealOn: fact.date({ label: "signed or closed", column: comps.dealOn, precision: comps.dealOnPrecision, describe: "The day it was signed or closed." }),
    term: fact.text({ label: "term", column: comps.term, maxLength: 120, describe: "The term as the file writes it." }),
    leaseType: { ...fact.text({ label: "lease type", column: comps.leaseType, maxLength: 120, describe: "The lease type as the file writes it." }), ownOf: "the closed deal's own lease type" },
    // The file's whole row, heading by heading. Document, not a fact: the file's row as written (spec 4.4 as-written), kept as
    // history and never read for a value; the comp's values are the facts above (step 6, 10-19).
    fields: fact.object({ label: "the file's row", column: comps.fields, shape: z.object({}).catchall(z.string()) as never, describe: "The file's own row, as written (document, not a fact: never read for a value)." }),
  },
  create: { required: ["documentId", "fileName", "rowNo", "kind", "address", "fields"] },
  update: { forbidden: { documentId: "a comp belongs to the file it came from", rowNo: "a comp is its file's row" } },
  search: { exclude: { fields: "the file's row as written, kept as history only" } },
  removable: {
    column: comps.removedAt,
    why: "a row the same comps file, read again, no longer has is taken off by a mark with the moment, never deleted (rule 5)",
  },
});

/** A cell of a file's row: every column the row writes (row), or one named for a figure that holds no figure (notTyped). */
export const LISTING_CELL_KINDS = ["row", "notTyped"] as const;

/** ONE CELL OF A FILE'S ROW, AS WRITTEN (step 6, 10-19): on a listing or on one file's reading of it. Were `row` and `notTyped`. */
export const LISTING_CELL = defineEntity({
  name: "listingCell",
  label: "cell of a file's row", plural: "cells of a file's row",
  owner: "realestate",
  table: listingCells,
  idColumn: listingCells.id,
  tenantColumn: listingCells.businessId,
  changeKind: "listing_cell",
  labelField: "heading", identity: [],
  facts: {
    listingId: fact.ref({ label: "listing", column: listingCells.listingId, to: "market_listing", describe: "The listing it is on, by #id; none on a file's reading." }),
    historyId: fact.ref({ label: "file's reading", column: listingCells.historyId, to: "listing_snapshot", describe: "The file's reading it is on, by #id; none on a listing." }),
    kind: fact.enum({ label: "cell is", column: listingCells.kind, vocabulary: LISTING_CELL_KINDS, describe: "row (the row as written) or notTyped (no figure under a figure's column)." }),
    position: fact.integer({ label: "place", column: listingCells.position, unit: "count", min: 0, describe: "Its place in the row, from 0." }),
    heading: fact.words({ label: "heading", column: listingCells.heading, maxLength: WHOLE, notFor: [], describe: "The column's heading, as written." }),
    cell: fact.words({ label: "cell", column: listingCells.cell, maxLength: WHOLE, notFor: [], describe: "The cell, as written." }),
    // A cell that held no figure, by what it would have been (the reading's notUnderstood): the listing's fact, or his field.
    fact: fact.text({ label: "would have been", column: listingCells.fact, maxLength: 40, describe: "On a notTyped cell: the listing's fact the cell would have fed, by its name." }),
    fieldKey: fact.text({ label: "your field", column: listingCells.fieldKey, maxLength: 40, describe: "On a notTyped cell: his own field the cell would have fed, by its key." }),
    fieldLabel: fact.text({ label: "your field's label", column: listingCells.fieldLabel, maxLength: Number.MAX_SAFE_INTEGER, describe: "On a notTyped cell: that field's label, as he named it." }),
    removedAt: fact.datetime({ label: "taken off", column: listingCells.removedAt, describe: "When a later write no longer had it (kept, never deleted)." }),
  },
  create: { required: ["kind", "position", "heading", "cell"], forbidden: { removedAt: "a cell is taken off after it is kept" } },
  update: { forbidden: { listingId: "a cell stays on its listing", historyId: "a cell stays on its reading", position: "a cell keeps its place" } },
  search: { exclude: { listingId: READ_FROM_FILES, historyId: READ_FROM_FILES, kind: READ_FROM_FILES, position: READ_FROM_FILES, fact: READ_FROM_FILES, fieldKey: READ_FROM_FILES, fieldLabel: READ_FROM_FILES, removedAt: READ_FROM_FILES } },
}) as unknown as EntityContract;

/**
 * THE LISTING'S TYPED VALUES, MADE FROM ITS READING (the listing contract, 10-18): every part of the reading a file states and
 * the listing shows (its stated facts and its rents per month; the rent as quoted is kept with what was worked out), as its fact
 * types it: a whole number rounded as the column keeps it, words whole (never cut: longer than the column keeps is named,
 * tooLongOf), nothing given as none. Derived, so a value the reading keeps and the contract types cannot be left out.
 */
export const LISTING_VALUE_FACTS: string[] = READING_PARTS.filter((k) => !Object.prototype.hasOwnProperty.call(LISTING_HIDDEN, k));
/**
 * WHAT THE FILES STATE OF A LISTING (rule 2): every part a file states and what the import worked out from it (the rents per
 * month, the unit quoted, what a word was said to mean, the largest contiguous size). Written on a listing only where it has
 * none; a value that differs is kept as on file and its difference logged. Every other fact the import writes is its own:
 * which files list it, the newest, when, which reading, where in a report.
 */
export const LISTING_READ_VALUES: string[] = [...Object.keys(ON_LISTING.stated), ...Object.keys(ON_LISTING.perMonth), ...Object.keys(ON_LISTING.asRead)];
export function listingValuesOf(f: Partial<ListingFieldsTyped>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of LISTING_VALUE_FACTS) {
    const fa = MARKET_LISTING.facts[k as keyof typeof MARKET_LISTING.facts];
    const v = (f as Record<string, unknown>)[k];
    // None stated: no key (rule 2), so a value on file is never met by a none it did not state.
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) continue;
    // A value not of its type is passed as it is, so the store refuses the row out loud (never made none here).
    if (fa.kind === "integer") out[k] = typeof v === "number" ? Math.round(v) : v;
    // Words longer than the listing's column keeps are never cut (hard rule 1; W5 F7): the address is passed whole, so the store
    // refuses the row out loud; any other is not put in the column (tooLongOf names it) and stays whole on the file's reading.
    else if (fa.kind === "text" && typeof v === "string" && v.length > fa.maxLength && k !== "address") continue;
    else out[k] = v;
  }
  return out;
}

/** The words of a reading longer than the listing's column keeps, each by its fact, label and the column's length (not the address). Pure. */
export function tooLongOf(f: Partial<ListingFieldsTyped>): Array<{ fact: string; label: string; max: number; asWritten: string }> {
  return LISTING_VALUE_FACTS.flatMap((k) => {
    const fa = MARKET_LISTING.facts[k as keyof typeof MARKET_LISTING.facts] as { kind: string; label: string; maxLength?: number };
    const v = (f as Record<string, unknown>)[k];
    return k !== "address" && fa.kind === "text" && typeof v === "string" && fa.maxLength != null && v.length > fa.maxLength ? [{ fact: k, label: fa.label, max: fa.maxLength, asWritten: v }] : [];
  });
}

/**
 * THE LARGEST CONTIGUOUS SIZE A ROW STATES (the building's, else the floor's), from the reader's own two columns of the
 * row as written: worked out once when the reading is written (maxContigSf), never read off the row again. Pure.
 */
export function contigOfRow(row: Array<[string, string]> | null | undefined): number | null {
  const cell = (heading: string) => Number(String((row ?? []).find(([h]) => h === heading)?.[1] ?? "").replace(/[^0-9.]/g, "")) || 0; // parse-only: the digits of a number
  // "Building Contig SF" is the same column under its longer heading (build-1030 M1: a report printing it was left among the extras).
  const most = Math.max(cell("Bldg Contig SF"), cell("Building Contig SF"), cell("Floor Contig SF"));
  return most > 0 ? most : null;
}

/** One cell not understood, by the fact or his field it would have fed, and the cell as written (the reading's notUnderstood). */
export type NotUnderstood = { fact?: string | null; field?: string | null; label?: string | null; asWritten: string };
/**
 * The parts of a reading kept apart from the typed columns: the row and the cells that held no figure (LISTING_CELL), and
 * those same cells by what each would have been (notUnderstood: one for each notTyped cell, in its order, kept on its row).
 */
export type ReadingCells = { row: Array<[string, string]>; notTyped: Array<[string, string]>; notUnderstood: NotUnderstood[] };

const none = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);

/**
 * A READING AS THE FACTS OF ITS TABLE (step 6): for a listing (`listing`), its typed values as the contract keeps them
 * (listingValuesOf); for a file's reading (`snapshot`), every value as the file states it; then, for both, the rest of the
 * reading by its own facts (what was worked out, the import's own, his marks), each only where it is stated (rule 2). The
 * row and the cells that held no figure are not here: they are LISTING_CELL rows (readingCellsOf). Pure.
 */
export function readingFactsOf(f: Partial<ListingFieldsTyped>, kind: "listing" | "snapshot"): Record<string, unknown> {
  const out: Record<string, unknown> = kind === "listing" ? listingValuesOf(f) : {};
  const given = f as Record<string, unknown>;
  for (const k of [...READING_PARTS, ...Object.keys(ON_LISTING.marks)]) {
    if (SHAPED.has(k) || (kind === "listing" && LISTING_VALUE_FACTS.indexOf(k) >= 0)) continue;
    if (!none(given[k])) out[k] = Array.isArray(given[k]) ? [...(given[k] as unknown[])] : given[k];
  }
  const meant = Object.entries(f.meant ?? {});
  if (meant.some(([, v]) => v === "yes")) out.meantYes = meant.filter(([, v]) => v === "yes").map(([k]) => k);
  if (meant.some(([, v]) => v === "no")) out.meantNo = meant.filter(([, v]) => v === "no").map(([k]) => k);
  if (f.setAside?.at) out.setAsideAt = f.setAside.at;
  const contig = f.maxContigSf ?? contigOfRow(f.row);
  if (contig != null) out.maxContigSf = contig;
  if (kind === "snapshot") for (const k of Object.keys(SNAPSHOT_ONLY)) if (!none(given[k])) out[k] = given[k];
  for (const [k, col] of Object.entries(REPORT_PLACE)) { const v = f.report?.[k as keyof ReportPlace]; if (!none(v)) out[col] = v; }
  return out;
}

/**
 * A reading's row and its cells that held no figure, as LISTING_CELL rows take them, each notTyped cell with what it would
 * have been (notUnderstood, made beside it in the same order: listingRows.ts). A notUnderstood that is not its notTyped cell
 * is refused out loud. Pure.
 */
export function readingCellsOf(f: Partial<ListingFieldsTyped>): ReadingCells {
  const notTyped = (f.notTyped ?? []).map(([h, c]) => [h, c] as [string, string]);
  const notUnderstood = (f.notUnderstood ?? []).map((x) => ({ fact: x.fact ?? null, field: x.field ?? null, label: x.label ?? null, asWritten: x.asWritten }));
  notUnderstood.forEach((x, i) => {
    if (!notTyped[i] || notTyped[i][1] !== x.asWritten) throw new Error(`a cell not understood ("${x.asWritten}") is not the reading's cell ${i + 1} that held no figure`);
  });
  return { row: (f.row ?? []).map(([h, c]) => [h, c] as [string, string]), notTyped, notUnderstood };
}

/**
 * A READING PUT TOGETHER AGAIN FROM ITS TYPED FACTS AND ITS CELLS (step 6): every part where its fact holds it, by the same
 * declaration (readingFacts), and the cells. Pure.
 */
export function readingOf(facts: Record<string, unknown>, cells: ReadingCells | undefined): ListingFieldsTyped {
  const out: Record<string, unknown> = { address: String(facts.address ?? "") };
  for (const k of [...READING_PARTS, ...Object.keys(ON_LISTING.marks)]) {
    if (k === "address" || SHAPED.has(k) || facts[k] == null) continue;
    out[k] = facts[k];
  }
  const yes = (facts.meantYes as string[] | null) ?? [], no = (facts.meantNo as string[] | null) ?? [];
  if (yes.length || no.length) out.meant = Object.fromEntries([...yes.map((k) => [k, "yes"]), ...no.map((k) => [k, "no"])]);
  if (facts.setAsideAt != null) out.setAside = { at: String(facts.setAsideAt) };
  // HIS MARK THAT THE SPACE IS NO LONGER AVAILABLE (spaceGone.ts), carried with every reading so no reader says it is free (10-23).
  if (facts.offMarketAs != null) { out.offMarketAs = facts.offMarketAs; out.offMarketOn = facts.offMarketOn ?? null; }
  const report = Object.fromEntries(Object.entries(REPORT_PLACE).filter(([, col]) => facts[col] != null).map(([k, col]) => [k, facts[col]]));
  if (Object.keys(report).length) out.report = report;
  for (const k of Object.keys(SNAPSHOT_ONLY)) if (facts[k] != null) out[k] = facts[k];
  // Where each feature comes from (0213), carried with the listing's reading so matching can say it.
  for (const k of Object.keys(FEATURE_SOURCE_FACTS)) if (facts[k] != null) out[k] = facts[k];
  if (cells?.row.length) out.row = cells.row;
  if (cells?.notTyped.length) out.notTyped = cells.notTyped;
  if (cells?.notUnderstood.length) out.notUnderstood = cells.notUnderstood;
  return out as ListingFieldsTyped;
}

/** The facts a file states, by name (the columns a file's headings are named for): kept under its old name for its readers. */
export const LISTING_FIELDS = ON_LISTING.stated;
