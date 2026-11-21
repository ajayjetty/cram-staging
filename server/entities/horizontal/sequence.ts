/**
 * A SEQUENCE OF TOUCHES, ITS TOUCHES, AND WHO IS ON IT: THREE CONTRACTS (entity contracts, G3.14c, 10-18). Horizontal:
 * every business can run a welcome, a re-engagement or a quote follow-up ladder (server/sequences.ts LADDERS).
 *
 *  - SEQUENCE: the ladder he has, by its kind; its name; and whether he turned it on (his yes: nothing goes before it).
 *  - SEQUENCE_STEP: one touch of it, written for his business: its place, how many days after the start, by email or by
 *    text, the subject, the words. A touch rewritten by a later draft of the ladder is marked replaced (replacedAt) and
 *    kept, never deleted (rule 5); only the touches of the latest draft are read.
 *  - SEQUENCE_ENROLMENT: one contact on one ladder (once: the unique index), where it stands (on it, finished, or stopped)
 *    and why it stopped. The runner's own place in the ladder (the next touch, when it may go, when the last went) is the
 *    row's bookkeeping, written with the store and never on the record of changes.
 *
 * Every write goes through these stores, by way of server/sequences.ts (enrolling and the runner's marks) and
 * goalActions/sequence.ts (create_sequence and enrol_sequence). Each touch goes by the one send door on his enrolling the
 * contact (sendDoor.ts, "enrolled").
 */
import { sequenceEnrolments, sequences, sequenceSteps } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

/** The ladder kinds (sequences.ts LADDERS), and the kinds rows made before the ladders keep (the column's own list). */
export const SEQUENCE_KINDS = ["welcome", "reengagement", "quote", "manual", "new_customer", "lapsed", "post_visit", "pre_event"] as const;
export const SEQUENCE_CHANNELS = ["email", "sms", "both"] as const;
export const ENROLMENT_STATUSES = ["active", "completed", "exited"] as const;
export const ENROLMENT_EXITS = ["booked", "visited", "replied", "opted_out", "finished", "no_contact"] as const;

/** No length is put on a touch's words (rule 1); the columns are text. */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const SEQUENCE = defineEntity({
  name: "sequence",
  label: "sequence",
  owner: "horizontal",
  table: sequences,
  idColumn: sequences.id,
  tenantColumn: sequences.businessId,
  changeKind: "sequence",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "name", column: sequences.name, maxLength: 255, describe: "The sequence's name, e.g. Welcome sequence." }),
    triggerType: fact.enum({ label: "kind", column: sequences.triggerType, vocabulary: SEQUENCE_KINDS, describe: "Which ladder it is: welcome, reengagement or quote." }),
    vertical: fact.text({ label: "trade", column: sequences.vertical, maxLength: 120, describe: "The trade it was written for, when it was." }),
    isActive: fact.boolean({ label: "on", column: sequences.isActive, describe: "True once he turned it on: his yes; nothing goes before it." }),
  },
  create: { required: ["name", "triggerType"], forbidden: { isActive: "a sequence is written off; he turns it on after reading it" } },
  update: { forbidden: { triggerType: "a sequence stays the ladder it was written as" } },
});

export const SEQUENCE_STEP = defineEntity({
  name: "sequence_step",
  label: "touch",
  owner: "horizontal",
  table: sequenceSteps,
  idColumn: sequenceSteps.id,
  tenantColumn: sequenceSteps.businessId,
  changeKind: "sequence_step",
  labelField: "subject", identity: ["subject"],
  // Its condition is our code (L-card 10-24: code words on cards): kept and searched, never on a card or a line.
  display: { hide: { condition: "our code for it, never on a card (the owner 10-24, rule 9)" } },
  parent: { fact: "sequenceId", to: () => SEQUENCE as unknown as EntityContract, read: "whole" },
  facts: {
    sequenceId: fact.ref({ label: "sequence", column: sequenceSteps.sequenceId, to: "sequence", describe: "The sequence it is a touch of, by its #id." }),
    stepNumber: fact.integer({ label: "touch", column: sequenceSteps.stepNumber, unit: "count", min: 1, describe: "Its place in the ladder, from 1." }),
    delayDays: fact.integer({ label: "days after the start", column: sequenceSteps.delayDays, unit: "count", min: Number.MIN_SAFE_INTEGER, describe: "How many days after the contact is enrolled it goes (before an event: below 0)." }),
    channel: fact.enum({ label: "by", column: sequenceSteps.channel, vocabulary: SEQUENCE_CHANNELS, describe: "email, sms (a text) or both." }),
    subject: fact.text({ label: "subject", column: sequenceSteps.subject, maxLength: 255, describe: "An email's subject line." }),
    bodyEmail: fact.words({ label: "email", column: sequenceSteps.bodyEmail, maxLength: WHOLE, notFor: ["delayDays", "channel"], describe: "The email's words as written." }),
    bodySms: fact.words({ label: "text", column: sequenceSteps.bodySms, maxLength: WHOLE, notFor: ["delayDays", "channel"], describe: "The text's words as written." }),
    condition: fact.text({ label: "stops when", column: sequenceSteps.condition, maxLength: 64, describe: "The ladder's stop, e.g. exit_if_booked." }),
  },
  create: { required: ["sequenceId", "stepNumber", "channel"] },
  update: { forbidden: { sequenceId: "a touch stays on its sequence", stepNumber: "a touch keeps its place; a new draft writes new touches" } },
  search: { exclude: { delayDays: "a touch is found by its sequence and its place" } },
  removable: { column: sequenceSteps.replacedAt, why: "a touch rewritten by a later draft of its ladder is kept, marked replaced, out of every read; nothing is deleted (rule 5)" },
});

export const SEQUENCE_ENROLMENT = defineEntity({
  name: "sequence_enrolment",
  label: "enrolment",
  owner: "horizontal",
  table: sequenceEnrolments,
  idColumn: sequenceEnrolments.id,
  tenantColumn: sequenceEnrolments.businessId,
  changeKind: "sequence_enrolment",
  labelField: "status", identity: [],
  parent: { fact: "sequenceId", to: () => SEQUENCE as unknown as EntityContract, read: { apart: "the people enrolled in a sequence are records of their own, read by their own kind" } },
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    lastSentAt: fact.datetime({ label: "last sent at", column: sequenceEnrolments.lastSentAt, describe: "Last sent at: kept by the record's own doors, never passed." }),
    nextRunAt: fact.datetime({ label: "next run at", column: sequenceEnrolments.nextRunAt, describe: "Next run at: kept by the record's own doors, never passed." }),
    nextStepNumber: fact.integer({ label: "next step number", column: sequenceEnrolments.nextStepNumber, unit: "count", describe: "Next step number: kept by the record's own doors, never passed." }),
    sequenceId: fact.ref({ label: "sequence", column: sequenceEnrolments.sequenceId, to: "sequence", describe: "The sequence the contact is on, by its #id." }),
    contactId: fact.ref({ label: "contact", column: sequenceEnrolments.customerId, to: "contact", describe: "The contact on it, by #id." }),
    status: fact.enum({ label: "status", column: sequenceEnrolments.status, vocabulary: ENROLMENT_STATUSES, describe: "active (on it), completed (every touch went) or exited (it stopped)." }),
    exitReason: fact.enum({ label: "stopped because", column: sequenceEnrolments.exitReason, vocabulary: ENROLMENT_EXITS, describe: "Why it stopped: booked, visited, replied, opted_out, finished or no_contact." }),
    enrolledAt: fact.datetime({ label: "enrolled", column: sequenceEnrolments.enrolledAt, describe: "When the contact was put on it." }),
  },
  keptByDoors: { lastSentAt: "kept by the record's own doors (the code that writes it), never passed", nextRunAt: "kept by the record's own doors (the code that writes it), never passed", nextStepNumber: "kept by the record's own doors (the code that writes it), never passed" },
  create: { required: ["sequenceId", "contactId", "enrolledAt"], forbidden: { exitReason: "a contact is put on a sequence before anything stops it" } },
  update: { forbidden: { sequenceId: "an enrolment stays on its sequence", contactId: "an enrolment stays the contact's", enrolledAt: "when they were enrolled stays as it was" } },
});

export const SEQUENCE_STORE = entityStore(SEQUENCE);
export const SEQUENCE_STEP_STORE = entityStore(SEQUENCE_STEP);
export const SEQUENCE_ENROLMENT_STORE = entityStore(SEQUENCE_ENROLMENT);
