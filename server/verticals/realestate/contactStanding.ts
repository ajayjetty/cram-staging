/**
 * WHERE A CONTACT STANDS: THE DEALS THEY ARE ON, AND AS WHAT (the owner's number one, 10-10: "if client
 * information is mixed that is extremely serious"; the test lane's sweep, row B4).
 *
 * An email to one person is held with their name and address for his yes. With one Dana on file, "email Dana"
 * was held to her, and nothing on the card said she is another client's tenant. This says it, from the rows:
 * every deal the contact holds a role on, newest first, with the role in words. On no deal, it says that.
 *
 * It reads and states; it picks nobody, refuses nothing and changes no hold. A read that fails throws, and the
 * caller says it could not be read.
 */
import { namedExactly } from "../../resolver";
import { and, desc, eq, isNull } from "drizzle-orm";
import { customers, dealParties, deals } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { sayUnit } from "./units";

/**
 * One deal's part of the line: "the tenant on 40 Carrow Lane". A deal that is no longer live says so, from what
 * its row carries and nothing else: won, lost, taken off his lists (kept as withdrawn), or deleted from chat
 * (the test lane's read, 10-10: a deal taken off his lists still read as live). Pure.
 */
export function standingOn(role: string, title: string, outcome: string | null | undefined, deleted = false): string {
  const state = deleted ? " (deleted)" : outcome === "won" ? " (closed)" : outcome === "lost" ? " (lost)" : outcome === "withdrawn" ? " (taken off your lists)" : "";
  return `the ${role.split("_").join(" ")} on ${title.trim()}${state}`;
}

/**
 * A tenancy's part of the line: "the tenant in suite 4 at 310 Pelham Row" (the test lane's read, 10-10: a tenant of
 * a building he manages read "on no deal of yours", true and silent on their being his tenant). From the tenancy's
 * row: one that is over or has not begun says so. Pure.
 */
export function tenantOf(t: { unit?: string | null; address: string; status?: string | null }): string {
  const where = `${t.unit?.trim() ? `in ${sayUnit(t.unit)} ` : ""}at ${t.address.trim()}`;
  return t.status === "past" ? `a past tenant ${where}` : t.status === "future" ? `a tenant to come ${where}` : `the tenant ${where}`;
}

/** The whole line from the rows: the buildings they are a tenant in, then each deal, newest first. Pure. */
export function standingSaid(
  rows: Array<{ role: string; title: string; outcome?: string | null; deleted?: boolean }>,
  tenantIn: Array<{ unit?: string | null; address: string; status?: string | null }> = [],
): string {
  if (!rows.length && !tenantIn.length) return "on no deal of yours";
  const named = [...tenantIn.map(tenantOf), ...rows.map((r) => standingOn(r.role, r.title, r.outcome, !!r.deleted))];
  return named.join(", ");
}

export async function contactStanding(businessId: number, contactId: number): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ role: dealParties.role, title: deals.title, outcome: deals.outcome, deletedAt: deals.deletedAt, id: deals.id })
    .from(dealParties)
    .innerJoin(deals, eq(deals.id, dealParties.dealId))
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, contactId), isNull(dealParties.removedAt)))
    .orderBy(desc(deals.id));
  // The tenancies that are this contact's: tied to them, or, with no contact tied, in exactly their name.
  const [me] = await db.select({ name: customers.name }).from(customers).where(and(eq(customers.businessId, businessId), eq(customers.id, contactId))).limit(1);
  const myName = me?.name ?? "";
  // The tenancies and their buildings, each read through its store (G3.2).
  const { tenancyRows } = await import("./tenancyStore");
  const { PROPERTY_STORE } = await import("./entities");
  const buildings = await PROPERTY_STORE.find(businessId);
  if (!Array.isArray(buildings)) throw new Error(buildings.refused);
  const at = new Map(buildings.map((b) => [b.id, String(b.facts.address ?? "")]));
  const all = (await tenancyRows(businessId)).filter((t) => at.has(t.propertyId)).reverse().map((t) => ({ customerId: t.customerId, tenantName: t.tenantName, unit: t.unit, status: t.status, address: at.get(t.propertyId) ?? "", id: t.id }));
  const mine = all.filter((t) => t.customerId === contactId || (t.customerId == null && !!myName && namedExactly([t], (x) => x.tenantName, myName).length > 0));
  return standingSaid(
    rows.map((r) => ({ role: String(r.role), title: String(r.title ?? ""), outcome: r.outcome as string | null, deleted: !!r.deletedAt })),
    mine.map((t) => ({ unit: t.unit, address: String(t.address ?? ""), status: t.status })),
  );
}
