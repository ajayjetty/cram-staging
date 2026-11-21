/**
 * A CALL ON HIS LINE, ONE CONTRACT (G3.15, 10-18). Horizontal: every business with a line keeps its call history.
 *
 * Who called (their number and name as given), how long it lasted, what it was about and what was done. The provider's id
 * for the call is the record's bookkeeping. Every write goes through CALL_LOG_STORE (db.ts insertCallLog, updateCallLog,
 * clearCallLogsByBusinessId are its door). Nothing is deleted (rule 5): history he clears is marked removed, every read
 * leaves it out.
 */
import { callLogs } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const CALL_LOG = defineEntity({
  name: "call",
  label: "call",
  owner: "horizontal",
  table: callLogs,
  idColumn: callLogs.id,
  tenantColumn: callLogs.businessId,
  changeKind: "call_facts",
  labelField: "callerName", identity: ["callerName"],
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    twilioCallSid: fact.text({ label: "twilio call sid", column: callLogs.twilioCallSid, maxLength: 64, describe: "Twilio call sid: kept by the record's own doors, never passed." }),
    callerPhone: fact.text({ label: "number", column: callLogs.callerPhone, maxLength: 32, sensitive: true, describe: "The caller's number as the line gave it." }),
    callerName: fact.text({ label: "caller", column: callLogs.callerName, maxLength: 255, describe: "The caller's name as given." }),
    duration: fact.integer({ label: "length", column: callLogs.duration, unit: "seconds", min: 0, describe: "How long the call lasted, in seconds." }),
    summary: fact.words({ label: "summary", column: callLogs.summary, maxLength: WHOLE, notFor: ["duration"], describe: "What the call was about." }),
    actionTaken: fact.text({ label: "what was done", column: callLogs.actionTaken, maxLength: 255, describe: "What was done on the call, e.g. Message taken." }),
  },
  keptByDoors: { twilioCallSid: "kept by the record's own doors (the code that writes it), never passed" },
  create: { required: [] },
  update: {},
  removable: { column: callLogs.removedAt, why: "call history he clears leaves every list; nothing is deleted (rule 5)" },
});

export const CALL_LOG_STORE = entityStore(CALL_LOG);
