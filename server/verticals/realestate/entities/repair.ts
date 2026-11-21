/**
 * THE REPAIR, ONE CONTRACT (entity contracts, G3.3, 10-17).
 *
 * A repair is a job at a building: where, for whom, how it came in, what is wrong, the trade and how urgent, and then what
 * the manager, the vendor and the building's owner said of it: who has it, the day, the quote and who approved it, the
 * cost and whether it is paid and whose to bear, the invoice and photos, a budget approved with no quote, the day it must
 * be done by, and what the vendor reported on their page. Every one of those is a typed column of `repairs` (rule 14); they
 * lived as one JSON value on the repair's task (`tasks.instructions.repair`) until G3.3, and that JSON is no longer read or
 * written (the copy script moves the old values once: drizzle/pending/g3-3-repairs-copy.ts).
 *
 * The repair's task is its place on his list: its title, its readable log and its status (open, dispatched, done) stay the
 * task's own (G3.5 owns tasks); the store's status door writes that status and logs the change on the repair.
 *
 * Three parties write a repair (the manager in chat, the vendor from their page, the building's owner from theirs): the
 * store's version (`version`) is the guard, so a write made on what was read before another write is refused, never laid
 * over it.
 *
 * Kept by its own doors (keptByDoors: no form takes them, Claude reads them): the vendor page's address, when it was made
 * and for whom, and when each message to the tenant was drafted.
 *
 * Its photos, the files added through the vendor's page, an earlier vendor's files the page hides (REPAIR_FILE) and what the
 * vendor did there (REPAIR_VENDOR_EVENT) are rows of their own (step 6, 10-19; migration 0051), written by repairStore.ts
 * saveRepair in the repair's own write.
 */
import { z } from "zod";
import { businesses, repairFiles, repairs, repairVendorEvents } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { buildingAddressNow, contactNow, tenancyTenantNow } from "../../../entities/follows";
import { entityStore } from "../../../entities/store";
import { PROPERTY } from "./property";
import { OWNER_APPROVALS, QUOTE_OWNER_BY, QUOTE_OWNER_STATUSES, REPAIR_LIMIT_BY, REPAIR_TRADES, REPAIR_URGENCIES, REPAIR_VIAS, VENDOR_EVENT_KINDS } from "./vocabularies";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

const RECORDED = "when it was recorded: the repairs' view asks by day with since";

const LATER = "recorded on the repair after it is logged (its op update or close)";
const AFTER_LOGGED = {
  vendorId: LATER, vendorName: LATER, scheduledFor: LATER,
  quote: LATER, quoteApproved: LATER, quoteAt: LATER, quoteApprovedAt: LATER,
  quoteOwnerId: LATER, quoteOwnerName: LATER, quoteOwnerLimit: LATER, quoteOwnerStatus: LATER, quoteOwnerAt: LATER, quoteOwnerBy: LATER, quoteOwnerNote: LATER,
  cost: LATER, costAt: LATER, paid: LATER, paidOn: LATER, paidAt: LATER, nnn: LATER, invoiceFileId: LATER,
  budget: LATER, budgetAt: LATER, ownerApproval: LATER, ownerApprovalAt: LATER, finishBy: LATER,
} as const;

export const REPAIR = defineEntity({
  name: "repair",
  label: "repair",
  owner: "realestate",
  table: repairs,
  // RC1, the owner 10-23 (widened to repairs): no copies. The building's address, the tenant's name, the vendor's and the building
  // owner's names as their records hold them now, by #id; each as written where none is tied.
  follows: {
    propertyLabel: buildingAddressNow(repairs.propertyId, repairs.businessId, repairs.propertyLabel),
    tenantName: tenancyTenantNow(repairs.tenancyId, repairs.businessId, repairs.tenantName),
    vendorName: contactNow(repairs.vendorContactId, repairs.businessId, "name", repairs.vendorName),
    quoteOwnerName: contactNow(repairs.quoteOwnerContactId, repairs.businessId, "name", repairs.quoteOwnerName),
  },
  idColumn: repairs.id,
  tenantColumn: repairs.businessId,
  changeKind: "repair_facts",
  labelField: "issue", identity: ["issue"],
  version: repairs.version,
  // Kept on file and read by nothing (BUILD-1031 rule 1B): the old JSON lists, moved to repairFiles and repairVendorEvents (migration 0051).
  unread: [repairs.photoFileIds, repairs.vendorEvents, repairs.vendorPageFileIds, repairs.vendorPageHiddenFileIds],
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's repairs are records of their own, each read by its kind" } },
  facts: {
    taskId: fact.ref({ label: "repair", column: repairs.taskId, to: "task", describe: "The repair's #id (the #id of the task that carries it on his list)." }),
    propertyId: fact.ref({ label: "building", column: repairs.propertyId, to: "property", describe: "The building's #id." }),
    propertyLabel: { ...fact.text({ label: "building as it was on file", column: repairs.propertyLabel, maxLength: 512, describe: "The building's address as it was on file when the repair was logged." }), copyOf: "property.address" },
    unit: { ...fact.text({ label: "unit", column: repairs.unit, maxLength: 80, describe: "The suite, unit or part of the building, as said." }), ownOf: "its own record's fact (repair: The suite, unit or part of the building, as said)" },
    tenancyId: fact.ref({ label: "tenant", column: repairs.tenancyId, to: "tenancy", describe: "The tenant's #id (tenancyId), when the repair is a tenant's." }),
    tenantName: { ...fact.text({ label: "tenant's name then", column: repairs.tenantName, maxLength: 255, describe: "The tenant's name as it was on file when the repair was logged." }), copyOf: "tenancy.tenantName" },
    fromPhone: fact.text({ label: "tenant's number", column: repairs.fromPhone, maxLength: 40, describe: "The number that texted it in, or the tenant's number on file when it was logged." }),
    via: fact.enum({ label: "came in", column: repairs.via, vocabulary: REPAIR_VIAS, describe: "How it reached him: call, email, in_person, text (a text to him), voicemail or other, as he said; building (noticed at the building) or turn (found on a unit's turn). tenant_text and repeat_job are the app's own." }),
    reportedWhen: fact.text({ label: "reported", column: repairs.reportedWhen, maxLength: 60, describe: "When it was reported, exactly as he said it (\"this morning\")." }),
    trade: { ...fact.enum({ label: "trade", column: repairs.trade, vocabulary: REPAIR_TRADES, open: "repair_trade", describe: "The trade that fixes it: plumbing, electrical, hvac, locksmith, pest, roofing or handyman. Only when he says or the problem plainly is one." }), ownOf: "its own record's fact (repair: The trade that fixes it: plumbing, electrical, hvac, locksmith, pest, roofing or handyman. Only when he says or the problem plainly is one)" },
    urgency: fact.enum({ label: "urgency", column: repairs.urgency, vocabulary: REPAIR_URGENCIES, describe: "emergency only for danger or damage now (flooding, gas, fire, no heat, water or power, locked out); else routine." }),
    issue: fact.text({ label: "repair", column: repairs.issue, maxLength: 200, describe: "What is wrong, in a few words of his (\"leaking sink\")." }),
    details: fact.words({ label: "as reported", column: repairs.tenantWords, maxLength: WHOLE, notFor: ["quote", "cost", "budget", "scheduledFor", "finishBy", "urgency", "trade"], describe: "The problem as it was told, whole, in plain words; the vendor is shown this. Never a figure, a day, the trade or the urgency." }),
    correctedIssue: fact.text({ label: "corrected to", column: repairs.correctedIssue, maxLength: 200, describe: "What the repair is, as he last corrected it." }),
    vendorId: fact.ref({ label: "vendor", column: repairs.vendorContactId, to: "contact", describe: "Who has it: the vendor's contact #id." }),
    vendorName: fact.text({ label: "vendor's name", column: repairs.vendorName, maxLength: 160, describe: "The vendor's name as it was on file when given the job." }),
    scheduledFor: fact.date({ label: "scheduled for", short: "scheduled", column: repairs.scheduledFor, precision: repairs.scheduledForPrecision, describe: "The day it is scheduled for, YYYY-MM-DD." }),
    quote: fact.number({ label: "quote", column: repairs.quoteAmount, unit: "usd", describe: "The vendor's quote in dollars, a number (1850)." }),
    quoteApproved: fact.boolean({ label: "quote approved", column: repairs.quoteApproved, describe: "Whether the quote has his yes." }),
    quoteAt: fact.datetime({ label: "quote recorded", column: repairs.quoteAt, describe: "When the quote was recorded." }),
    quoteApprovedAt: fact.datetime({ label: "quote approved at", column: repairs.quoteApprovedAt, describe: "When the quote was approved." }),
    quoteOwnerId: fact.ref({ label: "building owner asked", column: repairs.quoteOwnerContactId, to: "contact", describe: "The building's owner whose approval the quote waits for, by contact #id." }),
    quoteOwnerName: fact.text({ label: "building owner's name", column: repairs.quoteOwnerName, maxLength: 160, describe: "That owner's name when the quote was recorded." }),
    quoteOwnerLimit: fact.number({ label: "building owner's limit", column: repairs.quoteOwnerLimit, unit: "usd", min: 0, describe: "That owner's approval limit when the quote was recorded, in dollars." }),
    quoteOwnerStatus: fact.enum({ label: "building owner's answer", column: repairs.quoteOwnerStatus, vocabulary: QUOTE_OWNER_STATUSES, describe: "waiting, approved or declined." }),
    quoteOwnerAt: fact.datetime({ label: "building owner answered", column: repairs.quoteOwnerAt, describe: "When the owner answered." }),
    quoteOwnerBy: fact.enum({ label: "answer came", column: repairs.quoteOwnerBy, vocabulary: QUOTE_OWNER_BY, describe: "page (their own page) or manager (his word)." }),
    quoteOwnerNote: fact.words({ label: "building owner's note", column: repairs.quoteOwnerNote, maxLength: 500, notFor: ["quote", "quoteOwnerStatus"], describe: "The owner's own note with their answer, as they typed it; never a figure." }),
    cost: fact.number({ label: "cost", column: repairs.costAmount, unit: "usd", describe: "What the repair cost in dollars, a number (1380)." }),
    costAt: fact.datetime({ label: "cost recorded", column: repairs.costAt, describe: "When the cost was recorded." }),
    paid: fact.boolean({ label: "paid", column: repairs.costPaid, describe: "true when he says it is paid." }),
    paidOn: { ...fact.date({ label: "paid on", short: "paid", column: repairs.costPaidOn, precision: repairs.costPaidOnPrecision, describe: "The day it was paid, YYYY-MM-DD (\"paid today\" is today's date)." }), ownOf: "its own record's fact (repair: The day it was paid, YYYY-MM-DD (\"paid today\" is today's date))" },
    paidAt: fact.datetime({ label: "recorded paid", column: repairs.costPaidAt, describe: "When it was recorded as paid." }),
    nnn: fact.boolean({ label: "the tenants bear it", column: repairs.costNnn, describe: "true when the tenants bear it (NNN), false when they do not; only when he says." }),
    invoiceFileId: fact.ref({ label: "invoice", column: repairs.invoiceFileId, to: "document", describe: "The file #id of the invoice he sent." }),
    budget: fact.number({ label: "budget", column: repairs.budgetAmount, unit: "usd", describe: "An amount approved with no quote, in dollars, a number (750)." }),
    budgetAt: fact.datetime({ label: "budget recorded", column: repairs.budgetAt, describe: "When the budget was recorded." }),
    ownerApproval: fact.enum({ label: "building owner's answer on the repair", column: repairs.ownerApproval, vocabulary: OWNER_APPROVALS, describe: "approved or declined, when the owner answered with no quote waiting on them." }),
    ownerApprovalAt: fact.datetime({ label: "building owner answered on", column: repairs.ownerApprovalAt, describe: "When that answer was recorded." }),
    finishBy: fact.date({ label: "to be finished by", short: "by", column: repairs.finishBy, precision: repairs.finishByPrecision, describe: "The day it must be done by, YYYY-MM-DD." }),
    // THE VENDOR'S PAGE AND WHAT THE TENANT WAS TOLD (repairStore.ts saveRepair, vendorJob.ts): kept by the repair's own doors.
    vendorSlug: fact.text({ label: "vendor's page", column: repairs.vendorSlug, maxLength: 80, describe: "The vendor page's private address for this job (/j/<slug>); a new vendor gets a new one. Kept by the record." }),
    vendorPageAt: fact.datetime({ label: "vendor's page made", column: repairs.vendorPageAt, describe: "When the vendor's page was made." }),
    vendorPageForId: fact.ref({ label: "vendor's page is for", column: repairs.vendorPageForId, to: "contact", describe: "The vendor the page was made for, by contact #id." }),
    toldReceivedAt: fact.datetime({ label: "tenant told received", column: repairs.toldReceivedAt, describe: "When the message telling the tenant it was received was drafted (held)." }),
    toldScheduledAt: fact.datetime({ label: "tenant told scheduled", column: repairs.toldScheduledAt, describe: "When the message telling the tenant it is scheduled was drafted (held)." }),
    toldScheduledFor: fact.date({ label: "tenant told the day", column: repairs.toldScheduledFor, precision: repairs.toldScheduledForPrecision, describe: "The day that message told the tenant, YYYY-MM-DD." }),
    toldDoneAt: fact.datetime({ label: "tenant told done", column: repairs.toldDoneAt, describe: "When the message telling the tenant it is done was drafted (held)." }),
  },
  keptByDoors: Object.fromEntries(["vendorSlug", "vendorPageAt", "vendorPageForId", "toldReceivedAt", "toldScheduledAt", "toldScheduledFor", "toldDoneAt"].map((k) => [k, "kept by the repair's own doors (repairStore.ts, vendorJob.ts), never passed"])),
  // Our own keys and ids, never on his screen (rule 9): Claude still reads them.
  display: { hide: { vendorSlug: "the vendor page's private address, ours", vendorPageForId: "the vendor the page was made for, by #id; the vendor is said by name" } },
  create: {
    // How it came in and how urgent are kept when said, never asked first (D8, the owner's yes 10-21: "Wexford says the roof over
    // 210 is leaking, log it" was not logged until both were given). Not said: none on file, said so.
    required: ["taskId", "propertyLabel", "issue"],
    forbidden: {
      correctedIssue: "a correction is made after the repair is logged (op update, issue)",
      // WHAT HAPPENS TO A REPAIR AFTER IT IS LOGGED (rule 1, 10-20: the contract says it, no op keeps a list): recorded on the
      // repair by its op update or close, each by its own rules (a vendor matched, a quote judged by the limits, his yes).
      ...AFTER_LOGGED,
    },
  },
  update: {
    forbidden: {
      taskId: "a repair stays on its own task",
      propertyId: "a repair at another building is another repair",
      propertyLabel: "the building's address as it was when the repair was logged",
      tenantName: "the tenant's name follows the tenant (tenancyId)",
      fromPhone: "the number it was texted from, or the tenant's on file; a new number goes on the tenant's contact",
      details: "the repair as it was told is kept as it came; a correction is the issue",
      correctedIssue: "written with the issue he corrects",
      vendorName: "follows the vendor (vendorId)",
      quoteApproved: "his yes on the quote is approveQuote",
      quoteAt: "written with the quote",
      quoteApprovedAt: "written with his yes",
      quoteOwnerId: "the building owner asked is the building's owner when the quote is recorded",
      quoteOwnerName: "written with the building owner asked",
      quoteOwnerLimit: "written with the building owner asked",
      quoteOwnerStatus: "the owner's answer comes from their page or ownerApproved",
      quoteOwnerAt: "written with the owner's answer",
      quoteOwnerBy: "written with the owner's answer",
      quoteOwnerNote: "the owner's own note comes from their page",
      costAt: "written with the cost",
      paidAt: "written with paid",
      budgetAt: "written with the budget",
      ownerApproval: "the owner's answer on the repair is ownerApproved",
      ownerApprovalAt: "written with the owner's answer",
    },
  },
  search: {
    exclude: {
      invoiceFileId: "a file's #id, not a value",
      quoteAt: RECORDED, quoteApprovedAt: RECORDED, quoteOwnerAt: RECORDED, costAt: RECORDED, paidAt: RECORDED, budgetAt: RECORDED, ownerApprovalAt: RECORDED,
      quoteOwnerLimit: "the owner's limit as it stood, kept beside the quote; the quote is the figure searched",
    },
  },
  rules: [
    (f, c) => (c.touched("paidOn") && f.paidOn != null && f.paid !== true ? "a day it was paid needs it said as paid." : null),
  ],
});

/** A file's place on a repair: a photo, added through the vendor's page, or an earlier vendor's that the page hides. */
export const REPAIR_FILE_ROLES = ["photo", "vendor_page", "vendor_page_hidden"] as const;

/** A REPAIR'S FILE (step 6, 10-19): one of the business's files on the repair, by its role and place. Was a JSON list on repairs. */
export const REPAIR_FILE = defineEntity({
  name: "repairFile",
  label: "repair's file", plural: "repair's files",
  owner: "realestate",
  table: repairFiles,
  idColumn: repairFiles.id,
  tenantColumn: repairFiles.businessId,
  changeKind: "repair_file",
  labelField: "role", identity: [],
  parent: { fact: "repairId", to: () => REPAIR as unknown as EntityContract, read: "whole" },
  facts: {
    repairId: fact.ref({ label: "repair", column: repairFiles.repairId, to: "repair", describe: "The repair's row #id." }),
    role: fact.enum({ label: "file is", column: repairFiles.role, vocabulary: REPAIR_FILE_ROLES, describe: "photo, vendor_page (added through the vendor's page) or vendor_page_hidden (an earlier vendor's, not shown)." }),
    position: fact.integer({ label: "place", column: repairFiles.position, unit: "count", min: 0, describe: "Its place in the repair's list of that role, from 0." }),
    fileId: fact.ref({ label: "file", column: repairFiles.fileId, to: "document", describe: "The file's #id." }),
    removedAt: fact.datetime({ label: "taken off", column: repairFiles.removedAt, describe: "When a later write no longer listed it (kept, never deleted)." }),
  },
  create: { required: ["repairId", "role", "position", "fileId"], forbidden: { removedAt: "a file is taken off after it is kept" } },
  update: { forbidden: { repairId: "a file stays on its repair", role: "a file keeps its role", position: "a file keeps its place" } },
  search: { exclude: { fileId: "a file's #id, not a value", removedAt: "when it was taken off; a repair never shows it" } },
});

/** The repair's files' one write path (repairStore.ts writeLists): checked by the contract, each change on the record of changes. */
export const REPAIR_FILE_STORE = entityStore(REPAIR_FILE as unknown as EntityContract);

/** WHAT THE VENDOR DID ON THEIR PAGE (step 6, 10-19): one row each, oldest first. Was the JSON list repairs.vendorEvents. */
export const REPAIR_VENDOR_EVENT = defineEntity({
  name: "repairVendorEvent",
  label: "what the vendor did", plural: "what the vendor did",
  owner: "realestate",
  table: repairVendorEvents,
  idColumn: repairVendorEvents.id,
  tenantColumn: repairVendorEvents.businessId,
  changeKind: "repair_vendor_event",
  labelField: "what", identity: [],
  parent: { fact: "repairId", to: () => REPAIR as unknown as EntityContract, read: "whole" },
  facts: {
    repairId: fact.ref({ label: "repair", column: repairVendorEvents.repairId, to: "repair", describe: "The repair's row #id." }),
    position: fact.integer({ label: "place", column: repairVendorEvents.position, unit: "count", min: 0, describe: "Its place, oldest first, from 0." }),
    at: fact.datetime({ label: "when", column: repairVendorEvents.at, describe: "When the vendor did it." }),
    what: fact.enum({ label: "what", column: repairVendorEvents.what, vocabulary: VENDOR_EVENT_KINDS, describe: "on_my_way, done, note, photo or invoice." }),
    note: fact.words({ label: "the vendor's note", column: repairVendorEvents.note, maxLength: WHOLE, notFor: [], describe: "The vendor's own note, as they typed it." }),
    removedAt: fact.datetime({ label: "taken off", column: repairVendorEvents.removedAt, describe: "When a later write no longer listed it (kept, never deleted)." }),
  },
  create: { required: ["repairId", "position", "at", "what"], forbidden: { removedAt: "an event is taken off after it is kept" } },
  update: { forbidden: { repairId: "an event stays on its repair", position: "an event keeps its place" } },
  search: { exclude: { removedAt: "when it was taken off; a repair never shows it" } },
});

/** The vendor's events' one write path (repairStore.ts writeLists). */
export const REPAIR_VENDOR_EVENT_STORE = entityStore(REPAIR_VENDOR_EVENT as unknown as EntityContract);

/**
 * THE ACCOUNT'S OWN REPAIR APPROVAL LIMIT (repairLimit.ts): a quote over it waits for his yes. Kept on the business's own
 * row, typed, with when and how it was last set; written by this store only, each change on the record of changes.
 */
export const REPAIR_LIMIT = defineEntity({
  name: "repairLimit",
  label: "repair approval limit",
  owner: "realestate",
  table: businesses,
  idColumn: businesses.id,
  tenantColumn: businesses.id,
  changeKind: "repair_limit",
  labelField: "name", identity: [],
  facts: {
    limit: fact.number({ label: "repair approval limit", column: businesses.repairApprovalOver, unit: "usd", min: 0, describe: "His own limit in dollars, a number: a quote over it waits for his yes (0: every quote waits)." }),
    limitChangedAt: fact.datetime({ label: "limit changed", column: businesses.repairApprovalChangedAt, describe: "When the limit was last changed." }),
    limitBy: fact.enum({ label: "limit set", column: businesses.repairApprovalBy, vocabulary: REPAIR_LIMIT_BY, describe: "said (in chat) or settings." }),
  },
  create: { required: [], forbidden: { limit: "an account is never made here", limitChangedAt: "an account is never made here", limitBy: "an account is never made here" } },
  update: {},
  search: { exclude: { limit: "one account's own figure", limitChangedAt: "one account's own day", limitBy: "one account's own" } },
});
