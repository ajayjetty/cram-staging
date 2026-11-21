/**
 * A TEXT TO A TENANT, IN THE OWNER'S OWN WORDS (New feature 7, Block 9): "text the tenant at
 * 2200 Alder unit 110 that the water is off Tuesday morning". The words are the owner's, the
 * building and the person are named by id or by the number the owner said, and the text is HELD
 * like every other send here: it goes only when approve_send is given its held #id. On an
 * account that cannot text yet, approve_send says so; nothing here claims it went.
 */
import { namedExactly } from "../../resolver";
import { backgroundWriteFailed } from "../../notRead";
import { contactOf } from "./repairTenant";
import { zoneOf } from "./zone";
import { randomUUID } from "node:crypto";
import { getCustomersByBusinessId, insertFeedItem } from "../../db";
import { contactsNotRead, contactsRead, logContactsNotRead } from "../../contactsRead";
import { agentTypeFor } from "../../../shared/workOwners";
import { listProperties } from "./deals";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { insertHeldTask } from "./heldSendStore";
import { digits10, propertyForWrite } from "./tenantOps";
import { tenanciesOf } from "./propertyWork";
import { sayUnit } from "./units";

type Biz = { id: number; name: string };
export type TextTenantArgs = { propertyId?: number | string; property?: string; unit?: string; contactId?: number | string; phone?: string; message?: string };

export async function execTextTenant(biz: Biz, args: TextTenantArgs = {}, said = ""): Promise<string> {
  const message = (args.message ?? "").trim();
  if (!message) return `What should the text say? Say it the way you want it sent.`;

  const properties = await listProperties(biz.id);
  if (!properties.length) return "There are no buildings on file yet, so there is no tenant to text. Add the building first.";
  const picked = propertyForWrite(properties as never, args.propertyId, String(args.property ?? ""));
  if ("ask" in picked) return picked.ask;
  const property = picked.found as { id: number; address: string };

  // Unreadable: not "there is no contact #N" or "no number on file" (the build lane's sweep, 10-10); nothing is drafted.
  let contacts: Array<{ id: number; name: string; phone?: string | null }>;
  try { contacts = await contactsRead<{ id: number; name: string; phone?: string | null }>(biz.id); } catch (e) {
    logContactsNotRead("text_tenant", biz.id, e);
    return `${contactsNotRead("who gets the text could not be found")} Nothing was drafted.`;
  }
  let to: { phone: string; name: string } | null = null;
  const saidPhone = (args.phone ?? "").trim();
  if (saidPhone) {
    if (digits10(saidPhone).length < 10) return `"${saidPhone}" is not a phone number (ten digits). Nothing was drafted.`;
    to = { phone: saidPhone, name: "the number you gave me" };
  } else if (args.contactId != null && String(args.contactId).trim()) {
    // parse-only: an id with its #
    const c = contacts.find((x) => x.id === Number(String(args.contactId).trim().replace(/^#/, "")));
    // parse-only: an id with its #
    if (!c) return `There is no contact #${String(args.contactId).replace(/^#/, "").trim()}. Nothing was drafted.`;
    if (!c.phone) return `${c.name} has no phone number on file. Nothing was drafted.`;
    to = { phone: c.phone, name: c.name };
  }
  if (!to) {
    // The tenants on file at the building (the unit said narrows them), shown with their ids.
    const tenants = ((await tenanciesOf(biz.id, property.id)) as Array<{ tenantName: string; unit: string | null; status: string; customerId: number | null }>)
      // Everyone on a lease there that is not over: a tenant about to move in can be texted too (Bug 175).
      .filter((t) => t.status !== "past" && (!args.unit || namedExactly([t], (x) => x.unit, String(args.unit)).length > 0));
    const rows = tenants.map((t) => {
      // The linked contact, else the one contact with the tenant's exact name (Bug 174): a tenant
      // from a rent roll import is linked to nobody, and was listed as having no number after he
      // had added it.
      const c = contactOf(t, contacts as never);
      return c ? `- #${c.id} ${c.name}${t.unit ? `, ${sayUnit(t.unit)}` : ""}${c.phone ? ` (${c.phone})` : ", no number on file"}` : `- ${t.tenantName}${t.unit ? `, ${sayUnit(t.unit)}` : ""}: no single contact with that exact name, so no number`;
    });
    return [`Who gets the text at ${property.address}${args.unit ? `, ${sayUnit(args.unit)}` : ""}? Nothing is drafted yet; name them by #, or say the number.`,
      ...(rows.length ? rows : ["No current tenant is on file there."])].join("\n");
  }

  const body = `Hi, this is ${biz.name}. ${message}`;
  const draft: HeldDraft = {
    id: randomUUID(), kind: "tenant_text",
    title: `Text to ${to.name} at ${property.address}${args.unit ? `, ${sayUnit(args.unit)}` : ""}`,
    description: `Text ${to.name} at ${property.address}: ${message}`,
    channel: "sms", to: to.phone, body,
    // His own sentence: never held by the day when he says the same thing twice (Bug 170).
    ownWords: true,
    recipients: [{ id: 0, name: to.name, email: "", phone: to.phone }],
    held: true,
  };
  const id = await insertHeldTask(biz.id, {
    title: draft.title,
    description: [`Property: ${property.address} (property #${property.id})`, `To: ${to.name} (${to.phone})`, "", heldDraftsBlock([draft], "Tenant text drafted", await zoneOf(biz.id))].join("\n"),
  }, [draft]).catch((e) => { console.error(`[text tenant] biz=${biz.id}: the held text was not saved: ${(e as Error)?.message}`); return null; });
  const task = id == null ? null : { id };
  if (!task) return "I could not hold that text just now. Nothing was sent.";
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `💬 Drafted a text to ${to.name} at ${property.address}: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: task.id },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return [`**To ${to.name}** (text ${to.phone}):`, `"${body}"`, "", `Nothing has been sent. It is held as #${task.id}. It waits for your yes, here in chat or under Waiting for you on Today.`].join("\n");
}
