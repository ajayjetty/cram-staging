/**
 * Mission-tied recurring jobs, E3.2/E3.3 of the backlog plan.
 *
 * A catalog row marked `recurring` with a `cadence` (shared/playbooks/grow.ts, manage.ts)
 * runs ONCE as a goal step, like any row, and then registers itself as a scheduled task
 * that re-arms on that cadence, carrying the goal's `missionId`. The task's payload is the
 * same handler the step just ran (its `scheduledActionName`), so the monthly newsletter is
 * `create_campaign` on a monthly rule, the GEO re-scan is `run_geo_analysis` monthly, the
 * velocity check is `review_velocity_check` weekly. runDueScheduledActions runs them
 * through executeGoalActionHeadless and re-arms via server/recurrence.ts.
 *
 * Ending the goal: ABANDONING a goal stops its jobs (missions.ts endMission). FINISHING
 * one does not, the standing job is the goal's outcome, and it stays visible (and
 * cancellable) in the Scheduler panel's Upcoming list.
 */
import { backgroundWriteFailed } from "./notRead";
import { getTasksByBusiness, insertActivityLog, insertFeedItem } from "./db";
import { createTask, scheduledValues } from "./taskStore";
import { addTurnCard } from "./_core/turnPayload";
import { describeRecurrence, nextRun, recurrenceForCadence, recurrenceValues, type Cadence } from "./recurrence";
import { formatInZone } from "./timezone";
import { tacticByKey } from "../shared/playbooks";
import { isRunnable } from "../shared/playbooks/runnable";
import { ACTION_AGENT } from "../shared/actionAgents";
import type { ScheduleCard } from "../shared/cards";

export type RegisterInput = {
  biz: { id: number; name: string; timezone?: string | null };
  mission: { id: number; title: string };
  move: { n: number; title: string; tacticKey?: string | null };
  action: string;
  args: Record<string, unknown>;
  tz?: string | null;
};

/** Pure: what a move's row says about repeating, null when the row is one-shot or unbuilt. */
export function cadenceForMove(move: { tacticKey?: string | null }): { cadence: Cadence; title: string; key: string } | null {
  const key = (move.tacticKey ?? "").trim();
  if (!key) return null;
  const t = tacticByKey(key);
  if (!t || t.execution !== "recurring" || !t.cadence || !isRunnable(t)) return null;
  return { cadence: t.cadence, title: t.title, key };
}

/** Pure: the schedule card for a freshly registered job. Exported for tests. */
export function jobCard(input: { title: string; cadence: Cadence; next: Date; tz?: string | null; agent?: string; rule: string }): ScheduleCard {
  const when = formatInZone(input.next, input.tz);
  return {
    kind: "schedule",
    title: `${input.title}: now on repeat, ${input.cadence}`,
    subtitle: input.rule,
    steps: [
      { when: "today", title: "First run done", status: "done", tone: "good" },
      { when, title: `Next run`, status: "scheduled", tone: "plain" },
    ],
    next: when,
    actions: [{ label: "Stop repeating", prompt: `Stop the ${input.cadence} "${input.title}" job.` }],
    agent: input.agent,
  };
}

/**
 * Register the job for a step that just ran. Idempotent per goal + row: a re-run of the same
 * step (the owner pressed Continue twice, autopilot retried) finds the pending task and does
 * not add a second. Returns what was registered, or null when the row does not repeat.
 */
export async function registerRecurringJob(input: RegisterInput): Promise<{ taskId: number; next: Date; created: boolean } | null> {
  const rec = cadenceForMove(input.move);
  if (!rec) return null;
  const tz = input.tz ?? input.biz.timezone ?? null;
  const existing = (await getTasksByBusiness(input.biz.id)).find((t) =>
    t.status === "pending" && t.scheduledActionName != null
    && (t as { missionId?: number | null }).missionId === input.mission.id
    && (t as { tacticKey?: string | null }).tacticKey === rec.key,
  );
  if (existing?.dueAt) return { taskId: existing.id, next: existing.dueAt, created: false };

  const now = new Date();
  const rule = recurrenceForCadence(rec.cadence, tz, now);
  const next = nextRun(rule, now);
  if (!next) return null;
  const description = describeRecurrence(rule, next, tz);
  // The action waiting for its time is bookkeeping; how often it runs again is the task's typed schedule (G3.5).
  const task = await createTask(input.biz.id, {
    title: rec.title,
    description,
    platform: null,
    assignedTo: null,
    instructions: null,
    dueAt: next,
    status: "pending",
    ...scheduledValues({ action: input.action, args: input.args, sendMode: "draft", missionTitle: input.mission.title }),
    ...recurrenceValues(rule),
    missionId: input.mission.id,
    tacticKey: rec.key,
    goalKey: input.mission.title.slice(0, 120),
  });
  const agent = (ACTION_AGENT[input.action] as string | undefined) ?? "system";
  addTurnCard(jobCard({ title: rec.title, cadence: rec.cadence, next, tz, agent, rule: description }));
  await insertFeedItem({
    businessId: input.biz.id, feedType: "task_update", agentType: "system",
    content: `🔁 "${rec.title}" is now on repeat: ${description}. Next run ${formatInZone(next, tz)}. Stop it any time from the Scheduler.`,
    metadata: { scheduled: true, recurring: true, action: input.action, taskId: task.id, dueAt: next.toISOString(), link: "/task-queue", cta: "View schedule" },
    missionId: input.mission.id,
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({
    businessId: input.biz.id, actorType: "ai", action: "recurring_job_registered",
    details: `"${input.mission.title}" step ${input.move.n} "${input.move.title}" → ${input.action} repeats ${rec.cadence} (task #${task.id}, next ${next.toISOString()})`,
  }).catch((e) => backgroundWriteFailed("the activity log line (recurring_job_registered)", e));
  console.log(`[Recurring] "${rec.title}" -> ${input.action} ${rec.cadence}, next ${next.toISOString()} (goal #${input.mission.id}, task #${task.id})`);
  return { taskId: task.id, next, created: true };
}

/**
 * A STEP HELD FOR THE OWNER'S YES THAT HAS NOW RUN goes on repeat from that yes (the review of
 * 09-30). A paid step ("re-scan monthly") is held BEFORE it runs, and the registration above
 * follows a run: so the yes ran it once, completed the step, and nothing was ever scheduled.
 * Every place that runs a saved step and completes its move calls this. Null when the step's
 * row does not repeat, or the goal or step is gone.
 */
export async function registerRecurringForHeldMove(
  businessId: number, ref: { missionId: number; moveId: number }, action: string, args: Record<string, unknown>,
): Promise<{ taskId: number; next: Date; created: boolean } | null> {
  const [{ getMission }, { getBusinessById }] = await Promise.all([import("./missions"), import("./db")]);
  const [state, biz] = await Promise.all([getMission(businessId, ref.missionId), getBusinessById(businessId)]);
  const move = state?.moves.find((m) => m.id === ref.moveId);
  if (!state || !move || !biz) return null;
  return registerRecurringJob({
    biz: { id: biz.id, name: biz.name, timezone: biz.timezone }, tz: biz.timezone ?? undefined,
    mission: { id: state.mission.id, title: state.mission.title },
    move: { n: move.n, title: move.title, tacticKey: (move as { tacticKey?: string | null }).tacticKey ?? null },
    action, args,
  });
}
