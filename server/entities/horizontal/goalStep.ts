/**
 * A STEP OF ONE OF HIS GOALS, ONE CONTRACT (G3.15, 10-18). Horizontal: every business runs goals.
 *
 * What he set: the step's title, its instruction and its place in the goal. Where it stands (todo, doing, blocked, done,
 * skipped), what happened, why it waits and the crew's receipts (its actions, card, brief, tactic, agent, times) are the
 * crew's progress on it: typed facts kept by the goal's own doors (missions.ts, keptByDoors), never passed by Claude.
 *
 * Every write goes through GOAL_STEP_STORE, by way of missions.ts. Nothing is deleted (rule 5): a step he takes off is
 * marked removed (removedAt) and every read leaves it out.
 *
 * Typed in step 6 (10-19; migration 0055_plan_reading_values): the actions that closed it (`actions`, a JSON list, now
 * actionNames) and a research step's decision brief (`brief`, JSON, now the brief* facts below and GOAL_STEP_BRIEF_LINE's
 * rows); the JSON columns are kept as they were and no longer written or read. Its `card` stays JSON, a document and not a
 * fact: the step's result card as rendered (shared/cards.ts TurnCard), handed whole to the run report; no code reads a
 * value out of it.
 */
import { z } from "zod";
import { goalStepBriefLines, missionMoves } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const WHOLE = Number.MAX_SAFE_INTEGER;
/** A decision brief's verdict and how much its evidence carries (researchBrief.ts Verdict). */
export const BRIEF_VERDICTS = ["go", "not_yet", "go_if"] as const;
export const BRIEF_CONFIDENCE = ["solid", "thin"] as const;
/** Where a step stands (drizzle/schema.ts missionMoves.status). */
export const GOAL_STEP_STATUSES = ["todo", "doing", "blocked", "done", "skipped"] as const;
/** The crew's progress on a step, kept by the goal's own doors (missions.ts), never passed. */
const GOAL_STEP_PROGRESS = { status: 1, result: 1, tacticKey: 1, planStep: 1, agentType: 1, blockedReason: 1, blockKind: 1, startedAt: 1, doneAt: 1 } as const;

export const GOAL_STEP = defineEntity({
  name: "goal_step",
  label: "goal step",
  owner: "horizontal",
  table: missionMoves,
  idColumn: missionMoves.id,
  tenantColumn: missionMoves.businessId,
  changeKind: "goal_step_facts",
  labelField: "title", identity: ["title"],
  // Kept on file and read by nothing (BUILD-1031 rule 1B): the JSON actions and brief, typed since step 6 as actionNames and the brief* facts.
  unread: [missionMoves.actions, missionMoves.brief],
  // The step's result card as rendered (shared/cards.ts TurnCard), handed whole to the run report (runReport.ts): never a fact.
  body: [missionMoves.card],
  facts: {
    missionId: fact.ref({ label: "goal", column: missionMoves.missionId, to: "goal", describe: "The goal it is a step of, by #id." }),
    n: fact.integer({ label: "step", column: missionMoves.n, unit: "count", min: 1, describe: "Its place in the goal, 1 first." }),
    title: fact.text({ label: "title", column: missionMoves.title, maxLength: 512, describe: "The step, in a line." }),
    detail: { ...fact.words({ label: "instruction", column: missionMoves.detail, maxLength: WHOLE, notFor: [], describe: "The concrete instruction." }), ownOf: "its own record's fact (goal step: The concrete instruction)" },
    // The crew's receipts and a research step's brief (step 6).
    actionNames: fact.list({ label: "done by", column: missionMoves.actionNames, item: z.string().trim().min(1).max(64).describe("An action, by its name."), describe: "The actions that closed it, by their names." }),
    briefVerdict: fact.enum({ label: "verdict", column: missionMoves.briefVerdict, vocabulary: BRIEF_VERDICTS, describe: "go (worth doing), not_yet or go_if (worth doing, on one condition)." }),
    briefHeadline: fact.words({ label: "the answer", column: missionMoves.briefHeadline, maxLength: WHOLE, notFor: [], describe: "The brief's one-sentence answer." }),
    briefConfidence: fact.enum({ label: "evidence", column: missionMoves.briefConfidence, vocabulary: BRIEF_CONFIDENCE, describe: "solid or thin: how much the evidence can carry." }),
    briefSetup: fact.words({ label: "to start", column: missionMoves.briefSetup, maxLength: WHOLE, notFor: [], describe: "What it costs to start, as the brief wrote it." }),
    briefPrice: fact.words({ label: "what customers pay", column: missionMoves.briefPrice, maxLength: WHOLE, notFor: [], describe: "What customers pay, as the brief wrote it." }),
    briefBreakEven: fact.words({ label: "to cover the setup", column: missionMoves.briefBreakEven, maxLength: WHOLE, notFor: [], describe: "What covers the setup, as the brief wrote it." }),
    briefWouldChange: fact.list({ label: "would change it", column: missionMoves.briefWouldChange, item: z.string().trim().min(1).describe("One unknown."), describe: "The unknowns that would change the answer." }),
    briefNextMoves: fact.list({ label: "next moves", column: missionMoves.briefNextMoves, item: z.string().trim().min(1).describe("One move."), describe: "What the crew would do next." }),
    // THE CREW'S PROGRESS ON IT (missions.ts): written by the goal's own doors, read by the goal's readers; Claude reads them and never sets one.
    status: fact.enum({ label: "where it stands", column: missionMoves.status, vocabulary: GOAL_STEP_STATUSES, describe: "todo (not started), doing (the crew is on it), blocked (needs him), done or skipped (he passed on it)." }),
    result: fact.words({ label: "what happened", column: missionMoves.result, maxLength: WHOLE, notFor: [], describe: "What actually happened, in one line, from what ran." }),
    tacticKey: { ...fact.text({ label: "tactic", column: missionMoves.tacticKey, maxLength: 160, describe: "The catalog tactic this step is (a playbook key), when it came from the library; its action is pinned by it." }), ownOf: "its own record's fact (goal step: the tactic this step runs; a left-out tactic is another tactic)" },
    planStep: fact.integer({ label: "step of the written plan", column: missionMoves.planStep, unit: "count", min: 1, describe: "The step of its goal's written plan it was made from, 1 first; none: not made from a written plan." }),
    agentType: fact.text({ label: "crew member", column: missionMoves.agentType, maxLength: 24, describe: "The crew member the step belongs to, from the actions that closed it." }),
    blockedReason: fact.words({ label: "why it waits", column: missionMoves.blockedReason, maxLength: WHOLE, notFor: [], describe: "Why it needs him, in a line." }),
    blockKind: fact.text({ label: "kind of block", column: missionMoves.blockKind, maxLength: 12, describe: "What kind of block, typed by the code that blocked it: approval, owner, unbuilt, refused or brief (missions.ts BLOCK_KINDS)." }),
    startedAt: fact.datetime({ label: "started", column: missionMoves.startedAt, describe: "When the crew began it." }),
    doneAt: { ...fact.datetime({ label: "finished", column: missionMoves.doneAt, describe: "When it was done or skipped." }), ownOf: "its own record's fact (goal step: when this step was done or skipped; a left-out tactic's is when that tactic was last done)" },
  },
  keptByDoors: Object.fromEntries(Object.keys(GOAL_STEP_PROGRESS).map((k) => [k, "kept by the goal's own doors (missions.ts), never passed"])),
  // Our own keys, never on his screen (rule 9): Claude still reads them.
  display: { hide: { tacticKey: "a playbook's own key, ours", planStep: "a place in the goal's written plan, ours", agentType: "a crew member's own key, ours", blockKind: "a block's own key, ours" } },
  create: { required: ["missionId", "n", "title"] },
  update: { forbidden: { missionId: "a step stays on its goal" } },
  removable: { column: missionMoves.removedAt, why: "a step he takes off leaves the goal; nothing is deleted (rule 5)" },
});

export const GOAL_STEP_STORE = entityStore(GOAL_STEP);

export const BRIEF_LINE_PARTS = ["reason", "blocker", "summary", "tile"] as const;

/**
 * ONE LINE OF A DECISION BRIEF (was missionMoves.brief's reasons, blockers, stepSummaries and tiles; step 6): a reason
 * traced to its evidence step, a blocker with its level, one evidence step's line, or a tile (its value, label and the line
 * under it). Described (registry.ts): written and read by missions.ts with its step.
 */
export const GOAL_STEP_BRIEF_LINE = defineEntity({
  name: "goal_step_brief_line",
  label: "line of a brief",
  owner: "horizontal",
  table: goalStepBriefLines,
  idColumn: goalStepBriefLines.id,
  tenantColumn: goalStepBriefLines.businessId,
  changeKind: "goal_step_brief_line_facts",
  labelField: "text", identity: [],
  parent: { fact: "moveId", to: () => GOAL_STEP as unknown as EntityContract, read: "whole" },
  facts: {
    moveId: fact.ref({ label: "step", column: goalStepBriefLines.moveId, to: "goal_step", describe: "The step whose brief it is, by #id." }),
    position: fact.integer({ label: "place", column: goalStepBriefLines.position, unit: "count", min: 0, describe: "Its place in the brief, 0 first." }),
    part: fact.enum({ label: "part", column: goalStepBriefLines.part, vocabulary: BRIEF_LINE_PARTS, describe: "reason, blocker, summary (one evidence step's line) or tile." }),
    text: fact.words({ label: "line", column: goalStepBriefLines.text, maxLength: WHOLE, notFor: [], describe: "The line as the brief wrote it; a tile's value." }),
    fromStep: fact.integer({ label: "from step", column: goalStepBriefLines.fromStep, unit: "count", min: 1, describe: "The evidence step it traces to." }),
    level: fact.text({ label: "level", column: goalStepBriefLines.level, maxLength: WHOLE, describe: "A blocker's level, as written." }),
    label: fact.text({ label: "tile", column: goalStepBriefLines.label, maxLength: WHOLE, describe: "A tile's label." }),
    sub: fact.text({ label: "under it", column: goalStepBriefLines.sub, maxLength: WHOLE, describe: "The line under a tile." }),
  },
  create: { required: ["moveId", "position", "part", "text"] },
  update: {},
  removable: { column: goalStepBriefLines.replacedAt, why: "a line a brief written again leaves out is kept, marked replaced (rule 5)" },
  display: { hide: { position: "its place is the brief's order" }, card: ["part", "text"] },
});
