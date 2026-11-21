/**
 * A BROKERAGE'S VIEWS IN THE SCHEMA SHEET FOR query_sql (UPLOAD-PLAN phase 5; migration 0097): v_suites and v_properties, each
 * column in the view's own order. A column that is a fact of the listing or building contract is described by the contract
 * (fromFact); the view's own math and the upload pipeline's columns (0096) say what they are here. Handed to shared code on
 * the module (answerSheets); the lifecycle test (t-query-sql) checks these lists against the views in the database. Pure.
 */
import type { EntityContract } from "../../entities/defineEntity";
import { CITED, EXTRAS_SAYS, fromFact, own, type ViewSheet } from "../../answers/sheet";
import { MARKET_LISTING } from "./entities/marketListing";
import { PROPERTY } from "./entities/property";
import { withKindColumns } from "../../answers/kindViews";
import { REAL_ESTATE_KIND_VIEWS } from "./kindViewSpecs";

const L = MARKET_LISTING as unknown as EntityContract;
const P = PROPERTY as unknown as EntityContract;

/** The units a rent is quoted in (0096 rentQuoteUnit) and how exact a day is (0096 availablePrecision). */
const RENT_QUOTE_UNITS = ["usd_per_sf_per_month", "usd_per_sf_per_year", "usd_per_month", "usd_per_year"] as const;
const DAY_PRECISIONS = ["day", "month", "quarter", "year"] as const;

export const SUITE_SHEET: ViewSheet = {
  view: "v_suites",
  rows: "one row per suite (space) on the market; a suite marked the same space as another, taken off, or leased or no longer available (0127; query_records market_listing with includeClosed lists those), or read only from an upload he took off (0143), is not in it; how many of each upload's suites it shows and how many it leaves out, by why, are v_reports' counts",
  columns: [
    own("suite_id", "integer (#id)", "The suite's #id (a listing's #id in query_records)."),
    fromFact(L, "space", "suite"),
    fromFact(L, "floor", "floor"),
    fromFact(L, "propertyId", "property_id"),
    own("property_ref", "text", "Its building's id: the id in a system it was imported from, else the report's own property ID (PRT-02082)."),
    own("property_name", "text", "The building's own name, when it has one."),
    fromFact(L, "address", "address"),
    fromFact(L, "town", "town", "Its building's (0204: one fact, one place; each space is on the building at its own address)."),
    fromFact(L, "zip", "zip", "Its building's (0204: one fact, one place; each space is on the building at its own address)."),
    fromFact(L, "spaceUse", "space_use"),
    fromFact(L, "spaceUseKinds", "space_use_kinds"),
    fromFact(L, "sfMin", "size_sf_min"),
    fromFact(L, "sfMax", "size_sf_max", "A single size has size_sf_min = size_sf_max."),
    own("size_raw", "text", "The size exactly as the document printed it; once he stated another size in chat, that size, marked as the size now (0145)."),
    own("rent_min", "number", "The lowest asking rent exactly as quoted, in rent_quote_unit (a flat monthly rent is dollars a month)."),
    own("rent_max", "number", "The highest asking rent exactly as quoted, in rent_quote_unit."),
    { ...own("rent_quote_unit", "text (a choice)", "The unit the rent was quoted in."), choices: RENT_QUOTE_UNITS },
    own("rent_raw", "text", "The rent exactly as the document printed it (\"Call Negotiable\" when none is quoted); once he stated another asking in chat, that asking, marked as the asking now (0144, 0145)."),
    fromFact(L, "rentMonthMin", "rent_per_sf_month_min", "Compare rents on this column, never on rent_min."),
    fromFact(L, "rentMonthMax", "rent_per_sf_month_max"),
    own("est_monthly_base_rent_min", "number", "Worked out by the view: rent_per_sf_month_min x size_sf_min, dollars a month, to the cent.", "usd_per_month"),
    own("est_monthly_base_rent_max", "number", "Worked out by the view: rent_per_sf_month_max x size_sf_max, dollars a month, to the cent.", "usd_per_month"),
    fromFact(L, "leaseBasis", "lease_basis"),
    fromFact(L, "leaseStructure", "lease_structure"),
    fromFact(L, "leaseType", "lease_type"),
    fromFact(L, "leaseTerm", "lease_term"),
    fromFact(L, "availability", "availability", "Once he stated another day in chat, that day (0145)."),
    fromFact(L, "availableBy", "available_by", "How exact it is: available_precision."),
    { ...own("available_precision", "text (a choice)", "How exact available_by is: day, or only the month, quarter or year it falls in; none for a day he stated in chat (0145)."), choices: DAY_PRECISIONS },
    fromFact(L, "parkingSpaces", "parking_spaces"),
    fromFact(L, "clearHeightFt", "clear_height_ft"),
    fromFact(L, "dockDoors", "dock_doors"),
    fromFact(L, "buildingSf", "building_sf", "Its building's (0204: one fact, one place; each space is on the building at its own address)."),
    fromFact(L, "yearBuilt", "year_built", "Its building's (0204: one fact, one place; each space is on the building at its own address)."),
    own("contact_id", "integer (#id)", "The listing contact as a contact of his (v_contacts.contact_id)."),
    fromFact(L, "contact", "contact_name"),
    own("contact_company", "text", "The listing contact's company, from the contact record."),
    fromFact(L, "leasingCompany", "leasing_company"),
    fromFact(L, "contactEmail", "contact_email"),
    fromFact(L, "contactPhone", "contact_phone"),
    ...CITED,
    own("extras", "jsonb", `${EXTRAS_SAYS} HVAC, zoning and the like are here when the document states them; power is power_amps.`),
    own("property_extras", "jsonb", "The building's extras (v_properties.extras), the same shape."),
    fromFact(L, "setAsideAt", "set_aside_at"),
    fromFact(L, "notInFileId", "not_in_file_id"),
    fromFact(L, "firstSeenAt", "first_seen_at"),
    fromFact(L, "lastSeenAt", "last_seen_at"),
    // THE TYPED POWER (0110, 0111; #93): the suite's, else its building's.
    own("power_amps", "number", "The suite's own electrical service in amps; null when the suite states none (not on file: never its building's, which is v_properties'). A search for at least N amps is power_amps >= N, and a null is unknown, never met."),
    own("power_of", "text (a choice)", "suite when the suite states its power; null when it is not on file."),
    own("power_unit", "text", "amps."),
    own("sources_differ", "text[]", "One file lists this suite more than once and its entries differ on these fields (0128, L67); each entry is a reading of the suite. Null when they agree or it is listed once."),
    own("may_be_same_as", "integer[] (#ids)", "A space with no suite label that may be one of these suites (v_suites.suite_id): kept apart for his check (0128, L67)."),
  ],
};

export const PROPERTY_SHEET: ViewSheet = {
  view: "v_properties",
  rows: "one row per building on file; a building taken off is not in it",
  columns: [
    own("property_id", "integer (#id)", "The building's #id (v_suites.property_id)."),
    own("property_ref", "text", "The id in a system it was imported from, else the report's own property ID (PRT-02082)."),
    fromFact(P, "name", "name"),
    fromFact(P, "address", "address"),
    own("address_raw", "text", "The address exactly as the document printed it."),
    fromFact(P, "city", "town"),
    fromFact(P, "state", "state"),
    fromFact(P, "postalCode", "zip"),
    fromFact(P, "propertyType", "property_type"),
    fromFact(P, "buildingSf", "building_sf"),
    own("building_sf_raw", "text", "The building size exactly as printed."),
    fromFact(P, "lotSf", "lot_sf"),
    fromFact(P, "yearBuilt", "year_built"),
    own("year_built_raw", "text", "The year built exactly as printed."),
    fromFact(P, "unitCount", "unit_count"),
    fromFact(P, "dockHighDoors", "dock_high_doors"),
    fromFact(P, "askingPrice", "asking_price"),
    fromFact(P, "grossRentYear", "gross_rent_year"),
    fromFact(P, "tenantCount", "tenant_count"),
    own("managed", "boolean", "True when the firm manages the building."),
    own("suites_on_file", "integer", "Worked out by the view: how many of its suites are in v_suites."),
    own("leasing_contact_id", "integer (#id)", "Its leasing contact (v_contacts.contact_id)."),
    own("leasing_contact_name", "text", "The leasing contact's name."),
    own("leasing_contact_company", "text", "The leasing contact's company."),
    own("leasing_contact_email", "text", "The leasing contact's email."),
    own("leasing_contact_phone", "text", "The leasing contact's phone."),
    ...CITED,
    own("extras", "jsonb", `${EXTRAS_SAYS} Parking, zoning, loading and the like are here when the document states them.`),
    own("created_at", "timestamp with time zone", "When the building was added."),
    own("updated_at", "timestamp with time zone", "When it last changed."),
    own("power_amps", "number", "The whole building's electrical service in amps (its suites without their own take it)."),
    own("power_unit", "text", "amps."),
    // A BUILDING'S RANGES, WORKED OUT BY THE VIEW (0116, L43).
    own("suites_available", "integer", "Worked out by the view: its suites on the market (not set aside)."),
    own("rent_per_sf_month_min", "number", "Worked out by the view: the lowest asking rent per SF a month of those suites."),
    own("rent_per_sf_month_max", "number", "Worked out by the view: the highest asking rent per SF a month of those suites."),
    own("size_sf_min", "number", "Worked out by the view: the smallest of those suites, SF."),
    own("size_sf_max", "number", "Worked out by the view: the largest of those suites, SF."),
  ],
};

/**
 * WHAT EACH REPORT GAVE, AS COUNTS (0147, the owner's live question 10-23: "How many listings and buildings do I have from each report?"
 * was answered with "Leased and duplicate spaces aren't counted", a sentence no result held; and its 368 buildings by report beside
 * 371 on file said nothing of the other 3): per upload on file its entries, the suites and buildings v_suites shows of them, and the
 * suites it leaves out by why; one row for what no upload gave (the buildings of no report's suite, by where they come from); one row
 * for the whole account.
 */
export const REPORT_SHEET: ViewSheet = {
  view: "v_reports",
  rows: "one row per upload on file (row_is report), one row for what comes from no upload (row_is no_report), and one row for the whole account (row_is all)",
  columns: [
    { ...own("row_is", "text (a choice)", "report: one upload's counts; no_report: what no upload on file gave; all: the whole account's."), choices: ["report", "no_report", "all"] },
    own("document_id", "integer (#id)", "The upload, by #id (v_suites.document_id); null on the no_report and all rows."),
    own("document_name", "text", "That upload's file name; null on the no_report and all rows."),
    own("uploaded_at", "timestamp with time zone", "When it was uploaded; null on the no_report and all rows."),
    own("entries", "integer", "Its entries: each suite line it lists is one reading of a suite (a suite it lists three times is three entries); on the no_report row, the readings he stated in chat."),
    own("suites", "integer", "The suites of its entries that v_suites shows (a suite listed more than once is one suite); on the no_report row, the suites v_suites shows that no upload on file lists; on the all row, every suite v_suites shows."),
    own("suites_listed_more_than_once", "integer", "Of those suites, how many it lists more than once (their entries' differences are v_suites.sources_differ)."),
    own("buildings", "integer", "The buildings of those suites; on the no_report row, the buildings on file that are the building of no suite an upload shows (buildings_with_no_file and buildings_of_a_file_none_shown say where they come from); on the all row, the buildings of every suite v_suites shows."),
    own("left_out_leased_or_gone", "integer", "Suites of its entries v_suites leaves out as leased or no longer available; on the all row, every such suite."),
    own("left_out_taken_off", "integer", "Suites of its entries v_suites leaves out as taken off; on the all row, every such suite."),
    own("left_out_same_space", "integer", "Suites of its entries v_suites leaves out as marked the same space as another suite; on the all row, every such suite."),
    own("buildings_on_file", "integer", "On the all row: every building on file (v_properties); null on the others."),
    own("buildings_with_no_file", "integer", "On the no_report row: of its buildings, those with no upload named on them (added in chat or by hand); null on the others."),
    own("buildings_of_a_file_none_shown", "integer", "On the no_report row: of its buildings, those an upload named on them gave, none of whose suites v_suites shows now; null on the others."),
    own("report_date", "date", "The day the report is as of (0184); null when none was kept, and on the no_report and all rows."),
    own("coverage_towns", "text[]", "The towns the report covers: its printed filter, else the towns of its own rows."),
    own("coverage_types", "text[]", "The space types it covers (office, retail, industrial), printed or from its rows."),
    own("coverage_sf_min", "integer", "The smallest size it covers, square feet."),
    own("coverage_sf_max", "integer", "The largest size it covers, square feet."),
    { ...own("coverage_from", "text (a choice)", "printed: the export prints its filters; rows: worked out from the spaces it lists."), choices: ["printed", "rows"] },
  ],
};

/** His tenancies (0118, L43+): a rent roll, totals owed and lease values are SUM / GROUP BY here. */
export const TENANCY_SHEET: ViewSheet = {
  view: "v_tenancies",
  rows: "one row per tenancy of his buildings (current, past or future by status)",
  columns: [
    own("tenancy_id", "integer (#id)", "The tenancy's #id."),
    own("tenant_name", "text", "The tenant, as on the tenancy."),
    own("unit", "text", "The unit or suite."),
    own("property_id", "integer (#id)", "Its building (v_properties.property_id)."),
    own("address", "text", "The building's address."),
    own("town", "text", "The building's town."),
    own("status", "text (a choice)", "current, past or future."),
    own("lease_start_on", "date", "The lease's first day."),
    own("lease_end_on", "date", "The lease's last day."),
    own("rent_monthly", "number", "The rent a month, dollars, as stated."),
    own("lease_months", "integer", "Worked out by the view: whole months from the first day to the day after the last; null without both days."),
    own("full_term_rent_at_current_rent", "number", "Worked out by the view: rent_monthly times lease_months, the current rent over the whole term with no increases; null without them."),
    own("balance_owed", "number", "What they owe now, dollars; null when nothing is owed."),
    own("balance_as_of", "date", "The day the amount owed was last set."),
    own("created_at", "timestamp with time zone", "When the tenancy was added."),
    own("deposit_value", "number", "The security deposit as stated (0126); null when none is on file."),
    own("deposit_unit", "text (a choice)", "usd, or months_of_rent when it was stated as months of rent."),
  ],
};

/**
 * EVERY ROLE EACH CONTACT HOLDS (0181, roles-1027): one row per relationship, so one company or person shows as buyer on one deal,
 * landlord on another, owner of a building and tenant in a suite at once. A count of roles is COUNT / GROUP BY role here: a company's
 * person on its deal reads role contact (for_role the company's role), so each role is counted once.
 */
export const CONTACT_ROLES_SHEET: ViewSheet = {
  view: "v_contact_roles",
  rows: "one row per role a contact holds: on a deal, as a building's owner now or before, as a tenant, as a person of a company",
  columns: [
    own("contact_id", "integer (#id)", "The contact (v_contacts.contact_id)."),
    own("contact_name", "text", "Their name, as their contact has it."),
    own("role", "text (a choice)", "On a deal: landlord, tenant, buyer, seller, co_broker, vendor, attorney, lender, title, escrow, city, investor, other, prospect, or contact (on it as their company's contact; for_role is the company's role). On a building: owner, or past_owner. On a tenancy: tenant. On a company: the tie's role in his words, or of_company."),
    own("for_role", "text (a choice)", "For role contact: the role their company holds on that deal; else null."),
    own("for_contact_id", "integer (#id)", "For role contact: the company they are on the deal for (v_contacts.contact_id); else null."),
    own("for_contact_name", "text", "That company's name."),
    own("on_kind", "text (a choice)", "What the role is on: deal, building, tenancy, or company."),
    own("on_id", "integer (#id)", "That record's #id: the deal, the building (v_properties.property_id), the tenancy (v_tenancies.tenancy_id), or the company (v_contacts.contact_id)."),
    own("on_label", "text", "That record as he reads it: the deal's title, the building's address, the address and unit, or the company's name."),
    own("is_primary", "boolean", "On a deal: true for the deal's main holder of the role; else null."),
    own("deal_kind", "text (a choice)", "On a deal: its kind (listing_lease, listing_sale, tenant_rep, buyer_rep, management); else null."),
    own("deal_stage", "text (a choice)", "On a deal: its stage now; else null."),
    own("deal_archived", "boolean", "On a deal: true when it is archived; else null."),
    own("tenancy_status", "text (a choice)", "On a tenancy: current, past or future; else null."),
    own("started_at", "timestamp with time zone", "From when: a building's owner set from that moment (null when not on file), a tenancy's lease start, a tie's making; else null."),
    own("ended_at", "timestamp with time zone", "Until when: a past owner's end, a tenancy's lease end; else null."),
  ],
};

// A view of one kind lists every field of its kind: its own lines, then the fields generated from the registry (build-1031 Rule 1B, 0202).
const SHEETS_AS_WRITTEN: ViewSheet[] = [SUITE_SHEET, PROPERTY_SHEET, REPORT_SHEET, TENANCY_SHEET, CONTACT_ROLES_SHEET];
export const REAL_ESTATE_SHEETS: ViewSheet[] = withKindColumns(SHEETS_AS_WRITTEN, REAL_ESTATE_KIND_VIEWS, fromFact);
