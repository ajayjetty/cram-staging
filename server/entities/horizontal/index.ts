/**
 * THE HORIZONTAL ENTITIES' STORES (G3.4, 10-17): one store per contract, made once. Every write of a contact goes through
 * CONTACT_STORE, by way of server/contacts.ts (the one door: its opt-out carry, its uniqueness, its tie to the trade).
 *
 * A contact's own changes that are not a change of facts are put back by their own rules (store.ts registerDomainUndo):
 * an add is undone by taking them off the list again (Bug 289), a removal by bringing them back, a bringing back by taking
 * them off again. A merge is not undone from chat: the records it moved have moved.
 */
import { entityStore, registerDomainUndo } from "../store";
import { CONTACT } from "./contact";

export { CONTACT } from "./contact";
export const CONTACT_STORE = entityStore(CONTACT);

registerDomainUndo(CONTACT.changeKind, ["add", "restore"], async (businessId, change) => {
  const { removeContact } = await import("../../contacts");
  const c = await CONTACT_STORE.get(businessId, change.recordId);
  if (!c) return { said: "That contact is not on file any more. Nothing was changed.", undone: false };
  if (c.facts.removedAt != null) return { said: `**${c.label}** is already off the list. Nothing was changed.`, undone: false };
  // The one removal (server/contacts.ts): taking back an add takes them off whatever they were put on since, as any removal does.
  const r = await removeContact(businessId, change.recordId, { anyway: true, said: "undo" });
  if (!r.ok) return { said: "That contact is not on file any more. Nothing was changed.", undone: false };
  return change.op === "add"
    ? { said: `Undone. **${c.label}** is off the list again: adding them is what I took back.`, undone: true }
    : { said: `Undone. **${c.label}** is off the list again.`, undone: true };
});

registerDomainUndo(CONTACT.changeKind, ["remove"], async (businessId, change) => {
  const { bringBack, backSay } = await import("../../removedContact");
  const { getBusinessById } = await import("../../db");
  const c = await CONTACT_STORE.get(businessId, change.recordId);
  if (!c) return { said: "That contact is not on file any more. Nothing was changed.", undone: false };
  if (c.facts.removedAt == null) return { said: `**${c.label}** is already on the list. Nothing was changed.`, undone: false };
  // His zone is read, never guessed: unread, nothing is brought back (it throws).
  const back = await bringBack(businessId, change.recordId, {}, ((await getBusinessById(businessId)) as { timezone?: string | null } | null)?.timezone);
  const note = backSay(back).trim();
  return { said: `Undone. **${c.label}** is back.${note ? ` ${note}` : ""}`, undone: true };
});

registerDomainUndo(CONTACT.changeKind, ["merge"], async () =>
  ({ said: "A merge is not taken back from chat: what it moved stays on the contact that was kept. Nothing was changed.", undone: false }));
