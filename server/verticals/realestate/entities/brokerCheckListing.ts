/**
 * ONE LISTING ON A BROKER CHECK, ONE CONTRACT (step 6, 10-19; migration 0048_task_values). The brokerage's own.
 *
 * A broker check (a task row of kind brokerCheck: its client, its search and when it was made are typed columns of the task)
 * asks listing brokers whether their listings are still available. Each listing it asked about is a row: the listing's own
 * key, its address and broker as the export named them, the held message it is in (none when there was nobody to ask), and
 * whether the message was written for him to send from his own phone. It lived in the task's JSON
 * (`tasks.record.brokerCheck.listings`) until step 6; that JSON is kept and no longer written or read.
 *
 * DESCRIBED (the module's `described`): written and read by brokerCheck.ts in the check's own transaction, no record kind
 * of the doors.
 */
import { brokerCheckListings } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { TASK } from "../../../entities/horizontal/task";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const BROKER_CHECK_LISTING = defineEntity({
  name: "broker_check_listing",
  label: "listing asked about",
  owner: "realestate",
  table: brokerCheckListings,
  idColumn: brokerCheckListings.id,
  tenantColumn: brokerCheckListings.businessId,
  changeKind: "broker_check_listing_facts",
  labelField: "address", identity: ["address"],
  parent: { fact: "taskId", to: () => TASK as unknown as EntityContract, read: "whole" },
  facts: {
    taskId: fact.ref({ label: "broker check", column: brokerCheckListings.taskId, to: "task", describe: "The broker check it is on, by its task's #id." }),
    position: fact.integer({ label: "place", column: brokerCheckListings.position, unit: "count", min: 0, describe: "Its place in the check, 0 first." }),
    listingKey: { ...fact.text({ label: "listing", column: brokerCheckListings.listingKey, maxLength: 255, describe: "The listing's own key." }), ownOf: "the listing this broker check asked about; a task's is the listing that task is on" },
    address: fact.text({ label: "address", column: brokerCheckListings.address, maxLength: WHOLE, describe: "The listing's address as the export named it." }),
    broker: fact.text({ label: "broker", column: brokerCheckListings.broker, maxLength: WHOLE, describe: "Its listing broker as the export named them." }),
    draftId: { ...fact.text({ label: "message", column: brokerCheckListings.draftId, maxLength: 128, describe: "The held message it is in; none when there was nobody to ask." }), copyOf: "heldSend.draftId" },
    yours: fact.boolean({ label: "yours to send", column: brokerCheckListings.yours, describe: "true when the message was written for him to send from his own phone." }),
  },
  create: { required: ["taskId", "position", "listingKey", "address", "broker"] },
  update: {},
  display: { hide: { position: "its place is the list's order", draftId: "a message's own id, never his to read" }, card: ["address", "broker", "yours"] },
});
