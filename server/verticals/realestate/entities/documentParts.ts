/**
 * WHAT A BROKERAGE'S DOCUMENT WAS MADE FROM, ONE CONTRACT PER TABLE (step 6, 10-19; the owner's rule 14; migrations
 * 0061-0068). The document itself is horizontal (entities/horizontal/document.ts); these are the brokerage's kinds' own
 * values: the records a document is linked to by a list, a filled paper's blanks and fields, a form-made document's figures
 * and rows, a survey's places as shown, the client's needs as they stood, a memorandum review's claims, a small document's
 * own values. Until step 6 they were one JSON column ("inputs"); that column is kept as it is and read by nothing.
 *
 * DESCRIBED (the module's `described`): written and read by documentValues.ts only, in the document's own write; no record
 * kind of the doors.
 */
import {
  deliverableAcknowledgments, deliverableCapitalWorks, deliverableCarryItems, deliverableClientPageChecks, deliverableClientPageRows, deliverableClientPages, deliverableDetails, deliverableFields,
  deliverableFlyerHighlights, deliverableFlyers, deliverableLinks, deliverableMemoranda, deliverableMemorandumTenants,
  deliverableOmClaims, deliverableOmReviews, deliverablePapers, deliverablePhotos, deliverableRequirementFeatures,
  deliverableRequirementPlaceRules, deliverableRequirements, deliverableStatementLines, deliverableStatementMaintenance,
  deliverableStatementRepairs, deliverableStatements, deliverableStatementUnits, deliverableSurveyRows, deliverableSurveys,
  deliverableSurveySpaces, deliverableValuationComps, deliverableValuations,
  deliverables,
} from "../../../../drizzle/schema";
import { asc, desc, getTableColumns, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { DOCUMENT } from "../../../entities/horizontal/document";
import { entityView } from "../../../entities/view";
import { FIELD_TESTS, TIE_DAY_PRECISIONS } from "../requirement";
import { NEED_CLASSES } from "./search";

const WHOLE = Number.MAX_SAFE_INTEGER;
const doc = () => DOCUMENT as unknown as EntityContract;
const MARKED = "taken off when the document was written again; kept, never deleted (rule 5)";
const ON_ITS_DOCUMENT = "written with its document only (documentValues.ts)";
/** How a need was weighed when the document was made: kept with its copy of the search, never a fact to find a document by. */
const WEIGHED = "how a need was weighed, as the search held it; not a fact to find a document by";

export const DOCUMENT_LINK = defineEntity({
  name: "documentLink", label: "document's link", plural: "document's links", owner: "realestate",
  table: deliverableLinks, idColumn: deliverableLinks.id, tenantColumn: deliverableLinks.businessId,
  changeKind: "document_link", labelField: "role", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableLinks.deliverableId, to: "document", describe: "The document, by #id." }),
    position: fact.integer({ label: "place", column: deliverableLinks.position, unit: "count", min: 0, describe: "Its place among the document's links of its role, from 0." }),
    role: { ...fact.enum({ label: "link", column: deliverableLinks.role, vocabulary: ["put_on", "company", "template", "listing", "replaced_by"] as const, describe: "put_on: another deal it is on; company: a company's deal a history covers; template: a form in a packet; listing: a listing chosen for a page; replaced_by: the newer document." }), ownOf: "as printed on this document" },
    dealId: fact.ref({ label: "deal", column: deliverableLinks.dealId, to: "deal", describe: "The deal, by #id." }),
    templateId: fact.ref({ label: "form", column: deliverableLinks.templateId, to: "template", describe: "The form, by #id." }),
    listingId: fact.ref({ label: "listing", column: deliverableLinks.listingId, to: "market_listing", describe: "The listing, by #id." }),
    linkedDeliverableId: fact.ref({ label: "newer document", column: deliverableLinks.linkedDeliverableId, to: "document", describe: "The document that replaced it, by #id." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableLinks.removedAt, describe: "When the link was taken off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "role"], forbidden: { removedAt: MARKED } },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT, role: ON_ITS_DOCUMENT } },
  /** One per place of its role on its document (deliverable_links_place_uq): a place written again takes the new record and is put back. */
  put: { on: ["deliverableId", "role", "position"] },
});

export const DOCUMENT_ACKNOWLEDGMENT = defineEntity({
  name: "documentAcknowledgment", label: "name typed at an off-market link", plural: "names typed at an off-market link", owner: "realestate",
  table: deliverableAcknowledgments, idColumn: deliverableAcknowledgments.id, tenantColumn: deliverableAcknowledgments.businessId,
  changeKind: "document_acknowledgment", labelField: "name", identity: ["name"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableAcknowledgments.deliverableId, to: "document", describe: "The document, by #id." }),
    position: fact.integer({ label: "place", column: deliverableAcknowledgments.position, unit: "count", min: 0, describe: "Its place in order, from 0." }),
    name: fact.text({ label: "name", column: deliverableAcknowledgments.name, maxLength: 120, describe: "The name the reader typed." }),
    acknowledgedAt: fact.datetime({ label: "when", column: deliverableAcknowledgments.acknowledgedAt, describe: "When it was typed." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableAcknowledgments.removedAt, describe: "When it was taken off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "name", "acknowledgedAt"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_PAPER = defineEntity({
  name: "documentPaper", label: "filled paper's values", owner: "realestate",
  table: deliverablePapers, idColumn: deliverablePapers.id, tenantColumn: deliverablePapers.businessId,
  changeKind: "document_paper", labelField: "packetKey", identity: ["packetKey"],
  // WHO A LETTER IS ADDRESSED TO HAS ONE HOME, ITS PRINTED DEAR/TO FIELD (Rule 5, BUILD-1031; documentValues.ts printedAddresseesOf): the old
  // addressedTo column is kept on file and read by nothing.
  unread: [deliverablePapers.addressedTo],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverablePapers.deliverableId, to: "document", describe: "The paper, by #id." }),
    blanks: fact.list({ label: "still blank", column: deliverablePapers.blanks, item: z.string(), describe: "The lines of the form still blank, each by its plain name." }),
    onForm: fact.list({ label: "already on the form", column: deliverablePapers.onForm, item: z.string(), describe: "The term keys Claude marked as already filled by a blank of the form." }),
    leaseDated: fact.text({ label: "lease dated", column: deliverablePapers.leaseDated, maxLength: WHOLE, describe: "The day the lease is dated, as he said it." }),
    packetKey: fact.text({ label: "packet", column: deliverablePapers.packetKey, maxLength: WHOLE, describe: "The packet it was filled in." }),
    packetKind: fact.text({ label: "kind of packet", column: deliverablePapers.packetKind, maxLength: WHOLE, describe: "The kind of packet (a lender packet, an owner packet)." }),
    contents: fact.list({ label: "contents", column: deliverablePapers.contents, item: z.string(), describe: "The titles of the documents in the packet, in order." }),
    earlierFileKeys: fact.list({ label: "earlier files", column: deliverablePapers.earlierFileKeys, item: z.string(), describe: "The files the letter held before it was filled again." }),
    termsRoundId: fact.ref({ label: "round it states", column: deliverablePapers.termsRoundId, to: "termsRound", describe: "The round of terms the letter was filled from, by #id." }),
  },
  create: { required: ["deliverableId"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_FIELD = defineEntity({
  name: "documentField", label: "field of a filled paper", plural: "fields of a filled paper", owner: "realestate",
  table: deliverableFields, idColumn: deliverableFields.id, tenantColumn: deliverableFields.businessId,
  changeKind: "document_field", labelField: "name", identity: ["name"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableFields.deliverableId, to: "document", describe: "The paper, by #id." }),
    position: fact.integer({ label: "place", column: deliverableFields.position, unit: "count", min: 0, describe: "Its place on the paper, from 0." }),
    name: fact.text({ label: "name", column: deliverableFields.name, maxLength: WHOLE, describe: "The field's plain name (a letter's)." }),
    label: fact.text({ label: "label", column: deliverableFields.label, maxLength: WHOLE, describe: "The blank's label on the form (a tenant letter's)." }),
    field: { ...fact.text({ label: "term", column: deliverableFields.field, maxLength: WHOLE, describe: "The term it fills from." }), ownOf: "as printed on this document" },
    value: { ...fact.words({ label: "value", column: deliverableFields.value, maxLength: WHOLE, notFor: [], describe: "What the paper prints there." }), ownOf: "as printed on this document" },
    state: fact.enum({ label: "state", column: deliverableFields.state, vocabulary: ["ok", "missing", "untraced"] as const, describe: "ok: filled; missing: still blank; untraced: filled from nothing on record." }),
    say: fact.text({ label: "how to fill it", column: deliverableFields.say, maxLength: WHOLE, describe: "The sentence that fills it." }),
    token: fact.text({ label: "blank", column: deliverableFields.token, maxLength: WHOLE, describe: "The form's own blank it is." }),
    said: fact.words({ label: "from", column: deliverableFields.said, maxLength: WHOLE, notFor: [], describe: "Where its value came from, as said." }),
    naming: fact.boolean({ label: "blank for its name", column: deliverableFields.naming, describe: "true when it is still blank only for how it is named." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableFields.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "state"], forbidden: { removedAt: MARKED } },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_MEMORANDUM = defineEntity({
  name: "documentMemorandum", label: "memorandum's figures", owner: "realestate",
  table: deliverableMemoranda, idColumn: deliverableMemoranda.id, tenantColumn: deliverableMemoranda.businessId,
  changeKind: "document_memorandum", labelField: "propertyName", identity: ["propertyName"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableMemoranda.deliverableId, to: "document", describe: "The memorandum, by #id." }),
    propertyName: { ...fact.text({ label: "property", column: deliverableMemoranda.propertyName, maxLength: WHOLE, describe: "The property's name as given." }), ownOf: "as printed on this document" },
    address: { ...fact.text({ label: "address", column: deliverableMemoranda.address, maxLength: WHOLE, describe: "Its address as given." }), ownOf: "as printed on this document" },
    askingPrice: { ...fact.number({ label: "asking price", column: deliverableMemoranda.askingPrice, unit: "usd", min: 0, describe: "The asking price, dollars." }), ownOf: "as printed on this document" },
    buildingSf: { ...fact.number({ label: "building", column: deliverableMemoranda.buildingSf, unit: "sq_ft", min: 0, describe: "The building's size." }), ownOf: "as printed on this document" },
    landSf: { ...fact.number({ label: "land", column: deliverableMemoranda.landSf, unit: "sq_ft", min: 0, describe: "The parcel's size." }), ownOf: "as printed on this document" },
    occupancyPct: { ...fact.number({ label: "occupancy", column: deliverableMemoranda.occupancyPct, unit: "percent", min: 0, describe: "Occupancy, percent." }), ownOf: "as printed on this document" },
    grossScheduledIncome: { ...fact.number({ label: "gross scheduled income", column: deliverableMemoranda.grossScheduledIncome, unit: "usd_per_year", min: 0, describe: "Gross scheduled rent, a year." }), ownOf: "as printed on this document" },
    expenseRecoveries: { ...fact.number({ label: "expense recoveries", column: deliverableMemoranda.expenseRecoveries, unit: "usd_per_year", min: 0, describe: "Expense recoveries, a year." }), ownOf: "as printed on this document" },
    operatingExpenses: { ...fact.number({ label: "operating expenses", column: deliverableMemoranda.operatingExpenses, unit: "usd_per_year", min: 0, describe: "Operating expenses, a year." }), ownOf: "as printed on this document" },
    notes: fact.words({ label: "notes", column: deliverableMemoranda.notes, maxLength: WHOLE, notFor: [], describe: "What he typed that fits no field." }),
  },
  create: { required: ["deliverableId", "propertyName", "address"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_MEMORANDUM_TENANT = defineEntity({
  name: "documentMemorandumTenant", label: "tenant on a memorandum", plural: "tenants on a memorandum", owner: "realestate",
  table: deliverableMemorandumTenants, idColumn: deliverableMemorandumTenants.id, tenantColumn: deliverableMemorandumTenants.businessId,
  changeKind: "document_memorandum_tenant", labelField: "name", identity: ["name"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableMemorandumTenants.deliverableId, to: "document", describe: "The memorandum, by #id." }),
    position: fact.integer({ label: "place", column: deliverableMemorandumTenants.position, unit: "count", min: 0, describe: "Its place on the rent roll, from 0." }),
    name: fact.text({ label: "tenant", column: deliverableMemorandumTenants.name, maxLength: WHOLE, describe: "The tenant's name." }),
    sf: fact.number({ label: "size", column: deliverableMemorandumTenants.sf, unit: "sq_ft", min: 0, describe: "The space it takes." }),
    leaseType: { ...fact.text({ label: "lease type", column: deliverableMemorandumTenants.leaseType, maxLength: WHOLE, describe: "NNN, MG, FSG, as given." }), ownOf: "as printed on this document" },
    expiry: fact.text({ label: "expiry", column: deliverableMemorandumTenants.expiry, maxLength: WHOLE, describe: "When its lease ends, as written." }),
    annualRent: fact.number({ label: "rent a year", column: deliverableMemorandumTenants.annualRent, unit: "usd_per_year", min: 0, describe: "Its rent a year." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableMemorandumTenants.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "name"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_CAPITAL_WORK = defineEntity({
  name: "documentCapitalWork", label: "capital work on a memorandum", plural: "capital works on a memorandum", owner: "realestate",
  table: deliverableCapitalWorks, idColumn: deliverableCapitalWorks.id, tenantColumn: deliverableCapitalWorks.businessId,
  changeKind: "document_capital_work", labelField: "title", identity: ["title"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableCapitalWorks.deliverableId, to: "document", describe: "The memorandum, by #id." }),
    position: fact.integer({ label: "place", column: deliverableCapitalWorks.position, unit: "count", min: 0, describe: "Its place in order, from 0." }),
    year: fact.text({ label: "year", column: deliverableCapitalWorks.year, maxLength: WHOLE, describe: "The year, as written." }),
    title: fact.text({ label: "work", column: deliverableCapitalWorks.title, maxLength: WHOLE, describe: "What was done." }),
    detail: fact.words({ label: "detail", column: deliverableCapitalWorks.detail, maxLength: WHOLE, notFor: [], describe: "More about it." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableCapitalWorks.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "title"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_PHOTO = defineEntity({
  name: "documentPhoto", label: "photo on a document", plural: "photos on a document", owner: "realestate",
  table: deliverablePhotos, idColumn: deliverablePhotos.id, tenantColumn: deliverablePhotos.businessId,
  changeKind: "document_photo", labelField: "position", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverablePhotos.deliverableId, to: "document", describe: "The document, by #id." }),
    position: fact.integer({ label: "place", column: deliverablePhotos.position, unit: "count", min: 0, describe: "Its place, the cover first." }),
    mediaAssetId: fact.ref({ label: "photo", column: deliverablePhotos.mediaAssetId, to: "media", describe: "The photo, by #id." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverablePhotos.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "mediaAssetId"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_VALUATION = defineEntity({
  name: "documentValuation", label: "opinion of value's figures", owner: "realestate",
  table: deliverableValuations, idColumn: deliverableValuations.id, tenantColumn: deliverableValuations.businessId,
  changeKind: "document_valuation", labelField: "propertyName", identity: ["propertyName"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableValuations.deliverableId, to: "document", describe: "The opinion, by #id." }),
    propertyName: { ...fact.text({ label: "property", column: deliverableValuations.propertyName, maxLength: WHOLE, describe: "The property's name as given." }), ownOf: "as printed on this document" },
    address: { ...fact.text({ label: "address", column: deliverableValuations.address, maxLength: WHOLE, describe: "Its address as given." }), ownOf: "as printed on this document" },
    ownerName: fact.text({ label: "owner", column: deliverableValuations.ownerName, maxLength: WHOLE, describe: "Who it is prepared for." }),
    propertyType: { ...fact.text({ label: "type", column: deliverableValuations.propertyType, maxLength: WHOLE, describe: "Retail, office, industrial, as given." }), ownOf: "as printed on this document" },
    buildingSf: { ...fact.number({ label: "building", column: deliverableValuations.buildingSf, unit: "sq_ft", min: 0, describe: "Rentable area." }), ownOf: "as printed on this document" },
    landSf: { ...fact.number({ label: "land", column: deliverableValuations.landSf, unit: "sq_ft", min: 0, describe: "The parcel." }), ownOf: "as printed on this document" },
    yearBuilt: { ...fact.text({ label: "built", column: deliverableValuations.yearBuilt, maxLength: WHOLE, describe: "The year built, as written." }), ownOf: "as printed on this document" },
    occupancyPct: { ...fact.number({ label: "occupancy", column: deliverableValuations.occupancyPct, unit: "percent", min: 0, describe: "Occupancy, percent." }), ownOf: "as printed on this document" },
    tenantCount: fact.number({ label: "tenants", column: deliverableValuations.tenantCount, unit: "count", min: 0, describe: "How many tenants." }),
    grossScheduledIncome: { ...fact.number({ label: "gross scheduled income", column: deliverableValuations.grossScheduledIncome, unit: "usd_per_year", min: 0, describe: "A year." }), ownOf: "as printed on this document" },
    expenseRecoveries: { ...fact.number({ label: "expense recoveries", column: deliverableValuations.expenseRecoveries, unit: "usd_per_year", min: 0, describe: "A year." }), ownOf: "as printed on this document" },
    otherIncome: fact.number({ label: "other income", column: deliverableValuations.otherIncome, unit: "usd_per_year", min: 0, describe: "A year." }),
    operatingExpenses: { ...fact.number({ label: "operating expenses", column: deliverableValuations.operatingExpenses, unit: "usd_per_year", min: 0, describe: "A year." }), ownOf: "as printed on this document" },
    capRates: fact.list({ label: "cap rates", column: deliverableValuations.capRates, item: z.number(), describe: "The cap rates he wants shown, percent." }),
    vacancyPct: fact.number({ label: "vacancy", column: deliverableValuations.vacancyPct, unit: "percent", min: 0, describe: "His vacancy assumption." }),
    managementPct: fact.number({ label: "management", column: deliverableValuations.managementPct, unit: "percent", min: 0, describe: "His management assumption." }),
    reservesPerSf: fact.number({ label: "reserves", column: deliverableValuations.reservesPerSf, unit: "usd", min: 0, describe: "Reserves per SF a year." }),
    noiBasis: fact.enum({ label: "income basis", column: deliverableValuations.noiBasis, vocabulary: ["in_place", "stabilized", "pro_forma"] as const, describe: "Which income is capitalised." }),
    effectiveDate: fact.text({ label: "effective date", column: deliverableValuations.effectiveDate, maxLength: 20, describe: "The opinion's effective date." }),
    recommendedListPrice: fact.number({ label: "list price", column: deliverableValuations.recommendedListPrice, unit: "usd", min: 0, describe: "The list price he recommends." }),
    listPriceRationale: fact.words({ label: "why that price", column: deliverableValuations.listPriceRationale, maxLength: WHOLE, notFor: [], describe: "Why." }),
    notes: fact.words({ label: "notes", column: deliverableValuations.notes, maxLength: WHOLE, notFor: [], describe: "What he wants reflected." }),
  },
  create: { required: ["deliverableId", "propertyName", "address"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
  search: { exclude: { capRates: "the cap rates an opinion shows, read with it, never a filter" } },
});

export const DOCUMENT_VALUATION_COMP = defineEntity({
  name: "documentValuationComp", label: "comparable on an opinion of value", plural: "comparables on an opinion of value", owner: "realestate",
  table: deliverableValuationComps, idColumn: deliverableValuationComps.id, tenantColumn: deliverableValuationComps.businessId,
  changeKind: "document_valuation_comp", labelField: "address", identity: ["address"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableValuationComps.deliverableId, to: "document", describe: "The opinion, by #id." }),
    position: fact.integer({ label: "place", column: deliverableValuationComps.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    address: { ...fact.text({ label: "address", column: deliverableValuationComps.address, maxLength: WHOLE, describe: "The comparable's address." }), ownOf: "as printed on this document" },
    saleDate: fact.text({ label: "sold", column: deliverableValuationComps.saleDate, maxLength: WHOLE, describe: "When it sold, as written." }),
    salePrice: fact.number({ label: "price", column: deliverableValuationComps.salePrice, unit: "usd", min: 0, describe: "What it sold for." }),
    buildingSf: { ...fact.number({ label: "building", column: deliverableValuationComps.buildingSf, unit: "sq_ft", min: 0, describe: "Its size." }), ownOf: "as printed on this document" },
    capRatePct: fact.number({ label: "cap rate", column: deliverableValuationComps.capRatePct, unit: "percent", min: 0, describe: "Its cap rate." }),
    adjustmentPct: fact.number({ label: "adjustment", column: deliverableValuationComps.adjustmentPct, unit: "percent", min: -100, describe: "His net adjustment." }),
    adjustmentNote: fact.words({ label: "why adjusted", column: deliverableValuationComps.adjustmentNote, maxLength: WHOLE, notFor: [], describe: "Why." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableValuationComps.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "address"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_FLYER = defineEntity({
  name: "documentFlyer", label: "flyer's values", owner: "realestate",
  table: deliverableFlyers, idColumn: deliverableFlyers.id, tenantColumn: deliverableFlyers.businessId,
  changeKind: "document_flyer", labelField: "propertyName", identity: ["propertyName"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableFlyers.deliverableId, to: "document", describe: "The flyer, by #id." }),
    propertyName: { ...fact.text({ label: "property", column: deliverableFlyers.propertyName, maxLength: WHOLE, describe: "The name it prints." }), ownOf: "as printed on this document" },
    address: { ...fact.text({ label: "address", column: deliverableFlyers.address, maxLength: WHOLE, describe: "The address it prints." }), ownOf: "as printed on this document" },
    purpose: fact.enum({ label: "lease or sale", column: deliverableFlyers.purpose, vocabulary: ["for_lease", "for_sale"] as const, describe: "for_lease or for_sale." }),
    askingPrice: { ...fact.words({ label: "rate or price", column: deliverableFlyers.askingPrice, maxLength: WHOLE, notFor: [], describe: "As it prints it." }), ownOf: "as printed on this document" },
    availableSf: fact.words({ label: "size", column: deliverableFlyers.availableSf, maxLength: WHOLE, notFor: [], describe: "As it prints it." }),
    propertyType: { ...fact.text({ label: "use", column: deliverableFlyers.propertyType, maxLength: WHOLE, describe: "As it prints it." }), ownOf: "as printed on this document" },
    features: fact.list({ label: "bullets", column: deliverableFlyers.features, item: z.string(), describe: "Its bullet lines." }),
    leaveOff: fact.list({ label: "bullets left off", column: deliverableFlyers.leaveOff, item: z.string(), describe: "The bullets he left off, as listed." }),
    contactName: { ...fact.text({ label: "contact", column: deliverableFlyers.contactName, maxLength: WHOLE, describe: "The contact it prints." }), ownOf: "as printed on this document" },
    contactPhone: { ...fact.text({ label: "phone", column: deliverableFlyers.contactPhone, maxLength: WHOLE, describe: "The phone it prints." }), ownOf: "as printed on this document" },
    contactEmail: fact.text({ label: "email", column: deliverableFlyers.contactEmail, maxLength: WHOLE, describe: "The email it prints." }),
    licenseNumber: fact.text({ label: "license", column: deliverableFlyers.licenseNumber, maxLength: WHOLE, describe: "The license number it prints." }),
    notes: fact.words({ label: "his line", column: deliverableFlyers.notes, maxLength: WHOLE, notFor: [], describe: "His own line for it." }),
    look: { ...fact.text({ label: "look", column: deliverableFlyers.look, maxLength: 40, describe: "The design it was drawn in." }), ownOf: "as printed on this document" },
    headline: fact.words({ label: "headline", column: deliverableFlyers.headline, maxLength: WHOLE, notFor: [], describe: "The headline written for it." }),
    blurb: fact.words({ label: "blurb", column: deliverableFlyers.blurb, maxLength: WHOLE, notFor: [], describe: "The blurb written for it." }),
  },
  create: { required: ["deliverableId", "propertyName", "address"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_FLYER_HIGHLIGHT = defineEntity({
  name: "documentFlyerHighlight", label: "flyer's sidebar fact", plural: "flyer's sidebar facts", owner: "realestate",
  table: deliverableFlyerHighlights, idColumn: deliverableFlyerHighlights.id, tenantColumn: deliverableFlyerHighlights.businessId,
  changeKind: "document_flyer_highlight", labelField: "label", identity: ["label"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableFlyerHighlights.deliverableId, to: "document", describe: "The flyer, by #id." }),
    position: fact.integer({ label: "place", column: deliverableFlyerHighlights.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    label: fact.text({ label: "label", column: deliverableFlyerHighlights.label, maxLength: WHOLE, describe: "Its label." }),
    value: { ...fact.words({ label: "value", column: deliverableFlyerHighlights.value, maxLength: WHOLE, notFor: [], describe: "Its value as written." }), ownOf: "as printed on this document" },
    removedAt: fact.datetime({ label: "taken off", column: deliverableFlyerHighlights.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "label", "value"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_STATEMENT = defineEntity({
  name: "documentStatement", label: "owner statement's values", owner: "realestate",
  table: deliverableStatements, idColumn: deliverableStatements.id, tenantColumn: deliverableStatements.businessId,
  changeKind: "document_statement", labelField: "periodLabel", identity: ["periodLabel"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableStatements.deliverableId, to: "document", describe: "The statement, by #id." }),
    propertyName: { ...fact.text({ label: "building", column: deliverableStatements.propertyName, maxLength: WHOLE, describe: "The building as printed." }), ownOf: "as printed on this document" },
    address: { ...fact.text({ label: "address", column: deliverableStatements.address, maxLength: WHOLE, describe: "Its address as printed." }), ownOf: "as printed on this document" },
    periodLabel: { ...fact.text({ label: "month", column: deliverableStatements.periodLabel, maxLength: WHOLE, describe: "The period as the manager wrote it." }), ownOf: "as printed on this document" },
    landlordName: fact.text({ label: "owner", column: deliverableStatements.landlordName, maxLength: WHOLE, describe: "The owner it is for." }),
    managerName: fact.text({ label: "manager", column: deliverableStatements.managerName, maxLength: WHOLE, describe: "Who manages it." }),
    managementFeePct: fact.number({ label: "fee (percent)", column: deliverableStatements.managementFeePct, unit: "percent", min: 0, describe: "The fee as a percent of what was collected." }),
    managementFeeFlat: fact.number({ label: "fee (flat)", column: deliverableStatements.managementFeeFlat, unit: "usd", min: 0, describe: "A flat fee." }),
    openingBalance: fact.number({ label: "opening balance", column: deliverableStatements.openingBalance, unit: "usd", min: -1e15, describe: "The balance it opened with." }),
    notes: fact.words({ label: "notes", column: deliverableStatements.notes, maxLength: WHOLE, notFor: [], describe: "His note." }),
    grossIncome: fact.number({ label: "gross income", column: deliverableStatements.grossIncome, unit: "usd", min: -1e15, describe: "What came in, as computed." }),
    totalOut: fact.number({ label: "total out", column: deliverableStatements.totalOut, unit: "usd", min: -1e15, describe: "Everything that left, as computed." }),
    netToOwner: fact.number({ label: "net to owner", column: deliverableStatements.netToOwner, unit: "usd", min: -1e15, describe: "What the owner is owed, as computed." }),
    managementFee: fact.number({ label: "fee", column: deliverableStatements.managementFee, unit: "usd", min: -1e15, describe: "The fee, as computed." }),
    rentDue: { ...fact.number({ label: "rent due", column: deliverableStatements.rentDue, unit: "usd", min: -1e15, describe: "The rent owed over its units, as computed." }), ownOf: "the statement's total over its units, as computed; a unit's rent due is that unit's own" },
    rentCollected: fact.number({ label: "rent collected", column: deliverableStatements.rentCollected, unit: "usd", min: -1e15, describe: "The rent that arrived over its units, as computed." }),
    arrears: fact.number({ label: "arrears", column: deliverableStatements.arrears, unit: "usd", min: -1e15, describe: "Rent owed and not paid, as computed." }),
    collectionRatePct: fact.number({ label: "collected (percent)", column: deliverableStatements.collectionRatePct, unit: "percent", min: -1e15, describe: "What arrived as a percent of what was owed, as computed." }),
    otherIncomeTotal: fact.number({ label: "other income", column: deliverableStatements.otherIncomeTotal, unit: "usd", min: -1e15, describe: "Its lines of other income together, as computed." }),
    expensesTotal: fact.number({ label: "expenses", column: deliverableStatements.expensesTotal, unit: "usd", min: -1e15, describe: "Its lines of expense together, as computed." }),
    repairsCost: fact.number({ label: "repairs", column: deliverableStatements.repairsCost, unit: "usd", min: -1e15, describe: "Its repairs' costs together, as computed." }),
    closingBalance: fact.number({ label: "closing balance", column: deliverableStatements.closingBalance, unit: "usd", min: -1e15, describe: "The balance it closed with, as computed." }),
  },
  create: { required: ["deliverableId", "propertyName", "address", "periodLabel"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_STATEMENT_UNIT = defineEntity({
  name: "documentStatementUnit", label: "unit on a statement", plural: "units on a statement", owner: "realestate",
  table: deliverableStatementUnits, idColumn: deliverableStatementUnits.id, tenantColumn: deliverableStatementUnits.businessId,
  changeKind: "document_statement_unit", labelField: "unit", identity: ["unit"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableStatementUnits.deliverableId, to: "document", describe: "The statement, by #id." }),
    position: fact.integer({ label: "place", column: deliverableStatementUnits.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    unit: { ...fact.text({ label: "unit", column: deliverableStatementUnits.unit, maxLength: WHOLE, describe: "The unit." }), ownOf: "as printed on this document" },
    tenant: fact.text({ label: "tenant", column: deliverableStatementUnits.tenant, maxLength: WHOLE, describe: "Who is in it." }),
    rentDue: fact.number({ label: "rent due", column: deliverableStatementUnits.rentDue, unit: "usd", min: 0, describe: "What was owed." }),
    rentPaid: fact.number({ label: "rent paid", column: deliverableStatementUnits.rentPaid, unit: "usd", min: 0, describe: "What arrived." }),
    leaseExpiry: fact.text({ label: "lease ends", column: deliverableStatementUnits.leaseExpiry, maxLength: WHOLE, describe: "As written." }),
    status: fact.text({ label: "status", column: deliverableStatementUnits.status, maxLength: WHOLE, describe: "occupied, vacant, notice." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableStatementUnits.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "unit"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_STATEMENT_LINE = defineEntity({
  name: "documentStatementLine", label: "line of money on a statement", plural: "lines of money on a statement", owner: "realestate",
  table: deliverableStatementLines, idColumn: deliverableStatementLines.id, tenantColumn: deliverableStatementLines.businessId,
  changeKind: "document_statement_line", labelField: "label", identity: ["label"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableStatementLines.deliverableId, to: "document", describe: "The statement, by #id." }),
    position: fact.integer({ label: "place", column: deliverableStatementLines.position, unit: "count", min: 0, describe: "Its place in its list, from 0." }),
    side: { ...fact.enum({ label: "in or out", column: deliverableStatementLines.side, vocabulary: ["other_income", "expense"] as const, describe: "other_income or expense." }), ownOf: "its own record's fact (a statement line's income or expense), not a deal's side" },
    label: fact.text({ label: "label", column: deliverableStatementLines.label, maxLength: WHOLE, describe: "What it is." }),
    amount: fact.number({ label: "amount", column: deliverableStatementLines.amount, unit: "usd", min: -1e15, describe: "Dollars." }),
    date: { ...fact.text({ label: "day", column: deliverableStatementLines.date, maxLength: WHOLE, describe: "As written." }), ownOf: "as printed on this document" },
    note: { ...fact.words({ label: "note", column: deliverableStatementLines.note, maxLength: WHOLE, notFor: [], describe: "A note." }), ownOf: "as printed on this document" },
    removedAt: fact.datetime({ label: "taken off", column: deliverableStatementLines.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "side", "label", "amount"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_STATEMENT_REPAIR = defineEntity({
  name: "documentStatementRepair", label: "repair on a statement", plural: "repairs on a statement", owner: "realestate",
  table: deliverableStatementRepairs, idColumn: deliverableStatementRepairs.id, tenantColumn: deliverableStatementRepairs.businessId,
  changeKind: "document_statement_repair", labelField: "description", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableStatementRepairs.deliverableId, to: "document", describe: "The statement, by #id." }),
    position: fact.integer({ label: "place", column: deliverableStatementRepairs.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    date: { ...fact.text({ label: "day", column: deliverableStatementRepairs.date, maxLength: WHOLE, describe: "As written." }), ownOf: "as printed on this document" },
    description: fact.words({ label: "repair", column: deliverableStatementRepairs.description, maxLength: WHOLE, notFor: [], describe: "What was repaired." }),
    cost: { ...fact.number({ label: "cost", column: deliverableStatementRepairs.cost, unit: "usd", min: 0, describe: "Dollars." }), ownOf: "as printed on this document" },
    vendor: fact.text({ label: "vendor", column: deliverableStatementRepairs.vendor, maxLength: WHOLE, describe: "Who did it." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableStatementRepairs.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "description"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_STATEMENT_MAINTENANCE = defineEntity({
  name: "documentStatementMaintenance", label: "maintenance on a statement", plural: "maintenance on a statement", owner: "realestate",
  table: deliverableStatementMaintenance, idColumn: deliverableStatementMaintenance.id, tenantColumn: deliverableStatementMaintenance.businessId,
  changeKind: "document_statement_maintenance", labelField: "description", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableStatementMaintenance.deliverableId, to: "document", describe: "The statement, by #id." }),
    position: fact.integer({ label: "place", column: deliverableStatementMaintenance.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    description: fact.words({ label: "work", column: deliverableStatementMaintenance.description, maxLength: WHOLE, notFor: [], describe: "What needs doing." }),
    urgency: { ...fact.enum({ label: "urgency", column: deliverableStatementMaintenance.urgency, vocabulary: ["urgent", "soon", "routine"] as const, describe: "urgent, soon or routine." }), ownOf: "as printed on this document" },
    estimate: fact.number({ label: "estimate", column: deliverableStatementMaintenance.estimate, unit: "usd", min: 0, describe: "Dollars." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableStatementMaintenance.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "description"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_SURVEY = defineEntity({
  name: "documentSurvey", label: "survey's values", owner: "realestate",
  table: deliverableSurveys, idColumn: deliverableSurveys.id, tenantColumn: deliverableSurveys.businessId,
  changeKind: "document_survey", labelField: "presentedBy", identity: ["presentedBy"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableSurveys.deliverableId, to: "document", describe: "The survey, by #id." }),
    presentedBy: fact.text({ label: "presented by", column: deliverableSurveys.presentedBy, maxLength: WHOLE, describe: "Who presents it." }),
    criteria: fact.words({ label: "needs as typed", column: deliverableSurveys.criteria, maxLength: WHOLE, notFor: ["sizeMinSf", "rentValue"], describe: "What the client asked for, as typed on its form; never read for a figure." }),
    sourceName: { ...fact.text({ label: "made from", column: deliverableSurveys.sourceName, maxLength: WHOLE, describe: "The export it was made from." }), ownOf: "as printed on this document" },
    coverBasis: fact.text({ label: "cover's mark", column: deliverableSurveys.coverBasis, maxLength: 64, describe: "The mark of what its cover note is written from." }),
    followUps: fact.list({ label: "follow-ups", column: deliverableSurveys.followUps, item: z.string(), describe: "The client search's open tasks as the survey showed them, in order (0199)." }),
    followUpTaskIds: fact.list({ label: "follow-up tasks", column: deliverableSurveys.followUpTaskIds, item: z.number(), describe: "Each follow-up's task, by #id, in the same order (0199)." }),
    basedOn: fact.words({ label: "reports it rests on", column: deliverableSurveys.basedOn, maxLength: WHOLE, notFor: [], describe: "The reports its places rest on, as shown (its coverage line, 0185)." }),
  },
  search: { exclude: { followUpTaskIds: "the tasks a survey showed, by #id, read with it, never a filter" } },
  create: { required: ["deliverableId"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_SURVEY_ROW = defineEntity({
  name: "documentSurveyRow", label: "place on a survey", plural: "places on a survey", owner: "realestate",
  table: deliverableSurveyRows, idColumn: deliverableSurveyRows.id, tenantColumn: deliverableSurveyRows.businessId,
  changeKind: "document_survey_row", labelField: "address", identity: ["address"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableSurveyRows.deliverableId, to: "document", describe: "The survey, by #id." }),
    position: fact.integer({ label: "place", column: deliverableSurveyRows.position, unit: "count", min: 0, describe: "Its place on the survey, from 0." }),
    listingId: fact.ref({ label: "listing", column: deliverableSurveyRows.listingId, to: "market_listing", describe: "The listing it is, by #id." }),
    address: { ...fact.text({ label: "address", column: deliverableSurveyRows.address, maxLength: WHOLE, describe: "As the survey shows it." }), copyOf: "market_listing.address" },
    status: fact.text({ label: "status", column: deliverableSurveyRows.status, maxLength: WHOLE, describe: "Active, Off Market, as shown." }),
    propertyDescription: fact.words({ label: "description", column: deliverableSurveyRows.propertyDescription, maxLength: WHOLE, notFor: [], describe: "As shown." }),
    notes: fact.words({ label: "note", column: deliverableSurveyRows.notes, maxLength: WHOLE, notFor: [], describe: "As shown." }),
    // The listing's town is itself the building's (market_listing.town copyOf property.city): the one home is the building's.
    town: { ...fact.text({ label: "town", column: deliverableSurveyRows.town, maxLength: WHOLE, describe: "Its town as his listing states it." }), copyOf: "property.city" },
    sourceFile: { ...fact.text({ label: "export", column: deliverableSurveyRows.sourceFile, maxLength: WHOLE, describe: "The export its row was read from." }), copyOf: "market_listing.lastFileName" },
    shortlistRole: fact.enum({ label: "shortlist role", column: deliverableSurveyRows.shortlistRole, vocabulary: ["preferred", "backup"] as const, describe: "preferred or backup, as Claude typed it from his words (0199)." }),
    toured: fact.boolean({ label: "toured", column: deliverableSurveyRows.toured, describe: "true when a held showing of it was on file for the client when the survey was made (0199)." }),
    availableAsOf: fact.date({ label: "availability as of", column: deliverableSurveyRows.availableAsOf, precision: deliverableSurveyRows.availableAsOfPrecision, describe: "The day of the report its availability is from (0199)." }),
    fits: fact.list({ label: "what it meets", column: deliverableSurveyRows.fits, item: z.string(), describe: "What it meets, as shown: worked out by code from typed values (0185, shortlistLines.ts)." }),
    tradeOffs: fact.list({ label: "trade-offs", column: deliverableSurveyRows.tradeOffs, item: z.string(), describe: "Its trade-offs, as shown: worked out by code from typed values (0185, shortlistLines.ts)." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableSurveyRows.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "address"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_SURVEY_SPACE = defineEntity({
  name: "documentSurveySpace", label: "space on a survey", plural: "spaces on a survey", owner: "realestate",
  table: deliverableSurveySpaces, idColumn: deliverableSurveySpaces.id, tenantColumn: deliverableSurveySpaces.businessId,
  changeKind: "document_survey_space", labelField: "label", identity: ["label"],
  parent: { fact: "surveyRowId", to: () => DOCUMENT_SURVEY_ROW as unknown as EntityContract, read: "whole" },
  facts: {
    surveyRowId: fact.ref({ label: "place", column: deliverableSurveySpaces.surveyRowId, to: "documentSurveyRow", describe: "The place on the survey, by #id." }),
    position: fact.integer({ label: "order", column: deliverableSurveySpaces.position, unit: "count", min: 0, describe: "Its place under the address, from 0." }),
    label: fact.text({ label: "space", column: deliverableSurveySpaces.label, maxLength: WHOLE, describe: "1st Floor, Ste 203, as written." }),
    sfMin: fact.number({ label: "least size", column: deliverableSurveySpaces.sfMin, unit: "sq_ft", min: 0, describe: "As shown." }),
    sfMax: fact.number({ label: "most size", column: deliverableSurveySpaces.sfMax, unit: "sq_ft", min: 0, describe: "As shown." }),
    rate: fact.words({ label: "rate", column: deliverableSurveySpaces.rate, maxLength: WHOLE, notFor: ["rateMin", "rateMax"], describe: "The rate as written." }),
    rateMin: fact.number({ label: "least rate", column: deliverableSurveySpaces.rateMin, unit: "usd", min: 0, describe: "Per SF, in its unit." }),
    rateMax: fact.number({ label: "most rate", column: deliverableSurveySpaces.rateMax, unit: "usd", min: 0, describe: "Per SF, in its unit." }),
    rateUnit: fact.enum({ label: "rate per", column: deliverableSurveySpaces.rateUnit, vocabulary: ["month", "year"] as const, describe: "month or year." }),
    maxContiguousSf: fact.number({ label: "most contiguous", column: deliverableSurveySpaces.maxContiguousSf, unit: "sq_ft", min: 0, describe: "As shown." }),
    leaseType: fact.text({ label: "lease type", column: deliverableSurveySpaces.leaseType, maxLength: WHOLE, describe: "Relet, Sublet, New." }),
    dateAvailable: fact.text({ label: "available", column: deliverableSurveySpaces.dateAvailable, maxLength: WHOLE, describe: "As written." }),
    serviceType: fact.text({ label: "services", column: deliverableSurveySpaces.serviceType, maxLength: WHOLE, describe: "As written." }),
    basis: fact.text({ label: "basis", column: deliverableSurveySpaces.basis, maxLength: WHOLE, describe: "The lease basis the services word quotes." }),
    description: fact.words({ label: "description", column: deliverableSurveySpaces.description, maxLength: WHOLE, notFor: [], describe: "As shown." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableSurveySpaces.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["surveyRowId", "position", "label"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_CLIENT_PAGE = defineEntity({
  name: "documentClientPage", label: "client page's values", owner: "realestate",
  table: deliverableClientPages, idColumn: deliverableClientPages.id, tenantColumn: deliverableClientPages.businessId,
  changeKind: "document_client_page", labelField: "client", identity: ["client"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableClientPages.deliverableId, to: "document", describe: "The page, by #id." }),
    sourceName: { ...fact.text({ label: "made from", column: deliverableClientPages.sourceName, maxLength: WHOLE, describe: "The exports it was made from." }), ownOf: "as printed on this document" },
    fromSurvey: fact.boolean({ label: "from the survey", column: deliverableClientPages.fromSurvey, describe: "true when its places are the survey's." }),
    client: fact.text({ label: "client", column: deliverableClientPages.client, maxLength: WHOLE, describe: "The client it names." }),
    look: { ...fact.text({ label: "look", column: deliverableClientPages.look, maxLength: 40, describe: "The design it was drawn in." }), ownOf: "as printed on this document" },
    rentUnit: fact.enum({ label: "rents per", column: deliverableClientPages.rentUnit, vocabulary: ["month", "year"] as const, describe: "What its rents are quoted per." }),
    sourceAt: fact.datetime({ label: "figures as of", column: deliverableClientPages.sourceAt, describe: "When the export it was built from, or last brought up to date from, came in." }),
  },
  create: { required: ["deliverableId"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

export const DOCUMENT_CLIENT_PAGE_ROW = defineEntity({
  name: "documentClientPageRow", label: "place on a client page", plural: "places on a client page", owner: "realestate",
  table: deliverableClientPageRows, idColumn: deliverableClientPageRows.id, tenantColumn: deliverableClientPageRows.businessId,
  changeKind: "document_client_page_row", labelField: "address", identity: ["address"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableClientPageRows.deliverableId, to: "document", describe: "The page, by #id." }),
    position: fact.integer({ label: "place", column: deliverableClientPageRows.position, unit: "count", min: 0, describe: "Its place on the page, from 0." }),
    listingId: fact.ref({ label: "listing", column: deliverableClientPageRows.listingId, to: "market_listing", describe: "The listing it is, by #id." }),
    address: { ...fact.text({ label: "address", column: deliverableClientPageRows.address, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "market_listing.address" },
    town: { ...fact.text({ label: "town", column: deliverableClientPageRows.town, maxLength: WHOLE, describe: "As the page shows it." }), ownOf: "as printed on this document" },
    sfMin: { ...fact.number({ label: "least size", column: deliverableClientPageRows.sfMin, unit: "sq_ft", min: 0, describe: "As the page shows it." }), copyOf: "market_listing.sfMin" },
    sfMax: { ...fact.number({ label: "most size", column: deliverableClientPageRows.sfMax, unit: "sq_ft", min: 0, describe: "As the page shows it." }), copyOf: "market_listing.sfMax" },
    // THE RENT AS THIS PAGE PRINTS IT (Rule 5): per SF in the page's own unit (its rentUnit, month or year; clientPageWork.ts rentsIn), from a
    // listing's rent per SF a month or a survey's rate in its unit. Neither a listing's rent as its file quotes it nor always a month's.
    rentMin: { ...fact.number({ label: "least rent", column: deliverableClientPageRows.rentMin, unit: "usd", min: 0, describe: "Per SF, in the page's unit." }), ownOf: "the rent per SF as this page prints it, in the page's own unit (month or year); a listing's rentMin is its file's quote" },
    rentMax: { ...fact.number({ label: "most rent", column: deliverableClientPageRows.rentMax, unit: "usd", min: 0, describe: "Per SF, in the page's unit." }), ownOf: "the rent per SF as this page prints it, in the page's own unit (month or year); a listing's rentMax is its file's quote" },
    leaseStructure: { ...fact.text({ label: "lease structure", column: deliverableClientPageRows.leaseStructure, maxLength: WHOLE, describe: "As the export writes it." }), copyOf: "market_listing.leaseStructure" },
    sourceFile: { ...fact.text({ label: "export", column: deliverableClientPageRows.sourceFile, maxLength: WHOLE, describe: "The export it was read from." }), copyOf: "market_listing.lastFileName" },
    gone: fact.words({ label: "gone", column: deliverableClientPageRows.gone, maxLength: WHOLE, notFor: [], describe: "The words the page shows when a newer export no longer has it." }),
    confirmedLine: fact.words({ label: "confirmed", column: deliverableClientPageRows.confirmedLine, maxLength: WHOLE, notFor: [], describe: "What the listing broker last confirmed, as the page shows it." }),
    confirmedGone: fact.boolean({ label: "broker said gone", column: deliverableClientPageRows.confirmedGone, describe: "true when the broker said it is no longer available." }),
    // THE PLACE'S OTHER VALUES AS THE PAGE SHOWS THEM (clientPage.ts propertyFrom: each the listing contract's value by its own name).
    state: { ...fact.text({ label: "state", column: deliverableClientPageRows.state, maxLength: WHOLE, describe: "The place's US state, as the page shows it." }), ownOf: "the place's US state as the page shows it; a filled paper field's state is whether it is filled" },
    zip: { ...fact.text({ label: "ZIP code", column: deliverableClientPageRows.zip, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "property.postalCode" },
    spaceUse: { ...fact.text({ label: "space use", column: deliverableClientPageRows.spaceUse, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "market_listing.spaceUse" },
    availability: { ...fact.text({ label: "availability", column: deliverableClientPageRows.availability, maxLength: WHOLE, describe: "As the export writes it." }), copyOf: "market_listing.availability" },
    leaseType: { ...fact.text({ label: "lease type", column: deliverableClientPageRows.leaseType, maxLength: WHOLE, describe: "Direct or sublet, as the export writes it." }), copyOf: "market_listing.leaseType" },
    leaseTerm: { ...fact.text({ label: "lease term", column: deliverableClientPageRows.leaseTerm, maxLength: WHOLE, describe: "The term, as the export writes it." }), copyOf: "market_listing.leaseTerm" },
    floor: { ...fact.text({ label: "floor", column: deliverableClientPageRows.floor, maxLength: WHOLE, describe: "Its floor or suite as the file writes it." }), copyOf: "market_listing.floor" },
    contigSf: { ...fact.number({ label: "largest contiguous size", column: deliverableClientPageRows.contigSf, unit: "sq_ft", min: 0, describe: "As the page shows it, SF." }), copyOf: "market_listing.maxContigSf" },
    clearHeightFt: { ...fact.number({ label: "clear height", column: deliverableClientPageRows.clearHeightFt, unit: "ft", min: 0, describe: "As the page shows it, feet." }), copyOf: "market_listing.clearHeightFt" },
    dockDoors: { ...fact.number({ label: "dock doors", column: deliverableClientPageRows.dockDoors, unit: "count", min: 0, describe: "As the page shows it." }), copyOf: "market_listing.dockDoors" },
    gradeDoors: { ...fact.text({ label: "grade-level doors", column: deliverableClientPageRows.gradeDoors, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "market_listing.gradeDoors" },
    yearBuilt: { ...fact.number({ label: "year built", column: deliverableClientPageRows.yearBuilt, unit: "year", min: 0, describe: "As the page shows it." }), copyOf: "property.yearBuilt" },
    parking: { ...fact.number({ label: "parking", column: deliverableClientPageRows.parking, unit: "count", min: 0, describe: "Parking spaces, as the page shows them (the listing's parkingSpaces, saved under this name)." }), copyOf: "market_listing.parkingSpaces" },
    buildingSf: { ...fact.number({ label: "building size", column: deliverableClientPageRows.buildingSf, unit: "sq_ft", min: 0, describe: "As the page shows it." }), copyOf: "property.buildingSf" },
    leasingCompany: { ...fact.text({ label: "leasing company", column: deliverableClientPageRows.leasingCompany, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "market_listing.leasingCompany" },
    contact: { ...fact.text({ label: "listing contact", column: deliverableClientPageRows.contact, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "market_listing.contact" },
    contactPhone: { ...fact.text({ label: "contact phone", column: deliverableClientPageRows.contactPhone, maxLength: WHOLE, describe: "As the page shows it." }), copyOf: "market_listing.contactPhone" },
    lat: { ...fact.number({ label: "latitude", column: deliverableClientPageRows.lat, unit: "count", min: -90, describe: "The place's point on the page's map." }), copyOf: "market_listing.lat" },
    lon: { ...fact.number({ label: "longitude", column: deliverableClientPageRows.lon, unit: "count", min: -180, describe: "The place's point on the page's map." }), copyOf: "market_listing.lon" },
    confirmedAt: fact.text({ label: "confirmed when", column: deliverableClientPageRows.confirmedAt, maxLength: WHOLE, describe: "When the listing broker last confirmed it, as the page keeps it." }),
    confirmedUnsaid: fact.boolean({ label: "broker left availability unsaid", column: deliverableClientPageRows.confirmedUnsaid, describe: "true when the broker answered without saying whether it is available (the line is shown grey)." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableClientPageRows.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "address"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_CLIENT_PAGE_CHECK = defineEntity({
  name: "documentClientPageCheck", label: "check on a client page", plural: "checks on a client page", owner: "realestate",
  table: deliverableClientPageChecks, idColumn: deliverableClientPageChecks.id, tenantColumn: deliverableClientPageChecks.businessId,
  changeKind: "document_client_page_check", labelField: "label", identity: ["label"],
  parent: { fact: "pageRowId", to: () => DOCUMENT_CLIENT_PAGE_ROW as unknown as EntityContract, read: "whole" },
  facts: {
    pageRowId: fact.ref({ label: "place", column: deliverableClientPageChecks.pageRowId, to: "documentClientPageRow", describe: "The place on the page, by #id." }),
    position: fact.integer({ label: "order", column: deliverableClientPageChecks.position, unit: "count", min: 0, describe: "Its place under the place, from 0." }),
    label: fact.text({ label: "need", column: deliverableClientPageChecks.label, maxLength: WHOLE, describe: "The need it is checked against." }),
    value: fact.words({ label: "stated", column: deliverableClientPageChecks.value, maxLength: WHOLE, notFor: [], describe: "The place's stated value; none when the listing does not say." }),
    verdict: fact.enum({ label: "verdict", column: deliverableClientPageChecks.verdict, vocabulary: ["meets", "misses"] as const, describe: "meets or misses; none when not comparable." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableClientPageChecks.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["pageRowId", "position", "label"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_REQUIREMENT = defineEntity({
  name: "documentRequirement", label: "needs a document was made for", owner: "realestate",
  table: deliverableRequirements, idColumn: deliverableRequirements.id, tenantColumn: deliverableRequirements.businessId,
  changeKind: "document_requirement", labelField: "unreadWords", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableRequirements.deliverableId, to: "document", describe: "The document, by #id." }),
    sizeMinSf: fact.number({ label: "least space", column: deliverableRequirements.sizeMinSf, unit: "sq_ft", min: 0, describe: "As the search held it." }),
    sizeMaxSf: fact.number({ label: "most space", column: deliverableRequirements.sizeMaxSf, unit: "sq_ft", min: 0, describe: "As the search held it." }),
    rentValue: fact.number({ label: "most rent", column: deliverableRequirements.rentValue, unit: "usd_per_sf_per_month", min: 0, describe: "As the search held it." }),
    budgetValue: fact.number({ label: "most a month", column: deliverableRequirements.budgetValue, unit: "usd_per_month", min: 0, describe: "As the search held it." }),
    priceValue: fact.number({ label: "most price", column: deliverableRequirements.priceValue, unit: "usd", min: 0, describe: "As the search held it." }),
    moveInBy: fact.date({ label: "in by", column: deliverableRequirements.moveInBy, precision: deliverableRequirements.moveInByPrecision, describe: "As the search held it." }),
    towns: fact.list({ label: "towns", column: deliverableRequirements.towns, item: z.string(), describe: "As the search held them." }),
    kindKeys: fact.list({ label: "kinds of space", column: deliverableRequirements.kindKeys, item: z.string(), describe: "As the search held them." }),
    unreadWords: fact.words({ label: "needs as written", column: deliverableRequirements.unreadWords, maxLength: WHOLE, notFor: ["sizeMinSf"], describe: "As the search held them." }),
    // THE REST OF THE SEARCH'S COLUMNS, COPIED WITH IT (documentValues.ts writeRequirement: columnsOfFacts; read back by the search's own
    // projection, readDocumentValues): each as the search held it when the document was made.
    rentUnit: { ...fact.text({ label: "most rent per", column: deliverableRequirements.rentUnit, maxLength: 16, describe: "The unit of the most rent (per_sf_month). As the search held it." }), ownOf: "the unit of the client's most rent, as the search held it; a client page's is what its rents are quoted per" },
    rentBasis: fact.text({ label: "most rent's lease basis", column: deliverableRequirements.rentBasis, maxLength: 64, describe: "The lease basis the most rent was said against. As the search held it." }),
    budgetUnit: fact.text({ label: "most a month per", column: deliverableRequirements.budgetUnit, maxLength: 16, describe: "The unit of the monthly budget (per_month). As the search held it." }),
    budgetBasis: fact.text({ label: "monthly budget's lease basis", column: deliverableRequirements.budgetBasis, maxLength: 64, describe: "The lease basis the monthly budget was said against. As the search held it." }),
    priceUnit: fact.text({ label: "most price per", column: deliverableRequirements.priceUnit, maxLength: 16, describe: "The unit of the most price (total). As the search held it." }),
    priceMin: fact.number({ label: "least price", column: deliverableRequirements.priceMin, unit: "usd", min: 0, describe: "A buyer's least for a purchase, dollars. As the search held it." }),
    priceStretchTo: fact.number({ label: "price can stretch to", column: deliverableRequirements.priceStretchTo, unit: "usd", min: 0, describe: "How far a buyer's most can stretch, dollars. As the search held it." }),
    priceClass: fact.enum({ label: "how much the price matters", column: deliverableRequirements.priceClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    sizeAbout: fact.boolean({ label: "space said as about", column: deliverableRequirements.sizeAbout, describe: "Said as about or around. As the search held it." }),
    sizeTolerancePct: fact.number({ label: "space give", column: deliverableRequirements.sizeTolerancePct, unit: "percent", min: 0, describe: "How far a must-have space gives either way, percent, as the search held it." }),
    sizeClass: fact.enum({ label: "how much the space matters", column: deliverableRequirements.sizeClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    rentFloorValue: fact.number({ label: "least rent", column: deliverableRequirements.rentFloorValue, unit: "usd_per_sf_per_month", min: 0, describe: "The lower end of a rent band. As the search held it." }),
    rentFloorUnit: fact.text({ label: "least rent per", column: deliverableRequirements.rentFloorUnit, maxLength: 16, describe: "The unit of the least rent (per_sf_month). As the search held it." }),
    rentAround: fact.boolean({ label: "rent said as around", column: deliverableRequirements.rentAround, describe: "Said as around: it ranks and rules nothing out. As the search held it." }),
    rentStretch: fact.boolean({ label: "rent can stretch", column: deliverableRequirements.rentStretch, describe: "The rent can stretch. As the search held it." }),
    rentTolerancePct: fact.number({ label: "rent give", column: deliverableRequirements.rentTolerancePct, unit: "percent", min: 0, describe: "How far a must-have rent gives either way, percent, as the search held it." }),
    rentClass: fact.enum({ label: "how much the rent matters", column: deliverableRequirements.rentClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    budgetAllIn: fact.boolean({ label: "a month all-in", column: deliverableRequirements.budgetAllIn, describe: "The monthly budget is all-in: base rent and the charges together. As the search held it." }),
    budgetAround: fact.boolean({ label: "a month said as around", column: deliverableRequirements.budgetAround, describe: "Said as around: it ranks and rules nothing out. As the search held it." }),
    budgetStretch: fact.boolean({ label: "a month can stretch", column: deliverableRequirements.budgetStretch, describe: "The monthly budget can stretch for the right one. As the search held it." }),
    budgetTolerancePct: fact.number({ label: "monthly budget give", column: deliverableRequirements.budgetTolerancePct, unit: "percent", min: 0, describe: "How far a must-have monthly budget gives either way, percent, as the search held it." }),
    budgetClass: fact.enum({ label: "how much the monthly budget matters", column: deliverableRequirements.budgetClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    clearHeightFt: { ...fact.number({ label: "clear height", column: deliverableRequirements.clearHeightFt, unit: "ft", min: 0, describe: "The least clear height, feet. As the search held it." }), ownOf: "a need: the least clear height the client asks for, as the search held it; not a space's figure" },
    clearHeightPreferFt: fact.number({ label: "clear height preferred", column: deliverableRequirements.clearHeightPreferFt, unit: "ft", min: 0, describe: "The clear height they would rather have, feet. As the search held it." }),
    clearHeightClass: fact.enum({ label: "how much the clear height matters", column: deliverableRequirements.clearHeightClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    dockDoors: { ...fact.integer({ label: "dock doors", column: deliverableRequirements.dockDoors, unit: "count", min: 0, describe: "The least dock doors. As the search held it." }), ownOf: "a need: the least dock doors the client asks for, as the search held it; not a space's figure" },
    dockDoorsPrefer: fact.integer({ label: "dock doors preferred", column: deliverableRequirements.dockDoorsPrefer, unit: "count", min: 0, describe: "The dock doors they would rather have. As the search held it." }),
    dockDoorsClass: fact.enum({ label: "how much the dock doors matters", column: deliverableRequirements.dockDoorsClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    parkingSpaces: { ...fact.integer({ label: "parking spaces", column: deliverableRequirements.parkingSpaces, unit: "count", min: 0, describe: "The least parking spaces. As the search held it." }), ownOf: "a need: the parking the client asks for, as the search held it; not a space's figure" },
    parkingPrefer: fact.integer({ label: "parking preferred", column: deliverableRequirements.parkingPrefer, unit: "count", min: 0, describe: "The parking they would rather have. As the search held it." }),
    parkingClass: fact.enum({ label: "how much the parking matters", column: deliverableRequirements.parkingClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    areasBetween: fact.boolean({ label: "between the two towns", column: deliverableRequirements.areasBetween, describe: "Between the two towns: the towns in between count too. As the search held it." }),
    areasClass: fact.enum({ label: "how much the location matters", column: deliverableRequirements.areasClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    moveInClass: fact.enum({ label: "how much the move-in matters", column: deliverableRequirements.moveInClass, vocabulary: NEED_CLASSES, describe: "must, preference, flexible or unknown, as the search held it." }),
    downtownTowns: fact.list({ label: "downtown towns", column: deliverableRequirements.downtownTowns, item: z.string(), describe: "The towns said as downtown, each one of the towns. As the search held them." }),
    otherKindWords: fact.list({ label: "other kinds of space", column: deliverableRequirements.otherKindWords, item: z.string(), describe: "The kinds of space of his exports chosen to rank. As the search held them." }),
    useWords: fact.list({ label: "uses", column: deliverableRequirements.useWords, item: z.string(), describe: "Every use the client has, as said. As the search held them." }),
    notWanted: fact.list({ label: "not wanted", column: deliverableRequirements.notWanted, item: z.string(), describe: "What the client does not want, as said. As the search held them." }),
    figuresNotUsed: fact.list({ label: "figures not used", column: deliverableRequirements.figuresNotUsed, item: z.string(), describe: "Figures passed that were not in his words, as said back. As the search held them." }),
    figuresInConflict: fact.list({ label: "figures in conflict", column: deliverableRequirements.figuresInConflict, item: z.string(), describe: "Two figures for one need, as said back; neither used. As the search held them." }),
  },
  create: { required: ["deliverableId"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
  search: {
    exclude: Object.fromEntries(["sizeAbout", "sizeTolerancePct", "rentAround", "rentStretch", "rentTolerancePct", "budgetAllIn", "budgetAround", "budgetStretch",
      "budgetTolerancePct", "priceStretchTo", "clearHeightPreferFt", "dockDoorsPrefer", "parkingPrefer", "areasBetween", "sizeClass", "rentClass", "budgetClass",
      "priceClass", "clearHeightClass", "dockDoorsClass", "parkingClass", "areasClass", "moveInClass"].map((k) => [k, WEIGHED])),
  },
});

export const DOCUMENT_REQUIREMENT_PLACE_RULE = defineEntity({
  name: "documentRequirementPlaceRule", label: "place rule of a document's needs", plural: "place rules of a document's needs", owner: "realestate",
  table: deliverableRequirementPlaceRules, idColumn: deliverableRequirementPlaceRules.id, tenantColumn: deliverableRequirementPlaceRules.businessId,
  changeKind: "document_requirement_place_rule", labelField: "of", identity: ["of"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableRequirementPlaceRules.deliverableId, to: "document", describe: "The document, by #id." }),
    position: fact.integer({ label: "place", column: deliverableRequirementPlaceRules.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    rule: fact.enum({ label: "rule", column: deliverableRequirementPlaceRules.rule, vocabulary: ["not_south_of", "not_north_of", "not_east_of", "not_west_of", "within"] as const, describe: "The rule." }),
    of: fact.text({ label: "of", column: deliverableRequirementPlaceRules.of, maxLength: WHOLE, describe: "The place it is of." }),
    miles: fact.number({ label: "miles", column: deliverableRequirementPlaceRules.miles, unit: "miles", describe: "Within how many miles." }),
    atLat: fact.number({ label: "latitude", column: deliverableRequirementPlaceRules.atLat, unit: "count", min: -90, describe: "The place's point." }),
    atLon: fact.number({ label: "longitude", column: deliverableRequirementPlaceRules.atLon, unit: "count", min: -180, describe: "The place's point." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableRequirementPlaceRules.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "rule", "of"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_REQUIREMENT_FEATURE = defineEntity({
  name: "documentRequirementFeature", label: "named need of a document's needs", plural: "named needs of a document's needs", owner: "realestate",
  table: deliverableRequirementFeatures, idColumn: deliverableRequirementFeatures.id, tenantColumn: deliverableRequirementFeatures.businessId,
  changeKind: "document_requirement_feature", labelField: "label", identity: ["label"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableRequirementFeatures.deliverableId, to: "document", describe: "The document, by #id." }),
    position: fact.integer({ label: "place", column: deliverableRequirementFeatures.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    key: fact.text({ label: "need", column: deliverableRequirementFeatures.key, maxLength: 160, describe: "The need's key." }),
    label: fact.text({ label: "name", column: deliverableRequirementFeatures.label, maxLength: WHOLE, describe: "Its name as said back." }),
    atLeast: fact.number({ label: "at least", column: deliverableRequirementFeatures.atLeast, unit: "count", min: 0, describe: "The least." }),
    field: { ...fact.text({ label: "field it is checked on", column: deliverableRequirementFeatures.field, maxLength: 160, describe: "As the search held it (0190)." }), ownOf: "as printed on this document" },
    test: fact.enum({ label: "how it is checked", column: deliverableRequirementFeatures.test, vocabulary: FIELD_TESTS, describe: "As the search held it." }),
    valueNumber: fact.number({ label: "the figure it needs", column: deliverableRequirementFeatures.valueNumber, unit: "count", min: Number.MIN_SAFE_INTEGER, describe: "As the search held it." }),
    valueText: fact.text({ label: "the value it needs", column: deliverableRequirementFeatures.valueText, maxLength: WHOLE, describe: "As the search held it." }),
    valueBool: fact.boolean({ label: "whether it needs it", column: deliverableRequirementFeatures.valueBool, describe: "As the search held it." }),
    valueDate: fact.date({ label: "the day it needs", column: deliverableRequirementFeatures.valueDate, precision: deliverableRequirementFeatures.valueDatePrecision, describe: "As the search held it (0211)." }),
    valueDatePrecision: fact.enum({ label: "how exact that day is", column: deliverableRequirementFeatures.valueDatePrecision, vocabulary: TIE_DAY_PRECISIONS, describe: "As the search held it (0215)." }),
    class: fact.enum({ label: "class", column: deliverableRequirementFeatures.class, vocabulary: ["must", "preference", "flexible", "unknown"] as const, describe: "How much it matters." }),
    countedFrom: fact.list({ label: "counted from", column: deliverableRequirementFeatures.countedFrom, item: z.string(), describe: "The stored counts of his listings it is the sum of (dock doors, grade doors, parking). As the search held them." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableRequirementFeatures.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "key", "label", "class"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_CARRY_ITEM = defineEntity({
  name: "documentCarryItem", label: "item to carry into the lease", plural: "items to carry into the lease", owner: "realestate",
  table: deliverableCarryItems, idColumn: deliverableCarryItems.id, tenantColumn: deliverableCarryItems.businessId,
  changeKind: "document_carry_item", labelField: "item", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableCarryItems.deliverableId, to: "document", describe: "The negotiation history, by #id." }),
    position: fact.integer({ label: "place", column: deliverableCarryItems.position, unit: "count", min: 0, describe: "Its place on the page, from 0." }),
    dealId: fact.ref({ label: "deal", column: deliverableCarryItems.dealId, to: "deal", describe: "The deal it is to carry for." }),
    item: fact.words({ label: "item", column: deliverableCarryItems.item, maxLength: WHOLE, notFor: [], describe: "What to carry, as kept." }),
    source: fact.enum({ label: "from", column: deliverableCarryItems.source, vocabulary: ["records", "notes", "said"] as const, describe: "records, notes or said." }),
    notice: fact.boolean({ label: "a line about the list", column: deliverableCarryItems.notice, describe: "true when it is a line about the list, not an item." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableCarryItems.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "dealId", "item", "source"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_OM_REVIEW = defineEntity({
  name: "documentOmReview", label: "memorandum review's values", owner: "realestate",
  table: deliverableOmReviews, idColumn: deliverableOmReviews.id, tenantColumn: deliverableOmReviews.businessId,
  changeKind: "document_om_review", labelField: "sourceFileName", identity: ["sourceFileName"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableOmReviews.deliverableId, to: "document", describe: "The review, by #id." }),
    sourceFileName: fact.text({ label: "file", column: deliverableOmReviews.sourceFileName, maxLength: WHOLE, describe: "The file it was worked out from (the first of two)." }),
    comparedFileName: fact.text({ label: "other file", column: deliverableOmReviews.comparedFileName, maxLength: WHOLE, describe: "The second file of a side-by-side." }),
    claimTitle: fact.text({ label: "its title", column: deliverableOmReviews.claimTitle, maxLength: WHOLE, describe: "What the memorandum calls the property." }),
    offeredFor: fact.enum({ label: "offered for", column: deliverableOmReviews.offeredFor, vocabulary: ["lease", "sale"] as const, describe: "lease or sale, as read." }),
  },
  create: { required: ["deliverableId"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

/**
 * THE FIGURES A MEMORANDUM CAN CLAIM, DECLARED ONCE, ON THE CLAIM'S CONTRACT (the owner's lifecycle rule 1, 10-20: the list was
 * held three times, omRead.ts OM_FIGURES, documentValues.ts CLAIM_FIGURES and the read_om tool's own line): each figure's name,
 * as Claude passes it and the claim keeps it, with what it is. The read's form, its check and the claim's rows are made from it.
 */
export const OM_CLAIM_FIGURES = {
  askingPrice: { what: "the asking price", unit: "usd" }, noi: { what: "the net operating income", unit: "usd" }, capRatePct: { what: "the cap rate", unit: "percent" },
  buildingSf: { what: "the building's size", unit: "sq_ft" }, occupancyPct: { what: "the occupancy", unit: "percent" }, grossIncome: { what: "the gross income", unit: "usd" },
  operatingExpenses: { what: "the operating expenses", unit: "usd" }, rentPerSf: { what: "the rent per SF", unit: "usd" }, vacancyPct: { what: "the vacancy", unit: "percent" },
  creditLossPct: { what: "the credit loss", unit: "percent" },
} as const satisfies Record<string, { what: string; unit: "usd" | "percent" | "sq_ft" }>;
export type OmFigureName = keyof typeof OM_CLAIM_FIGURES;
export const OM_FIGURE_NAMES = Object.keys(OM_CLAIM_FIGURES) as [OmFigureName, ...OmFigureName[]];

export const DOCUMENT_OM_CLAIM = defineEntity({
  name: "documentOmClaim", label: "figure a memorandum claims", plural: "figures a memorandum claims", owner: "realestate",
  table: deliverableOmClaims, idColumn: deliverableOmClaims.id, tenantColumn: deliverableOmClaims.businessId,
  changeKind: "document_om_claim", labelField: "figure", identity: [],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableOmClaims.deliverableId, to: "document", describe: "The review, by #id." }),
    position: fact.integer({ label: "place", column: deliverableOmClaims.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    figure: fact.enum({ label: "figure", column: deliverableOmClaims.figure, vocabulary: OM_FIGURE_NAMES, describe: "Which figure, by its name (OM_CLAIM_FIGURES)." }),
    value: { ...fact.number({ label: "value", column: deliverableOmClaims.value, unit: "count", min: -1e15, describe: "Its value." }), ownOf: "as printed on this document" },
    raw: fact.words({ label: "as printed", column: deliverableOmClaims.raw, maxLength: WHOLE, notFor: [], describe: "Its words as printed." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableOmClaims.removedAt, describe: "When a rewrite took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "figure", "value", "raw"], forbidden: { removedAt: MARKED } },
  update: {},
});

export const DOCUMENT_DETAIL = defineEntity({
  name: "documentDetail", label: "document's own values", owner: "realestate",
  table: deliverableDetails, idColumn: deliverableDetails.id, tenantColumn: deliverableDetails.businessId,
  changeKind: "document_detail", labelField: "scope", identity: ["scope"],
  parent: { fact: "deliverableId", to: doc, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableDetails.deliverableId, to: "document", describe: "The document, by #id." }),
    listingKey: { ...fact.text({ label: "listing", column: deliverableDetails.listingKey, maxLength: WHOLE, describe: "An activity report's listing." }), ownOf: "as printed on this document" },
    periodFrom: fact.text({ label: "from", column: deliverableDetails.periodFrom, maxLength: 40, describe: "An activity report's first day." }),
    periodTo: fact.text({ label: "to", column: deliverableDetails.periodTo, maxLength: 40, describe: "An activity report's last day." }),
    note: { ...fact.words({ label: "note", column: deliverableDetails.note, maxLength: WHOLE, notFor: [], describe: "An activity report's note as printed." }), ownOf: "as printed on this document" },
    propertyLabel: { ...fact.text({ label: "building", column: deliverableDetails.propertyLabel, maxLength: WHOLE, describe: "A reconciliation statement's building as printed." }), ownOf: "as printed on this document" },
    periodLabel: { ...fact.text({ label: "period", column: deliverableDetails.periodLabel, maxLength: WHOLE, describe: "A reconciliation statement's period as printed." }), ownOf: "as printed on this document" },
    audience: fact.enum({ label: "for", column: deliverableDetails.audience, vocabulary: ["owner", "tenant"] as const, describe: "owner or tenant." }),
    audienceName: fact.text({ label: "tenant", column: deliverableDetails.audienceName, maxLength: WHOLE, describe: "The tenant it is for." }),
    scope: fact.text({ label: "scope", column: deliverableDetails.scope, maxLength: WHOLE, describe: "A market snapshot's scope." }),
    draftLabel: fact.text({ label: "draft label", column: deliverableDetails.draftLabel, maxLength: WHOLE, describe: "A marketing package's draft label." }),
  },
  create: { required: ["deliverableId"] },
  update: { forbidden: { deliverableId: ON_ITS_DOCUMENT } },
});

/** Every contract of a brokerage document's own values, for the module's `described`. */
export const DOCUMENT_PARTS: EntityContract[] = [DOCUMENT_LINK, DOCUMENT_ACKNOWLEDGMENT, DOCUMENT_PAPER, DOCUMENT_FIELD,
  DOCUMENT_MEMORANDUM, DOCUMENT_MEMORANDUM_TENANT, DOCUMENT_CAPITAL_WORK, DOCUMENT_PHOTO, DOCUMENT_VALUATION, DOCUMENT_VALUATION_COMP,
  DOCUMENT_FLYER, DOCUMENT_FLYER_HIGHLIGHT, DOCUMENT_STATEMENT, DOCUMENT_STATEMENT_UNIT, DOCUMENT_STATEMENT_LINE, DOCUMENT_STATEMENT_REPAIR,
  DOCUMENT_STATEMENT_MAINTENANCE, DOCUMENT_SURVEY, DOCUMENT_SURVEY_ROW, DOCUMENT_SURVEY_SPACE, DOCUMENT_CLIENT_PAGE, DOCUMENT_CLIENT_PAGE_ROW, DOCUMENT_CLIENT_PAGE_CHECK, DOCUMENT_REQUIREMENT,
  DOCUMENT_REQUIREMENT_PLACE_RULE, DOCUMENT_REQUIREMENT_FEATURE, DOCUMENT_CARRY_ITEM, DOCUMENT_OM_REVIEW, DOCUMENT_OM_CLAIM, DOCUMENT_DETAIL] as unknown as EntityContract[];

// ── The brokerage's named views of its documents (entities/view.ts): read through the contracts, this business's alone ──

/**
 * THE DOCUMENT'S OWN ID, NAMED WHOLE, FOR A SUBQUERY IN A VIEW'S SELECT LIST: a one-table select writes its select-list columns
 * unqualified, so a bare deliverables.id there read as the part's own "id" (each part table has one), and the list took a
 * document's blanks, address and building from other rows. Named with its table, it is always the document's.
 */
const DOCUMENT_ID = sql`${deliverables}.${sql.identifier(deliverables.id.name)}`;

/**
 * EVERY DOCUMENT ON FILE, NEWEST FIRST, WITH JUST ENOUGH TO NAME IT AND FIND WHAT IT BELONGS TO (deliverablesRead.ts
 * deliverableHeadlines). Deliberately not the sections or the file bytes: this answers "what is there". Beside its own
 * columns, from its own rows of the same document: a paper's blanks still standing, the building a form-made memorandum,
 * opinion, flyer or statement printed, the other deals it is put on and how many places a survey shows.
 */
export const DOCUMENT_HEADLINES = entityView(DOCUMENT as unknown as EntityContract, {
  name: "documents by their headlines",
  select: {
    id: deliverables.id, kind: deliverables.kind, title: deliverables.title, slug: deliverables.slug,
    status: deliverables.status, createdAt: deliverables.createdAt,
    // Not merely present: an empty array is "not null" too, and it opened as a blank page under a row that said ready.
    hasSections: sql<boolean>`(${deliverables.sections} is not null and ${deliverables.sections}::text not in ('[]', '{}', 'null'))`,
    fileKey: deliverables.fileKey,
    /** The placeholders still standing in the file, when it was drafted with blanks (stored by loiWork), so a list says "3 still blank". */
    blanks: sql<string[] | null>`(select p."blanks" from "deliverablePapers" p where p."deliverableId" = ${DOCUMENT_ID})`,
    /** The building it was made for, as it printed it: a form-made memorandum's, opinion's, flyer's or statement's own row. */
    address: sql<string | null>`coalesce((select m."address" from "deliverableMemoranda" m where m."deliverableId" = ${DOCUMENT_ID}), (select v."address" from "deliverableValuations" v where v."deliverableId" = ${DOCUMENT_ID}), (select f."address" from "deliverableFlyers" f where f."deliverableId" = ${DOCUMENT_ID}), (select s."address" from "deliverableStatements" s where s."deliverableId" = ${DOCUMENT_ID}))`,
    propertyName: sql<string | null>`coalesce((select m."propertyName" from "deliverableMemoranda" m where m."deliverableId" = ${DOCUMENT_ID}), (select v."propertyName" from "deliverableValuations" v where v."deliverableId" = ${DOCUMENT_ID}), (select f."propertyName" from "deliverableFlyers" f where f."deliverableId" = ${DOCUMENT_ID}), (select s."propertyName" from "deliverableStatements" s where s."deliverableId" = ${DOCUMENT_ID}))`,
    /** Which deal this paper belongs to; null for one filed against a client search rather than a deal. */
    dealId: deliverables.dealId,
    /** The other deals it is on as well, by id (the document op put_on_deal): its own deal above stays its own. */
    links: sql<number[] | null>`(select array_agg(l."dealId" order by l."position") from "deliverableLinks" l where l."deliverableId" = ${DOCUMENT_ID} and l."role" = 'put_on' and l."removedAt" is null)`,
    /** The form it was filled on, and the tenancy it is for: a form's earlier drafts are the same form's. */
    templateId: deliverables.templateId,
    tenancyId: deliverables.tenancyId,
    /** The client search it was made for (a survey, a client page). */
    searchId: deliverables.searchId,
    /** How many places a survey shows (its rows as shown), so its row says it. */
    spaces: sql<number | null>`case when ${deliverables.kind} = 'availability_survey' then (select count(*)::int from "deliverableSurveyRows" r where r."deliverableId" = ${DOCUMENT_ID} and r."removedAt" is null) end`,
    /** Who a paper filed under no deal was made for, as it was made (a survey's client). */
    clientName: deliverables.clientName,
    /** The newer document that replaces this one, and when it was marked replaced. */
    supersededBy: deliverables.supersededById,
    supersededAt: deliverables.supersededAt,
    /** A letter his alone until sent or shared, and when it was (docWork.letterHeldUntilSent). */
    heldUntilShared: deliverables.heldUntilShared,
    sharedAt: deliverables.sharedAt,
    /** A survey's own held mark and its release, for an old open link (docWork.oldOpenLink). */
    gateHeldUntilShared: deliverables.gateHeldUntilShared,
    releasedAt: deliverables.releasedAt,
  },
  order: () => [desc(deliverables.id)],
  shape: (r) => r,
});

/**
 * WHOSE EACH DOCUMENT IS, NEWEST FIRST (draftChanges.ts changesSinceLastDraft, the draft before): the records it was made
 * from by their own columns, and a packet's forms by its template links in their order. Only that, for many rows.
 */
export const DOCUMENT_SUBJECTS = entityView(DOCUMENT as unknown as EntityContract, {
  name: "documents by whose they are",
  select: {
    id: deliverables.id, title: deliverables.title,
    templateId: deliverables.templateId, tenancyId: deliverables.tenancyId, dealId: deliverables.dealId,
    searchId: deliverables.searchId, clientName: deliverables.clientName,
    templateIds: sql<number[] | null>`(select array_agg(l."templateId" order by l."position") from "deliverableLinks" l where l."deliverableId" = ${DOCUMENT_ID} and l."role" = 'template' and l."removedAt" is null)`,
  },
  order: () => [desc(deliverables.id)],
  shape: (r) => r,
});

/** A document's links, each document's by role and place (documentValues.ts readDocumentValues). */
export const DOCUMENT_LINKS = entityView(DOCUMENT_LINK as unknown as EntityContract, {
  name: "document's links",
  select: getTableColumns(deliverableLinks),
  order: () => [asc(deliverableLinks.deliverableId), asc(deliverableLinks.role), asc(deliverableLinks.position)],
  shape: (r) => r,
});

const PART_ROWS = new Map<string, ReturnType<typeof partRowsView>>();
function partRowsView(c: EntityContract) {
  // Every column the contract reads; a column it keeps on file and reads by nothing (unread) is not taken (real-run-1031 item 5: the paper's
  // old addressedTo made every read of a letter's paper throw, so the send's hold check could not read it).
  const reads = new Set<unknown>(Object.values(c.readColumns));
  const select = Object.fromEntries(Object.entries(getTableColumns(c.table as PgTable)).filter(([, col]) => reads.has(col)));
  return entityView(c, { name: `${c.label} rows`, select, shape: (r) => r as Record<string, unknown> });
}
/** A part's own row of each document (one per document: a paper's, a memorandum's, a survey's), its every column (documentValues.ts). */
export function partRows(c: EntityContract): ReturnType<typeof partRowsView> {
  let v = PART_ROWS.get(c.name);
  if (!v) { v = partRowsView(c); PART_ROWS.set(c.name, v); }
  return v;
}

/** Each of these documents' statement values, by the document's #id, through the statement's own store (2.10 B, documents). */
export async function statementsBy(businessId: number, deliverableIds: number[]): Promise<Map<number, typeof deliverableStatements.$inferSelect>> {
  if (!deliverableIds.length) return new Map();
  const { rowsOf } = await import("../../../entities/store");
  const rows = (await rowsOf<typeof deliverableStatements.$inferSelect>(DOCUMENT_STATEMENT, businessId, { deliverableId: deliverableIds })).sort((a, b) => b.id - a.id);
  const out = new Map<number, typeof deliverableStatements.$inferSelect>();
  for (const r of rows) if (!out.has(r.deliverableId)) out.set(r.deliverableId, r);
  return out;
}
