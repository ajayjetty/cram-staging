/**
 * THE TENANCY IDENTITY RULE, THE ONE FUNCTION (identity.ts; RC1, the owner 10-23): a tenancy is its suite (its building and its unit),
 * its tenant and its lease start. Every path that puts a tenant on file asks it first: the chat's add (tenancyOps.ts addTenantGated),
 * the web's add and the rent-roll import (propertyWork.ts addTenancy) and a signing (dealSigning.ts tenantAtSigning).
 *  - The building is the same one, by its #id.
 *  - The tenant is the same contact, by its #id on both sides; a tenancy of another contact is another tenant, whatever its name. With
 *    no contact on a side (a roll's import keeps none; a name of two contacts on file), the tenant's one name may be them: asked.
 *  - The unit (units.ts unitKey) and the lease start (its day) each never differ when left blank on either side (one deal per suite,
 *    the owner's #57 and #70: a blank never differs).
 * EXACT: the same contact, and unit and start both given on both sides and equal: the same tenancy, never a second. BLANK: a unit or a
 * start blank on a side, or a tenant known by name only: it may be the same tenancy, and he is asked (his newTenancy says it is another);
 * an import, which cannot ask, takes the one it may be and names several. Pure: no database here; callers pass the rows they read.
 */
import { namedExactly } from "../../resolver";
import { unitKey } from "./units";

/** What a tenancy is told apart by. */
export type TenancyKey = { propertyId: number; unit?: string | null; contactId?: number | null; tenantName?: string | null; leaseStartOn?: string | null };
/** A tenancy on file, as its store reads it (tenancyStore.ts tenancyView). */
export type TenancyOnFileRow = { id: number; propertyId: number; unit?: string | null; customerId?: number | null; tenantName: string; leaseStartOn?: string | null };


/** Whether a tenancy on file is the tenancy given, by the rule: "exact", "blank" (it may be, he is asked), or null (another). Pure. */
export function tenancyMatch(on: TenancyOnFileRow, given: TenancyKey): "exact" | "blank" | null {
  if (on.propertyId !== given.propertyId) return null;
  // The tenant: by the contact's #id on both sides; with no contact on a side, by the one name, which may be them (never exact).
  const onContact = on.customerId ?? null, givenContact = given.contactId ?? null;
  const byId = onContact != null && givenContact != null;
  if (byId ? onContact !== givenContact : !namedExactly([on], (t) => t.tenantName, given.tenantName ?? "").length) return null;
  const u1 = unitKey(on.unit), u2 = unitKey(given.unit);
  if (u1 && u2 && u1 !== u2) return null;
  const s1 = on.leaseStartOn ?? "", s2 = given.leaseStartOn ?? "";
  if (s1 && s2 && s1 !== s2) return null;
  return byId && u1 && u2 && s1 && s2 ? "exact" : "blank";
}

/** The tenancies on file that are the one given (exact) and that may be (blank), by the rule. Pure. */
export function sameTenanciesOf<T extends TenancyOnFileRow>(onFile: T[], given: TenancyKey): { exact: T[]; blank: T[] } {
  const exact: T[] = [], blank: T[] = [];
  for (const t of onFile) {
    const m = tenancyMatch(t, given);
    if (m === "exact") exact.push(t);
    else if (m === "blank") blank.push(t);
  }
  return { exact, blank };
}
