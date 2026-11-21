/**
 * THE BUILDINGS HE MANAGES AND WHO IS IN THEM (Bug 223): data with ids for the message's own facts (item 2.8: data, never a sentence),
 * every building and tenant, so a tenant he names is a record Claude already holds by #id. Nothing for an account that manages none.
 *
 * The tenant lookup by name that lived here (tenantsMatching, findTenantsOnFile) is deleted by item 2.8 (one resolver): a tenant he
 * names is found by resolve_entity, by its #id.
 */
import { listProperties } from "./deals";
import { currentTenancies, type Tenancy } from "./tenancyStore";
import { sayUnit } from "./units";

type Building = { id: number; address: string | null; name?: string | null; city?: string | null };

/** The buildings he manages and who is in them, as data with ids: every building and every tenant (rule 1: none left out). Pure. */
export function managedOf(tenancies: Tenancy[], buildings: Building[]): { buildingsManaged: Array<{ propertyId: number; address: string | null; tenants: Array<{ tenancyId: number; name: string; unit: string | null }> }> } | null {
  if (!tenancies.length) return null;
  const byBuilding = new Map<number, Tenancy[]>();
  for (const t of tenancies) byBuilding.set(t.propertyId, [...(byBuilding.get(t.propertyId) ?? []), t]);
  return {
    buildingsManaged: Array.from(byBuilding.entries()).map(([propertyId, list]) => ({
      propertyId, address: buildings.find((x) => x.id === propertyId)?.address ?? null,
      tenants: list.map((t) => ({ tenancyId: t.id, name: t.tenantName, unit: t.unit ? sayUnit(t.unit) : null })),
    })),
  };
}

/** The same, read for one business. A read that fails throws: the focus says it was not read (G8), never that he manages none. */
export async function managedFocus(businessId: number) {
  const tenancies = await currentTenancies(businessId);
  if (!tenancies.length) return null;
  return managedOf(tenancies, (await listProperties(businessId)) as Building[]);
}
