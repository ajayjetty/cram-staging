/**
 * WHICH DEALS A CONTACT IS ON, with their role on each: the look every removal makes first (server/contacts.ts
 * removeContact; the change door's held card). A removal refuses while the person holds a role on a deal, and names the
 * deals, unless told "anyway": the deal history is a record, and a name vanishing from it is a loss.
 *
 * The merge and the removal themselves are server/contacts.ts (G3.4): one transaction each, through the contact's store,
 * every record of the trade's moved by the trade's own functions (VerticalModule.contactMerged / contactRemoved).
 */
import { and, eq, isNull } from "drizzle-orm";
import { dealParties, deals } from "../drizzle/schema";
import { getDb } from "./db";

export async function dealsOfContact(businessId: number, contactId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available"); // G8: a failed read is never "on no deal"
  return db.select({ id: deals.id, title: deals.title, stage: deals.stage, outcome: deals.outcome, role: dealParties.role })
    .from(dealParties)
    .innerJoin(deals, eq(deals.id, dealParties.dealId))
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, contactId), isNull(dealParties.removedAt)));
}
