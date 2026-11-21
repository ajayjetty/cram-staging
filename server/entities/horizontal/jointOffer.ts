/**
 * A JOINT OFFER WITH A PARTNER, ONE CONTRACT (G3.15, 10-18). Horizontal: every business can co-market.
 *
 * His half of a joint campaign: its title, the joint offer, the message both send, what kind it is (a cross offer, a poster,
 * an event), the launch both promote at, the partnership it is with (by #id) and the partner's name when they are not on
 * Cram, and where it stands (draft,
 * active, archived). The links it carries (the partner's business, the pair it belongs to, the campaign, offer and page it
 * became, its poster) are the record's bookkeeping.
 *
 * Every write goes through JOINT_OFFER_STORE (db.ts createCoMarketingCampaign, updateCoMarketingCampaign,
 * deleteCoMarketingCampaign are its door). Nothing is deleted (rule 5): one taken off is marked removed.
 */
import { coMarketingCampaigns } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const JOINT_OFFER_TYPES = ["cross_offer", "poster", "event"] as const;
export const JOINT_OFFER_STATUSES = ["draft", "active", "archived"] as const;
const WHOLE = Number.MAX_SAFE_INTEGER;

export const JOINT_OFFER = defineEntity({
  name: "joint_offer",
  label: "joint offer",
  owner: "horizontal",
  table: coMarketingCampaigns,
  idColumn: coMarketingCampaigns.id,
  tenantColumn: coMarketingCampaigns.businessId,
  changeKind: "joint_offer_facts",
  labelField: "title", identity: ["title"],
  facts: {
    title: fact.text({ label: "title", column: coMarketingCampaigns.title, maxLength: 255, describe: "The joint campaign's title." }),
    offer: fact.words({ label: "offer", column: coMarketingCampaigns.offer, maxLength: WHOLE, notFor: ["launchAt"], describe: "The joint offer, in his words." }),
    sharedMessage: fact.words({ label: "message", column: coMarketingCampaigns.sharedMessage, maxLength: WHOLE, notFor: ["launchAt"], describe: "The message both send to their lists." }),
    type: fact.enum({ label: "kind", column: coMarketingCampaigns.type, vocabulary: JOINT_OFFER_TYPES, describe: "cross_offer, poster or event." }),
    launchAt: fact.datetime({ label: "launch", column: coMarketingCampaigns.launchAt, describe: "When both promote at once, ISO with its offset." }),
    partnerName: fact.text({ label: "partner", column: coMarketingCampaigns.partnerName, maxLength: 255, describe: "The partner's name, when they are not on Cram." }),
    partnershipId: fact.ref({ label: "partnership", column: coMarketingCampaigns.partnershipId, to: "partner", describe: "The partnership it is with, by #id." }),
    status: fact.enum({ label: "status", column: coMarketingCampaigns.status, vocabulary: JOINT_OFFER_STATUSES, describe: "draft, active or archived." }),
    // Kept by the joint offer's own doors (build-1031, the desk 10-30: keptByDoors): Claude reads them and never sets one.
    partnerBusinessId: fact.integer({ label: "partner's account", column: coMarketingCampaigns.partnerBusinessId, unit: "count", min: 1, describe: "The partner's own account, by its #id, when they are on Cram." }),
    pairKey: fact.text({ label: "pair", column: coMarketingCampaigns.pairKey, maxLength: 40, describe: "Ties the two partners' halves of one joint campaign." }),
    sentCampaignId: fact.integer({ label: "campaign", column: coMarketingCampaigns.sentCampaignId, unit: "count", min: 1, describe: "The campaign it was approved into, by its #id." }),
    offerId: fact.integer({ label: "offer", column: coMarketingCampaigns.offerId, unit: "count", min: 1, describe: "The live offer it became on approval, by its #id." }),
    micrositeId: fact.integer({ label: "landing page", column: coMarketingCampaigns.micrositeId, unit: "count", min: 1, describe: "Its co-branded landing page, by its #id." }),
  },
  keptByDoors: Object.fromEntries(["partnerBusinessId", "pairKey", "sentCampaignId", "offerId", "micrositeId"].map((k) => [k, "kept by the joint offer's own doors (db.ts, coMarketing.ts), never passed"])),
  create: { required: ["title"] },
  update: {},
  removable: { column: coMarketingCampaigns.removedAt, why: "a joint offer taken off leaves every list; nothing is deleted (rule 5)" },
  // Kept and read by nothing (build-1031 Rule 1D): the poster picture column, which no code writes or reads.
  unread: [coMarketingCampaigns.posterImageUrl],
});

export const JOINT_OFFER_STORE = entityStore(JOINT_OFFER);
