/**
 * THE APPOINTMENT, ONE CONTRACT (entity contracts, G3.6, 10-17). Horizontal: every business books.
 *
 * An appointment is who it is for (a name, and the contact on file when there is one), how to reach them, what it is for,
 * when it starts and how long it is, where it stands, his note, and what the customer has been told (the confirmation, the
 * reminder ladder's rungs, the time last told and how often it changed, each typed: step 6, 10-19). Every fact mirrors today's column on `appointments`, typed; its end is its start and its length,
 * never a column of its own. Every write goes through APPOINTMENT_STORE (server/appointmentBook.ts composes them); nothing is
 * deleted: a booking is cancelled, never taken off the table.
 *
 * Its time is a moment with its offset (fact.datetime): a door that hears a time in his words (the chat's `when`, a move)
 * reads it in his zone first (timezone.ts readDayTime), as it did before; the store keeps only the moment.
 */
import { z } from "zod";
import { appointments } from "../../../drizzle/schema";
import { defineEntity, pickFields, provenanceForm } from "../defineEntity";
import { formBut } from "../saidFields";
import { fact } from "../facts";
import { entityStore } from "../store";
import { contactNow } from "../follows";

/** Where an appointment stands. The screen's list and the database's own (schema.ts) are this one. */
export const APPOINTMENT_STATUSES = ["requested", "scheduled", "confirmed", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** The reminder ladder's rungs (goalActions/noShow.ts RUNGS): three days, one day and two hours before. */
export const LADDER_RUNGS = ["72h", "24h", "2h"] as const;

export const APPOINTMENT = defineEntity({
  name: "appointment",
  label: "appointment",
  owner: "horizontal",
  table: appointments,
  // RC1, the owner 10-23: no copies. Who it is for as their contact holds it now, by its #id; what was written at the booking where none is tied.
  follows: { customerName: contactNow(appointments.customerId, appointments.businessId, "name", appointments.customerName), customerPhone: contactNow(appointments.customerId, appointments.businessId, "phone", appointments.customerPhone), customerEmail: contactNow(appointments.customerId, appointments.businessId, "email", appointments.customerEmail) },
  idColumn: appointments.id,
  tenantColumn: appointments.businessId,
  // Kept on file and read by nothing (BUILD-1031 rule 1B): the old JSON list of rungs (column "reminderRungs"), copied to rungsSent,
  // toldStartsAt and toldChanges (step 6, migration 0058).
  unread: [appointments.oldReminderRungs],
  changeKind: "appointment_facts",
  labelField: "customerName", identity: ["customerName"],
  facts: {
    customerName: fact.text({ label: "who", column: appointments.customerName, maxLength: 255, describe: "Who the appointment is for, their whole name as he said it (or as on file)." }),
    dealId: fact.ref({ label: "deal", column: appointments.dealId, to: "deal", describe: "The deal it is for, by #id: linked when it is booked (the one passed, else the one deal this turn read, else the contact's one open deal)." }),
    contactId: fact.ref({ label: "contact", column: appointments.customerId, to: "contact", describe: "The contact's #id when the appointment is for a contact on file; only a whole name on file ties one without it." }),
    customerPhone: fact.text({ label: "phone", column: appointments.customerPhone, maxLength: 32, describe: "Their phone number, as given." }),
    customerEmail: fact.text({ label: "email", column: appointments.customerEmail, maxLength: 320, describe: "Their email, as given." }),
    service: fact.text({ label: "what for", column: appointments.service, maxLength: 255, describe: "What it is for (a cleaning, a consult, a walkthrough), in his words." }),
    startsAt: fact.datetime({ label: "time", short: "at", column: appointments.startsAt, describe: "When it starts, an ISO date and time with its offset." }),
    durationMin: fact.integer({ label: "length", short: "min", column: appointments.durationMin, unit: "minutes", describe: "How long it is, in minutes." }),
    status: fact.enum({ label: "status", column: appointments.status, vocabulary: APPOINTMENT_STATUSES, describe: "requested (asked for, waiting for his approval), scheduled, confirmed, completed, cancelled or no_show." }),
    notes: fact.words({
      label: "note", column: appointments.notes, maxLength: Number.MAX_SAFE_INTEGER, // his note whole (rule 1)
      notFor: ["startsAt", "durationMin", "customerPhone", "customerEmail", "service"],
      describe: "A note for the appointment, in his words. Never its time, length, phone, email or what it is for: each has its own field.",
    }),
    confirmationSentAt: fact.datetime({ label: "confirmation sent", column: appointments.confirmationSentAt, describe: "When the customer's confirmation went, an ISO date and time." }),
    reminderSentAt: fact.datetime({ label: "reminded", column: appointments.reminderSentAt, describe: "When the day-before reminder (or his own) went, an ISO date and time." }),
    reminderRungs: fact.list({ label: "reminders gone", column: appointments.reminderRungs, item: z.enum(LADDER_RUNGS), describe: "The reminder ladder's rungs that have gone: 72h, 24h, 2h." }),
    toldStartsAt: fact.datetime({ label: "time last told", column: appointments.toldStartsAt, describe: "The start time the customer's last confirmation or reminder named." }),
    toldChanges: fact.integer({ label: "times the told time changed", column: appointments.toldChanges, unit: "count", min: 0, describe: "How many times the time the customer was told has changed." }),
  },
  create: {
    required: ["customerName", "startsAt"],
    forbidden: {
      confirmationSentAt: "stamped when the confirmation goes, never on a new booking",
      reminderSentAt: "stamped when a reminder goes, never on a new booking",
      reminderRungs: "kept by the reminder ladder as each rung goes or is held",
      toldStartsAt: "kept by the reminder ladder as a message names the time",
      toldChanges: "kept by the reminder ladder as a message names the time",
    },
  },
  update: {
    forbidden: {
      startsAt: "a move is its own door: what waits for his yes for the old time is withdrawn and held again for the new one",
      status: "a cancel, a restore, an approval and a showing's outcome are each their own door, with what waits for his yes withdrawn or held again",
      confirmationSentAt: "stamped by the confirmation's own door when it goes",
      reminderSentAt: "stamped by the reminder's own door when it goes",
      reminderRungs: "kept by the reminder ladder",
      toldStartsAt: "kept by the reminder ladder",
      toldChanges: "kept by the reminder ladder",
    },
  },
  search: { exclude: { reminderRungs: "which reminders have gone is said on the appointment; appointments are found by who, when and where they stand" } },
});

export const APPOINTMENT_STORE = entityStore(APPOINTMENT);

/**
 * THE ONE BOOKING FORM (G3.6): the facts every door that books takes, each the contract's own zod object (pickFields never
 * copies), with what he said and what was guessed beside them (provenance). The appointment door's op book adds its `when`
 * (his time in his words' zone, read before the store); the Appointments screen adds the moment the browser sends.
 */
/** What a booking works out itself, never takes from the form: the time, read in his zone from `when`; and that it is scheduled. */
const SET_BY_BOOK = {
  startsAt: "his day and time come as when, read in his zone before the store",
  status: "a booking he makes is scheduled; a request is the booking page's",
  dealId: "linked by the booking itself: the deal passed by its #id (the op's dealId), else the one this turn read, else the contact's one open deal",
} as const;
type BookField = Exclude<keyof typeof APPOINTMENT.createShape, keyof typeof SET_BY_BOOK>;
/** The booking's facts: the appointment's create form (its contract, rule 1) but what a booking works out itself. */
export const BOOK_FIELDS = formBut(APPOINTMENT.createShape, SET_BY_BOOK) as BookField[];
export const BOOK_SHAPE = pickFields(APPOINTMENT.createShape, BOOK_FIELDS);
/** The gate: every fact of the booking, its contact's #id too (the owner's call, 10-20: the gate covers what it always covered). */
export const BOOK_SAID: string[] = BOOK_FIELDS;
export const BOOK_PROVENANCE = provenanceForm([[APPOINTMENT as never, BOOK_SAID]]);
