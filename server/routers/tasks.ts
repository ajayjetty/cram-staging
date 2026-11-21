import { backgroundWriteFailed } from "../notRead";
import { campaignOf, rejectCampaign } from "../campaigns";
import { titleWithoutEmDashes } from "../../shared/noDashes";
import { TRPCError } from "@trpc/server";
import { completeTask, DoneRefused, moveTask, reopenTask, whoActs } from "../today";
import { createTask, removeTask, scheduledOf, setTaskStatus, writeTask } from "../taskStore";
import type { Task } from "../../drizzle/schema";
// A person on the account (New feature 83) acts as themselves, never as "your account manager".
import { currentLogin } from "../_core/loginScope";
import { z } from "zod";
import { PRIVATE_RECORD_KINDS } from "../taskRecord";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getAllTasks,
  getTasksByBusiness,
  getBusinessByUserId,
  getBusinessById,
  insertActivityLog,
  insertFeedItem,
} from "../db";
import { notifyOwner } from "../_core/notification";
import { safeZone } from "../timezone";
import { TASK } from "../entities/horizontal/task";
import { shownMany } from "../records/shown";

// Super admin guard
const superAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!(ctx.user as any).isSuperAdmin) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Super admin access required" });
  }
  return next({ ctx });
});

/** A task as a screen reads it: its title with no em dash, whenever the row was written. The stored title is not changed. */
const titleForReading = <T extends Task>(t: T): T => ({ ...withTypedValues(t), title: titleWithoutEmDashes(t.title) });

/**
 * THE VALUES THAT LIVED IN JSON, IN THE SHAPE THE SCREENS AND THE PHONE HAVE ALWAYS READ (step 6, 10-19): the scheduled
 * action, the brief's steps, the weekly days, the attached uploads' links and what it came to, each assembled from its
 * typed columns, never read from the JSON kept beside them. Pure.
 */
const withTypedValues = <T extends Task>(t: T): T => {
  const sa = scheduledOf(t);
  return {
    ...t,
    scheduledAction: sa ? Object.fromEntries(Object.entries({ ...sa, tacticKey: t.tacticKey }).filter(([, v]) => v != null)) : null,
    briefSteps: t.briefStepLines,
    recurrenceDaysOfWeek: t.recurrenceWeekdays,
    assetUrls: t.attachedFileIds ? t.attachedFileIds.map((id) => `/api/business-file/${id}`) : null,
    outcome: [t.outcomeStatus, t.outcomeDetail, t.outcomeAt].some(Boolean)
      ? Object.fromEntries(Object.entries({ status: t.outcomeStatus, detail: t.outcomeDetail, at: t.outcomeAt?.toISOString() }).filter(([, v]) => v != null))
      : null,
  };
};

/**
 * Kept in confidence (Improvement 80): never sent in a list. The typed column says so (createTask sets it from a private
 * record kind); a row of a private kind is kept so too. Rows from before kinds, which only said so in their JSON, are
 * marked by the copy script (drizzle/pending/g3-5-tasks-copy.ts), never read from the JSON here.
 */
export const notKeptPrivate = (t: { keptPrivate?: boolean | null; recordKind?: string | null }) =>
  !t.keptPrivate && !(t.recordKind && PRIVATE_RECORD_KINDS.has(t.recordKind));

export const tasksRouter = router({
  // Get all tasks (super admin view)
  listAll: superAdminProcedure.query(async () => {
    return (await getAllTasks(200)).map(withTypedValues);
  }),

  // Get tasks for a specific business. A record kept in confidence (Improvement 80) is never in a list: every login on
  // the account receives it.
  listByBusiness: superAdminProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ input }) => {
      return (await getTasksByBusiness(input.businessId)).filter(notKeptPrivate).map(titleForReading);
    }),

  // Get tasks for the current user's business
  listMine: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const rows = (await getTasksByBusiness(biz.id)).filter(notKeptPrivate).map(titleForReading);
    // Each task whole, as the display says it (rule 1 display, rule 10).
    const shown = await shownMany(biz.id, TASK, rows.map((r) => r.id), safeZone(biz.timezone || undefined));
    return rows.map((r) => ({ ...r, shown: shown.get(r.id) ?? null }));
  }),

  // Create a new task (super admin)
  create: superAdminProcedure
    .input(z.object({
      businessId: z.number(),
      title: z.string().min(1),
      description: z.string().optional(),
      platform: z.string().optional(),
      assignedTo: z.number().optional(),
      instructions: z.string().optional(),
      dueAt: z.date().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const task = await createTask(input.businessId, {
        title: input.title,
        description: input.description ?? null,
        platform: input.platform ?? null,
        assignedTo: input.assignedTo ?? null,
        instructions: input.instructions ?? null,
        dueAt: input.dueAt ?? null,
        status: "pending",
      });

      // Notify business owner via feed
      await insertFeedItem({
        businessId: input.businessId,
        feedType: "task_update",
        agentType: "account_manager",
        content: `📋 New task created by your account manager: "${input.title}"${input.description ? `: ${input.description}` : ""}`,
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));

      return task;
    }),

  // Create a task on behalf of a business (for AI auto-task creation)
  createForBusiness: protectedProcedure
    .input(z.object({
      title: z.string().min(1),
      description: z.string().optional(),
      platform: z.string().optional(),
      instructions: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const task = await createTask(biz.id, {
        title: input.title,
        description: input.description ?? null,
        platform: input.platform ?? null,
        assignedTo: null,
        instructions: input.instructions ?? null,
        dueAt: null,
        status: "pending",
      });

      await insertFeedItem({
        businessId: biz.id,
        feedType: "task_update",
        agentType: "system",
        content: `📋 New task added to your queue: "${input.title}"${input.platform ? ` (${input.platform})` : ""}. Your account manager will handle this.`,
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));

      // Notify platform owner that a new task needs attention
      notifyOwner({
        title: `New Task: ${biz.name}`,
        content: `Task: "${input.title}"\nBusiness: ${biz.name}${input.platform ? `\nPlatform: ${input.platform}` : ""}${input.description ? `\nDetails: ${input.description}` : ""}`,
      }).catch((e) => backgroundWriteFailed("the note to the staff", e));

      return task;
    }),

  // Done on a row that asks first (a lead: signed or lost; the desk, 10-14): the answer, recorded by the trade.
  answerDone: protectedProcedure
    .input(z.object({ taskId: z.number(), choice: z.string().max(40) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const task = (await getTasksByBusiness(biz.id)).find((t) => t.id === input.taskId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "That one is no longer there." });
      const said = await (await import("../verticalModule")).doneAnswerFor(biz as never, task as never, input.choice, currentLogin() ? "owner" : whoActs(biz.userId, ctx.user.id));
      if (said == null) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing to answer on that one. Nothing was changed." });
      return { text: said };
    }),

  // Owner: update the status of one of their OWN tasks (single-owner model).
  updateMineStatus: protectedProcedure
    .input(z.object({
      taskId: z.number(),
      status: z.enum(["pending", "in_progress", "done", "escalated"]),
      notes: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tasks = await getTasksByBusiness(biz.id);
      const task = tasks.find((t) => t.id === input.taskId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "That reminder is no longer there." });

      // ONE DONE LOG (G3.5): done goes through the one door that records when and who with its Done line, in one
      // transaction; taken back off done, it leaves the Done tab again (New feature 1). Each change is its own line on the
      // record of changes: no feed line or activity log repeats it.
      if (input.status === "done") {
        try { await completeTask(biz.id, input.taskId, currentLogin() ? "owner" : whoActs(biz.userId, ctx.user.id)); }
        catch (e) { if (e instanceof DoneRefused) throw new TRPCError({ code: "BAD_REQUEST", message: e.message }); throw e; }
      }
      else if (task.status === "done") await reopenTask(biz.id, input.taskId, input.status);
      else await setTaskStatus(biz.id, input.taskId, input.status);

      return { success: true };
    }),

  // Owner: permanently delete one of their OWN tasks. If the task carries a
  // pre-drafted scheduled campaign that hasn't gone out yet, cancel that too
  // (reject it) so it both stops firing AND doesn't dangle as "scheduled" in the
  // Marketer. This is the real "stop this scheduled send" action.
  deleteMine: protectedProcedure
    .input(z.object({ taskId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tasks = await getTasksByBusiness(biz.id);
      const task = tasks.find((t) => t.id === input.taskId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "That reminder is no longer there." });

      const sa = scheduledOf(task);
      let cancelledCampaignId: number | undefined;
      if (sa?.campaignId) {
        const campaign = await campaignOf(biz.id, sa.campaignId);
        // Only touch a campaign that's still parked for this scheduled send, never
        // a draft/sent one the owner may be using elsewhere.
        if (campaign && campaign.status === "scheduled") {
          const w = await rejectCampaign(biz.id, sa.campaignId);
          if (!w.ok && !w.unmet) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: w.refused });
          if (w.ok) cancelledCampaignId = sa.campaignId;
        }
      }

      // Taken off his list, kept (rule 5): marked removed, its change line written by the store.
      await removeTask(biz.id, input.taskId);

      if (cancelledCampaignId) {
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: "system",
          content: `🛑 Cancelled scheduled "${task.title}". It won't be sent.`,
          metadata: { cancelled: true, taskId: input.taskId, campaignId: cancelledCampaignId },
        }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      }
      return { success: true, cancelledCampaignId };
    }),

  // Owner: snooze a reminder or a due task. It rings again at the new time.
  snoozeMine: protectedProcedure
    .input(z.object({ taskId: z.number(), minutes: z.number().int().min(5).max(60 * 24 * 14) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tasks = await getTasksByBusiness(biz.id);
      const task = tasks.find((t) => t.id === input.taskId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "That reminder is no longer there." });
      const at = new Date(Date.now() + input.minutes * 60_000);
      await moveTask(biz.id, input.taskId, at);
      return { success: true, at: at.toISOString() };
    }),

  // Owner: manually override a task's priority (null clears it → auto-computed).
  setMinePriority: protectedProcedure
    .input(z.object({
      taskId: z.number(),
      priority: z.enum(["high", "medium", "low"]).nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tasks = await getTasksByBusiness(biz.id);
      const task = tasks.find((t) => t.id === input.taskId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "That reminder is no longer there." });
      await writeTask(biz.id, input.taskId, { priority: input.priority }, { op: "priority" });
      return { success: true };
    }),

  // Update task status / assignment (super admin)
  update: superAdminProcedure
    .input(z.object({
      taskId: z.number(),
      businessId: z.number(),
      status: z.enum(["pending", "in_progress", "done", "escalated"]).optional(),
      assignedTo: z.number().nullable().optional(),
      instructions: z.string().optional(),
      notes: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const { taskId, businessId, notes, ...data } = input;
      const notOnFile = () => new TRPCError({ code: "NOT_FOUND", message: `Task #${taskId} is not on file for that business. Nothing was changed.` });
      // Only the named business's own task (10-17): another business's id changes nothing. Each change is written through
      // the task's store and is its own line on the record of changes (no activity log repeats it).
      const updateData: { assignedTo?: number | null; instructions?: string } = {};
      if (data.assignedTo !== undefined) updateData.assignedTo = data.assignedTo;
      if (data.instructions !== undefined) updateData.instructions = data.instructions;
      if (Object.keys(updateData).length && !(await writeTask(businessId, taskId, updateData))) throw notOnFile();
      if (data.status === "done") {
        // ONE DONE LOG (G3.5): the account manager's done is the door's one change line and its Done line.
        let done;
        try { done = await completeTask(businessId, taskId, "manager"); }
        catch (e) { if (e instanceof DoneRefused) throw new TRPCError({ code: "BAD_REQUEST", message: e.message }); throw e; }
        if (!done) throw notOnFile();
      } else if (data.status !== undefined) {
        const [was] = (await getTasksByBusiness(businessId)).filter((t) => t.id === taskId);
        if (!was) throw notOnFile();
        if (was.status === "done") await reopenTask(businessId, taskId, data.status);
        else await setTaskStatus(businessId, taskId, data.status, { op: data.status === "escalated" ? "escalate" : "status" });
      }

      // If escalated, notify owner and post feed item
      if (data.status === "escalated" && businessId) {
        const biz = await getBusinessById(businessId);
        await insertFeedItem({
          businessId,
          feedType: "task_update",
          agentType: "account_manager",
          content: `🔔 Task escalated to senior team: "${notes ?? "Needs attention"}"`,
        }).catch((e) => backgroundWriteFailed("the note to his feed", e));
        notifyOwner({
          title: `Task Escalated: ${biz?.name ?? `Business #${businessId}`}`,
          content: `Task #${taskId} has been escalated.${notes ? `\nNote: ${notes}` : ""}`,
        }).catch((e) => backgroundWriteFailed("the note to the staff", e));
      }

      return { success: true };
    }),

  // Super admin: delete any task (and cancel a still-scheduled linked campaign).
  remove: superAdminProcedure
    .input(z.object({ taskId: z.number(), businessId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const all = await getTasksByBusiness(input.businessId);
      const task = all.find((t) => t.id === input.taskId);
      const sa = task ? scheduledOf(task) : null;
      if (sa?.campaignId) {
        const campaign = await campaignOf(input.businessId, sa.campaignId);
        if (campaign && campaign.status === "scheduled") {
          const w = await rejectCampaign(input.businessId, sa.campaignId);
          if (!w.ok && !w.unmet) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: w.refused });
        }
      }
      // Taken off the list, kept (rule 5); its change line is the store's.
      if (!(await removeTask(input.businessId, input.taskId))) {
        throw new TRPCError({ code: "NOT_FOUND", message: `Task #${input.taskId} is not on file for that business. Nothing was changed.` });
      }
      return { success: true };
    }),

  /**
   * Do it now.
   *
   * The line was "people like clicking buttons and executing functions", and this is
   * that button. A task in the queue used to be inert unless something had already armed
   * it with a scheduledAction, so the list was a list of reminders to go and do the work
   * somewhere else, which is the fragmentation the whole product exists to end.
   *
   * The crew decides HOW at the moment the owner presses it, not when the task was filed.
   * That ordering matters: a task filed without an armed action cannot execute itself
   * overnight. Pressing the button is the consent.
   *
   * Every gate downstream is preserved, executeGoalActionHeadless holds sends for
   * approval exactly as a chat turn does, and an action the crew cannot do honestly comes
   * back as the owner's to keep rather than being guessed at.
   */
  runNow: protectedProcedure
    .input(z.object({ taskId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });

      const task = (await getTasksByBusiness(biz.id)).find((t) => t.id === input.taskId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "That task is gone." });
      if (task.status === "done") return { ran: false, done: true, note: "That one is already done." };

      // Already armed (a scheduled campaign, a recurring job): run the action it was given
      // rather than asking the model to invent a new one for the same words.
      const armed = scheduledOf(task);

      // ONE BRAIN (Improvement 12): an unarmed task goes to the same Claude turn as a sentence,
      // through the unattended door. Always, since Improvement 35 retired the CHAT_ONE_BRAIN
      // switch, and with it the separate model that used to choose an action (taskRun.ts).
      {
        const { goalStepThroughLoop } = await import("../routers"); // dynamic import breaks the circular dep
        if (!armed?.action) {
          const brief = task.description ? `${task.title}. ${task.description}` : task.title;
          const r = await goalStepThroughLoop(biz as never, ctx.user.id, `Do this task on the owner's list now: ${brief}`, { tz: biz.timezone ?? null, source: "do it now", caller: "background" });
          // The model could not be reached: the task is left exactly as it was, and he is told
          // so. It used to come back as "needs you", as if it were his to do by hand.
          if (r.kind === "failed") return { ran: false, yours: false, note: r.note };
          if (r.kind === "owner") {
            await writeTask(biz.id, task.id, { priority: /* rule4-ok: the raise this step makes when no priority is set; it writes, never reads */ task.priority ?? "high" }, { op: "priority" }).catch((e: unknown) => backgroundWriteFailed("raising the task's priority", e));
            return { ran: false, yours: true, note: r.note };
          }
          // The task's mark, or said that it was not written (G8b).
          const unmarked = await markRun(biz.id, task.id, r.held, r.notes.join(" "));
          const note = r.notes.join(" ") + unmarked;
          await insertFeedItem({
            businessId: biz.id, feedType: "task_update", agentType: "system",
            content: r.held ? `"${task.title}" is ready and waiting on your approval.` : note,
            metadata: { link: "/task-queue", cta: "Open your list", taskId: task.id },
          } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
          await insertActivityLog({
            businessId: biz.id, actorType: "human", actorId: ctx.user.id, actorName: ctx.user.email,
            action: "task_run_now", details: `Ran task #${task.id} (${r.actions.join(", ")}, one brain): ${task.title}`,
          }).catch((e) => backgroundWriteFailed("the activity log line (task_run_now)", e));
          return { ran: true, held: r.held, note };
        }
      }
      const decision = { action: armed.action, args: armed.args ?? {}, note: `Ran ${task.title}.` };

      if (decision.action === "owner") {
        await writeTask(biz.id, task.id, { priority: /* rule4-ok: the raise this step makes when no priority is set; it writes, never reads */ task.priority ?? "high" }, { op: "priority" }).catch((e: unknown) => backgroundWriteFailed("raising the task's priority", e));
        return { ran: false, yours: true, note: decision.note };
      }

      const { executeGoalActionHeadless } = await import("../routers"); // dynamic import breaks the circular dep
      const result = await executeGoalActionHeadless(biz as never, ctx.user.id, decision, {
        brief: task.description ? `${task.title}. ${task.description}` : task.title,
        tz: biz.timezone ?? null,
      });

      if ("blockedToOwner" in result) {
        return { ran: false, yours: true, note: result.blockedToOwner };
      }

      // A held send is NOT finished work. The task stays open and moves to in_progress, so
      // the list keeps showing it until the owner has actually approved the thing.
      const unmarked = await markRun(biz.id, task.id, result.held, result.note);

      await insertFeedItem({
        businessId: biz.id,
        feedType: "task_update",
        agentType: "system",
        content: result.held
          ? `⏸ "${task.title}" is ready and waiting on your approval.`
          : `✅ ${result.note}`,
        metadata: { link: "/task-queue", cta: "Open your list", taskId: task.id },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

      await insertActivityLog({
        businessId: biz.id, actorType: "human", actorId: ctx.user.id, actorName: ctx.user.email,
        action: "task_run_now", details: `Ran task #${task.id} (${decision.action}): ${task.title}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (task_run_now)", e));

      return { ran: true, held: result.held, note: result.note + unmarked };
    }),
});

/** Said after a task that ran when its mark on the list could not be written (G8b). */
const TASK_NOT_MARKED = " It could not be marked on your list just now, so the task may still show as open there.";

/**
 * A task run now, marked on his list: held for his yes, it stays open (in progress) with the run's note; finished, it is
 * done by the crew through the one door (its change line and its Done line together, ONE DONE LOG), the run's note kept
 * beside it. "" when marked; the sentence that says it was not, otherwise (G8b).
 */
async function markRun(businessId: number, taskId: number, held: boolean, detail: string): Promise<string> {
  const outcome = { status: held ? "awaiting_approval" : "done", detail, at: new Date().toISOString() };
  try {
    if (held) await writeTask(businessId, taskId, { status: "in_progress", outcome: outcome as never }, { op: "status" });
    else await completeTask(businessId, taskId, "crew", { columns: { outcome } });
    return "";
  } catch (e) {
    console.error(`[tasks] biz=${businessId} task #${taskId} ran but could not be marked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return TASK_NOT_MARKED;
  }
}
