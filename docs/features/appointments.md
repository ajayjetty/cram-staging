# Appointments

Back to [index](README.md). Related: [receptionist.md](receptionist.md) (call auto-capture), [tasks-scheduler.md](tasks-scheduler.md) (reminders).

Router `appointments` (`server/routers.ts:3438`), page `client/src/pages/Appointments.tsx` (`/appointments`). Table `appointments` (`drizzle/schema.ts:770`).

> **Business timezone is fixed: `BUSINESS_TZ = America/Los_Angeles` (PST/PDT)**, everything is entered, stored-resolved, rendered, and reminded in PT regardless of owner/caller location.

---

## Book appointment (dashboard direct-create)
- **What it does:** Owner books directly (status `scheduled`) and optionally auto-sends the customer a confirmation.
- **UI:** "Book an appointment" form (`Appointments.tsx:88`).
- **tRPC:** `appointments.create` → shared `bookAppointment` (`appointments.ts:53`, `:82`).
- **Flow:** validate ISO `startsAt` → `bookAppointment(status:"scheduled")` → if `sendConfirmation` + phone/email → `sendAppointmentNotification("confirmation")`, stamp `confirmationSentAt` → feed item.
- **APIs:** `TWILIO_*` (SMS), `RESEND_API_KEY`/`SENDGRID_*` (email).
- **Gotchas:** Server passes `tz: BUSINESS_TZ`; client renders "PT" via `inBizTz` (`Appointments.tsx:23`). Also creatable via the command bar (`create_appointment`, owner-trusted → direct), see [orchestrator](command-bar-orchestrator.md).

## Receptionist auto-create pending (from a call)
- **What it does:** A caller booking request with a resolvable time creates a `requested` appointment; nothing reaches the customer until the owner approves.
- **UI:** violet "pending approval / from a call" card (`Appointments.tsx:146`) with "Approve & notify" / reject.
- **Flow:** `finalizeCall` (`twilio.ts:319`) resolves `appointment.when` via `parseWhen`/`resolveDueAt` in `BUSINESS_TZ` → `bookAppointment(status:"requested", sendConfirmation:false)` → "needs your approval" feed item. Summarizer emits structured `appointment {requested, service, when}` (`receptionist.ts:311`).
- **Gotchas:** Vague/absent time → NOT guessed (stays in the call summary). Caller words copied verbatim ("next Tuesday at 2pm") and parsed server-side in PST.

## Approve requested → scheduled
- `appointments.approve` (`appointments.ts:104`), verifies ownership, sets `scheduled`, sends confirmation if phone/email, stamps `confirmationSentAt`. Returns `{notified:{sms,email}}` → UI toasts.

## Status management + reminders
- `setStatus` (`:119`, enum `requested|scheduled|confirmed|completed|cancelled|no_show`), `sendReminder` (`:129`, stamps `reminderSentAt`), `remove` (`:140`, soft → `cancelled`). Shared notifier `sendAppointmentNotification` (`:28`).
- **UI:** filters, search, from/to date, status dropdown (all/active/completed/no_show), pending-only chip; per-row Remind/Complete/No-show/Cancel.
- **Auto-reminders:** the [scheduler](tasks-scheduler.md) `processDueAppointmentReminders` sends within ~24h in `BUSINESS_TZ`.
- **Gotchas:** `list` returns all; client hides `cancelled`. Schema comment omits `requested` but code uses it (added for call auto-capture).
