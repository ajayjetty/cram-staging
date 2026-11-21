/**
 * THE APPOINTMENT'S BOOKING, RUN BY change_record (was create_appointment; the horizontal record tools rebuilt, 10-18).
 *
 * op book: an appointment on his book through the one door that books (routers/appointments.ts bookAppointment: the
 * appointment's store, one line on the record of changes, then the customer's confirmation held for his yes where his
 * trade holds an appointment's messages, or sent at once as it always was where it does not). Every rule the old tool had:
 *  - only what he said is kept (provenance, G3.6); who it is for, not stated, books nothing;
 *  - only the day AND time he gave (timezone.ts readDayTime, in his zone): words that are no date, or a day with no time,
 *    book nothing, and he reads which;
 *  - the contact by its #id only: a whole name on file is listed back with its #id, never tied for the name, and no
 *    confirmation is drafted for a booking tied to nobody; a contact is never added here;
 *  - a clash is said: every appointment not cancelled whose time overlaps this one, named; booked as he asked;
 *  - his card on Today, linked to the row just booked.
 *
 * Shared code: it names no trade. A refusal is said in his words; nothing of it is kept.
 */
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../records/types";
import { RefusedWrite, rowsOf } from "../store";
import { gateSaid } from "../../provenanceGate";
import { namedExactly } from "../../resolver";
import { eq, lt, ne, sql } from "drizzle-orm";
import { appointments, customers as customersTable } from "../../../drizzle/schema";
import { CONTACT } from "./contact";
import { APPOINTMENT, BOOK_PROVENANCE, BOOK_SAID, BOOK_SHAPE } from "./appointment";
import { neededFields } from "../saidFields";
import type { EntityContract } from "../defineEntity";
import { appointmentRows, dealOfBooking } from "../../appointmentBook";
import { getBusinessById, insertFeedItem } from "../../db";
import { HOW_TO_TYPE_A_DAY, readDayTime } from "../../timezone";
import { isTwilioConfigured } from "../../twilio";
import { forClaude } from "../../whichOne";
import { backgroundWriteFailed } from "../../notRead";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

type BookArgs = { customerName?: string; contactId?: number; dealId?: number; when: string; service?: string; customerPhone?: string; customerEmail?: string; durationMin?: number; notes?: string };

async function bookOp(businessId: number, _row: RecordRow | null, raw: Patch, ctx: ApplyCtx): Promise<Applied> {
  // ONLY WHAT HE SAID IS KEPT (provenance, G3.6): a fact passed and not stated, or guessed, is not kept and is said back.
  const gate = gateSaid(BOOK_PROVENANCE, raw, neededFields(APPOINTMENT as unknown as EntityContract, BOOK_SAID), "call book_appointment again with it.");
  const args = gate.patch as BookArgs;
  const heldNote = gate.asked;
  if (!args.customerName) return refuse("No appointment was booked: who is it for?");
  const biz = (await getBusinessById(businessId)) as { id: number; name: string; email?: string | null; timezone?: string | null } | null;
  if (!biz) return refuse("Your business could not be read just now, so no appointment was booked.");
  const tz = biz.timezone ?? undefined;
  // ONLY THE DAY AND TIME HE GAVE (the desk, 10-10; timezone.ts readDayTime).
  const read = readDayTime(args.when, tz);
  if (!read) {
    return refuse(`No appointment was booked: the day and time for it could not be understood.\n\n`
      + forClaude(`when came as "${String(args.when ?? "").slice(0, 80)}". Pass the day and time in his zone like 2026-10-13T14:00 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day and time, ask him. Then call change_record again now with the same patch and that when.`));
  }
  if (!read.timeGiven) {
    return refuse(`No appointment was booked: no time was given for it.\n\n`
      + forClaude(`when came as "${String(args.when ?? "").slice(0, 80)}", a day with no time. An appointment is never booked at a time he did not give: if he said a time, call again now with when as the day and that time, like 2026-10-13T14:00; if he did not, ask him what time.`));
  }
  const startsAt = read.at;
  // THE CONTACT, FOUND, NEVER MADE OR JOINED (the test lane's night #25 and the desk, 10-12): by its #id only (rule 4).
  const saidName = args.customerName.trim();
  const cid = args.contactId ?? null;
  const { onFile, several, match } = await bookingContacts(businessId, saidName, cid);
  if (!onFile) return refuse(`No appointment was booked: there is no contact #${cid}.`);
  const usedLine = match && !namedExactly([match], (c) => c.name, saidName).length ? ` Booked for ${match.name}, from your contacts.` : "";
  const notOnFile = (apptId: number) => several.length
    ? ` ${several.length === 1 ? `${several[0].name} is in your contacts (#${several[0].id})` : `More than one contact could be ${saidName} (${several.map((c) => `${c.name} #${c.id}`).join(", ")})`}, and none was tied to it for the name, so no confirmation was drafted. Nothing was sent.\n\n${forClaude(`this booking is #${apptId}; booking again would make a second one. Ask him which contact he means; change_record kind appointment, op update, targetId ${apptId}, patch {"contactId": <their #id>} ties them, and op remind sends them the time on his yes.`)}`
    : ` ${saidName} is not in your contacts, so no confirmation was drafted. Nothing was sent. Want ${saidName} added to your contacts?`;
  const phone = args.customerPhone ?? match?.phone ?? null; // rule4-ok: the same person's own phone, said or on their contact by id
  const email = args.customerEmail ?? match?.email ?? null; // rule4-ok: the same person's own email, said or on their contact by id
  const clashes = await bookingClashes(businessId, startsAt, args.durationMin);
  // THE DEAL IT IS FOR, LINKED AT CREATION (RC1, L76: a tour booked for a client's contact was on no deal, so the deal's summary said no
  // next step): the deal Claude passed by its #id; else the one deal this turn read; else the contact's one deal in play (the trade's
  // own ties, documentRecords.ts). Several is said with their ids, and it is booked on none.
  const tie = await dealOfBooking(businessId, typeof raw.dealId === "number" ? raw.dealId : null, match?.id ?? null);
  if ("refused" in tie) return refuse(tie.refused);
  // THE APPOINTMENT IDENTITY RULE (appointmentIdentity.ts; RC1): only an exact repeat (who, the minute, what for, the deal) is the same
  // booking, pointed to, nothing booked twice; an overlap is another booking, said below.
  const { sameAppointment } = await import("../../appointmentIdentity");
  const repeat = (clashes ?? []).find((a) => sameAppointment(a as never, { customerId: match?.id ?? null, customerName: match?.name ?? args.customerName, startsAt, service: args.service ?? null, dealId: tie.dealId }));
  if (repeat) return refuse(`Nothing new was booked: ${repeat.customerName} is already booked${repeat.service ? ` for ${repeat.service}` : ""} at that time (#${repeat.id}), the same appointment.\n\n${forClaude(`that is #${repeat.id}; change_record kind appointment, op update, targetId ${repeat.id} changes it. Only an exact repeat is refused: another time, person or purpose books a new one.`)}`);
  const { bookAppointment, whenLabel } = await import("../../routers/appointments");
  const booked = await bookAppointment(biz, {
    // Decided here (the deal passed, the turn's one deal, the contact's one deal, or none): the booking writer links no other.
    dealId: tie.dealId,
    // The contact's own name on the row when it is the contact found ("Odile" said, Odile Farrant on file).
    customerId: match?.id ?? null, customerName: match?.name ?? args.customerName, customerPhone: phone, customerEmail: email,
    service: args.service ?? null, startsAt, durationMin: args.durationMin ?? null, notes: args.notes ?? null,
    status: "scheduled", sendConfirmation: true, tz,
  }, { said: ctx.reason });
  const { notified, heldTaskId, appt } = booked;
  // WHAT IS ON FILE (rule 5): the booking as its store wrote it, never what was sent.
  const when = whenLabel(new Date(appt.startsAt as unknown as string), tz);
  const first = String(appt.customerName ?? "").split(" ")[0];
  const held = heldTaskId !== undefined;
  const confo = held
    ? heldTaskId != null
      // No number he might say yes to by mistake (the desk, 10-12): only held actions show him a number; Claude is told the task's.
      ? ` The confirmation to ${first} is held for your yes under Waiting for you on Today, and here in chat. Nothing has been sent, and each reminder will wait for your yes too.\n\n${forClaude(`the held confirmation is task #${heldTaskId} (a task's number, not a held action's); never give him that number.`)}`
      : phone || email
        ? ` No confirmation is waiting: ${!email && phone && !isTwilioConfigured() ? `texts cannot be sent from this account yet and there is no email on file for ${first}` : "it could not be held just now"}. Nothing was sent.`
        : match ? ` No phone or email on file for ${match.name}, so no confirmation was drafted. Nothing was sent.` : notOnFile(appt.id)
    : notified.sms || notified.email
      ? ` Sent ${first} a confirmation by ${[notified.sms ? "text" : null, notified.email ? "email" : null].filter(Boolean).join(" & ")}.`
      // "Did not go", and no more: a text that timed out may have landed (the reader, 10-01).
      : (phone || email ? ` The confirmation to ${first} did not go just now. The appointment is booked.` : match ? ` No phone or email on file for ${match.name}, so no confirmation went out.` : notOnFile(appt.id));
  await insertFeedItem({
    businessId, feedType: "briefing", agentType: "receptionist",
    content: `📅 Booked ${args.customerName}${args.service ? ` for ${args.service}` : ""}: ${when}. ${held ? (heldTaskId != null ? "The confirmation waits for your yes, and each reminder will too." : "Nothing was sent; each reminder will wait for your yes.") : "A reminder goes out automatically."}`,
    metadata: { link: appt.id ? `/appointments?focus=${appt.id}` : "/appointments", cta: "Open Appointments" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const clashLine = clashes === null
    ? " Whether anything else is booked then could not be checked just now."
    : clashes.length
      ? ` ${clashes.map((a) => `${a.customerName ?? `Appointment #${a.id}` /* Rule 4: no stand-in name; its id */} is also booked ${whenLabel(new Date(a.startsAt as unknown as string), tz)}`).join("; ")}.`
      : "";
  const label = [appt.customerName, appt.service].filter(Boolean).join(" · ") || `appointment ${appt.id}`;
  const after: RecordRow = { id: appt.id, label, fields: { customerName: appt.customerName, service: appt.service, startsAt: appt.startsAt, status: appt.status } };
  return {
    before: { id: appt.id, label, fields: {} }, after, changed: [{ field: "startsAt", after: when }],
    said: `📅 Booked ${appt.customerName}${appt.service ? ` for ${appt.service}` : ""}: ${when}${appt.durationMin ? `, ${appt.durationMin} min` : ""} (#${appt.id}).${tie.line ? ` ${tie.line}` : ""}${usedLine}${clashLine}${confo}${heldNote ? `\n\n${heldNote}` : ""}`,
  };
}

/**
 * THE CONTACTS A BOOKING COULD BE FOR (the whole-account reads, 10-23: never every contact of the account): the one of the #id
 * passed (`onFile` false when it is no contact of his); else the contacts of the whole name said, by the contact contract's
 * whole name exactly as stored (resolver.ts namedExactly, item 2.8), as candidates (`several`), never tied for the name. Read through
 * the contact's contract as his list is, only the rows of the #id or of that whole name.
 */
export async function bookingContacts(businessId: number, saidName: string, cid: number | null) {
  const customers = await rowsOf<typeof customersTable.$inferSelect>(CONTACT, businessId, { notStated: ["removedAt"] }, { where: [cid != null ? eq(customersTable.id, cid) : eq(customersTable.name, saidName)] });
  // Names on file shown as candidates with their #ids, by the whole name exactly as stored; nothing is tied by a name.
  const several = cid != null ? [] : namedExactly(customers, (c) => c.name, saidName);
  const match = cid != null ? customers.find((c) => c.id === cid) : undefined;
  return { onFile: cid == null || customers.some((c) => c.id === cid), several, match };
}

/**
 * A CLASH IS SAID (the test lane's night #25, 10-12): every appointment not cancelled overlapping this one, by its stored start and
 * length (the table's own 30 minutes when none is kept), soonest first; booked as he asked. A failed read is null, said, never
 * none. Only the bookings that could overlap it are read (the whole-account reads, 10-23): not cancelled, starting before it ends,
 * ending after it starts, each a millisecond wider than the compare here, which is the rule.
 */
export async function bookingClashes(businessId: number, startsAt: Date, durationMin: number | null | undefined) {
  const span = (at: Date, min: number | null | undefined) => [at.getTime(), at.getTime() + (min ?? 30) * 60_000] as const;
  const [s0, e0] = span(startsAt, durationMin);
  const near = [ne(appointments.status, "cancelled"), lt(appointments.startsAt, new Date(e0 + 1)), sql`${appointments.startsAt} + coalesce(${appointments.durationMin}, 30) * interval '1 minute' > ${new Date(s0 - 1).toISOString()}::timestamptz`];
  return appointmentRows(businessId, near)
    .then((rows) => rows.filter((a) => a.status !== "cancelled" && (() => { const [s1, e1] = span(new Date(a.startsAt as unknown as string), a.durationMin); return s1 < e0 && s0 < e1; })()))
    .catch((e) => { console.error(`[booking] biz=${businessId}: the calendar could not be read for clashes: ${(e as Error)?.message}`); return null; });
}

/** The appointment door's booking op (records/horizontal.ts puts it on the appointment contract's door). */
export const APPOINTMENT_OPS: Record<string, OpSpec> = {
  book: {
    // Booked by book_appointment now (plan 11-02, S9): its typed inputs, all required; this op runs only when that tool asks.
    internal: true, tool: "book_appointment", // its own tool; off change_record's list (batch A)
    effect: "internal", creates: true, fields: [],
    describe: "book an appointment at the day and time he gave, for a contact by contactId (a name alone ties nobody)",
    form: {
      ...BOOK_SHAPE,
      dealId: z.number().int().positive().optional().describe("The deal it is for, by its #id (a tour for a client's deal). None passed: the one deal this turn read, else the contact's one deal in play, is linked."),
      when: z.string().min(1).describe("The day and time, ISO in his zone, worked out by you from his words and NOW, e.g. 2026-10-06T14:00. A day with no time is never booked: ask him the time."),
      ...BOOK_PROVENANCE.shape,
    },
    notOnCard: ["stated", "inferred"],
    run: bookOp,
    example: { say: "book Sam Ortiz (#14) for a consult Tuesday at 10 (today is 2026-10-09)", patch: { customerName: "Sam Ortiz", contactId: 14, service: "consult", when: "2026-10-13T10:00", stated: ["customerName", "contactId", "service"] } },
  },
};
