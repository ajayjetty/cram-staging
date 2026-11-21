/**
 * A MESSAGE HELD FOR HIS YES, ONE CONTRACT (entity contracts, G3.7, 10-17; the table is g10b's heldSends).
 *
 * One row per draft held for the owner's yes, keyed to the task it is shown on: its own id (what a yes names), the round
 * it was held in, its kind, channel and recipient, the deal and document it is for, the draft as written (what the yes
 * fires), each of its parts typed (step 6, 10-19: its words, subject, reply address, attachment, what it rests on, the
 * appointment it names; the people it is for are rows of HELD_SEND_RECIPIENT below; it was one JSON object) and where it
 * stands. Every write goes through HELD_SEND_STORE (verticals/realestate/heldSendStore.ts holds the
 * doors: hold, mark sent, supersede, withdraw, move on a merge), each with its line on the record of changes.
 *
 * THE APPROVAL RULE IS KEPT: a message is held when it is written; it leaves "held" only once, by a yes that went
 * (sent, with when), by a newer round (superseded) or because what it said is no longer true (withdrawn), each asked
 * under its row's lock (StoreCtx.onlyIf). Nothing else changes a held message, and none is deleted (rule 5).
 */
import { heldSendRecipients, heldSends } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";
import { recipientNow } from "../follows";
import { sql } from "drizzle-orm";

/** HeldDraft.kind, the kinds of message a trade holds (verticals/realestate/heldSend.ts). */
export const HELD_SEND_KINDS = ["dispatch_vendor", "tenant_ack", "rent_link", "document", "tenant_text", "prospect_message", "broker_check", "offer_reply", "appointment_message"] as const;
export const HELD_SEND_CHANNELS = ["sms", "email"] as const;
export const HELD_SEND_STATUSES = ["held", "sent", "superseded", "withdrawn"] as const;
export type HeldSendStatus = (typeof HELD_SEND_STATUSES)[number];

/** No length is put on a draft's words (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
/** Which message to an appointment it is. */
export const HELD_APPOINTMENT_WHICH = ["confirmation", "reminder"] as const;
/** The parts of the draft as written, by fact name: set when it is held, never changed after. */
export const HELD_DRAFT_FACTS = ["title", "description", "body", "subject", "replyTo", "attachmentUrl", "attachmentFilename", "attachedDealId", "attachedDocumentId",
  "shareDocumentId", "shareBy", "afterClose", "ownWords", "restsDealId", "restsStamp", "restsWinnerId", "takenVacancyId", "takenProspectId",
  "appointmentId", "appointmentStartsAt", "appointmentWhich"] as const;

export const HELD_SEND = defineEntity({
  name: "heldSend",
  label: "held message",
  owner: "horizontal",
  table: heldSends,
  unread: [heldSends.oldDraft],
  // RC1, the owner 10-23: no copies. While it waits for his yes, the address it goes to is its first recipient's as their contact holds
  // it now, by its #id (an email's email, a text's number); once it went, the address it went to.
  follows: {
    recipient: sql`case when ${heldSends.status} = 'held' then coalesce((select case when ${heldSends.channel} = 'email' then c."email" else c."phone" end
      from ${heldSendRecipients} r join "customers" c on c."id" = r."contactId" and c."businessId" = r."businessId"
      where r."heldSendId" = ${heldSends.id} order by r."position" limit 1), ${heldSends.recipient}) else ${heldSends.recipient} end`,
  },
  idColumn: heldSends.id,
  tenantColumn: heldSends.businessId,
  changeKind: "held_send",
  labelField: "recipient", identity: ["recipient"],
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { draftId: "a draft's own id", takenVacancyId: "a vacancy's own #id", takenProspectId: "a prospect's own #id", providerRef: "the provider's own id for the send" } },
  facts: {
    taskId: fact.ref({ label: "task", column: heldSends.taskId, to: "task", describe: "The task it is shown on, by its #id." }),
    draftId: fact.text({ label: "draft", column: heldSends.draftId, maxLength: 128, describe: "The draft's own id: a yes names it." }),
    round: fact.text({ label: "round", column: heldSends.round, maxLength: 64, describe: "The drafts held together in one round." }),
    kind: fact.enum({ label: "kind", column: heldSends.kind, vocabulary: HELD_SEND_KINDS, describe: "What kind of message it is." }),
    channel: fact.enum({ label: "channel", column: heldSends.channel, vocabulary: HELD_SEND_CHANNELS, describe: "sms or email." }),
    recipient: fact.text({ label: "to", column: heldSends.recipient, maxLength: 320, describe: "The number or address it goes to." }),
    dealId: fact.ref({ label: "deal", column: heldSends.dealId, to: "deal", describe: "The deal it was written for, by its #id." }),
    documentId: fact.ref({ label: "document", column: heldSends.documentId, to: "document", describe: "The document it carries, by its #id." }),
    title: fact.words({ label: "title", column: heldSends.title, maxLength: WHOLE, notFor: [], describe: "Its title on his list." }),
    description: fact.words({ label: "description", column: heldSends.description, maxLength: WHOLE, notFor: [], describe: "What it is, on his list." }),
    body: fact.words({ label: "words", column: heldSends.body, maxLength: WHOLE, notFor: [], describe: "The message's words, as drafted." }),
    subject: fact.words({ label: "subject", column: heldSends.subject, maxLength: WHOLE, notFor: [], describe: "An email's subject line." }),
    replyTo: fact.text({ label: "reply to", column: heldSends.replyTo, maxLength: 320, describe: "Where a reply lands: the business's own address." }),
    attachmentUrl: fact.text({ label: "attachment", column: heldSends.attachmentUrl, maxLength: WHOLE, describe: "The file sent with it, fetched at the moment of sending." }),
    attachmentFilename: fact.text({ label: "attachment's name", column: heldSends.attachmentFilename, maxLength: WHOLE, describe: "The file's name." }),
    attachedDealId: fact.ref({ label: "attachment's deal", column: heldSends.attachedDealId, to: "deal", describe: "The deal the attachment is, by #id." }),
    attachedDocumentId: fact.ref({ label: "attachment's document", column: heldSends.attachedDocumentId, to: "document", describe: "The document the attachment is, by #id." }),
    shareDocumentId: fact.ref({ label: "survey released", column: heldSends.shareDocumentId, to: "document", describe: "A survey only he can see, released by this send, by #id." }),
    shareBy: fact.integer({ label: "released by", column: heldSends.shareBy, unit: "count", describe: "The signed-in person the survey is released in the name of, by id." }),
    afterClose: fact.boolean({ label: "after close", column: heldSends.afterClose, describe: "Drafted after its record was closed, on purpose." }),
    ownWords: fact.boolean({ label: "your own words", column: heldSends.ownWords, describe: "The words are the owner's own." }),
    restsDealId: fact.ref({ label: "rests on deal", column: heldSends.restsDealId, to: "deal", describe: "The deal it was written from, read again at the yes." }),
    restsStamp: fact.text({ label: "how the deal stood", column: heldSends.restsStamp, maxLength: WHOLE, describe: "The mark of how that deal stood, compared whole at the yes." }),
    restsWinnerId: fact.ref({ label: "company that signed", column: heldSends.restsWinnerId, to: "contact", describe: "The company that signed, by #id." }),
    takenVacancyId: fact.integer({ label: "vacancy", column: heldSends.takenVacancyId, unit: "count", describe: "The vacancy a no-longer-available was written for, by id." }),
    takenProspectId: fact.integer({ label: "prospect", column: heldSends.takenProspectId, unit: "count", describe: "The prospect it was written for, by id." }),
    appointmentId: fact.ref({ label: "appointment", column: heldSends.appointmentId, to: "appointment", describe: "The appointment it was written for, by #id." }),
    appointmentStartsAt: fact.datetime({ label: "time it names", column: heldSends.appointmentStartsAt, describe: "The appointment's time the message names." }),
    appointmentWhich: fact.enum({ label: "which message", column: heldSends.appointmentWhich, vocabulary: HELD_APPOINTMENT_WHICH, describe: "confirmation or reminder." }),
    status: fact.enum({ label: "status", column: heldSends.status, vocabulary: HELD_SEND_STATUSES, describe: "held, sent, superseded or withdrawn." }),
    heldAt: fact.datetime({ label: "held", column: heldSends.heldAt, describe: "When it was held." }),
    sentAt: fact.datetime({ label: "sent", column: heldSends.sentAt, describe: "When a provider confirmed it." }),
    providerRef: fact.text({ label: "provider's id", column: heldSends.providerRef, maxLength: 255, describe: "The provider's own id for the send." }),
    deliveredAt: fact.datetime({ label: "delivered", column: heldSends.deliveredAt, describe: "When the provider said it was delivered." }),
    bouncedAt: fact.datetime({ label: "bounced", column: heldSends.bouncedAt, describe: "When the provider said it bounced." }),
    complainedAt: fact.datetime({ label: "marked as spam", column: heldSends.complainedAt, describe: "When the recipient marked it as spam, as the provider said." }),
  },
  create: {
    required: ["taskId", "draftId", "round", "kind", "channel", "recipient"],
    forbidden: {
      status: "a message is held when it is written; it leaves held only by a yes, a newer round or a withdrawal",
      sentAt: "a message is marked sent only when a provider confirmed it",
      providerRef: "the provider's id comes with the send",
      deliveredAt: "the provider's word, written by its webhook",
      bouncedAt: "the provider's word, written by its webhook",
      complainedAt: "the provider's word, written by its webhook",
    },
  },
  update: {
    forbidden: {
      taskId: "a held message moves to another task only when its task is merged",
      draftId: "a draft keeps its own id",
      round: "a draft stays in the round it was held in",
      kind: "a draft is the kind it was written as",
      channel: "a draft goes by the channel it was written for",
      recipient: "a draft goes to whom it was written for; another recipient is another draft",
      dealId: "a draft stays on the deal it was written for",
      documentId: "a draft carries the document it was written with",
      ...Object.fromEntries(HELD_DRAFT_FACTS.map((f) => [f, "what the yes fires is the draft as written"])),
      status: "a held message leaves held only by a yes, a newer round or a withdrawal",
      heldAt: "when it was held does not change",
      sentAt: "a message is marked sent only when a provider confirmed it",
      providerRef: "the provider's id comes with the send",
      deliveredAt: "the provider's word, written by its webhook",
      bouncedAt: "the provider's word, written by its webhook",
      complainedAt: "the provider's word, written by its webhook",
    },
  },
  search: { exclude: Object.fromEntries(HELD_DRAFT_FACTS.map((f) => [f, "the draft as written is read whole with its message, never searched"])) },
  rules: [
    (f, c) => (c.touched("status", "sentAt") && f.status === "sent" && !f.sentAt ? "a message marked sent needs when it went." : null),
  ],
});

export const HELD_SEND_STORE = entityStore(HELD_SEND as never);

/** ONE PERSON A HELD MESSAGE IS FOR (step 6, 10-19; table heldSendRecipients): written with it by heldSendDoors.ts holdDrafts. */
export const HELD_SEND_RECIPIENT = defineEntity({
  name: "held_send_recipient",
  label: "held message's recipient",
  owner: "horizontal",
  table: heldSendRecipients,
  // RC1, the owner 10-23: no copies. While the message waits for his yes, its recipient as their contact holds them now, by its #id;
  // once it went, as it went.
  follows: (() => {
    const open = sql`(select ${heldSends.status} from ${heldSends} where ${heldSends.id} = ${heldSendRecipients.heldSendId}) = 'held'`;
    return { name: recipientNow(heldSendRecipients.contactId, heldSendRecipients.businessId, "name", heldSendRecipients.name, open), email: recipientNow(heldSendRecipients.contactId, heldSendRecipients.businessId, "email", heldSendRecipients.email, open), phone: recipientNow(heldSendRecipients.contactId, heldSendRecipients.businessId, "phone", heldSendRecipients.phone, open) };
  })(),
  idColumn: heldSendRecipients.id,
  tenantColumn: heldSendRecipients.businessId,
  changeKind: "held_send_recipient",
  labelField: "name", identity: ["name"],
  parent: { fact: "heldSendId", to: () => HELD_SEND as unknown as EntityContract, read: "whole" },
  facts: {
    heldSendId: fact.ref({ label: "held message", column: heldSendRecipients.heldSendId, to: "heldSend", describe: "The held message, by #id." }),
    position: fact.integer({ label: "place", column: heldSendRecipients.position, unit: "count", min: 0, describe: "Its place among the message's recipients, from 0." }),
    contactId: fact.ref({ label: "contact", column: heldSendRecipients.contactId, to: "contact", describe: "The contact, by #id, when on file." }),
    name: fact.text({ label: "name", column: heldSendRecipients.name, maxLength: WHOLE, describe: "Their name as drafted." }),
    // Read through its contact while the message waits (follows above); once gone, as it went: a copy of the contact's email (Rule 5).
    email: { ...fact.text({ label: "email", column: heldSendRecipients.email, maxLength: WHOLE, describe: "Their email as drafted; empty for a text." }), copyOf: "contact.email" },
    phone: { ...fact.text({ label: "number", column: heldSendRecipients.phone, maxLength: WHOLE, describe: "Their number as drafted." }), copyOf: "contact.phone" },
  },
  create: { required: ["heldSendId", "position", "name"] },
  update: {},
});
