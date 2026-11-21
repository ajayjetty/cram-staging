/**
 * Missions, the crew's memory of what it is working on.
 *
 * THE PROBLEM THIS SOLVES
 *
 * The orchestrator had no continuity. A turn built context, made one LLM call, ran the
 * actions it returned, and forgot everything. Cross-turn state was ten raw chat messages
 * plus zero-width characters hidden inside the reply text.
 *
 * So the owner pressed "Start: Fill the empty daytime". The crew designed a flyer, drafted
 * a Facebook post, added a Game Plan item, and then stopped. The next turn had no idea any
 * of it had happened, so it could not say "that's move 1 done, move 2 is the lunchtime jam
 * sessions, want me to start?". It asked "what date would you like to start?" instead,
 * because it was re-deriving the entire intent from scratch.
 *
 * A mission is one goal the owner committed to, with its moves in order and their real
 * status. It is durable. Every turn reads it, so the crew always knows where it is.
 *
 * WHY THE ADVANCEMENT IS DETERMINISTIC
 *
 * Nothing here asks the model whether a move is finished. The lesson this codebase already
 * learned the hard way (see CLAUDE.md): anything that must ALWAYS happen belongs in server
 * code, not in a prompt, the orchestrator prompt is large enough that a new rule displaces
 * existing ones. A move closes when real actions executed and left artifacts behind. The
 * model's opinion of its own progress is not evidence.
 */

import { backgroundWriteFailed } from "./notRead";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { removeTask } from "./taskStore";
import { getDb, insertFeedItem } from "./db";
import { goalOmittedTactics, goalPlanMonths, goalStepBriefLines, missionMoves, missions, tasks, type Mission, type MissionMove } from "../drizzle/schema";
import { GOAL_STEP, GOAL_STEP_BRIEF_LINE, GOAL_STEP_STORE } from "./entities/horizontal/goalStep";
import { GOAL, GOAL_OMITTED_TACTIC, GOAL_PLAN_MONTH } from "./entities/horizontal/gamePlanRecords";
import { madeRow, rowOf, rowsOf, storeOf, wrote } from "./entities/store";
import { syncChildRows } from "./entities/childSync";
import { inOneTransaction } from "./tenant";
import type { DecisionBrief } from "./researchBrief";
import type { Composition, Omission } from "./planComposer";
import { nullsStated } from "./entities/stated";

/**
 * A GOAL STEP'S WRITES, THROUGH ITS STORE (G3.15, entities/horizontal/goalStep.ts): what he set (title, instruction,
 * place) logged as his change; where it stands and what happened (status, result, why it waits, the crew's receipts)
 * as its bookkeeping. A step is written on its own business; one the crew moves by its #id alone is found by it first.
 */
async function addStep(values: typeof missionMoves.$inferInsert): Promise<MissionMove> {
  const { businessId, ...rest } = values;
  return madeRow<MissionMove>(GOAL_STEP_STORE, await GOAL_STEP_STORE.add(businessId, rest));
}
/** One goal written through its own store (2.10 B, goal): checked and logged; nulls given are cleared. */
async function writeGoal(businessId: number, missionId: number, values: Partial<typeof missions.$inferInsert>): Promise<boolean> {
  return wrote(await storeOf(GOAL).write(businessId, missionId, values, { clear: nullsStated(values) }));
}

async function writeStep(businessId: number, moveId: number, values: Partial<typeof missionMoves.$inferInsert>, onlyIf?: (status: unknown) => boolean): Promise<boolean> {
  const w = await GOAL_STEP_STORE.write(businessId, moveId, values, { clear: nullsStated(values), ...(onlyIf ? { onlyIf: (p) => (onlyIf(p.facts.status) ? null : "the step has moved since") } : {}) });
  if (!w.ok && w.unmet) return false;
  return wrote(w);
}

import { agentForActions, agentForTool } from "../shared/actionAgents";
import { tacticByKey } from "../shared/playbooks";

/**
 * NO COUNT OF GOALS (the owner's rule 1, 10-19: nothing caps what he can have). It was five running at once, and a
 * sixth was refused. He runs as many as he starts; "running" still counts active and proposed goals, for the screen.
 */

export type MissionState = {
  mission: Mission;
  moves: MissionMove[];
  /** A crew-composed starter's left-out tactics and why (goalOmittedTactics; step 6). None on every other goal. */
  omitted?: Omission[];
  /** Each research step's decision brief, by the step's #id, from its typed columns and lines (goalStepBriefLines; step 6). */
  briefs?: Record<number, DecisionBrief>;
  /** The move the crew is on, or the next one to pick up. Null when everything is settled. */
  current: MissionMove | null;
  /** What follows `current`. Null on the last move. */
  next: MissionMove | null;
  doneCount: number;
  totalCount: number;
};

/** A move as supplied by whoever starts the mission (a strategy phase, a play, the owner). */
export type MoveSeed = {
  title: string;
  detail?: string;
  /**
   * Which crew member owns this step, when the caller knows.
   *
   * Otherwise the agent is the owner of the tool the step's tactic names (`agentForMove`
   * below); a step with no tool has no agent label and reads as "the crew".
   */
  agent?: string | null;
  /**
   * The catalog tactic this step IS (shared/playbooks key), when the caller composed it
   * from the library. Stored on the move so the goal executor can pin the tactic's real
   * action at run time, see missionMoves.tacticKey.
   */
  tacticKey?: string | null;
  /** The written plan's step it is made from, 1 first (missionMoves.planStep, G3.15b). */
  planStep?: number | null;
};

/**
 * The crew member a not-yet-run move belongs to: the owner (ACTION_AGENT) of the tool its
 * catalog tactic runs. A move with no tactic, or a tactic with no tool, has no agent.
 */
export function agentForMove(tacticKey: string | null | undefined): string | null {
  const key = (tacticKey ?? "").trim();
  if (!key) return null;
  return agentForTool(tacticByKey(key)?.exists);
}


export function goalTitle(raw: string): string {
  return (raw ?? "").trim()
    .replace(/^[#>\s]+/, "") // parse-only: markdown heading/quote marks
    .replace(/^["'“‘]+|["'”’]+$/g, "") // parse-only: wrapping quote marks
    .replace(/\s+/g, " ") // parse-only: whitespace
    .trim();
}

export async function startMission(
  businessId: number,
  input: {
    title: string;
    goal?: string;
    moves: MoveSeed[];
    source?: "strategy" | "play" | "owner";
    strategyItemId?: number;
    /** The goal's own plan values (step 6, 10-19: typed columns and rows, never one JSON value): whether it runs on its own,
     *  the composed plan it is a month of, the gap it was lined up from, the starter it is and what that left out. */
    autopilot?: boolean;
    composition?: Composition;
    autoProposed?: { subgoal: string; gap: string };
    starter?: { subgoal: string; omitted: Omission[] };
    status?: "active" | "proposed";
    /** Created but not started, every move stays `todo` until the owner presses Start. */
    startsIdle?: boolean;
    /** The written plan it is made from, by its key (demoPlans DEMO_PLANS), and a research goal's subject (g10c). */
    presetKey?: string | null;
    topic?: string | null;
  },
): Promise<MissionState | null> {
  const db = await getDb();
  if (!db) return null;

  const title = goalTitle(input.title);
  if (!title) return null;

  const seeds = input.moves
    .map((m) => ({
      title: (m.title || "").trim().slice(0, 500),
      detail: (m.detail || "").trim() || null,
      agent: m.agent ?? null,
      tacticKey: (m.tacticKey || "").trim().slice(0, 160) || null,
      planStep: m.planStep ?? null,
    }))
    .filter((m) => m.title);
  if (!seeds.length) return null;

  // Re-starting a goal you are already running should resume it, not reset it. The owner
  // pressing the same "Start" button twice (or reloading and pressing again) must not wipe
  // the work the crew already did.
  const running = await listMissions(businessId);
  const existing = running.find((s) => sameMission(s.mission.title, title));
  if (existing) return existing;


  const status = input.status ?? "active";
  // The goal through its own store (2.10 B, goal): its facts checked and logged, its other columns beside.
  const goalStore = storeOf(GOAL);
  const row = madeRow<typeof missions.$inferSelect>(goalStore, await goalStore.add(businessId, {
      title,
      goal: input.goal?.trim() || null,
      source: input.source || "strategy", // rule4-ok: the caller's argument, the starting source written when created
      strategyItemId: input.strategyItemId ?? null,
      autopilot: input.autopilot ?? null,
      composedGoal: input.composition?.goal ?? null,
      composedVertical: input.composition?.vertical ?? null,
      composedMonthIndex: input.composition?.monthIndex ?? null,
      proposedSubgoal: input.autoProposed?.subgoal ?? null,
      proposedGap: input.autoProposed?.gap ?? null,
      starterSubgoal: input.starter?.subgoal ?? null,
      presetKey: input.presetKey ?? null,
      topic: input.topic ?? null,
      status,
    }));
  if (!row) return null;
  // The composed plan's months and a starter's left-out tactics, each a row of the goal's own.
  const months = input.composition?.months ?? [];
  for (let position = 0; position < months.length; position++) {
    const m = months[position];
    madeRow(storeOf(GOAL_PLAN_MONTH), await storeOf(GOAL_PLAN_MONTH).add(businessId, { missionId: row.id, position, tacticKeys: m.tacticKeys }));
  }
  const omitted = input.starter?.omitted ?? [];
  for (let position = 0; position < omitted.length; position++) {
    const o = omitted[position];
    madeRow(storeOf(GOAL_OMITTED_TACTIC), await storeOf(GOAL_OMITTED_TACTIC).add(businessId, {
      missionId: row.id, position, tacticKey: o.key, title: o.title.slice(0, 512), reason: o.reason, detail: o.detail,
      doneAt: o.at ? new Date(o.at) : null, goalId: o.goalId ?? null,
    }));
  }

  // Each step through the goal step's store (G3.15), its line on the record of changes with it.
  for (const step of seeds.map((m, i) => ({
      missionId: row.id,
      businessId,
      n: i + 1,
      title: m.title,
      detail: m.detail,
      // The crew member this step will belong to: the owner of the tool it names
      // (corrected from real actions when the move completes). No tool, no label.
      agentType: m.agent ?? agentForMove(m.tacticKey),
      tacticKey: m.tacticKey,
      planStep: m.planStep,
      // The first move of an ACTIVE mission starts as `doing`, the owner pressed Start, so
      // the crew is on it as of this turn. A `proposed` mission executes nothing, so all its
      // moves stay `todo` until approval.
      //
      // ⚠️ …and `startsIdle` is the third case. Creating a goal from the dashboard no longer
      // runs it: the owner reads the plan and presses Start. Marking move 1 "doing" at
      // creation put a Working badge on a step nobody had started, which is the kind of
      // small lie that makes the whole progress display untrustworthy. `beginMove` marks it
      // when the runner genuinely picks it up.
      status: status === "active" && i === 0 && !input.startsIdle ? "doing" : "todo",
      startedAt: status === "active" && i === 0 && !input.startsIdle ? new Date() : null,
    }))) await addStep(step);

  return await getMission(businessId, row.id);
}

/**
 * All running goals (active + proposed), newest first, active before proposed.
 * The Goals section renders exactly this list, every one of them.
 */
export async function listMissions(businessId: number): Promise<MissionState[]> {
  const rows = (await rowsOf<Mission>(GOAL, businessId, { status: ["active", "proposed"] })).sort((a, b) => laterFirst(a.startedAt, b.startedAt));
  if (!rows.length) return [];
  const byMission = await stepsOf(businessId, rows.map((r) => r.id));
  const states = await withPlanValues(businessId, rows.map((r) => buildState(r, byMission.get(r.id) ?? [])));
  // Active goals first (they have work in flight); proposed ones await a yes at the end.
  return states.sort((a, b) => Number(a.mission.status === "proposed") - Number(b.mission.status === "proposed"));
}

/**
 * Goals that are over: finished, or dropped.
 *
 * `listMissions` deliberately shows only what is live, because the Goals section is a
 * worklist and a worklist full of finished work is a worse worklist. But that meant every
 * goal an owner ever completed simply vanished, no record that the crew had done it, and
 * no way to look back at what it produced. This is that record, kept separate so it can
 * never crowd the live list.
 *
 * Most recently ended first, since that is the one being looked for.
 */
export async function listPastMissions(businessId: number): Promise<MissionState[]> {
  const rows = (await rowsOf<Mission>(GOAL, businessId, { status: ["done", "abandoned"] }))
    .sort((a, b) => laterFirst(a.finishedAt, b.finishedAt) || laterFirst(a.startedAt, b.startedAt));
  if (!rows.length) return [];
  const byMission = await stepsOf(businessId, rows.map((r) => r.id));
  return withPlanValues(businessId, rows.map((r) => buildState(r, byMission.get(r.id) ?? [])));
}

/**
 * THE GOALS' STEPS, READ THROUGH THEIR CONTRACT (GOAL_STEP): this business's, none taken off, each goal's in their order
 * (1 first). Throws when unread.
 */
async function stepsOf(businessId: number, missionIds: number[]): Promise<Map<number, MissionMove[]>> {
  const steps = (await rowsOf<MissionMove>(GOAL_STEP, businessId, { missionId: missionIds })).sort((a, b) => a.n - b.n);
  const byMission = new Map<number, MissionMove[]>();
  for (const m of steps) {
    const list = byMission.get(m.missionId) ?? [];
    list.push(m);
    byMission.set(m.missionId, list);
  }
  return byMission;
}

/** A moment descending as the database orders it: none first, then the latest. */
function laterFirst(a: Date | null, b: Date | null): number {
  if (a == null || b == null) return a == null && b == null ? 0 : a == null ? -1 : 1;
  return b.getTime() - a.getTime();
}

/** One goal by id, scoped to the business. */
export async function getMission(businessId: number, missionId: number): Promise<MissionState | null> {
  const mission = await rowOf<Mission>(GOAL, businessId, missionId);
  if (!mission) return null;
  const moves = (await stepsOf(businessId, [mission.id])).get(mission.id) ?? [];
  return (await withPlanValues(businessId, [buildState(mission, moves)]))[0]!;
}

/** Approve an AI-proposed goal: proposed → active, first open move picks up. */
export async function approveMission(businessId: number, missionId: number): Promise<MissionState | null> {
  const db = await getDb();
  if (!db) return null;

  const state = await getMission(businessId, missionId);
  if (!state || state.mission.status !== "proposed") return null;

  await writeGoal(businessId, missionId, { status: "active", startedAt: new Date() });
  const first = state.moves.find((m) => m.status === "todo");
  if (first) await beginMove(businessId, first.id);
  return getMission(businessId, missionId);
}

/** Two titles name the same mission if they match once punctuation and case are ignored. */
export function sameMission(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); // parse-only: whole-title equality ignoring case and punctuation (a double-pressed Start), no word read
  return norm(a) === norm(b);
}

/** The active mission and its moves, or null when the crew is between missions. */
export async function getActiveMission(businessId: number): Promise<MissionState | null> {
  const [mission] = (await rowsOf<Mission>(GOAL, businessId, { status: ["active"] })).sort((a, b) => laterFirst(a.startedAt, b.startedAt));
  if (!mission) return null;
  const moves = (await stepsOf(businessId, [mission.id])).get(mission.id) ?? [];
  return (await withPlanValues(businessId, [buildState(mission, moves)]))[0]!;
}

/**
 * THE GOALS' PLAN VALUES, READ FROM THEIR OWN ROWS (step 6, 10-19): a starter's left-out tactics (goalOmittedTactics) and
 * each research step's decision brief (its typed columns and goalStepBriefLines), put on the states as they are read.
 * Throws when unread, as the goals' own read does.
 */
async function withPlanValues(businessId: number, states: MissionState[]): Promise<MissionState[]> {
  if (!states.length) return states;
  const starterIds = states.filter((s) => s.mission.starterSubgoal != null).map((s) => s.mission.id);
  const briefMoves = states.flatMap((s) => s.moves.filter((m) => m.briefVerdict != null));
  const omitted = starterIds.length
    ? (await rowsOf<typeof goalOmittedTactics.$inferSelect>(GOAL_OMITTED_TACTIC, businessId, { missionId: starterIds })).sort((a, b) => a.missionId - b.missionId || a.position - b.position)
    : [];
  const lines = briefMoves.length
    ? (await rowsOf<BriefLine>(GOAL_STEP_BRIEF_LINE, businessId, { moveId: briefMoves.map((m) => m.id) })).sort((a, b) => a.moveId - b.moveId || a.position - b.position)
    : [];
  return states.map((s) => {
    const mine = omitted.filter((o) => o.missionId === s.mission.id).map((o): Omission => ({
      key: o.tacticKey, title: o.title, reason: o.reason as Omission["reason"], detail: o.detail,
      ...(o.doneAt ? { at: o.doneAt.toISOString() } : {}), ...(o.goalId != null ? { goalId: o.goalId } : {}),
    }));
    const briefs: Record<number, DecisionBrief> = {};
    for (const m of s.moves) {
      const b = briefOf(m, lines.filter((l) => l.moveId === m.id));
      if (b) briefs[m.id] = b;
    }
    return { ...s, ...(mine.length ? { omitted: mine } : {}), ...(Object.keys(briefs).length ? { briefs } : {}) };
  });
}

type BriefLine = typeof goalStepBriefLines.$inferSelect;

/** A step's decision brief from its typed columns and its lines, or null when it has none. Pure. */
export function briefOf(m: MissionMove, lines: BriefLine[]): DecisionBrief | null {
  const verdict = m.briefVerdict === "go" || m.briefVerdict === "not_yet" || m.briefVerdict === "go_if" ? m.briefVerdict : null;
  const confidence = m.briefConfidence === "solid" || m.briefConfidence === "thin" ? m.briefConfidence : null;
  if (!verdict || !confidence || !m.briefHeadline) return null;
  return {
    verdict, headline: m.briefHeadline, confidence,
    numbers: { ...(m.briefSetup ? { setup: m.briefSetup } : {}), ...(m.briefPrice ? { price: m.briefPrice } : {}), ...(m.briefBreakEven ? { breakEven: m.briefBreakEven } : {}) },
    wouldChange: m.briefWouldChange ?? [],
    nextMoves: m.briefNextMoves ?? [],
    reasons: lines.filter((l) => l.part === "reason" && l.fromStep != null).map((l) => ({ text: l.text, from: l.fromStep! })),
    blockers: lines.filter((l) => l.part === "blocker").map((l) => ({ text: l.text, ...(l.level ? { level: l.level } : {}) })),
    stepSummaries: lines.filter((l) => l.part === "summary" && l.fromStep != null).map((l) => ({ from: l.fromStep!, text: l.text })),
    tiles: lines.filter((l) => l.part === "tile" && l.fromStep != null && l.label != null).map((l) => ({ value: l.text, label: l.label!, ...(l.sub ? { sub: l.sub } : {}), from: l.fromStep! })),
  };
}

/** A decision brief as its step's typed columns and its lines, in the brief's order: reasons, blockers, step lines, tiles. Pure. */
function briefValues(b: DecisionBrief): { columns: Partial<typeof missionMoves.$inferInsert>; lines: Array<Omit<BriefLine, "id" | "businessId" | "moveId" | "createdAt" | "replacedAt">> } {
  const lines = [
    ...b.reasons.map((r) => ({ part: "reason", text: r.text, fromStep: r.from, level: null, label: null, sub: null })),
    ...b.blockers.map((x) => ({ part: "blocker", text: x.text, fromStep: null, level: x.level ?? null, label: null, sub: null })),
    ...b.stepSummaries.map((x) => ({ part: "summary", text: x.text, fromStep: x.from, level: null, label: null, sub: null })),
    ...b.tiles.map((t) => ({ part: "tile", text: t.value, fromStep: t.from, level: null, label: t.label, sub: t.sub ?? null })),
  ].map((l, position) => ({ ...l, position }));
  return {
    columns: {
      briefVerdict: b.verdict, briefHeadline: b.headline, briefConfidence: b.confidence,
      briefSetup: b.numbers.setup ?? null, briefPrice: b.numbers.price ?? null, briefBreakEven: b.numbers.breakEven ?? null,
      briefWouldChange: b.wouldChange, briefNextMoves: b.nextMoves,
    },
    lines,
  };
}

/** A composed plan's months, in order, for one goal (goalPlanMonths). Throws when unread. */
export async function planMonthsOf(businessId: number, missionId: number): Promise<string[][]> {
  const rows = (await rowsOf<typeof goalPlanMonths.$inferSelect>(GOAL_PLAN_MONTH, businessId, { missionId: [missionId] })).sort((a, b) => a.position - b.position);
  return rows.map((r) => r.tacticKeys);
}

export function buildState(mission: Mission, moves: MissionMove[]): MissionState {
  // Clean the title on the way OUT as well as on the way in. `startMission` normalises new
  // goals, but goals created before that existed are already in the database wearing a full
  // sentence, and they are exactly the ones on screen today. `goalTitle` is pure and
  // idempotent, so running it here costs nothing and re-titles the old rows everywhere they
  // are displayed, without a migration that would rewrite the owner's own words in place.
  mission = { ...mission, title: goalTitle(mission.title) || mission.title };
  const open = moves.filter((m) => m.status !== "done" && m.status !== "skipped");

  // `doing` means the crew is executing this move ON THIS TURN, not "it is scheduled
  // next". Getting that wrong produced a card that said "Next: move 3" while move 2 sat
  // untouched, and a Continue button whose move number then matched nothing.
  const active = open.find((m) => m.status === "doing") || null;
  const blocked = open.find((m) => m.status === "blocked") || null;
  const upNext = open.find((m) => m.status === "todo") || null;

  const current = active || blocked || upNext;
  // What the Continue button offers. Never a move past a block: a held approval must stay
  // the one thing on screen, and burying it under later work is how sends got forgotten.
  // Otherwise it is simply the move we are on, the in-flight one if a turn left it
  // unfinished, else the first that hasn't started.
  const next = blocked ? null : active || upNext;

  return {
    mission,
    moves,
    current,
    next,
    doneCount: moves.filter((m) => m.status === "done").length,
    totalCount: moves.length,
  };
}

/**
 * Close out a move with the evidence that closed it.
 *
 * `result` is what the owner will read on the card, so it must describe something that
 * exists, "Drafted the Early Bird flyer and a Facebook post", not "Launched Early Bird".
 */
export async function completeMove(businessId: number, moveId: number, result: string, actions: string[] = [], card?: unknown): Promise<void> {
  const db = await getDb();
  if (!db) return;
  // Real actions are ground truth for attribution, they overwrite the seed-time guess.
  const realAgent = agentForActions(actions);
  await writeStep(businessId, moveId, {
      status: "done",
      result,
      actionNames: actions.length ? actions : null,
      ...(realAgent ? { agentType: realAgent } : {}),
      // The step's result card, when its action produced one, see missionMoves.card.
      ...(card !== undefined ? { card: card as never } : {}),
      doneAt: new Date(),
      blockedReason: null, blockKind: null,
    });
}

/** Park a move on the owner. It stays current so the block cannot quietly scroll away. */
/**
 * The owner approved the send a move was waiting on, finish that move.
 *
 * ⚠️ Without this the demo's own climax goes nowhere. A run ends with one step blocked on
 * "Waiting for you to approve the send". The owner presses Send, seven emails go out, and
 * the goal sits at 4 of 5 for ever, still saying it is waiting for approval it already got.
 * Nothing notices, nothing closes, nothing says what comes next.
 *
 * Finds the blocked move for this business, records what actually happened on it, and closes
 * the goal if that was the last one open. Returns the mission so the caller can report.
 */
/**
 * ONE GOAL STEP DONE, BY ITS ID (New feature 32): a step held for the owner's yes ran on it.
 * Only a step still open (blocked, doing, to do) is closed; the goal closes when it was the
 * last one open. completeBlockedSend below closes the first blocked step of the business,
 * which is right only when there is one.
 */
export async function completeMoveById(businessId: number, moveId: number, result: string): Promise<MissionState | null> {
  const move = await rowOf<MissionMove>(GOAL_STEP, businessId, moveId);
  if (!move || move.status === "done" || move.status === "skipped") return null;
  await writeStep(businessId, move.id, { status: "done", result, blockedReason: null, blockKind: null, doneAt: new Date() });
  const state = await getMission(businessId, move.missionId);
  if (state && !state.moves.some((m) => m.status === "todo" || m.status === "doing" || m.status === "blocked")) {
    await endMission(businessId, state.mission.id, "done");
    await rolloverComposedPlan(businessId, state.mission);
    return await getMission(businessId, move.missionId);
  }
  return state;
}

export async function completeBlockedSend(
  businessId: number,
  result: string,
): Promise<MissionState | null> {
  const [move] = (await rowsOf<MissionMove>(GOAL_STEP, businessId, {}, { where: [eq(missionMoves.status, "blocked")] })).sort((a, b) => a.n - b.n);
  if (!move) return null;

  await writeStep(businessId, move.id, { status: "done", result, blockedReason: null, blockKind: null, doneAt: new Date() });

  const state = await getMission(businessId, move.missionId);
  // Every move resolved → the goal is finished. An owner who cleared the last approval
  // should not have to come back and close it by hand.
  if (state && !state.moves.some((m) => m.status === "todo" || m.status === "doing" || m.status === "blocked")) {
    await endMission(businessId, state.mission.id, "done");
    // A month that ends on an approved send still rolls the composition forward.
    await rolloverComposedPlan(businessId, state.mission);
    return await getMission(businessId, move.missionId);
  }
  return state;
}

/**
 * WHAT KIND OF BLOCK (g10c, 10-17), typed by the code that blocks the move, never read from the reason's words:
 *   approval  a send or a held step waiting for his yes: the only kind that parks a goal (autopilot.deriveQueue)
 *   owner     the owner's own step, or the step handed back to him
 *   unbuilt   a step the crew cannot do yet
 *   refused   a tool refused it unattended, with its reason
 *   brief     a research goal's decision brief, his to decide on
 */
export const BLOCK_KINDS = ["approval", "owner", "unbuilt", "refused", "brief"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export async function blockMove(businessId: number, moveId: number, kind: BlockKind, reason: string, brief?: DecisionBrief): Promise<void> {
  // `reason` is the glance line, the goal card, the timeline and the orchestrator prompt
  // all print it raw, so it stays short. A research brief travels in its own typed columns and lines (step 6).
  if (!brief) {
    await writeStep(businessId, moveId, { status: "blocked", blockKind: kind, blockedReason: reason });
    return;
  }
  const { columns, lines } = briefValues(brief);
  await inOneTransaction(businessId, async () => {
    if (!(await writeStep(businessId, moveId, { status: "blocked", blockKind: kind, blockedReason: reason, ...columns }))) return;
    // Each line through the brief line's own store (2.10 B; entities/childSync.ts): written over at its place where it differs, the
    // lines past its end marked replaced (kept, rule 5).
    await syncChildRows(storeOf(GOAL_STEP_BRIEF_LINE), businessId, "moveId", moveId,
      lines.sort((a, b) => a.position - b.position).map((l) => ({ part: l.part, text: l.text, fromStep: l.fromStep, level: l.level, label: l.label, sub: l.sub })),
      {}, "a step's brief lines");
  });
}

/**
 * The owner ticking a step off, or putting it back.
 *
 * WHY THIS EXISTS: nothing in the product could change a step's status except the
 * orchestrator finishing that step itself. So a move the owner did in real life (claiming
 * their Google listing, ringing a venue) sat on "Needs your review" for ever, and there was
 * no way to say "done, move on". `completeMove` existed but takes a bare moveId with no
 * ownership check, so it is not safe to expose; this is the scoped version.
 *
 * Ticking also CLEARS `blockedReason`, which is what actually retires the amber badge.
 *
 * Two cascades, both of which were bugs when skipMove had to learn them:
 *   - ticking the last open step finishes the goal, rather than leaving it "active" with
 *     nothing left to do and a tracker that refuses to get out of the way;
 *   - un-ticking a step on a finished goal REOPENS the goal, or the owner would correct a
 *     mistake and find the goal still filed as done.
 *
 * The result line says who did it. "Marked done by you" is the honest receipt, everywhere
 * else `result` is evidence written from what actually executed, and a step the crew never
 * ran must not read as though it had.
 */
export async function setMoveDoneByOwner(
  businessId: number,
  moveId: number,
  done: boolean,
): Promise<MissionState | null> {
  const db = await getDb();
  if (!db) return null;

  const move = await rowOf<MissionMove>(GOAL_STEP, businessId, moveId);
  if (!move) return null;

  await writeStep(businessId, moveId,
    done
      ? { status: "done", doneAt: new Date(), result: "Marked done by you", blockedReason: null, blockKind: null }
      : { status: "todo", doneAt: null, result: null, blockedReason: null, blockKind: null });

  const after = await getMission(businessId, move.missionId);
  if (!after) return null;

  if (done && !after.current) {
    await endMission(businessId, after.mission.id, "done");
    // Owner-heavy months end exactly here, ticking the last step must propose month N+1.
    await rolloverComposedPlan(businessId, after.mission);
    return getMission(businessId, move.missionId);
  }
  if (!done && after.current && after.mission.status === "done") {
    await writeGoal(businessId, after.mission.id, { status: "active", finishedAt: null });
    return getMission(businessId, move.missionId);
  }
  return after;
}

export async function skipMove(businessId: number, moveId: number): Promise<void> {
  const move = await rowOf<MissionMove>(GOAL_STEP, businessId, moveId);
  if (!move) return;
  await writeStep(businessId, moveId, { status: "skipped", doneAt: new Date() });

  // Skipping the LAST open move ends the mission. Without this it stayed "active" with
  // nothing left to do, so every later turn still carried a tracker reading "That's all of
  // it", a finished thing that refused to get out of the way. Looked up via the move's
  // own mission, not "the active one", with several goals running they can differ.
  const after = await getMission(businessId, move.missionId);
  if (after && !after.current) {
    await endMission(businessId, after.mission.id, "done");
    await rolloverComposedPlan(businessId, after.mission);
  }
}

/**
 * The composed-plan rollover, a month of a composed monthly plan just finished, so the
 * next month proposes itself (server/planComposer.ts). Months 2+ of a composition live
 * only in the finished mission's own plan (its composed* columns and goalPlanMonths), so this is the ONE place they
 * become missions.
 *
 * One helper, called from BOTH paths that mark a mission done in the normal flow:
 * advanceMission's completion branch (the crew finished the last move) and skipMove's
 * last-move path (the owner skipped their way to the end). Fail-soft by construction -
 * a rollover that cannot happen (cap full, malformed context, planComposer throwing)
 * must never break the turn that finished the month; the composer logs, and the owner's
 * remedy is to free a slot and re-compose the remaining months.
 *
 * Dynamic import on purpose: planComposer imports startMission from THIS file, so a
 * static import here would be a require cycle. The cheap typed check keeps the import
 * (first call only, modules cache) off the path of every ordinary goal completion.
 *
 * EXTENDED for the Autopilot Queue (PLAN-autopilot-queue.md §4): after the composed
 * rollover has had its say, the same helper tries to auto-propose a STARTER goal, so
 * every done-path feeds the loop through this one function instead of five new calls.
 * Order matters: if the rollover proposed month N+1, the auto-propose sees a proposed
 * goal waiting and correctly stands down; only a genuinely free slot gets filled.
 */
async function rolloverComposedPlan(businessId: number, mission: Mission): Promise<void> {
  if (mission.composedMonthIndex != null) {
    try {
      const { proposeNextComposedMonth } = await import("./planComposer");
      await proposeNextComposedMonth(businessId, mission);
    } catch (e: unknown) {
      console.error("[Composer] rollover failed (fail-soft):", (e as { message?: string })?.message ?? e);
    }
  }
  await autoProposeStarterGoal(businessId);
}

/**
 * Auto-propose on a free slot, the loop refills itself (PLAN-autopilot-queue.md §4).
 *
 * A goal just finished. If the slot it freed is genuinely free, under the cap, with NO
 * proposed goal already waiting, read the account assessor's ranked gaps and line up a
 * starter goal from the top gap's subgoal: status `proposed`, so it occupies the slot
 * and executes NOTHING until the owner approves it. Never re-proposes a subgoal the
 * owner abandoned in the last 30 days (recentMissions titles + the typed marker the
 * proposal itself plants, see planComposer.recentlyAbandonedSubgoals).
 *
 * Fail-soft by construction, same contract as the composed rollover above: a proposal
 * that cannot happen must never break the turn that finished the goal.
 */
async function autoProposeStarterGoal(businessId: number): Promise<void> {
  try {
    const running = await listMissions(businessId);
    // One proposal at a time. A second card while the first awaits a yes is nagging.
    if (running.some((s) => s.mission.status === "proposed")) return;

    const { recentlyAbandonedSubgoals, starterProposal } = await import("./planComposer");
    const { assessAccount } = await import("./accountState");
    const recent = await recentMissions(businessId, 12);
    const blocked = recentlyAbandonedSubgoals(recent);
    // Flags too, not just gaps: the gap picks the SUBGOAL, the flags pick the TACTICS for
    // this account (rankTacticsForAccount), so an auto-proposed goal is as state-aware
    // as a clicked one.
    const { gaps, flags } = await assessAccount(businessId);
    // The vertical gate applies here too, passing undefined offered a venue the dental
    // and garage rows. Resolved from the owner's words the same way the clicked path does.
    const { getBusinessById } = await import("./db");
    const { resolveVertical } = await import("./verticals");
    const bizRow = await getBusinessById(businessId);
    const pick = starterProposal(gaps, blocked, bizRow ? resolveVertical(bizRow as never).key : undefined, flags);
    if (!pick) return;

    const state = await startMission(businessId, {
      title: pick.seed.title,
      goal: pick.seed.goal,
      moves: pick.seed.moves,
      source: "strategy",
      status: "proposed",
      // The abandon-guard marker: if the owner drops this proposal, the subgoal stays
      // off the menu for ABANDON_COOLDOWN_DAYS even if the title gets reworded later.
      autoProposed: { subgoal: pick.subgoal, gap: pick.gapKey },
    });
    if (state && state.mission.status === "proposed") {
      console.log(
        `[Autopilot] lined up "${state.mission.title}" for business ${businessId} (from gap "${pick.gapKey}"), waiting for approval`,
      );
    }
  } catch (e: unknown) {
    console.error("[Autopilot] auto-propose failed (fail-soft):", (e as { message?: string })?.message ?? e);
  }
}

/**
 * Flip one goal's autopilot flag, the owner's per-goal opt-in for the background drain
 * (server/autopilot.ts). Kept in its own typed column (missions.autopilot; step 6), so a composed plan and the
 * auto-propose marker are never touched by it. Scoped to the business, and only live goals, rewriting a finished
 * goal's flag is rewriting history for no reader.
 */
export async function setMissionAutopilot(businessId: number, missionId: number, on: boolean): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const state = await getMission(businessId, missionId);
  if (!state || (state.mission.status !== "active" && state.mission.status !== "proposed")) return false;
  await writeGoal(businessId, state.mission.id, { autopilot: on });
  return true;
}

/** Pick up a move, the crew is on it as of now. */
export async function beginMove(businessId: number, moveId: number): Promise<void> {
  await writeStep(businessId, moveId, { status: "doing", startedAt: new Date(), blockedReason: null, blockKind: null });
}

/**
 * A step begun and then not run (the model could not be reached) goes back to waiting its turn.
 * Only a step still marked as being done: one finished, skipped or blocked since is left alone.
 */
export async function resetMove(businessId: number, moveId: number): Promise<void> {
  // Only while it is still being done, checked under the step's own lock by its store.
  await writeStep(businessId, moveId, { status: "todo", startedAt: null }, (status) => status === "doing");
}

/** Finish or abandon the whole mission. */
export async function endMission(businessId: number, missionId: number, status: "done" | "abandoned"): Promise<void> {
  const db = await getDb();
  if (!db) return;
  if (!(await writeGoal(businessId, missionId, { status, finishedAt: new Date() }))) return;
  // A goal the owner ABANDONS takes its recurring jobs with it (server/recurringJobs.ts) -
  // "stop this goal" must not leave a monthly newsletter still firing. A goal that FINISHES
  // keeps them: the standing job is what the goal was for, and it stays cancellable in the
  // Scheduler. Taken off the list (marked removed, kept: rule 5) rather than marked done, so the Upcoming list reads
  // true; each through the task's store.
  if (status === "abandoned") {
    const armed = await db.select({ id: tasks.id, title: tasks.title, businessId: tasks.businessId }).from(tasks)
      .where(and(eq(tasks.missionId, missionId), eq(tasks.status, "pending"), isNotNull(tasks.scheduledActionName), isNull(tasks.removedAt)));
    const stopped: typeof armed = [];
    for (const t of armed) if (await removeTask(t.businessId, t.id)) stopped.push(t);
    if (stopped.length) {
      console.log(`[Mission] #${missionId} abandoned, stopped ${stopped.length} recurring job(s): ${stopped.map((t) => t.title).join(", ")}`);
      await insertFeedItem({
        businessId: stopped[0].businessId, feedType: "task_update", agentType: "system",
        content: `⏹️ Stopped ${stopped.length === 1 ? `the "${stopped[0].title}" job` : `${stopped.length} repeating jobs (${stopped.map((t) => t.title).join(", ")})`}, the goal it belonged to was ended.`,
        metadata: { scheduled: true, stopped: stopped.map((t) => t.id) }, missionId,
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }
  }
}

/**
 * Advance the mission from what a turn ACTUALLY did.
 *
 * Called once per turn, after execution. The rules, in order:
 *
 *   1. A held approval blocks the current move. Nothing was sent, so nothing is done, and
 *      the owner needs to see exactly what is waiting on them.
 *   2. Real actions with real artifacts complete the current move and start the next.
 *   3. A turn that executed nothing leaves the mission untouched. Asking a question is not
 *      progress, and letting it advance was how "step 1 done" used to appear over an empty
 *      chat reply.
 *
 * Returns the state to render, plus whether this turn moved the needle.
 */
export async function advanceMission(
  businessId: number,
  turn: { actions: string[]; notes: string[]; held: boolean; card?: unknown },
  missionId?: number,
  /**
   * The move this turn was actually executing.
   *
   * ⚠️ Without this, a run credits the wrong step, or no step at all.
   *
   * `current` is the first unfinished move, and a move BLOCKED on an approval stays
   * current for as long as the owner hasn't clicked. Observed on a live six-step run:
   * move 2 raised a send confirmation, so from then on every later step was measured
   * against move 2. Steps 3 to 6 built a landing page, an offer, a facebook post and an
   * email campaign, and the goal still read "1 of 6 done", because the cursor never
   * moved off the blocked step and `advanceMission` kept re-examining it.
   *
   * The turn knows which move it ran. Use it.
   */
  ranMoveN?: number,
): Promise<{ state: MissionState | null; advanced: boolean; completed: MissionMove | null }> {
  // With several goals running, the turn says WHICH goal it was executing (`missionId`
  // travels with `missionMove` on the chat input). No missionId = the newest active one,
  // which keeps single-goal behaviour byte-identical.
  const read = () => (missionId ? getMission(businessId, missionId) : getActiveMission(businessId));
  const state = await read();
  if (!state || state.mission.status !== "active" || !state.current) {
    return { state, advanced: false, completed: null };
  }

  // The move this turn ran, falling back to the cursor for callers that don't say.
  const move = (ranMoveN !== undefined && state.moves.find((m) => m.n === ranMoveN)) || state.current;
  // Already finished, a repeat or a late-landing turn must not re-credit or re-block it.
  if (move.status === "done" || move.status === "skipped") {
    return { state, advanced: false, completed: null };
  }

  if (turn.held) {
    await blockMove(businessId, move.id, "approval", "Waiting for you to approve the send.");
    return { state: await read(), advanced: false, completed: null };
  }

  // Only actions that leave something behind count. A turn that merely re-read the business
  // profile or answered a question has not finished a move.
  const substantive = turn.actions.filter((a) => !PASSIVE_ACTIONS.has(a));
  if (!substantive.length) return { state, advanced: false, completed: null };

  const result = summariseTurn(turn.notes, substantive);
  await completeMove(businessId, move.id, result, substantive, turn.card);

  // The next move is deliberately NOT started here. `doing` has to mean "executing on this
  // turn", if completing move 1 also flipped move 2 to `doing`, the card would say move 2
  // was under way when nothing had happened, and would then offer move 3 as what's next.
  // That is exactly what it did: "Next: pitch nearby creators" while the jam sessions move
  // sat untouched. A move starts when a turn actually picks it up.
  const after = await read();

  // Every move settled, the mission is over.
  //
  // The finished state is returned DIRECTLY rather than re-read. `getActiveMission` only
  // returns missions with status "active", so re-reading after ending one yields null, and
  // the completion turn, the single moment that most needs to say "that's all three moves
  // done", was the one turn that rendered no card at all. It looked like the feature simply
  // stopped working on the last step.
  if (after && !after.current) {
    await endMission(businessId, after.mission.id, "done");
    // A composed month that just finished proposes the next one, see the helper.
    await rolloverComposedPlan(businessId, after.mission);
    return {
      state: { ...after, mission: { ...after.mission, status: "done", finishedAt: new Date() } },
      advanced: true,
      completed: move,
    };
  }

  return { state: after, advanced: true, completed: move };
}

/**
 * Actions that read or annotate rather than produce. Completing a move on one of these
 * would let "look up my profile" tick off "Launch Early Bird sessions".
 */
const PASSIVE_ACTIONS = new Set([
  "update_knowledge_base",
]);

/** One line describing what a turn produced, built from the execution notes themselves. */
export function summariseTurn(notes: string[], actions: string[]): string {
  const clean = notes.map((n) => n.trim()).filter(Boolean);
  // Whole (the owner's rule 1, 10-19): it was cut at 2,000 characters with "…".
  if (clean.length) return clean.join(" · ");
  return actions.map(humanAction).join(", ") || "Done.";
}

function humanAction(a: string): string {
  return a.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()); // parse-only: our own snake_case key shown as words
}

/**
 * What the answer card needs to render the mission tracker and its continuation buttons.
 *
 * The prompt each button sends is built HERE, server-side, and carries the move title
 * verbatim. Letting the client compose it from display text is how "Start phase 1" ended up
 * re-sending "give me an action plan to grow this business" and regenerating the strategy.
 */
export type MissionCard = {
  id: number;
  title: string;
  goal: string | null;
  /** active | proposed | done | abandoned, `proposed` renders "AI Generated · approve to run". */
  status: string;
  source: string;
  doneCount: number;
  totalCount: number;
  complete: boolean;
  /** The background drain runs this goal's steps on its own (missions.autopilot), the
   *  card shows the Autopilot chip while this is true. */
  autopilot: boolean;
  /** Born from the monthly plan composer (its composed month, missions.composedMonthIndex), the approve flow
   *  defaults its autopilot toggle ON for these, OFF for everything else. */
  composed: boolean;
  /** For a crew-composed starter: the playbook rows it left out and why (goalOmittedTactics),
   *  so the card can show "already covered for this account" under the steps. */
  omitted?: Array<{ key: string; title: string; reason: string; detail: string; at?: string; goalId?: number }>;
  moves: Array<{ id: number; n: number; title: string; status: string; agentType?: string | null; detail?: string | null; result?: string | null; blockedReason?: string | null; blockKind?: string | null }>;
  current: { n: number; title: string; detail?: string | null; status: string } | null;
  next: { n: number; title: string; detail?: string | null; prompt: string } | null;
};

export function missionCard(state: MissionState | null): MissionCard | null {
  if (!state) return null;
  const { mission, moves, current, next, doneCount, totalCount } = state;

  return {
    id: mission.id,
    title: mission.title,
    goal: mission.goal,
    status: mission.status,
    source: mission.source,
    doneCount,
    totalCount,
    complete: !current,
    autopilot: mission.autopilot === true,
    composed: mission.composedMonthIndex != null,
    omitted: state.omitted?.length ? state.omitted : undefined,
    moves: moves.map((m) => ({
      id: m.id,
      n: m.n,
      title: m.title,
      status: m.status,
      // Which crew member owns the step, the avatar on the timeline row.
      agentType: m.agentType,
      // `detail` travels so a move can be edited in place without a second round-trip to
      // fetch the text the owner is about to change.
      detail: m.detail,
      result: m.result,
      blockedReason: m.blockedReason,
      // What kind of block it is (approval | owner | unbuilt | refused | brief): the screens act on this, never the reason's words.
      blockKind: m.blockKind,
    })),
    current: current ? { n: current.n, title: current.title, detail: current.detail, status: current.status } : null,
    next: next ? { n: next.n, title: next.title, detail: next.detail, prompt: movePrompt(mission, next) } : null,
  };
}

/**
 * The message the "Do this next" button sends.
 *
 * States the mission and the move so the turn cannot mistake it for a fresh request, and
 * avoids the words "plan" and "strategy" entirely, those match PLAN_REQUEST_RE in
 * routers.ts and would regenerate the whole strategy instead of continuing this one.
 */
export function movePrompt(mission: Mission, move: MissionMove): string {
  return [
    `Continue "${mission.title}". Move ${move.n}: ${move.title}.`,
    move.detail ? move.detail : "",
    // say-ok: his own message, sent by his press of a button
    "Do whatever part of this you can do for me right now, then tell me what's left for me.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Stand the mission down, the owner is done with it, finished or not. */
export async function abandonActiveMission(businessId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const state = await getActiveMission(businessId);
  if (!state) return false;
  await endMission(businessId, state.mission.id, "abandoned");
  return true;
}

/** Recent finished missions, so the crew can say "we already did that" months later. */
export async function recentMissions(businessId: number, limit = 5): Promise<Mission[]> {
  // Every goal not running (any status but active, as written), latest finished first; the caller's count kept.
  return (await rowsOf<Mission>(GOAL, businessId, {}, { where: [ne(missions.status, "active")] }))
    .sort((a, b) => laterFirst(a.finishedAt, b.finishedAt)).slice(0, limit);
}

/**
 * Edit a move the crew hasn't finished.
 *
 * DONE moves are immutable. Their `result` is a record of what actually happened, a
 * campaign that went out, a flyer that exists, and letting the title drift away from the
 * evidence would turn the mission log into fiction. Editing the future is the point;
 * rewriting the past is not.
 */
export async function editMove(
  businessId: number,
  moveId: number,
  patch: { title?: string; detail?: string },
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const move = await rowOf<MissionMove>(GOAL_STEP, businessId, moveId);
  if (!move || move.status === "done") return false;

  const set: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim().slice(0, 500);
    if (!t) return false; // a nameless move is unrenderable and unexecutable
    set.title = t;
  }
  if (patch.detail !== undefined) set.detail = patch.detail.trim() || null;
  if (!Object.keys(set).length) return false;

  return writeStep(businessId, moveId, set);
}

/**
 * Add a move to the active mission.
 *
 * Appended at the end rather than inserted mid-list: `n` is referenced by pending
 * continuations and by the card's Continue button, so renumbering existing moves would
 * re-point a button the owner is about to press at different work.
 */
export async function addMove(
  businessId: number,
  input: { title: string; detail?: string },
  missionId?: number,
): Promise<boolean> {
  const state = missionId ? await getMission(businessId, missionId) : await getActiveMission(businessId);
  if (!state || (state.mission.status !== "active" && state.mission.status !== "proposed")) return false;

  const title = input.title.trim().slice(0, 500);
  if (!title) return false;

  const nextN = state.moves.reduce((max, m) => Math.max(max, m.n), 0) + 1;
  await addStep({
    missionId: state.mission.id,
    businessId,
    n: nextN,
    title,
    detail: input.detail?.trim() || null,
    // A step the owner typed names no tool, so it has no agent label until it runs.
    agentType: null,
    status: "todo",
  });
  return true;
}

/** Stand down one specific goal, finished with it or not. */
export async function abandonMission(businessId: number, missionId: number): Promise<boolean> {
  const state = await getMission(businessId, missionId);
  if (!state || (state.mission.status !== "active" && state.mission.status !== "proposed")) return false;
  await endMission(businessId, missionId, "abandoned");
  return true;
}

/**
 * Remove a move outright.
 *
 * Distinct from skipping. Skipping records a decision the crew must respect, "the owner
 * passed on this, never suggest it again". Deleting says it was never the right move: it
 * leaves no trace and no instruction. A done move can't be deleted, for the same reason it
 * can't be edited.
 */
export async function removeMove(businessId: number, moveId: number): Promise<number | null> {
  const move = await rowOf<MissionMove>(GOAL_STEP, businessId, moveId);
  if (!move || move.status === "done") return null;

  // Marked, never deleted (rule 5, G3.14d): every read of the goal's steps leaves it out.
  wrote(await GOAL_STEP_STORE.remove(businessId, moveId));

  // ⚠️ RENUMBER. `n` is a POSITION, and deleting a row left a hole in it.
  //
  // Delete step 2 of five and the rest stay numbered 1, 3, 4, 5 while the total drops to
  // four, so the status line read "move 5 of 4", and the owner saw a goal claiming to be
  // on a step that is past its own end. Positions are re-packed to 1..N on every removal so
  // the number and the count can never disagree.
  //
  // Cheap by construction: a goal is capped at a handful of steps, and only the rows that
  // actually moved are written.
  const rest = (await stepsOf(businessId, [move.missionId])).get(move.missionId) ?? [];
  await Promise.all(
    rest.map((m, i) =>
      m.n === i + 1
        ? Promise.resolve()
        : writeStep(businessId, m.id, { n: i + 1 }),
    ),
  );

  // Deleting your way to the end finishes the goal, exactly as ticking the last step does.
  //
  // Without this, removing the last unfinished steps left a goal reading "1/1 · All steps
  // done" while still filed as active, nothing left to do, and no way to be rid of it
  // short of abandoning it, which says something different. `skipMove` already had this
  // cascade; deletion is the same situation reached by another route.
  //
  // Removing the LAST move entirely is not a finished goal, it is an empty one, that stays
  // active so the owner can add steps back rather than watching it silently complete.
  if (rest.length) {
    const after = await getMission(businessId, move.missionId);
    if (after && !after.current && after.mission.status === "active") {
      await endMission(businessId, after.mission.id, "done");
      // Same situation reached by another route: a composed month finished by deletion
      // still rolls the composition forward.
      await rolloverComposedPlan(businessId, after.mission);
    }
  }
  return move.missionId;
}
