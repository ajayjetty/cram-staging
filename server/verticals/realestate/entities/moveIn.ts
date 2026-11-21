/**
 * THE MOVE-IN AND THE UNIT TURN, ONE CONTRACT (G3.5 R4, 10-17).
 *
 * A move-in is a tenant coming into a unit with the lease he said is signed: who, where, the day, and a checklist for that
 * kind of building. A unit turn is the same record with `turn` true: the unit between one tenant and the next, its day the
 * day it must be ready; a turn that is a MOVE-OUT also names who is leaving, the day the notice came, the day they are out,
 * and the deposit accounting as he said it (held, kept and why, the day it goes back by, what has gone back). Every one of
 * those is a typed column (rule 14); they lived as one JSON value on the task (`tasks.record` -> "moveIn") until G3.5, and
 * that JSON is no longer read or written (the copy script moves the old values once: drizzle/pending/g3-5-moveIn-copy.ts).
 *
 * The checklist's items and the deposit's deductions are lists of their own (moveInItems, moveInDeductions), each row a
 * child of the record; one taken off is marked `removedAt`, never deleted (rule 5).
 *
 * The record's task is its place on his list: its title and its status (open, done) stay the task's (G3.5 owns tasks).
 * The record's version is the guard: two writes close together (the web and the phone, the chat and a press on Today) were
 * losing one of them, so a write made on what was read before another write is refused, never laid over it.
 */
import { moveInDeductions, moveInItems, moveInRecords } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { PROPERTY } from "./property";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const MOVE_IN = defineEntity({
  name: "moveIn",
  label: "move-in",
  owner: "realestate",
  table: moveInRecords,
  idColumn: moveInRecords.id,
  tenantColumn: moveInRecords.businessId,
  changeKind: "move_in_facts",
  labelField: "propertyLabel", identity: ["propertyLabel"],
  version: moveInRecords.version,
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's move-ins are records of their own, each read by its kind" } },
  facts: {
    taskId: fact.ref({ label: "move-in", column: moveInRecords.taskId, to: "task", describe: "The move-in's #id (the #id of the task that carries it on his list)." }),
    turn: fact.boolean({ label: "unit turn", column: moveInRecords.turn, describe: "true for a unit turn (the unit between one tenant and the next, or a move-out); false for a move-in." }),
    tenant: fact.text({ label: "tenant", column: moveInRecords.tenant, maxLength: 255, describe: "Who is moving in, or on a turn who is leaving, by the name on file." }),
    tenancyId: fact.ref({ label: "tenant's lease", column: moveInRecords.tenancyId, to: "tenancy", describe: "The tenant's #id (tenancyId): on a move-out, whose lease is ending." }),
    propertyId: fact.ref({ label: "building", column: moveInRecords.propertyId, to: "property", describe: "The building's #id." }),
    propertyLabel: { ...fact.text({ label: "building as it was on file", column: moveInRecords.propertyLabel, maxLength: 512, describe: "The building's address as it was on file when the checklist was opened." }), copyOf: "property.address" },
    unit: { ...fact.text({ label: "unit", column: moveInRecords.unit, maxLength: 80, describe: "The suite or unit, as said." }), ownOf: "its own record's fact (move-in: The suite or unit, as said)" },
    moveInOn: fact.date({ label: "move-in day", short: "moving in", column: moveInRecords.moveInOn, precision: moveInRecords.moveInOnPrecision, describe: "The move-in day, or on a turn the day the unit must be ready by, YYYY-MM-DD." }),
    noticeOn: { ...fact.date({ label: "notice day", short: "notice", column: moveInRecords.noticeOn, precision: moveInRecords.noticeOnPrecision, describe: "On a move-out: the day the notice came, YYYY-MM-DD." }), ownOf: "its own record's fact (move-in: On a move-out: the day the notice came, YYYY-MM-DD)" },
    moveOutOn: { ...fact.date({ label: "move-out day", short: "out", column: moveInRecords.moveOutOn, precision: moveInRecords.moveOutOnPrecision, describe: "On a move-out: the day they are out, YYYY-MM-DD." }), ownOf: "its own record's fact (move-in: On a move-out: the day they are out, YYYY-MM-DD)" },
    depositHeld: fact.number({ label: "deposit held", column: moveInRecords.depositHeld, unit: "usd", describe: "The deposit held, in dollars, a number (4500)." }),
    depositNone: fact.boolean({ label: "no deposit", column: moveInRecords.depositNone, describe: "true when he said there was no deposit." }),
    depositReturnBy: fact.date({ label: "deposit due back by", short: "due back", column: moveInRecords.depositReturnBy, precision: moveInRecords.depositReturnByPrecision, describe: "The day the deposit must go back by, YYYY-MM-DD, as he gave it (never worked out)." }),
    depositReturned: fact.number({ label: "deposit returned", column: moveInRecords.depositReturned, unit: "usd", min: 0, describe: "What has gone back of the deposit so far, in dollars, a number." }),
    depositReturnByBefore: fact.date({ label: "return-by day set aside", column: moveInRecords.depositReturnByBefore, precision: moveInRecords.depositReturnByBeforePrecision, describe: "The return-by day on file when he said there was no deposit: kept, no longer in force, YYYY-MM-DD." }),
    fellThroughOn: { ...fact.date({ label: "lease fell through", column: moveInRecords.fellThroughOn, precision: moveInRecords.fellThroughOnPrecision, describe: "The day this move-in was closed because the lease fell through before it started, YYYY-MM-DD." }), ownOf: "its own record's fact (move-in: The day this move-in was closed because the lease fell through before it started, YYYY-MM-DD)" },
    nextForTenancyId: fact.ref({ label: "next tenant", column: moveInRecords.nextForTenancyId, to: "tenancy", describe: "On a turn: the #id of the lease its next tenant confirmed was ticked for." }),
    nextForTenant: fact.text({ label: "next tenant's name then", column: moveInRecords.nextForTenant, maxLength: 255, describe: "That next tenant's name when it was ticked." }),
  },
  create: {
    required: ["taskId", "turn", "propertyId", "propertyLabel"],
    forbidden: {
      fellThroughOn: "a move-in is closed as fallen through after it is opened (the tenancy's op fell_through)",
      depositReturnByBefore: "set aside only when he says there was no deposit, on a turn already open",
      nextForTenancyId: "ticked on a turn already open (op update, nextTenant)",
      nextForTenant: "written with the next tenant's lease",
    },
  },
  update: {
    forbidden: {
      taskId: "a move-in stays on its own task",
      turn: "a move-in and a unit turn are different records",
      propertyId: "a checklist at another building is another checklist",
      propertyLabel: "the building's address as it was when the checklist was opened",
      depositReturnByBefore: "set aside by the deposit's own door when he says there was no deposit",
      fellThroughOn: "written when the lease falls through (the tenancy's op fell_through)",
      nextForTenancyId: "written when the next tenant is confirmed (op update, nextTenant)",
      nextForTenant: "written with the next tenant's lease",
    },
  },
  search: {
    exclude: {
      taskId: "the task that carries it on his list; the move-in is found by its own #id",
      depositReturnByBefore: "a day no longer in force, kept beside the deposit",
      nextForTenant: "a name as it was then; the next tenant's lease is searched by its #id",
      propertyLabel: "the address as it was then; the building is searched by its #id",
    },
  },
  rules: [
    (f, c) => (c.touched("depositHeld", "depositNone") && f.depositNone === true && f.depositHeld != null ? "a deposit held and no deposit cannot both be on file." : null),
  ],
});

const PARENT = { fact: "moveInId", to: () => MOVE_IN as unknown as EntityContract, read: "whole" as const };

/** ONE ITEM OF THE CHECKLIST (moveInItems): its name as the checklist shows it, done or not, the day, his note, the repair it became. */
export const MOVE_IN_ITEM = defineEntity({
  name: "moveInItem", label: "checklist item", owner: "realestate",
  table: moveInItems, idColumn: moveInItems.id, tenantColumn: moveInItems.businessId,
  changeKind: "move_in_item", labelField: "name", identity: ["name"], parent: PARENT,
  facts: {
    moveInId: fact.ref({ label: "move-in", column: moveInItems.moveInId, to: "moveIn", describe: "The move-in's record #id." }),
    position: fact.integer({ label: "place on the list", column: moveInItems.position, unit: "count", min: 0, describe: "Its place on the checklist, from 0." }),
    name: fact.text({ label: "item", column: moveInItems.name, maxLength: 120, describe: "The item, as the checklist shows it or in his words (\"parking pass issued\")." }),
    done: fact.boolean({ label: "done", column: moveInItems.done, describe: "true once it is done." }),
    doneOn: fact.date({ label: "done on", short: "done", column: moveInItems.doneOn, precision: moveInItems.doneOnPrecision, describe: "The day it was marked done, YYYY-MM-DD." }),
    note: fact.words({ label: "note", column: moveInItems.note, maxLength: WHOLE, notFor: ["done", "doneOn", "repairId"], describe: "His note on the item, in his words (\"scuffed walls in the hall\")." }),
    repairId: fact.ref({ label: "repair", column: moveInItems.repairId, to: "task", describe: "On a unit turn: the repair this item became, by its #id." }),
    removedAt: fact.datetime({ label: "taken off the list", column: moveInItems.removedAt, describe: "When it was dropped from the checklist (kept, never deleted)." }),
  },
  create: { required: ["moveInId", "position", "name", "done"], forbidden: { removedAt: "an item is dropped after it is on the list" } },
  update: { forbidden: { moveInId: "an item stays on its own checklist", name: "an item renamed is another item: drop it and add the new one" } },
  search: { exclude: { position: "its place on its list, not a value", removedAt: "a dropped item is on no list" } },
});

/** ONE DEDUCTION FROM A TURN'S DEPOSIT (moveInDeductions): the dollars kept and why, as he said them. */
export const MOVE_IN_DEDUCTION = defineEntity({
  name: "moveInDeduction", label: "deposit deduction", owner: "realestate",
  table: moveInDeductions, idColumn: moveInDeductions.id, tenantColumn: moveInDeductions.businessId,
  changeKind: "move_in_deduction", labelField: "why", identity: ["why"], parent: PARENT,
  facts: {
    moveInId: fact.ref({ label: "move-in", column: moveInDeductions.moveInId, to: "moveIn", describe: "The turn's record #id." }),
    position: fact.integer({ label: "place on the list", column: moveInDeductions.position, unit: "count", min: 0, describe: "Its place among the deductions, from 0." }),
    amount: fact.number({ label: "kept", column: moveInDeductions.amount, unit: "usd", min: 0, describe: "The dollars kept from the deposit, a number (400)." }),
    why: fact.text({ label: "kept for", column: moveInDeductions.why, maxLength: 120, describe: "What it is kept for, in his words (\"paint\")." }),
    removedAt: fact.datetime({ label: "no longer kept", column: moveInDeductions.removedAt, describe: "When he took it off the deposit (kept, never deleted)." }),
  },
  create: { required: ["moveInId", "position", "amount", "why"], forbidden: { removedAt: "a deduction is taken off after it is on the deposit" } },
  update: { forbidden: { moveInId: "a deduction stays on its own deposit", why: "a deduction for another reason is another deduction" } },
  search: { exclude: { position: "its place on its list, not a value", removedAt: "a deduction taken off is on no deposit" } },
});
