/**
 * WHAT A DOCUMENT IS ABOUT, FROM THE RECORDS IT NAMES (the desk's L38, 10-22: "a survey built for a client was not linked to the
 * client's deal"). A document made for a client's search is also on that search's deal; one made on a deal is also on the deal's
 * client search and building. Read from the records' own columns (searches.dealId, deals.propertyId); only what the writer did not
 * pass is filled, and nothing passed is changed. Read inside the business's scope.
 */
import { and, eq, inArray, isNull, notInArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { dealParties, deals, listings, properties, searches } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { CLIENT_ROLE } from "./deals";
import { dealOpenWhere } from "./entities/deal";

export type DocumentRecords = { dealId?: number | null; searchId?: number | null; propertyId?: number | null; listingId?: number | null; contactId?: number | null };

export async function documentRecords(businessId: number, given: DocumentRecords): Promise<DocumentRecords> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  let { dealId, searchId, propertyId, listingId, contactId } = given;
  if (searchId != null && dealId == null) {
    const [s] = await db.select({ dealId: searches.dealId }).from(searches).where(and(eq(searches.businessId, businessId), eq(searches.id, searchId))).limit(1);
    dealId = s?.dealId ?? null;
  }
  if (dealId != null) {
    if (searchId == null) searchId = await searchOfDeal(businessId, dealId);
    const [d] = await db.select({ propertyId: deals.propertyId, kind: deals.kind, marketListingId: deals.marketListingId }).from(deals).where(and(eq(deals.businessId, businessId), eq(deals.id, dealId))).limit(1);
    if (propertyId == null) propertyId = d?.propertyId ?? null;
    // ITS SPACE AND ITS CLIENT, BY THEIR IDS (RC1: linked when it is made): the deal's listing on the market, and the deal's client.
    if (listingId == null) listingId = d?.marketListingId ?? null;
    if (contactId == null && d) contactId = (await clientOfDeal(businessId, dealId)).contactId;
  }
  return { dealId: dealId ?? null, searchId: searchId ?? null, propertyId: propertyId ?? null, listingId: listingId ?? null, contactId: contactId ?? null };
}

type Link = { kind: string; id: number };

/**
 * THE RECORDS A DRAFT'S LINKS ARE TIED TO (the desk's F7/10, 10-22: an email to a space's leasing contact about a client's deal was
 * on no record). From each link's own columns, never its words: a client search's deal; a deal's building, its client search and the
 * space it is on (deals.marketListingId, else tiedListingId); a space's building, and the one deal in play on that space when there is
 * exactly one (more than one is said to Claude, never picked). Returns only what is not passed already.
 */
/** The record each of this trade's answer views' rows is (their own id columns, answersSheet.ts). */
const VIEW_RECORD: Record<string, string> = { v_suites: "listing", v_properties: "property", v_contacts: "contact" };

export async function draftRecords(businessId: number, given: Link[], rows: Array<{ view: string; id: number }> = []): Promise<{ add: Link[]; notes: string[] }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const have = new Set(given.map((l) => `${l.kind}:${l.id}`));
  const add: Link[] = [];
  const notes: string[] = [];
  const put = (kind: string, id: number | null | undefined) => {
    if (id == null || !Number.isInteger(Number(id))) return;
    const k = `${kind}:${id}`;
    if (have.has(k)) return;
    have.add(k);
    add.push({ kind, id: Number(id) });
  };
  // A bound figure's row is the record it is read from.
  for (const r of rows) { const kind = VIEW_RECORD[r.view]; if (kind) put(kind, r.id); }
  const ids = (kind: string) => Array.from(have).filter((k) => k.startsWith(`${kind}:`)).map((k) => Number(k.split(":")[1])); // parse-only: our own link keys
  // A client search's deal.
  const searchIds = ids("search");
  if (searchIds.length) for (const s of await db.select({ dealId: searches.dealId }).from(searches).where(and(eq(searches.businessId, businessId), inArray(searches.id, searchIds)))) put("deal", s.dealId);
  // A person's one deal in play (the desk's F7/10, third run: the email to the space's leasing contact, a party on the deal, was on
  // no deal): a contact named who is a party on exactly one open deal puts the draft on it; on two or more, none is picked.
  const contactIds = ids("contact");
  if (contactIds.length && !ids("deal").length) {
    const onDeals = await db.selectDistinct({ id: deals.id, title: deals.title }).from(dealParties).innerJoin(deals, eq(deals.id, dealParties.dealId))
      .where(and(eq(dealParties.businessId, businessId), inArray(dealParties.contactId, contactIds), isNull(dealParties.removedAt), eq(deals.businessId, businessId),
        dealOpenWhere()));
    if (onDeals.length === 1) put("deal", onDeals[0].id);
    else if (onDeals.length > 1) notes.push(`the person it goes to is on ${onDeals.length} deals in play (${onDeals.map((d) => `#${d.id} ${d.title}`).join("; ")}); pass the one it is about in record_links (kind deal), or it is on none of them.`);
  }
  // A space's one deal in play (a space can be on several clients' deals: then none is picked, and Claude is told).
  const listingIds = ids("listing");
  if (listingIds.length && !ids("deal").length) {
    // On the space by its listing, or tied to the listing's own deal (tiedListingId is a deal's #id: L120).
    const own = alias(deals, "own");
    const ownDeals = db.select({ id: own.id }).from(own).where(and(eq(own.businessId, businessId), inArray(own.marketListingId, listingIds)));
    const onIt = await db.select({ id: deals.id, title: deals.title }).from(deals).where(and(eq(deals.businessId, businessId),
      or(inArray(deals.marketListingId, listingIds), inArray(deals.tiedListingId, ownDeals)),
      dealOpenWhere()));
    if (onIt.length === 1) put("deal", onIt[0].id);
    else if (onIt.length > 1) notes.push(`the space is on ${onIt.length} deals in play (${onIt.map((d) => `#${d.id} ${d.title}`).join("; ")}); pass the one it is about in record_links (kind deal), or it is on none of them.`);
  }
  // A deal's building, its client search, its space, and its client.
  // ITS CLIENT, BY THE DEAL'S OWN PARTY ROW (L89, the RC gate's Flow 5 step 5, 10-23: "email the survey to Ravenwood's contact" went
  // to the space's listing broker): a deal put its space, the space put its leasing contact, and the deal's own client was never put,
  // so the listing broker was "the one contact the records name" and became the recipient. The deal's party in its client role
  // (CLIENT_ROLE by deals.kind, as documentRecords reads it) is put too; with the space's broker that is two contacts, so no recipient
  // is filled and both are named to Claude, who passes the one he means in to.
  const dealIds = ids("deal");
  if (dealIds.length) {
    // Its space: its own listing on the market, else the one of the listing's own deal it is tied to (a deal's #id, never a listing's: L120).
    const own = alias(deals, "own");
    for (const d of await db.select({ id: deals.id, kind: deals.kind, propertyId: deals.propertyId, marketListingId: deals.marketListingId, tiedSpace: own.marketListingId }).from(deals)
      .leftJoin(own, and(eq(own.id, deals.tiedListingId), eq(own.businessId, deals.businessId))).where(and(eq(deals.businessId, businessId), inArray(deals.id, dealIds)))) {
      put("property", d.propertyId);
      put("listing", d.marketListingId ?? d.tiedSpace);
      const role = CLIENT_ROLE[d.kind];
      if (role) for (const c of await db.select({ contactId: dealParties.contactId }).from(dealParties).where(and(eq(dealParties.businessId, businessId), eq(dealParties.dealId, d.id), eq(dealParties.role, role), isNull(dealParties.removedAt)))) put("contact", c.contactId);
    }
    for (const s of await db.select({ id: searches.id, dealId: searches.dealId }).from(searches).where(and(eq(searches.businessId, businessId), inArray(searches.dealId, dealIds)))) put("search", s.id);
  }
  // A space's building and its leasing contact (listings.contactId; F7/10, second run: the recipient is the space's leasing contact).
  const allListings = ids("listing");
  if (allListings.length) for (const l of await db.select({ propertyId: listings.propertyId, contactId: listings.contactId }).from(listings).where(and(eq(listings.businessId, businessId), inArray(listings.id, allListings)))) { put("property", l.propertyId); put("contact", l.contactId); }
  // A building's leasing contact, when no space of it named one.
  const buildings = ids("property");
  if (buildings.length && !allListings.length) for (const b of await db.select({ contactId: properties.leasingContactId }).from(properties).where(and(eq(properties.businessId, businessId), inArray(properties.id, buildings)))) put("contact", b.contactId);
  return { add, notes };
}

/**
 * THE CLIENT OF A DEAL, ONE RULE FOR EVERY READER (the desk 11-02, from the release gate's K7-2: a deal with three tenants gave whichever one a
 * read found first): the client its client search names; else its one party marked primary in the client's role (deals.ts CLIENT_ROLE); else
 * its one party in that role; else none, said why (none on it, or several and none named), with the several by their #ids. Typed ids only.
 */
export type DealClient = { contactId: number; from: "search" | "primary" | "only" } | { contactId: null; why: "none" | "several"; among: number[] };
export async function clientOfDeal(businessId: number, dealId: number): Promise<DealClient> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const searchId = await searchOfDeal(businessId, dealId);
  if (searchId != null) {
    const [s] = await db.select({ clientContactId: searches.clientContactId }).from(searches).where(and(eq(searches.businessId, businessId), eq(searches.id, searchId))).limit(1);
    if (s?.clientContactId != null) return { contactId: Number(s.clientContactId), from: "search" };
  }
  const [d] = await db.select({ kind: deals.kind }).from(deals).where(and(eq(deals.businessId, businessId), eq(deals.id, dealId))).limit(1);
  if (!d) return { contactId: null, why: "none", among: [] };
  return partyOfDeal(businessId, dealId, CLIENT_ROLE[d.kind] ?? "");
}

/**
 * THE ONE PARTY OF A DEAL IN A ROLE, BY THE SAME RULE ON EVERY ROLE (the desk 11-02: a listing's showing took the other side's first party):
 * its one party marked primary in that role; else its only party in that role; else none, said why, with the several by their #ids.
 */
export async function partyOfDeal(businessId: number, dealId: number, role: string): Promise<DealClient> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ contactId: dealParties.contactId, isPrimary: dealParties.isPrimary }).from(dealParties)
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.dealId, dealId), eq(dealParties.role, role), isNull(dealParties.removedAt))).orderBy(dealParties.id);
  return onePartyIn(rows.map((r) => ({ contactId: r.contactId == null ? null : Number(r.contactId), isPrimary: !!r.isPrimary })));
}

/** The same rule over parties already read for one role: its one primary, else its only one, else none with why. Pure. */
export function onePartyIn(rows: Array<{ contactId: number | null; isPrimary?: boolean | null }>): DealClient {
  const ids = Array.from(new Set(rows.map((r) => Number(r.contactId)).filter((n) => Number.isInteger(n) && n > 0)));
  const primary = Array.from(new Set(rows.filter((r) => r.isPrimary).map((r) => Number(r.contactId)).filter((n) => Number.isInteger(n) && n > 0)));
  if (primary.length === 1) return { contactId: primary[0], from: "primary" };
  if (ids.length === 1) return { contactId: ids[0], from: "only" };
  return { contactId: null, why: ids.length ? "several" : "none", among: ids };
}

/** The client search a deal is for: its one standing search (searches.dealId, not archived); none, or several, is null. */
export async function searchOfDeal(businessId: number, dealId: number): Promise<number | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: searches.id }).from(searches).where(and(eq(searches.businessId, businessId), eq(searches.dealId, dealId), notInArray(searches.status, ["archived"])));
  return rows.length === 1 ? rows[0].id : null;
}
