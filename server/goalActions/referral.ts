/**
 * `create_referral_program`, catalog row 108. Owner-input: the give/get terms are a promise
 * to real customers, so with none stated this asks instead of inventing a discount.
 *
 * What one run does, once the terms exist:
 *   1. Stores the terms on the business (`businesses.referralGive`, `referralGet`, `referralStartedAt`; 0045).
 *   2. Gives every contact who can be reached their own code (`customers.referralCode`) -
 *      once; an existing code is never regenerated, because a code already shared has to
 *      keep working.
 *   3. Reads the graph so far (`referrals`) and shows the funnel: landed, joined, and what
 *      the owner still OWES. That last number is the one a program lives or dies on.
 *
 * ⚠️ Nothing is rewarded automatically. A reward is the owner's to apply, so this names who
 * is owed one and stops there.
 */
import { and, eq } from "drizzle-orm";
import { getCustomersByBusinessId, getDb, insertActivityLog, insertFeedItem, updateBusiness } from "../db";
import { referrals } from "../../drizzle/schema";
import { writeContact } from "../contacts";
import { addTurnCard } from "../_core/turnPayload";
import { ENV } from "../_core/env";
import { makeReferralCode, programSentence, referralStats, type ReferralRow } from "../referrals";
import type { ReadoutCard } from "../../shared/cards";
import { forClaude } from "../whichOne";
import { notReadWords, backgroundWriteFailed } from "../notRead";

export type ReferralBiz = { id: number; name: string; referralGive?: string | null; referralGet?: string | null; referralStartedAt?: Date | string | null };

/** Pure: the readout. Exported for tests. */
export function referralCard(input: {
  bizName: string;
  sentence: string;
  stats: ReturnType<typeof referralStats>;
  coded: number;
  shareUrl: string;
}): { card: ReadoutCard; result: string } {
  const { stats } = input;
  const card: ReadoutCard = {
    kind: "readout",
    title: `Referral program is live: ${input.sentence}`,
    tiles: [
      { value: String(stats.thisMonth), label: "Referrals this month", sub: stats.thisMonth ? "people who arrived with a code" : "none yet", tone: stats.thisMonth > 0 ? "good" : "plain" },
      { value: String(stats.joined), label: "Became customers", sub: `${stats.landed} still just looking`, tone: stats.joined > 0 ? "good" : "plain" },
      { value: String(stats.owed), label: "Rewards you owe", sub: stats.owed ? "joined but not yet rewarded" : "all settled", tone: stats.owed > 0 ? "warn" : "good" },
      { value: String(input.coded), label: "Customers with a code", sub: "each one personal to them", tone: "plain" },
    ],
    line: stats.topReferrers.length
      ? `${stats.topReferrers[0].name} has sent you the most: ${stats.topReferrers[0].joined} ${stats.topReferrers[0].joined === 1 ? "person" : "people"}. Rewards are yours to hand over; nothing is applied automatically.`
      : `Nobody has used a code yet. The sentence above is the whole program. It spreads when your regulars can repeat it, so it is worth saying at the counter.`,
    actions: [
      { label: "Tell my customers about it", prompt: `Draft an email telling my customers about the referral program: ${input.sentence}` },
      ...(stats.owed ? [{ label: `Show me the ${stats.owed} rewards I owe`, prompt: "Who has referred someone and not been rewarded yet?" }] : []),
    ],
    agent: "co_marketing",
  };
  const result = [
    card.title,
    `${stats.thisMonth} referral${stats.thisMonth === 1 ? "" : "s"} this month · ${stats.joined} became customers · ${stats.owed} reward${stats.owed === 1 ? "" : "s"} owed.`,
    `${input.coded} of your customers now have their own code. Anyone arriving on ${input.shareUrl} with one is recorded against them.`,
    card.line ?? "",
  ].filter(Boolean).join("\n");
  return { card, result };
}

export async function execCreateReferralProgram(
  biz: ReferralBiz,
  userId: number,
  args: { give?: string; get?: string },
): Promise<string> {
  const give = (args?.give ?? "").trim() || (biz.referralGive ?? "").trim();
  const get = (args?.get ?? "").trim() || (biz.referralGet ?? "").trim();
  const sentence = programSentence({ give, get }, biz.name);
  if (!sentence) {
    // The terms are a promise to real customers. Ask; never guess.
    return [
      `I can set the referral program up, but the terms have to be yours, a discount I invented would be a promise you never made.`,
      ``,
      `Nothing was set up.`,
      ``,
      forClaude("create_referral_program takes give (what the friend gets) and get (what the person who sent them gets), both in his words."),
    ].join("\n");
  }

  const db = await getDb();
  if (!db) return "I can't reach the database right now, so the program isn't saved.";
  await updateBusiness(biz.id, { referralGive: give, referralGet: get, referralStartedAt: biz.referralStartedAt ? new Date(biz.referralStartedAt) : new Date() });

  // Give codes to everyone reachable who has none. An EXISTING code is never regenerated -
  // it may already be written on a card in someone's wallet.
  // A failed read of his contacts is not "nobody to give a code to" (G8): the program is saved, no code is given, and that is said.
  let all: Array<{ id: number; name: string; email?: string | null; phone?: string | null; referralCode?: string | null }>;
  try { all = (await getCustomersByBusinessId(biz.id)) as typeof all; }
  catch {
    return `The referral program is saved. ${sentence ?? ""} I could not read your contacts just now, so no referral codes were given out. Ask again in a moment and I will give them out.\n\n${forClaude(notReadWords(["his contacts"]))}`;
  }
  const taken = new Set(all.map((c) => (c.referralCode ?? "").trim()).filter(Boolean));
  let issued = 0;
  for (const c of all) {
    if ((c.referralCode ?? "").trim()) continue;
    if (!c.email && !c.phone) continue;
    const code = makeReferralCode(c.name, taken);
    taken.add(code);
    // Through the contact's store (G3.4): the code is the referral program's, a domain write of the contact, logged.
    const w = await writeContact(biz.id, c.id, { referralCode: code }, { domain: true, op: "referral_code" });
    // A collision or a gone row: the next run picks it up.
    if (w.ok) issued++;
  }

  // Through the referral's own contract (2.10 B, referral): every row, as before (it has no removal mark).
  const rows = (await (await import("../entities/store")).rowsOf<typeof referrals.$inferSelect>((await import("../entities/horizontal/loyaltyRecords")).REFERRAL, biz.id))
    .sort((x, y) => x.id - y.id) as unknown as ReferralRow[]; // in the order they were made, as the read before gave them
  const nameById = new Map(all.map((c) => [c.id, c.name] as const));
  const stats = referralStats(rows, nameById);
  const coded = all.filter((c) => (c.referralCode ?? "").trim()).length + issued;
  const shareUrl = await (await import("../sitePublic")).siteHomeUrlOf(biz.id);

  const { card, result } = referralCard({ bizName: biz.name, sentence, stats, coded, shareUrl });
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "co_marketing",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/contacts", cta: "See the codes" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "referral_program_set",
    details: `Referral program: give "${give}", get "${get}"; ${issued} new codes issued`,
  }).catch((e) => backgroundWriteFailed("the activity log line (referral_program_set)", e));
  console.log(`[Referrals] program set for business ${biz.id}: ${issued} codes issued, ${coded} customers hold one`);
  return result;
}
