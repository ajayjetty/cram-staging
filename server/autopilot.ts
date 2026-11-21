/**
 * The Autopilot Queue, a crew that is never idle.
 *
 * The owner's direction: "there should always be a queue of things
 * ready for the agents, because a business never stops marketing or managing its
 * customers." Until this file, one-off goal steps ran only when the owner pressed
 * Continue, the Start button promised "I'll work through it and only interrupt when
 * something needs you", and this is what makes that sentence true.
 *
 * Autonomy changes the PACE, never the PERMISSIONS. Every existing gate stays exactly:
 * approval holds still hold (a held send blocks the move, same as a chat turn), owner
 * steps still go to the owner, the find_partners spend gate still reads the step's own
 * wording, and a `proposed` goal still executes nothing until the owner approves it.
 *
 * THE MODEL
 *  - The queue is DERIVED, never managed: no new table, no rows to drift. A business's
 *    queue at any moment is each autopilot-enabled ACTIVE goal's next runnable step,
 *    computed from listMissions by `deriveQueue` (pure, tested).
 *  - The drain is a scheduler job with a GOVERNOR: daily step cap, local waking hours,
 *    and an env kill switch. Bounded per tick with a rotating cursor, like the growth
 *    loop, so cost per tick stays flat no matter how many accounts exist.
 *  - The step runs HEADLESS through the EXISTING per-step machinery: withTurnPayload +
 *    setTurnMission (lane stamping is AsyncLocalStorage, not chat-specific), beginMove →
 *    the one tool loop (or, for a step that needs no model, the chat's own goalStepTurn
 *    code) → the same exec handlers the chat path uses → advanceMission ticks on real artifacts. The handlers' own feed receipts land in the
 *    goal's lane, attributed to the step's agent, exactly as a chat turn's would.
 *
 * Recurring tactics stay with the scheduler jobs that already run them, nothing here
 * overlaps them. Deliberately NOT in v1: multi-step bursts, retry queues, cross-business
 * prioritisation, and autopilot for owner/ops-class steps (they block to humans by
 * definition, so the queue excludes the declared ones up front).
 */

import { backgroundWriteFailed } from "./notRead";
import { withBusinessScope } from "./tenant";
import { getActiveBusinesses, getActivityLogsByAction, getBusinessById, insertActivityLog } from "./db";
import { advanceMission, beginMove, blockMove, getMission, listMissions, resetMove, type MissionState } from "./missions";
import { planStepOf, type GoalOfStep } from "./demoPlans";
import { safeZone, hasZone, NO_TIME_ZONE } from "./timezone";
import { readTurnPayload, setTurnMission, withTurnPayload } from "./_core/turnPayload";
import { insertFeedItem } from "./db";
import { ACTION_AGENT } from "../shared/actionAgents";

// ─── Governor defaults, every one named, with the reason it sits where it does ──────

/** Autopilot steps one business gets per LOCAL day (attempts, not successes, a step
 *  that fails still counts, so a broken handler cannot hot-loop all day). Overridable
 *  via env AUTOPILOT_STEPS_PER_DAY; 3 is the plan's blessed default: enough to feel
 *  like a crew at work, small enough that a surprise costs one glance at the feed. */
export const AUTOPILOT_STEPS_PER_DAY = 3;

/** Work happens while the owner is awake to see it, 09:00 (inclusive) to 19:00
 *  (exclusive) in the BUSINESS's own timezone. An owner in Mumbai should never wake to
 *  a feed of things that happened at 3am their time. */
export const WAKING_START_HOUR = 9;
export const WAKING_END_HOUR = 19;

/** The activity-log action the cap counts. A varchar, not an enum member, on purpose -
 *  same no-migration reasoning as the rest of the action vocabulary. */
export const AUTOPILOT_LOG_ACTION = "autopilot_step";

/** Businesses one tick will drain, on a rotating cursor (the processGrowthLoop
 *  pattern), each costs a handful of reads plus at most ONE goal step. */
export const AUTOPILOT_BUSINESSES_PER_TICK = 3;

/** Only accounts whose owner signed in within a fortnight. Autonomous work for an
 *  abandoned signup is spend nobody will read; signing back in re-arms it next tick. */
export const AUTOPILOT_ACTIVE_DAYS = 14;

// ─── The queue: derived, never managed ───────────────────────────────────────────────

export type QueueItem = {
  businessId: number;
  missionId: number;
  missionTitle: string;
  moveId: number;
  /** The move's 1-based position, advanceMission credits by it (see ranMoveN). */
  n: number;
  title: string;
  detail: string | null;
};

/** Does this goal run on its own? Opt-in per goal via its typed column `missions.autopilot` (step 6). No flag = today's
 *  behaviour, unchanged. */
export function missionAutopilotOn(mission: { status: string; autopilot: boolean | null }): boolean {
  return mission.status === "active" && mission.autopilot === true;
}

/** A block that is a SEND or held step waiting for the owner's yes: the only kind that parks a goal. Read from the
 *  move's typed kind (missions.blockMove), never from the reason's words (g10c). */
export function isApprovalBlock(move: { blockKind?: string | null }): boolean {
  return move.blockKind === "approval";
}

/**
 * One business's queue: each autopilot-enabled ACTIVE goal's next runnable step, oldest
 * goal first (finish what was started before feeding what is new), then step order -
 * a stable order, so two ticks never disagree about what is next.
 *
 * A held APPROVAL parks the whole goal: the send must stay the one thing on screen, and
 * working past it is how sends got forgotten (see missions.buildState). The OWNER's own
 * step does not park it. Live, a 17-step goal reached "Claim your Google listing", blocked
 * with the instruction, and the crew's remaining six steps never ran, the owner was never
 * told the step was theirs to close, and nothing offered a way past it. Now the owner step
 * is queued once (so the runner posts its instruction and the card shows "I did it / not
 * now"), and after that the queue steps over it to the crew's next step.
 */
export function deriveQueue(states: MissionState[]): QueueItem[] {
  const items: QueueItem[] = [];
  const ordered = [...states].sort(
    (a, b) => new Date(a.mission.startedAt).getTime() - new Date(b.mission.startedAt).getTime(),
  );
  for (const s of ordered) {
    if (!missionAutopilotOn(s.mission)) continue;
    // A send waiting for the owner's yes parks the goal; an owner's step or an honest
    // "the crew can't do this one" does not.
    if (s.moves.some((m) => m.status === "blocked" && isApprovalBlock(m))) continue;
    const move = s.moves.find((m) => m.status === "todo" || m.status === "doing");
    if (!move) continue;
    items.push({
      businessId: s.mission.businessId,
      missionId: s.mission.id,
      missionTitle: s.mission.title,
      moveId: move.id,
      n: move.n,
      title: move.title,
      detail: move.detail,
    });
  }
  return items;
}

// ─── Governor predicates, pure, a clock and rows in, a verdict out ──────────────────

/** Ops kill switch, same escape-hatch pattern as DISABLE_BRIEFING_JOB. */
export function autopilotDisabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AUTOPILOT_DISABLED === "1";
}

/** The per-day cap, env-overridable. Anything unparseable falls back to the default -
 *  a typo in an env var must degrade to the blessed number, not to Infinity or 0. */
export function stepsPerDayCap(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.AUTOPILOT_STEPS_PER_DAY);
  return Number.isInteger(raw) && raw > 0 ? raw : AUTOPILOT_STEPS_PER_DAY;
}

/** The local calendar date ("2026-09-05") an instant falls on in `tz`, en-CA because
 *  its format IS ISO's date shape, so equality is date equality. */
function localDayKey(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/**
 * Has this business already had its autopilot steps TODAY, today in ITS OWN timezone,
 * the same local-day framing nowInZone/formatInZone give everything else. A UTC day
 * boundary would hand a Sydney business a fresh cap at 10am local and none after lunch.
 */
export function dailyCapReached(
  logs: Array<{ action: string; createdAt: Date | string }>,
  tz: string | null | undefined,
  now: Date = new Date(),
  cap: number = stepsPerDayCap(),
): boolean {
  // No zone on file: no step can be counted to a day of his, so the cap is held as reached (BUILD-1031 rule 4: never a default zone).
  if (!hasZone(tz)) return true;
  const zone = safeZone(tz);
  const today = localDayKey(now, zone);
  const runToday = logs.filter(
    (l) => l.action === AUTOPILOT_LOG_ACTION && localDayKey(new Date(l.createdAt), zone) === today,
  ).length;
  return runToday >= cap;
}

/** 09:00–19:00 in the business's own zone; with no zone on file it is never his waking hours (BUILD-1031 rule 4: never a default
 *  zone). Start inclusive, end exclusive: 09:00 works, 19:00 does not. */
export function withinWakingHours(tz: string | null | undefined, now: Date = new Date()): boolean {
  if (!hasZone(tz)) return false;
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: safeZone(tz), hour: "2-digit", hourCycle: "h23" }).format(now),
  );
  return hour >= WAKING_START_HOUR && hour < WAKING_END_HOUR;
}

// ─── The headless runner, one goal step, no chat turn ───────────────────────────────

export type HeadlessStepResult =
  | {
      ok: true;
      action: string;
      note: string;
      /** The step stopped at a human: an approval hold or an owner instruction. The move
       *  is blocked exactly as a chat turn would leave it, and the drain skips this goal
       *  until the owner clears it. */
      held: boolean;
      completedGoal: boolean;
    }
  | { ok: false; reason: string };

/**
 * Run ONE goal step headless, through the SAME machinery a chat move turn uses.
 *
 * The wrapper is withTurnPayload + setTurnMission, AsyncLocalStorage, so every feed row
 * the exec handler writes is stamped into this goal's lane without a chat request in
 * sight. The step's own row decides how it runs (goalStepTurn.ts goalStepRoute, the same
 * read the chat makes): the one tool loop for a step that needs a model, the chat's own
 * no-model code (doGoalStep) for the rest; advanceMission ticks on what actually ran.
 *
 * Outcomes mirror the chat path move for move:
 *  - the owner's step          → the move BLOCKS with the instruction (the card says
 *    "your move", the drain skips the goal);
 *  - the handler HOLDS a send  → advanceMission blocks the move on the approval;
 *  - real artifacts            → completeMove + the goal advances;
 *  - the handler throws        → the move stays `doing`, the attempt still logs, and
 *    the daily cap stops the retry loop at a handful per day.
 *
 * Every attempt logs activityLogs action "autopilot_step" (actorType "ai"), that row IS
 * the daily-cap counter, so logging on failure is what makes the cap a real brake.
 */
export async function runGoalStepHeadless(businessId: number, missionId: number): Promise<HeadlessStepResult> {
  const biz = await getBusinessById(businessId);
  if (!biz) return { ok: false, reason: "business not found" };
  const state = await getMission(businessId, missionId);
  if (!state) return { ok: false, reason: "goal not found" };

  // Re-derive runnability HERE, not just in the drain, between the tick's read and this
  // call the owner may have blocked, finished or un-flagged the goal.
  const [item] = deriveQueue([state]);
  if (!item || item.missionId !== missionId) return { ok: false, reason: "no runnable step" };
  const move = state.moves.find((m) => m.id === item.moveId);
  if (!move) return { ok: false, reason: "no runnable step" };

  if (!hasZone(biz.timezone)) return { ok: false, reason: NO_TIME_ZONE };
  const tz = safeZone(biz.timezone);
  // The step's own words are the turn brief, the exact text a Continue click's
  // system-composed message would carry, and the only wording the spend gate trusts.
  const brief = [move.title, move.detail ?? ""].filter(Boolean).join(", ");

  const log = (details: string) =>
    insertActivityLog({
      businessId,
      actorType: "ai",
      actorName: "Autopilot",
      action: AUTOPILOT_LOG_ACTION,
      details,
    }).catch((e: unknown) => console.error("[Autopilot] log failed:", (e as { message?: string })?.message));

  const { result, payload } = await withTurnPayload(async (): Promise<HeadlessStepResult> => {
    setTurnMission(missionId);
    try {
      // Dynamic imports on purpose: routers pulls the whole chat module graph, which does not belong in this module's
      // import cost (the pure queue/governor half is what the unit tests load).
      const { goalStepRoute, goalStepInstruction, doGoalStep } = await import("./goalStepTurn");
      // HOW THE STEP RUNS IS ITS OWN ROW'S (goalStepRoute), the same read the chat makes, so a step runs the same way
      // however it was triggered. ONE BRAIN: a step that needs a model goes to the one tool loop through the unattended
      // door (goalStepThroughLoop); the old goal executor, a second model call that picked an action from its own menu
      // and its own copy of the tools, is deleted (G3.14a).
      const route = goalStepRoute(state.mission, move);
      if (route.via === "loop") {
        const { goalStepThroughLoop } = await import("./routers");
        await beginMove(businessId, move.id);
        const r = await goalStepThroughLoop(biz as never, biz.userId, goalStepInstruction(state.mission.title, move, route.useTool), { tz, heldFor: { missionId, moveId: move.id }, source: "autopilot", caller: "autopilot" });
        if (r.kind === "failed") {
          // The model could not be reached: nothing for the owner to do. The step goes back to
          // where it was and the next pass tries it again; it used to be handed to him as blocked.
          await resetMove(businessId, move.id).catch((e) => backgroundWriteFailed("putting the goal step back for the next pass", e));
          await log(`"${state.mission.title}" step ${move.n} "${move.title}" → not run: the model could not be reached (left for the next pass)`);
          return { ok: false, reason: "the model could not be reached" };
        }
        if (r.kind === "owner") {
          await blockMove(businessId, move.id, "owner", r.note);
          await log(`"${state.mission.title}" step ${move.n} "${move.title}" → handed to the owner (one brain)`);
          return { ok: true, action: "owner", note: r.note, held: true, completedGoal: false };
        }
        const note = r.notes.join(" ");
        const adv = await advanceMission(businessId, { actions: r.actions, notes: r.notes, held: r.held, card: (readTurnPayload().cards ?? [])[0] }, missionId, move.n);
        const completedGoal = !!adv.state && adv.state.mission.status === "done";
        {
          const { registerRecurringJob } = await import("./recurringJobs");
          await registerRecurringJob({
            biz: { id: biz.id, name: biz.name, timezone: biz.timezone }, tz,
            mission: { id: missionId, title: state.mission.title },
            move: { n: move.n, title: move.title, tacticKey: move.tacticKey },
            action: r.actions[0], args: r.args[0] ?? {},
          }).catch((e: unknown) => console.error("[Autopilot] registerRecurringJob failed:", (e as { message?: string })?.message));
        }
        await log(`"${state.mission.title}" step ${move.n} "${move.title}" → ${r.actions.join(", ")} (one brain)${r.held ? " (held for approval)" : ""}${completedGoal ? ", goal complete" : ""}`);
        return { ok: true, action: r.actions[0], note, held: r.held, completedGoal };
      }
      // A STEP THAT NEEDS NO MODEL: the same code the chat runs for it (goalStepTurn.ts doGoalStep). A row with no handler
      // and the owner's own step are blocked with their words; the research brief is written for his decision; a band 3
      // action waits for his yes under Waiting for you (nobody is behind an autopilot step, so its sentence is never the
      // yes); any other action runs through the shared door.
      const { ENV } = await import("./_core/env");
      const { executeGoalActionHeadless } = await import("./routers");
      const done = await doGoalStep({
        biz: biz as never, mission: state, move, route, message: brief, runId: `autopilot-${missionId}-${move.id}`,
        ownerTurn: false, platformNumber: ENV.twilioPhoneNumber,
        run: (action, args) => executeGoalActionHeadless(biz as never, biz.userId, { action, args, note: "" }, { brief, tz }),
      });
      const ran = route.via === "action" ? route.action : "owner";
      if (done.failed) {
        await log(`"${state.mission.title}" step ${move.n} "${move.title}" → ${ran} failed: ${done.failed}`);
        return { ok: false, reason: done.failed };
      }
      const completedGoal = done.completed || (!!done.after && done.after.mission.status === "done");
      await log(`"${state.mission.title}" step ${move.n} "${move.title}" → ${ran} (${route.via})${done.held ? " (held for approval)" : ""}${done.stopped ? " (waiting on the owner)" : ""}${completedGoal ? ", goal complete" : ""} · ${done.reply}`);
      return { ok: true, action: ran, note: done.reply, held: done.held || done.stopped, completedGoal };
    } catch (e: unknown) {
      const msg = (e as { message?: string })?.message ?? String(e);
      console.error(`[Autopilot] step failed for business ${businessId} goal ${missionId}:`, msg);
      // The attempt logs anyway, the cap must count failures or a broken handler
      // becomes a once-a-minute retry loop for the rest of the day.
      await log(`"${state.mission.title}" step ${move.n} "${move.title}" → failed: ${msg}`);
      return { ok: false, reason: msg };
    }
  });

  // ⚠️ The payload used to be DISCARDED here. A chat move turn writes one answer card
  // carrying everything its actions collected, the market table, the previews, now the
  // result cards, but the headless path read `{ result }` and dropped the rest, so a
  // step autopilot ran left its lapsed-customer list, its readout, its before/after in a
  // collector nobody read. The owner saw "Autopilot ran 3 steps" and none of what they
  // produced. Write the lane card the chat path would have written, signed by the step's
  // agent, in the goal's lane (the scope is closed by now, so the missionId goes explicit).
  // Kept as a fact Claude mentions when it is relevant (appFacts.ts; the owner 10-05: an autopilot step
  // writes nothing into his chat). The lane card below is the goal's own lane, which his chat never shows.
  if (result.ok && result.note) await (await import("./appFacts")).noteFact(businessId, "autopilot_step", result.note);
  const rich = payload.cards?.length || payload.previews?.length || payload.market;
  if (result.ok && rich) {
    const agent = (ACTION_AGENT[result.action] as string | undefined) ?? "system";
    await insertFeedItem({
      businessId,
      feedType: "assistant_message",
      agentType: agent as never,
      content: result.note,
      metadata: {
        kind: "crew_answer",
        ...(payload.cards?.length ? { cards: payload.cards } : {}),
        ...(payload.previews?.length ? { previews: payload.previews } : {}),
        ...(payload.market ? { market: payload.market } : {}),
        autopilot: true,
      },
      missionId,
    } as never).catch((e: unknown) => console.error("[Autopilot] lane card failed:", (e as { message?: string })?.message));
  }
  return result;
}

// ─── The drain: a bounded scheduler job with a rotating cursor ───────────────────────

/** Round-robin slice for this tick, the growthLoop.selectLoopBatch shape, kept local so
 *  the pure half of this module stays import-light for tests. */
export function rotateBatch<T>(all: T[], start: number, size: number): { batch: T[]; next: number } {
  if (all.length === 0) return { batch: [], next: 0 };
  const batch: T[] = [];
  for (let i = 0; i < Math.min(size, all.length); i++) batch.push(all[(start + i) % all.length]);
  return { batch, next: (start + batch.length) % all.length };
}

let cursor = 0;

/**
 * The scheduler's entry point: drain at most ONE queue item for each of a few businesses,
 * governor willing. Never throws, a drain that dies must not take the tick with it.
 */
export async function processAutopilot(): Promise<number> {
  if (autopilotDisabled()) return 0;
  let ran = 0;
  try {
    const all = await getActiveBusinesses(AUTOPILOT_ACTIVE_DAYS);
    if (!all.length) return 0;
    const { batch, next } = rotateBatch(all, cursor, AUTOPILOT_BUSINESSES_PER_TICK);
    cursor = next;

    for (const biz of batch) await withBusinessScope(biz.id, async () => {
      try {
        // Governor, cheapest check first. Quiet hours and a spent cap are normal, no log.
        if (!withinWakingHours(biz.timezone)) return;
        const logs = await getActivityLogsByAction(biz.id, AUTOPILOT_LOG_ACTION, stepsPerDayCap()); // the newest cap-many rows decide it: all today means the cap is met
        if (dailyCapReached(logs, biz.timezone)) return;

        const [top] = deriveQueue(await listMissions(biz.id));
        if (!top) return;

        const r = await runGoalStepHeadless(biz.id, top.missionId);
        if (r.ok) {
          ran++;
          console.log(
            `[Autopilot] biz #${biz.id}: "${top.missionTitle}" step ${top.n} → ${r.action}` +
              `${r.held ? " (waiting on the owner)" : ""}${r.completedGoal ? ", goal complete" : ""}`,
          );
        } else if (r.reason !== "no runnable step") {
          console.warn(`[Autopilot] biz #${biz.id}: step did not run: ${r.reason}`);
        }
      } catch (err) {
        console.error(`[Autopilot] business #${biz.id} failed:`, (err as Error)?.message ?? err);
      }
    });
  } catch (err) {
    console.error("[Autopilot] tick failed:", (err as Error)?.message ?? err);
  }
  return ran;
}
