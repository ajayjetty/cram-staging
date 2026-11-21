/**
 * Real estate.
 *
 * Everything here was earned rather than imagined: from documents a working brokerage
 * sent us, from questions that came back empty in scripts/retrieval-eval.ts, or from the
 * law. Do not add to it on a hunch. Add when something real misses, and add the test in
 * the same commit.
 */
import type { DomainPackage } from "../../domains/types";

export const REAL_ESTATE: DomainPackage = {
  key: "realestate",
  practitioner: "the realtor",

  // A question asked in one trade's words has to find a document written in another's.
  // "Ceiling height" finds "clear height"; "who is leaving soonest" finds a lease expiry
  // table, which no document ever phrases that way.
vocabulary: [
  ["clear height", "ceiling height", "clear ceiling", "height clearance"],
  ["nnn", "triple net", "net net net"],
  ["cam", "common area maintenance", "operating expenses", "opex"],
  // "who is leaving soonest" is how a realtor asks this, and no document ever writes it.
  // Found by evaluation: without these the question landed on an unrelated tenant note,
  // because a one-line note out-scores a long page on cosine similarity every time.
  ["lease expiration", "lease expiry", "lease end", "expires", "term end", "rolls over",
   "leaving", "moving out", "vacating", "when do they leave"],
  ["rent roll", "tenant roster", "tenancy schedule"],
  ["cap rate", "capitalization rate", "yield"],
  ["noi", "net operating income"],
  ["gsi", "gross scheduled income", "gross potential rent"],
  ["egi", "effective gross income"],
  ["psf", "per square foot", "per sf", "price per foot"],
  ["sf", "square feet", "square footage", "sq ft"],
  ["tenant improvement", "ti allowance", "build out", "buildout"],
  ["estoppel", "tenant estoppel certificate", "snda"],
  ["comps", "comparables", "comparable sales", "comparable leases"],
  ["vacancy", "availability", "available space", "vacant"],
  ["anchor", "anchor tenant", "major tenant"],
  ["apn", "parcel number", "assessor parcel"],
  ["zoning", "permitted use", "land use", "use permit"],
  ["cup", "conditional use permit"],
  ["parking ratio", "parking spaces", "stalls", "parking"],
  ["deferred maintenance", "capital expenditure", "capex", "capital improvements"],
  ["gross lease", "full service", "modified gross"],
  ["percentage rent", "overage rent"],
  ["option to renew", "renewal option", "extension option"],
  ["go dark", "dark clause", "continuous operation"],
  ["escalation", "rent increase", "annual bump", "bumps"],
  ["absorption", "net absorption", "take up"],
  ["lease commencement", "rent commencement", "start date"],
  ["landlord", "owner", "lessor"],
  ["tenant", "lessee", "occupant"],
  ["broker opinion of value", "bov", "opinion of value"],
  ["offering memorandum", "om", "deal book"],
  ["letter of intent", "loi", "term sheet"],
  ],

  documents: [
    { kind: "opinion_of_value", label: "Opinion of value", goesTo: "the owner deciding whether to sell, and who to hire" },
    { kind: "offering_memorandum", label: "Offering memorandum", goesTo: "a buyer considering the whole building" },
    { kind: "property_flyer", label: "Property flyer", goesTo: "anyone who might lease or buy one space" },
    { kind: "availability_report", label: "Availability report", goesTo: "a client looking for space" },
    { kind: "monthly_owner_statement", label: "Monthly owner statement", goesTo: "the owner of a building under management" },
    { kind: "letter_of_intent", label: "Letter of intent", goesTo: "the other side, before anyone drafts a contract" },
  ],

  calculators: [
    { id: "cap_rate", label: "Cap rate", describes: "Net operating income over price, as a percentage." },
    { id: "noi", label: "Net operating income", describes: "Income after operating costs, before financing." },
    { id: "gsi", label: "Gross scheduled income", describes: "Every unit at its full rent, before vacancy." },
    { id: "egi", label: "Effective gross income", describes: "Gross income after vacancy and collection loss." },
    { id: "price_per_sf", label: "Price per square foot", describes: "Price over building area." },
    { id: "collection_rate", label: "Collection rate", describes: "Rent collected over rent due, as a percentage." },
  ],

  /**
   * When an optional block belongs in a document.
   *
   * DELIBERATELY EMPTY. The engine is built (server/templates/clauses.ts) and the
   * templates support marked blocks, but WHICH rules apply is the trade's to state, not
   * ours to guess. Inventing when a guarantor rider is required would be exactly the kind
   * of confident wrong answer this whole design exists to prevent, and it would be wrong
   * in a contract.
   *
   * Filled in from a brokerage's own practice. The shape, for when they tell us:
   *
   *   {
   *     clauseId: "guarantor_rider",
   *     describedAs: "the tenant entity is under two years old",
   *     when: [{ field: "entityAgeYears", op: "lessThan", value: 2 }],
   *   }
   *
   * A fact we have not been given holds the clause back and asks, rather than treating
   * silence as a no.
   */
  clauseRules: [],
};
