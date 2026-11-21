/**
 * HIS PLAN, HIS GOALS AND WHAT IS WORTH DOING NEXT: THREE CONTRACTS (step "every table has a definition", 10-19).
 * Horizontal: every business has a plan, goals and the growth loop's board.
 *
 *  - STRATEGY (strategies): the plan his Game Plan steps (PLAY) belong to: its overview in plain words, where it stands and
 *    who made it.
 *  - GOAL (missions): a goal he is working toward: its title, what winning looks like, where it came from, where it stands,
 *    the Game Plan step it advances and the written plan it was made from. Its steps are GOAL_STEP.
 *  - OPPORTUNITY (opportunities): one thing worth doing next, ranked: its kind, title, the tool that does it, the goal it
 *    serves, the step it advances, its rank and why, and the task approving it made.
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (registry.ts DESCRIBED_ENTITIES); every
 * read and write still goes through its own code (missions.ts, growthLoop.ts, gamePlan code) until step 4 moves them onto it.
 * Typed in step 6 (10-19; migration 0055_plan_reading_values): a goal's `context` (whether it runs on its own, the
 * composed plan it is a month of, the gap it was lined up from, the starter it is) is typed columns and two child tables
 * (GOAL_PLAN_MONTH, GOAL_OMITTED_TACTIC); an opportunity's `sourceRef` (what it was read from) and `outcome` (what happened
 * once resolved) are typed columns. The JSON columns are kept as they were and no longer written or read.
 */
import { z } from "zod";
import { goalOmittedTactics, goalPlanMonths, missions, opportunities, strategies } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const STRATEGY_STATUSES = ["active", "archived"] as const;
export const STRATEGY_MAKERS = ["ai", "owner", "engineer"] as const;

export const STRATEGY = defineEntity({
  name: "strategy",
  label: "Game Plan",
  owner: "horizontal",
  table: strategies,
  idColumn: strategies.id,
  tenantColumn: strategies.businessId,
  changeKind: "strategy_facts",
  labelField: "summary", identity: [],
  facts: {
    summary: fact.words({ label: "plan", column: strategies.summary, maxLength: WHOLE, notFor: [], describe: "The plan in a paragraph, in plain words." }),
    status: fact.enum({ label: "where it stands", column: strategies.status, vocabulary: STRATEGY_STATUSES, describe: "active or archived." }),
    createdBy: fact.enum({ label: "made by", column: strategies.createdBy, vocabulary: STRATEGY_MAKERS, describe: "Who made it: ai (the crew), owner or engineer." }),
  },
  create: { required: [] },
  update: {},
  display: { card: ["status", "summary"] },
});

export const GOAL_STATUSES = ["proposed", "active", "done", "abandoned"] as const;
/** A composed monthly plan's aim (planComposer.ts GoalKey). */
export const COMPOSED_GOALS = ["grow", "manage"] as const;
export const GOAL_SOURCES = ["strategy", "play", "owner"] as const;

export const GOAL = defineEntity({
  name: "goal",
  label: "goal",
  owner: "horizontal",
  table: missions,
  body: [missions.context],
  idColumn: missions.id,
  tenantColumn: missions.businessId,
  changeKind: "goal_facts",
  labelField: "title", identity: ["title"],
  facts: {
    title: fact.text({ label: "goal", column: missions.title, maxLength: 512, describe: "The goal in a few words (\"Fill the empty daytime\")." }),
    goal: fact.words({ label: "what winning looks like", column: missions.goal, maxLength: WHOLE, notFor: [], describe: "What winning looks like, in his words." }),
    source: fact.enum({ label: "came from", column: missions.source, vocabulary: GOAL_SOURCES, describe: "strategy (the plan proposed it), play (a Game Plan step) or owner (he said it)." }),
    status: fact.enum({ label: "where it stands", column: missions.status, vocabulary: GOAL_STATUSES, describe: "proposed, active, done or abandoned." }),
    strategyItemId: fact.ref({ label: "Game Plan step", column: missions.strategyItemId, to: "play", describe: "The Game Plan step it advances, by #id." }),
    presetKey: fact.text({ label: "written plan", column: missions.presetKey, maxLength: 40, match: "whole", describe: "The written plan it was made from, by its key; none when planned from his own words." }),
    topic: fact.words({ label: "subject", column: missions.topic, maxLength: WHOLE, notFor: [], describe: "The subject a research goal looks into." }),
    startedAt: fact.datetime({ label: "started", column: missions.startedAt, describe: "When it started, ISO with its offset." }),
    finishedAt: fact.datetime({ label: "finished", column: missions.finishedAt, describe: "When it was finished or abandoned, ISO with its offset." }),
    autopilot: fact.boolean({ label: "runs on its own", column: missions.autopilot, describe: "true when the crew works through its steps on its own." }),
    composedGoal: fact.enum({ label: "composed to", column: missions.composedGoal, vocabulary: COMPOSED_GOALS, describe: "A composed monthly plan's aim: grow or manage." }),
    composedVertical: fact.text({ label: "composed for", column: missions.composedVertical, maxLength: 40, describe: "The trade a composed plan was made for." }),
    composedMonthIndex: fact.integer({ label: "month of the plan", column: missions.composedMonthIndex, unit: "count", min: 1, describe: "Which month of its composed plan this goal is, 1 first." }),
    proposedSubgoal: fact.text({ label: "lined up for", column: missions.proposedSubgoal, maxLength: 80, describe: "The subgoal it was lined up from on its own, by its key." }),
    proposedGap: fact.text({ label: "lined up from", column: missions.proposedGap, maxLength: 80, describe: "The account's gap it was lined up from, by its key." }),
    starterSubgoal: fact.text({ label: "starter for", column: missions.starterSubgoal, maxLength: 80, describe: "The subgoal a crew-composed starter is for, by its key." }),
  },
  create: { required: ["title"] },
  update: {},
  display: { card: ["title", "status", "startedAt"] },
});

/** One month of a composed plan: the catalog tactics it runs (was missions.context.composition.months). */
export const GOAL_PLAN_MONTH = defineEntity({
  name: "goal_plan_month",
  label: "month of a plan",
  owner: "horizontal",
  table: goalPlanMonths,
  idColumn: goalPlanMonths.id,
  tenantColumn: goalPlanMonths.businessId,
  changeKind: "goal_plan_month_facts",
  labelField: "position", identity: [],
  parent: { fact: "missionId", to: () => GOAL as unknown as EntityContract, read: "whole" },
  facts: {
    missionId: fact.ref({ label: "goal", column: goalPlanMonths.missionId, to: "goal", describe: "The goal whose plan it is, by #id." }),
    position: fact.integer({ label: "month", column: goalPlanMonths.position, unit: "count", min: 0, describe: "The month, 0 first (month 1 of the plan)." }),
    tacticKeys: fact.list({ label: "tactics", column: goalPlanMonths.tacticKeys, item: z.string().trim().min(1).max(160).describe("One catalog tactic, by its key."), describe: "The catalog tactics the month runs." }),
  },
  create: { required: ["missionId", "position", "tacticKeys"] },
  update: {},
  display: { card: ["position", "tacticKeys"] },
});

export const OMISSION_REASONS = ["done", "scheduled", "state", "same", "owner-cap"] as const;

/** A tactic a starter goal left out, and why (was missions.context.starter.omitted). */
export const GOAL_OMITTED_TACTIC = defineEntity({
  name: "goal_omitted_tactic",
  label: "tactic left out",
  owner: "horizontal",
  table: goalOmittedTactics,
  idColumn: goalOmittedTactics.id,
  tenantColumn: goalOmittedTactics.businessId,
  changeKind: "goal_omitted_tactic_facts",
  labelField: "title", identity: ["title"],
  parent: { fact: "missionId", to: () => GOAL as unknown as EntityContract, read: "whole" },
  facts: {
    missionId: fact.ref({ label: "goal", column: goalOmittedTactics.missionId, to: "goal", describe: "The starter goal that left it out, by #id." }),
    position: fact.integer({ label: "place", column: goalOmittedTactics.position, unit: "count", min: 0, describe: "Its place in the list, 0 first." }),
    tacticKey: fact.text({ label: "tactic", column: goalOmittedTactics.tacticKey, maxLength: 160, describe: "The catalog tactic, by its key." }),
    title: fact.text({ label: "title", column: goalOmittedTactics.title, maxLength: 512, describe: "The tactic, in a line." }),
    reason: fact.enum({ label: "why", column: goalOmittedTactics.reason, vocabulary: OMISSION_REASONS, describe: "done, scheduled, state, same or owner-cap." }),
    detail: { ...fact.words({ label: "in words", column: goalOmittedTactics.detail, maxLength: WHOLE, notFor: ["doneAt"], describe: "Why, in plain words (\"done 11 Sep\")." }), ownOf: "its own record's fact (tactic left out: Why, in plain words (\"done 11 Sep\"))" },
    doneAt: fact.datetime({ label: "last done", column: goalOmittedTactics.doneAt, describe: "When it was last done, when that is why." }),
    goalId: fact.ref({ label: "done in", column: goalOmittedTactics.goalId, to: "goal", describe: "The goal it was done in, when that is why." }),
  },
  create: { required: ["missionId", "position", "tacticKey", "title", "reason", "detail"] },
  update: {},
  display: { hide: { position: "its place is the list's order" }, card: ["title", "reason", "detail"] },
});

export const OPPORTUNITY_STATES = ["available", "next", "in_progress", "done", "dismissed"] as const;
/** Where a market find came from (marketOpportunity.ts MarketSource). */
export const MARKET_SOURCES = ["eventbrite", "google_news", "gdelt", "perplexity", "chatgpt", "google_ai", "places"] as const;
/** The story kinds a live-search model may give a find (marketOpportunity.ts MARKET_STORIES). */
export const OPPORTUNITY_STORIES = ["opening", "closing", "moving", "expanding", "event", "other"] as const;
/** What happened once an opportunity resolved: done by his work, escalated to a person, or no longer there. */
export const OPPORTUNITY_OUTCOMES = ["completed", "escalated", "no_longer_present"] as const;

export const OPPORTUNITY = defineEntity({
  name: "opportunity",
  label: "opportunity",
  plural: "opportunities",
  owner: "horizontal",
  table: opportunities,
  body: [opportunities.outcome, opportunities.sourceRef],
  idColumn: opportunities.id,
  tenantColumn: opportunities.businessId,
  changeKind: "opportunity_facts",
  labelField: "title", identity: ["title"],
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    lastSeenAt: fact.datetime({ label: "last seen at", column: opportunities.lastSeenAt, describe: "Last seen at: kept by the record's own doors, never passed." }),
    scoredAt: fact.datetime({ label: "scored at", column: opportunities.scoredAt, describe: "Scored at: kept by the record's own doors, never passed." }),
    sourceKey: fact.text({ label: "source key", column: opportunities.sourceKey, maxLength: 255, describe: "Source key: kept by the record's own doors, never passed." }),
    type: fact.text({ label: "kind", column: opportunities.type, maxLength: 64, match: "whole", describe: "What kind of work it is (review_reply, send_campaign, win_back, ...)." }),
    title: fact.text({ label: "title", column: opportunities.title, maxLength: 512, describe: "What to do, in a line." }),
    description: fact.words({ label: "description", column: opportunities.description, maxLength: WHOLE, notFor: ["score"], describe: "Why it is worth doing." }),
    tool: fact.text({ label: "tool", column: opportunities.tool, maxLength: 48, match: "whole", describe: "The tool that does it (reviews, email, social, ...)." }),
    value: fact.text({ label: "value", column: opportunities.value, maxLength: 160, describe: "What it carries, said short (\"12 contacts\")." }),
    link: fact.text({ label: "where to finish it", column: opportunities.link, maxLength: WHOLE, describe: "Where he goes to finish it." }),
    state: fact.enum({ label: "where it stands", column: opportunities.state, vocabulary: OPPORTUNITY_STATES, describe: "available, next, in_progress, done or dismissed." }),
    goalKey: { ...fact.text({ label: "goal", column: opportunities.goalKey, maxLength: 120, match: "whole", describe: "The goal of his it serves, in his words." }), ownOf: "its own record's fact (opportunity: The goal of his it serves, in his words)" },
    strategyItemId: fact.ref({ label: "Game Plan step", column: opportunities.strategyItemId, to: "play", describe: "The Game Plan step it advances, by #id." }),
    score: fact.integer({ label: "rank", column: opportunities.score, unit: "count", min: 0, max: 100, describe: "How soon to do it, 0 to 100 (higher sooner)." }),
    reason: fact.words({ label: "why it ranks there", column: opportunities.reason, maxLength: WHOLE, notFor: ["score"], describe: "Why it was ranked there, in a line." }),
    taskId: fact.ref({ label: "task", column: opportunities.taskId, to: "task", describe: "The task approving it made, by #id." }),
    actedAt: fact.datetime({ label: "approved", column: opportunities.actedAt, describe: "When he approved it, ISO with its offset." }),
    resolvedAt: fact.datetime({ label: "finished", column: opportunities.resolvedAt, describe: "When it finished or stopped being real, ISO with its offset." }),
    // What it was read from (was sourceRef): a record of his by kind and #id (or several, or how many), or a market find.
    refKind: fact.text({ label: "read from", column: opportunities.refKind, maxLength: 24, match: "whole", describe: "The kind of record it was read from (review, campaign, socialPost, strategyItem, ...)." }),
    refId: fact.ref({ label: "record", column: opportunities.refId, to: "record", describe: "That record's #id." }),
    refIds: fact.list({ label: "records", column: opportunities.refIds, item: z.number().int().positive().describe("A record's #id."), describe: "The #ids of the records it was read from, when several." }),
    refCount: fact.integer({ label: "how many", column: opportunities.refCount, unit: "count", min: 0, describe: "How many it carries (drafts waiting, customers lapsed)." }),
    refSource: fact.enum({ label: "source", column: opportunities.refSource, vocabulary: MARKET_SOURCES, describe: "Where a market find came from." }),
    refUrl: fact.text({ label: "source link", column: opportunities.refUrl, maxLength: WHOLE, describe: "The market find's own link." }),
    entityName: fact.text({ label: "business named", column: opportunities.entityName, maxLength: WHOLE, match: "whole", describe: "The real listing a market find names, as its map gives it." }),
    entityPlaceId: fact.text({ label: "listing", column: opportunities.entityPlaceId, maxLength: 255, describe: "That listing's Google place id." }),
    entityConsumerFacing: fact.boolean({ label: "the public buys there", column: opportunities.entityConsumerFacing, describe: "true when the public walks in and buys, as Google types it." }),
    distanceMiles: fact.number({ label: "distance", short: "mi", column: opportunities.distanceMiles, unit: "miles", min: 0, describe: "Straight-line miles from the business." }),
    startsAt: fact.datetime({ label: "starts", column: opportunities.startsAt, describe: "When the event starts, ISO with its offset." }),
    publishedAt: fact.datetime({ label: "published", column: opportunities.publishedAt, describe: "When the item was published, ISO with its offset." }),
    actionable: fact.boolean({ label: "can be acted on", column: opportunities.actionable, describe: "true when a real listing makes it something to act on." }),
    story: fact.enum({ label: "story", column: opportunities.story, vocabulary: OPPORTUNITY_STORIES, describe: "opening, closing, moving, expanding, event or other." }),
    // What happened once resolved (was outcome).
    outcomeStatus: { ...fact.enum({ label: "came to", column: opportunities.outcomeStatus, vocabulary: OPPORTUNITY_OUTCOMES, describe: "completed, escalated or no_longer_present." }), ownOf: "its own record's fact (opportunity: completed, escalated or no_longer_present)" },
    outcomeDetail: { ...fact.words({ label: "what happened", column: opportunities.outcomeDetail, maxLength: WHOLE, notFor: ["outcomeAt"], describe: "What happened, in a line." }), ownOf: "its own record's fact (opportunity: What happened, in a line)" },
    outcomeTaskId: fact.ref({ label: "done by task", column: opportunities.outcomeTaskId, to: "task", describe: "The task that finished it, by #id." }),
    outcomeGoalKey: fact.text({ label: "for goal", column: opportunities.outcomeGoalKey, maxLength: 120, describe: "The goal the finished work served, in his words." }),
    outcomeVia: fact.text({ label: "finished through", column: opportunities.outcomeVia, maxLength: 24, describe: "How it was finished (orchestrator: through the conversation)." }),
    outcomeAction: fact.text({ label: "finished by", column: opportunities.outcomeAction, maxLength: 64, describe: "The action that finished it, by its name." }),
    outcomeAt: { ...fact.datetime({ label: "came to it", column: opportunities.outcomeAt, describe: "When it came to that, ISO with its offset." }), ownOf: "its own record's fact (opportunity: When it came to that, ISO with its offset)" },
  },
  keptByDoors: { lastSeenAt: "kept by the record's own doors (the code that writes it), never passed", scoredAt: "kept by the record's own doors (the code that writes it), never passed", sourceKey: "kept by the record's own doors (the code that writes it), never passed" },
  create: { required: ["type", "title"] },
  update: {},
  /**
   * ONE PER SOURCE (opportunities_business_source_uq): a find derived again is written over its own row. Where it stands is
   * refreshed only while it is still available: once he approved it or it resolved, a derivation never drags it back.
   */
  put: { on: ["businessId", "sourceKey"], keeps: { state: (stored) => stored !== "available" } },
  search: { exclude: { refIds: "the #ids of several records, read with the opportunity" } },
  display: { hide: { entityPlaceId: "a Google place's own id" }, card: ["score", "title", "state", "value"] },
});
