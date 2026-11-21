/**
 * THE CLOSING, ONE CONTRACT PER TABLE (G3.5 R3, 10-17): a closing (closingRecords), its steps (closingSteps) and the files
 * filed against a step (closingStepFiles). Every fact a closing held as JSON on its task (`tasks.record` -> "closing") is a
 * typed column here (rule 14); that JSON is no longer read or written (drizzle/pending/g3-5-closing-copy.ts moves the old
 * values once).
 *
 * The closing's task is its place on his list: its title ("Closing: <deal>"), its readable summary and its status (open,
 * done) stay the task's own, written by the task's doors in the same transaction as the closing (closingStore.ts).
 *
 * Steps are never deleted (rule 5): a step he drops is marked `removedAt` and every reader skips it; a step done is its
 * typed `done` and `doneOn`. The closing's version is the guard: two updates close together, the later is refused and
 * read again, never laid over the first.
 */
import { closingRecords, closingSteps, closingStepFiles } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { contactNow, dealTitleNow } from "../../../entities/follows";

/** A closing is of a lease or of a sale: the steps it starts from follow it. */
export const CLOSING_KINDS = ["lease", "sale"] as const;
export type ClosingKind = (typeof CLOSING_KINDS)[number];
/** Who a step can wait on. A fixed list, so "who am I waiting on" groups by it. */
export const WAITS_ON = ["client", "other broker", "landlord", "tenant", "buyer", "seller", "attorney", "lender", "title or escrow", "city", "vendor", "me"] as const;
export type WaitsOn = (typeof WAITS_ON)[number];

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const REMOVED = "when it was taken off; a list never shows it";

export const CLOSING = defineEntity({
  name: "closing",
  label: "closing",
  owner: "realestate",
  table: closingRecords,
  // RC1, the owner 10-23: no copies. The deal's title as the deal holds it now, by its #id.
  follows: { dealTitle: dealTitleNow(closingRecords.dealId, closingRecords.businessId, closingRecords.dealTitle) },
  idColumn: closingRecords.id,
  tenantColumn: closingRecords.businessId,
  changeKind: "closing_facts",
  labelField: "dealTitle", identity: ["dealTitle"],
  version: closingRecords.version,
  facts: {
    taskId: fact.ref({ label: "closing", column: closingRecords.taskId, to: "task", describe: "The closing's #id (the #id of the task that carries it on his list)." }),
    dealId: fact.ref({ label: "deal", column: closingRecords.dealId, to: "deal", describe: "The deal it closes, by #id." }),
    dealTitle: { ...fact.text({ label: "deal (title then)", column: closingRecords.dealTitle, maxLength: 512, describe: "The deal's title as it was last written on the closing." }), copyOf: "deal.title" },
    kind: fact.enum({ label: "closing of", column: closingRecords.kind, vocabulary: CLOSING_KINDS, describe: "lease or sale: the steps it starts from." }),
    endedOn: fact.date({ label: "ended", short: "ended", column: closingRecords.endedOn, precision: closingRecords.endedOnPrecision, describe: "The day he ended it with steps still to do, YYYY-MM-DD." }),
    endedWhy: fact.words({ label: "ended because", column: closingRecords.endedWhy, maxLength: WHOLE, notFor: ["endedOn"], describe: "Why he ended it, in his words; never the day." }),
  },
  create: {
    required: ["taskId", "dealId", "dealTitle", "kind"],
    forbidden: { endedOn: "a closing is ended after it opens (op update, end)", endedWhy: "said when it is ended" },
  },
  update: {
    forbidden: {
      taskId: "a closing stays on its own task",
      dealId: "a closing moves to another deal only when two deals are merged",
      dealTitle: "follows the deal's name",
      kind: "a lease closing is never a sale closing",
    },
  },
});

const PARENT = { fact: "closingId", to: () => CLOSING as unknown as EntityContract, read: "whole" as const };

export const CLOSING_STEP = defineEntity({
  name: "closingStep",
  label: "closing step",
  owner: "realestate",
  table: closingSteps,
  // RC1, the owner 10-23: no copies. Who it waits on, named as their contact holds the name now, by its #id.
  follows: { who: contactNow(closingSteps.whoContactId, closingSteps.businessId, "name", closingSteps.who) },
  idColumn: closingSteps.id,
  tenantColumn: closingSteps.businessId,
  changeKind: "closing_step",
  labelField: "name", identity: ["name"],
  parent: PARENT,
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    position: fact.integer({ label: "position", column: closingSteps.position, unit: "count", describe: "Position: kept by the record's own doors, never passed." }),
    closingId: fact.ref({ label: "closing", column: closingSteps.closingId, to: "closing", describe: "The closing it is a step of, by #id." }),
    name: fact.text({ label: "step", column: closingSteps.name, maxLength: 255, describe: "The step's name, as the list shows it (\"lease signed by the tenant\")." }),
    done: fact.boolean({ label: "done", column: closingSteps.done, describe: "true when he says it is done." }),
    doneOn: fact.date({ label: "done on", short: "done", column: closingSteps.doneOn, precision: closingSteps.doneOnPrecision, describe: "The day it was done, YYYY-MM-DD: the day he gave, else the day he said it." }),
    dueOn: { ...fact.date({ label: "due", short: "due", column: closingSteps.dueOn, precision: closingSteps.dueOnPrecision, describe: "The day it is due, YYYY-MM-DD, one date he said; never a rule worked out." }), ownOf: "its own record's fact (closing step: The day it is due, YYYY-MM-DD, one date he said; never a rule worked out)" },
    waitsOn: fact.enum({ label: "waits on", column: closingSteps.waitsOn, vocabulary: WAITS_ON, describe: "Who it waits on, one of the fixed list." }),
    who: { ...fact.text({ label: "waiting on (name)", column: closingSteps.who, maxLength: 160, describe: "Who, by name, when he said one (\"Dana Reyes at First Title\")." }), copyOf: "contact.name" },
    whoContactId: fact.ref({ label: "waiting on (contact)", column: closingSteps.whoContactId, to: "contact", describe: "Who it waits on, by their contact's #id." }),
    note: { ...fact.words({ label: "notes", column: closingSteps.note, maxLength: WHOLE, notFor: ["dueOn", "doneOn", "waitsOn"], describe: "His notes on the step, each with the day it was said; never a due day, a done day or who it waits on." }), ownOf: "its own record's fact (closing step: His notes on the step, each with the day it was said; never a due day, a done day or who it waits on)" },
    removedAt: fact.datetime({ label: "dropped", column: closingSteps.removedAt, describe: "When he dropped it from the closing (kept, never deleted)." }),
  },
  keptByDoors: { position: "kept by the record's own doors (the code that writes it), never passed" },
  create: {
    required: ["closingId", "name", "done"],
    forbidden: { removedAt: "a step is dropped after it is on the closing" },
  },
  update: {
    forbidden: {
      closingId: "a step stays on its closing",
      name: "a step of another name is another step",
      removedAt: "a step is dropped by op update on its closing (drop)",
    },
  },
  search: { exclude: { removedAt: REMOVED } },
  rules: [
    (f, c) => (c.touched("doneOn") && f.doneOn != null && f.done !== true ? "a day a step was done needs it marked done." : null),
  ],
});

export const CLOSING_STEP_FILE = defineEntity({
  name: "closingStepFile",
  label: "file on a closing step", plural: "files on closing steps",
  owner: "realestate",
  table: closingStepFiles,
  idColumn: closingStepFiles.id,
  tenantColumn: closingStepFiles.businessId,
  changeKind: "closing_step_file",
  labelField: "fileName", identity: ["fileName"],
  parent: { fact: "stepId", to: () => CLOSING_STEP as unknown as EntityContract, read: "whole" },
  facts: {
    stepId: fact.ref({ label: "step", column: closingStepFiles.stepId, to: "closingStep", describe: "The step it shows received, by #id." }),
    fileId: fact.ref({ label: "file", column: closingStepFiles.fileId, to: "document", describe: "His upload, by #id." }),
    fileName: { ...fact.text({ label: "file name", column: closingStepFiles.fileName, maxLength: 512, describe: "The upload's name as it was on file when it was filed." }), ownOf: "its own record's fact (file on a closing step: The upload's name as it was on file when it was filed)" },
    receivedOn: fact.date({ label: "received", column: closingStepFiles.receivedOn, precision: closingStepFiles.receivedOnPrecision, describe: "The day the file came, YYYY-MM-DD." }),
    removedAt: fact.datetime({ label: "taken off", column: closingStepFiles.removedAt, describe: "When it was taken off the step (kept, never deleted)." }),
    position: fact.integer({ label: "place", column: closingStepFiles.position, unit: "count", min: 0, describe: "Its place in the step's files, set when it is filed (next after the last)." }),
  },
  keptByDoors: { position: "set when it is filed by the closing's own door (closingStore.ts), never passed" },
  display: { hide: { position: "its place is the step's order" } },
  create: { required: ["stepId", "fileId", "fileName", "receivedOn"], forbidden: { removedAt: "a file is taken off after it is filed" } },
  update: { forbidden: { stepId: "a file filed on another step is filed again", fileId: "another file is filed on its own" } },
  search: { exclude: { fileId: "a file's #id, not a value", removedAt: REMOVED } },
});
