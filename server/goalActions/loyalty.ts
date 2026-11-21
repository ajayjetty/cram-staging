/**
 * Loyalty program setup, catalog row 107, and the fix for its mis-map.
 *
 * WHAT WAS WRONG. "Punch-card/rewards program setup" pointed at `record_loyalty_visit`,
 * which records ONE punch for ONE named customer and refuses when no program exists -
 * the opposite of setting one up. Only the Loyalty page's UI could create a program.
 *
 * WHAT IT DOES. Creates the business's one program, name, how many punches earn the
 * reward, what the reward is, what a punch stands for, or updates the fields the owner
 * changed. The DB path already existed (`upsertLoyaltyProgram`); this is the action.
 *
 * ⚠️ OWNER-INPUT, without exception. The reward terms are a promise the receptionist and
 * the Loyalty page will make to real customers. With no reward in the arguments this
 * step creates nothing and hands the question back, and the row sits in NEEDS_OWNER_INPUT
 * so no auto-composed plan ever picks it. From chat or a preset, the owner's own words
 * fill the terms ("ten visits gets a free session") and it runs.
 *
 * WHAT WE ADOPTED. Square and Smile.io both launch a program from three fields, the
 * threshold, the reward, what earns a stamp, in an afternoon. Same three here.
 */
import { getLoyaltyProgram, insertActivityLog, insertFeedItem, upsertLoyaltyProgram } from "../db";
import { addTurnCard } from "../_core/turnPayload";
import { backgroundWriteFailed, couldNotRead } from "../notRead";
import type { DiffCard } from "../../shared/cards";
import { forClaude } from "../whichOne";

export type LoyaltyBiz = { id: number; name: string };
export type LoyaltyArgs = { name?: string; threshold?: number; reward?: string; earnLabel?: string };
type Program = { name: string; threshold: number; reward: string; earnLabel: string; active: boolean };

const EARN = new Set(["visit", "purchase"]);

/** The program as a sentence, "10 visits earns a free session". */
export function describeProgram(p: Pick<Program, "threshold" | "reward" | "earnLabel">): string {
  const unit = EARN.has(p.earnLabel) ? p.earnLabel : "visit";
  return `${p.threshold} ${unit}${p.threshold === 1 ? "" : "s"} earns ${p.reward}`;
}

/** Pure: what this step would write, or why it must not. Exported for tests. */
export function planProgram(existing: Program | null, args: LoyaltyArgs): { ok: true; next: Program; changed: boolean } | { ok: false; ask: string } {
  const reward = (args.reward ?? existing?.reward ?? "").trim();
  const threshold = Number.isInteger(args.threshold) && (args.threshold as number) > 0 ? (args.threshold as number) : existing?.threshold;
  if (!reward || !threshold) {
    return {
      ok: false,
      ask: `The rewards program was not set up: ${!reward ? "no reward" : "no number of visits"} was passed. Both are his to decide.\n\n${forClaude("create_loyalty_program takes reward and threshold (how many visits earn it), as he says them.")}`,
    };
  }
  // rule4-ok: the starting value written when the program is created (the column is NOT NULL, default visit)
  const earnLabel = EARN.has(String(args.earnLabel)) ? String(args.earnLabel) : (existing?.earnLabel ?? "visit");
  const name = (args.name ?? existing?.name ?? "").trim() || "Loyalty Rewards";
  const next: Program = { name, threshold, reward, earnLabel, active: true };
  const changed = !existing || existing.name !== next.name || existing.threshold !== next.threshold || existing.reward !== next.reward || existing.earnLabel !== next.earnLabel || !existing.active;
  return { ok: true, next, changed };
}

/** Pure: the card and the step result. Exported for tests. */
export function loyaltyCard(existing: Program | null, next: Program, changed: boolean): { card: DiffCard; result: string } {
  const after = `"${next.name}": ${describeProgram(next)}`;
  const card: DiffCard = {
    kind: "diff",
    title: changed ? (existing ? "Your rewards program, updated" : "Your rewards program is live") : "Your rewards program, unchanged",
    changes: [
      { field: "Program", before: existing ? `"${existing.name}": ${describeProgram(existing)}${existing.active ? "" : " (paused)"}` : "none", after },
    ],
    links: [{ label: "Open Loyalty", link: "/loyalty" }],
    actions: [{ label: "Tell your regulars about it", prompt: `Write an email to my regulars announcing the "${next.name}" rewards program: ${describeProgram(next)}.` }],
    agent: "co_marketing",
  };
  const result = [
    changed
      ? `${existing ? "Updated" : "Set up"} the rewards program: "${next.name}": ${describeProgram(next)}.`
      : `The rewards program is already set up as "${next.name}": ${describeProgram(next)}. Nothing to change.`,
    ``,
    `• Threshold: ${next.threshold} ${next.earnLabel}${next.threshold === 1 ? "" : "s"}`,
    `• Reward: ${next.reward}`,
    `• Live on the Loyalty page; the receptionist can tell callers about it.`,
  ].join("\n");
  return { card, result };
}

export async function execCreateLoyaltyProgram(biz: LoyaltyBiz, userId: number, args: LoyaltyArgs = {}): Promise<string> {
  // The program on file decides set up versus update: unread, nothing is written.
  let existing: Program | null;
  try { existing = ((await getLoyaltyProgram(biz.id)) ?? null) as Program | null; }
  catch (e) { console.error(`[loyalty] biz=${biz.id}: ${(e as Error)?.message}`); return couldNotRead("your rewards program"); }
  const plan = planProgram(existing, args);
  if (!plan.ok) return plan.ask;
  if (plan.changed) {
    await upsertLoyaltyProgram(biz.id, { name: plan.next.name, threshold: plan.next.threshold, reward: plan.next.reward, earnLabel: plan.next.earnLabel, active: true });
  }
  const { card, result } = loyaltyCard(existing, plan.next, plan.changed);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "co_marketing" as never,
      content: card.title, metadata: { kind: "crew_answer", cards: [card] },
    } as never).catch((e) => backgroundWriteFailed("the rewards card in the feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "loyalty_program_set", details: `${existing ? "Updated" : "Created"} "${plan.next.name}": ${describeProgram(plan.next)}`,
  }).catch((e) => backgroundWriteFailed("the rewards activity log", e));
  return result;
}
