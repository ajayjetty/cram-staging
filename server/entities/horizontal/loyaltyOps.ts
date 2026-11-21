/**
 * THE LOYALTY CARDS' DOOR (was record_loyalty_visit and loyalty_status; the horizontal record tools rebuilt, 10-18). The
 * loyalty card contract's kind, read with each customer's name:
 *  - op punch: one visit punched on a customer's card by their contact #id (never by a name): the card made on the first
 *    visit, a reward earned when the punches reach the scheme's count (the punches roll over), his card on Today;
 *  - view close: who is within a few punches of the reward, and who has a reward earned and not yet used.
 * A business whose trade keeps no punch card, or with no scheme set up, is told so and nothing is punched.
 *
 * Every write through LOYALTY_CARD_STORE: one line on the record of changes, undone like any change. Shared code.
 */
import { z } from "zod";
import type { DoorOverlay } from "../../records/doors";
import type { Applied, ApplyCtx, Fact, OpSpec, Patch, RecordRow, ViewSpec } from "../../records/types";
import { RefusedWrite, registerDomainUndo } from "../store";
import { LOYALTY_CARD, LOYALTY_CARD_STORE } from "./loyaltyCard";
import { getBusinessById, getCustomersByBusinessId, getLoyaltyMembers, getLoyaltyProgram, insertFeedItem } from "../../db";
import { supportsLoyalty } from "../../capabilities";
import { forClaude } from "../../whichOne";
import { backgroundWriteFailed } from "../../notRead";
import { inputId } from "../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

type Member = Awaited<ReturnType<typeof getLoyaltyMembers>>[number];
const cardRow = (m: Member): RecordRow => ({
  id: m.id, label: m.name ?? `customer ${m.customerId}`,
  fields: { customerId: m.customerId, punches: m.punches, rewardsEarned: m.rewardsEarned, rewardsRedeemed: m.rewardsRedeemed, lastVisitAt: m.lastVisitAt ?? null },
});

/** One visit punched on a customer's card (the old record_loyalty_visit's rules, kept). */
async function punch(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = (await getBusinessById(businessId)) as { industry?: string | null; vertical?: string | null } | null;
  if (!biz || !supportsLoyalty(biz.industry, biz.vertical)) return refuse("Loyalty isn't set up for this type of business. No visit was logged.");
  const program = await getLoyaltyProgram(businessId);
  if (!program) return refuse("You don't have a loyalty program yet; set one up on the Loyalty page (e.g. buy 10, get 1 free) and I can start logging visits. No visit was logged.");
  const id = inputId(patch.contactId, "contactId");
  const match = ((await getCustomersByBusinessId(businessId)) as Array<{ id: number; name: string }>).find((c) => c.id === id);
  if (!match) return refuse(`There is no customer #${id} on your list. No visit was logged.`);
  // Their card, made on the first visit; by the contact's #id through the store's own search.
  const found = await LOYALTY_CARD_STORE.find(businessId, { customerId: [match.id] });
  if (!Array.isArray(found)) return refuse(found.refused);
  let card = found[0];
  if (!card) {
    const made = await LOYALTY_CARD_STORE.create(businessId, { customerId: match.id }, { said: ctx.reason, op: "join" });
    if (!made.ok) return refuse(made.refused);
    card = made.after;
  }
  // Both are NOT NULL on the card (a new card starts at 0 when it is made): read as stored.
  const was = { punches: Number(card.facts.punches), rewardsEarned: Number(card.facts.rewardsEarned) };
  let punches = was.punches + 1;
  let rewardsEarned = was.rewardsEarned;
  const earned = punches >= program.threshold;
  if (earned) { rewardsEarned += 1; punches -= program.threshold; }
  const now = new Date().toISOString();
  const w = await LOYALTY_CARD_STORE.update(businessId, card.id, { punches, rewardsEarned, lastVisitAt: now, ...(earned ? { lastEarnedAt: now } : {}) }, { domain: true, op: "punch", said: ctx.reason });
  if (!w.ok) return refuse(w.refused);
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: "system",
    content: earned ? `🎉 ${match.name} earned "${program.reward}"!` : `➕ Logged a visit for ${match.name}: ${punches}/${program.threshold} toward ${program.reward}.`,
    metadata: { link: `/loyalty?focus=${match.id}`, cta: "View loyalty" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const label = match.name;
  // WHAT IS ON FILE NOW (rule 5): the card as its store wrote it.
  const keptPunches = Number(w.after.facts.punches), keptRewards = Number(w.after.facts.rewardsEarned);
  return {
    before: { id: card.id, label, fields: was }, after: { id: card.id, label, fields: { punches: keptPunches, rewardsEarned: keptRewards } }, 
    changed: [{ field: "punches", before: String(was.punches), after: String(keptPunches) }],
    said: keptRewards > was.rewardsEarned
      ? `🎉 That's ${program.threshold}: ${match.name} just earned ${program.reward}! I've flagged it as a reward ready to redeem (${keptRewards} earned on their card).`
      : `Done, logged a visit for ${match.name}. They're at ${keptPunches}/${program.threshold} toward ${program.reward}.`,
  };
}

/** "Who's close to a reward" (the old loyalty_status): every member near it, and every reward earned and not yet used. */
const close: ViewSpec = {
  describe: "who is within a few punches of the reward, and who has a reward earned and not yet used",
  one: false,
  form: { within: z.number().int().positive().optional().describe("How many punches from the reward counts as close; none is 2.") },
  example: { say: "who's close to a free coffee?" },
  run: async (businessId, _row, args) => {
    const program = await getLoyaltyProgram(businessId);
    if (!program || !program.active) return { text: "There is no loyalty scheme running on this account, so nobody is working toward a reward." };
    const members = await getLoyaltyMembers(businessId);
    if (!members.length) return { text: `The ${program.name} scheme has no members yet. Log a ${program.earnLabel} for a customer and they join it.` };
    const within = Math.max(1, Math.min(program.threshold, (args as { within?: number }).within ?? 2));
    const unit = (n: number) => `${n} ${program.earnLabel}${n === 1 ? "" : "s"}`;
    const waiting = members.filter((m) => m.rewardsEarned > m.rewardsRedeemed);
    const near = members
      .filter((m) => program.threshold - m.punches <= within && program.threshold - m.punches > 0)
      .sort((a, b) => b.punches - a.punches);
    // Every one of them named (rule 1).
    return {
      text: [
        `**${program.name}**: ${program.reward} after ${unit(program.threshold)}.`,
        near.length
          ? `Within ${unit(within)} of it (${near.length}):\n${near.map((m) => `- ${m.name ?? "a customer"}: ${m.punches} of ${program.threshold}, ${unit(program.threshold - m.punches)} to go`).join("\n")}`
          : `Nobody is within ${unit(within)} of the reward yet.`,
        ...(waiting.length ? [`A reward earned and not yet used (${waiting.length}):\n${waiting.map((m) => `- ${m.name ?? "a customer"}: ${m.rewardsEarned - m.rewardsRedeemed} waiting`).join("\n")}`] : []),
      ].join("\n"),
    };
  },
};

const LOYALTY_OPS: Record<string, OpSpec> = {
  punch: {
    effect: "internal", noTarget: true, describe: "log one visit on a customer's loyalty card, by their contact #id",
    form: { contactId: z.number().int().positive().describe("The customer's contact #id.") },
    run: punch,
    example: { say: "log a visit for Maria (#22)", patch: { contactId: 22 } },
  },
};

/** The loyalty card contract's door entry (records/horizontal.ts registers it). */
export const loyaltyDoor: DoorOverlay = {
  entities: [LOYALTY_CARD.name], madeBy: { by: "op", op: "punch" },
  synonyms: ["punch card", "rewards card", "loyalty member"],
  display: ["customerId"],
  withhold: { update: "a card moves only by a visit punched or a reward redeemed" },
  ops: LOYALTY_OPS,
  views: { close },
  // Each card read with its customer's name (the scheme's own join), so a list says whose it is.
  read: async (businessId, ids) => (await getLoyaltyMembers(businessId)).filter((m) => !ids || ids.indexOf(m.id) >= 0).map(cardRow),
  query: {
    facts: async (businessId) => (await getLoyaltyMembers(businessId)).map((m): Fact => ({
      id: m.id, label: m.name ?? `customer ${m.customerId}`, punches: m.punches,
      rewardsWaiting: m.rewardsEarned - m.rewardsRedeemed, lastVisitAt: m.lastVisitAt ?? null,
    })),
    time: { visited: { describe: "last punched", field: "lastVisitAt" } },
    shows: [{ field: "punches", says: "punches" }],
  },
};

/** A CARD MADE ON A FIRST VISIT STAYS (its punch is taken back with the visit's own line): "undo" of the card says so. */
registerDomainUndo(LOYALTY_CARD.changeKind, ["join"], async () =>
  ({ said: "Their loyalty card stays on file; the visit itself is taken back with its own change.", undone: false }));
