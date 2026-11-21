/**
 * Non-opener resend, catalog row 65.
 *
 * WHAT IT DOES. For the campaign Claude names by its #id, finds the recipients who never opened
 * it, saves them as an audience ("Didn't open: <title>"), and drafts the same campaign again with
 * the subject line Claude passes, to that audience, a DRAFT, in the Marketer,
 * behind the same approval every campaign has. Nothing is sent by this step.
 *
 * WHAT WE ADOPTED. The standard resend pattern (Klaviyo, Mailchimp): same body, new subject,
 * only to non-openers, a few days later. Which campaign and the new subject are Claude's (step 6, 10-21).
 *
 * ⚠️ Opens are what the tracking recorded (`campaignSends.openedAt`); a recipient whose mail
 * client blocks tracking pixels counts as a non-opener, and the card says so.
 */
import { draftCampaign } from "../campaigns";
import { NOT_TRACKED, opensTracked } from "../emailTracking";
import { getCampaignSendsByBusinessId, getCampaignsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { saveAudience } from "../audiences";
import { addTurnCard } from "../_core/turnPayload";
import { couldNotRead, backgroundWriteFailed } from "../notRead";
import type { DiffCard } from "../../shared/cards";

export type ResendBiz = { id: number; name: string };
type Sent = { id: number; title: string; content: string; campaignType: string; status: string; sentAt?: Date | string | null };
type Send = { campaignId: number; customerId?: number | null; status: string; openedAt?: Date | string | null };

/**
 * Pure: the campaign Claude named by its #id and who of it did not open (step 6, the owner's order 10-21: never the newest
 * campaign by itself). Why not, when it cannot be resent. Exported for tests.
 */
export function resendOf(campaigns: Sent[], sends: Send[], campaignId: number): { campaign: Sent; nonOpeners: number[]; sent: number; opened: number } | { not: string } {
  const c = campaigns.find((x) => x.id === campaignId);
  if (!c) return { not: `There is no campaign #${campaignId}.` };
  if (c.campaignType !== "email" || c.status !== "sent") return { not: `"${c.title}" has not gone out as an email, so there is nobody who did not open it.` };
  const rows = sends.filter((s) => s.campaignId === c.id && s.status === "sent" && s.customerId != null);
  const opened = rows.filter((s) => !!s.openedAt).length;
  const nonOpeners = Array.from(new Set(rows.filter((s) => !s.openedAt).map((s) => s.customerId as number)));
  if (!nonOpeners.length) return { not: `Everyone "${c.title}" went to opened it${rows.length ? "" : " (no sends are on file for it)"}.` };
  return { campaign: c, nonOpeners, sent: rows.length, opened };
}

/** Pure: the card and the step result. Exported for tests. */
export function resendCard(pick: Exclude<ReturnType<typeof resendOf>, { not: string }>, newTitle: string): { card: DiffCard; result: string } {
  const { campaign, nonOpeners, sent, opened } = pick;
  const card: DiffCard = {
    kind: "diff",
    title: `"${campaign.title}" again, for the ${nonOpeners.length} who didn't open it`,
    changes: [
      { field: "Audience", before: `${sent} sent, ${opened} opened`, after: `${nonOpeners.length} who didn't open, saved as "Didn't open: ${campaign.title}"` },
      { field: "Subject", before: campaign.title, after: newTitle },
      { field: "Status", after: "draft in the Marketer, waiting for your yes, nothing sent" },
    ],
    links: [{ label: "Open in Marketer", link: "/marketer" }],
    actions: [],
    agent: "marketer",
  };
  const result = [
    `Drafted "${campaign.title}" again for the ${nonOpeners.length} of ${sent} who didn't open it, new subject, same message, waiting in the Marketer for your yes.`,
    ``,
    `• Sent ${sent}, opened ${opened}, didn't open ${nonOpeners.length} (opens are what the tracking saw, a blocked pixel reads as unopened)`,
    `• New subject: ${newTitle}`,
    `• Audience saved: "Didn't open: ${campaign.title}"`,
  ].join("\n");
  return { card, result };
}

export async function execResendToNonOpeners(biz: ResendBiz, userId: number, args: { campaignId?: unknown; subject?: unknown }): Promise<string> {
  // Nobody can be told apart as not having opened while opens do not reach us (Bug 370): every
  // send would read as unopened, and the "resend" would go to everyone.
  if (!opensTracked()) return `${NOT_TRACKED} So I cannot tell who did not open it, and nothing was drafted.`;
  // The campaign and the new subject are Claude's (step 6): never the newest campaign, never a subject written by rule.
  const campaignId = Number(String(args.campaignId ?? "").replace(/^#/, "").trim()); // parse-only: our own #id format
  const newTitle = typeof args.subject === "string" ? args.subject.trim() : "";
  if (!Number.isInteger(campaignId) || campaignId <= 0 || !newTitle) return "[For you, not the owner: nothing was drafted. Pass campaignId (the campaign that went out, by its #id) and subject (the new subject line, as he wants it or as you write it for him).]";
  // A failed read is not "nothing to resend" (G8): the whole answer says it could not read them.
  let campaigns: unknown[], sends: unknown[];
  try { [campaigns, sends] = await Promise.all([getCampaignsByBusinessId(biz.id), getCampaignSendsByBusinessId(biz.id)]); }
  catch { return couldNotRead("your campaigns and who opened them"); }
  const pick = resendOf(campaigns as unknown as Sent[], sends as unknown as Send[], campaignId);
  if ("not" in pick) return `${pick.not} Nothing was drafted.`;
  const segmentId = await saveAudience(biz.id, {
    name: `Didn't open: ${pick.campaign.title}`.slice(0, 120),
    criteria: { customerIds: pick.nonOpeners } as never,
  }).catch((e: unknown) => { console.error(`[resend] biz=${biz.id}: the non-openers audience could not be saved: ${(e as Error)?.message ?? e}`); return null; });
  // FAILS CLOSED (G8): without the saved audience the draft would go to EVERYONE, so nothing is drafted.
  if (!segmentId) return `I could not save the audience of the ${pick.nonOpeners.length} who did not open "${pick.campaign.title}" just now, so nothing was drafted. Ask again in a moment.`;
  await draftCampaign(biz.id, {
    name: newTitle.slice(0, 255),
    channel: "email",
    words: pick.campaign.content,
    segmentId,
    goal: `Resend of campaign #${pick.campaign.id} to non-openers`,
  });
  const { card, result } = resendCard(pick, newTitle);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "marketer",
      content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/marketer", cta: "Open in Marketer" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "resend_drafted", details: `"${pick.campaign.title}" → ${pick.nonOpeners.length} non-openers`,
  }).catch((e) => backgroundWriteFailed("the activity log line (resend_drafted)", e));
  return result;
}
