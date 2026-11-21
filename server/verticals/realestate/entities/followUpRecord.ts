/**
 * A CLIENT'S FOLLOW-UP AFTER THE CLOSE, ONE CONTRACT (entity contracts, G3.5 R1, 10-17).
 *
 * For a client he represented on a deal he closed as won: the deal (and its title then), who the client is and their
 * contact, the building or the deal's name, how often he checks in and the next check-in, the day the review is asked for
 * and whether it came up, the day the referral is asked for and whether it came up. Each is a typed column of
 * `followUpRecords` (rule 14). It lived as one JSON value on its task (`tasks.record.followUp`) until
 * G3.5; that JSON is no longer read or written (drizzle/pending/g3-5-followUp-copy.ts moves the old values once).
 *
 * The client's lease as lease_terms reads it is its own typed rows, the same a tenancy keeps (step 6, 10-19;
 * entities/leaseRecord.ts LEASE_READ by followUpId, leaseRecordStore.ts), written in the follow-up's own write
 * (followUpRules.ts savePlan); the dates it gives are reminders on his list (leaseTerms.ts).
 *
 * The task is its place on his list (its title, its due day, open or ended). Its version is the guard between the tool,
 * the lease reader and the timer that opens its reminders.
 */
import { followUpRecords } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { dealPlaceNow, dealTitleNow } from "../../../entities/follows";

export const FOLLOW_UP = defineEntity({
  name: "followUp",
  label: "follow-up",
  owner: "realestate",
  table: followUpRecords,
  // RC1, the owner 10-23: no copies. The deal's title as the deal holds it now, by its #id.
  // Where: the deal's building's address as the building holds it now (RC1, widened to follow-ups); the deal's name where it has none.
  follows: { dealTitle: dealTitleNow(followUpRecords.dealId, followUpRecords.businessId, followUpRecords.dealTitle), place: dealPlaceNow(followUpRecords.dealId, followUpRecords.businessId, followUpRecords.place) },
  idColumn: followUpRecords.id,
  tenantColumn: followUpRecords.businessId,
  changeKind: "follow_up_facts",
  labelField: "client", identity: ["client"],
  version: followUpRecords.version,
  // AN ENDED FOLLOW-UP IS NO OPEN ONE (0113, #120): marked when it was ended, kept, out of the follow-ups listed.
  removable: { column: followUpRecords.endedAt, why: "ended on his word (op stop): the record stays, out of the follow-ups listed unless closed ones are asked for" },
  facts: {
    taskId: fact.ref({ label: "follow-up", column: followUpRecords.taskId, to: "task", describe: "The #id of the task that carries the follow-up on his list." }),
    dealId: fact.ref({ label: "deal", column: followUpRecords.dealId, to: "deal", describe: "The deal it follows, by #id." }),
    dealTitle: { ...fact.text({ label: "deal (title then)", column: followUpRecords.dealTitle, maxLength: 512, describe: "That deal's title when the follow-up was set up or last changed." }), copyOf: "deal.title" },
    client: { ...fact.text({ label: "client", column: followUpRecords.client, maxLength: 512, describe: "Who is followed up, as their names are on the deal." }), copyOf: "contact.name" },
    contactId: fact.ref({ label: "client's contact", column: followUpRecords.contactId, to: "contact", describe: "The client's contact #id." }),
    place: fact.text({ label: "where", column: followUpRecords.place, maxLength: 512, describe: "The building's address, or the deal's name when it has none." }),
    everyDays: { ...fact.integer({ label: "check in every", column: followUpRecords.everyDays, unit: "count", min: 1, describe: "Days between check-ins, a whole number; none: no check-ins." }), ownOf: "its own record's fact (follow-up: Days between check-ins, a whole number; none: no check-ins)" },
    nextCheckIn: fact.date({ label: "next check-in", short: "check-in", column: followUpRecords.nextCheckIn, precision: followUpRecords.nextCheckInPrecision, describe: "The next check-in's day, YYYY-MM-DD." }),
    reviewOn: fact.date({ label: "review ask", column: followUpRecords.reviewOn, precision: followUpRecords.reviewOnPrecision, describe: "The day the review is asked for, YYYY-MM-DD." }),
    reviewOpened: fact.boolean({ label: "review ask came up", column: followUpRecords.reviewOpened, describe: "true once the review ask came up on Today." }),
    referralOn: fact.date({ label: "referral ask", column: followUpRecords.referralOn, precision: followUpRecords.referralOnPrecision, describe: "The day the referral is asked for, YYYY-MM-DD." }),
    referralOpened: fact.boolean({ label: "referral ask came up", column: followUpRecords.referralOpened, describe: "true once the referral ask came up on Today." }),
  },
  // The lease as one old JSON value (0059 moved it to leaseRecords and leaseRecordTerms): kept, read by nothing.
  unread: [followUpRecords.lease],
  create: { required: ["taskId", "dealId", "dealTitle", "client", "place"] },
  update: {
    forbidden: {
      taskId: "a follow-up stays on its own task",
      dealId: "a follow-up of another deal is another follow-up",
      reviewOpened: "set when the review ask comes up, or cleared when its day is said again",
      referralOpened: "set when the referral ask comes up, or cleared when its day is said again",
    },
  },
});
