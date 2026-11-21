/**
 * A CONTACT ADDED AT ANY DOOR IS OFFERED TO THE TRADE (Bug 289; the hook of Bug 280).
 *
 * A trade may tie a new contact to a record of its own that names the same party and has no
 * contact yet. The chat's add called the trade's hook; the Contacts screens' add and the two
 * imports did not, so such a record was left untied when its contact was added there. This is
 * the one place every door calls. It loads the trade
 * lazily (this file is imported by routers many tests mock around). A tie that fails must not undo a
 * contact that was added: it is logged by name and nothing is said to be tied. The names read for the
 * "did you mean" check is a guard on an add: a failure there throws, so nothing is added on a guess (G8, 10-17).
 */
import { backgroundWriteFailed } from "./notRead";
type Contact = { id: number; name: string };

/** One contact added: the trade's sentence about what it tied, or "". */
export async function tieNewContact(businessId: number, contact: Contact): Promise<string> {
  try {
    const { moduleForBusiness } = await import("./verticalModule");
    const { moduleById } = await import("./verticals/registry");
    const said = await moduleById(await moduleForBusiness(businessId))?.contactAdded?.(businessId, contact);
    return said ? ` ${said}` : "";
  } catch (e) {
    backgroundWriteFailed(`tying contact #${contact.id} to the trade's records (biz=${businessId})`, e);
    return "";
  }
}
