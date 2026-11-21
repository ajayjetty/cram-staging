/**
 * A DEAL'S STAGE LIST, ITS ROWS, FOUR CONTRACTS (step 6, 10-19; the owner's rule 14; dealStages.ts StageTrack,
 * dealTrackStore.ts).
 *
 * A deal's own stage list and what is kept with it were one JSON value on the deal (deals.stageTrack). Its single parts are
 * now typed columns of the deal's own row (trackStage, trackClosedFrom, agreementRead*, statusSaid, statusSaidAt, letDealId,
 * tiedListingId, lostToDealId, titleFrom, titleFollowed*): the deal contracts' bookkeeping (listing.ts, deal.ts), written
 * beside the facts by the deal's own domain operations (a stage, a close, a signing, a showing), never by a form. Its lists
 * are rows of their own, each declared here: the moves on the list, the showings and who attends them, and his earlier
 * statuses. Written and read only by dealTrackStore.ts, in the deal's own write; a row a later write no longer has is marked
 * removedAt, never deleted. Pure: no database here.
 */
import { dealShowingAttendees, dealShowings, dealStageMoves, dealStatusHistory } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { DEAL } from "./deal";
import { contactNow } from "../../../entities/follows";

const WHOLE = Number.MAX_SAFE_INTEGER;
const DEAL_PARENT = { fact: "dealId", to: () => DEAL as unknown as EntityContract, read: "whole" as const };
const dealRef = (column: never) => fact.ref({ label: "deal", column, to: "deal", describe: "The deal's #id." });
const placeFact = (column: never) => fact.integer({ label: "place", column, unit: "count", min: 0, describe: "Its place in the deal's list, oldest first, from 0." });

export const STAGE_MOVE_BY = ["claude", "owner", "deal"] as const;
export const SHOWING_STATUSES_ON_DEAL = ["held", "booked", "cancelled", "no_show"] as const;

export const DEAL_STAGE_MOVE = defineEntity({
  name: "dealStageMove",
  label: "move on a deal's stage list", plural: "moves on a deal's stage list",
  owner: "realestate",
  table: dealStageMoves,
  idColumn: dealStageMoves.id,
  tenantColumn: dealStageMoves.businessId,
  changeKind: "deal_stage_move",
  labelField: "stage", identity: ["stage"],
  parent: DEAL_PARENT,
  facts: {
    dealId: dealRef(dealStageMoves.dealId as never),
    position: placeFact(dealStageMoves.position as never),
    stage: { ...fact.text({ label: "step", column: dealStageMoves.stage, maxLength: 32, describe: "The step on the deal's own list it was moved to." }), ownOf: "its own record's fact (move on a deal's stage list: The step on the deal's own list it was moved to)" },
    at: { ...fact.datetime({ label: "when", column: dealStageMoves.at, describe: "When it was moved." }), ownOf: "its own record's fact (move on a deal's stage list: When it was moved)" },
    reason: fact.words({ label: "why", column: dealStageMoves.reason, maxLength: WHOLE, notFor: [], describe: "Why, in one line." }),
    by: fact.enum({ label: "moved by", column: dealStageMoves.by, vocabulary: STAGE_MOVE_BY, describe: "claude, owner, or deal (carried from the deal's own stage)." }),
  },
  create: { required: ["dealId", "position", "stage", "reason", "by"] },
  update: { forbidden: { dealId: "a move stays on its deal", position: "a move keeps its place" } },
  // TAKEN OFF, NEVER DELETED (rule 5; 2.10 B): its store marks it, and an undo of its add takes it off (kept).
  removable: { column: dealStageMoves.removedAt as never, why: "a later write of the list no longer has it, or its add was undone: kept, marked taken off" },
});

export const DEAL_SHOWING = defineEntity({
  name: "dealShowing",
  label: "showing on a deal", plural: "showings on a deal",
  owner: "realestate",
  table: dealShowings,
  idColumn: dealShowings.id,
  tenantColumn: dealShowings.businessId,
  changeKind: "deal_showing",
  labelField: "status", identity: [],
  parent: DEAL_PARENT,
  facts: {
    dealId: dealRef(dealShowings.dealId as never),
    position: placeFact(dealShowings.position as never),
    showingNo: fact.integer({ label: "showing", column: dealShowings.showingNo, unit: "count", min: 1, describe: "The showing's own number on its deal." }),
    status: fact.enum({ label: "stands", column: dealShowings.status, vocabulary: SHOWING_STATUSES_ON_DEAL, describe: "held, booked (ahead), cancelled or no_show." }),
    at: { ...fact.datetime({ label: "when", column: dealShowings.at, describe: "When it was or will be." }), ownOf: "its own record's fact (showing on a deal: When it was or will be)" },
    day: fact.date({ label: "day", column: dealShowings.day, precision: dealShowings.dayPrecision, describe: "Its day, YYYY-MM-DD, when only the day was said." }),
    recordedOn: fact.date({ label: "recorded", column: dealShowings.recordedOn, precision: dealShowings.recordedOnPrecision, describe: "The day it was recorded, YYYY-MM-DD." }),
    feedback: { ...fact.words({ label: "feedback", column: dealShowings.feedback, maxLength: WHOLE, notFor: [], describe: "His feedback on it, as said." }), ownOf: "its own record's fact (showing on a deal: His feedback on it, as said)" },
    appointmentId: fact.ref({ label: "calendar entry", column: dealShowings.appointmentId, to: "appointment", describe: "Its calendar entry, by #id." }),
  },
  create: { required: ["dealId", "position", "showingNo", "status", "recordedOn"] },
  update: { forbidden: { dealId: "a showing stays on its deal", position: "a showing keeps its place" } },
  // TAKEN OFF, NEVER DELETED (rule 5; 2.10 B): its store marks it, and an undo of its add takes it off (kept).
  removable: { column: dealShowings.removedAt as never, why: "a later write of the list no longer has it, or its add was undone: kept, marked taken off" },
});

export const DEAL_SHOWING_ATTENDEE = defineEntity({
  name: "dealShowingAttendee",
  label: "person at a showing", plural: "people at a showing",
  owner: "realestate",
  table: dealShowingAttendees,
  // RC1, the owner 10-23: no copies. Their name as their contact holds it now, by its #id.
  follows: { name: contactNow(dealShowingAttendees.contactId, dealShowingAttendees.businessId, "name", dealShowingAttendees.name) },
  idColumn: dealShowingAttendees.id,
  tenantColumn: dealShowingAttendees.businessId,
  changeKind: "deal_showing_attendee",
  labelField: "name", identity: ["name"],
  parent: { fact: "showingId", to: () => DEAL_SHOWING as unknown as EntityContract, read: "whole" },
  facts: {
    showingId: fact.ref({ label: "showing", column: dealShowingAttendees.showingId, to: "dealShowing", describe: "The showing, by #id." }),
    position: placeFact(dealShowingAttendees.position as never),
    contactId: fact.ref({ label: "who", column: dealShowingAttendees.contactId, to: "contact", describe: "The contact who attends, by #id." }),
    name: fact.text({ label: "name then", column: dealShowingAttendees.name, maxLength: WHOLE, describe: "Their name on file when it was booked." }),
  },
  create: { required: ["showingId", "position", "contactId", "name"] },
  update: { forbidden: { showingId: "a person stays on their showing", position: "a person keeps their place" } },
  // TAKEN OFF, NEVER DELETED (rule 5; 2.10 B): its store marks it, and an undo of its add takes it off (kept).
  removable: { column: dealShowingAttendees.removedAt as never, why: "a later write of the list no longer has it, or its add was undone: kept, marked taken off" },
});

export const DEAL_STATUS_SAID = defineEntity({
  name: "dealStatusSaid",
  label: "earlier status of a deal", plural: "earlier statuses of a deal",
  owner: "realestate",
  table: dealStatusHistory,
  idColumn: dealStatusHistory.id,
  tenantColumn: dealStatusHistory.businessId,
  changeKind: "deal_status_said",
  labelField: "said", identity: [],
  parent: DEAL_PARENT,
  facts: {
    dealId: dealRef(dealStatusHistory.dealId as never),
    position: placeFact(dealStatusHistory.position as never),
    said: fact.words({ label: "status", column: dealStatusHistory.said, maxLength: WHOLE, notFor: [], describe: "His status for the deal, in his words." }),
    at: { ...fact.datetime({ label: "said", column: dealStatusHistory.at, describe: "When it was said." }), ownOf: "its own record's fact (earlier status of a deal: When it was said)" },
    until: fact.datetime({ label: "until", column: dealStatusHistory.until, describe: "When a close or a reopen replaced it." }),
  },
  create: { required: ["dealId", "position", "said"] },
  update: { forbidden: { dealId: "a status stays on its deal", position: "a status keeps its place" } },
  // TAKEN OFF, NEVER DELETED (rule 5; 2.10 B): its store marks it, and an undo of its add takes it off (kept).
  removable: { column: dealStatusHistory.removedAt as never, why: "a later write of the list no longer has it, or its add was undone: kept, marked taken off" },
});
