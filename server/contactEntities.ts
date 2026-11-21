/**
 * ONE CLIENT, SEVERAL COMPANIES OR ENTITIES (the realtor's own words, 10-12, #3527: "some clients have multiple business
 * or entities associated with them. limited here when I wanted to update a client profile with additional information";
 * one person, two companies, a phone each, and the second number went into a note). The owner's line: we never say no
 * to a feature a customer asks for. Horizontal: every business's contacts.
 *
 * Each entity is a contact of its own, so it has its own phone, email and deals. The tie between a person and an entity
 * is BY RECORD IDS, on both contacts, never by a name or a note's words: a tie by text is how two people's things get
 * mixed (the desk, 10-12). Each tie is a row of its own (step 6, 10-19: contactTies, the contract CONTACT_TIE; it was a
 * JSON list on the contact's row): on the person, the entity with the role; on the entity, the person with the role and
 * `ofCompany`. Both rows are written in one transaction, through the tie's store, each with its line on the record of
 * changes; an untie is marked removed, never deleted (rule 5).
 */
import { contactTies } from "../drizzle/schema";
import { nextPosition, readChildren, type ChildTable } from "./entities/childRows";
import type { TieRoleKind } from "./entities/horizontal/contact";

export type EntityLink = { contactId: number; role: string; roleKind: TieRoleKind | null; of?: true };

const TIE_ROWS: ChildTable = { table: contactTies, parent: contactTies.customerId, business: contactTies.businessId, position: contactTies.position, removedAt: contactTies.removedAt };
type TieRow = typeof contactTies.$inferSelect;

/** A tie row as a link. Pure. */
const linkOf = (r: TieRow): EntityLink => ({ contactId: r.tiedContactId, role: r.role ?? "", roleKind: (r.roleKind as TieRoleKind | null) ?? null, ...(r.ofCompany ? { of: true as const } : {}) });

/** THE TIES ON THESE CONTACTS, in their order, by contact id (a contact with none has an empty list). */
export async function tiesOf(businessId: number, contactIds: number[]): Promise<Map<number, EntityLink[]>> {
  const rows = await readChildren<TieRow>(TIE_ROWS, businessId, contactIds);
  const out = new Map<number, EntityLink[]>(contactIds.map((id) => [id, []]));
  for (const r of rows) out.get(r.customerId)!.push(linkOf(r));
  return out;
}

/** A role as kept: his words, one line, lower case kept as said. Pure. */
// parse-only: collapses whitespace in a typed role value
export const roleOf = (raw: unknown): string => String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

/** One side of a tie put on (or its role changed) or taken off, through the tie's store; a refusal throws with its words. */
async function writeSide(businessId: number, contactId: number, otherId: number, of: boolean, role: string, roleKind: TieRoleKind | null, remove: boolean, op: string, said?: string): Promise<void> {
  const { CONTACT_TIE_STORE } = await import("./entities/horizontal/contact");
  const on = (await readChildren<TieRow>(TIE_ROWS, businessId, [contactId])).filter((r) => r.tiedContactId === otherId && r.ofCompany === of);
  const ok = (w: { ok: boolean; refused?: string }) => { if (!w.ok) throw new Error(w.refused); };
  if (remove) {
    for (const r of on) ok(await CONTACT_TIE_STORE.remove(businessId, r.id, { op, said }));
    return;
  }
  if (on.length) {
    if ((on[0].role ?? "") !== role) ok(await CONTACT_TIE_STORE.update(businessId, on[0].id, { role: role || null }, { op, said, clear: role ? [] : ["role"] }));
    // A typed kind given is kept; a call with none leaves the kind on file as it is (rule 5: a blank never clears).
    if (roleKind && on[0].roleKind !== roleKind) ok(await CONTACT_TIE_STORE.update(businessId, on[0].id, { roleKind }, { op, said }));
    return;
  }
  const position = await nextPosition(TIE_ROWS, businessId, contactId);
  ok(await CONTACT_TIE_STORE.create(businessId, { customerId: contactId, position, tiedContactId: otherId, ofCompany: of, ...(role ? { role } : {}), ...(roleKind ? { roleKind } : {}) }, { op, said }));
}

/**
 * Ties a person to an entity with a role, or unties them (`remove`), on both contacts, inside this business, through the
 * tie's store: one transaction, each side's change logged. Returns false when either is not this business's contact.
 */
export async function setEntityLink(businessId: number, personId: number, entityId: number, role: string, remove: boolean, said: string | undefined, roleKind: TieRoleKind | null): Promise<boolean> {
  if (personId === entityId) return false;
  const { CONTACT_STORE } = await import("./entities/horizontal");
  const { inOneTransaction } = await import("./tenant");
  return inOneTransaction(businessId, async () => {
    const [person, entity] = [await CONTACT_STORE.get(businessId, personId), await CONTACT_STORE.get(businessId, entityId)];
    if (!person || !entity) return false;
    const op = remove ? "untie" : "tie";
    await writeSide(businessId, personId, entityId, false, role, roleKind, remove, op, said);
    await writeSide(businessId, entityId, personId, true, role, roleKind, remove, op, said);
    return true;
  });
}

/**
 * A MERGE CARRIES THE TIES (server/contacts.ts mergeContacts, in its transaction): the kept contact takes the dropped one's
 * ties, and every other contact tied to the dropped one is tied to the kept one instead, each through the tie's store.
 * Returns how many ties moved onto the kept contact.
 */
export async function moveEntityLinks(businessId: number, keepId: number, dropId: number): Promise<number> {
  const { CONTACT_TIE_STORE } = await import("./entities/horizontal/contact");
  const ok = (w: { ok: boolean; refused?: string }) => { if (!w.ok) throw new Error(w.refused); };
  const all = await CONTACT_TIE_STORE.rows(businessId) as TieRow[];
  const has = (contactId: number, otherId: number, of: boolean) => all.some((r) => r.customerId === contactId && r.tiedContactId === otherId && r.ofCompany === of);
  let moved = 0;
  for (const r of all.filter((x) => x.customerId === dropId)) {
    if (r.tiedContactId === keepId || has(keepId, r.tiedContactId, r.ofCompany)) continue;
    const position = await nextPosition(TIE_ROWS, businessId, keepId);
    ok(await CONTACT_TIE_STORE.create(businessId, { customerId: keepId, position, tiedContactId: r.tiedContactId, ofCompany: r.ofCompany, ...(r.role ? { role: r.role } : {}), ...(r.roleKind ? { roleKind: r.roleKind } : {}) }, { op: "merge" }));
    all.push({ ...r, customerId: keepId });
    moved++;
  }
  for (const r of all.filter((x) => x.tiedContactId === dropId && x.customerId !== keepId && x.customerId !== dropId)) {
    if (has(r.customerId, keepId, r.ofCompany)) ok(await CONTACT_TIE_STORE.remove(businessId, r.id, { op: "merge" }));
    else ok(await CONTACT_TIE_STORE.update(businessId, r.id, { tiedContactId: keepId }, { op: "merge" }));
  }
  return moved;
}
