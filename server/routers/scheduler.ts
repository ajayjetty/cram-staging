import { backgroundWriteFailed } from "../notRead";
import { draftCampaign, editCampaign, pauseCampaign, scheduleCampaign } from "../campaigns";
import { titleWithoutEmDashes } from "../../shared/noDashes";
import { anyCapability } from "../capabilities/registry";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getTasksByBusiness,
  getCustomersByBusinessId,
  insertFeedItem,
  insertActivityLog,
} from "../db";
import { resolveDueAt, formatInZone, safeZone } from "../timezone";
import { describeRecurrence, nextRun, recurrenceOf, recurrenceValues, type Recurrence } from "../recurrence";
import { createTask, removeTask, scheduledOf, scheduledValues, writeTask } from "../taskStore";
import { RefusedWrite } from "../entities/store";

/** A schedule the task's contract refused (a rule that ends after some runs with no count): said as it is, nothing written. */
const said = (e: unknown): never => {
  if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  throw e;
};

/** Human summary of a recurrence rule, one module owns the wording (server/recurrence.ts). */
const summarize = (rec: Recurrence, dueAt: Date, tz?: string): string => describeRecurrence(rec, dueAt, tz);

const recurrenceSchema = z.object({
  freq: z.enum(["once", "daily", "weekly", "monthly", "quarterly"]),
  dueAtISO: z.string().optional(),                                   // one-time: local wall-clock "YYYY-MM-DDTHH:mm" or ISO
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),    // weekly: 0=Sun … 6=Sat
  dayOfMonth: z.number().int().min(1).max(31).optional(),            // monthly / quarterly: 1–31
  timeHHmm: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),          // weekly: "HH:mm"
  ends: z.object({
    type: z.enum(["never", "after", "on"]),
    count: z.number().int().positive().optional(),
    onISO: z.string().optional(),
  }).optional(),
});

export const schedulerRouter = router({
  /** Build the structured schedule and store it as a (possibly recurring) task. */
  create: protectedProcedure
    .input(z.object({
      action: z.enum(["create_campaign", "create_social_post", "run_geo_analysis", "send_review_requests", "reminder"]),
      title: z.string().min(1),
      campaignType: z.enum(["email", "sms"]).optional(),
      goal: z.string().optional(),                  // offer / social topic / reminder text
      platform: z.string().optional(),              // social platform OR review platform
      recipientEmails: z.array(z.string().email()).optional(),
      recipientPhones: z.array(z.string()).optional(),
      sendMode: z.enum(["auto", "draft"]).optional(),
      recurrence: recurrenceSchema,
      tz: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tz = safeZone(input.tz);
      const rec = input.recurrence;

      // First run.
      let dueAt: Date | null;
      let h = 9, mi = 0;
      if (rec.freq === "once") {
        dueAt = resolveDueAt(rec.dueAtISO, tz);
      } else {
        const [hh, mm] = (rec.timeHHmm ?? "09:00").split(":");
        h = +hh; mi = +mm;
        dueAt = nextRun({ freq: rec.freq, daysOfWeek: rec.daysOfWeek, dayOfMonth: rec.dayOfMonth, h, mi, tz }, new Date());
      }
      if (!dueAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a valid future date/time for this schedule." });
      if (dueAt.getTime() < Date.now() - 60_000) throw new TRPCError({ code: "BAD_REQUEST", message: "That time is in the past, choose a future time." });

      // Per-action args.
      let args: Record<string, unknown> = {};
      let scheduledCampaignId: number | undefined;
      if (input.action === "create_campaign") {
        const campaignType = /* rule4-ok: a new campaign's channel when none is asked; said back when made */ input.campaignType ?? "email";
        const goal = input.goal ?? input.title;
        args = { campaignType, goal };
        // Create the draft NOW (status "scheduled") so it shows in Marketer immediately;
        // write the copy in the BACKGROUND so hitting "Schedule it" stays instant. The
        // run handler sends this exact draft (via the task's scheduledCampaignId).
        scheduledCampaignId = await draftCampaign(biz.id, { name: input.title, channel: campaignType, scheduledFor: dueAt });
        void (async () => {
          try {
            const { buildCampaignCopy } = await import("../routers"); // dynamic import breaks the circular dep
            const { content } = await buildCampaignCopy(biz, { campaignType, goal });
            const w = await editCampaign(biz.id, scheduledCampaignId!, { words: content });
            if (!w.ok) throw new Error(w.refused);
          } catch (e) {
            console.error("[scheduler.create] background copy generation failed:", e);
          }
        })();
      } else if (input.action === "create_social_post") {
        args = { platform: input.platform ?? "instagram", request: input.goal ?? input.title };
      } else if (input.action === "send_review_requests") {
        args = { platform: input.platform ?? "google" };
      } else if (input.action === "reminder") {
        args = { text: input.goal ?? input.title };
      }

      const sendMode = input.sendMode ?? "draft";
      // The action waiting for its time, on the task's typed columns (step 6); how often it runs again is its typed schedule (G3.5).
      const scheduled = scheduledValues({
        action: input.action,
        args,
        campaignId: scheduledCampaignId, // pre-drafted campaign the run handler will send
        sendMode,
        sendToAll: sendMode === "auto" && (input.action === "create_campaign"),
        recipientEmails: input.recipientEmails,
        recipientPhones: input.recipientPhones,
      });
      const schedule: Recurrence = {
        freq: rec.freq,
        daysOfWeek: rec.daysOfWeek,
        dayOfMonth: rec.dayOfMonth,
        timeHHmm: rec.freq !== "once" ? (rec.timeHHmm ?? "09:00") : undefined,
        h, mi, tz,
        ends: rec.ends,
        runCount: 0,
      };

      await createTask(biz.id, {
        title: input.title,
        description: summarize({ freq: rec.freq, daysOfWeek: rec.daysOfWeek, dayOfMonth: rec.dayOfMonth, timeHHmm: rec.timeHHmm, ends: rec.ends }, dueAt, tz),
        platform: null,
        assignedTo: null,
        instructions: null,
        dueAt,
        status: "pending",
        ...scheduled,
        ...recurrenceValues(schedule),
      }).catch(said);

      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "system",
        content: `🗓️ Scheduled: "${input.title}": ${summarize({ freq: rec.freq, daysOfWeek: rec.daysOfWeek, dayOfMonth: rec.dayOfMonth, timeHHmm: rec.timeHHmm, ends: rec.ends }, dueAt, tz)} (first run ${formatInZone(dueAt, tz)}).`,
        metadata: { scheduled: true, action: input.action, dueAt: dueAt.toISOString() },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      await insertActivityLog({
        businessId: biz.id, actorType: "ai", actorId: ctx.user.id,
        action: "schedule_created", details: `Scheduler: ${input.action} "${input.title}" (${rec.freq}) first run ${dueAt.toISOString()}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (schedule_created)", e));

      return { ok: true, firstRunISO: dueAt.toISOString(), firstRunLabel: formatInZone(dueAt, tz) };
    }),

  /** Upcoming scheduled items for the Scheduler panel's "Upcoming" tab. */
  listUpcoming: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const tasks = await getTasksByBusiness(biz.id);
    return tasks
      .filter((t) => t.scheduledActionName != null && t.status !== "done")
      .sort((a, b) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0))
      .map((t) => {
        const sa = scheduledOf(t)!;
        const rec = recurrenceOf(t);
        return {
          id: t.id,
          title: titleWithoutEmDashes(t.title),
          action: sa.action,
          // Where the item opens: its capability's declared page (server/capabilities/define.ts), the scheduled campaign's own
          // draft when it has one; the Task Queue for one with no page.
          link: (() => { const page = anyCapability(sa.action)?.page?.link; return page ? (sa.campaignId ? `${page}?focus=${sa.campaignId}` : page) : "/task-queue"; })(),
          campaignId: sa.campaignId ?? null,
          sendMode: sa.sendMode ?? "draft",
          nextRunISO: t.dueAt?.toISOString() ?? null,
          nextRunLabel: t.dueAt ? formatInZone(t.dueAt, rec?.tz) : "",
          summary: rec ? summarize(rec, t.dueAt ?? new Date(), rec.tz) : "One-time",
          runCount: rec?.runCount ?? 0,
          // A goal's recurring job says which goal it belongs to (server/recurringJobs.ts).
          goal: sa.missionTitle ?? null,
          freq: rec?.freq ?? "once",
          dayOfMonth: rec?.dayOfMonth ?? null,
        };
      });
  }),

  /** Cancel (delete) a scheduled item. If an email was pre-drafted for it, revert that
   *  campaign to a plain draft (don't leave it "scheduled" with no task to fire it, and
   *  don't throw away the copy the crew already wrote, the owner can send or delete it). */
  cancel: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const task = (await getTasksByBusiness(biz.id)).find((t) => t.id === input.id);
      const sa = task ? scheduledOf(task) : null;
      // Taken off his list, kept (rule 5): it never rings again.
      await removeTask(biz.id, input.id);
      // Said when the campaign could not go back to a draft (G8b): the schedule is gone, so it will not send, but it may still read as scheduled.
      if (sa?.campaignId) await pauseCampaign(biz.id, sa.campaignId).then((w) => { if (!w.ok && !w.unmet && !w.missing) throw new Error(w.refused); }).catch((e: unknown) => {
        console.error(`[scheduler] biz=${biz.id} campaign #${sa.campaignId} could not go back to a draft: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The schedule is cancelled and it will not send, but the campaign could not be put back to a draft just now, so it may still show as scheduled." });
      });
      return { ok: true, keptDraft: !!sa?.campaignId };
    }),

  /** Fire a scheduled item immediately instead of waiting for its time. Sets dueAt to
   *  now and runs the scheduler pass right away (dynamic import breaks the circular dep
   *  with routers.ts; the atomic task claim inside prevents any double-run with the tick). */
  runNow: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const task = (await getTasksByBusiness(biz.id)).find((t) => t.id === input.id);
      if (!task || !task.scheduledActionName || task.status === "done") throw new TRPCError({ code: "NOT_FOUND", message: "That schedule is no longer there." });
      await writeTask(biz.id, input.id, { dueAt: new Date(Date.now() - 1000), status: "pending" }, { op: "run now" });
      try {
        const { runDueScheduledActions } = await import("../routers");
        await runDueScheduledActions();
      } catch (e) {
        // If the immediate pass fails, the 60s tick still picks it up, don't hard-fail.
        console.error("[scheduler.runNow] immediate run failed:", e);
      }
      return { ok: true };
    }),

  /** Change when a scheduled item next runs (and its recurrence). Recomputes dueAt the
   *  same way create does, then updates the task in place. */
  reschedule: protectedProcedure
    .input(z.object({ id: z.number(), recurrence: recurrenceSchema, tz: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const task = (await getTasksByBusiness(biz.id)).find((t) => t.id === input.id);
      if (!task || !task.scheduledActionName) throw new TRPCError({ code: "NOT_FOUND", message: "That schedule is no longer there." });

      const tz = safeZone(input.tz);
      const rec = input.recurrence;
      let dueAt: Date | null;
      let h = 9, mi = 0;
      if (rec.freq === "once") {
        dueAt = resolveDueAt(rec.dueAtISO, tz);
      } else {
        const [hh, mm] = (rec.timeHHmm ?? "09:00").split(":");
        h = +hh; mi = +mm;
        dueAt = nextRun({ freq: rec.freq, daysOfWeek: rec.daysOfWeek, dayOfMonth: rec.dayOfMonth, h, mi, tz }, new Date());
      }
      if (!dueAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a valid future date/time for this schedule." });
      if (dueAt.getTime() < Date.now() - 60_000) throw new TRPCError({ code: "BAD_REQUEST", message: "That time is in the past, choose a future time." });

      const sa = scheduledOf(task)!;
      // Keep the pre-drafted campaign's scheduled time in sync so Marketer shows the new date.
      // NOT SOFTENED (G8b): a campaign whose date could not be moved stops the change, so the two never disagree.
      if (sa.campaignId) {
        const w = await scheduleCampaign(biz.id, sa.campaignId, dueAt);
        if (!w.ok && !w.unmet) throw new TRPCError({ code: "BAD_REQUEST", message: w.refused });
      }
      // The new schedule on the task's typed columns, its count of runs so far kept; the action it runs is unchanged.
      const schedule: Recurrence = {
        freq: rec.freq,
        daysOfWeek: rec.daysOfWeek,
        dayOfMonth: rec.dayOfMonth,
        timeHHmm: rec.freq !== "once" ? (rec.timeHHmm ?? "09:00") : undefined,
        h, mi, tz,
        ends: rec.ends,
        runCount: recurrenceOf(task)?.runCount ?? 0,
      };

      await writeTask(biz.id, input.id, {
        dueAt,
        status: "pending",
        description: summarize({ freq: rec.freq, daysOfWeek: rec.daysOfWeek, dayOfMonth: rec.dayOfMonth, timeHHmm: rec.timeHHmm, ends: rec.ends }, dueAt, tz),
        ...recurrenceValues(schedule),
      }, { op: "reschedule" }).catch(said);
      return { ok: true, nextRunISO: dueAt.toISOString(), nextRunLabel: formatInZone(dueAt, tz) };
    }),
});
