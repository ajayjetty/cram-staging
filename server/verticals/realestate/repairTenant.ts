/**
 * THE TENANT BEHIND A REPAIR THE OWNER LOGGED (New feature 62): whose number a message goes to.
 *
 * A texted repair carries the tenant's phone as its sender, written once. A repair the owner
 * logged carries the tenant's name and id, and the number on their contact card when there
 * was one. A number given LATER lands on the contact, not on the repair, so each time a
 * message to the tenant is about to be drafted the number is looked up again from the tenant.
 *
 * Its own small file: the dispatch (tenantOpsWork.ts), the repair's updates (repairFlow.ts)
 * and the logging itself (repairLog.ts) all read it, and none of them imports another for it.
 */
import { namedExactly } from "../../resolver";
import { getCustomersByBusinessId } from "../../db";
import { type Tenancy, standingTenancies } from "./tenancyStore";
import type { RepairRecord } from "./tenantOps";

export type ContactRow = { id: number; name: string; email: string | null; phone: string | null; notes?: string | null; tags?: unknown };

// Letters and digits of any script (built with the constructor: the project's target does not take the flag in a literal).
// parse-only: non-letters stripped from a unit key
const NOT_WORD = new RegExp("[^\\p{L}\\p{N}]+", "gu");
/** "unit 103", but "Suite 103" as the file has it: the word is not said twice. */
export const unitWords = (unit: string | null | undefined): string =>
  // parse-only: a unit designator's format, for display
  !unit ? "" : /^(?:suite|ste\.?|unit|apt\.?|apartment|space|#)/i.test(unit.trim()) ? unit.trim() : `unit ${unit.trim()}`;

/**
 * The tenant's contact row: the one the tenancy is linked to, by its id, and no other (G3.15, rule 4: a contact of the same
 * name is never taken for the tenant; he ties them by the ids). Pure.
 */
export function contactOf(t: Pick<Tenancy, "customerId" | "tenantName">, contacts: ContactRow[]): ContactRow | null {
  return t.customerId != null ? contacts.find((c) => c.id === t.customerId) ?? null : null;
}

/**
 * Why a tenant has no contact to send to, with what he can do about it; null when there is one. A contact of the tenant's
 * name on file is named with its #id for his word, never taken for them (G3.15). Pure.
 */
export function noContactWhy(t: Pick<Tenancy, "customerId" | "tenantName">, contacts: ContactRow[]): { why: string; fix: string } | null {
  if (contactOf(t, contacts)) return null;
  // parse-only: names on file shown as candidates with their #ids; nothing is sent to a name
  const same = namedExactly(contacts, (c) => c.name, t.tenantName);
  return same.length
    ? { why: `${t.tenantName} is not linked to a contact (${same.length === 1 ? `${same[0].name} is in your contacts, #${same[0].id}` : `${same.length} contacts are named ${t.tenantName}: ${same.map((c) => `#${c.id}`).join(", ")}`})`, fix: "Say which contact is this tenant, and I tie them" }
    : { why: `There is no contact linked to ${t.tenantName}`, fix: "Add their contact, or say which contact is this tenant" };
}

/**
 * The repair with the tenant's number as it is on file NOW. A texted repair, or one that
 * already has a number, is returned as it is. Never throws: with nothing found, no number.
 */
export async function withTenantPhone<R extends RepairRecord>(businessId: number, repair: R): Promise<R> {
  if (repair.from) return repair;
  const id = repair.tenancyId;
  if (id == null) return repair;
  try {
    // In place, or with a lease still to start: a repair logged for an incoming tenant (Bug 198)
    // finds their number too (Bug 234). It read tenants in place only, so no message was drafted.
    const [standing, contacts] = await Promise.all([standingTenancies(businessId), getCustomersByBusinessId(businessId) as Promise<ContactRow[]>]);
    const t = [...standing.current, ...standing.future].find((x) => x.id === id);
    const phone = t ? contactOf(t, contacts)?.phone?.trim() : "";
    return phone ? { ...repair, from: phone } : repair;
  } catch {
    return repair;
  }
}
