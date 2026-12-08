/**
 * THE BUILDING, ONE CONTRACT (entity contracts, 10-17).
 *
 * Every fact the audit found on a building (properties), each typed and bound to its column, the kind of property from
 * the ONE list (vocabularies.ts PROPERTY_KINDS; apartments kept in the column as "multifamily", as the building's op set_kind keeps
 * them). The deal's open op takes its create facts, its op update on kind property its update facts, the property screen's form both. The address
 * key that keeps one building one row is derived from the address and town on every write that moves them.
 */
import { properties } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { propertyKey } from "../deals";
import { PROPERTY_KIND_STORED, PROPERTY_KINDS } from "./vocabularies";
import { z } from "zod";
import { EXTRA, PIPELINE } from "../uploadV2/handback";

/** The kinds a building keeps when a deal names another (review, 10-01; kept from the deleted upsertProperty). */
const KINDS_A_DEAL_KEEPS: ReadonlySet<string> = new Set(["single_family", "student", "affordable"]);

/** A building's facts but his notes (the notes may hold none of them). */
const PROPERTY_FACTS = {
  name: fact.text({ label: "building name", column: properties.name, maxLength: 200, describe: "The building's own name, when it has one (\"Delcoro Industrial Center\")." }),
  address: { ...fact.text({ label: "address", column: properties.address, maxLength: 300, describe: "The street address, as he said it." }), ownOf: "the building's own street address; a space's address carries its suite" },
  city: fact.text({ label: "town", column: properties.city, maxLength: 120, describe: "The building's town, as he said it." }),
  state: fact.text({ label: "state", column: properties.state, maxLength: 32, describe: "The building's state." }),
  postalCode: fact.text({ label: "ZIP code", column: properties.postalCode, maxLength: 16, describe: "The building's ZIP code." }),
  apn: fact.text({ label: "parcel number", column: properties.apn, maxLength: 40, describe: "The assessor parcel number (APN)." }),
  propertyType: fact.enum({ label: "kind of building", short: "building kind", column: properties.propertyType, vocabulary: PROPERTY_KINDS, open: "property_kind", storedAs: PROPERTY_KIND_STORED, describe: "The kind of building; ask him when his words do not say." }),
  buildingSf: fact.integer({ label: "building size", short: "building", column: properties.buildingSf, unit: "sq_ft", describe: "The whole building's size in SF, a number (\"the building is 9,800 sf\" is 9800); never a suite's." }),
  lotSf: fact.integer({ label: "parcel size", column: properties.lotSf, unit: "sq_ft", describe: "The parcel's size in SF, a number." }),
  yearBuilt: fact.integer({ label: "year built", short: "built", column: properties.yearBuilt, unit: "year", min: 1700, max: 2100, describe: "The year it was built." }),
  unitCount: fact.integer({ label: "units", column: properties.unitCount, unit: "count", min: 0, describe: "How many units the building has." }),
  askingPrice: fact.number({ label: "building asking price", column: properties.askingPrice, unit: "usd", describe: "The building's asking price in dollars, a number (4200000)." }),
  grossRentYear: fact.number({ label: "gross rent a year", column: properties.grossRentYear, unit: "usd_per_year", describe: "The building's gross rent in dollars a year, a number." }),
  tenantCount: fact.integer({ label: "tenants", column: properties.tenantCount, unit: "count", describe: "How many tenants the building has." }),
  dockHighDoors: fact.integer({ label: "dock-high doors in the building", column: properties.dockHighDoors, unit: "count", min: 0,
    describe: "How many dock-high doors the WHOLE BUILDING has, a number (\"the building has 4 dock-high doors\" is 4). Never the doors of one space: those are the listing's own specs.doors." }),
  ownerContactId: fact.ref({ label: "owner", column: properties.ownerContactId, to: "contact", describe: "The owner's contact #id." }),
  // THE BUILDING'S POWER, ONE TYPED PLACE (0110, #93): the fallback of each of its suites that states none.
  powerAmps: { ...fact.number({ label: "electrical service", column: properties.powerAmps, unit: "amps", min: 0, describe: "The whole building's electrical service in amps, a number (\"800A\" is 800). A suite's own is the listing's powerAmps." }), ownOf: "the building's electrical service; a suite's own is the suite's (0201)" },
};

/**
 * WHAT THE UPLOAD PIPELINE KEEPS ON A BUILDING BESIDE ITS FACTS (0096, 0098; UPLOAD-PLAN phase 0): the report's own property ID
 * (sourcePropertyId; externalRef stays the rent roll's import reference, never written here), the values
 * as printed, the page and the document it was read from, its leasing contact, every other fact the document states of it
 * (extras), and which pipeline wrote it. Written only by the pipeline's save (a domain write); never in a chat form, never searched,
 * never shown as machinery (rule 9).
 */
const PIPELINE_FACTS = {
  sourcePropertyId: fact.text({ label: "property ID", column: properties.sourcePropertyId, maxLength: 120, describe: "The property's own ID in the document (\"PRT-02026\")." }),
  addressRaw: fact.words({ label: "address as printed", column: properties.addressRaw, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "The address exactly as the document prints it." }),
  buildingSfRaw: fact.words({ label: "building size as printed", column: properties.buildingSfRaw, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "The building size exactly as printed." }),
  yearBuiltRaw: fact.words({ label: "year built as printed", column: properties.yearBuiltRaw, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "The year built exactly as printed." }),
  sourcePage: { ...fact.integer({ label: "page", column: properties.sourcePage, unit: "count", min: 1, describe: "The page it was read from." }), ownOf: "the page this building was read from; each record keeps its own" },
  sourceDocumentId: fact.ref({ label: "read from", column: properties.sourceDocumentId, to: "upload", describe: "The upload its current state is from." }),
  sourceAsOf: { ...fact.datetime({ label: "as of", column: properties.sourceAsOf, describe: "When the document its current state is from is as of: its own date, else its upload's time." }), ownOf: "the day this building's current state is as of; a space's is its own file's" },
  leasingContactId: fact.ref({ label: "leasing contact", column: properties.leasingContactId, to: "contact", describe: "The building's leasing contact, by #id." }),
  extras: fact.object({ label: "other facts", column: properties.extras, shape: z.object({}).catchall(EXTRA), describe: "Every other fact the document states of the building, each {value, unit, basis, raw, page}." }),
  pipeline: { ...fact.enum({ label: "written by", column: properties.pipeline, vocabulary: [PIPELINE] as const, describe: "The pipeline that wrote it." }), ownOf: "the pipeline that wrote this building; each record keeps its own" },
  parserVersion: { ...fact.integer({ label: "parser", column: properties.parserVersion, unit: "count", min: 0, describe: "The parser that read it." }), ownOf: "the parser that read this building; each record keeps its own" },
  pipelineJobId: { ...fact.integer({ label: "job", column: properties.pipelineJobId, unit: "count", min: 0, describe: "The job that wrote it." }), ownOf: "the job that wrote this building; each record keeps its own" },
};
const BY_THE_PIPELINE = "written only by the upload pipeline's save";
/** The street part of its key, made by the database (0196, build-1031 Rule 1C): what a space on it must share. Never written, searched or shown. */
const STREET_KEY = "made by the database from its address key; a space's building link is checked against it";
/** Columns an import or the building's own derive writes, never a form (build-1031 Rule 1B). */
const BY_IMPORT = { addressKey: "made from its address and town", externalRef: "written by a rent roll import", managed: "set by a rent roll import or a tenant added", importedFromDocumentId: "written by the import that made it" };
const PIPELINE_ONLY = Object.fromEntries(Object.keys(PIPELINE_FACTS).map((k) => [k, BY_THE_PIPELINE])) as Record<keyof typeof PIPELINE_FACTS, string>;

export const PROPERTY = defineEntity({
  name: "property",
  label: "building",
  owner: "realestate",
  table: properties,
  version: properties.version,
  idColumn: properties.id,
  tenantColumn: properties.businessId,
  changeKind: "building_facts",
  // Its other facts are its extras, where the upload keeps them; a fact said in chat goes there too (#93, otherFacts.ts).
  otherFacts: "extras",
  // The upload's extras key power is the one typed power fact (0110, #93).
  otherFactsAs: { power: "powerAmps" },
  labelField: "address", identity: ["address", "name"],
  facts: {
    ...PROPERTY_FACTS,
    // His notes hold none of the facts above, by their names on the contract itself: a fact added is kept out of the notes too.
    notes: fact.words({ label: "notes", column: properties.notes, maxLength: 2000, notFor: Object.keys(PROPERTY_FACTS), describe: "His words about the building that are no fact above: never a size, a figure, a kind or a day." }),
    ...PIPELINE_FACTS,
    streetKey: fact.text({ label: "street key", column: properties.streetKey, maxLength: 300, describe: "The street part of its address key, made by the database (0196)." }),
    // ITS OTHER COLUMNS, IN THE REGISTRY (build-1031 Rule 1B): its identity, and what an import keeps of it.
    addressKey: fact.text({ label: "address key", column: properties.addressKey, maxLength: 300, describe: "Its address and town, normalized: the building's identity on the account, made from its address." }),
    externalRef: fact.text({ label: "imported id", column: properties.externalRef, maxLength: 120, describe: "The id it carries in a system it was imported from (a rent roll), so a re-import updates it." }),
    managed: fact.boolean({ label: "managed by us", column: properties.managed, describe: "We manage this building: set by a rent roll import or a tenant added." }),
    importedFromDocumentId: fact.ref({ label: "made by import of", column: properties.importedFromDocumentId, to: "upload", describe: "The upload whose import made this building, by #id." }),
  },
  create: {
    // The address is needed to make a building (the rule below), but a form that may open a deal with no building yet
    // (the deal's open op) takes it as optional; a create without one is refused by the rule, never made with a made-up one.
    required: [],
    forbidden: { ...PIPELINE_ONLY, streetKey: STREET_KEY, ...BY_IMPORT },
    mustHave: ["address"],
    derive: (f) => ({ addressKey: propertyKey(String(f.address ?? ""), (f.city as string | null) ?? null) }),
  },
  update: {
    // The owner is set by the building's op owner only, which asks before replacing one and keeps the earlier one (roles-1027).
    forbidden: { ...PIPELINE_ONLY, streetKey: STREET_KEY, ...BY_IMPORT, ownerContactId: "the owner is set by op owner, which asks him before replacing one and keeps the earlier owner as its past owner" },
    derive: (f, changed) => (changed.some((k) => k === "address" || k === "city") ? { addressKey: propertyKey(String(f.address ?? ""), (f.city as string | null) ?? null) } : {}),
  },
  search: { exclude: { ...PIPELINE_ONLY, streetKey: STREET_KEY, addressKey: BY_IMPORT.addressKey, externalRef: BY_IMPORT.externalRef, importedFromDocumentId: BY_IMPORT.importedFromDocumentId } },
  // ONE BUILDING PER ADDRESS AND TOWN (the deleted deals.ts upsertProperty's rule, kept; the listing slice, 10-17): found by its address
  // key, what is given is written over what is on file, except the address it was found by and his notes; a building kept
  // as a single-family home, student or affordable housing keeps its kind (a deal can only say "apartments").
  upsert: {
    by: "addressKey",
    never: ["address", "notes"],
    keeps: { propertyType: (stored) => KINDS_A_DEAL_KEEPS.has(String(stored ?? "")) },
  },
  // TAKEN OFF BY MARKING, NEVER DELETED (G3.14b, 10-17; rule 5): a building an import made and the same file no longer has,
  // with no tenant and no deal on it, is marked with the moment; it is out of every read, and undo puts it back. The same
  // address given again (an import, a deal) finds it and puts it back (store upsert).
  removable: {
    column: properties.removedAt,
    why: "a building the same rent roll made and no longer has, with nothing on it, is taken off by a mark with the moment; the row and everything kept on it stay, and undo or the same address given again puts it back (rule 5)",
    addStays: "a building made from chat or an import is never taken back by undoing its add: tenants, deals and documents hang off it",
  },
  // THE BUILDING'S CARD IN A LIST (rule 9, figures first; W4's screens and the phone read it in place of hand summary lines):
  // its kind, its size, its units, its dock doors, its asking price, its town; the record whole is one tap away.
  display: { card: ["propertyType", "buildingSf", "unitCount", "dockHighDoors", "askingPrice", "city"], hide: { streetKey: "the record's own machinery", addressKey: "the record's own machinery", externalRef: "an id of another system", importedFromDocumentId: "an upload's own #id", sourceAsOf: "the record's own machinery", pipeline: "the record's own machinery", parserVersion: "the record's own machinery", pipelineJobId: "the record's own machinery", sourceDocumentId: "the record's own machinery" } },
  // Every fact is searched from its type (defineEntity.ts): the words (address, town, notes) are no values and are not.
  rules: [
    (f, c) => (c.touched("address", "city") && !propertyKey(String(f.address ?? ""), (f.city as string | null) ?? null) ? `"${String(f.address ?? "")}" does not look like an address.` : null),
  ],
});

/** A building's kind in his words ("apartments", "medical office"), from the typed kind. Pure. */
export const PROPERTY_KIND_WORDS: Record<(typeof PROPERTY_KINDS)[number], string> = {
  office: "office", industrial: "industrial", flex: "flex", retail: "retail", medical: "medical office", land: "land",
  apartments: "apartments", single_family: "single-family home", student: "student housing", affordable: "affordable housing",
};
