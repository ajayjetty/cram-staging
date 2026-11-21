/**
 * A JOB THAT COMES ROUND ON A SCHEDULE, ONE CONTRACT (G3.5 R5, 10-17; its operations: entities/repairOps.ts).
 *
 * The job in his words, the building (and its address as it was on file), the trade from the repair's own list, how often
 * (a whole number of days, or of calendar months on an anchor day of the month) and the next day it opens as a repair.
 * Its task is its place on his list: closing that task ends the job. Until G3.5 it lived as JSON on the task
 * (`tasks.record.repeat`); that JSON is no longer read or written (drizzle/pending/g3-5-repeat-job-copy.ts copies it once).
 *
 * The version is the hourly tick's claim: the next day is moved on only on the version read, so two ticks at once open one
 * repair, never two.
 *
 * UNITS: "days" and "months" are not in the facts' unit list yet (server/entities/facts.ts UNITS); each count says its unit in
 * its label and line until they are.
 */
import { repeatJobRecords } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { PROPERTY } from "./property";
import { REPAIR_TRADES } from "./vocabularies";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const REPEAT_JOB = defineEntity({
  name: "repeatJob",
  label: "repeat job",
  owner: "realestate",
  table: repeatJobRecords,
  idColumn: repeatJobRecords.id,
  tenantColumn: repeatJobRecords.businessId,
  changeKind: "repeat_job",
  labelField: "what", identity: ["what"],
  version: repeatJobRecords.version,
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's repeat jobs are records of their own, each read by its kind" } },
  facts: {
    taskId: fact.ref({ label: "repeat job", column: repeatJobRecords.taskId, to: "task", describe: "The repeat job's #id (the #id of the task that carries it on his list)." }),
    what: fact.text({ label: "job", column: repeatJobRecords.what, maxLength: WHOLE, describe: "The job, in his words (\"change the filters\")." }),
    propertyId: fact.ref({ label: "building", column: repeatJobRecords.propertyId, to: "property", describe: "The building's #id." }),
    propertyLabel: { ...fact.text({ label: "building as it was on file", column: repeatJobRecords.propertyLabel, maxLength: 512, describe: "The building's address as it was on file when the job was set up." }), copyOf: "property.address" },
    trade: { ...fact.enum({ label: "trade", column: repeatJobRecords.trade, vocabulary: REPAIR_TRADES, open: "repair_trade", describe: "The trade that does it: plumbing, electrical, hvac, locksmith, pest, roofing or handyman. Only when he says or the job plainly is one." }), ownOf: "its own record's fact (repeat job: The trade that does it: plumbing, electrical, hvac, locksmith, pest, roofing or handyman. Only when he says or the job plainly is one)" },
    everyDays: { ...fact.integer({ label: "every (days)", column: repeatJobRecords.everyDays, unit: "count", min: 1, describe: "How often, a whole number of days (90). With months, months x 30." }), ownOf: "its own record's fact (repeat job: How often, a whole number of days (90). With months, months x 30)" },
    everyMonths: fact.integer({ label: "every (months)", column: repeatJobRecords.everyMonths, unit: "count", min: 1, describe: "How often in calendar months, a whole number (3 for every 3 months), when he says months." }),
    anchorDay: fact.integer({ label: "day of the month", column: repeatJobRecords.anchorDay, unit: "day_of_month", min: 1, max: 31, describe: "The day of the month a job in months falls on; a month without it takes its last day." }),
    nextOn: fact.date({ label: "next", short: "next", column: repeatJobRecords.nextOn, precision: repeatJobRecords.nextOnPrecision, describe: "The next day it opens as a repair, YYYY-MM-DD." }),
  },
  create: { required: ["taskId", "what", "propertyId", "propertyLabel", "everyDays", "nextOn"] },
  update: {
    forbidden: {
      taskId: "a repeat job stays on its own task",
      propertyId: "a job at another building is another job",
      propertyLabel: "the building's address as it was when the job was set up",
    },
  },
  search: { exclude: { anchorDay: "read with how often, never searched alone" } },
  rules: [
    (f, c) => (c.touched("everyMonths", "anchorDay") && (f.everyMonths == null) !== (f.anchorDay == null) ? "a job in months needs both how many months and the day of the month." : null),
  ],
});
