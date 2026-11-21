/**
 * A LISTING'S LIST OF WHAT TO COLLECT FROM THE OWNER, ONE CONTRACT, AND ITS ITEMS, ANOTHER (G3.5 R5, 10-17).
 *
 * The list (intakeRecords): the deal it is for, the building, the name every sentence calls it by, whether the listing is
 * a sale, and, when a signing on the listing closed it, which deal, the day and how the space went. Its items
 * (intakeItems), each its own row with the list as its parent: the name as the list shows it, its place, whether it is in,
 * the day it came in, the file that answered it and his note. An item dropped from the list is marked (removedAt), never
 * deleted (rule 5). Until G3.5 both lived as one JSON value on the list's task (`tasks.record.intake`); that JSON is no
 * longer read or written (the copy moves the old values once: drizzle/pending/g3-5-intake-copy.ts).
 *
 * The list's task is its place on his list (Today): its title and its status stay the task's own, and the task is done
 * while every item is in or a signing closed it (listingIntake.ts writes that through the task's doors).
 *
 * The list's version (`version`) guards the list and its items as one: a write made on what was read before another write
 * is refused, never laid over it.
 */
import { intakeItems, intakeRecords } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { PROPERTY } from "./property";

/** How the space went when a signing closed the list. */
export const INTAKE_CLOSED_HOW = ["leased", "sold"] as const;

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const INTAKE = defineEntity({
  name: "intake",
  label: "listing's list of what to collect", plural: "listings' lists of what to collect",
  owner: "realestate",
  table: intakeRecords,
  idColumn: intakeRecords.id,
  tenantColumn: intakeRecords.businessId,
  changeKind: "intake_facts",
  labelField: "label", identity: ["label"],
  version: intakeRecords.version,
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's intakes are records of their own, each read by its kind" } },
  facts: {
    taskId: fact.ref({ label: "list", column: intakeRecords.taskId, to: "task", describe: "The list's #id (the #id of the task that carries it on his list)." }),
    dealId: fact.ref({ label: "listing", column: intakeRecords.dealId, to: "deal", describe: "The listing deal's #id." }),
    propertyId: fact.ref({ label: "building", column: intakeRecords.propertyId, to: "property", describe: "The building's #id, when the listing has one." }),
    label: fact.text({ label: "listing's list", column: intakeRecords.label, maxLength: 512, describe: "The building's address with the listing's own suite, as every sentence about the list names it." }),
    sale: fact.boolean({ label: "a sale", column: intakeRecords.sale, describe: "true for a listing for sale, false for one for lease." }),
    closedByDealId: fact.ref({ label: "closed by the signing of", column: intakeRecords.closedByDealId, to: "deal", describe: "The deal on the listing whose signing closed the list, by #id." }),
    closedOn: fact.date({ label: "closed on", short: "closed", column: intakeRecords.closedOn, precision: intakeRecords.closedOnPrecision, describe: "The day that signing closed it, YYYY-MM-DD." }),
    closedHow: { ...fact.enum({ label: "the space went", column: intakeRecords.closedHow, vocabulary: INTAKE_CLOSED_HOW, describe: "leased or sold." }), ownOf: "its own record's fact (listing's list of what to collect: leased or sold)" },
  },
  create: {
    required: ["taskId", "dealId", "label", "sale"],
    forbidden: {
      closedByDealId: "a list is closed by a signing after it is opened",
      closedOn: "written with the signing that closed it",
      closedHow: "written with the signing that closed it",
    },
  },
  update: {
    forbidden: {
      taskId: "a list stays on its own task",
      dealId: "another listing's list is another list",
      propertyId: "the building is the listing's when the list was opened",
      label: "the list's name is set when it is opened",
      sale: "follows the listing's kind when the list was opened",
    },
  },
  search: { exclude: {} },
  rules: [
    (f, c) => (c.touched("closedByDealId", "closedOn", "closedHow") && [f.closedByDealId, f.closedOn, f.closedHow].some((v) => v == null) && [f.closedByDealId, f.closedOn, f.closedHow].some((v) => v != null)
      ? "a list closed by a signing needs the deal signed, the day and how the space went." : null),
  ],
});

export const INTAKE_ITEM = defineEntity({
  name: "intakeItem",
  label: "item on a listing's list", plural: "items on a listing's list",
  owner: "realestate",
  table: intakeItems,
  idColumn: intakeItems.id,
  tenantColumn: intakeItems.businessId,
  changeKind: "intake_item",
  labelField: "name", identity: ["name"],
  parent: { fact: "intakeId", to: () => INTAKE as unknown as EntityContract, read: "whole" },
  facts: {
    intakeId: fact.ref({ label: "list", column: intakeItems.intakeId, to: "intake", describe: "The list it is on, by #id." }),
    position: fact.integer({ label: "place on the list", column: intakeItems.position, unit: "count", min: 0, describe: "Its place on the list, from 0." }),
    name: fact.text({ label: "item", column: intakeItems.name, maxLength: WHOLE, describe: "The item as the list shows it (\"rent roll\")." }),
    have: fact.boolean({ label: "in", column: intakeItems.have, describe: "true once it is in from the owner." }),
    haveOn: fact.date({ label: "came in", short: "in", column: intakeItems.haveOn, precision: intakeItems.haveOnPrecision, describe: "The day it came in, YYYY-MM-DD." }),
    documentId: fact.ref({ label: "file", column: intakeItems.documentId, to: "document", describe: "The file that answered it, by #id." }),
    fileName: { ...fact.text({ label: "file name", column: intakeItems.fileName, maxLength: WHOLE, describe: "That file's name as it was filed." }), ownOf: "its own record's fact (item on a listing's list: That file's name as it was filed)" },
    note: fact.words({ label: "note", column: intakeItems.note, maxLength: WHOLE, notFor: ["haveOn", "documentId"], describe: "His note on it, in his words; never a day or a file." }),
    removedAt: fact.datetime({ label: "dropped", column: intakeItems.removedAt, describe: "When it was dropped from the list (kept, never deleted)." }),
  },
  create: {
    required: ["intakeId", "position", "name"],
    forbidden: { removedAt: "an item is dropped after it is on the list" },
  },
  update: {
    forbidden: {
      intakeId: "an item stays on its own list",
      name: "an item by another name is another item",
    },
  },
  search: {
    exclude: {
      position: "its place on the list, not a value",
      documentId: "a file's #id, not a value",
      removedAt: "a dropped item is on no list",
    },
  },
});
