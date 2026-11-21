/**
 * THE NEXT BEST ACTION, FROM THE RECORDS (Improvement 46, the records version).
 *
 * The next step under a reply and at the top of Today is worked out by code from the state of
 * the records, the same way every time: a flow map says, for each kind of record and the state
 * it is in, what comes next. The trade keeps its own map (verticalModule, `nextSteps`; a
 * brokerage: verticals/realestate/nextFlow.ts); this file holds what every business has:
 *
 *   a campaign drafted, not sent           Send the <title> campaign       (held for his yes)
 *   a review reply drafted, not posted     Post the reply to <name>'s review
 *
 * Under a reply: the records this turn touched (the ids its tools were given, what it wrote
 * since the turn began). On Today: every open one. The model adds a step of its own only when
 * the records give none (chatRouter.ts), and that one is checked as before.
 *
 * Nothing here reads his words. Shared code: it names no trade.
 */
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { inList } from "./inList";
import { aiTasks, campaigns, reviewResponses, reviews } from "../drizzle/schema";
import { getDb } from "./db";
import { CAMPAIGN } from "./entities/horizontal/campaign";
import { REVIEW, REVIEW_REPLY } from "./entities/horizontal/reviews";
import { rowsOf } from "./entities/store";
import { moduleNextStepsFor, type FlowStep } from "./verticalModule";
import { namePossessive } from "../shared/possessive";

export type { FlowStep };

/** What every business has: drafts waiting to go, made this turn (since `sinceMs`) or ever (`all`). */
export async function horizontalNextSteps(businessId: number, since: number | "all"): Promise<FlowStep[]> {
  const after = since === "all" ? undefined : new Date(since);
  // Read through each kind's contract, newest first; made since the turn began when `since` is given.
  const drafts = await rowsOf<typeof campaigns.$inferSelect>(CAMPAIGN, businessId, { status: ["draft"] }, { where: after ? [gte(campaigns.createdAt, after)] : [] });
  const replies = await rowsOf<typeof reviewResponses.$inferSelect>(REVIEW_REPLY, businessId, { status: ["draft"] }, { where: after ? [gte(reviewResponses.createdAt, after)] : [] });
  const who = replies.length
    ? new Map((await rowsOf<typeof reviews.$inferSelect>(REVIEW, businessId, {}, { where: [inList(reviews.id, replies.map((r) => r.reviewId))] })).map((r) => [r.id, r.reviewerName] as const))
    : new Map<number, string | null>();
  // What became of each draft's send when it was held for his yes (Bug 695). A read that fails throws: no step is offered from a guess.
  const held = drafts.length ? await heldCampaignSends(businessId, drafts.map((c) => c.id)) : new Map<number, string>();
  return [
    ...drafts.flatMap((c) => held.get(c.id) === "awaiting_approval" ? []
      : held.get(c.id) === "rejected"
        ? [{ label: "Send the campaign", say: `Send the ${c.title} campaign`, why: "you chose not to send it when it was held for your yes; it is still a draft", tool: "send_campaign", on: { type: "campaign", id: c.id } }]
        : [{ label: "Send the campaign", say: `Send the ${c.title} campaign`, why: "it is drafted and has not gone", tool: "send_campaign", on: { type: "campaign", id: c.id } }]),
    ...replies.filter((r) => who.get(r.reviewId)).map((r) => ({
      label: "Post the reply", say: `Post the reply to ${namePossessive(who.get(r.reviewId))} review`, why: "the reply is drafted and not posted", tool: "approve_review_response", on: { type: "review", id: r.reviewId },
    })),
  ];
}

/**
 * A CAMPAIGN WHOSE SEND IS HELD IS NOT OFFERED AGAIN, AND ONE HE SET ASIDE IS OFFERED AS WHAT IT IS (Bug 695, the desk,
 * 10-10; the test lane saw it on stable-49). Every draft was offered as "Send the <name> campaign (it is drafted and has
 * not gone)", with its send already held for his yes under Waiting for you, and again after his no. For each campaign,
 * the state of its NEWEST held send (tool send_campaign, by its campaignId): "awaiting_approval" while it waits for his
 * yes, "rejected" once he said no or Not now. Only this business's rows are read. A read that fails is thrown.
 */
async function heldCampaignSends(businessId: number, ids: number[]): Promise<Map<number, string>> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ status: aiTasks.status, payload: aiTasks.payload }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), inArray(aiTasks.status, ["awaiting_approval", "rejected"]), sql`${aiTasks.payload}->'heldStep'->>'tool' = 'send_campaign'`))
    .orderBy(desc(aiTasks.id));
  const out = new Map<number, string>();
  for (const r of rows) {
    const n = Number(String((r.payload as { heldStep?: { args?: { campaignId?: unknown } } } | null)?.heldStep?.args?.campaignId ?? "").replace("#", "").trim());
    // parse-only: checks a record id in a list of ids
    if (ids.includes(n) && !out.has(n)) out.set(n, String(r.status));
  }
  return out;
}

/** One step per record, the first of each, and no two the same sentence. Pure. */
export function oneEach(steps: FlowStep[]): FlowStep[] {
  const out: FlowStep[] = [];
  for (const s of steps) {
    if (out.some((k) => (s.on && k.on && k.on.type === s.on.type && k.on.id === s.on.id) || k.say.toLowerCase() === s.say.toLowerCase())) continue;
    out.push(s);
  }
  return out;
}

/** The next step of every open record, for Today and an empty chat. */
export async function nextStepsOfBook(businessId: number): Promise<FlowStep[]> {
  const [trade, own] = await Promise.all([
    moduleNextStepsFor(businessId, "all"),
    horizontalNextSteps(businessId, "all"),
  ]);
  return oneEach([...trade, ...own]);
}
