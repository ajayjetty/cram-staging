/**
 * EVERY KIND OF PROPERTY (New feature 54): the kinds, and what each one keeps.
 *
 * Claude knows each trade's practice. This file is the part code owns: the fixed list of
 * kinds, what older rows in the same column mean, the checklist each kind starts from, and
 * one line saying which records are kept for it. Nothing here reads the owner's words.
 *
 * Plan: Next Phase - Planning Phase/PLAN-new-feature-54-every-kind-of-property.md
 */

import { PROPERTY_KINDS } from "./entities/vocabularies";
/** The one list of kinds (entities/vocabularies.ts PROPERTY_KINDS). */
export const KINDS = PROPERTY_KINDS;
export type Kind = (typeof KINDS)[number];
export type Family = "commercial" | "apartments" | "single_family" | "student" | "affordable";

const FAMILY: Record<Kind, Family> = {
  office: "commercial", industrial: "commercial", flex: "commercial", retail: "commercial", medical: "commercial", land: "commercial",
  apartments: "apartments", single_family: "single_family", student: "student", affordable: "affordable",
};
const LABEL: Record<Kind, string> = {
  office: "office", industrial: "industrial", flex: "flex", retail: "retail", medical: "medical office", land: "land",
  apartments: "apartments", single_family: "single-family home", student: "student housing", affordable: "affordable housing",
};
/** What older rows and imports wrote in the same column. A stored value, never the owner's sentence. */
const STORED: Record<string, Kind> = {
  multifamily: "apartments", "multi-family": "apartments", apartment: "apartments", residential: "apartments",
  house: "single_family", condo: "single_family", "single family": "single_family", "single-family": "single_family", sfr: "single_family",
  "medical office": "medical", "student housing": "student", "affordable housing": "affordable",
};

export type KindOf = { kind: Kind | null; family: Family; label: string; home: boolean };

/** A building's stored kind, read. One with none, or one this list does not know, is commercial as before. */
export function kindOf(stored: string | null | undefined): KindOf {
  const s = String(stored ?? "").trim().toLowerCase();
  const kind = (KINDS as readonly string[]).includes(s) ? (s as Kind) : STORED[s] ?? null; // parse-only: a typed kind enum and our stored column values
  const family = kind ? FAMILY[kind] : "commercial";
  return { kind, family, label: kind ? LABEL[kind] : s, home: family !== "commercial" };
}

/**
 * The word his market exports use for this kind of space: every home kind is "multifamily"
 * there, and the deal book's own filter knows the same word. Pure.
 */
export function marketUse(stored: string | null | undefined): string | null {
  const k = kindOf(stored);
  if (k.family !== "commercial") return "multifamily";
  return k.kind ?? (k.label || null);
}

/** The records kept for a kind beyond the lease itself, as one line Claude reads. A table of ours. */
export function keptFor(family: Family): string {
  switch (family) {
    case "apartments": return "leases by unit; a unit turn between tenants with its checklist; rent against what his own exports ask";
    case "single_family": return "one owner per home, with their approval limit and their page; the lease; the home's own repairs and turn";
    case "student": return "leases by the bed (a bed on each tenant); a guarantor on each lease; the turn before the academic year";
    case "affordable": return "each household's income certification day and the day its recertification is due (a due date is his to give, never worked out); every deadline as a record";
    default: return "the lease; triple-net charges and their yearly reconciliation; insurance certificates";
  }
}

const BASE = (home: boolean): string[] => [
  "keys and access handed over",
  "utilities set up or transferred",
  home ? "renter's insurance received" : "insurance certificate received",
  "first rent and deposit received",
  "contacts exchanged (day to day and emergency)",
  "building rules given",
  "welcome packet sent",
  "walkthrough done, with photos",
  ...(home ? ["mailbox and parking assigned"] : ["after-hours access and alarm codes set", "parking and loading assigned"]),
];

/** What a move-in starts from for a kind of building. The owner adds and drops from here. */
export function moveInItems(family: Family): string[] {
  const own: Record<Family, string[]> = {
    commercial: [],
    apartments: ["amenity access set up"],
    single_family: ["garage remotes and gate codes handed over", "yard and utility duties gone through"],
    student: ["guarantor's signed guaranty received", "bed and room assigned", "furniture inventory signed"],
    affordable: ["income certification completed and filed", "program lease addendum signed", "recertification day recorded"],
  };
  return [...BASE(family !== "commercial"), ...own[family]];
}

/** What a unit turn starts from: the unit between one tenant and the next. */
export function turnItems(family: Family): string[] {
  if (family === "commercial") {
    return [
      "old tenant's keys and access cards returned", "move-out walkthrough done, with photos", "deposit accounting sent to the old tenant",
      "space restored, or the restoration settled", "old tenant's signage removed", "utilities back in the building's name",
      "space listed, or the next tenant confirmed",
    ];
  }
  const own: Record<Exclude<Family, "commercial">, string[]> = {
    apartments: ["rent checked against the market"],
    single_family: ["yard and exterior checked", "the home's owner told what the turn cost"],
    student: ["furniture inventory checked", "every bed's room inspected"],
    affordable: ["unit inspected to the program's standard", "waiting list contacted"],
  };
  return [
    "old tenant's keys returned", "move-out walkthrough done, with photos", "deposit accounting sent to the old tenant",
    "cleaning done", "paint and repairs done", "locks rekeyed", "smoke and carbon monoxide alarms tested",
    "unit listed, or the next tenant confirmed", ...own[family],
  ];
}

/**
 * What to collect from a building's owner when he takes on a listing (New feature 68): every
 * listing, then what a lease or a sale adds for commercial space. A home's or an apartment
 * building's state disclosures are his to add in his own words: this list does not claim to
 * know any state's forms. He adds and drops from here.
 */
/** The intake item whose parts the building's own row may already hold (listingIntake.ts reads them from it). */
export const BUILDING_FACTS_ITEM = "building facts (size, year built, parking, zoning)";

/** What only an outside owner gives: left out when the firm manages the building (L34, 10-22: "List suite 5" on his own
 *  managed building asked him for proof of ownership and a signed listing agreement). */
export const OWNER_ONLY_ITEMS = ["signed listing agreement", "proof of ownership and who can sign"] as const;

export function listingItems(family: Family, sale: boolean, opts: { managed?: boolean } = {}): string[] {
  const every = [
    ...(opts.managed ? [] : OWNER_ONLY_ITEMS),
    "photos",
    "floor plans",
    BUILDING_FACTS_ITEM,
  ];
  if (family !== "commercial") return [...every, ...(sale ? ["what goes with the sale"] : [])];
  return sale
    ? [...every, "rent roll", "leases in place", "income and expenses (two to three years)", "title report", "environmental report", "survey", "what goes with the sale"]
    : [...every, "rent roll", "leases in place", "operating expenses", "space plan and measurements"];
}
