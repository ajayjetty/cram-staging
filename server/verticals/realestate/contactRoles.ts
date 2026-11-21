/**
 * WHAT EACH CONTACT IS TO THE BROKERAGE, in its own words (the test lane's Flow 3, 10-14: "How many contacts do I
 * have?" was answered "15 customers." with nothing said of what was counted). From the rows only: the roles they
 * hold on deals, a lead or a referrer on an open lead, a tenant in a building, a building's owner now or before, a vendor
 * by his tag. A contact can be more than one. A read that fails throws; the caller says it could not be read.
 * A company's person on its deal as its contact (dealParties.forContactId, roles-1027) holds no role of their own there: said
 * as the role's contact, so one company's deal is one buyer, not two (answers.v_contact_roles reads it the same way).
 */
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { customers, dealParties, deals, propertyOwners, properties } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { leadsOf } from "./leadRules";
import { REPAIR_TRADES } from "./entities/vocabularies";

export async function contactRoles(businessId: number): Promise<Map<number, string[]>> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [parties, tenants, tagged, leads, owners, pastOwners] = await Promise.all([
    db.select({ contactId: dealParties.contactId, role: dealParties.role, dealId: dealParties.dealId, forContactId: dealParties.forContactId })
      .from(dealParties).innerJoin(deals, eq(deals.id, dealParties.dealId))
      // deal-open-ok: a contact's every deal not deleted, his history by design (IMPACT-2.8 10.2.4)
      .where(and(eq(dealParties.businessId, businessId), isNull(deals.deletedAt), isNull(dealParties.removedAt))),
    import("./tenancyStore").then((m) => m.tenancyRows(businessId)).then((ts) => ts.filter((t) => t.customerId != null).map((t) => ({ customerId: t.customerId, status: t.status }))),
    db.select({ id: customers.id, tags: customers.tags }).from(customers).where(eq(customers.businessId, businessId)),
    leadsOf(businessId),
    db.select({ contactId: properties.ownerContactId }).from(properties)
      .where(and(eq(properties.businessId, businessId), isNull(properties.removedAt), isNotNull(properties.ownerContactId))),
    // A building's past owners through the owner row's own store (2.10 B, property).
    import("./entities/propertyOwner").then(async ({ PROPERTY_OWNER }) => (await import("../../entities/store")).rowsOf<{ contactId: number }>(PROPERTY_OWNER, businessId, {}, { where: [isNotNull(propertyOwners.endedAt)] })),
  ]);
  const out = new Map<number, Set<string>>();
  const add = (id: number | null | undefined, word: string) => { if (id != null) out.set(id, (out.get(id) ?? new Set()).add(word)); };
  // An open lead's client is a lead, not yet the role the deal gives them.
  const asLead = new Set<string>();
  for (const l of leads) {
    if (l.closed) continue;
    if (l.contactId != null) { add(l.contactId, "lead"); asLead.add(`${l.dealId}:${l.contactId}`); }
    add(l.referrer?.contactId, "referrer");
  }
  // A TENANT ON A DEAL IS NOT A TENANT IN A BUILDING (the test lane's Flow 3, 10-15: "Tenant 5" beside "4 tenants in
  // place": the fifth was a signed client whose role on her deal is tenant, with no tenancy on file). Each is said as
  // what it is, from the row it comes from, so the count and the building's count say the same thing.
  const inABuilding = new Set(tenants.map((t) => t.customerId));
  const dealTenant = (id: number) => (inABuilding.has(id) ? "tenant on a deal" : "tenant on a deal (no tenancy on file)");
  const roleWords = (role: string) => String(role).split("_").join(" ");
  for (const p of parties) {
    if (asLead.has(`${p.dealId}:${p.contactId}`)) continue;
    if (p.forContactId != null) { add(p.contactId, `${roleWords(p.role)}'s contact on a deal`); continue; }
    add(p.contactId, p.role === "tenant" ? dealTenant(p.contactId) : roleWords(p.role));
  }
  for (const t of tenants) add(t.customerId, t.status === "past" ? "past tenant" : "tenant in place");
  for (const o of owners) add(o.contactId, "building owner");
  for (const o of pastOwners) add(o.contactId, "past building owner");
  const trades = new Set<string>([...REPAIR_TRADES, "vendor"]);
  for (const c of tagged) {
    const tags = Array.isArray(c.tags) ? (c.tags as unknown[]).map((x) => String(x).trim().toLowerCase()) : [];
    if (tags.some((t) => trades.has(t))) add(c.id, "vendor");
  }
  return new Map(Array.from(out, ([id, words]) => [id, Array.from(words).sort()] as const));
}
