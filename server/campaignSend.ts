/**
 * A CAMPAIGN'S SEND (entity contracts, G3.7, 10-17; the owner's rule 6: nothing goes out without his yes).
 *
 * Every send of a campaign, from every screen and every tool, is this function: the Marketer's Send, a send he asked for
 * in chat, a send he scheduled, a held step he said yes to (a joint offer, an event's message), and a follow-up he sent
 * from a preview. It refuses a campaign he took away (withdrawn), and one whose channel is not the send's, then hands the
 * message to the one door every message to his contacts goes out by (sendDoor.ts: his yes, the opt-outs read through the
 * contact's store, one text at a time, the provider). What the send did is written on the campaign through its store,
 * typed and in one change: when it went, how many it went to, how many failed, how many were left out, and the contacts
 * it went to. A send that could not be marked is said.
 *
 * Shared code: it names no trade. Nothing here reads his words.
 */
import { getBusinessById, insertCampaignSend } from "./db";
import { backgroundWriteFailed } from "./notRead";
import { approvalRefused, sendToContacts, type Composed, type DoorResult, type Recipient, type SendApproval, type SendingBiz } from "./sendDoor";
import { CAMPAIGN_STORE, type CampaignChannel } from "./entities/horizontal/campaign";
import { campaignOf, draftCampaign } from "./campaigns";
import { changeKeyFor, inChangeSet, RefusedWrite } from "./entities/store";
import { campaignRecipients, type Campaign } from "../drizzle/schema";
import { writeChildList, type ChildTable } from "./entities/childRows";

/** The contacts a campaign went to, rows of their own (step 6). */
const RECIPIENT_ROWS: ChildTable = { table: campaignRecipients, parent: campaignRecipients.campaignId, business: campaignRecipients.businessId, position: campaignRecipients.position, removedAt: campaignRecipients.removedAt };

export type { SendApproval, Recipient, Composed } from "./sendDoor";

export type SendResult = DoorResult & {
  /** The campaign's #id (made after the send when the send was asked with `make`). */
  campaignId: number | null;
  /** It went but could not be marked sent: said, so it is never sent twice. */
  notMarked?: boolean;
};

const none = (campaignId: number | null, refused?: string): SendResult => ({ ...(refused ? { refused } : {}), sent: 0, failed: 0, leftOut: 0, tries: [], campaignId });

/**
 * SEND A CAMPAIGN. `campaign`: one on file by its #id, or `make`: the campaign to put on file with what the send did (a
 * follow-up sent from a preview), made only when something was tried that had not gone before. `approval`: his yes.
 * `to`: who it goes to, already picked by the caller; the opted-out are taken out by the one door (sendDoor.ts).
 */
export async function sendCampaign(biz: SendingBiz, opts: {
  campaign: { id: number } | { make: { name: string; channel: Exclude<CampaignChannel, "social">; words: string; goal?: string | null } };
  approval: SendApproval;
  channel: Exclude<CampaignChannel, "social">;
  to: Recipient[];
  compose?: Composed;
  /** A text's occasion, for the provider's duplicate check (twilio.ts sendSms). */
  occasion?: string;
  /** Whether a send that reached nobody leaves his yes on the campaign (approved, to send again): the Marketer's Send. */
  keepYesWhenNothingWent?: boolean;
}): Promise<SendResult> {
  const why = approvalRefused(opts.approval);
  if (why) return none("id" in opts.campaign ? opts.campaign.id : null, why);
  let campaign: Campaign | undefined;
  let words: string;
  if ("id" in opts.campaign) {
    campaign = await campaignOf(biz.id, opts.campaign.id);
    if (!campaign) return none(opts.campaign.id, "That campaign is not on file. Nothing was sent.");
    if (campaign.campaignType !== opts.channel) return none(campaign.id, `"${campaign.title}" is ${campaign.campaignType === "sms" ? "a text" : campaign.campaignType === "email" ? "an email" : "a social post"}, so it is not sent this way. Nothing was sent.`);
    words = campaign.content ?? "";
  } else {
    if (opts.campaign.make.channel !== opts.channel) return none(null, "Nothing was sent: the message and the way it goes do not match.");
    words = opts.campaign.make.words;
  }
  if (!opts.compose && !words.trim()) return none(campaign?.id ?? null, `${campaign ? `"${campaign.title}"` : "It"} has no words yet. Nothing was sent.`);

  // The campaign's own words, personalised for each person, unless the caller has them typed.
  const { extractSubject, personalizeEmail } = await import("./sendgrid");
  const compose: Composed = opts.compose
    ? { ...opts.compose, subject: opts.compose.subject ?? extractSubject(words, biz.name) }
    : { subject: extractSubject(words, biz.name), text: (r) => (opts.channel === "email" ? personalizeEmail(words, r.name) : words) };

  // THE ONE DOOR: his yes, the opt-outs (through the contact's store), one text at a time, then the provider.
  const r = await sendToContacts(biz, { approval: opts.approval, channel: opts.channel, to: opts.to, compose, occasion: opts.occasion });
  if (r.refused) return { ...r, campaignId: campaign?.id ?? null };
  if (r.notConfigured) {
    // Nothing was tried. His yes is kept (approved, to send again) where the caller keeps it, and a campaign asked with
    // `make` is put on file with it, so what he pressed is not lost.
    let id = campaign?.id ?? null;
    try {
      if (!campaign && "make" in opts.campaign) {
        const make = opts.campaign.make;
        id = await inChangeSet(biz.id, changeKeyFor(null), async () => { const made = await draftCampaign(biz.id, make); await markYes(biz.id, made); return made; });
      } else if (campaign && opts.keepYesWhenNothingWent) await markYes(biz.id, campaign.id);
    } catch (e) { backgroundWriteFailed("his yes on the campaign", e); }
    return { ...r, campaignId: id };
  }
  const { sent, failed, leftOut, tries } = r;
  const wentTo = tries.filter((t) => t.success && t.contactId != null).map((t) => t.contactId as number);

  // WHAT THE SEND DID, ON THE CAMPAIGN (made now, when the send was asked with `make`), in one change.
  let campaignId = campaign?.id ?? null;
  let notMarked = false;
  const everyOneWentBefore = tries.length > 0 && tries.every((t) => t.skipped && t.already);
  try {
    await inChangeSet(biz.id, changeKeyFor(null), async () => {
      if (!campaign && !everyOneWentBefore && "make" in opts.campaign) {
        campaignId = await draftCampaign(biz.id, opts.campaign.make);
      }
      if (campaignId == null) return;
      if (sent > 0) {
        const w = await CAMPAIGN_STORE.update(biz.id, campaignId, {
          status: "sent", sentAt: new Date().toISOString(), sentCount: sent, failedCount: failed, leftOutCount: leftOut,
          ...(opts.approval.by === "pressed" ? { approvedAt: new Date().toISOString() } : {}),
        }, { op: "send", domain: true });
        if (!w.ok) throw new RefusedWrite(w.refused);
        // The contacts it went to, rows of their own (campaignRecipients, step 6), in the same change.
        await writeChildList(RECIPIENT_ROWS, biz.id, campaignId, wentTo.map((customerId) => ({ customerId })));
      } else if (opts.keepYesWhenNothingWent || "make" in opts.campaign) await markYes(biz.id, campaignId);
    });
  } catch (e) {
    notMarked = true;
    console.error(`[campaign send] biz=${biz.id} campaign #${campaignId ?? "new"}: ${sent} went but it could not be marked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  }

  // Each email's own row, so opens and clicks have something to attach to (best-effort, as it always was).
  if (opts.channel === "email" && campaignId != null) {
    for (const t of tries) {
      if (t.skipped) continue;
      await insertCampaignSend({
        businessId: biz.id, campaignId, customerId: t.contactId, email: t.to,
        messageId: t.messageId ?? null, status: t.success ? "sent" : "failed", error: t.success ? null : (t.error ?? null),
      }).catch((e) => backgroundWriteFailed("a recipient's send record (for opens and clicks)", e));
    }
  }
  return { sent, failed, leftOut, tries, campaignId, ...(notMarked ? { notMarked } : {}) };
}

/** His yes on the campaign, when nothing went (it stays approved, to send again). */
async function markYes(businessId: number, id: number): Promise<void> {
  const w = await CAMPAIGN_STORE.update(businessId, id, { status: "approved", approvedAt: new Date().toISOString() }, {
    op: "approve", domain: true, onlyIf: (c) => (c.facts.status === "sent" || c.facts.status === "withdrawn" ? `**${c.label}** is ${c.facts.status}.` : null),
  });
  if (!w.ok && !w.unmet) throw new RefusedWrite(w.refused);
}

/**
 * WHO A LIST OF ADDRESSES OR NUMBERS IS (a scheduled send's chosen recipients, a joint offer's): his contacts on the list
 * who take that channel, read through the contact's store (G3.4), narrowed to the list when one is given (none: every one
 * of them). Read strictly: a failed read throws.
 */
export async function contactRecipients(businessId: number, channel: "email" | "sms", only?: string[]): Promise<Recipient[]> {
  const { CONTACT_STORE } = await import("./entities/horizontal");
  const found = await CONTACT_STORE.find(businessId, channel === "email" ? { optInEmail: true } : {});
  if (!Array.isArray(found)) throw new Error(found.refused);
  // Those on his list: one taken off it (or merged into another) is off it here too.
  const onList = found.filter((c) => c.facts.removedAt == null && c.facts.mergedIntoId == null);
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (channel === "email") {
    let list = onList.filter((c) => text(c.facts.email));
    if (only && only.length) {
      const allow = new Set(only.map((e) => e.trim().toLowerCase()));
      list = list.filter((c) => allow.has(text(c.facts.email).toLowerCase()));
    }
    return list.map((c) => ({ to: text(c.facts.email), name: text(c.facts.name) || null, contactId: c.id }));
  }
  if (only && only.length) {
    const byPhone = new Map(onList.filter((c) => text(c.facts.phone)).map((c) => [text(c.facts.phone), c] as const));
    return Array.from(new Set(only.map((p) => p.trim()).filter(Boolean))).map((p) => ({ to: p, name: text(byPhone.get(p)?.facts.name) || null, contactId: byPhone.get(p)?.id ?? null }));
  }
  return onList.filter((c) => text(c.facts.phone) && c.facts.optInSms === true).map((c) => ({ to: text(c.facts.phone), name: text(c.facts.name) || null, contactId: c.id }));
}

