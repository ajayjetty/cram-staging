/**
 * A VACANCY BEING LEASED, ITS PROSPECTS, THEIR NOTES AND THEIR SHOWINGS: FOUR CONTRACTS (entity contracts, G3.5 R2, 10-17).
 *
 * A vacancy is a space at a building he is leasing (New features 47 and 48): the building and the suite, as they were
 * when it was opened. Everyone who enquired about it is a prospect on it: who they are, how to reach them, what they
 * need and how they heard, where they stand, the next step and its day, the day they enquired and the day last touched,
 * why lost, and, when another prospect signed, who signed and where this one stood before (so a signing that falls
 * through puts them back). Each prospect's notes are kept in order, and each showing of the space to them: when, how
 * long, where it stands, how to get in, what they said, its calendar entry and its held confirmation.
 *
 * Every one of those is a typed column of its own table (rule 14); they lived as one JSON value on the vacancy's task
 * (`tasks.record` -> "leasing") until G3.5, and that JSON is no longer read or written (the copy script moves the old
 * values once: drizzle/pending/g3-5-leasing-copy.ts). The vacancy's task is its place on his list: its title stays the
 * task's, and the task is done while someone on the vacancy is signed (leasingStore.ts).
 *
 * The vacancy's version (`version`) is the guard: a write made on what was read before another write is refused, never
 * laid over it. A prospect's number on the vacancy and a showing's or a note's number are each row's `position`
 * (bookkeeping, never a fact). Nothing here is ever deleted: a prospect is marked lost, a showing cancelled.
 */
import { leasingProspectNotes, leasingProspects, leasingRecords, leasingShowings } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { PROPERTY } from "./property";

/** Where a prospect stands on a vacancy: one list, every reader and writer takes it from here. */
export const LEASING_STAGES = ["new", "contacted", "touring", "applied", "negotiating", "signed", "lost"] as const;
/** Where a showing stands. */
export const SHOWING_STATUSES = ["booked", "done", "cancelled", "no_show"] as const;

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const KEPT = "kept by the app when another prospect signed, never searched";

export const LEASING = defineEntity({
  name: "leasing",
  label: "vacancy", plural: "vacancies",
  owner: "realestate",
  table: leasingRecords,
  idColumn: leasingRecords.id,
  tenantColumn: leasingRecords.businessId,
  changeKind: "leasing_vacancy",
  labelField: "propertyLabel", identity: ["propertyLabel"],
  version: leasingRecords.version,
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's leasing records are records of their own, each read by its kind" } },
  facts: {
    taskId: fact.ref({ label: "vacancy", column: leasingRecords.taskId, to: "task", describe: "The vacancy's #id (the #id of the task that carries it on his list)." }),
    propertyId: fact.ref({ label: "building", column: leasingRecords.propertyId, to: "property", describe: "The building's #id." }),
    propertyLabel: { ...fact.text({ label: "building as it was on file", column: leasingRecords.propertyLabel, maxLength: 512, describe: "The building's address as it was on file when the vacancy was opened." }), copyOf: "property.address" },
    unit: { ...fact.text({ label: "suite", column: leasingRecords.unit, maxLength: 80, describe: "The suite as he said it; none for the building with no suite said." }), ownOf: "its own record's fact (vacancy: The suite as he said it; none for the building with no suite said)" },
  },
  create: { required: ["taskId", "propertyId", "propertyLabel"] },
  update: {
    forbidden: {
      taskId: "a vacancy stays on its own task",
      propertyId: "a space at another building is another vacancy",
      propertyLabel: "the building's address as it was when the vacancy was opened",
      unit: "another suite is another vacancy",
    },
  },
});

const ON_VACANCY = { fact: "leasingRecordId", to: () => LEASING as unknown as EntityContract, read: "whole" as const };

export const LEASING_PROSPECT = defineEntity({
  name: "leasingProspect",
  label: "prospect",
  owner: "realestate",
  table: leasingProspects,
  idColumn: leasingProspects.id,
  tenantColumn: leasingProspects.businessId,
  changeKind: "leasing_prospect",
  labelField: "name", identity: ["name"],
  parent: ON_VACANCY,
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    position: fact.integer({ label: "position", column: leasingProspects.position, unit: "count", describe: "Position: kept by the record's own doors, never passed." }),
    leasingRecordId: fact.ref({ label: "vacancy", column: leasingProspects.leasingRecordId, to: "leasing", describe: "The vacancy's own record #id." }),
    name: fact.text({ label: "name", column: leasingProspects.name, maxLength: WHOLE, describe: "Who enquired, exactly as he said it." }),
    company: { ...fact.text({ label: "company", column: leasingProspects.company, maxLength: WHOLE, describe: "Their company, as said." }), ownOf: "its own record's fact (prospect: Their company, as said)" },
    email: fact.text({ label: "email", column: leasingProspects.email, maxLength: 320, describe: "Their email, as said." }),
    phone: fact.text({ label: "phone", column: leasingProspects.phone, maxLength: 40, describe: "Their phone, as said." }),
    need: { ...fact.words({ label: "needs", column: leasingProspects.need, maxLength: WHOLE, notFor: ["stage", "nextStepOn"], describe: "What they need, in his words (or the web form's own)." }), ownOf: "its own record's fact (prospect: What they need, in his words (or the web form's own))" },
    source: fact.text({ label: "heard", column: leasingProspects.source, maxLength: WHOLE, describe: "How they heard, in his words." }),
    leadId: fact.ref({ label: "web enquiry", column: leasingProspects.leadId, to: "lead", describe: "The web enquiry they came from, by its #id." }),
    stage: { ...fact.enum({ label: "stage", column: leasingProspects.stage, vocabulary: LEASING_STAGES, describe: "new, contacted, touring, applied, negotiating, signed or lost." }), ownOf: "its own record's fact (prospect: new, contacted, touring, applied, negotiating, signed or lost)" },
    nextStep: { ...fact.words({ label: "next step", column: leasingProspects.nextStep, maxLength: WHOLE, notFor: ["nextStepOn", "stage"], describe: "The next step he said, in his words; never its day." }), ownOf: "its own record's fact (prospect: The next step he said, in his words; never its day)" },
    nextStepOn: { ...fact.date({ label: "next step on", short: "next step", column: leasingProspects.nextStepOn, precision: leasingProspects.nextStepOnPrecision, describe: "The next step's day, YYYY-MM-DD." }), ownOf: "its own record's fact (prospect: The next step's day, YYYY-MM-DD)" },
    addedOn: fact.date({ label: "enquired", short: "enquired", column: leasingProspects.addedOn, precision: leasingProspects.addedOnPrecision, describe: "The day they enquired (were added), YYYY-MM-DD." }),
    lastTouchOn: { ...fact.date({ label: "last touched", short: "last touch", column: leasingProspects.lastTouchOn, precision: leasingProspects.lastTouchOnPrecision, describe: "The day they were last touched, YYYY-MM-DD." }), ownOf: "its own record's fact (prospect: The day they were last touched, YYYY-MM-DD)" },
    lostWhy: { ...fact.words({ label: "why lost", column: leasingProspects.lostWhy, maxLength: WHOLE, notFor: ["stage"], describe: "Why they were lost, in his words." }), ownOf: "its own record's fact (prospect: Why they were lost, in his words)" },
    bySigning: fact.boolean({ label: "written by a signing", column: leasingProspects.bySigning, describe: "true when a listing deal's signing wrote them on the vacancy (they never enquired there)." }),
    signedDealId: fact.ref({ label: "signed on deal", column: leasingProspects.signedDealId, to: "deal", describe: "The listing deal whose signing marked them signed, by #id." }),
    fellThroughDealId: fact.ref({ label: "signing fell through on deal", column: leasingProspects.fellThroughDealId, to: "deal", describe: "The listing deal whose signing of them fell through, by #id." }),
    releasedBySignerId: fact.ref({ label: "lost to", column: leasingProspects.releasedBySignerId, to: "leasingProspect", describe: "The prospect who signed when this one was marked lost, by their #id." }),
    releasedStage: fact.enum({ label: "stage before the signing", column: leasingProspects.releasedStage, vocabulary: LEASING_STAGES, describe: "Where they stood before another prospect signed." }),
    releasedLostWhy: fact.words({ label: "why lost before the signing", column: leasingProspects.releasedLostWhy, maxLength: WHOLE, notFor: ["stage"], describe: "Why lost, as it stood before another prospect signed." }),
    releasedNextStep: fact.words({ label: "next step before the signing", column: leasingProspects.releasedNextStep, maxLength: WHOLE, notFor: ["nextStepOn"], describe: "Their next step before another prospect signed." }),
    releasedNextStepOn: fact.date({ label: "next step day before the signing", column: leasingProspects.releasedNextStepOn, precision: leasingProspects.releasedNextStepOnPrecision, describe: "That step's day, YYYY-MM-DD." }),
  },
  keptByDoors: { position: "kept by the record's own doors (the code that writes it), never passed" },
  create: {
    required: ["leasingRecordId", "name", "stage", "addedOn", "lastTouchOn"],
    forbidden: {
      releasedBySignerId: "set when another prospect signs", releasedStage: "set when another prospect signs",
      releasedLostWhy: "set when another prospect signs", releasedNextStep: "set when another prospect signs", releasedNextStepOn: "set when another prospect signs",
      fellThroughDealId: "set when a signing falls through",
    },
  },
  update: {
    forbidden: {
      leasingRecordId: "a prospect stays on their vacancy",
      addedOn: "the day they enquired is kept as it was",
      bySigning: "set when a signing writes them on",
      leadId: "the web enquiry they came from is kept as it was",
      signedDealId: "set by the listing deal's signing", fellThroughDealId: "set when that signing falls through",
      releasedBySignerId: "set when another prospect signs", releasedStage: "set when another prospect signs",
      releasedLostWhy: "set when another prospect signs", releasedNextStep: "set when another prospect signs", releasedNextStepOn: "set when another prospect signs",
    },
  },
  search: {
    exclude: {
      releasedBySignerId: KEPT, releasedStage: KEPT, releasedNextStepOn: KEPT,
      fellThroughDealId: KEPT,
    },
  },
});

const OF_PROSPECT = { fact: "prospectId", to: () => LEASING_PROSPECT as unknown as EntityContract, read: "whole" as const };

export const LEASING_PROSPECT_NOTE = defineEntity({
  name: "leasingProspectNote",
  label: "note on a prospect", plural: "notes on a prospect",
  owner: "realestate",
  table: leasingProspectNotes,
  idColumn: leasingProspectNotes.id,
  tenantColumn: leasingProspectNotes.businessId,
  changeKind: "leasing_prospect_note",
  labelField: "text", identity: [],
  parent: OF_PROSPECT,
  facts: {
    prospectId: fact.ref({ label: "prospect", column: leasingProspectNotes.prospectId, to: "leasingProspect", describe: "The prospect's #id." }),
    on: fact.date({ label: "on", column: leasingProspectNotes.on, precision: leasingProspectNotes.onPrecision, describe: "The day of the note, YYYY-MM-DD." }),
    text: fact.words({ label: "note", column: leasingProspectNotes.text, maxLength: WHOLE, notFor: [], describe: "The note, in his words." }),
    position: fact.integer({ label: "place", column: leasingProspectNotes.position, unit: "count", min: 0, describe: "Its place in the prospect's notes, 1 first, set when it is written." }),
  },
  keptByDoors: { position: "set when it is written by the leasing record's own door (leasingStore.ts), never passed" },
  display: { hide: { position: "its place is the notes' order" } },
  create: { required: ["prospectId", "on", "text"] },
  update: { forbidden: { prospectId: "a note is kept as it was", on: "a note is kept as it was", text: "a note is kept as it was; a correction is a new note" } },
});

export const LEASING_SHOWING = defineEntity({
  name: "leasingShowing",
  label: "showing",
  owner: "realestate",
  table: leasingShowings,
  idColumn: leasingShowings.id,
  tenantColumn: leasingShowings.businessId,
  changeKind: "leasing_showing",
  labelField: "at", identity: [],
  parent: OF_PROSPECT,
  facts: {
    prospectId: fact.ref({ label: "prospect", column: leasingShowings.prospectId, to: "leasingProspect", describe: "The prospect's #id." }),
    at: { ...fact.datetime({ label: "when", column: leasingShowings.at, describe: "When the showing is, a date and time with its offset." }), ownOf: "its own record's fact (showing: When the showing is, a date and time with its offset)" },
    minutes: fact.integer({ label: "minutes", column: leasingShowings.minutes, unit: "count", min: 1, describe: "How long, in minutes, a whole number." }),
    status: fact.enum({ label: "status", column: leasingShowings.status, vocabulary: SHOWING_STATUSES, describe: "booked, done, cancelled or no_show." }),
    access: fact.words({ label: "access", column: leasingShowings.access, maxLength: WHOLE, notFor: ["at", "minutes"], describe: "How to get in, in his words." }),
    feedback: { ...fact.words({ label: "they said", column: leasingShowings.feedback, maxLength: WHOLE, notFor: ["status"], describe: "What they said about the space, in his words." }), ownOf: "its own record's fact (showing: What they said about the space, in his words)" },
    appointmentId: fact.ref({ label: "calendar entry", column: leasingShowings.appointmentId, to: "appointment", describe: "Its entry on the calendar, by #id." }),
    holdTaskId: fact.ref({ label: "confirmation held", column: leasingShowings.holdTaskId, to: "task", describe: "The task holding its confirmation for his yes, by #id." }),
    releasedOn: fact.date({ label: "cancelled when the space was let", column: leasingShowings.releasedOn, precision: leasingShowings.releasedOnPrecision, describe: "The day it was cancelled because another prospect signed, YYYY-MM-DD." }),
    position: fact.integer({ label: "showing", column: leasingShowings.position, unit: "count", min: 0, describe: "The showing's number for the prospect (showing 2)." }),
  },
  keptByDoors: Object.fromEntries(["position"].map((k) => [k, "numbered by its own store, never passed"])),
  create: { required: ["prospectId", "at", "minutes", "status"], forbidden: { releasedOn: "set when another prospect signs" } },
  update: { forbidden: { prospectId: "a showing stays with its prospect", minutes: "a showing's length is kept as booked" } },
  search: { exclude: { appointmentId: "a calendar entry's #id, not a value", holdTaskId: "a held message's #id, not a value" } },
});
