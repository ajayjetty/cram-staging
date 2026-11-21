/**
 * WHO IS ON A DEAL, AND AS WHAT: ONE CONTRACT (G3.1, 10-17; the owner's migration rule: a person was put on a deal, moved
 * and taken off by raw writes in five places, none of them on the record of changes).
 *
 * A party is one row of dealParties: a deal by its #id, a contact by its #id, the role the contact holds on that deal
 * (from the one list, vocabularies.ts DEAL_PARTY_ROLES), whether they are its primary holder, and a short note of how they
 * are on it ("together with ..."). The role lives here and never on the contact (deals.ts, the relationship loop).
 *
 * `joint` is no fact of a party: it is the party add op's say-so that a second holder of a one-holder role is on the deal
 * together with the first (a couple buying together), read by the add door's rule (deals.ts addParty) and never stored.
 */
import { dealParties } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { DEAL_PARTY_ROLES } from "./vocabularies";
import { sql } from "drizzle-orm";

/** Every fact of a person on a deal but the note, declared once; the note may hold none of them. */
const PARTY_OWN_FACTS = {
  dealId: fact.ref({ label: "deal", column: dealParties.dealId, to: "deal", describe: "The deal's #id." }),
  contactId: fact.ref({ label: "person", column: dealParties.contactId, to: "contact", describe: "The contact's #id." }),
  role: fact.enum({ label: "role", column: dealParties.role, vocabulary: DEAL_PARTY_ROLES,
    // In his words on every card and panel (L132, rule 9: "tenant" and "co_broker" were the stored words).
    said: { landlord: "Landlord", tenant: "Tenant", prospect: "Prospect", buyer: "Buyer", seller: "Seller", co_broker: "The other side's broker", vendor: "Vendor", attorney: "Attorney", lender: "Lender", title: "Title", escrow: "Escrow", city: "City", investor: "Investor", other: "Other" } as never,
    describe: "What they are on this deal: landlord, tenant, buyer, seller, co_broker, vendor, attorney, lender, title, escrow, city, investor, other, or prospect on a listing." }),
  isPrimary: fact.boolean({ label: "the main one in this role", column: dealParties.isPrimary, describe: "true when he says this is the deal's main holder of the role, false when he says it is not; empty: not set (never worked out by code)." }),
  // ROLES ON EACH RELATIONSHIP (roles-1027, 0181): a company's person on its deal in its role is its contact there (L132), not a second holder.
  forContactId: fact.ref({ label: "on it for", column: dealParties.forContactId, to: "contact",
    describe: "The client (their company, by contact #id) this person is on the deal for, as its contact: the role is that client's, not a second holder of it. Empty: they hold the role themselves." }),
};

export const DEAL_PARTY = defineEntity({
  name: "deal_party",
  label: "person on a deal", plural: "people on deals",
  owner: "realestate",
  table: dealParties,
  // RC1, the owner 10-23 (L73): each deal shows the broker number printed on its own listing. The person's name, and their number and email
  // as the listing on the market of their deal prints them when they are that listing's contact, else as their contact holds them; by id.
  reads: {
    name: { label: "name", describe: "Their name, as their contact has it.", sql: sql`(select c."name" from "customers" c where c."id" = ${dealParties.contactId} and c."businessId" = ${dealParties.businessId})` },
    phone: { label: "phone", describe: "Their number: as the listing of this deal prints it when they are its contact, else their contact's.", sql: sql`coalesce(
      (select nullif(btrim(l."contactPhone"), '') from "deals" d join "listings" l on l."id" = d."marketListingId" and l."businessId" = d."businessId" where d."id" = ${dealParties.dealId} and l."contactId" = ${dealParties.contactId}),
      (select c."phone" from "customers" c where c."id" = ${dealParties.contactId} and c."businessId" = ${dealParties.businessId}))` },
    email: { label: "email", describe: "Their email: as the listing of this deal prints it when they are its contact, else their contact's.", sql: sql`coalesce(
      (select nullif(btrim(l."contactEmail"), '') from "deals" d join "listings" l on l."id" = d."marketListingId" and l."businessId" = d."businessId" where d."id" = ${dealParties.dealId} and l."contactId" = ${dealParties.contactId}),
      (select c."email" from "customers" c where c."id" = ${dealParties.contactId} and c."businessId" = ${dealParties.businessId}))` },
  },
  idColumn: dealParties.id,
  tenantColumn: dealParties.businessId,
  changeKind: "deal_party",
  labelField: "role", identity: [],
  facts: {
    ...PARTY_OWN_FACTS,
    // The column is text with no length; no length is put on it here (rule 1). It holds none of the facts above (their own names).
    note: { ...fact.words({ label: "note", column: dealParties.note, maxLength: Number.MAX_SAFE_INTEGER, notFor: Object.keys(PARTY_OWN_FACTS),
      describe: "How they are on it, in a few words (\"together with Sam Lee\"); never a role or a person." }), ownOf: "its own record's fact (person on a deal: How they are on it, in a few words (\"together with Sam Lee\"); never a role or a person)" },
  },
  create: { required: ["dealId", "contactId", "role"] },
  // Which of two in one role is the main one orders the people on a deal; it is never said on a card (#99: "primary: no").
  display: { hide: { isPrimary: "orders the people on a deal; never said on a card" } },
  update: {
    forbidden: {
      dealId: "a person moves to another deal only with a merge of the two deals",
      contactId: "a role moves to another person only with a merge of the two contacts",
    },
  },
  removable: {
    column: dealParties.removedAt,
    why: "a person is taken off a deal by the link alone: the contact stays in Customers with everything on it, and the link is marked with the moment, never deleted (rule 5); undo clears the mark",
  },
});
