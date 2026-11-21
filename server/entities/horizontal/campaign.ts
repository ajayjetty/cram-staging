/**
 * A CAMPAIGN, ONE CONTRACT (entity contracts, G3.7, 10-17).
 *
 * An email, a text or a social post written for his customers: its name on his lists, its channel, where it stands, when
 * it is to go, who it was written for (a saved audience), its words as written (an email's subject line first, as the
 * copywriter writes it), the goal he asked for, and what the send did, typed: when he said yes, when it went, how many it
 * went to, how many failed, how many were left out because they had opted out. The contacts it went to are rows of their
 * own (step 6, 10-19: CAMPAIGN_RECIPIENT below, table campaignRecipients), written by the send door.
 *
 * Every write goes through CAMPAIGN_STORE (campaigns.ts holds the domain doors: draft, edit, schedule, pause, reject,
 * withdraw); what a send did is written only by the one send door (campaignSend.ts), which asks for his yes and checks
 * every recipient against the opt-outs before anything goes. Nothing is deleted (rule 5): a campaign he takes away is
 * marked withdrawn and every list leaves it out.
 */
import { z } from "zod";
import { campaignRecipients, campaigns } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const CAMPAIGN_CHANNELS = ["email", "sms", "social"] as const;
export const CAMPAIGN_STATUSES = ["draft", "approved", "rejected", "sent", "scheduled", "withdrawn"] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];

/** No length is set on his words or a goal (rule 1: nothing cuts what he wrote); the column is text. */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const CAMPAIGN = defineEntity({
  name: "campaign",
  label: "campaign",
  owner: "horizontal",
  table: campaigns,
  // Kept on file and read by nothing (BUILD-1031 rule 1B, declared): oldSentToContactIds.
  unread: [campaigns.oldSentToContactIds],
  idColumn: campaigns.id,
  tenantColumn: campaigns.businessId,
  changeKind: "campaign_facts",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "name", column: campaigns.title, maxLength: 512, describe: "The campaign's name on his lists." }),
    campaignType: fact.enum({ label: "channel", column: campaigns.campaignType, vocabulary: CAMPAIGN_CHANNELS, describe: "email, sms (a text) or social (a post)." }),
    status: fact.enum({ label: "status", column: campaigns.status, vocabulary: CAMPAIGN_STATUSES, describe: "draft, scheduled, approved (his yes, not gone yet), sent, rejected or withdrawn." }),
    scheduledFor: fact.datetime({ label: "send time", short: "goes", column: campaigns.scheduledFor, describe: "When it is to go, ISO with its offset." }),
    segmentId: fact.ref({ label: "audience", column: campaigns.segmentId, to: "segment", describe: "The saved audience it was written for, by its #id; none: his whole list." }),
    words: fact.words({ label: "words", column: campaigns.content, maxLength: WHOLE, notFor: ["scheduledFor", "campaignType", "segmentId"], describe: "The campaign's words as written; an email's subject line first." }),
    goal: fact.words({ label: "goal", column: campaigns.goal, maxLength: WHOLE, notFor: ["scheduledFor", "campaignType"], describe: "What it is about, as its title should read (used as written), e.g. Open decks night." }),
    approvedAt: fact.datetime({ label: "approved", column: campaigns.approvedAt, describe: "When he said yes to send it." }),
    sentAt: fact.datetime({ label: "sent", column: campaigns.sentAt, describe: "When it went." }),
    sentCount: fact.integer({ label: "sent to", short: "sent", column: campaigns.sentCount, unit: "count", min: 0, describe: "How many it went to." }),
    failedCount: fact.integer({ label: "failed", column: campaigns.failedCount, unit: "count", min: 0, describe: "How many the provider could not send to." }),
    leftOutCount: fact.integer({ label: "left out, opted out", column: campaigns.leftOutCount, unit: "count", min: 0, describe: "How many were left out because they had opted out." }),
  },
  create: {
    required: ["name", "campaignType"],
    forbidden: {
      approvedAt: "his yes is written by the send door when he gives it",
      sentAt: "the send door writes when it went",
      sentCount: "the send door writes how many it went to",
      failedCount: "the send door writes how many failed",
      leftOutCount: "the send door writes how many were left out",
    },
  },
  update: {
    forbidden: {
      campaignType: "a campaign keeps the channel it was written for; another channel is another campaign",
      status: "a campaign's status moves by its own doors: schedule, pause, reject, withdraw and the send",
      scheduledFor: "a send time is set by scheduling it and taken off by pausing it",
      approvedAt: "his yes is written by the send door",
      sentAt: "the send door writes when it went",
      sentCount: "the send door writes how many it went to",
      failedCount: "the send door writes how many failed",
      leftOutCount: "the send door writes how many were left out",
    },
  },
  rules: [
    // A campaign is made as a draft or scheduled; it is approved, sent, rejected or withdrawn by its own doors after.
    (f, c) => (c.op === "create" && f.status != null && f.status !== "draft" && f.status !== "scheduled" ? "a new campaign is a draft or scheduled." : null),
    (f, c) => (c.touched("status", "scheduledFor") && f.status === "scheduled" && !f.scheduledFor ? "a scheduled campaign needs its send time." : null),
  ],
});

export const CAMPAIGN_STORE = entityStore(CAMPAIGN as never);

/** ONE CONTACT A CAMPAIGN WENT TO (step 6, 10-19; table campaignRecipients): written only by the send door (campaignSend.ts). */
export const CAMPAIGN_RECIPIENT = defineEntity({
  name: "campaign_recipient",
  label: "recipient",
  owner: "horizontal",
  table: campaignRecipients,
  idColumn: campaignRecipients.id,
  tenantColumn: campaignRecipients.businessId,
  changeKind: "campaign_recipient",
  labelField: "position", identity: [],
  parent: { fact: "campaignId", to: () => CAMPAIGN as unknown as EntityContract, read: "whole" },
  facts: {
    campaignId: fact.ref({ label: "campaign", column: campaignRecipients.campaignId, to: "campaign", describe: "The campaign, by #id." }),
    position: fact.integer({ label: "place", column: campaignRecipients.position, unit: "count", min: 0, describe: "Its place in the order it went, from 0." }),
    customerId: fact.ref({ label: "contact", column: campaignRecipients.customerId, to: "contact", describe: "The contact it went to, by #id." }),
  },
  create: { required: ["campaignId", "position", "customerId"] },
  update: {},
  removable: { column: campaignRecipients.removedAt, why: "a campaign sent again replaces who it went to; the old rows are marked, never deleted (rule 5)" },
});
