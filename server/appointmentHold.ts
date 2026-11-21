/**
 * AN APPOINTMENT'S MESSAGES, AND THE ONES THAT WAIT FOR THE OWNER'S YES (Improvement 70, the
 * desk's decision 10-01).
 *
 * For most trades a booking confirms at once and its reminders go by themselves: a dentist's
 * patient expects both. A trade can say its appointments' messages are HELD instead
 * (`appointmentMessages` on its module, server/verticals/types.ts): then the confirmation and
 * each reminder are drafted and wait for his yes, the way that trade holds its other messages,
 * and nothing reaches the customer until he says so. Shared code asks the trade and names none.
 *
 * WHAT IS HERE: the words of a confirmation and a reminder (one place, so the message he
 * approves is the message that would have gone), and the two things a held message needs at
 * the moment of sending, whichever door changed the appointment since it was drafted:
 *   - does the appointment it was written for still stand at that time (`heldAppointmentStands`);
 *   - once it went, the appointment records that the customer was told (`heldAppointmentSent`),
 *     as it does when the message goes at once.
 */
import { getAppointmentById } from "./db";
import { writeAppointment } from "./appointmentBook";

/**
 * How this business's trade holds an appointment's messages, or null when they go at once
 * (verticalModule.ts, appointmentMessagesOf). Looked up LAZILY: the trades' modules import shared
 * code that imports this file, and a static import here would load every trade's module into
 * every file that books or moves an appointment.
 */
export async function appointmentHolderOf(biz: { id: number } & Record<string, unknown>) {
  return (await import("./verticalModule")).appointmentMessagesOf(biz);
}
import { sentRungs, tellNow, withTold } from "./goalActions/noShow";
import { safeZone } from "./timezone";

/** An appointment's time as the customer and the owner read it, in the business's own zone. */
export function whenLabel(startsAt: Date | string, tz?: string | null): string {
  return new Date(startsAt).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: safeZone(tz) });
}

export type AppointmentWords = {
  /** The text message, and the line the email carries. */
  text: string;
  subject: string;
  emailText: string;
  /** The time as said in it. */
  when: string;
};

/** The words of an appointment's confirmation or reminder. Pure. */
export function appointmentWords(
  bizName: string, a: { customerName: string; service?: string | null; startsAt: Date | string }, kind: "confirmation" | "reminder", tz?: string | null,
): AppointmentWords {
  const when = whenLabel(a.startsAt, tz);
  const svc = a.service ? ` (${a.service})` : "";
  const text = kind === "confirmation"
    ? `${bizName}: your appointment${svc} is booked for ${when}. Reply to reschedule.`
    // No long dash in what a customer reads (Bug 163, the owner's rule): a full stop, nothing else changed.
    : `${bizName} reminder: your appointment${svc} is ${when}. See you then. Reply to reschedule.`;
  const subject = kind === "confirmation" ? `Appointment confirmed: ${bizName}` : `Reminder: your appointment at ${bizName}`;
  // The email as a HELD message carries it: signed off with the business's name alone. (Sent at
  // once, a confirmation's sign-off still has its long dash, written where it always was in
  // routers/appointments.ts: it is on the desk's list with the other texts and waits for its word.)
  const emailText = `Hi ${a.customerName},\n\n${text}\n\n${bizName}`;
  return { text, subject, emailText, when };
}

/** What a held message of an appointment was written for: the appointment, and the time it names. */
export type HeldAppointmentRef = { id: number; startsAt: string; which: "confirmation" | "reminder" };

const LIVE = new Set(["scheduled", "confirmed"]);

/**
 * Does the appointment a held message was written for still stand, at the time the message
 * names? Null when it does. Otherwise why the message is not sent, in his words, and whether
 * that is FINAL: the appointment is gone, off, moved or past, so the message can never go and
 * is retired by the caller (it stayed on his list as waiting for good; the read of 10-01). A
 * check that could not be made is not final: nothing is sent, and it still waits. Read at the
 * moment of sending, so no door that moves or cancels an appointment has to remember the message.
 */
export async function heldAppointmentStands(businessId: number, ref: HeldAppointmentRef, nowMs = Date.now()): Promise<{ why: string; final: boolean } | null> {
  let a: Awaited<ReturnType<typeof getAppointmentById>>;
  try { a = await getAppointmentById(ref.id); }
  catch { return { why: "I could not check the appointment just now, so it was not sent. Say send it again in a moment", final: false }; }
  const gone = (why: string) => ({ why: `${why}, so it was not sent and is no longer waiting`, final: true });
  if (!a || a.businessId !== businessId) return gone("the appointment it was written for is no longer on the calendar");
  if (!LIVE.has(String(a.status ?? ""))) return gone(`the appointment is marked ${String(a.status ?? "").replace("_", " ")} now`);
  const at = new Date(a.startsAt).getTime();
  if (at !== Date.parse(ref.startsAt)) return gone("the appointment was moved after this was written, and it names the old time");
  if (at <= nowMs) return gone("the appointment's time has passed");
  return null;
}

/**
 * A held message of an appointment went: the appointment records that the customer was told,
 * as it does when the message goes at once. A confirmation stamps the confirmation; a reminder
 * stamps the reminder and the time the customer has now been told (server/goalActions/noShow.ts).
 */
export async function heldAppointmentSent(businessId: number, ref: HeldAppointmentRef): Promise<void> {
  const a = await getAppointmentById(ref.id);
  if (!a || a.businessId !== businessId) return;
  if (ref.which === "confirmation") { await writeAppointment(businessId, a.id, { confirmationSentAt: new Date() }, "sent"); return; }
  await writeAppointment(businessId, a.id, { reminderSentAt: new Date(), ...withTold(sentRungs(a as never), tellNow(a as never, a.startsAt)) }, "sent");
}
