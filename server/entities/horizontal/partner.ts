/**
 * HIS PARTNERS, ONE CONTRACT (G3.15, 10-18). Horizontal: every business can co-market with another.
 *
 * A partnership: the other business's name, contact person, email, number, address and website when they are not on
 * Cram; where it stands (proposed, active when both agreed, declined); his note. The other business's #id, the invite,
 * the pitch drafted and when it was sent, each side's confirmation and read marks are the record's bookkeeping, moved by the
 * partnership's own doors (routers/coMarketing.ts).
 *
 * A partnership is kept on the row of the business that proposed it (businessId); the other side reads it as theirs. Every
 * write goes through PARTNER_STORE, by way of db.ts createPartnership and updatePartnership (its door), on the row's own
 * business. Nothing is deleted (rule 5): a declined one stays, marked declined.
 */
import { partnerships } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const PARTNER_STATUSES = ["proposed", "active", "declined"] as const;
const WHOLE = Number.MAX_SAFE_INTEGER;

export const PARTNER = defineEntity({
  name: "partner",
  label: "partner",
  owner: "horizontal",
  table: partnerships,
  idColumn: partnerships.id,
  tenantColumn: partnerships.businessId,
  changeKind: "partner_facts",
  labelField: "partnerName", identity: ["partnerName"],
  facts: {
    partnerName: fact.text({ label: "name", column: partnerships.partnerName, maxLength: 255, describe: "The other business's name." }),
    partnerContact: fact.text({ label: "contact person", column: partnerships.partnerContact, maxLength: 255, describe: "Their contact person." }),
    partnerEmail: fact.text({ label: "email", column: partnerships.partnerEmail, maxLength: 320, sensitive: true, describe: "Their email." }),
    partnerPhone: fact.text({ label: "number", column: partnerships.partnerPhone, maxLength: 32, sensitive: true, describe: "Their number." }),
    partnerAddress: fact.words({ label: "address", column: partnerships.partnerAddress, maxLength: WHOLE, notFor: [], describe: "Where customers go to them." }),
    partnerWebsite: fact.text({ label: "website", column: partnerships.partnerWebsite, maxLength: WHOLE, describe: "Their website." }),
    status: fact.enum({ label: "status", column: partnerships.status, vocabulary: PARTNER_STATUSES, describe: "proposed, active (both agreed) or declined." }),
    note: fact.words({ label: "note", column: partnerships.note, maxLength: WHOLE, notFor: [], describe: "His note on the partner." }),
    partnerBusinessId: fact.integer({ label: "partner's account", column: partnerships.partnerBusinessId, unit: "count", min: 1, describe: "The partner's own account, by its #id, when they are on Cram." }),
    inviteSentAt: fact.datetime({ label: "invited", column: partnerships.inviteSentAt, describe: "When the partner was invited to Cram." }),
    initiatedBy: fact.integer({ label: "proposed by", column: partnerships.initiatedBy, unit: "count", min: 1, describe: "The account that proposed it, by its #id." }),
    proposalMessage: fact.words({ label: "proposal", column: partnerships.proposalMessage, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "The pitch sent to the partner business." }),
    proposalSentAt: fact.datetime({ label: "proposal sent", column: partnerships.proposalSentAt, describe: "When the proposal was sent; none: still a draft." }),
    initiatorConfirmedAt: fact.datetime({ label: "confirmed by us", column: partnerships.initiatorConfirmedAt, describe: "When the proposing side confirmed." }),
    partnerConfirmedAt: fact.datetime({ label: "confirmed by them", column: partnerships.partnerConfirmedAt, describe: "When the partner confirmed." }),
    initiatorLastReadAt: fact.datetime({ label: "we read up to", column: partnerships.initiatorLastReadAt, describe: "How far the proposing side has read the thread." }),
    partnerLastReadAt: fact.datetime({ label: "they read up to", column: partnerships.partnerLastReadAt, describe: "How far the partner has read the thread." }),
    placeId: fact.text({ label: "Google place", column: partnerships.placeId, maxLength: 255, describe: "The partner's place on Google, by Google's id." }),
  },
  // Kept by the partnership's own doors (build-1031, the desk 10-30: keptByDoors): Claude reads each and never sets one.
  keptByDoors: Object.fromEntries(["partnerBusinessId", "inviteSentAt", "initiatedBy", "proposalMessage", "proposalSentAt", "initiatorConfirmedAt", "partnerConfirmedAt", "initiatorLastReadAt", "partnerLastReadAt", "placeId"].map((k) => [k, "kept by the partnership's own doors (coMarketing.ts, partners.ts), never passed"])),
  // The invite link's token (the desk 10-30): a credential, never a fact.
  secret: [partnerships.inviteToken],
  create: { required: [] },
  update: { forbidden: { status: "where a partnership stands moves by proposing, agreeing or declining it" } },
});

export const PARTNER_STORE = entityStore(PARTNER);
