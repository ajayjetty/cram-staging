/**
 * The Playbook Catalog's library API, what the picker, presets and (later) the
 * composer import. Data lives in grow.ts/manage.ts; the doc it transcribes is
 * "Next Phase - Planning Phase/PLAYBOOK-CATALOG.md", and drift.test.ts keeps them
 * from ever disagreeing.
 */

import type { GoalKey, Subgoal, SubgoalKey, Tactic } from "./types";
import { GROW_TACTICS } from "./grow";
import { MANAGE_TACTICS } from "./manage";

export type { ExecutionClass, GoalKey, Subgoal, SubgoalKey, Tactic } from "./types";
export { GROW_TACTICS } from "./grow";
export { MANAGE_TACTICS } from "./manage";
export { GOAL_LOOP_ACTIONS, GOAL_RUNNABLE_ACTIONS, READ_DOOR, RECORD_DOOR, workOf, crewRunnableCount, isComposable, isRunnable, needsOwnerInput, ownerInputHint, type GoalRunnableAction } from "./runnable";

/** The 14 subgoals, in catalog order. Keys are the account assessor's vocabulary, see types.ts. */
export const SUBGOALS: Subgoal[] = [
  { key: "improve-seo", goal: "grow", name: "Improve SEO", agent: "geo_seo", description: "The hundred-things list, the website is part of the deal, then foundation, content engine, authority, media and tracking." },
  { key: "win-ai-search", goal: "grow", name: "Win AI search / GEO", agent: "geo_seo", description: "Get named by ChatGPT, Perplexity and Google AI, visibility scans, entity cleanup and content shaped like the questions engines are asked." },
  { key: "content-social", goal: "grow", name: "Content & social presence", agent: "social", description: "A weekly calendar from the owner's own photos and footage, remixed from the Content Library, never stock-average." },
  { key: "community", goal: "grow", name: "Community visibility", agent: "geo_seo", description: "Reddit, forums, groups, engines and LLMs cite them heavily; being genuinely helpful there is now a top-of-funnel channel." },
  { key: "email-sms", goal: "grow", name: "Email & SMS marketing", agent: "marketer", description: "List build to lifecycle touches, campaigns, sequences and blasts in the owner's voice, approval-gated." },
  { key: "paid-ads", goal: "grow", name: "Paid ads", agent: "paid_ads", description: "Ad plans, paste-ready campaigns and budget guardrails, one budget across platforms, readouts in plain words." },
  { key: "co-marketing", goal: "grow", name: "Co-marketing", agent: "co_marketing", description: "The wedge, real neighboring businesses cross-promoting to each other's customers without sharing lists." },
  { key: "reputation", goal: "grow", name: "Reputation & reviews", agent: "reputation", description: "Review requests at the right moment, every review answered in the owner's voice, and velocity watched against the market." },
  { key: "convert-leads", goal: "grow", name: "Convert every lead", agent: "receptionist", description: "Every call answered, instant response to inquiries, bookings with reminders, nothing that reached out goes cold." },
  { key: "retain-winback", goal: "manage", name: "Retain & win back", agent: "marketer", description: "Lapsed-customer radar, win-back campaigns with incentive, and recall before customers cool off." },
  { key: "loyalty", goal: "manage", name: "Loyalty & referrals", agent: "marketer", description: "Rewards, referral give/gets, VIP tiers and milestone touches that keep regulars coming back." },
  { key: "vertical-workflows", goal: "manage", name: "Vertical workflows", agent: "marketer", description: "Where Manage goes DEEP: each industry gets its own retention machine, in the vertical's own language." },
  { key: "insights", goal: "manage", name: "Insights & research", agent: "system", description: "Market analysis, competitor watch, on-demand research and plain-language answers from the account's own numbers." },
  { key: "operations", goal: "manage", name: "Operations support", agent: "receptionist", description: "Appointment book hygiene, clean customer records, and a task queue with human escalation for what the crew cannot finish." },
];

/** Every tactic, in catalog order (n = 1..142). */
export const ALL_TACTICS: Tactic[] = [...GROW_TACTICS, ...MANAGE_TACTICS];

const byKey = new Map<string, Tactic>(ALL_TACTICS.map((t) => [t.key, t]));

/** The subgoals under one top-level goal, in catalog order. */
export function subgoalsFor(goal: GoalKey): Subgoal[] {
  return SUBGOALS.filter((s) => s.goal === goal);
}

/**
 * The tactics under a subgoal. `vertical` narrows the vertical-workflows entries to
 * the ones serving that vertical (unmarked entries, the integrations spine, always
 * pass); tactics of every other subgoal pass through untouched, so a gym still sees
 * "Seasonal recall" listed under retain-winback even though it is marked for auto.
 */
export function tacticsFor(subgoal: SubgoalKey, vertical?: string): Tactic[] {
  const list = ALL_TACTICS.filter((t) => t.subgoal === subgoal);
  if (subgoal !== "vertical-workflows" || !vertical) return list;
  // parse-only: typed vertical key
  return list.filter((t) => !t.verticals || t.verticals.includes(vertical));
}

/** Look a tactic up by its stable key (what preset `composedOf` lists carry). */
export function tacticByKey(key: string): Tactic | undefined {
  return byKey.get(key);
}

/** The row not available here that a step saved before still names by its old action (Tactic.savedAs), or undefined. */
export function notAvailableBySavedAction(action: string): Tactic | undefined {
  return ALL_TACTICS.find((t) => t.notAvailable && t.savedAs === action);
}

