/**
 * The deals on file with the names and addresses that identify them: the records a deal id
 * or a name Claude typed is matched against. Nothing here reads the owner's sentence.
 */
import { getDb } from "../../db";
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { customers, dealParties, deals, properties } from "../../../drizzle/schema";
import { dealInBookWhere } from "./entities/deal";

/** A deal on file with what identifies it to him: its title, its building, the people on it (dealFocus.ts's matching is deleted, item 2.8). */
export type FocusCandidate = {
  dealId: number;
  title: string;
  /** Street address of the property, when the deal has one. */
  address?: string | null;
  city?: string | null;
  /** Surnames and company names of the people on the deal. */
  parties?: string[];
};

/** Deals the owner could plausibly mean, with the names and addresses that identify them. */
export async function focusCandidates(businessId: number): Promise<FocusCandidate[]> {
  const db = await getDb();
  if (!db) return [];

  const rows = await db
    .select({
      dealId: deals.id,
      title: deals.title,
      address: properties.address,
      city: properties.city,
    })
    .from(deals)
    .leftJoin(properties, eq(properties.id, deals.propertyId))
    .where(and(eq(deals.businessId, businessId), dealInBookWhere()));
  if (!rows.length) return [];

  // The people on each deal, in one pass rather than one query per deal.
  const parties = await db
    .select({ dealId: dealParties.dealId, name: customers.name })
    .from(dealParties)
    .leftJoin(customers, eq(customers.id, dealParties.contactId))
    .where(
      and(
        eq(dealParties.businessId, businessId),
        inList(dealParties.dealId, rows.map(r => r.dealId)),
        isNull(dealParties.removedAt)
      )
    );

  const byDeal = new Map<number, string[]>();
  for (const p of parties) {
    if (!p.name) continue;
    byDeal.set(p.dealId, [...(byDeal.get(p.dealId) ?? []), p.name]);
  }
  return rows.map(r => ({ ...r, parties: byDeal.get(r.dealId) ?? [] }));
}
