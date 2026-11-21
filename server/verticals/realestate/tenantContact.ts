/**
 * A NEW CONTACT WHO MAY BE A TENANT ON FILE IS SAID, NEVER TIED FOR THE NAME (Bug 280; G3.15, rule 4).
 *
 * "Harbor Foods' number is 510 555 0133. Remind Harbor Foods about the rent." Harbor Foods was a tenant read from the rent
 * roll, with no contact. The contact made from his sentence was tied to the tenancy of the same name, by the name: a write
 * a name decided. Now the tenancies of that exact name with no contact are said back, each with its #id, and he says
 * whether it is them; the tie is made by the ids (the tenancy's op update with tenantContactId). Nothing is written here.
 */
import { namedExactly } from "../../resolver";
import { getCustomersByBusinessId } from "../../db";
import { listProperties } from "./deals";
import { unitWords } from "./repairTenant";
import { standingTenancies } from "./tenancyStore";
import { forClaude } from "../../whichOne";

/**
 * The tenancies of the new contact's exact name that have no contact, said with their ids for his word; or null. Pure but
 * for its reads: nothing is tied by a name.
 */
export async function linkTenantContact(businessId: number, contact: { id: number; name: string }): Promise<string | null> {
  if (!contact.name) return null;
  const { current, future } = await standingTenancies(businessId);
  // The contacts on his list now: one taken off it is not in this read.
  const onList = await getCustomersByBusinessId(businessId);
  const live = new Set(onList.map((c) => c.id));
  // parse-only: names on file shown as candidates with their #ids; nothing is tied by a name
  const theirs = namedExactly([...current, ...future].filter((t) => t.customerId == null || !live.has(t.customerId)), (t) => t.tenantName, contact.name);
  if (!theirs.length) return null;
  // The buildings name where: unreadable, that is said, never left off quietly (G8, 10-17).
  let buildingsUnread = false;
  const buildings = (await listProperties(businessId).catch((e: unknown) => {
    console.error(`[tenant contact] biz=${businessId} the buildings could not be read: ${(e as Error)?.message ?? e}`);
    buildingsUnread = true;
    return null;
  }) ?? []) as Array<{ id: number; address: string | null; name?: string | null }>;
  const where = (t: (typeof theirs)[number]) => {
    if (buildingsUnread) return "";
    const b = buildings.find((x) => x.id === t.propertyId);
    const at = (b?.address ?? b?.name ?? "").trim();
    return [t.unit ? unitWords(t.unit) : "", at ? `at ${at}` : ""].filter(Boolean).join(" ");
  };
  return `${contact.name} is also the name of ${theirs.length === 1 ? "a tenant" : `${theirs.length} tenants`} on file with no contact (${theirs.map((t) => where(t) || "a tenancy").join("; ")}). Is this them? Nothing was tied yet.`
    + `\n\n${forClaude(`their tenancies: ${theirs.map((t) => `#${t.id} (building #${t.propertyId})`).join(", ")}. When he says it is them, change_record {"kind":"tenancy","targetId":<that tenancy's #id>,"op":"update","patch":{"tenantContactId":${contact.id}}} ties them. Do not tie one he has not named.`)}`;
}
