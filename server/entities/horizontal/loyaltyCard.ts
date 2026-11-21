/**
 * A CUSTOMER'S LOYALTY CARD, ONE CONTRACT (the horizontal record tools rebuilt, 10-18). Horizontal: a punch-card scheme any
 * business that keeps one runs (capabilities.ts supportsLoyalty).
 *
 * One card per customer of the scheme: whose it is (a contact, by #id), the punches toward the next reward, how many rewards
 * were earned and how many used, and when they last came and last earned one. The scheme itself (how many punches, what the
 * reward is, what a punch stands for) is the business's loyaltyPrograms row. A card moves only by a visit punched or a
 * reward redeemed, each through LOYALTY_CARD_STORE (loyaltyOps.ts is its door from chat): one line on the record of changes.
 */
import { loyaltyMembers } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const MOVED = "moved only by a visit punched or a reward redeemed";

export const LOYALTY_CARD = defineEntity({
  name: "loyalty_card",
  label: "loyalty card",
  owner: "horizontal",
  table: loyaltyMembers,
  idColumn: loyaltyMembers.id,
  tenantColumn: loyaltyMembers.businessId,
  changeKind: "loyalty_card",
  labelField: "customerId", identity: [],
  // Kept on file and read by nothing (BUILD-1031 rule 1B): when the card was made, set by the database; no reader takes it.
  unread: [loyaltyMembers.joinedAt],
  facts: {
    customerId: fact.ref({ label: "customer", column: loyaltyMembers.customerId, to: "contact", describe: "Whose card it is: the contact's #id." }),
    punches: fact.integer({ label: "punches", column: loyaltyMembers.punches, unit: "count", min: 0, describe: "Punches toward the next reward." }),
    rewardsEarned: fact.integer({ label: "rewards earned", column: loyaltyMembers.rewardsEarned, unit: "count", min: 0, describe: "Rewards earned so far." }),
    rewardsRedeemed: fact.integer({ label: "rewards used", column: loyaltyMembers.rewardsRedeemed, unit: "count", min: 0, describe: "Rewards used so far." }),
    lastVisitAt: fact.datetime({ label: "last punched", column: loyaltyMembers.lastVisitAt, describe: "When a visit was last punched." }),
    lastEarnedAt: fact.datetime({ label: "last earned", column: loyaltyMembers.lastEarnedAt, describe: "When a reward was last earned." }),
  },
  create: {
    required: ["customerId"],
    forbidden: { punches: MOVED, rewardsEarned: MOVED, rewardsRedeemed: MOVED, lastVisitAt: MOVED, lastEarnedAt: MOVED },
  },
  update: {
    forbidden: { customerId: "a card stays its customer's", punches: MOVED, rewardsEarned: MOVED, rewardsRedeemed: MOVED, lastVisitAt: MOVED, lastEarnedAt: MOVED },
  },
});

export const LOYALTY_CARD_STORE = entityStore(LOYALTY_CARD);
