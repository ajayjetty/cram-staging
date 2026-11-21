/**
 * THE DEAL IDENTITY RULE, THE ONE FUNCTION (identity.ts; RC1, the owner 10-23): a deal is his client, its space and its kind. His client's
 * open deal of this kind on this space is the deal he means: a second is never opened beside it. Its space is the listing on the market
 * by its #id when both are on one, else its building and suite (a suite left blank on either side never differs: one deal per suite,
 * the owner's #57). With no client, or no space, given there is nothing to tell two deals apart by: none is the same. Every path that opens a deal
 * asks it first (dealOps.ts openGated, the Deals page's create in deals.ts createDeal, a lead's own deal in leadOps.ts).
 */
import { and, eq, isNull } from "drizzle-orm";
import { dealParties, deals } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { keyBit } from "./identity";
import { CLIENT_ROLE } from "./deals";
import { dealOpen } from "./entities/deal";


export async function sameDealOf(businessId: number, d: { kind: string; clientId?: number | null; propertyId?: number | null; suite?: string | null; listingId?: number | null }): Promise<{ id: number; title: string } | null> {
  // No client, or no space (no building and no listing): nothing tells two deals apart, so none is the same.
  if (d.clientId == null || (d.propertyId == null && d.listingId == null)) return null;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const theirs = await db.select({ id: deals.id, title: deals.title, kind: deals.kind, stage: deals.stage, outcome: deals.outcome, archivedAt: deals.archivedAt, deletedAt: deals.deletedAt,
    propertyId: deals.propertyId, suite: deals.suite, marketListingId: deals.marketListingId })
    .from(dealParties).innerJoin(deals, eq(deals.id, dealParties.dealId))
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, d.clientId), eq(dealParties.role, CLIENT_ROLE[d.kind] ?? ""), isNull(dealParties.removedAt), // party-pick-ok: the deals of a client named by #id, no party picked
      eq(deals.businessId, businessId), eq(deals.kind, d.kind)));
  const open = theirs.filter((x) => dealOpen(x as never));
  const same = open.find((x) => {
    if (d.listingId != null && x.marketListingId != null) return x.marketListingId === d.listingId;
    if ((d.propertyId ?? null) !== (x.propertyId ?? null)) return false;
    return !keyBit(x.suite) || !keyBit(d.suite) || keyBit(x.suite) === keyBit(d.suite);
  });
  return same ? { id: same.id, title: same.title } : null;
}
