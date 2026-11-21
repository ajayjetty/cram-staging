/**
 * REAL ESTATE'S SHARED VOCABULARIES, DEFINED ONCE (entity contracts, 10-17; ENTITY-CONTRACT-DESIGN.md 2.1).
 *
 * Every fixed list a real-estate fact takes its value from lives here and nowhere else: the kinds of deal, a listing's
 * asking unit and lease basis, the kinds of property, door and restroom. The files that used to declare them
 * (deals.ts, propertyKinds.ts, listingSpecKinds.ts) re-export these, so every older import reads the same list.
 * Its one import is shared/dealStage.ts, which imports nothing: anything may import this without a ring.
 */
import { LEGACY_STAGE_WORDS, STAGE_LIST, STAGE_WORDS } from "../../../../shared/dealStage";
import { DEAL_KIND_SAID as KIND_WORDS, DEAL_KIND_PHRASE as KIND_PHRASE } from "../../../../shared/dealWords";

/** The kinds of deal (deals.kind). */
export const DEAL_KINDS = ["listing_lease", "listing_sale", "tenant_rep", "buyer_rep", "management"] as const;
export type DealKind = (typeof DEAL_KINDS)[number];
/** A deal's kind in his words, mid-sentence, and as a phrase: the one list (shared/dealWords.ts), typed by the stored kind. */
export const DEAL_KIND_SAID: Record<DealKind, string> = KIND_WORDS;
export const DEAL_KIND_PHRASE: Record<DealKind, string> = KIND_PHRASE;

/** The side we are on in a deal (deals.side). */
export const DEAL_SIDES = ["landlord", "tenant", "buyer", "seller", "manager"] as const;
export type DealSide = (typeof DEAL_SIDES)[number];
/** The side we are on, implied by the kind. Stored anyway, because a deal can surprise you. */
export const DEFAULT_SIDE: Record<DealKind, DealSide> = {
  listing_lease: "landlord",
  listing_sale: "seller",
  tenant_rep: "tenant",
  buyer_rep: "buyer",
  management: "manager",
};

/**
 * How a deal ended (deals.outcome): won or lost (L29). "withdrawn" is the archived mark stored before 0119, read only: an archived
 * deal is its own mark now (deals.archivedAt), never an outcome.
 */
export const DEAL_OUTCOMES = ["won", "lost", "withdrawn"] as const;

/** The deal kinds that are a listing: the listing contract covers these rows of deals. */
export const LISTING_KINDS = ["listing_lease", "listing_sale"] as const;
export type ListingKind = (typeof LISTING_KINDS)[number];

/**
 * WHICH PARTY A ROUND IS, THE ONE RULE (Flow 11, the owner's run 10-23: on a tenant rep deal "Copperleaf countered" was rightly kept as our
 * round, and every reader said "your round" while the note said the client countered, so the answer said it "may be filed under the wrong
 * side"). A round's party follows from the deal's kind and the round's typed author (dealTerms.authoredBy, us or them): on a tenant rep
 * deal our side is the tenant (the client's counter is ours) and theirs the landlord; buyer rep: buyer and seller; a lease listing:
 * landlord and tenant; a sale listing: seller and buyer; a management engagement: the landlord (the owner we manage for) and the tenant.
 * The stored author is never changed by this (rule 18); the party is derived, said by every reader and card. Pure.
 */
export const ROUND_PARTY: Record<DealKind, { us: RoundParty; them: RoundParty }> = {
  tenant_rep: { us: "tenant", them: "landlord" },
  buyer_rep: { us: "buyer", them: "seller" },
  listing_lease: { us: "landlord", them: "tenant" },
  listing_sale: { us: "seller", them: "buyer" },
  management: { us: "landlord", them: "tenant" },
};
export type RoundParty = "tenant" | "landlord" | "buyer" | "seller";
/** A round's party, from its deal's kind and its author; null for a kind not on file. Pure. */
export function roundParty(kind: string | null | undefined, authoredBy: string | null | undefined): RoundParty | null {
  const p = ROUND_PARTY[kind as DealKind];
  return p ? p[authoredBy === "them" ? "them" : "us"] : null;
}
/** "The tenant's" (our side said so), "the landlord's": a round's whose, in his words; "your" or "their" when the kind is not on file. Pure. */
export function roundWhose(kind: string | null | undefined, authoredBy: string | null | undefined): string {
  const party = roundParty(kind, authoredBy);
  return party ? `the ${party}'s` : authoredBy === "them" ? "their" : "your";
}

/** The deal kinds that are no listing (tenant rep, buyer rep, management): the deal contract covers these rows of deals. */
export const OTHER_DEAL_KINDS = ["tenant_rep", "buyer_rep", "management"] as const;

/** How a deal arrived (deals.sourceKind): the leads' list, defined once (leads.ts LEAD_SOURCES re-exports it). */
export const DEAL_SOURCES = ["referral", "relationship", "sign", "inbound", "prospecting", "repeat"] as const;

/** The roles a person holds on a deal by hand (dealParties.role); deals.ts PARTY_ROLES re-exports it. An investor is a role on
 *  the deal they invest in (roles-1027), typed; a tag "investor" on a contact stays as it is. */
export const PARTY_ROLES = [
  "landlord", "tenant", "buyer", "seller", "co_broker", "vendor", "attorney", "lender", "title", "escrow", "city", "investor", "other",
] as const;
export type PartyRole = (typeof PARTY_ROLES)[number];
/** A prospect on one of his listings (deals.ts PROSPECT_ROLE): kept in the same column, off the roles put on by hand. */
export const PROSPECT_ROLE = "prospect" as const;
/** Every role a party row may hold: the hand-put roles and a listing's prospect. */
export const DEAL_PARTY_ROLES = [...PARTY_ROLES, PROSPECT_ROLE] as const;

/** What a listing's asking figure is: a rate a square foot a month or a year, a total a month, or a sale price. */
export const ASKING_UNITS = ["per_sf_month", "per_sf_year", "per_month", "total"] as const;
export type AskingUnit = (typeof ASKING_UNITS)[number];

/** A lease asking's basis. One list for every tool (a round's free-text basis is not this list yet). */
export const LEASE_BASES = ["nnn", "gross", "modified_gross", "full_service", "industrial_gross", "single_net", "double_net", "plus_utilities", "plus_electric"] as const;
export type LeaseBasis = (typeof LEASE_BASES)[number];
/** A lease basis said as he reads it ("NNN", "full service"), from its typed value: how a round's rent says its basis. */
export const LEASE_BASIS_WORDS: Record<LeaseBasis, string> = {
  nnn: "NNN", gross: "gross", modified_gross: "modified gross", full_service: "full service", industrial_gross: "industrial gross",
  single_net: "single net", double_net: "double net", plus_utilities: "plus utilities", plus_electric: "plus electric",
};

/**
 * EVERY KIND OF PROPERTY, ONE LIST (New feature 54; the audit, 10-17: properties.propertyType had two vocabularies,
 * this one on the building's kind and a six-word one on the old deal-opening and deal-list tools). Apartments are kept in the column under
 * the older word "multifamily" (PROPERTY_KIND_STORED); the contract reads and writes through that spelling, so no row
 * is rewritten (rule 5).
 */
export const PROPERTY_KINDS = ["office", "industrial", "flex", "retail", "medical", "land", "apartments", "single_family", "student", "affordable"] as const;
export type PropertyKind = (typeof PROPERTY_KINDS)[number];
/** The column's own spelling of a kind, where it differs from the kind's name. */
export const PROPERTY_KIND_STORED: Partial<Record<PropertyKind, string>> = { apartments: "multifamily" };

/** The six kinds a listing's space was typed with before the one list (listing specs' spaceType keeps them; g13). */
export const SPACE_TYPES = ["office", "industrial", "retail", "flex", "multifamily", "land"] as const;

/** A door's kind (listing specs). */
export const DOOR_KINDS = ["dock_high", "grade_level", "drive_in", "rail"] as const;
export type DoorKind = (typeof DOOR_KINDS)[number];
/** A restroom's kind (listing specs). */
export const RESTROOM_KINDS = ["private", "shared", "ada"] as const;

/**
 * EVERY STAGE A DEAL OF ANY KIND CAN BE AT (deals.stage; L29, the owner's design 10-22: shared/dealStage.ts holds the lists, the
 * one label map and the one function that moves a stage). The words stored before migration 0119 ("engaged", "closed") are
 * accepted on read only, never written.
 */
export const DEAL_STAGES = [...STAGE_WORDS, ...LEGACY_STAGE_WORDS] as const;
export type DealStage = (typeof DEAL_STAGES)[number];

/** THE STAGES EACH KIND OF DEAL TAKES, IN ORDER (shared/dealStage.ts STAGE_LIST, the one list). */
export const STAGES: Record<DealKind, DealStage[]> = Object.fromEntries(Object.entries(STAGE_LIST).map(([k, v]) => [k, [...v]])) as Record<DealKind, DealStage[]>;
/** The role his client holds on a deal of each kind (a tenant rep's client is its tenant). */
export const CLIENT_ROLE: Record<DealKind, PartyRole> = {
  tenant_rep: "tenant", buyer_rep: "buyer", listing_lease: "landlord", listing_sale: "seller", management: "landlord",
};
/** On a listing: the role of the side we represent, and of the company across the table from it. */
export const LISTING_ROLES: Record<ListingKind, { ours: PartyRole; other: PartyRole }> = {
  listing_lease: { ours: "landlord", other: "tenant" },
  listing_sale: { ours: "seller", other: "buyer" },
};
/** The roles one person holds alone on a deal, unless he says two hold it together. */
export const ONE_HOLDER_ROLES: readonly PartyRole[] = ["landlord", "tenant", "buyer", "seller"];
/** The kinds whose terms are a purchase's (the purchase letter's), the rest a lease's. */
export const PURCHASE_KINDS: readonly DealKind[] = ["listing_sale", "buyer_rep"];
/** The sides across the table from each other: a deal on one and a deal on the other of the same building put the firm on both. */
export const OPPOSITE_SIDE: Partial<Record<DealSide, DealSide>> = { landlord: "tenant", tenant: "landlord", seller: "buyer", buyer: "seller" };

/** A power supply's phase (listing specs). */
export const POWER_PHASES = ["single", "three"] as const;

/** Where a tenancy stands (tenancies.status): in place, moved out or closed, or a lease still to start. Whether a tenant is in place today goes by the lease's days (leaseDay.ts leaseState). */
export const TENANCY_STATUSES = ["current", "past", "future"] as const;
/** Where a tenancy came from (tenancies.source): his word in chat or on a screen, or an AppFolio rent roll. */
export const TENANCY_SOURCES = ["chat", "appfolio"] as const;
/** What said a notice to leave other than his word (tenancies.noticeFrom): an AppFolio unit status. */
export const NOTICE_SOURCES = ["appfolio"] as const;
/** What a charge on a tenant is for (tenancyCharges.kind). */
export const CHARGE_KINDS = ["rent", "nnn", "other"] as const;
/** Where a charge stands: part of what is owed now, replaced by a later charge, or no longer owed. Never deleted. */
export const CHARGE_STATUSES = ["open", "corrected", "cleared"] as const;
/** Money in, or money written off (tenancyPayments.kind). */
export const PAYMENT_KINDS = ["paid", "written_off"] as const;
/** A late-rent message: a friendly reminder, the notice, or a payment plan (tenancyMessages.kind). */
export const LATE_RENT_KINDS = ["reminder", "notice", "plan"] as const;
/** Where a renewal stands (tenancyRenewals.status). */
export const RENEWAL_STATUSES = ["offered", "countered", "signed", "leaving"] as const;
/** What an NNN figure is (nnnEntries.kind): a month's estimate, a year's actual bill, a tenant's share (a percent), or what a tenant paid toward a year. */
export const NNN_ENTRY_KINDS = ["estimate", "actual", "share", "paid"] as const;

/** The trade that fixes a repair (repairs.trade): ONE list, read by the tenant-text reader and the repair's and the repeat job's ops. */
export const REPAIR_TRADES = ["plumbing", "electrical", "hvac", "locksmith", "pest", "roofing", "handyman"] as const;
export type RepairTrade = (typeof REPAIR_TRADES)[number];
/** How urgent a repair is (repairs.urgency): danger or damage now, or not. */
export const REPAIR_URGENCIES = ["emergency", "routine"] as const;
/** How a repair came in (repairs.via): texted in by a tenant or opened by a repeat job (written by code), or as he told it: a call, an email, in person, a text to him, a voicemail, another way, noticed at the building, found on a unit's turn. */
export const REPAIR_VIAS = ["tenant_text", "repeat_job", "call", "email", "in_person", "text", "voicemail", "other", "building", "turn"] as const;
export type RepairVia = (typeof REPAIR_VIAS)[number];
/** The building owner's answer on a quote over their limit (repairs.quoteOwnerStatus). */
export const QUOTE_OWNER_STATUSES = ["waiting", "approved", "declined"] as const;
/** How the building owner's answer came: their own page, or the manager's word (repairs.quoteOwnerBy). */
export const QUOTE_OWNER_BY = ["page", "manager"] as const;
/** The building owner's answer on the repair itself, with no quote waiting on them (repairs.ownerApproval). */
export const OWNER_APPROVALS = ["approved", "declined"] as const;
/** What a vendor did on their page (repairs.vendorEvents). */
export const VENDOR_EVENT_KINDS = ["on_my_way", "done", "note", "photo", "invoice"] as const;
export type VendorEventKind = (typeof VENDOR_EVENT_KINDS)[number];
/** How the account's own repair approval limit was last set (businesses.repairApprovalBy): said in chat, or typed in Settings. */
export const REPAIR_LIMIT_BY = ["said", "settings"] as const;

/** The kinds of space a market export's space-use word names, as Claude reads it (columnMaps.ts meanings; the market listing's spaceUseKinds). */
/** The basis a listing's lease structure word quotes, as Claude named it for his file (the client search's lease bases, structureOf). */
// Single Net, Double Net, Plus Utilities and Plus Electric: bases his real exports quote (10-18: Industrial-216locations.xlsx
// had 2 Single Net rows and 1 Plus Utilities row, read as NNN and Gross for want of their names).
export const READ_BASES = ["NNN", "Full Service", "Industrial Gross", "Modified Gross", "Gross", "Single Net", "Double Net", "Plus Utilities", "Plus Electric"] as const;
export type ReadBasis = (typeof READ_BASES)[number];
/** A listing's read basis (READ_BASES) as the one list of lease bases (LEASE_BASES) a round's rent keeps: the same choice, two spellings. */
export const LEASE_BASIS_OF_READ: Record<ReadBasis, LeaseBasis> = {
  NNN: "nnn", "Full Service": "full_service", "Industrial Gross": "industrial_gross", "Modified Gross": "modified_gross", Gross: "gross",
  "Single Net": "single_net", "Double Net": "double_net", "Plus Utilities": "plus_utilities", "Plus Electric": "plus_electric",
};

export const USE_KINDS = ["office", "industrial", "flex", "retail", "medical", "land", "multifamily"] as const;
