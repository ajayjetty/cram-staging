/**
 * In-process background scheduler.
 *
 * The app previously had NO worker, so anything "queued"/"scheduled" sat forever
 * (reported bug: "scheduled posts never run"). This polls on a fixed interval and
 * advances due work. It is self-contained (a setInterval in this Node process) -
 * no external cron/queue service required.
 *
 * Current responsibility: surface due social posts. Real auto-publishing to social
 * platforms needs each platform's posting API (not yet wired), so a due post is
 * moved to "manual_required" and the owner is notified, it stops silently sitting
 * in the queue. When a platform posting integration lands, swap that branch for a
 * real publish call.
 */
import { getDueQueuedSocialPosts, getDueReminderTasks, getBusinessById, getUserById, insertFeedItem, insertActivityLog, getSocialConnection, getAllBusinesses, getActiveBusinesses, updateBusiness, getAppointmentsStartingWithin, getPushTokensForBusiness } from "../db";
import { appointmentRows } from "../appointmentBook";
import { writePost } from "../posts";
import { expireDueOffers } from "../offers";
import { claimHeadsUp, claimTaskForProcessing, noteHeadsUpPhones, remindersForHeadsUp, setTaskStatus } from "../taskStore";
import { writeAppointment } from "../appointmentBook";
import { publishPost } from "../socialPublisher";
import { isEmailConfigured, emailBrandFromBusiness, ownerInbox, supportReplyTo } from "../mail";
import { notifyOwner } from "./notification";
import { runDueScheduledActions } from "../routers";
import { runWaitingQueuedTurns } from "../queuedTurns";
import { sendAppointmentNotification, canBeReminded, rungOccasion, rungUntried } from "../routers/appointments";
import { appointmentHolderOf as appointmentMessagesOf, appointmentWords } from "../appointmentHold";
import { RUNGS, dueRung, noShowRisk, retoldOf, sentRungs, tellNow, toldOf, withTold } from "../goalActions/noShow";
import { hasZone, safeZone } from "../timezone";
import { briefingEmailOff, briefingWorthEmailing, buildBriefingPayload, isBriefingDue, renderBriefingEmail } from "../briefing";
import { sendPush, sendPushTold } from "../push";
import { ringPlan } from "../today";
import { ringInChat } from "../reminderInChat";
import { reapStaleJobs } from "../jobs";
import { runGrowthLoopTick } from "../growthLoop";
import { growthLoopEnabled } from "../growthBrain";
import { processAutopilot } from "../autopilot";
import { runVicTick, vicDisabled } from "../vicSales";
import { runDueSequenceSteps } from "../sequenceRunner";
import { processAssetExtraction, extractionDisabled } from "../assetLibrary";
import { runGmbSyncTick, gmbSyncDisabled } from "../gmbSync";
import { runSignalsTick, signalsDisabled } from "../signals";
import { checkPendingDomains } from "../sendingDomain";
import { budgetUsedUp, creditTick } from "../modelCredit";
import { runSiteGrowthTick } from "../siteGrowth";
import { giveUpTicker, keepLease, mayTick, stillTicker } from "./tickerLease";
import { timedJob, withBusinessScope } from "../tenant";
import { backgroundWriteFailed, optionalRead } from "../notRead";

/**
 * ONE BUSINESS'S WORK, INSIDE ITS OWN SCOPE (Improvement 116). Each job below first finds what
 * is due across every account: that sweep is ours and crosses accounts on purpose, and it runs
 * outside any scope as it always has. Then each business's share of the work runs inside that
 * business's scope, so with the wall on the database itself keeps it to that account's rows, as
 * it does for a signed-in request. With the wall off this is a plain call.
 */
const asBusiness = <T>(businessId: number, work: () => Promise<T>): Promise<T> => withBusinessScope(businessId, () => work());

const POLL_INTERVAL_MS = 60_000;
let running = false; // in-flight lock so overlapping ticks can't double-process

/** How recently an owner must have signed in for their account to be worth ranking.
 *  Two weeks is long enough to cover a holiday, short enough that an abandoned signup
 *  stops costing anything within a fortnight. */
const GROWTH_LOOP_ACTIVE_DAYS = 14;

async function processDueSocialPosts(): Promise<void> {
  const due = await getDueQueuedSocialPosts();
  if (due.length === 0) return;

  for (const post of due) await asBusiness(post.businessId, async () => {
    try {
      // Try to AUTO-PUBLISH via the aggregator when the business has linked its
      // accounts; otherwise (or on failure) fall back to ASSISTED, flag it for a
      // human to post. Either way the post leaves "queued" so it's not re-picked.
      // The connector resolves this business's own account internally, we no longer
      // hand it a credential. Previously this passed `accessToken`, a platform OAuth
      // token from a different system, which could only ever 4xx: auto-publish looked
      // wired but could never succeed.
      const result = await publishPost({
        businessId: post.businessId, platform: post.platform,
        content: post.content, imageUrl: post.imageUrl,
      });

      if (result.mode === "published") {
        await writePost(post.businessId, post.id, { status: "posted", postedAt: new Date(), failureReason: null }, { op: "post" });
        await insertFeedItem({
          businessId: post.businessId, feedType: "task_update", agentType: "social",
          content: `✅ Your scheduled ${post.platform} post was published automatically.`,
          metadata: { platform: post.platform, postId: post.id, published: true },
        }).catch((e) => backgroundWriteFailed("auto-published post feed line", e));
        await insertActivityLog({ businessId: post.businessId, actorType: "system", action: "social_post_published", details: `Auto-published ${post.platform} post #${post.id}${result.id ? ` (${result.id})` : ""}` }).catch((e) => backgroundWriteFailed("auto-published post activity log", e));
        return;
      }

      // Auto-publish was tried and refused. Keep the platform's own words on the post -
      // this is the message the owner needs ("Instagram posts require media content"),
      // and it previously existed ONLY in the activity log, where nobody looks.
      await writePost(post.businessId, post.id, { status: "manual_required", failureReason: result.error ?? null }, { op: "post" });
      await insertFeedItem({
        businessId: post.businessId, feedType: "task_update", agentType: "marketer",
        // Don't say "ready to publish" when we just failed to publish it, that reads
        // as nothing having gone wrong.
        content: result.error
          ? `⚠️ Your ${post.platform} post couldn't be published automatically: ${result.error}`
          : `⏰ Your scheduled ${post.platform} post is due now and is ready to publish.`,
        metadata: { platform: post.platform, postId: post.id, scheduled: true, error: result.error ?? null },
      }).catch((e) => backgroundWriteFailed("scheduled post due feed line", e));
      await notifyOwner({
        title: `Scheduled post due: ${post.platform}`,
        content: `A scheduled ${post.platform} post is due to be published.\n\nContent:\n${post.content}`,
      }).catch((e) => backgroundWriteFailed("scheduled post due owner notice", e));
      await insertActivityLog({
        businessId: post.businessId, actorType: "system", action: "scheduled_post_due",
        details: `Scheduled ${post.platform} post #${post.id} reached its publish time${result.error ? ` (auto-publish skipped: ${result.error})` : ""}`,
      }).catch((e) => backgroundWriteFailed("scheduled post due activity log", e));
    } catch (err) {
      console.error(`[Scheduler] Failed to process social post #${post.id}:`, err);
    }
  });
  console.log(`[Scheduler] Processed ${due.length} due social post(s).`);
}

/**
 * A task or reminder whose time has come RINGS: a push on the owner's phone, or an email
 * when the account has no phone app (or no phone took the push). It no longer marks the
 * task done: it stays on Today until the owner ticks it off or snoozes it (New feature 1).
 * Only a ring that reached nobody at all escalates, so it surfaces instead of vanishing.
 */
async function processDueTaskReminders(): Promise<void> {
  const due = await getDueReminderTasks();
  if (due.length === 0) return;

  for (const task of due) await asBusiness(task.businessId, async () => {
    try {
      // Atomically claim it FIRST (cross-process lock for the shared DB) so a
      // second scheduler instance can't fire a duplicate reminder.
      const claimed = await claimTaskForProcessing(task.businessId, task.id);
      if (!claimed) return;

      const reminder = !!(task as { reminder?: boolean }).reminder;
      const title = reminder ? "Reminder" : "Due now";
      const devices = (await getPushTokensForBusiness(task.businessId)).length;
      // ITS HEADS-UP ALREADY RANG HIS PHONE FOR THIS TIME, 15 minutes before (processReminderHeadsUps): not rung on it twice.
      // rule4-ok: headsUpPhones is the count the code wrote when the heads-up rang; none written, none rang
      const headsUp = reminder && task.headsUpFor && task.dueAt && new Date(task.headsUpFor).getTime() === new Date(task.dueAt).getTime() ? (task.headsUpPhones ?? 0) : 0;
      // A reminder is typed (kind reminder, by its id) for the 10-22 phone; `tab` and `section` kept so the earlier phone still routes it.
      const rang = headsUp > 0
        ? { accepted: headsUp, heldBack: 0 }
        : devices
          ? await sendPushTold(task.businessId, {
            title, body: task.title, ...(reminder ? { kind: "reminder" as const } : {}),
            data: { tab: "today", section: reminder ? "reminders" : "tasks", taskId: task.id },
          })
          : { accepted: 0, heldBack: 0 };
      const pushed = rang.accepted;
      // KEPT FROM HIS PHONE BY HIS OWN CHOICE (that kind off, or his quiet hours): not emailed instead, and not escalated.
      const byChoice = pushed === 0 && rang.heldBack > 0;

      let emailed = false;
      let emailError = "";
      const plan = ringPlan(devices, pushed);
      if (plan.email && !byChoice && isEmailConfigured()) {
        const biz = await getBusinessById(task.businessId);
        const owner = biz ? await getUserById(biz.userId) : undefined;
        const to = ownerInbox(biz, owner);
        if (to) {
          // His own reminder, to his own inbox, by the one door (sendDoor.ts sendOwnMail owner reads the same ownerInbox, DECISIONS 1dj).
          const result = await (await import("../sendDoor")).sendOwnMail({ kind: "owner", businessId: task.businessId }, {
            subject: `⏰ ${title}: ${task.title}`,
            text: `${reminder ? "Your reminder" : "This is due now"}${biz ? ` from ${biz.name}` : ""}.\n\n${task.title}${task.description ? `\n${task.description}` : ""}\n\nIt stays on Today until you mark it done or snooze it.`,
            fromName: biz?.name ?? "Cram",
            // A reply to a reminder reaches a person on our team (Bug 132).
            replyTo: supportReplyTo(),
          });
          emailed = result.success;
          emailError = result.error ?? "";
        }
      }

      // It stays open. Only a ring that reached nobody escalates.
      const reached = pushed > 0 || emailed;
      if (!reached && plan.email && emailError) await setTaskStatus(task.businessId, task.id, "escalated", { op: "escalate" });

      // And in the chat, always: the one place that is there when no phone and no inbox is.
      await ringInChat(task, reminder, { pushed, emailed, ...(byChoice ? { byChoice: true } : {}) });

      await insertFeedItem({
        businessId: task.businessId,
        feedType: "task_update",
        agentType: "system",
        content: reached
          ? `⏰ ${title}: ${task.title}${task.description ? `: ${task.description}` : ""} (${pushed > 0 ? "on your phone" : "emailed you"}). It stays on Today until you mark it done.`
          : byChoice
            ? `⏰ ${title}: ${task.title}${task.description ? `: ${task.description}` : ""} (not sent to your phone: your notification settings keep it quiet now). It stays on Today until you mark it done.`
            : `⚠️ ${title} for "${task.title}" reached no phone and no inbox${emailError ? ` (${emailError})` : ""}. It is on Today.`,
        metadata: { taskId: task.id, reminder, pushed, emailed, link: `/app/today?tab=${reminder ? "reminders" : "tasks"}&focus=${task.id}` },
      }).catch((e) => backgroundWriteFailed("task reminder feed line", e));

      await insertActivityLog({
        businessId: task.businessId,
        actorType: "system",
        action: "task_reminder_fired",
        details: `${title} for task #${task.id} "${task.title}": ${pushed > 0 ? `push to ${pushed}` : emailed ? "emailed" : "reached nobody"}${emailError ? ` (${emailError})` : ""}`,
      }).catch((e) => backgroundWriteFailed("task reminder activity log", e));
    } catch (err) {
      // Unexpected failure → escalate so it surfaces instead of vanishing.
      await setTaskStatus(task.businessId, task.id, "escalated", { op: "escalate" }).catch((e: unknown) => backgroundWriteFailed("task escalation after a failed reminder", e));
      console.error(`[Scheduler] Failed to remind task #${task.id}:`, err);
    }
  });
  console.log(`[Scheduler] Fired ${due.length} task reminder(s).`);
}

/**
 * A REMINDER RINGS HIS PHONE 15 MINUTES BEFORE ITS TIME (the owner's phone redesign, 10-22): a heads-up, typed (kind reminder, by
 * its id), checked against his choices like every notification. Claimed per due time (headsUpFor), so it rings once for each
 * time the reminder is set to; the phones that took it are kept on the reminder, and at its time it is not rung on them again.
 * The ring at its time (processDueTaskReminders) still says it in the chat and on Today.
 */
async function processReminderHeadsUps(): Promise<void> {
  const soon = await remindersForHeadsUp();
  if (soon.length === 0) return;
  for (const task of soon) await asBusiness(task.businessId, async () => {
    try {
      if (!task.dueAt || !(await claimHeadsUp(task.businessId, task.id, new Date(task.dueAt)))) return;
      // The minutes as they are: a reminder set ten minutes ahead says ten.
      const mins = Math.max(1, Math.round((new Date(task.dueAt).getTime() - Date.now()) / 60_000));
      const sent = await sendPush(task.businessId, {
        title: `Reminder in ${mins} minute${mins === 1 ? "" : "s"}`, body: task.title, kind: "reminder",
        data: { tab: "today", section: "reminders", taskId: task.id },
      });
      await noteHeadsUpPhones(task.businessId, task.id, sent);
    } catch (err) {
      console.error(`[Scheduler] the heads-up for reminder #${task.id} failed:`, err);
    }
  });
}

// Expire offers whose end date has passed → keep stored status accurate and let
// the owner know a promo ended (marketing/receptionist already stop using it via
// getActiveOffers' date check; this tidies the status + notifies).
async function processExpiredOffers(): Promise<void> {
  try {
    const expired = await expireDueOffers();
    for (const o of expired) {
      await asBusiness(o.businessId, () => insertFeedItem({
        businessId: o.businessId, feedType: "task_update", agentType: "marketer",
        content: `🏷️ Your offer "${o.title}" has ended and is no longer being promoted.`,
        metadata: { link: `/offers?focus=${o.id}`, cta: "View offers" },
      })).catch((e) => backgroundWriteFailed("offer ended feed line", e));
    }
    if (expired.length) console.log(`[Scheduler] Expired ${expired.length} offer(s).`);
  } catch (e) {
    console.error("[Scheduler] offer expiry error:", (e as any)?.message);
  }
}

/**
 * The no-show ladder (catalog rows 95/117, server/goalActions/noShow.ts).
 *
 * Was: ONE reminder inside 24h. Now: 72h ("plenty of notice, reply R and we'll move it" -
 * the rung that actually saves the slot, because the desk can still refill it), 24h ("reply
 * C to confirm"), and a same-day nudge ONLY for bookings the business's own history says
 * are at risk. Each rung is stamped on the appointment, so a restart or a second scheduler
 * never texts anyone twice.
 */
export async function processDueAppointmentReminders(): Promise<void> {
  const upcoming = await getAppointmentsStartingWithin(RUNGS[0].hoursBefore + 1);
  if (!upcoming.length) return;
  const now = Date.now();
  const byBusiness = new Map<number, typeof upcoming>();
  for (const a of upcoming) {
    const list = byBusiness.get(a.businessId) ?? [];
    list.push(a);
    byBusiness.set(a.businessId, list);
  }
  let sent = 0;
  for (const [businessId, appts] of Array.from(byBusiness.entries())) await asBusiness(businessId, async () => {
    try {
      const biz = await getBusinessById(businessId);
      if (!biz) return;
      // The whole history once per business, risk is scored from this customer's own past.
      const history = (await appointmentRows(businessId)) as never[];
      // A business with no time zone on file gets no reminder timed by a guess (BUILD-1031 rule 4): skipped, said on the log.
      if (!hasZone(biz.timezone)) { console.warn(`[reminders] biz=${businessId}: no time zone on file; its reminders wait until it is set`); return; }
      const tz = safeZone(biz.timezone);
      // A trade that holds an appointment's messages for the owner's yes (Improvement 70): a
      // reminder that comes due is drafted and held, never sent from here.
      const holder = await appointmentMessagesOf(biz);
      for (const a of appts) {
        try {
          const risk = noShowRisk(a as never, history, now);
          const rung = dueRung(a as never, now, risk);
          if (!rung) continue;
          const already = Array.from(sentRungs(a as never));
          // NOBODY TO REMIND IS NOT A REMINDER SENT (Bug 157). A showing for someone with no email
          // and no phone on file was stamped as reminded 24 seconds after it was booked: the
          // record said a reminder had gone, and when a contact was added later that rung never
          // rang. With nothing to send to, nothing is tried and nothing is stamped; the rung
          // rings once a contact is on file while it is still due. A send that was TRIED is
          // stamped as before, gone or failed, so a number a provider refuses is not tried
          // again every minute for two days.
          if (!canBeReminded(a as never)) continue;
          if (holder) {
            // HELD, NOT SENT. The rung is stamped as dealt with, so it is not drafted again every
            // minute; the time the customer has been TOLD is left as it was, because nothing
            // has reached them. One that could not be held is not stamped and is tried again.
            const heldId = await holder.hold(biz, a as never, "reminder", appointmentWords(biz.name, a as never, "reminder", tz));
            if (heldId == null) continue;
            await writeAppointment(businessId, a.id, { ...withTold([...already, rung], toldOf(a as never)) }, "ladder");
            continue;
          }
          // EACH RUNG IS ITS OWN SEND. The three reminders read the same, and the mailer's
          // duplicate check took the day-before email for a copy of the three-day one: it was
          // skipped, and this still wrote "Sent ... the day-before reminder". The rung is named
          // to the check (never in the words), so each goes once.
          // The text too goes through the duplicate check, as the scheduler's own (Bug 168): a
          // restart between the text and the stamp below used to text the customer twice.
          // The customer was last told ANOTHER time (the appointment was moved away and back):
          // this reminder is a new send even with words that went before (Bug 171).
          const r = await sendAppointmentNotification(biz, a as never, "reminder", tz, rungOccasion(rung, a.id, retoldOf(a as never, a.startsAt)), true, { by: "booked", appointmentId: a.id });
          // NOTHING WAS TRIED: the duplicate check could not be made (the ledger did not answer),
          // so nothing went and nothing is known to have gone. Not stamped: the rung is tried
          // again on the next tick. A database hiccup used to drop the reminder for good.
          if (rungUntried(r)) continue;
          // Said as sent only when something went NOW: a rung whose message had already gone
          // (a restart between the send and the stamp) is stamped and not announced twice.
          // Written BEFORE the stamp: a stamp that failed used to leave the line unwritten for
          // good (the next tick finds the message already gone and says nothing).
          if ((r.sms && !r.smsAlready) || (r.email && !r.emailAlready)) {
            sent++;
            await insertFeedItem({
              businessId, feedType: "briefing", agentType: "receptionist",
              content: `Sent ${a.customerName} the ${rung === "72h" ? "3-day" : rung === "24h" ? "day-before" : "same-day"} reminder for their appointment${a.service ? " (" + a.service + ")" : ""}${rung === "2h" ? `, flagged as likely to slip (${risk.reasons.join(", ")})` : ""}.`,
            } as never).catch((e) => backgroundWriteFailed("reminder sent feed line", e));
          }
          // With the rung: which time the customer has now been told, when this reminder went
          // (now, or before under this same occasion). A reminder that reached nobody tells nothing.
          await writeAppointment(businessId, a.id, {
            ...withTold([...already, rung], r.sms || r.email ? tellNow(a as never, a.startsAt) : toldOf(a as never)),
            ...(rung === "24h" ? { reminderSentAt: new Date() } : {}),
          }, "ladder");
        } catch (e) {
          console.error(`[Scheduler] ladder rung failed for appointment #${a.id}:`, (e as { message?: string })?.message);
        }
      }
    } catch (e) {
      console.error("[Scheduler] appointment reminder error:", (e as { message?: string })?.message);
    }
  });
  if (sent) console.log(`[Scheduler] No-show ladder sent ${sent} reminder(s).`);
}

/**
 * The growth loop's turn of the crank (docs/GROWTH-LOOP-IMPLEMENTATION.md, Phase D):
 * refresh + persist each business's opportunities, and capture outcomes from work that
 * finished. See server/growthLoop.ts.
 *
 * ⚠️ This step does NOT rank. Ranking is the only part that costs money, and paying for
 * it on a timer means paying to re-order pages nobody has open, overnight, for dormant
 * accounts, forever. It's triggered by an owner actually opening the Opportunities page
 * instead (`dashboard.getOpportunities`), so the LLM spend follows people rather than
 * row count. Everything left here is database work: cheap, and worth doing in the
 * background so an owner's first visit already has fresh opportunities and credited
 * outcomes waiting.
 *
 * Bounded on purpose: a few businesses per tick on a rotating cursor, so the cost
 * per tick stays flat no matter how many accounts exist. Gated on GROWTH_LOOP -
 * with the flag off this is a single boolean check and the tick is unchanged.
 *
 * NOTE: the doc lists "advance in-progress tasks" as a separate loop step. That
 * already exists as `runDueScheduledActions()` above, a task carrying a
 * `scheduledAction` executes when its time comes. The loop feeds THAT engine
 * (by spawning tasks with lineage) rather than adding a second, racing one.
 */
async function processGrowthLoop(): Promise<void> {
  if (!growthLoopEnabled()) return;
  try {
    await runGrowthLoopTick(
      // Active accounts only. Even free database work isn't worth doing forever for a
      // signup nobody has touched in a fortnight; signing back in makes an account
      // eligible again on the next tick.
      async () => (await getActiveBusinesses(GROWTH_LOOP_ACTIVE_DAYS)).map((b) => ({
        id: b.id, name: b.name, industry: b.industry, vertical: b.vertical,
        googleRating: b.googleRating, goalKeys: b.goalKeys,
      })),
    );
  } catch (e) {
    console.error("[Scheduler] growth loop error:", (e as any)?.message);
  }
}

/** How many briefings one tick will build at most. Building a briefing is a dozen reads
 *  plus one optional LLM call, so a big morning (every business in one timezone comes due
 *  at 8:00 sharp) is spread across ticks, the rest are still due next minute. */
const MAX_BRIEFINGS_PER_TICK = 5;

/**
 * The Daily Briefing (goals spec, Feature C, server/briefing.ts): once per business per
 * LOCAL day, after 8am in the owner's timezone, post the morning digest to the dashboard
 * feed and email it to the OWNER's login address. Businesses are selected from ALL
 * onboarded accounts (not just recently-active ones) on purpose: the email is exactly for
 * the owner who has NOT been opening the app.
 *
 * Idempotency: `businesses.lastBriefingAt` is stamped as soon as the in-app card lands,
 * regardless of email success, a restart mid-morning must not double-post, and a failed
 * email is not worth a duplicate briefing (the in-app card already carries it).
 */
async function processDailyBriefings(): Promise<void> {
  // Ops escape hatch: set DISABLE_BRIEFING_JOB=1 to keep a dev/staging instance sharing
  // the production DB from racing the real scheduler (or from emailing real owners).
  if (process.env.DISABLE_BRIEFING_JOB === "1") return;
  try {
    const all = await getAllBusinesses();
    const now = new Date();
    const due = all.filter((b) =>
      // A business with no time zone on file gets no briefing timed by a guess (BUILD-1031 rule 4).
      b.onboardingCompletedAt && hasZone(b.timezone) && isBriefingDue(now, safeZone(b.timezone), b.lastBriefingAt ?? null),
    );
    if (!due.length) return;

    for (const biz of due.slice(0, MAX_BRIEFINGS_PER_TICK)) await asBusiness(biz.id, async () => {
      try {
        // Build ONCE; the feed card and the email are two renderings of this payload.
        const payload = await buildBriefingPayload(biz);

        // In-app card first, if this insert fails, nothing is stamped and the next
        // tick retries cleanly (no email has gone out either).
        await insertFeedItem({
          businessId: biz.id,
          feedType: "briefing",
          agentType: "system",
          content: payload.opener,
          metadata: { kind: "daily_briefing", payload },
        });

        // Email goes to the business email set in Settings, falling back to the owner's
        // login address when it is empty (ownerInbox, server/mail.ts).
        if (isEmailConfigured()) {
          const owner = await getUserById(biz.userId);
          const to = ownerInbox(biz, owner);
          // One email a day, to the owner, and only when there is something to say; a test
          // account gets the card in the app and no email; a reply reaches our team (Bug 132).
          if (to && briefingWorthEmailing(payload) && !briefingEmailOff(biz.id, to)) {
            const { subject, html, text } = renderBriefingEmail(payload, emailBrandFromBusiness(biz));
            const result = await (await import("../sendDoor")).sendOwnMail({ kind: "owner", businessId: biz.id }, {
              subject, text, html,
              businessId: biz.id, fromName: biz.name,
              replyTo: supportReplyTo(),
            });
            if (!result.success) {
              console.error(`[Scheduler] Briefing email failed for business #${biz.id}: ${result.error}`);
            }
          }
          // No owner email → skip silently; the in-app card is the briefing.
        }

        // And the phone. One notification a day, at the hour the owner already expects
        // the briefing, the only push this product sends on a schedule rather than in
        // response to something the owner did.
        const waiting = payload.needsYes.length;
        const listCount = (payload.yourList ?? []).length;
        void sendPush(biz.id, {
          title: "Your morning briefing",
          body: waiting
            ? `${waiting} thing${waiting === 1 ? "" : "s"} need${waiting === 1 ? "s" : ""} your yes${listCount ? `, and ${listCount} on your list` : ""}.`
            : listCount
              ? `${listCount} thing${listCount === 1 ? "" : "s"} on your list today.`
              : payload.opener.slice(0, 120),
          data: { tab: "today" },
        }).catch((e) => backgroundWriteFailed("morning briefing push", e));

        // Stamp REGARDLESS of email success, the in-app briefing landed.
        await updateBusiness(biz.id, { lastBriefingAt: new Date() });
        await insertActivityLog({
          businessId: biz.id, actorType: "system", action: "daily_briefing_posted",
          details: `Daily briefing for ${payload.dateISO}: ${payload.since.length} since-item(s), ${payload.needsYes.length} approval(s), ${payload.today.length} plan item(s)`,
        }).catch((e) => backgroundWriteFailed("morning briefing activity log", e));
        console.log(`[Scheduler] Daily briefing posted for business #${biz.id} (${payload.dateISO}).`);
      } catch (err) {
        console.error(`[Scheduler] Daily briefing failed for business #${biz.id}:`, err);
      }
    });
  } catch (e) {
    console.error("[Scheduler] daily briefing error:", (e as any)?.message);
  }
}

/** The one-time index of stored files without passages has been started on this process. */
let filesBackfilled = false;

async function tick(): Promise<void> {
  if (running) return; // previous tick still working
  running = true;
  // With more than one server (MANY_SERVERS=1) only the holder of the lease in the database
  // ticks, and it keeps the lease for as long as this tick runs (Improvement 38, step 2).
  let letGo = () => {};
  try {
    if (!(await mayTick())) return;
    letGo = keepLease();
    // Before EACH job below: still the holder? A server that stalled past its lease, or whose
    // renewals failed, stops here and does not run on beside the one that took over.
    const held = (): boolean => {
      if (stillTicker()) return true;
      console.warn("[Scheduler] this server no longer holds the timed jobs' lease; the rest of this tick is left to the one that does.");
      return false;
    };
    // First: any background job still marked running long after the process that was
    // doing it went away. This is the only thing that notices a restart, and without it
    // the owner waits for work nobody is doing any more.
    if (!held()) return;
    await reapStaleJobs().catch((e) => console.error("[Scheduler] stale job reap error:", (e as Error)?.message));

    // Messages he sent while a reply was being written, still waiting with nothing running in their
    // conversation (a restart in between): started now, in order (server/queuedTurns.ts). Not awaited past the start.
    if (!held()) return;
    await runWaitingQueuedTurns().catch((e) => console.error("[Scheduler] waiting messages error:", (e as Error)?.message));
    // THE PLATFORM'S BUDGET (MODEL_CAP_SCOPE=platform, the owner 10-16): used up, the jobs below
    // that call the model are not run this tick. Nothing is taken off a list, so each is still
    // due and runs on the first tick after the budget comes back. Sends and reminders that need
    // no model go on. Said in the log once per period.
    const usedUp = await budgetUsedUp().catch((e) => optionalRead("the platform's model budget", e));
    const modelWork = (name: string): boolean => {
      if (!usedUp) return true;
      const key = `${usedUp.month}:${name}`;
      if (!heldLogged.has(key)) { heldLogged.add(key); console.log(`[Scheduler] the platform's model budget for ${usedUp.month} is used up: ${name} is held until it comes back`); }
      return false;
    };
    // READ MY REPORTS OVERNIGHT (plan item d, server/readTonight.ts): the reports and flyers waiting for his hour, started now.
    if (!held()) return;
    if (modelWork("overnight report reads")) await import("../readTonight").then((m) => m.startDueReads()).catch((e) => console.error("[Scheduler] overnight reads error:", (e as Error)?.message));
    if (!held()) return;
    await runDueScheduledActions(); // execute scheduled actions whose time has come (its model actions are held inside)
    // Follow-up ladders (server/sequences.ts): the next due touch for anyone still on one.
    // Before the social/task jobs because a person who booked overnight must exit the ladder
    // before its next message is even considered.
    if (!held()) return;
    await runDueSequenceSteps().catch((e) => console.error("[Scheduler] sequence drain error:", (e as Error)?.message));
    if (!held()) return;
    await processDueSocialPosts();
    if (!held()) return;
    await processReminderHeadsUps();
    if (!held()) return;
    await processDueTaskReminders();
    if (!held()) return;
    await processDueAppointmentReminders();
    if (!held()) return;
    await processExpiredOffers();
    if (!held()) return;
    if (modelWork("growth loop")) await processGrowthLoop(); // last: it only reads + ranks, so let real work go first
    if (!held()) return;
    if (modelWork("daily briefings")) await processDailyBriefings(); // after real work: the digest should describe a settled morning
    // The autopilot drain runs LAST of all, it spends real work (LLM calls, artifacts)
    // on the crew's own initiative, so everything the owner scheduled goes first, and
    // the briefing it may feed describes a morning that has already settled. Its own
    // try/catch so a bad drain can never take the tick's other jobs with it (it also
    // guards internally; this is the belt to that brace). Kill switch: AUTOPILOT_DISABLED=1.
    if (!held()) return;
    try {
      if (modelWork("goal steps (autopilot)")) await processAutopilot();
    } catch (err) {
      console.error("[Scheduler] autopilot error:", err);
    }
    // Vic (Sales & Win-back) drafts follow-ups for fresh leads and lapsed regulars -
    // awaiting_approval tasks only, nothing sends without the owner. Same isolation
    // as autopilot: its own try/catch, kill switch VIC_DISABLED=1.
    if (!held()) return;
    try {
      if (!vicDisabled() && modelWork("follow-up drafts (Vic)")) await runVicTick();
    } catch (err) {
      console.error("[Scheduler] vic error:", err);
    }
    // His stored files with no passages in the search index (search_files): indexed once per
    // process, in the background, so a file stored before every kind was indexed is found too.
    if (!held()) return;
    if (!filesBackfilled) {
      filesBackfilled = true;
      void import("../retrieval/fileIndex").then((m) => m.backfillAllFiles())
        .catch((err) => console.error("[Scheduler] file index backfill error:", (err as Error)?.message));
    }
    // Asset extraction (Brain B2): caption/tag newly uploaded library media with the
    // vision model, a few per tick. Kill switch: ASSET_EXTRACTION_DISABLED=1.
    if (!held()) return;
    try {
      if (!extractionDisabled() && modelWork("picture captions")) await processAssetExtraction();
    } catch (err) {
      console.error("[Scheduler] asset extraction error:", err);
    }
    // Google reviews: pull new ones for connected listings, a few businesses per tick.
    // Read-only, nothing is posted to Google here. Kill switch: GMB_SYNC_DISABLED=1.
    if (!held()) return;
    try {
      if (!gmbSyncDisabled()) await runGmbSyncTick();
    } catch (err) {
      console.error("[Scheduler] gmb review sync error:", err);
    }
    // Channel signals (Brain B3): GBP performance + internal engagement into daily
    // rows, ~once per business per day. Kill switch: SIGNALS_DISABLED=1.
    if (!held()) return;
    try {
      if (!signalsDisabled()) await runSignalsTick();
    } catch (err) {
      console.error("[Scheduler] signals error:", err);
    }
    // The model key's balance, every ten minutes: low and empty reach our team (Bug 124).
    if (!held()) return;
    try {
      await creditTick();
    } catch (err) {
      console.error("[Scheduler] credit check error:", err);
    }
    // Sending domains still waiting on DNS: ask the provider every 15 minutes and tell
    // the owner when it verifies, so nobody has to remember the Check button.
    // Kill switch: DOMAIN_CHECK_DISABLED=1.
    if (!held()) return;
    try {
      await checkPendingDomains();
    } catch (err) {
      console.error("[Scheduler] sending-domain check error:", err);
    }
    // The weekly learning pass (Brain B4, server/learning.ts) is STOPPED (the owner, 10-26): it wrote an empty businessLearnings row
    // about every 30 s (11,675 by 10-26). It is not run here. The rows on file stay (rule 5); the business read still carries them.
    // The AI-website engine (server/siteGrowth.ts): draft a site at birth for accounts
    // that have their facts, grow PUBLISHED sites from real material (band 2: applied,
    // reported, revertible). OPT-IN, SITE_GROWTH=on, optionally fenced to specific
    // businesses with SITE_GROWTH_ONLY_BIZ, so a dev instance on the shared database
    // can never draft for accounts it shouldn't touch. Bounded per tick internally.
    if (!held()) return;
    try {
      if (modelWork("site growth")) await runSiteGrowthTick();
    } catch (err) {
      console.error("[Scheduler] site growth error:", err);
    }
  } catch (err) {
    console.error("[Scheduler] Tick error:", err);
  } finally {
    letGo();
    running = false;
    // Stopped while this tick ran: the lease goes on now that the tick is over, not before,
    // or the next server would tick beside it.
    if (stopped) void giveUpTicker();
  }
}

/** Start the background scheduler. Safe to call once at server startup. */
export function startScheduler(): void {
  // Local testing runs against the shared database, so a laptop's scheduler would send
  // the pilots' due emails and ladders with unreleased code. SCHEDULER_DISABLED=1 stops
  // every job at once; deployments leave it unset.
  if (process.env.SCHEDULER_DISABLED === "1") {
    console.log("[Scheduler] SCHEDULER_DISABLED=1, background jobs are off on this instance.");
    return;
  }
  console.log(`[Scheduler] Starting in-process scheduler (every ${POLL_INTERVAL_MS / 1000}s).`);
  // Fire once shortly after boot, then on the interval.
  bootTick = setTimeout(() => { void timedJob(tick); }, 5_000);
  everyTick = setInterval(() => { void timedJob(tick); }, POLL_INTERVAL_MS);
}

/** This process was told to stop ticking (a deploy). */
let stopped = false;
let bootTick: ReturnType<typeof setTimeout> | null = null;
/** Which held jobs were said in the log this period. */
const heldLogged = new Set<string>();
let everyTick: ReturnType<typeof setInterval> | null = null;

/**
 * No more ticks on this process. A deploy stops the old process only after the new one
 * is up, and both would otherwise send the same due reminders (Bug 30). A tick already
 * running finishes: `schedulerBusy` says when.
 */
export function stopScheduler(): void {
  if (bootTick) clearTimeout(bootTick);
  if (everyTick) clearInterval(everyTick);
  bootTick = everyTick = null;
  // The lease is handed on so the next server ticks at once (nothing with one server). A
  // tick still running keeps it until it ends.
  stopped = true;
  if (!running) void giveUpTicker();
}

export function schedulerBusy(): boolean {
  return running;
}

