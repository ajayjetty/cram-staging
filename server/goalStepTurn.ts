/**
 * A GOAL STEP IN THE CHAT, AND THE FEW THAT NEED NO MODEL (Improvement 35).
 *
 * Every chat turn goes through the one tool loop now; the old planner in `dashboard.chat`,
 * with its routing call and its seventy-odd word patterns, is gone. A goal step is handed to
 * the loop with its own instruction (goalStepInstruction), except the steps whose handling
 * needs no model at all. Those were the last thing the old planner still did in production,
 * and this file does exactly what it did for them, without the planner around it:
 *
 *  - a step its curated plan pins to an action WITH the arguments (the research plan's
 *    evidence steps) runs that action through the same door the loop's tools use, and a band 3
 *    action is held for the owner's yes the way the chat holds one;
 *  - a step that is the owner's (a curated ownerOnly step, or a library row whose execution is
 *    the owner's) is blocked with its instruction;
 *  - a library row with no handler yet is blocked honestly;
 *  - the research plan's last step writes the decision brief from the four steps before it.
 *
 * And a step that cannot be found (the goal is finished, or gone) is answered honestly, and
 * nothing runs.
 *
 * The mission bookkeeping is the planner's, kept: the step is begun, then advanced on what ran,
 * blocked on a hold or the owner, a recurring row put on repeat, the goal's tracker rides on
 * the answer, and the turn is written to the conversation, the feed and the trace.
 */
import { directError } from "./directError";
import type { MissionMove } from "../drizzle/schema";
import { BANDS, holdsInChat, whyBand } from "../shared/bands";
import { GOAL_LOOP_ACTIONS, GOAL_RUNNABLE_ACTIONS, isRunnable, READ_DOOR, RECORD_DOOR, tacticByKey, type GoalRunnableAction } from "../shared/playbooks";
import { collectTurnPayload, readTurnPayload } from "./_core/turnPayload";
import { recordTurn } from "./chatTrace";
import { insertChatMessage, insertFeedItem } from "./db";
import { planStepOf, type GoalOfStep } from "./demoPlans";
import { saveHeldStep } from "./heldSteps";
import { advanceMission, beginMove, blockMove, getMission, missionCard, type MissionState } from "./missions";
import { ownerInstructionFor, type OwnerStepBiz } from "./ownerSteps";
import { registerRecurringJob } from "./recurringJobs";
import { composeResearchBrief, parseResearchResult } from "./researchBrief";

type StepLike = { title: string; detail?: string | null; tacticKey?: string | null; /** The written plan's step it was made from, 1 first (G3.15b). */ planStep?: number | null };
export type { GoalOfStep } from "./demoPlans";

/** How one goal step runs. */
export type GoalStepRoute =
  /** The loop does it, told the step (and the pinned tool, when the library row names one). */
  | { via: "loop"; useTool?: string }
  /** The curated plan pins the action and its arguments: it just runs. */
  | { via: "action"; action: string; args: Record<string, unknown> }
  /** The owner's to do: blocked with the instruction. */
  | { via: "owner"; tacticKey: string | null }
  /** The research plan's decision brief, written from the evidence steps. */
  | { via: "brief" }
  /** A library row with no handler yet: blocked honestly. */
  | { via: "unbuilt"; title: string; notAvailable?: "another_trade" };

/** Every action a goal step may be pinned to: the runnable rows (shared/playbooks/runnable.ts). */
const GOAL_ACTIONS = new Set<string>(GOAL_RUNNABLE_ACTIONS);
/** Runnable, its inputs Claude's: through the loop, told the tool (runnable.ts GOAL_LOOP_ACTIONS). */
const LOOP_ACTIONS = new Set<string>(GOAL_LOOP_ACTIONS);

/**
 * What a move's library row says about how it runs, read off `missionMoves.tacticKey`.
 *
 *  - `action`  the crew runs it: the tactic's real handler is pinned; the loop fills its arguments.
 *  - `owner`   the row is the owner's; the step blocks with its instruction, no call.
 *  - `unbuilt` the row has no handler the crew can run (seeded before the runnable gate existed); it blocks to
 *              the owner honestly and never falls through to a guess.
 *  - null      no library row: a free-typed step, which the loop does.
 *
 * Moved here from the old goal executor (goalExecutor.ts, deleted G3.14a), whose own model call picked an action from a
 * menu: every goal step that needs a model goes to the one tool loop now, on the chat and on the autopilot alike.
 */
export type MovePin =
  | { kind: "action"; action: GoalRunnableAction; tacticKey: string }
  /** A change to his records by a named kind and op (Tactic.op): the loop makes it, held for his yes. */
  | { kind: "record"; op: { kind: string; op: string }; tacticKey: string }
  /** A reading of his records the loop makes with the one read (Tactic.exists READ_DOOR): Claude judges from the rows. */
  | { kind: "read"; tacticKey: string }
  | { kind: "owner"; tacticKey: string }
  | { kind: "unbuilt"; tacticKey: string; title: string; notAvailable?: "another_trade" };

export function pinnedActionForMove(move: { tacticKey?: string | null }): MovePin | null {
  const key = (move.tacticKey ?? "").trim();
  if (!key) return null;
  const t = tacticByKey(key);
  if (!t) return null;
  if (t.execution === "owner") return { kind: "owner", tacticKey: key };
  if (t.exists === RECORD_DOOR && t.op) return { kind: "record", op: t.op, tacticKey: key };
  if (t.exists === READ_DOOR) return { kind: "read", tacticKey: key };
  if (isRunnable(t)) return { kind: "action", action: t.exists as GoalRunnableAction, tacticKey: key };
  return { kind: "unbuilt", tacticKey: key, title: t.title, ...(t.notAvailable ? { notAvailable: t.notAvailable } : {}) };
}

/** The honest instruction for an `unbuilt` pin: what the owner sees instead of fake work. */
export function unbuiltNote(title: string, notAvailable?: "another_trade"): string {
  if (notAvailable === "another_trade") return `"${title}" is work for another kind of business, so it is not available here. I've left it with you rather than pretend.`;
  return `"${title}" isn't something I can do for you yet. It's on the roadmap, not in the crew's hands. I've left it with you rather than pretend.`;
}

/**
 * Which way a goal step runs. The order is the old planner's, kept exactly: a row with no
 * handler is blocked first; a curated step's explicit action wins over everything else; then
 * the research brief; then the owner's steps. Every other step goes to the loop.
 */
export function goalStepRoute(goal: GoalOfStep, move: StepLike): GoalStepRoute {
  const curated = planStepOf(goal, move);
  const pin = pinnedActionForMove(move);
  if (pin?.kind === "unbuilt") return { via: "unbuilt", title: pin.title, ...(pin.notAvailable ? { notAvailable: pin.notAvailable } : {}) };
  if (curated?.action && LOOP_ACTIONS.has(curated.action)) return { via: "loop", useTool: curated.action };
  if (curated?.action && GOAL_ACTIONS.has(curated.action)) return { via: "action", action: curated.action, args: { ...(curated.args ?? {}) } };
  if (curated?.synthesis === "research_brief") return { via: "brief" };
  if (curated?.ownerOnly || curated?.action === "owner" || pin?.kind === "owner") {
    return { via: "owner", tacticKey: pin?.kind === "owner" ? pin.tacticKey : null };
  }
  // A row pinned to a change to his records: the loop, told the kind and op (the change is held for his yes there).
  if (pin?.kind === "record") return { via: "loop", useTool: `${RECORD_DOOR} kind ${pin.op.kind}, op ${pin.op.op}` };
  if (pin?.kind === "read") return { via: "loop", useTool: READ_DOOR };
  if (pin?.kind !== "action") return { via: "loop" };
  // A pinned tool Claude is never shown cannot be "used for it": the call came back "No such
  // tool" and the step could only be handed to the owner (the review of 09-30, the partner
  // pitch row). Such a tool takes nothing Claude must fill, so it just runs.
  if (LOOP_ACTIONS.has(pin.action)) return { via: "loop", useTool: pin.action };
  if (GOAL_ACTIONS.has(pin.action)) {
    return { via: "action", action: pin.action, args: {} };
  }
  return { via: "loop", useTool: pin.action };
}

/** The instruction a goal step hands the loop: the goal, the step, what to do. */
export function goalStepInstruction(missionTitle: string, move: { n: number; title: string; detail?: string | null }, useTool?: string): string {
  return [
    `Continue "${missionTitle}". Step ${move.n}: ${move.title}.`,
    move.detail ?? "",
    useTool ? `Use ${useTool} for it.` : "",
    "Do whatever part of this you can do right now, then say what is left for the owner.",
  ].filter(Boolean).join("\n");
}

/**
 * What an owner step tells the owner: the library row's own instruction for THIS business
 * (a forwarding step needs this business's number), else the step's detail, else its title.
 */
export function ownerStepNote(move: StepLike, tacticKey: string | null, biz: OwnerStepBiz, platformNumber?: string | null): string {
  const instruction = tacticKey ? ownerInstructionFor(tacticKey, biz, platformNumber) : null;
  const note = (instruction ?? move.detail ?? "").trim() || `This one's yours: ${move.title}.`;
  return note;
}

/** What to say when the step pressed is no longer there. */
export function noStepReply(mission: MissionState | null): string {
  if (!mission) {
    return "That goal is not running any more, so there is no step to do. A goal can be started from your dashboard.";
  }
  const total = mission.moves.length;
  const open = mission.moves.filter((m) => m.status !== "done" && m.status !== "skipped").length;
  return open === 0
    ? `That step is already done. "${mission.mission.title}" is finished, all ${total} of them. Ask me for anything else, or start another goal from your dashboard.`
    : `I couldn't match that to a step on "${mission.mission.title}"; it has ${open} still open. Open the goal and press the one you want.`;
}

type RunOut<P> = { note: string; held: boolean; pending?: P } | { blockedToOwner: string };

export type GoalStepTurnInput<P extends object> = {
  biz: OwnerStepBiz & { id: number; industry?: string | null; address?: string | null; timezone?: string | null };
  /** The goal this turn belongs to, or null when the step pressed names none that is running. */
  mission: MissionState | null;
  /** The step to run, or undefined when there is none left. */
  move: MissionMove | undefined;
  /** How it runs; never "loop" here. Null when there is no step. */
  route: Exclude<GoalStepRoute, { via: "loop" }> | null;
  /** The message the button sent, written as the owner's row and passed to the action as its brief. */
  message: string;
  /** Ties a held send's confirmation to this turn, as the chat does. */
  runId: string;
  /** Part of a run that reports once at the end: no answer card of its own. */
  quiet?: boolean;
  /** Set on the Start press that seeded the goal, so the client runs the rest of it. */
  startedMissionId: number | null;
  /** In the owner's own chat turn (turnUserId set): decides how a band 3 action is held, as in the loop. */
  ownerTurn: boolean;
  /** The platform's receptionist number, for an owner step that forwards calls. */
  platformNumber?: string | null;
  /** The same door the loop's shared tools use (executeGoalActionHeadless). */
  run: (action: string, args: Record<string, unknown>) => Promise<RunOut<P>>;
};

export type GoalStepTurnResult<P> = {
  reply: string;
  replyFeedId: number | null;
  actions: string[];
  pendingConfirmations: P[];
  clarification: null;
  proposal: null;
  startedMissionId: number | null;
  traceId: number | null;
};

/** A record write on the side of the turn (a feed row, a step's status): its failure is logged, not said. */
const quietly = async <T>(p: Promise<T>, onError: T, label: string): Promise<T> => {
  try {
    return await p;
  } catch (e) {
    console.error(`[GoalStep] ${label} failed:`, (e as { message?: string })?.message);
    return onError;
  }
};

/** What one goal step that needs no model did (doGoalStep). */
export type GoalStepDone<P> = {
  reply: string;
  actions: string[];
  pendings: P[];
  /** The goal as it stands after the step, when the step moved it. */
  after: MissionState | null;
  /** The goal finished on this step. */
  completed: boolean;
  /** The step stopped at a person: the owner's own step, a brief for his decision, a held yes, a refusal, a row with no handler. */
  stopped: boolean;
  /** The action it ran waits for his approval (a held send). */
  held: boolean;
  /** The action's own run threw: the step stays under way, not credited, with the error. */
  failed?: string;
  /** The action that ran, for the trace. */
  traceStep: { tool: string; args: Record<string, unknown>; text: string } | null;
};

/**
 * ONE GOAL STEP THAT NEEDS NO MODEL, the same on the chat (runGoalStepTurn, a button pressed) and on the autopilot
 * (autopilot.ts, nobody watching; G3.14a, when the old goal executor's own model call was deleted). The route is the
 * step's own row (goalStepRoute): an unbuilt row and the owner's step are blocked with their words, the research brief is
 * written, a band 3 action is saved under Waiting for you (holdsInChat: in the owner's own turn only his sentence is the
 * yes), and any other action runs through the shared door (`run`). The goal is advanced on what ran and a recurring row
 * put on repeat. Nothing here reads the owner's words to decide anything.
 */
export async function doGoalStep<P extends object>(input: Pick<GoalStepTurnInput<P>, "biz" | "mission" | "move" | "route" | "message" | "runId" | "ownerTurn" | "platformNumber" | "run">): Promise<GoalStepDone<P>> {
  const { biz, mission, move, route } = input;
  let reply: string;
  let actions: string[] = [];
  const pendings: P[] = [];
  let completed = false;
  let stopped = false;
  let held = false;
  let failedWith: string | undefined;
  let after: MissionState | null = null;
  let traceStep: { tool: string; args: Record<string, unknown>; text: string } | null = null;

  if (!mission || !move || !route) {
    reply = noStepReply(mission);
    console.log(`[GoalStep] biz=${biz.id} no step to run${mission ? ` on "${mission.mission.title}"` : ""}`);
  } else {
    // The step is picked up before anything runs, so the card says it is under way.
    if (move.status === "todo") await quietly(beginMove(biz.id, move.id), undefined, "beginMove");
    if (route.via === "unbuilt") {
      reply = unbuiltNote(route.title, route.notAvailable);
      stopped = true;
      await quietly(blockMove(biz.id, move.id, "unbuilt", reply), undefined, "block unbuilt");
      console.log(`[GoalStep] biz=${biz.id} "${move.title}" -> unbuilt (blocked honestly)`);
    } else if (route.via === "owner") {
      reply = ownerStepNote(move, route.tacticKey, biz, input.platformNumber);
      stopped = true;
      await quietly(blockMove(biz.id, move.id, "owner", reply), undefined, "block owner");
      console.log(`[GoalStep] biz=${biz.id} "${move.title}" -> owner (blocked with the instruction)`);
    } else if (route.via === "brief") {
      // WRITTEN, not recited: a decision brief composed from the evidence steps' stored results
      // (server/researchBrief.ts). The glance line is the verdict; the structured brief goes in
      // its own column for the result card; with no structured brief, the text is the whole
      // instruction.
      const topic = mission.mission.topic ?? mission.mission.title;
      const evidence = mission.moves.filter((m) => m.n < move.n).map((m) => parseResearchResult(m.n, m.title, m.result));
      const composed = await composeResearchBrief(
        { name: biz.name, industry: biz.industry, address: biz.address }, topic, evidence,
      );
      const verdictLine = composed.text.split("\n")[0];
      stopped = true;
      await quietly(blockMove(biz.id, move.id, "brief", composed.brief ? verdictLine : composed.text, composed.brief ?? undefined), undefined, "block brief");
      reply = verdictLine;
      console.log(`[GoalStep] biz=${biz.id} "${move.title}" -> research brief (the decision is the owner's)`);
    } else if (holdsInChat(route.action, [], input.ownerTurn)) {
      // BAND 3 WAITS FOR THE OWNER'S YES, as the chat holds it: the exact step is saved under
      // Waiting for you, and approving it runs it and completes this step (New feature 32).
      const why = whyBand(route.action);
      stopped = true;
      const saved = await saveHeldStep(biz.id, {
        tool: route.action, args: route.args, said: input.message, why, shown: move.title,
        move: { missionId: mission.mission.id, moveId: move.id }, fromConversation: input.ownerTurn,
      }).catch((e: unknown) => { console.error(`[GoalStep] biz=${biz.id} "${move.title}" could not be saved under Waiting for you: ${(e as Error)?.message ?? e}`); return null; });
      // Said as it is: saved under Waiting for you only when the save went through.
      // say-ok: a held goal step waiting for his yes, on the no-model path
      await quietly(blockMove(biz.id, move.id, "approval", saved ? `Waiting for your yes under Waiting for you: ${why}.` : `Waits for your yes: ${why}. Say "go ahead" in the chat to run it.`), undefined, "block held");
      reply = saved
        ? `"${move.title}" waits for your yes before it runs: ${why}. It is saved under Waiting for you; nothing has run yet.`
        // say-ok: a held goal step waiting for his yes, on the no-model path
        : `"${move.title}" waits for your yes before it runs: ${why}. Nothing has run yet; say "go ahead" to run it.`;
      console.log(`[GoalStep] biz=${biz.id} "${move.title}" -> ${route.action} held for the owner's yes (band ${BANDS[route.action]?.band ?? 3})`);
    } else {
      let out: RunOut<P> | null = null;
      let failed = "";
      try {
        out = await input.run(route.action, route.args);
      } catch (e) {
        // The move stays under way and is not credited: nothing finished. The owner reads the error itself.
        failed = String((e as { message?: string })?.message ?? e);
        console.error(`[GoalStep] biz=${biz.id} "${move.title}" -> ${route.action} failed:`, failed);
      }
      if (!out) {
        failedWith = failed || "it returned nothing";
        // parse-only: our own key or enum shown as words, or words back to the key
        reply = directError(route.action.replace(/_/g, " "), failedWith);
      } else if ("blockedToOwner" in out) {
        // Refused by the door (not this trade's tool, or arguments it could not use): the
        // step goes back to the owner with the reason, as the autopilot does.
        reply = out.blockedToOwner;
        stopped = true;
        await quietly(blockMove(biz.id, move.id, "refused", out.blockedToOwner), undefined, "block refused");
        console.log(`[GoalStep] biz=${biz.id} "${move.title}" -> ${route.action} refused (handed to the owner)`);
      } else {
        const note = out.note.trim();
        held = out.held;
        if (out.pending) pendings.push({ ...out.pending, runId: input.runId } as P);
        // Credited on what ran, never on "something happened": a held send blocks the step on
        // its approval, and a run with nothing to show leaves it where it was.
        const adv = await quietly(advanceMission(biz.id, {
          actions: note ? [route.action] : [], notes: note ? [note] : [], held: out.held,
          card: (readTurnPayload().cards ?? [])[0],
        }, mission.mission.id, move.n), null, "advanceMission");
        if (adv) { after = adv.state; completed = !!adv.completed; }
        // A recurring row's first run just happened: put it on repeat, tied to this goal.
        if (note) {
          await quietly(registerRecurringJob({
            biz: { id: biz.id, name: biz.name, timezone: biz.timezone }, tz: biz.timezone ?? undefined,
            mission: { id: mission.mission.id, title: mission.mission.title },
            move: { n: move.n, title: move.title, tacticKey: move.tacticKey },
            action: route.action, args: route.args,
          }), null, "registerRecurringJob");
        }
        // A send that produced no hold produced nothing, so it is not reported as run.
        actions = route.action === "send_review_requests" && !out.pending ? [] : [route.action];
        // The action's own result, and no line of ours in its place (audit category C, 10-06).
        reply = note;
        traceStep = { tool: route.action, args: route.args, text: note };
        console.log(`[GoalStep] biz=${biz.id} "${move.title}" -> ${route.action}${out.held ? " (held for approval)" : ""}`);
      }
    }
  }
  return { reply, actions, pendings, after, completed, stopped, held, ...(failedWith ? { failed: failedWith } : {}), traceStep };
}

/**
 * Run one goal step that needs no model, write the turn, and return the chat's response.
 * Nothing here reads the owner's words to decide anything: the route is decided by the
 * step's own row, before this is called.
 */
export async function runGoalStepTurn<P extends object>(input: GoalStepTurnInput<P>): Promise<GoalStepTurnResult<P>> {
  const { biz, mission, move, route } = input;
  // The owner's row first, as every turn writes it (the button's words, in this goal's lane).
  await insertChatMessage({ businessId: biz.id, role: "user", content: input.message });
  await quietly(insertFeedItem({ businessId: biz.id, feedType: "user_message", agentType: "user", content: input.message } as never), undefined, "user feed row");

  const done = await doGoalStep(input);
  const { reply, actions, pendings, traceStep } = done;
  let after = done.after;
  // The goal's tracker rides on the answer, read after the step moved.
  if (mission) {
    if (!after) after = await quietly(getMission(biz.id, mission.mission.id), null, "reread goal");
    const card = missionCard(after ?? mission);
    if (card) collectTurnPayload("mission", card);
  }

  // A GOAL STEP WRITES NOTHING INTO HIS CHAT (the owner, 10-05): what it did is kept as a fact Claude
  // mentions when it is relevant (appFacts.ts). The goal's own tracker still moves (advanceMission above).
  readTurnPayload();
  const replyFeedId: number | null = null;
  await (await import("./appFacts")).noteFact(biz.id, "goal_step", `${mission ? `Goal "${mission.mission.title}": ` : ""}${reply || (move ? `step "${move.title}" ran (${actions.join(", ") || "nothing to show"})` : "")}`);
  const traceId = await recordTurn({
    businessId: biz.id, caller: "owner", message: input.message, outcome: traceStep ? "tools" : "spoke",
    steps: traceStep ? [{ tool: traceStep.tool, args: traceStep.args, text: traceStep.text }] : [],
    reason: `goal step with no model: ${route?.via ?? "none" /* rule4-ok: the code's own route, for the trace log */}`,
  });

  return {
    reply, replyFeedId, actions, pendingConfirmations: pendings, clarification: null, proposal: null,
    startedMissionId: input.startedMissionId, traceId,
  };
}
