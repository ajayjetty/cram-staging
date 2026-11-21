/**
 * HIS LOYALTY PROGRAM, REFERRALS AND THE FEEDBACK CUSTOMERS LEAVE: THREE CONTRACTS (step "every table has a definition",
 * 10-19). Horizontal: every business can reward regulars, count referrals and collect feedback.
 *
 *  - LOYALTY_PROGRAM (loyaltyPrograms): the punch card: its name, how many punches earn the reward, the reward, what a punch
 *    stands for, and whether it runs. Each customer's card is LOYALTY_CARD.
 *  - REFERRAL (referrals): one customer's referral: who referred (a contact), the code, who arrived and, once they are a
 *    contact of their own, which one; where it stands (landed, joined, rewarded) and its days.
 *  - FEEDBACK (feedback): what a customer left on his wall or privately: its rating, words, author, sentiment, where it came
 *    from, an audio or video when there is one, and how many found it helpful.
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (registry.ts DESCRIBED_ENTITIES); every
 * read and write still goes through loyalty.ts, the referral code and the wall's code until step 4 moves them onto it.
 */
import { feedback, loyaltyPrograms, referrals } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const PUNCH_FOR = ["visit", "purchase"] as const;

export const LOYALTY_PROGRAM = defineEntity({
  name: "loyalty_program",
  label: "loyalty program",
  owner: "horizontal",
  table: loyaltyPrograms,
  idColumn: loyaltyPrograms.id,
  tenantColumn: loyaltyPrograms.businessId,
  changeKind: "loyalty_program_facts",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "name", column: loyaltyPrograms.name, maxLength: 255, describe: "The program's name (\"Loyalty Rewards\")." }),
    threshold: fact.integer({ label: "punches for the reward", column: loyaltyPrograms.threshold, unit: "count", min: 1, describe: "How many punches earn the reward, e.g. 10." }),
    reward: fact.text({ label: "reward", column: loyaltyPrograms.reward, maxLength: 255, describe: "What they get, as he said it (\"a free item\")." }),
    earnLabel: fact.enum({ label: "a punch is a", column: loyaltyPrograms.earnLabel, vocabulary: PUNCH_FOR, describe: "What one punch stands for: visit or purchase." }),
    active: fact.boolean({ label: "running", column: loyaltyPrograms.active, describe: "Whether the program is running." }),
  },
  create: { required: ["name"] },
  update: {},
  display: { card: ["threshold", "reward", "active"] },
});

export const REFERRAL_STATUSES = ["landed", "joined", "rewarded"] as const;

export const REFERRAL = defineEntity({
  name: "referral",
  label: "referral",
  owner: "horizontal",
  table: referrals,
  idColumn: referrals.id,
  tenantColumn: referrals.businessId,
  changeKind: "referral_facts",
  labelField: "refereeName", identity: ["refereeName"],
  facts: {
    referrerCustomerId: fact.ref({ label: "referred by", column: referrals.referrerCustomerId, to: "contact", describe: "The customer who referred, by #id." }),
    code: fact.text({ label: "code", column: referrals.code, maxLength: 32, match: "whole", describe: "The referral code they shared." }),
    refereeName: fact.text({ label: "who came", column: referrals.refereeName, maxLength: 255, match: "whole", describe: "The name of the person who arrived, as given." }),
    refereeCustomerId: fact.ref({ label: "now a contact", column: referrals.refereeCustomerId, to: "contact", describe: "The contact they became, by #id." }),
    status: fact.enum({ label: "where it stands", column: referrals.status, vocabulary: REFERRAL_STATUSES, describe: "landed, joined or rewarded." }),
    joinedAt: fact.datetime({ label: "joined", column: referrals.joinedAt, describe: "When they became a contact, ISO with its offset." }),
    rewardedAt: fact.datetime({ label: "rewarded", column: referrals.rewardedAt, describe: "When the referrer was rewarded, ISO with its offset." }),
  },
  create: { required: ["referrerCustomerId", "code"] },
  update: {},
  display: { card: ["refereeName", "status", "joinedAt"] },
});

export const FEEDBACK_SENTIMENTS = ["positive", "neutral", "negative"] as const;
export const FEEDBACK_SOURCES = ["web", "sms", "email"] as const;
export const FEEDBACK_MEDIA = ["text", "audio", "video"] as const;

export const FEEDBACK = defineEntity({
  name: "feedback",
  label: "feedback",
  plural: "feedback",
  owner: "horizontal",
  table: feedback,
  idColumn: feedback.id,
  tenantColumn: feedback.businessId,
  changeKind: "feedback_facts",
  labelField: "authorName", identity: ["authorName"],
  facts: {
    rating: fact.integer({ label: "rating", column: feedback.rating, unit: "count", min: 1, max: 5, describe: "Stars from 1 to 5, when given." }),
    body: fact.words({ label: "what they said", column: feedback.body, maxLength: WHOLE, notFor: ["rating"], describe: "Their words." }),
    authorName: fact.text({ label: "from", column: feedback.authorName, maxLength: 120, match: "whole", describe: "Their name as given." }),
    sentiment: fact.enum({ label: "sentiment", column: feedback.sentiment, vocabulary: FEEDBACK_SENTIMENTS, describe: "positive, neutral or negative." }),
    isPublic: fact.boolean({ label: "on the wall", column: feedback.isPublic, describe: "Shown on his wall (true) or kept private to him (false)." }),
    source: fact.enum({ label: "came through", column: feedback.source, vocabulary: FEEDBACK_SOURCES, describe: "web, sms or email." }),
    mediaType: fact.enum({ label: "kind", column: feedback.mediaType, vocabulary: FEEDBACK_MEDIA, describe: "text, audio or video." }),
    mediaUrl: fact.text({ label: "recording", column: feedback.mediaUrl, maxLength: WHOLE, describe: "Where the audio or video is kept." }),
    helpfulCount: fact.integer({ label: "found helpful", column: feedback.helpfulCount, unit: "count", min: 0, describe: "How many found it helpful." }),
  },
  create: { required: ["body"] },
  update: {},
  display: { card: ["rating", "authorName", "body"] },
});
