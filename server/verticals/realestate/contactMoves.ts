/**
 * A BROKERAGE'S RECORDS WHEN A CONTACT IS TAKEN OFF THE LIST OR MERGED (G3.4, 10-17; VerticalModule.contactRemoved and
 * contactMerged, called by server/contacts.ts inside the removal's or the merge's one transaction).
 *
 *  - Taken off the list: their roles on deals are marked off through the party store (deals.ts partiesLeaveContact, G3.1).
 *  - Merged: every record that points at the duplicate points at the kept contact: a role on a deal (deals.ts
 *    partiesMoveContact, through the party store; a role the kept contact already holds on that deal stays on the marked
 *    duplicate), a tenancy (its store: the tenant's contact), a building (its store: the owner), an owner's page
 *    and file (their own rows, when the kept contact has none of its own).
 *
 * Nothing here writes a contact; a failure throws, and the removal or merge is not made.
 */
import { partiesLeaveContact, partiesMoveContact } from "./deals";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function contactRemoved(businessId: number, contactId: number): Promise<string[]> {
  const roles = await partiesLeaveContact(businessId, contactId);
  return roles ? [count(roles, "deal role", "deal roles")] : [];
}

export async function contactMerged(businessId: number, keepId: number, dropId: number): Promise<string[]> {
  const moved: string[] = [];
  // Their roles on deals move through the party store; one the kept contact already holds stays on the marked duplicate.
  const roles = await partiesMoveContact(businessId, keepId, dropId);
  if (roles) moved.push(count(roles, "deal role", "deal roles"));
  const { PROPERTY_STORE, TENANCY_STORE, DEAL_PARTY_STORE } = await import("./entities");
  // The people on deals for them as their contact (roles-1027) are on them for the kept contact, through the party store.
  const forThem = await DEAL_PARTY_STORE.find(businessId, { forContactId: [dropId] });
  if ("refused" in forThem) throw new Error(forThem.refused);
  for (const p of forThem) {
    const w = await DEAL_PARTY_STORE.update(businessId, p.id, { forContactId: keepId }, { op: "merge_contact", domain: true });
    if (!w.ok) throw new Error(w.refused);
  }
  // Every building they owned before or own now, in its owners' history, through that history's store.
  const { PROPERTY_OWNER_STORE } = await import("./entities/propertyOwner");
  const ownerRows = await PROPERTY_OWNER_STORE.find(businessId, { contactId: [dropId] });
  if ("refused" in ownerRows) throw new Error(ownerRows.refused);
  for (const o of ownerRows) {
    const w = await PROPERTY_OWNER_STORE.update(businessId, o.id, { contactId: keepId }, { op: "merge_contact", domain: true });
    if (!w.ok) throw new Error(w.refused);
  }
  // Their tenancies, through the tenancy's store.
  const tenancies = await TENANCY_STORE.find(businessId, { tenantContactId: [dropId] });
  if ("refused" in tenancies) throw new Error(tenancies.refused);
  for (const t of tenancies) {
    const w = await TENANCY_STORE.update(businessId, t.id, { tenantContactId: keepId }, { op: "merge_contact" });
    if (!w.ok) throw new Error(w.refused);
  }
  if (tenancies.length) moved.push(count(tenancies.length, "tenancy", "tenancies"));
  // The buildings they own, through the building's store.
  const owned = await PROPERTY_STORE.find(businessId, { ownerContactId: [dropId] });
  if ("refused" in owned) throw new Error(owned.refused);
  for (const b of owned) {
    const w = await PROPERTY_STORE.update(businessId, b.id, { ownerContactId: keepId }, { op: "merge_contact", domain: true });
    if (!w.ok) throw new Error(w.refused);
  }
  if (owned.length) moved.push(count(owned.length, "building owned", "buildings owned"));
  // Their owner's page and file, when the kept contact has none of its own (one page per owner).
  // Through the page's store: the merge is the door that moves a page to another owner (a domain write), its line logged.
  const { OWNER_PAGE_STORE } = await import("./entities/ownerLinks");
  const pagesOf = async (id: number) => { const f = await OWNER_PAGE_STORE.find(businessId, { contactId: [id] }); if (!Array.isArray(f)) throw new Error(f.refused); return f; };
  if (!(await pagesOf(keepId)).length) {
    const pages = await pagesOf(dropId);
    for (const pg of pages) {
      const w = await OWNER_PAGE_STORE.update(businessId, pg.id, { contactId: keepId }, { domain: true, op: "merge_contact" });
      if (!w.ok) throw new Error(w.refused);
    }
    if (pages.length) moved.push("their owner's page");
    const { readOwnerFile, saveOwnerFile } = await import("./ownerStore");
    const [had, has] = [await readOwnerFile(businessId, dropId), await readOwnerFile(businessId, keepId)];
    const kept = (f: Record<string, unknown>) => Object.keys(f).some((k) => k !== "contactId" && f[k] != null);
    if (kept(had) && !kept(has)) await saveOwnerFile(businessId, { ...had, contactId: keepId });
  }
  return moved;
}
