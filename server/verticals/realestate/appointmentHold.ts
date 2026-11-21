/**
 * ON A BROKERAGE, AN APPOINTMENT'S CONFIRMATION AND ITS REMINDERS WAIT FOR HIS YES (Improvement
 * 70, the desk's decision 10-01; the owner: "I guess, I don't know", so the desk's pick stands).
 *
 * "Book Robin Sample for a walkthrough Thursday at 2pm" booked it and sent Robin a confirmation
 * at once, and a reminder later by itself. A showing holds its confirmation for his yes. So the
 * same kind of sentence sent or held depending on which tool was picked, and a client could be
 * messaged with nothing having waited for him. Now both are held, like a showing's: drafted in
 * the words that would have gone, on his list under what waits for his yes, sent by "send it".
 *
 * ONE WORD TO CHANGE BACK: `APPOINTMENT_MESSAGES`. "held" is the rule above. "at_once" is how
 * it was (and how every other trade still is): the module then gives no hook, and shared code
 * sends as before. Nothing else needs to change.
 *
 * A message held here is tied to its appointment and the time it names. At the moment of
 * sending that is read again (server/appointmentHold.ts): an appointment moved, cancelled or
 * past is not sent. Moving or cancelling one from chat withdraws what waits for it.
 */
import { backgroundWriteFailed } from "../../notRead";
import { randomUUID } from "node:crypto";
import { zoneOf } from "./zone";
import { getBusinessById, getTasksByBusiness, insertFeedItem } from "../../db";
import { completeTask } from "../../taskStore";
import { agentTypeFor } from "../../../shared/workOwners";
import { isTwilioConfigured } from "../../twilio";
import { withoutEmDashes } from "../../../shared/noDashes";
import type { HeldAppointmentRef } from "../../appointmentHold";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { byTask, heldRowsOf, insertHeldTask, markResolved, waitingOf } from "./heldSendStore";
import { appendToRepair } from "./tenantOps";

export type AppointmentMessages = "held" | "at_once";
/** The one word. "held": wait for his yes. "at_once": send as every other trade does. */
export const APPOINTMENT_MESSAGES = "held" as AppointmentMessages;

type Row = { id: number; title: string; description: string | null; status: string };
const iso = (t: Date | string) => new Date(t).toISOString();

/**
 * The messages still waiting for his yes that were written for this appointment, with the row
 * each is on. Every row that is not closed, as the list of what waits reads it (approveSend.ts,
 * heldRecords): a row he set in progress still holds its message.
 */
async function waitingFor(businessId: number, appointmentId: number): Promise<Array<{ task: Row; drafts: HeldDraft[] }>> {
  const rows = (await getTasksByBusiness(businessId)) as unknown as Row[];
  const held = byTask(await heldRowsOf(businessId, { status: ["held"] }));
  return rows
    .filter((t) => t.status !== "done")
    .map((task) => ({ task, drafts: waitingOf(held.get(task.id)).filter((d) => d.appointment?.id === appointmentId) }))
    .filter((x) => x.drafts.length > 0);
}

/**
 * Withdrawn: the row is closed AND each draft's own row is marked withdrawn, so it can never be
 * sent, even from a task that is opened again (the read of 10-01: only the task's status stood
 * between a withdrawn message and a send). The words say only what is true of a task where part
 * already went: "not sent" is said of the drafts named, nothing else.
 */
async function withdrawRows(businessId: number, rows: Array<{ task: Row; drafts: HeldDraft[] }>, why: string, /** Retire this one draft only; the row closes when nothing else on it waits. */ draftId?: string): Promise<void> {
  for (const { task, drafts } of rows) {
    const retired = draftId ? drafts.filter((d) => d.id === draftId) : drafts;
    if (!retired.length) continue;
    // The task is closed only once the drafts' rows are marked: closed without it, a task opened again could still send.
    // NOT SOFTENED (G8): a mark that could not be written is thrown, never taken as "withdrawn"; the row stays open.
    await markResolved(businessId, retired.map((d) => d.id), "withdrawn");
    await appendToRepair(businessId, task.id, `Withdrawn, not sent: ${why}`);
    // Not softened either (G8b): a close that could not be written is thrown with the rest, never a quiet open row.
    if (retired.length === drafts.length) await completeTask(businessId, task.id, "crew", { trade: true });
  }
}

/**
 * What still waits for an appointment is withdrawn: kept on its row, marked with why, never
 * sent. Returns the kinds that were waiting. `only` narrows it: to one kind, or to the messages
 * that name one time (`startsAt`), so a message that can no longer go is retired without taking
 * a good one written for the appointment's present time with it.
 */
export async function withdrawAppointmentMessages(
  businessId: number, appointmentId: number, why: string, only?: "confirmation" | "reminder" | { startsAt: string } | { draftId: string },
): Promise<Array<"confirmation" | "reminder">> {
  // One draft of a record (a text that can never go, beside an email that still can): that draft alone.
  const draftId = only && typeof only === "object" && "draftId" in only ? only.draftId : undefined;
  const fits = (d: HeldDraft) => !only || (typeof only === "string" ? d.appointment?.which === only : "startsAt" in only ? d.appointment?.startsAt === only.startsAt : true);
  // NOT SOFTENED (the desk, 10-10): a failed read here came back as "nothing was waiting", and no caller's own
  // catch ever heard of it. It is thrown; every caller catches, and the two that speak to him say so.
  const waiting = (await waitingFor(businessId, appointmentId))
    .filter((w) => (draftId ? w.drafts.some((d) => d.id === draftId) : w.drafts.every(fits)));
  await withdrawRows(businessId, waiting, why, draftId);
  return Array.from(new Set(waiting.flatMap((w) => w.drafts.map((d) => d.appointment!.which))));
}

/**
 * Draft one message of an appointment and hold it for his yes. A text when there is a number
 * and texts can be sent from this account, an email when there is an address; both when both,
 * as the message would have gone. Returns the held record's id; null when there is nobody to
 * send to or the saved row cannot be found. A read or save that fails is thrown, never taken as
 * "nothing held" (G8). Nothing is sent.
 */
export async function holdAppointmentMessage(
  biz: { id: number; name: string; email?: string | null },
  appt: { id: number; customerId?: number | null; customerName: string; customerPhone?: string | null; customerEmail?: string | null; service?: string | null; startsAt: Date | string; dealId?: number | null },
  which: "confirmation" | "reminder",
  words: { text: string; subject: string; emailText: string; when: string },
): Promise<number | null> {
  const ref: HeldAppointmentRef = { id: appt.id, startsAt: iso(appt.startsAt), which };
  const waiting = await waitingFor(biz.id, appt.id);
  // The same message for the same time is already waiting: that one is the message (a reminder
  // not yet answered when the next one comes due reads the same; he is not asked twice).
  const same = waiting.find((w) => w.drafts.every((d) => d.appointment?.which === which && d.appointment?.startsAt === ref.startsAt));
  if (same) return same.task.id;
  // A REMINDER NEVER TAKES THE PLACE OF A CONFIRMATION STILL WAITING FOR THE SAME TIME (the read
  // of 10-01). A booking made inside three days had its confirmation withdrawn by the first
  // reminder that came due, a minute later: "send it" then found nothing, and the customer's
  // first word from him would have been a reminder of something never confirmed. The
  // confirmation is the message; the reminder is drafted once it has gone.
  const confirming = which === "reminder" ? waiting.find((w) => w.drafts.every((d) => d.appointment?.which === "confirmation" && d.appointment?.startsAt === ref.startsAt)) : undefined;
  if (confirming) return confirming.task.id;

  const phone = (appt.customerPhone ?? "").trim(), email = (appt.customerEmail ?? "").trim();
  const what = which === "confirmation" ? "Appointment confirmation" : "Appointment reminder";
  const heading = `${what}, ${words.when},`;
  const replyTo = biz.email ?? ((await getBusinessById(biz.id)) as { email?: string | null } | null)?.email ?? null;
  // No long dash in what goes out, and none at the start of a line: a line that opens with one
  // reads as the start of a new held block and the draft is cut in two (leasing.ts, hold).
  // And no en dash either: one typed into a service or a business name does not reach a customer.
  const clean = (body: string) => withoutEmDashes(body).replace(/^\s*[—–]\s*/gm, "").split("–").join("-"); // parse-only: dash characters
  const common = {
    kind: "appointment_message" as const, title: `${heading} to ${appt.customerName}`,
    description: `${heading}${appt.service ? ` for ${appt.service}` : ""}`,
    // Its contact by #id (RC1: linked at creation), so the message waiting reads their email and number as the contact has them.
    recipients: [{ id: /* rule4-ok: an id that matches no record when none is kept, never said */ appt.customerId ?? 0, name: appt.customerName, email, phone: phone || undefined }],
    held: true as const, appointment: ref,
  };
  const drafts: HeldDraft[] = [
    ...(phone && isTwilioConfigured() ? [{ ...common, id: randomUUID(), channel: "sms" as const, to: phone, body: clean(words.text) }] : []),
    ...(email ? [{ ...common, id: randomUUID(), channel: "email" as const, to: email, body: clean(words.emailText), subject: clean(words.subject), ...(replyTo ? { replyTo } : {}) }] : []),
  ];
  if (!drafts.length) return null;

  // The task and its held rows together, by the id the insert returned.
  const id = await insertHeldTask(biz.id, {
    title: common.title,
    // Linked to the booked person's contact by the booking's own #id (Rule 1C), when the booking has one.
    ...(appt.customerId != null ? { contactId: appt.customerId } : {}),
    // And on the booking's deal, by its own #id (plan 11-02, S9): the confirmation is part of that deal's work.
    ...(appt.dealId != null ? { dealId: appt.dealId } : {}),
    description: [`Appointment #${appt.id}: ${appt.customerName}${appt.service ? `, ${appt.service}` : ""}, ${words.when}`, `To: ${appt.customerName} (${drafts.map((d) => d.to).join(", ")})`, "", heldDraftsBlock(drafts, `${what} drafted`, await zoneOf(biz.id))].join("\n"),
  }, drafts).catch((e: unknown) => {
    console.error(`[appointmentHold] biz=${biz.id} appointment ${appt.id}: its ${which} could not be held: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  if (id == null) return null;
  // One message waits for an appointment at a time: the newer one takes the place of an older,
  // which is withdrawn only now that the new one is saved (withdrawn first, a failed save left nothing).
  await withdrawRows(biz.id, waiting, "a newer message for this appointment is waiting in its place.");
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `💬 ${what} to ${appt.customerName}, ${words.when}: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: id },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return id;
}

/** The hook the module gives shared code, or nothing when appointments' messages go at once. */
export const appointmentMessagesHook = APPOINTMENT_MESSAGES === "held"
  ? { hold: holdAppointmentMessage, withdraw: withdrawAppointmentMessages }
  : undefined;
