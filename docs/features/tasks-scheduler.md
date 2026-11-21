# Task Queue + Scheduler

Back to [index](README.md). Related: [command-bar-orchestrator.md](command-bar-orchestrator.md) (`create_task`/`schedule_action`), [marketing.md](marketing.md) (scheduled sends).

---

## Task Queue, `tasks` router (mounted as `taskQueue`)
- **What it does:** Human-in-the-loop work queue. Owners manage their own tasks; super-admins manage all. Transparent deterministic urgency ranking; scheduled-campaign tasks show linked copy and can cancel the send on delete.
- **UI entry:** Sidebar "Task Queue" → `/task-queue` → `client/src/pages/TaskQueue.tsx`.
- **tRPC** (`taskQueue`, `routers.ts:3452`):
  - Owner: `listMine` (`tasks.ts:41`), `createForBusiness` (`:91`, AI auto-task → notifies platform owner), `updateMineStatus` (`:138`, pending|in_progress|done|escalated), `deleteMine` (`:176`), `setMinePriority` (`:215`, null → auto).
  - Super-admin: `listAll`, `listByBusiness`, `create`, `update`, `remove`.
- **Urgency:** manual `priority` (high|medium|low, nullable) always wins; else `computeTaskUrgency` (`shared/urgency.ts:34`) scores from due-date pressure + escalated + age>7d + has-platform. Client sorts hottest-first, sinks done (`TaskQueue.tsx:186-199`).
- **deleteMine flow:** if `scheduledAction.campaignId` and campaign still `scheduled` → `updateCampaignStatus(…, "rejected")` (the real "stop this scheduled send") → `deleteTask` → feed "🛑 Cancelled scheduled…".
- **Gotchas:** Feed/notification items link to `/task-queue` but there is **no task-id URL param** that scrolls/expands a specific task (page uses local click-to-expand). Linked scheduled-campaign copy is shown inline with an "Edit in Marketer" jump. Manual-priority override UI is owner-only.

## Scheduler, in-process 60s worker
- **What it does:** Self-contained `setInterval` (no external cron/queue). Each tick advances all due work. In-flight lock prevents overlapping ticks; per-item atomic DB claim prevents cross-process double-processing.
- **File:** `server/_core/scheduler.ts`, `startScheduler()` (`:207`), `POLL_INTERVAL_MS = 60_000`, first fire 5s after boot. Started inside `server.listen` (`index.ts:174`).
- **`tick()` (`:190`) runs in order:**
  1. `runDueScheduledActions()` (`routers.ts:918`), claims task, executes `scheduledAction` (create_campaign / create_social_post / run_geo_analysis / send_review_requests / reminder), auto-send vs draft, re-arms weekly recurrence. Authoring in `server/routers/scheduler.ts` (`schedulerRouter`: `create`, `listUpcoming`, `cancel`, `runNow`, `reschedule`).
  2. `processDueSocialPosts()` (`:40`), try `publishPost`; on failure → `manual_required` + notify owner (auto-publish not fully wired, see [marketing.md](marketing.md)).
  3. `processDueTaskReminders()` (`:88`), `claimTaskForProcessing` first, email owner; delivered → `done`, failed → `escalated`.
  4. `processDueAppointmentReminders()` (`:170`), within ~24h, `sendAppointmentNotification("reminder", BUSINESS_TZ)`, stamp `reminderSentAt`.
  5. `processExpiredOffers()` (`:153`), `expireDueOffers` + feed notice.
- **APIs:** `RESEND_API_KEY`/`SENDGRID_API_KEY` (reminder/appointment email), `TWILIO_*` (appointment SMS). Timezone `BUSINESS_TZ` (`server/timezone.ts:14`).
- **Gotchas:**
  - **Cross-process safety:** `claimTaskForProcessing` (`db.ts:1333`) atomically stamps `remindedAt` only if null (returning-rows lock) so a deployed instance + a local dev instance on the same DB never double-fire. **Every due-item handler must claim before acting.**
  - All appointment reminder labels use PST/PDT, not the recipient's zone.
  - Recurring re-arm uses `nextWeeklyRun` (`timezone.ts:125`) with DST-correct wall-clock→UTC (`wallClockToUtc`).
  - `scheduledAction` isNull split is done in JS (SQL isNull on the jsonb column proved unreliable).

## Timezone engine, `server/timezone.ts`
- `BUSINESS_TZ` (single knob, PST), `resolveDueAt`, `parseWhen` (NL time phrases, the weak model passes verbatim words, server computes the instant), `wallClockToUtc`/`zoneOffsetMinutes` (DST-safe), `weekdayDateConflict`/`findTimeReferences` (ambiguity guards so a hallucinated date is never silently scheduled, used by the orchestrator's time-clarify block).
