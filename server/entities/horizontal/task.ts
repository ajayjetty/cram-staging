/**
 * THE TASK, ONE CONTRACT (entity contracts, G3.5, 10-17). Horizontal: every business has tasks and reminders.
 *
 * A task is a line on the owner's Today: what it is, who does it, how urgent, when it is due (a moment, or a day with no
 * time), whether it rings, where it stands, who finished it and when. What it is tied to is a reference by #id, typed:
 * the contact it is for, the deal it is on, the rent or repair it waits on (it closes itself when that happens), the record
 * it was made from, the task it was folded into. A task only our team can do carries its brief (steps, what is needed,
 * what done looks like, what code checks on the proof), and once done its proof (the link, what the check found, who,
 * when) and who verified it. A scheduled task carries how often it runs again. Each of these is a typed column of `tasks`
 * (rule 14); they lived as one JSON text (`tasks.instructions`) and one JSON value (`tasks.outcome`) until G3.5, and those
 * are no longer written for them (the copy script moves the old values once: drizzle/pending/g3-5-tasks-copy.ts).
 *
 * Every write goes through its store (server/taskStore.ts): made, changed, done (with its Done line in the same
 * transaction), reopened, moved, merged, removed (marked, never deleted: rule 5). Domain doors write the facts the update
 * form forbids (status, completedAt, removedAt...), each logged once on the record of changes.
 *
 * A scheduled task carries the action it runs at its time and what that run reads (its campaign, how it sends, to whom, a
 * reminder's words, the platform, a campaign's kind, goal and event date); a piece of work the growth loop credited carries
 * what it came to; a kept letter the uploads it carries; a kept record its own values (an outreach, a press release, a
 * document emailed, the listing a held record is for, a rent link, a broker check). Each is a typed column of `tasks` or a
 * child table (OUTREACH_PERSON, PRESS_OUTLET and SANDBOX_FILE at the end of this file; a broker check's listings are the
 * trade's own, verticals/realestate/entities/brokerCheckListing.ts), typed in step 6 (10-19; migration 0048_task_values)
 * from the JSON values `assetUrls`, `scheduledAction`, `outcome`, `record`, `briefSteps` and `recurrenceDaysOfWeek`, which
 * are kept as they were and no longer written or read.
 *
 * Bookkeeping, never a fact (no form takes them, the record of changes does not list them): `scheduledArgs`, a document and
 * not a fact (the tool call's own arguments, checked by that tool's form at its time and handed to it whole: the values the
 * schedule itself reads are the typed facts above), the frozen `instructions` text and the JSON columns of rows from before,
 * a column map's `record` (the listings file's reading map, kept as it is: verticals/realestate/columnMaps.ts), `version`.
 */
import { z } from "zod";
import { outreachPeople, pressOutlets, sandboxFiles, tasks } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact, type Col } from "../facts";
import { DATE_PRECISIONS, PERIOD_DAY_RULE } from "../datePrecision";
import { contactNow, dealTitleNow } from "../follows";
import {
  CAMPAIGN_TYPES, PROOF_CHECKS, RECORD_KINDS, RECURRENCE_ENDS, RECURRENCE_FREQS, SEND_MODES, TASK_CAPTURED_FROM, TASK_DONE_BY, TASK_KINDS,
  TASK_OUTCOME_STATUSES, TASK_PRIORITIES, TASK_STATUSES, TASK_WAITS_ON,
} from "./taskVocabulary";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const BOOKED = "when it was recorded, not a value he gives";

export const TASK = defineEntity({
  name: "task",
  label: "task",
  owner: "horizontal",
  table: tasks,
  // RC1, the owner 10-23: no copies. The contact's name and the deal's title as they are now, by their #ids.
  follows: { contactName: contactNow(tasks.contactId, tasks.businessId, "name", tasks.contactName), dealTitle: dealTitleNow(tasks.dealId, tasks.businessId, tasks.dealTitle) },
  idColumn: tasks.id,
  tenantColumn: tasks.businessId,
  // His own plain tasks: a kept record (recordKind) and a row kept in confidence are their own doors' (horizontal.ts ownTask).
  listed: { empty: [tasks.recordKind], notTrue: [tasks.keptPrivate] },
  changeKind: "task_facts",
  labelField: "title", identity: ["title"],
  version: tasks.version,
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { goalKey: "the goal's own key, kept for the plan", tacticKey: "the job's own key, kept for the plan", attachedFileIds: "the files' own #ids; the files are said by name", listingKey: "a listing's own key, made from its address and space" } },
  facts: {
    title: fact.text({ label: "task", column: tasks.title, maxLength: 512, describe: "The task in a few words, as he said it (\"Call the supplier\")." }),
    description: fact.words({ label: "detail", column: tasks.description, maxLength: WHOLE, notFor: ["dueAt", "dueDay", "priority", "kind", "contactId", "dealId"], describe: "More about the task, in his words. Never a day, a time, a priority or who it is for: those have their own fields." }),
    platform: fact.text({ label: "platform", column: tasks.platform, maxLength: 64, describe: "The platform it is on, when it is one (google, facebook)." }),
    status: fact.enum({ label: "status", column: tasks.status, vocabulary: TASK_STATUSES, describe: "pending, in_progress, done, escalated, merged or cancelled (a tour it was the call for was cancelled)." }),
    assignedTo: fact.ref({ label: "assigned to", column: tasks.assignedTo, to: "user", describe: "The person it is assigned to, by their user #id." }),
    dueAt: fact.datetime({ label: "due", short: "due", column: tasks.dueAt, describe: "When it is due or rings: a date and time with its offset, worked out in his zone (2026-10-06T09:00-07:00). A period he said (\"next June\", \"in the spring\") is no day or time: it is kept in dueDay as the period, never a day he did not give, and never asked for (0182)." }),
    dueDay: fact.date({ ahead: true, label: "due day", short: "due", column: tasks.dueDay, precision: tasks.dueDayPrecision, describe: `A day with no time he gave ("October 14"), YYYY-MM-DD: shown as the day, no time set. A period he said ("next June", "end of Q1", "in the spring") is kept as he said it, never asked for a day: ${PERIOD_DAY_RULE} Pass his words in dueDaySaid.` }),
    // A DUE DAY SAID AS A PERIOD (0182, the owner 10-28): how exact, the day said, his words, and whether it is still to be made a day.
    dueDayPrecision: fact.enum({ label: "due day, exact to", column: tasks.dueDayPrecision, vocabulary: DATE_PRECISIONS, describe: "How exact the due day was said: day, month, season, quarter, half, third or year." }),
    dueDaySaidOn: fact.date({ label: "due day, said on", column: tasks.dueDaySaidOn, precision: tasks.dueDaySaidOnPrecision, describe: "The day he said the due day: kept by the record, never passed." }),
    dueDaySaid: fact.text({ label: "due day, as said", column: tasks.dueDaySaid, maxLength: 200, describe: "His words for the due day, exactly as he said them (\"next June\"), passed with dueDay." }),
    dueDayConfirm: fact.boolean({ label: "due day, to confirm", column: tasks.dueDayConfirm, describe: "True while the due day is a period still to be made a day: kept by the record, never passed." }),
    aboutDay: fact.date({ label: "day it is about", column: tasks.aboutDay, precision: tasks.aboutDayPrecision, describe: "The day a reminder made from a dated record is about (a lease's rent day), YYYY-MM-DD; the due day is when it starts to show." }),
    remindedAt: fact.datetime({ label: "rang", column: tasks.remindedAt, describe: "When its reminder rang (or its scheduled action ran)." }),
    headsUpFor: fact.datetime({ label: "heads-up for", column: tasks.headsUpFor, describe: "The due time its heads-up on his phone, 15 minutes before, was sent for." }),
    headsUpPhones: fact.integer({ label: "heads-up phones", column: tasks.headsUpPhones, unit: "count", min: 0, describe: "How many of his phones took that heads-up." }),
    priority: fact.enum({ label: "priority", column: tasks.priority, vocabulary: TASK_PRIORITIES, describe: "high, medium or low, as he said (\"urgent\" is high, \"whenever\" is low); none is medium." }),
    kind: fact.enum({ label: "who does it", column: tasks.kind, vocabulary: TASK_KINDS, describe: "needs_you (his own to-do), we_do (the crew does it) or manager_only (only his account manager can)." }),
    reminder: fact.boolean({ label: "reminder", column: tasks.reminder, describe: "true when he asked to be reminded (\"remind me ...\"): it rings at its time and stays until done or snoozed." }),
    completedAt: fact.datetime({ label: "finished", column: tasks.completedAt, describe: "When it was finished." }),
    completedBy: fact.enum({ label: "finished by", column: tasks.completedBy, vocabulary: TASK_DONE_BY, describe: "crew, owner or manager." }),
    capturedFrom: fact.enum({ label: "heard from", column: tasks.capturedFrom, vocabulary: TASK_CAPTURED_FROM, describe: "owner_said or crew_said: put on the list from a commitment heard in chat." }),
    recordKind: fact.enum({ label: "kept record", column: tasks.recordKind, vocabulary: RECORD_KINDS, describe: "The kind of kept work this row is (a lead, a closing...), set when it is made." }),
    keptPrivate: fact.boolean({ label: "kept in confidence", column: tasks.keptPrivate, describe: "true when it is never shown in a list of tasks." }),
    goalKey: { ...fact.text({ label: "goal", column: tasks.goalKey, maxLength: 120, describe: "The business goal it serves, in his own words." }), ownOf: "its own record's fact (task: The business goal it serves, in his own words)" },
    opportunityId: fact.ref({ label: "opportunity", column: tasks.opportunityId, to: "opportunity", describe: "The opportunity it was made from, by #id." }),
    strategyItemId: fact.ref({ label: "play", column: tasks.strategyItemId, to: "strategyItem", describe: "The Game Plan play it advances, by #id." }),
    missionId: fact.ref({ label: "goal job", column: tasks.missionId, to: "mission", describe: "The goal a recurring job runs for, by #id." }),
    tacticKey: fact.text({ label: "job", column: tasks.tacticKey, maxLength: 160, describe: "The recurring job's own key on its goal." }),
    // What it is tied to, by #id, with the name as it was then.
    contactId: fact.ref({ label: "for", column: tasks.contactId, to: "contact", describe: "The contact it is for (a lead's person, a client), by #id." }),
    contactName: fact.text({ label: "for (name then)", column: tasks.contactName, maxLength: 255, describe: "That contact's name when the task was made." }),
    appointmentId: fact.ref({ label: "tour", column: tasks.appointmentId, to: "appointment", describe: "The tour this task is the call for, by its appointment #id: the task follows it (moved, it moves; cancelled, it is cancelled)." }),
    dealId: fact.ref({ label: "deal", column: tasks.dealId, to: "deal", describe: "The deal it is on, by #id: a deal being worked (a lead, a listing, a lease or a sale being done). A matter of a tenant already in a building (their rent, their repair, their lease) is on their tenancy (tenancyId), not on a deal." }),
    dealTitle: { ...fact.text({ label: "deal (title then)", column: tasks.dealTitle, maxLength: 512, describe: "That deal's title when the task was made." }), copyOf: "deal.title" },
    waitsOnKind: fact.enum({ label: "waits on", column: tasks.waitsOnKind, vocabulary: TASK_WAITS_ON, describe: "rent (a tenancy's rent paid) or repair (a repair marked done): it closes itself then." }),
    waitsOnId: fact.ref({ label: "waits on record", column: tasks.waitsOnId, to: "waitsOn", describe: "The tenancy's #id (rent) or the repair's #id (repair) it waits on." }),
    waitsOnSaid: fact.text({ label: "waits on (said)", column: tasks.waitsOnSaid, maxLength: 255, describe: "The thing it waits on as he reads it (\"the rent\", \"the leaking sink repair\")." }),
    waitsOnPlace: fact.text({ label: "waits on (where)", column: tasks.waitsOnPlace, maxLength: 512, describe: "Whose and where, as he reads it (\"Broadway Coffee (Suite A), 1200 Pier Ave\")." }),
    tenancyId: fact.ref({ label: "tenant", column: tasks.tenancyId, to: "tenancy", describe: "The tenancy it is about, by #id: a tenant already in a building, for their rent, their repair or their lease (L35, 10-22: a reminder to call a tenant about the rent was filed on the deal that found them)." }),
    propertyId: fact.ref({ label: "building", column: tasks.propertyId, to: "property", describe: "The building it is about, by #id." }),
    searchId: fact.ref({ label: "client search", column: tasks.searchId, to: "clientSearch", describe: "The client search it is for (a tour), by #id." }),
    madeFromKind: fact.text({ label: "made from (kind)", column: tasks.madeFromKind, maxLength: 40, describe: "The kind of record it was made from (a lease, a deal)." }),
    madeFromId: fact.ref({ label: "made from", column: tasks.madeFromId, to: "record", describe: "That record's #id." }),
    madeFromTerm: fact.text({ label: "made from (term)", column: tasks.madeFromTerm, maxLength: 160, describe: "The term of that record it is for." }),
    madeFromSaid: fact.text({ label: "made from (said)", column: tasks.madeFromSaid, maxLength: WHOLE, describe: "That term as he reads it, with no #id in it." }),
    mergedIntoId: fact.ref({ label: "merged into", column: tasks.mergedIntoId, to: "task", describe: "The task it was folded into, by #id." }),
    closedByKind: fact.enum({ label: "closed itself on", column: tasks.closedByKind, vocabulary: TASK_WAITS_ON, describe: "What closed it on its own: rent or repair." }),
    closedById: fact.ref({ label: "closed itself by", column: tasks.closedById, to: "waitsOn", describe: "The record whose payment or repair closed it, by #id." }),
    closedHow: { ...fact.words({ label: "closed when", column: tasks.closedHow, maxLength: WHOLE, notFor: ["completedAt"], describe: "What happened that closed it (\"Broadway Coffee's payment was recorded\")." }), ownOf: "its own record's fact (task: What happened that closed it (\"Broadway Coffee's payment was recorded\"))" },
    // The brief our team works from (New feature 61).
    briefSteps: fact.list({ label: "steps", column: tasks.briefStepLines, item: z.string().trim().min(1).describe("One step, in order."), describe: "Each step our team takes, in order." }),
    briefNeeds: fact.words({ label: "needs", column: tasks.briefNeeds, maxLength: WHOLE, notFor: [], describe: "The logins or files our team needs (may be none)." }),
    briefDone: fact.words({ label: "done looks like", column: tasks.briefDone, maxLength: WHOLE, notFor: [], describe: "What the finished work looks like." }),
    briefCheck: fact.enum({ label: "proof check", column: tasks.briefCheck, vocabulary: PROOF_CHECKS, describe: "What code checks on the proof link: link_loads or page_has_schema." }),
    // The proof our team gives with Done, and who verified it.
    proofLink: fact.text({ label: "proof", column: tasks.proofLink, maxLength: 2000, describe: "The link to the finished work." }),
    proofNote: fact.words({ label: "proof note", column: tasks.proofNote, maxLength: WHOLE, notFor: ["proofLink"], describe: "Our team's note with the proof." }),
    proofCheckKind: fact.enum({ label: "proof checked for", column: tasks.proofCheckKind, vocabulary: PROOF_CHECKS, describe: "What was checked on the link." }),
    proofCheckOk: fact.boolean({ label: "proof check passed", column: tasks.proofCheckOk, describe: "Whether the check passed." }),
    proofCheckFound: fact.text({ label: "proof check found", column: tasks.proofCheckFound, maxLength: 500, describe: "What the check found at the link." }),
    proofCheckAt: fact.datetime({ label: "proof checked", column: tasks.proofCheckAt, describe: "When the link was checked." }),
    proofById: fact.ref({ label: "done by", column: tasks.proofById, to: "user", describe: "Who on our team gave the proof, by user #id." }),
    proofByName: fact.text({ label: "done by (name)", column: tasks.proofByName, maxLength: 255, describe: "Their name then." }),
    proofAt: fact.datetime({ label: "proof given", column: tasks.proofAt, describe: "When the proof was given." }),
    verifiedById: fact.ref({ label: "verified by", column: tasks.verifiedById, to: "user", describe: "Who verified the proof, by user #id." }),
    verifiedByName: fact.text({ label: "verified by (name)", column: tasks.verifiedByName, maxLength: 255, describe: "Their name then." }),
    verifiedAt: fact.datetime({ label: "verified", column: tasks.verifiedAt, describe: "When it was verified." }),
    // How often a scheduled task runs again (recurrence.ts).
    recurrenceFreq: fact.enum({ label: "repeats", column: tasks.recurrenceFreq, vocabulary: RECURRENCE_FREQS, describe: "once, daily, weekly, monthly or quarterly." }),
    recurrenceDaysOfWeek: fact.list({ label: "days of the week", column: tasks.recurrenceWeekdays, item: z.number().int().min(0).max(6).describe("0 is Sunday, 6 Saturday."), describe: "Weekly: the days it runs." }),
    recurrenceDayOfMonth: fact.integer({ label: "day of the month", column: tasks.recurrenceDayOfMonth, unit: "day_of_month", min: 1, max: 31, describe: "Monthly or quarterly: the day of the month, 1 to 31." }),
    recurrenceTime: fact.text({ label: "time of day", column: tasks.recurrenceTime, maxLength: 5, describe: "The time it runs, HH:MM, in its zone." }),
    recurrenceZone: fact.text({ label: "zone", column: tasks.recurrenceZone, maxLength: 64, describe: "The time zone it runs in (America/Los_Angeles)." }),
    recurrenceEnds: fact.enum({ label: "ends", column: tasks.recurrenceEnds, vocabulary: RECURRENCE_ENDS, describe: "never, after (a count of runs) or on (a day)." }),
    recurrenceEndsAfter: fact.integer({ label: "runs before it ends", column: tasks.recurrenceEndsAfter, unit: "count", describe: "After this many runs it stops." }),
    recurrenceEndsOn: fact.date({ label: "ends on", column: tasks.recurrenceEndsOn, precision: tasks.recurrenceEndsOnPrecision, describe: "The day it stops, YYYY-MM-DD." }),
    recurrenceRunCount: fact.integer({ label: "runs so far", column: tasks.recurrenceRunCount, unit: "count", min: 0, describe: "How many times it has run." }),
    removedAt: fact.datetime({ label: "removed", column: tasks.removedAt, describe: "When it was taken off his list (kept, never deleted)." }),
    // The uploads a kept letter carries (step 6, 10-19).
    attachedFileIds: fact.list({ label: "attached files", column: tasks.attachedFileIds, item: z.number().int().positive().describe("An upload's #id."), describe: "The uploads it carries, by #id." }),
    // What a scheduled task runs at its time, and what that run reads (step 6, 10-19; the tool's own arguments are scheduledArgs).
    scheduledActionName: fact.text({ label: "runs", column: tasks.scheduledActionName, maxLength: 64, describe: "The action it runs at its time, by its name." }),
    scheduledCampaignId: fact.ref({ label: "campaign it sends", column: tasks.scheduledCampaignId, to: "campaign", describe: "The campaign drafted when it was scheduled, which the run sends, by #id." }),
    scheduledSendMode: fact.enum({ label: "sends", column: tasks.scheduledSendMode, vocabulary: SEND_MODES, describe: "draft (the run drafts it for his yes) or auto (it goes on its own: he said yes when he scheduled it)." }),
    scheduledSendToAll: fact.boolean({ label: "sends to all", column: tasks.scheduledSendToAll, describe: "true when he said yes to the send when he scheduled it." }),
    scheduledRecipientEmails: fact.list({ label: "emails to", column: tasks.scheduledRecipientEmails, sensitive: true, item: z.string().trim().min(1).max(320).describe("One address."), describe: "The addresses a scheduled send goes to; none: all his customers." }),
    scheduledRecipientPhones: fact.list({ label: "texts to", column: tasks.scheduledRecipientPhones, sensitive: true, item: z.string().trim().min(1).max(32).describe("One number."), describe: "The numbers a scheduled text goes to." }),
    scheduledMissionTitle: fact.text({ label: "for goal", column: tasks.scheduledMissionTitle, maxLength: 512, describe: "The goal a recurring job runs for, by its title then." }),
    scheduledText: fact.words({ label: "reminder words", column: tasks.scheduledText, maxLength: WHOLE, notFor: ["dueAt"], describe: "A scheduled reminder's words." }),
    scheduledPlatform: fact.text({ label: "goes out on", column: tasks.scheduledPlatform, maxLength: 32, describe: "The platform a scheduled post or review request is for (instagram, google)." }),
    scheduledCampaignType: fact.enum({ label: "campaign kind", column: tasks.scheduledCampaignType, vocabulary: CAMPAIGN_TYPES, describe: "email, sms or social: a scheduled campaign's kind." }),
    scheduledGoal: fact.words({ label: "campaign goal", column: tasks.scheduledGoal, maxLength: WHOLE, notFor: [], describe: "A scheduled campaign's goal, in his words." }),
    scheduledEventDate: fact.text({ label: "event date", column: tasks.scheduledEventDate, maxLength: 40, describe: "The date of the event a scheduled campaign is about, as the campaign tool took it." }),
    // What a finished piece of work came to (the growth loop's credit; a draft closed by another) (step 6, 10-19).
    outcomeStatus: { ...fact.enum({ label: "came to", column: tasks.outcomeStatus, vocabulary: TASK_OUTCOME_STATUSES, describe: "completed, escalated, done or replaced." }), ownOf: "its own record's fact (task: completed, escalated, done or replaced)" },
    outcomeDetail: { ...fact.words({ label: "what it came to", column: tasks.outcomeDetail, maxLength: WHOLE, notFor: ["outcomeAt"], describe: "What it came to, in a line." }), ownOf: "its own record's fact (task: What it came to, in a line)" },
    outcomeAt: { ...fact.datetime({ label: "came to it", column: tasks.outcomeAt, describe: "When it came to that." }), ownOf: "its own record's fact (task: When it came to that)" },
    // A kept record's own values (recordKind says which kind) (step 6, 10-19).
    outreachKind: fact.text({ label: "companies", column: tasks.outreachKind, maxLength: WHOLE, describe: "An outreach: the kind of company it looks for, as passed." }),
    outreachPlace: fact.text({ label: "where", column: tasks.outreachPlace, maxLength: WHOLE, describe: "An outreach: the place it looks in." }),
    outreachRole: fact.text({ label: "role", column: tasks.outreachRole, maxLength: WHOLE, describe: "An outreach: the role of the person it looks for." }),
    outreachSubject: fact.words({ label: "subject", column: tasks.outreachSubject, maxLength: WHOLE, notFor: [], describe: "An outreach email's subject, with {first_name} and {company} where each person's go." }),
    outreachBody: fact.words({ label: "email", column: tasks.outreachBody, maxLength: WHOLE, notFor: [], describe: "An outreach email's words, with {first_name} and {company} where each person's go." }),
    outreachAt: fact.datetime({ label: "found", column: tasks.outreachAt, describe: "When the outreach found its people." }),
    releaseHeadline: fact.text({ label: "headline", column: tasks.releaseHeadline, maxLength: WHOLE, describe: "A press release's headline." }),
    documentId: fact.ref({ label: "document", column: tasks.documentId, to: "document", describe: "The document a kept email carries, by #id." }),
    documentTitle: fact.text({ label: "document (title then)", column: tasks.documentTitle, maxLength: 512, describe: "That document's title when the email was made." }),
    toName: fact.text({ label: "to", column: tasks.toName, maxLength: 255, describe: "Who a kept email goes to, by name." }),
    toEmail: fact.text({ label: "to (email)", column: tasks.toEmail, maxLength: 320, sensitive: true, describe: "Their email address." }),
    listingKey: fact.text({ label: "listing", column: tasks.listingKey, maxLength: 255, describe: "The listing a held record is for, by the listing's own key." }),
    replyBy: fact.text({ label: "reply by", column: tasks.replyBy, maxLength: 60, describe: "The reply-by he gave for offer replies, as kept then." }),
    unit: { ...fact.text({ label: "unit", column: tasks.unit, maxLength: 160, describe: "The unit a rent link is for, as he named it." }), ownOf: "its own record's fact (task: The unit a rent link is for, as he named it)" },
    rentAmount: fact.number({ label: "amount", column: tasks.rentAmount, unit: "usd", min: 0, describe: "A rent link's amount, in dollars." }),
    rentPeriodLabel: fact.text({ label: "rent for", column: tasks.rentPeriodLabel, maxLength: 160, describe: "The period a rent link is for, as he said it (\"October\")." }),
    propertyLabel: { ...fact.text({ label: "building (address then)", column: tasks.propertyLabel, maxLength: 512, describe: "The building a rent link is for, as its address read then." }), copyOf: "property.address" },
    checkClient: fact.text({ label: "client", column: tasks.checkClient, maxLength: 255, describe: "A broker check's client, as named then (never in a message)." }),
    checkedAt: fact.datetime({ label: "checked", column: tasks.checkedAt, describe: "When the broker check was made." }),
    instructions: fact.words({ label: "instructions", column: tasks.instructions, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "The job's instructions, as written for it." }),
  },
  keptByDoors: Object.fromEntries(["instructions"].map((k) => [k, "kept by the task's own doors (taskStore.ts), never passed"])),
  // Kept and read by nothing: the old JSON values 0048 moved to typed columns (attachedFileIds, scheduled*, outcome*, briefStepLines, recurrenceWeekdays).
  unread: [tasks.assetUrls, tasks.scheduledAction, tasks.outcome, tasks.briefSteps, tasks.recurrenceDaysOfWeek],
  // Kept whole and handed to their readers: a scheduled call's own arguments, and the record a job was made from (its column map read there).
  body: [tasks.scheduledArgs, tasks.record],
  create: {
    required: ["title"],
    forbidden: {
      remindedAt: "set when it rings",
      dueDaySaidOn: "kept by the record with the due day", dueDayConfirm: "kept by the record with the due day",
      headsUpFor: "set when its heads-up rings", headsUpPhones: "set when its heads-up rings",
      completedAt: "set when it is done (completeTask)",
      completedBy: "set when it is done (completeTask)",
      mergedIntoId: "set when it is merged (mergeTask)",
      closedByKind: "set when it closes itself", closedById: "set when it closes itself", closedHow: "set when it closes itself",
      proofLink: "given with Done by our team", proofNote: "given with Done by our team", proofCheckKind: "given with Done by our team",
      proofCheckOk: "given with Done by our team", proofCheckFound: "given with Done by our team", proofCheckAt: "given with Done by our team",
      proofById: "given with Done by our team", proofByName: "given with Done by our team", proofAt: "given with Done by our team",
      verifiedById: "given when the proof is verified", verifiedByName: "given when the proof is verified", verifiedAt: "given when the proof is verified",
      removedAt: "set when it is removed (removeTask)",
    },
  },
  update: {
    forbidden: {
      status: "a task is done, reopened, merged or removed by its own door",
      dueDaySaidOn: "kept by the record with the due day", dueDayConfirm: "kept by the record with the due day",
      remindedAt: "set when it rings", completedAt: "set when it is done", completedBy: "set when it is done",
      headsUpFor: "set when its heads-up rings", headsUpPhones: "set when its heads-up rings",
      recordKind: "a kept record stays its kind", keptPrivate: "follows its kind",
      mergedIntoId: "set when it is merged",
      closedByKind: "set when it closes itself", closedById: "set when it closes itself", closedHow: "set when it closes itself",
      proofLink: "given with Done by our team", proofNote: "given with Done by our team", proofCheckKind: "given with Done by our team",
      proofCheckOk: "given with Done by our team", proofCheckFound: "given with Done by our team", proofCheckAt: "given with Done by our team",
      proofById: "given with Done by our team", proofByName: "given with Done by our team", proofAt: "given with Done by our team",
      verifiedById: "given when the proof is verified", verifiedByName: "given when the proof is verified", verifiedAt: "given when the proof is verified",
      removedAt: "set when it is removed",
      contactName: "follows the contact (contactId)", dealTitle: "follows the deal (dealId)",
    },
  },
  search: {
    exclude: {
      recurrenceDaysOfWeek: "days of the week as numbers, read with the schedule",
      proofCheckAt: BOOKED, proofAt: BOOKED, verifiedAt: BOOKED,
      recurrenceRunCount: "the scheduler's own count",
      recurrenceDayOfMonth: "read with the schedule",
      attachedFileIds: "files by #id, read with the letter",
      scheduledCampaignId: "the schedule's own campaign, read with it",
      scheduledSendMode: "read with the schedule", scheduledSendToAll: "read with the schedule",
      scheduledCampaignType: "read with the schedule",
      outcomeStatus: "the growth loop's own note", outcomeAt: BOOKED,
      outreachAt: BOOKED, checkedAt: BOOKED,
      documentId: "read with the kept email",
      rentAmount: "read with the rent link",
    },
  },
  rules: [
    (f, c) => (c.touched("waitsOnKind", "waitsOnId") && (f.waitsOnKind == null) !== (f.waitsOnId == null) ? "what it waits on needs both its kind (rent or repair) and the record's #id." : null),
    (f, c) => (c.touched("recurrenceEnds", "recurrenceEndsAfter") && f.recurrenceEnds === "after" && f.recurrenceEndsAfter == null ? "a schedule that ends after some runs needs how many." : null),
    (f, c) => (c.touched("recurrenceEnds", "recurrenceEndsOn") && f.recurrenceEnds === "on" && f.recurrenceEndsOn == null ? "a schedule that ends on a day needs the day." : null),
  ],
});

/**
 * WHAT HE STATES ON A TASK HE ADDS (the task door's op add, taskOps.ts), declared beside the facts it names: each is taken by
 * its name and schema above. Every other fact of a task is set by the door that owns it (a schedule, an outreach, a proof,
 * a recurrence), never by an add.
 */
export const SAID_ON_A_TASK = ["title", "description", "platform", "priority", "kind", "briefSteps", "briefNeeds", "briefDone", "briefCheck", "dealId", "contactId", "tenancyId", "propertyId", "searchId"] as const;

// ── A task's child rows (step 6, 10-19; migration 0048_task_values): the lists a kept record held in its JSON, each a row ──
// Described (registry.ts DESCRIBED_ENTITIES): written and read by their own doors (outreach.ts, pressRelease.ts,
// sandboxFiles.ts) in the task's transaction, no record kind of the doors.

const PLACE = (column: Col) => fact.integer({ label: "place", column, unit: "count", min: 0, describe: "Its place in the list, 0 first." });

export const OUTREACH_PERSON_STATUSES = ["drafted", "sent", "failed", "dropped", "stopped"] as const;

/** One person an outreach found and writes to (was record.outreach.people). */
export const OUTREACH_PERSON = defineEntity({
  name: "outreach_person",
  label: "person written to",
  owner: "horizontal",
  table: outreachPeople,
  idColumn: outreachPeople.id,
  tenantColumn: outreachPeople.businessId,
  changeKind: "outreach_person_facts",
  labelField: "name", identity: ["name"],
  parent: { fact: "taskId", to: () => TASK as unknown as EntityContract, read: "whole" },
  facts: {
    taskId: fact.ref({ label: "outreach", column: outreachPeople.taskId, to: "task", describe: "The outreach it is on, by its task's #id." }),
    position: PLACE(outreachPeople.position),
    n: fact.integer({ label: "number", column: outreachPeople.n, unit: "count", min: 1, describe: "Their number in the outreach, 1 first." }),
    name: fact.text({ label: "name", column: outreachPeople.name, maxLength: 255, describe: "Their name as found." }),
    firstName: fact.text({ label: "first name", column: outreachPeople.firstName, maxLength: 120, describe: "Their first name, for {first_name}." }),
    title: fact.text({ label: "role", column: outreachPeople.title, maxLength: 255, describe: "Their role at the company." }),
    company: { ...fact.text({ label: "company", column: outreachPeople.company, maxLength: 255, describe: "The company, for {company}." }), ownOf: "its own record's fact (person written to: The company, for {company})" },
    website: fact.text({ label: "website", column: outreachPeople.website, maxLength: 512, describe: "The company's website." }),
    linkedin: fact.text({ label: "LinkedIn", column: outreachPeople.linkedin, maxLength: 512, describe: "Their LinkedIn page." }),
    email: { ...fact.text({ label: "email", column: outreachPeople.email, maxLength: 320, sensitive: true, describe: "Their checked work email." }), ownOf: "its own record's fact (person written to: Their checked work email)" },
    status: fact.enum({ label: "where it stands", column: outreachPeople.status, vocabulary: OUTREACH_PERSON_STATUSES, describe: "drafted, sent, failed, dropped or stopped." }),
    why: fact.words({ label: "why", column: outreachPeople.why, maxLength: WHOLE, notFor: ["status"], describe: "Why it failed, when it did." }),
  },
  create: { required: ["taskId", "position", "n", "name", "firstName", "company", "email", "status"] },
  update: {},
  /** Each person in their place on the outreach: a place written again is written over (outreach.ts writePeople). */
  put: { on: ["taskId", "position"] },
  display: { hide: { position: "its place is the list's order" }, card: ["n", "name", "company", "status"] },
});

/** One outlet a press release would go to (was record.pressRelease.outlets). */
export const PRESS_OUTLET = defineEntity({
  name: "press_outlet",
  label: "outlet",
  owner: "horizontal",
  table: pressOutlets,
  idColumn: pressOutlets.id,
  tenantColumn: pressOutlets.businessId,
  changeKind: "press_outlet_facts",
  labelField: "name", identity: ["name"],
  parent: { fact: "taskId", to: () => TASK as unknown as EntityContract, read: "whole" },
  facts: {
    taskId: fact.ref({ label: "press release", column: pressOutlets.taskId, to: "task", describe: "The press release it is on, by its task's #id." }),
    position: PLACE(pressOutlets.position),
    name: fact.text({ label: "outlet", column: pressOutlets.name, maxLength: 255, describe: "The paper or news site, as named." }),
    email: { ...fact.text({ label: "email", column: pressOutlets.email, maxLength: 320, describe: "Its newsroom email, when named." }), ownOf: "its own record's fact (outlet: Its newsroom email, when named)" },
  },
  create: { required: ["taskId", "position", "name"] },
  update: {},
  display: { hide: { position: "its place is the list's order" }, card: ["name", "email"] },
});

export const SANDBOX_FILE_KINDS = ["upload", "photo"] as const;

/** One of his files already in Claude's code sandbox, by the provider's file id (was record.sandbox). */
export const SANDBOX_FILE = defineEntity({
  name: "sandbox_file",
  label: "file in the sandbox",
  owner: "horizontal",
  table: sandboxFiles,
  idColumn: sandboxFiles.id,
  tenantColumn: sandboxFiles.businessId,
  changeKind: "sandbox_file_facts",
  labelField: "providerFileId", identity: ["providerFileId"],
  parent: { fact: "taskId", to: () => TASK as unknown as EntityContract, read: "whole" },
  facts: {
    taskId: fact.ref({ label: "kept under", column: sandboxFiles.taskId, to: "task", describe: "The sandbox record it is kept under, by its task's #id." }),
    position: PLACE(sandboxFiles.position),
    fileKind: fact.enum({ label: "which of his", column: sandboxFiles.fileKind, vocabulary: SANDBOX_FILE_KINDS, describe: "upload (a file he uploaded) or photo (a picture he sent)." }),
    fileRef: fact.ref({ label: "your file", column: sandboxFiles.fileRef, to: "file", describe: "The upload's or the photo's #id." }),
    providerFileId: fact.text({ label: "sandbox file id", column: sandboxFiles.providerFileId, maxLength: 255, describe: "The provider's id for it (never shown to him)." }),
    expiresAt: fact.datetime({ label: "expires", column: sandboxFiles.expiresAt, describe: "When the provider lets it go." }),
    sentAs: fact.text({ label: "sent as", column: sandboxFiles.sentAs, maxLength: 255, describe: "The name it was sent under, when that is not his own." }),
  },
  create: { required: ["taskId", "position", "fileKind", "fileRef", "providerFileId", "expiresAt"] },
  update: {},
  /** One row per file of his under its sandbox record (sandboxFiles_task_file_uq): sent again, its id and expiry written over; its place stays. */
  put: { on: ["taskId", "fileKind", "fileRef"], never: ["position"] },
  display: { hide: { position: "its place is the list's order", providerFileId: "a provider's id, never his to read" }, card: ["fileKind", "fileRef", "expiresAt"] },
});
