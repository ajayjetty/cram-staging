import { TRPCError } from "@trpc/server";
import type { Appointment } from "../../drizzle/schema";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getAppointmentById,
  insertFeedItem,
} from "../db";
import { appointmentRows } from "../appointmentBook";
import { createAppointmentRecord, setAppointmentStatus, writeAppointment, type BookFacts } from "../appointmentBook";
import { APPOINTMENT, BOOK_SHAPE, type AppointmentStatus } from "../entities/horizontal/appointment";
import { RefusedWrite } from "../entities/store";
import { isTwilioConfigured } from "../twilio";
// The one send door is read when a message goes (twilio.ts imports this file, and the door reads twilio.ts).
import type { SendApproval } from "../sendDoor";
import { appointmentHolderOf as appointmentMessagesOf, appointmentWords, whenLabel } from "../appointmentHold";
import { isValidTimezone, safeZone } from "../timezone";
import { afterConfirmation, afterHandReminder } from "../goalActions/noShow";
import { backgroundWriteFailed, optionalRead } from "../notRead";
import { shownMany } from "../records/shown";

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

/** What the screen says when what waits for his yes for an appointment could not be read, so nothing was withdrawn. */
export const NOT_WITHDRAWN = "What waits for your yes for this appointment could not be read just now, so it was not taken back. Look under Waiting for you on Today before you approve anything for it.";
/** What the screen says when a confirmation could not be held for his yes. */
export const NOT_HELD = "The confirmation could not be held for your yes just now, so nothing is waiting and nothing was sent.";

/**
 * WHAT WAITS FOR AN APPOINTMENT IS TAKEN BACK, OR IT IS SAID THAT IT COULD NOT BE (the build lane's sweep, 10-10; the
 * desk's rule: a check that cannot be made is said, never passed as fine). The screen's changes withdrew what waits
 * for his yes on a softened read: when the business or the held messages could not be read, a confirmation or
 * reminder for an appointment he had just cancelled stayed waiting under his yes, and the screen said nothing.
 * Returns null when it was taken back or nothing of the kind is held on this account; else the line to show.
 */
async function withdrawOrSay(
  biz: Parameters<typeof appointmentMessagesOf>[0], id: number, why: string, only?: "confirmation" | "reminder",
): Promise<string | null> {
  try {
    const holder = await appointmentMessagesOf(biz);
    if (holder) await holder.withdraw(biz.id, id, why, only);
    return null;
  } catch (e) {
    console.error(`[appointments] biz=${biz.id} appointment ${id}: what waits for it could not be taken back: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return NOT_WITHDRAWN;
  }
}

/**
 * A BOOKING'S TIME IS SAID IN THE BUSINESS'S OWN ZONE (Bug 161).
 *
 * With no zone passed this used the server's own, and the server runs on UTC (utcFirst.ts): a
 * 2:00 PM booking was written "9:00 PM" on Today, and in a confirmation where the business had
 * no zone on file. With none passed it is now the zone the time was READ in (the parsers fall
 * back to the same one), so the words always agree with what was booked.
 */
export { whenLabel };

/**
 * The business's own zone (BUILD-1031 rule 4, the desk's ruling 10-30): set at sign-up and in Settings; none on file stops the booking
 * with his words, never the browser's zone and never a default. The browser's zone is no longer read here.
 */
export const zoneOfBusiness = (biz: { timezone?: string | null } | null | undefined, _browserZone?: string | null): string =>
  safeZone(biz?.timezone);

// Shared by the router (confirmation / manual reminder) and the scheduler (auto
// reminder). Sends SMS (if phone + Twilio) and/or email (if email).
/**
 * Is there anything to send a reminder TO: an email on the appointment, or a phone while texts
 * are set up. With neither, no reminder can go and none is recorded as gone (Bug 157). Pure
 * given whether texts are set up.
 */
export function canBeReminded(a: { customerPhone?: string | null; customerEmail?: string | null }, textsOn: boolean = isTwilioConfigured()): boolean {
  return !!(a.customerEmail ?? "").trim() || (!!(a.customerPhone ?? "").trim() && textsOn);
}

/**
 * WHICH REMINDER THIS IS (the day-before reminder was never sent by email).
 *
 * Every reminder for an appointment reads the same, and the mailer refuses to send the same
 * words to the same address twice: so the three-day reminder went, and the day-before one was
 * skipped as its duplicate and still reported "Sent". Each reminder now says which it is, to
 * the duplicate check only: the words the customer reads are unchanged.
 *  - the ladder's: its appointment and its rung ("72h", "24h", "2h"), so a restart still cannot
 *    send one rung twice;
 *  - one the owner asks for: the business's own day, so his ask goes even after an automatic
 *    reminder with the same words, and a second tap the same day does not send it twice.
 */
/**
 * With the appointment's own id: two people who share a phone and a time are two reminders, and
 * a slot booked again is reminded again. `retold` (noShow.ts, retoldOf) is set when the customer
 * was last told ANOTHER time than this reminder names: it is then a new send, even with words
 * that went before (Bug 171: an appointment moved away and back).
 */
export const rungOccasion = (rung: string, appointmentId?: number | null, retold?: number | null): string =>
  `appointment${appointmentId != null ? ` #${appointmentId}` : ""} reminder, ${rung}${retold != null ? `, told again ${retold}` : ""}`;
/** True when a rung's send was not TRIED on any channel: nothing went, and the duplicate check could not be made. Then the rung is not stamped. Pure. */
export const rungUntried = (r: { sms: boolean; email: boolean; unchecked?: boolean }): boolean => !r.sms && !r.email && !!r.unchecked;
export function askedOccasion(tz?: string | null, now: Date = new Date()): string {
  const day = now.toLocaleDateString("en-CA", { timeZone: safeZone(tz) });
  return `appointment reminder, asked for by the owner on ${day}`;
}

export async function sendAppointmentNotification(
  biz: { id: number; name: string; email?: string | null },
  a: { customerName: string; customerPhone?: string | null; customerEmail?: string | null; customerId?: number | null; service?: string | null; startsAt: Date | string },
  kind: "confirmation" | "reminder",
  tz: string | undefined,
  /** Which reminder this is, for the duplicate check only (rungOccasion, askedOccasion). */
  occasion: string | undefined,
  /**
   * AN AUTOMATIC TEXT IS SENT ONCE (Bug 168, the desk's decision 10-01). Texts were not checked
   * for duplicates at all, so a restart between a reminder's text and its stamp, or a second
   * scheduler, texted the customer twice. Passed true by the SCHEDULER only: the ladder's text
   * goes through the ledger under the same occasion as its email (one per rung). A text the
   * owner asks for himself is never checked: his second tap sends again, as before.
   */
  automatic: boolean,
  /** His yes, typed (sendDoor.ts): his press, or the appointment on his book (its confirmation and its reminders). */
  approval: SendApproval,
): Promise<{
  sms: boolean; email: boolean;
  /** The email was not sent NOW: this same send had already gone out. */
  emailAlready?: boolean;
  /** The same for the text (only an automatic text is ever checked). */
  smsAlready?: boolean;
  /** A channel was not TRIED because the duplicate check could not be made (the ledger was unreachable). */
  unchecked?: boolean;
}> {
  // The words are written in one place (server/appointmentHold.ts): a message held for his yes reads the same.
  const words = appointmentWords(biz.name, a, kind, tz);
  const line = words.text;
  const out: { sms: boolean; email: boolean; emailAlready?: boolean; smsAlready?: boolean; unchecked?: boolean } = { sms: false, email: false };
  const contactId = a.customerId ?? null;
  // THE ONE SEND DOOR (sendDoor.ts), each channel: his yes, and a customer who asked not to be texted or emailed is left
  // out (read through the contact's store; a failed read sends nothing). Skipped by the duplicate check, a channel counts
  // as gone only when the earlier one DID go; an earlier try that failed holds the key too, and that is a message nobody
  // received.
  const { sendToContacts } = await import("../sendDoor");
  const tally = (r: Awaited<ReturnType<typeof sendToContacts>>, ch: "sms" | "email") => {
    const t = r.tries[0];
    if (!t) return;
    out[ch] = t.success || (!!t.skipped && !!t.already);
    if (t.skipped && t.already) out[ch === "sms" ? "smsAlready" : "emailAlready"] = true;
    if (t.unchecked) out.unchecked = true;
  };
  if (a.customerPhone) {
    tally(await sendToContacts(biz, {
      approval, channel: "sms", to: [{ to: a.customerPhone, name: a.customerName, contactId }],
      compose: { text: () => line }, ...(automatic && occasion ? { occasion } : {}),
    }), "sms");
  }
  if (a.customerEmail) {
    // The reminder signs off with the business's name alone (Bug 163). The confirmation's sign-off
    // still carries its dash: it is listed for the desk with the other texts, and waits for its word.
    tally(await sendToContacts(biz, {
      approval, channel: "email", to: [{ to: a.customerEmail, name: a.customerName, contactId }],
      compose: { subject: words.subject, text: () => `Hi ${a.customerName},\n\n${line}\n\n${biz.name}`, plain: true },
      ...(occasion ? { emailOccasion: occasion } : {}),
    }), "email");
  }
  return out;
}

/**
 * THE ONE DOOR THAT BOOKS (G3.6): the manual form, the chat, a call, a vacancy's showing and a deal's showing all book here.
 * The row is made by the appointment's store (appointmentBook.ts createAppointmentRecord: the contract's check, one line on
 * the record of changes), then the customer's confirmation is held for his yes or sent, as before. A refusal of the contract
 * is thrown (RefusedWrite) with its words, before anything is held or sent. Does NOT post a feed item: each caller posts its
 * own (with the right agent + CTA).
 */
export async function bookAppointment(
  biz: { id: number; name: string; email?: string | null },
  input: Omit<BookFacts, "contactId"> & { customerId?: number | null; sendConfirmation?: boolean; tz?: string },
  /** His sentence, kept with the change; the key the change is logged under (the chat call's, for "done already"). */
  ctx: { said?: string; idempotencyKey?: string } = {},
): Promise<{
  appt: Appointment; notified: { sms: boolean; email: boolean };
  /**
   * This business's trade HOLDS an appointment's messages for his yes (Improvement 70). Absent:
   * it does not, and the confirmation was sent at once as before. A number: the held record
   * his yes sends. Null: nothing is waiting (there was nobody to send to, or it could not be held).
   */
  heldTaskId?: number | null;
  /** True when the confirmation could not be held: nothing waits and nothing was sent. */
  notHeld?: boolean;
}> {
  // Read BEFORE anything is written: if the business's trade cannot be read, nothing is booked
  // and the caller hears it, rather than a booking that exists and an error on top of it.
  const holder = await appointmentMessagesOf(biz);
  const { customerId, sendConfirmation, tz: _tz, ...facts } = input;
  const appt = await createAppointmentRecord(biz.id, { ...facts, contactId: customerId ?? null, status: input.status ?? "scheduled" }, ctx);
  const stamp = (values: Parameters<typeof writeAppointment>[2], op: string) => writeAppointment(biz.id, appt.id, values, op, { ...(ctx.idempotencyKey ? { idempotencyKey: ctx.idempotencyKey } : {}) });
  let notified = { sms: false, email: false };
  // ON A TRADE THAT HOLDS THEM, THE CONFIRMATION WAITS FOR HIS YES (Improvement 70): drafted and
  // held, at every door that books (the chat, the Appointments screen). Nothing is sent here.
  if (holder) {
    // A hold that fails is not "nobody to send to": it is said (the build lane's sweep, 10-10).
    let notHeld = false;
    const heldTaskId = sendConfirmation && appt?.id && canBeReminded(appt)
      ? await holder.hold(biz, appt, "confirmation", appointmentWords(biz.name, appt, "confirmation", input.tz)).catch((e: unknown) => {
        notHeld = true;
        console.error(`[appointments] biz=${biz.id} appointment ${appt.id}: its confirmation could not be held: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return null;
      })
      : null;
    // The reminders whose moment has already passed are not drafted beside the confirmation that waits for his
    // yes (Bug 532, noShow.ts rungsPastAt). Nothing has reached the customer, so no time is recorded as told.
    if (heldTaskId != null) await stamp(afterConfirmation(appt.startsAt, "held") as never, "confirm").catch((e) => backgroundWriteFailed(`marking appointment ${appt.id}'s passed reminders`, e));
    return { appt, notified, heldTaskId, ...(notHeld ? { notHeld } : {}) };
  }
  if (sendConfirmation && [input.customerPhone, input.customerEmail].some(Boolean)) {
    notified = await sendAppointmentNotification(biz, appt, "confirmation", input.tz, undefined, false, { by: "booked", appointmentId: appt.id });
    // THE CONFIRMATION STANDS FOR THE REMINDERS WHOSE MOMENT HAS ALREADY PASSED (Bug 532: a reminder went 36
    // seconds after it). They are counted as dealt with, and the time he was just told is on record.
    if (notified.sms || notified.email) await stamp(afterConfirmation(appt.startsAt, "sent") as never, "confirm");
  }
  return { appt, notified };
}

/**
 * A STATUS SET ON THE APPOINTMENTS SCREEN (setStatus, remove): his own press is his yes, so it applies at once, through the
 * ONE status door change_record's cancel and restore use after his yes in chat (records/horizontal.ts markAppointment: the
 * store, the showing it is, one change line, what waits for his yes withdrawn or held again). `notWithdrawn`: the line to show
 * when what waits could not be read or taken back.
 */
async function statusByOwner(biz: { id: number }, id: number, status: AppointmentStatus, why: string): Promise<{ ok: true; notWithdrawn?: string }> {
  const { markAppointment } = await import("../records/horizontal");
  try {
    const { note, unread } = await markAppointment(biz.id, id, status, "status", why);
    // Only added: `notWithdrawn` is the line to show when what waits could not be taken back.
    return { ok: true, ...(unread && note ? { notWithdrawn: note } : {}) };
  } catch (e) {
    if (e instanceof RefusedWrite) throw new TRPCError({ code: "NOT_FOUND", message: e.words });
    throw e;
  }
}

/** Blank fields of the screen's form are no value (it sends "" for each one left empty). Pure. */
const blanksOut = (v: unknown) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => !(typeof x === "string" && !x.trim()))) : v);

/**
 * THE SCREEN'S BOOKING FORM, FROM THE CONTRACT (G3.6): the booking's facts (BOOK_SHAPE, the contract's own objects) and its
 * moment as the browser sends it (the contract's startsAt), with whether to confirm and the browser's zone.
 */
const SCREEN_BOOKING = z.preprocess(blanksOut, z.object({
  ...BOOK_SHAPE,
  startsAt: APPOINTMENT.createShape.startsAt,
  sendConfirmation: z.boolean().default(true),
  /** The browser's time zone, used only when the business has none on file. */
  tz: z.string().max(64).optional(),
}).strict());

export const appointmentsRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const rows = await appointmentRows(biz.id);
    // Each appointment whole, as the display says it (rule 1 display, rule 10).
    const shown = await shownMany(biz.id, APPOINTMENT, rows.map((r) => r.id), safeZone(biz.timezone || undefined));
    return rows.map((r) => ({ ...r, shown: shown.get(r.id) ?? null }));
  }),

  /** Whether this business's appointment messages wait for the owner's yes (Improvement 70): the screen words itself from it. */
  messages: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    return { held: !!(biz && await appointmentMessagesOf(biz)) };
  }),

  /** The zone the business's times are said in, for the screen: null when none is on file (the screen then uses its own). */
  zone: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const tz = (biz as { timezone?: string | null } | null)?.timezone;
    return { tz: tz && isValidTimezone(tz) ? tz : null };
  }),

  create: protectedProcedure
    .input(SCREEN_BOOKING)
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // Both are required by the form at run time (the contract's create form: who, and when).
      const startsAt = new Date(String(input.startsAt));
      // The customer's confirmation and the line on Today, both in the business's own zone (Bug 161):
      // the confirmation said Pacific whatever the business's zone, and the line said UTC.
      const tz = zoneOfBusiness(biz as { timezone?: string | null }, input.tz);
      const { contactId, ...rest } = input;
      const booked = await bookAppointment(biz, { ...rest, customerName: String(rest.customerName), customerId: contactId ?? null, startsAt, tz }).catch((e: unknown) => {
        if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.words });
        throw e;
      });
      const { appt, heldTaskId, notified, notHeld } = booked;
      // Where the trade holds them (Improvement 70) the line says so: nothing "goes out automatically".
      const after = heldTaskId === undefined ? "A reminder goes out automatically."
        : heldTaskId != null ? "The confirmation waits for your yes, and each reminder will too."
        : notHeld ? NOT_HELD
        : "Nothing was sent; each reminder will wait for your yes.";
      try { await insertFeedItem({ businessId: biz.id, feedType: "briefing", agentType: "receptionist", content: `Booked ${input.customerName}${input.service ? " for " + input.service : ""}: ${whenLabel(startsAt, tz)}. ${after}` } as any); } catch { /* non-fatal */ }
      // The screen says what happened to the confirmation: it said "confirmation sent" whatever happened.
      // "Sent" only when a text or an email did go (the second read, 10-01: it was said with no
      // phone and no email on file, with the mailer down, and with the confirmation switched off).
      const confirmation = heldTaskId === undefined ? (notified.sms || notified.email ? ("sent_at_once" as const) : ("none" as const)) : heldTaskId != null ? ("held" as const) : ("none" as const);
      // Only added: `notHeld` is the line to show when the confirmation could not be held.
      return { ...appt, confirmation, heldTaskId: heldTaskId ?? null, ...(notHeld ? { notHeld: NOT_HELD } : {}) };
    }),

  // Approve a receptionist-captured "requested" appointment → flip it to scheduled
  // and send the customer their confirmation (the point where they're first notified).
  approve: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const a = await getAppointmentById(input.id);
      if (!a || a.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      // Where the trade holds an appointment's messages (Improvement 70) the confirmation of an
      // approved request waits for his yes like any other: he has not read its words. Read first.
      const holder = await appointmentMessagesOf(biz);
      await setAppointmentStatus(biz.id, input.id, "scheduled", "approve");
      let notified = { sms: false, email: false };
      if (holder) {
        const tz = zoneOfBusiness(biz as { timezone?: string | null });
        // Only for one still to come: a message for a time that has passed would be retired the moment it was read.
        let notHeld = false;
        const heldTaskId = canBeReminded(a) && new Date(a.startsAt).getTime() > Date.now()
          ? await holder.hold(biz, a, "confirmation", appointmentWords(biz.name, a, "confirmation", tz)).catch((e: unknown) => {
            notHeld = true;
            console.error(`[appointments] biz=${biz.id} appointment ${a.id}: its confirmation could not be held: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
            return null;
          }) : null;
        return { ok: true, notified, confirmation: heldTaskId != null ? ("held" as const) : ("none" as const), heldTaskId, ...(notHeld ? { notHeld: NOT_HELD } : {}) };
      }
      if ([a.customerPhone, a.customerEmail].some(Boolean)) {
        // In the business's own zone, not ours (Bug 161).
        notified = await sendAppointmentNotification(biz, a, "confirmation", zoneOfBusiness(biz as { timezone?: string | null }), undefined, false, { by: "pressed", userId: ctx.user.id });
        if (notified.sms || notified.email) await writeAppointment(biz.id, input.id, { confirmationSentAt: new Date() }, "confirm");
      }
      return { ok: true, notified };
    }),

  setStatus: protectedProcedure
    .input(z.object({ id: z.number(), status: APPOINTMENT.schemaOf("status") }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // An appointment that is off, missed or over has nothing left to confirm or remind: what
      // still waits for his yes for it is withdrawn (Improvement 70; only where the trade holds them).
      return statusByOwner(biz, input.id, input.status, `the appointment was marked ${input.status.replace("_", " ")}.`);
    }),

  sendReminder: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const a = await getAppointmentById(input.id);
      if (!a || a.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
      // THE TIME IS SAID IN THE BUSINESS'S OWN ZONE. No zone was passed here, and the server runs
      // on UTC: this button told the customer a 2:00 PM appointment was at 9:00 PM (review, 10-01).
      const tz = safeZone((biz as { timezone?: string | null }).timezone);
      // His own ask: it goes even when an automatic reminder with the same words went before it.
      const r = await sendAppointmentNotification(biz, a, "reminder", tz, askedOccasion(tz), false, { by: "pressed", userId: ctx.user.id });
      // Stamped only when a text or an email went NOW: the "reminded" mark said so either way (Bug 157).
      // And it counts for a rung of the ladder only on the day that rung is due (Bug 167).
      if (r.sms || (r.email && !r.emailAlready)) {
        // The row as it is NOW (the scheduler may have stamped a rung while this was sending); a
        // history that cannot be read marks the screen's stamp and no rung.
        const history = ((await appointmentRows(biz.id).catch((e) => optionalRead("the appointment history for the reminder rung (the screen's stamp is kept, no rung)", e))) ?? null) as Array<{ id: number }> | null;
        const fresh = history?.find((h) => h.id === a.id) ?? a;
        await writeAppointment(biz.id, input.id, afterHandReminder(fresh as never, history as never, tz), "remind");
        // He sent the reminder himself: one still waiting for his yes would be a second copy (Improvement 70).
        const notWithdrawn = await withdrawOrSay(biz, input.id, "you sent the reminder yourself.", "reminder");
        if (notWithdrawn) return { ok: true, ...r, notWithdrawn };
      }
      return { ok: true, ...r };
    }),

  remove: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      // Taken off the calendar is cancelled, never deleted: the same door as setStatus "cancelled".
      return statusByOwner(biz, input.id, "cancelled", "the appointment was taken off the calendar.");
    }),
});
