/**
 * THE LEAD AND ITS LISTS, ONE CONTRACT EACH (entity contracts, G3.5 R1, 10-17).
 *
 * A lead is a person or a business on its way to a signed client, on a deal: who (the person he named, their contact, the
 * company), what kind of work it is, what they need, where it came from and who referred it, the step it is at, the day it
 * opened and was last touched, the next step with its day and time, why it was lost, and his own agreement for it (its
 * title as filed, the day filed, its own start and end days). Each is a typed column of `leadRecords` (rule 14). Its lists
 * are rows of their own, each with the lead as its parent: the steps it took (each dated), his notes (each dated), and the
 * terms of his agreement as he said them (each a term and the value said; the agreement's own terms, never the deal's
 * negotiated rounds). Until G3.5 all of it lived as one JSON value on the lead's task (`tasks.record.lead`); that JSON is no
 * longer read or written (the copy script moves the old values once: drizzle/pending/g3-5-lead-copy.ts).
 *
 * The lead's task is its place on his list: its title, and whether it is open or done (a lead closes when they sign or it
 * is lost, through the task's one door to done). The lead's version is the guard: a write made on what was read before
 * another write is refused, never laid over it. Nothing is deleted: a list item taken off is marked removedAt (rule 5).
 */
import { leadNotes, leadRecords, leadSteps, leadTerms } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact, type Col } from "../../../entities/facts";
import { contactNow } from "../../../entities/follows";
import { DEAL_SOURCES, type DealKind } from "./vocabularies";

/** A lead's steps, in order (lost is off the line). */
/** The agreement term keys the code names today (leadOps.ts's agreement example: commissions, term); his own forms add theirs (an open list). */
export const AGREEMENT_TERM_KEYS = ["commissions", "term"] as const;

export const LEAD_STEPS = ["new", "first_call", "meeting", "proposal", "signed", "lost"] as const;
export type LeadStep = (typeof LEAD_STEPS)[number];
/** Where a lead came from: the deal's source list, defined once (vocabularies.ts DEAL_SOURCES). */
export const LEAD_SOURCES = DEAL_SOURCES;
export type LeadSource = (typeof LEAD_SOURCES)[number];
/** The kinds of work a lead is: a deal's kinds (vocabularies.ts DEAL_KINDS), in the order they are asked about. */
export const LEAD_KINDS = ["tenant_rep", "buyer_rep", "listing_lease", "listing_sale", "management"] as const satisfies readonly DealKind[];

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const ORDER = "its place in the list, kept by the store";
const TAKEN_OFF = "when it was taken off the list, kept by the store";

export const LEAD = defineEntity({
  name: "lead",
  label: "lead",
  owner: "realestate",
  table: leadRecords,
  // RC1, the owner 10-23: no copies. The person's, the company's and the referrer's names as their contacts hold them now, by #id.
  follows: {
    client: contactNow(leadRecords.contactId, leadRecords.businessId, "name", leadRecords.client),
    company: contactNow(leadRecords.companyContactId, leadRecords.businessId, "name", leadRecords.company),
    referrerName: contactNow(leadRecords.referrerContactId, leadRecords.businessId, "name", leadRecords.referrerName),
  },
  idColumn: leadRecords.id,
  tenantColumn: leadRecords.businessId,
  changeKind: "lead_facts",
  labelField: "client", identity: ["client"],
  version: leadRecords.version,
  // ITS OWN MACHINERY, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads it.
  display: { hide: { taskId: "the task that carries the lead on his list, its own machinery" } },
  facts: {
    taskId: fact.ref({ label: "lead", column: leadRecords.taskId, to: "task", describe: "The #id of the task that carries the lead on his list." }),
    dealId: fact.ref({ label: "deal", column: leadRecords.dealId, to: "deal", describe: "The deal the lead is on, by #id." }),
    client: { ...fact.text({ label: "client", column: leadRecords.client, maxLength: 255, describe: "The person he named, as he said the name." }), copyOf: "contact.name" },
    contactId: fact.ref({ label: "client's contact", column: leadRecords.contactId, to: "contact", describe: "That person's contact #id." }),
    company: { ...fact.text({ label: "company", column: leadRecords.company, maxLength: 255, describe: "The business he named, as he said it." }), copyOf: "contact.company" },
    companyContactId: fact.ref({ label: "company's contact", column: leadRecords.companyContactId, to: "contact", describe: "The company's own contact #id." }),
    kind: fact.enum({ label: "kind", column: leadRecords.kind, vocabulary: LEAD_KINDS, describe: "tenant_rep, buyer_rep, listing_lease, listing_sale or management: the deal's kind, as his words say what they need: someone who needs space to lease is tenant_rep (space to buy: buyer_rep); an owner leasing or selling a building is listing_lease or listing_sale; an owner whose building he will manage is management. It is your reading of his words, kept as that and never asked back; name kind in stated only when he named the kind himself." }),
    need: { ...fact.words({ label: "needs", column: leadRecords.need, maxLength: WHOLE, notFor: ["step", "source", "nextStepOn", "kind"], describe: "What they need, in his words." }), ownOf: "its own record's fact (lead: What they need, in his words)" },
    source: fact.enum({ label: "came from", column: leadRecords.source, vocabulary: LEAD_SOURCES, describe: "referral, relationship, sign, inbound, prospecting or repeat." }),
    referrerName: fact.text({ label: "referred by", column: leadRecords.referrerName, maxLength: 255, describe: "Who referred it, the person's whole name as he said it." }),
    referrerContactId: fact.ref({ label: "referrer's contact", column: leadRecords.referrerContactId, to: "contact", describe: "The referrer's contact #id." }),
    step: fact.enum({ label: "step", column: leadRecords.step, vocabulary: LEAD_STEPS, describe: "new, first_call, meeting, proposal, signed or lost." }),
    openedOn: fact.date({ label: "opened", column: leadRecords.openedOn, precision: leadRecords.openedOnPrecision, describe: "The day the lead opened, YYYY-MM-DD." }),
    lastTouchOn: { ...fact.date({ label: "last touch", column: leadRecords.lastTouchOn, precision: leadRecords.lastTouchOnPrecision, describe: "The day of its last step, note or touch, YYYY-MM-DD." }), ownOf: "its own record's fact (lead: The day of its last step, note or touch, YYYY-MM-DD)" },
    nextStep: { ...fact.words({ label: "next step", column: leadRecords.nextStep, maxLength: WHOLE, notFor: ["nextStepOn", "nextStepAt", "step"], describe: "The next step, in his words (\"meeting\")." }), ownOf: "its own record's fact (lead: The next step, in his words (\"meeting\"))" },
    nextStepOn: { ...fact.date({ label: "next step on", short: "next", column: leadRecords.nextStepOn, precision: leadRecords.nextStepOnPrecision, describe: "The next step's day, YYYY-MM-DD." }), ownOf: "its own record's fact (lead: The next step's day, YYYY-MM-DD)" },
    nextStepAt: fact.text({ label: "next step at", column: leadRecords.nextStepAt, maxLength: 5, describe: "The next step's time on its day, HH:MM on his wall clock." }),
    lostWhy: { ...fact.words({ label: "why it was lost", column: leadRecords.lostWhy, maxLength: WHOLE, notFor: ["step"], describe: "Why it was lost, in his words." }), ownOf: "its own record's fact (lead: Why it was lost, in his words)" },
    agreementTitle: fact.text({ label: "agreement", column: leadRecords.agreementTitle, maxLength: 512, describe: "His agreement's title as it was filed." }),
    agreementFiledOn: fact.date({ label: "agreement filed", column: leadRecords.agreementFiledOn, precision: leadRecords.agreementFiledOnPrecision, describe: "The day his agreement form was filled and filed, YYYY-MM-DD." }),
    agreementStartsOn: fact.date({ label: "agreement starts", short: "from", column: leadRecords.agreementStartsOn, precision: leadRecords.agreementStartsOnPrecision, describe: "The agreement's own start day, YYYY-MM-DD." }),
    agreementEndsOn: fact.date({ label: "agreement ends", short: "to", column: leadRecords.agreementEndsOn, precision: leadRecords.agreementEndsOnPrecision, describe: "The agreement's own end day, YYYY-MM-DD." }),
  },
  create: { required: ["taskId", "dealId", "kind", "step", "openedOn", "lastTouchOn"] },
  update: {
    forbidden: {
      taskId: "a lead stays on its own task",
      dealId: "a lead on another deal is another lead",
      kind: "the kind is the deal's when the lead opened",
      openedOn: "the day it opened stays the day it opened",
    },
  },
  rules: [
    (f, c) => (c.touched("agreementStartsOn", "agreementEndsOn") && f.agreementStartsOn && f.agreementEndsOn && String(f.agreementEndsOn) < String(f.agreementStartsOn)
      ? `the agreement's end (${String(f.agreementEndsOn)}) is before its start (${String(f.agreementStartsOn)}).` : null),
    (f, c) => (c.touched("nextStepAt", "nextStepOn") && f.nextStepAt && !f.nextStepOn ? "a next step's time needs its day." : null),
  ],
});

const PARENT = { fact: "leadId", to: () => LEAD as unknown as EntityContract, read: "whole" as const };
const leadRef = (column: Col) => fact.ref({ label: "lead", column, to: "lead", describe: "The lead's #id." });

/** A STEP THE LEAD TOOK, DATED (leadSteps), in the order taken. Never deleted. */
export const LEAD_STEP = defineEntity({
  name: "leadStep", label: "lead step", owner: "realestate",
  table: leadSteps, idColumn: leadSteps.id, tenantColumn: leadSteps.businessId,
  changeKind: "lead_step", labelField: "step", identity: [], parent: PARENT,
  facts: {
    leadId: leadRef(leadSteps.leadId),
    position: fact.integer({ label: "order", column: leadSteps.position, unit: "count", min: 0, describe: "Its place in the lead's steps, from 0." }),
    step: fact.enum({ label: "step", column: leadSteps.step, vocabulary: LEAD_STEPS, describe: "new, first_call, meeting, proposal, signed or lost." }),
    on: { ...fact.date({ label: "on", column: leadSteps.stepOn, precision: leadSteps.stepOnPrecision, describe: "The day it was taken, YYYY-MM-DD." }), ownOf: "its own record's fact (lead step: The day it was taken, YYYY-MM-DD)" },
    removedAt: fact.datetime({ label: "taken off", column: leadSteps.removedAt, describe: "When it was taken off the list (kept, never deleted)." }),
  },
  create: { required: ["leadId", "position", "step", "on"], forbidden: { removedAt: "a step is taken off after it is kept" } },
  update: { forbidden: { leadId: "a step stays on its lead", position: "its place is kept", step: "another step is another row", on: "the day it was taken is kept as it was said" } },
  search: { exclude: { position: ORDER, removedAt: TAKEN_OFF } },
});

/** A NOTE ON THE LEAD, IN HIS WORDS, DATED (leadNotes). Never deleted. */
export const LEAD_NOTE = defineEntity({
  name: "leadNote", label: "lead note", owner: "realestate",
  table: leadNotes, idColumn: leadNotes.id, tenantColumn: leadNotes.businessId,
  changeKind: "lead_note", labelField: "text", identity: [], parent: PARENT,
  facts: {
    leadId: leadRef(leadNotes.leadId),
    position: fact.integer({ label: "order", column: leadNotes.position, unit: "count", min: 0, describe: "Its place in the lead's notes, from 0." }),
    on: { ...fact.date({ label: "on", column: leadNotes.noteOn, precision: leadNotes.noteOnPrecision, describe: "The day it happened, YYYY-MM-DD." }), ownOf: "its own record's fact (lead note: The day it happened, YYYY-MM-DD)" },
    text: fact.words({ label: "note", column: leadNotes.text, maxLength: WHOLE, notFor: ["on", "step"], describe: "What happened, in his words." }),
    removedAt: fact.datetime({ label: "taken off", column: leadNotes.removedAt, describe: "When it was taken off the list (kept, never deleted)." }),
  },
  create: { required: ["leadId", "position", "on", "text"], forbidden: { removedAt: "a note is taken off after it is kept" } },
  update: { forbidden: { leadId: "a note stays on its lead", position: "its place is kept" } },
  search: { exclude: { position: ORDER, removedAt: TAKEN_OFF } },
});

/**
 * A TERM OF HIS AGREEMENT FOR THE LEAD, AS HE SAID IT (leadTerms): the term's key (commissions, term) and the value said,
 * which fill his own agreement form. The agreement's own terms, never the deal's negotiated rounds. Said again, its value
 * changes on the same row, with its change line. Never deleted.
 */
export const LEAD_TERM = defineEntity({
  name: "leadTerm", label: "agreement term", owner: "realestate",
  table: leadTerms, idColumn: leadTerms.id, tenantColumn: leadTerms.businessId,
  changeKind: "lead_term", labelField: "term", identity: [], parent: PARENT,
  facts: {
    leadId: leadRef(leadTerms.leadId),
    position: fact.integer({ label: "order", column: leadTerms.position, unit: "count", min: 0, describe: "Its place in the agreement's terms, from 0." }),
    // HIS AGREEMENT FORMS' TERM KEYS, A TYPED OPEN LIST (plan 11-03, batch A; DECISIONS 1am): the keys his forms name, kept for his business
    // as each new one is said; link_form_blanks links an agreement form's blank to one, and the agreement's fill reads it by key.
    term: fact.enum({ label: "term", column: leadTerms.term, vocabulary: AGREEMENT_TERM_KEYS, open: "agreement_term", describe: "The term's key, as his form names it." }),
    value: fact.text({ label: "said", column: leadTerms.value, maxLength: WHOLE, describe: "The value he said for it (\"3%\")." }),
    removedAt: fact.datetime({ label: "taken off", column: leadTerms.removedAt, describe: "When it was taken off the list (kept, never deleted)." }),
  },
  create: { required: ["leadId", "position", "term", "value"], forbidden: { removedAt: "a term is taken off after it is kept" } },
  update: { forbidden: { leadId: "a term stays on its lead", position: "its place is kept", term: "another term is another row" } },
  search: { exclude: { position: ORDER, removedAt: TAKEN_OFF } },
});
