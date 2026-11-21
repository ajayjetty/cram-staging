/**
 * THE BROKERAGE'S KEPT FACTS, TYPED (G3.15b, 10-18; rule 14). Each was a notes row whose body was our own JSON:
 *
 *  - WORK_HANDOFF: a task or a deal given to a person on the team (teamStore.ts), one row per hand-off; the newest row of a
 *    piece of work is who holds it now. Rows are only added.
 *  - OWNER_FILE: an owner's repair approval limit and his management fee for their buildings (ownerStore.ts), one row per
 *    owner. The page's address stays in ownerPages.
 *  - LISTING_CHECK: what a listing broker said about a listing (brokerAnswers.ts), one row per answer, against the listing's
 *    key; an answer taken back is marked (withdrawnAt), never deleted.
 *
 * Every write goes through its store; scripts/copy-g3-15b-1018.ts copied the notes rows into them.
 */
import { listingChecks, ownerFiles, workHandoffs } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { entityStore } from "../../../entities/store";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const WORK_KINDS = ["task", "deal"] as const;

export const WORK_HANDOFF = defineEntity({
  name: "work_handoff",
  label: "hand-off",
  owner: "realestate",
  table: workHandoffs,
  idColumn: workHandoffs.id,
  tenantColumn: workHandoffs.businessId,
  changeKind: "work_handoff_facts",
  labelField: "memberName", identity: ["memberName"],
  facts: {
    workKind: fact.enum({ label: "kind of work", column: workHandoffs.workKind, vocabulary: WORK_KINDS, describe: "task or deal." }),
    workId: fact.integer({ label: "work", column: workHandoffs.workId, unit: "count", min: 1, describe: "The task's or the deal's #id." }),
    memberId: fact.ref({ label: "given to", column: workHandoffs.memberId, to: "team_member", describe: "The person on the team it was given to, by #id." }),
    memberName: fact.text({ label: "name", column: workHandoffs.memberName, maxLength: 120, describe: "Their name as it was when it was given." }),
    givenAt: fact.datetime({ label: "given", column: workHandoffs.givenAt, describe: "When it was given, ISO with its offset." }),
    note: fact.words({ label: "note", column: workHandoffs.note, maxLength: WHOLE, notFor: [], describe: "His note with it, in his words." }),
  },
  create: { required: ["workKind", "workId", "memberId", "memberName", "givenAt"] },
  update: { forbidden: { workKind: "a hand-off is history: a new one is added", workId: "a hand-off is history", memberId: "a hand-off is history", memberName: "a hand-off is history", givenAt: "a hand-off is history" } },
});

export const OWNER_FILE = defineEntity({
  name: "owner_file",
  label: "owner's terms",
  plural: "owners' terms",
  owner: "realestate",
  table: ownerFiles,
  idColumn: ownerFiles.id,
  tenantColumn: ownerFiles.businessId,
  changeKind: "owner_file_facts",
  labelField: "contactId", identity: [],
  facts: {
    contactId: fact.ref({ label: "owner", column: ownerFiles.contactId, to: "contact", describe: "The owner, a contact, by #id." }),
    approvalOver: fact.number({ label: "approval limit", column: ownerFiles.approvalOverUsd, unit: "usd", min: 0, describe: "A repair quote over this many dollars waits for the owner's yes (0: every quote waits)." }),
    feePercent: fact.number({ label: "management fee", column: ownerFiles.feePercent, unit: "percent", min: 0, describe: "His fee as a percent of the rent collected, e.g. 8." }),
    feeFlat: fact.number({ label: "flat management fee", column: ownerFiles.feeFlatUsdMonthly, unit: "usd_per_month", min: 0, describe: "His fee as a flat dollar amount a month." }),
  },
  create: { required: ["contactId"] },
  update: { forbidden: { contactId: "an owner's terms stay on that owner" } },
});

/** Availability as the broker answered it. */
export const AVAILABLE = ["yes", "no", "pending"] as const;
/** A kept rate's lease structure, as the listing broker's answer's op record types it (entities/answerOps.ts). */
export const RATE_BASES = ["NNN", "triple net", "NET", "gross", "full service", "modified gross", "industrial gross", "FS", "MG", "IG"] as const;

export const LISTING_CHECK = defineEntity({
  name: "listing_check",
  label: "listing broker's answer",
  owner: "realestate",
  table: listingChecks,
  idColumn: listingChecks.id,
  tenantColumn: listingChecks.businessId,
  changeKind: "listing_check_facts",
  labelField: "address", identity: ["address"],
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { listingKey: "a listing's own key, made from its address and space", answerKey: "the answer's own id" } },
  facts: {
    listingKey: fact.text({ label: "listing", column: listingChecks.listingKey, maxLength: 200, describe: "The listing's own key." }),
    listingId: fact.ref({ label: "listing by id", column: listingChecks.listingId, to: "market_listing", describe: "The listing it is an answer about, by #id: linked when it is recorded." }),
    address: { ...fact.text({ label: "address", column: listingChecks.address, maxLength: 512, describe: "The listing's address." }), copyOf: "market_listing.address" },
    answerKey: fact.text({ label: "answer id", column: listingChecks.answerKey, maxLength: 40, describe: "The answer's own id." }),
    answeredAt: fact.datetime({ label: "answered", column: listingChecks.answeredAt, describe: "When he told us, ISO with its offset." }),
    fromName: fact.text({ label: "from", column: listingChecks.fromName, maxLength: 120, describe: "Who said it, as he named them." }),
    available: fact.enum({ label: "available", column: listingChecks.available, vocabulary: AVAILABLE, describe: "yes, no, or pending (a lease pending on it)." }),
    rateAmount: fact.number({ label: "asking rate", column: listingChecks.rateAmount, unit: "usd", describe: "The asking rate's figure, in dollars, as he said it." }),
    rateBasis: fact.enum({ label: "lease structure", column: listingChecks.rateBasis, vocabulary: RATE_BASES, describe: "The rate's lease structure as he said it." }),
    availableOn: fact.text({ label: "available on", column: listingChecks.availableOn, maxLength: 80, describe: "When it can be occupied, as he said it: a date, now, or a number of days." }),
    note: fact.words({ label: "note", column: listingChecks.note, maxLength: WHOLE, notFor: ["rateAmount", "availableOn"], describe: "His own note, his words; never shown to a client." }),
    dockDoors: { ...fact.integer({ label: "dock doors", column: listingChecks.dockDoors, unit: "count", min: 0, describe: "Dock doors the broker stated." }), copyOf: "market_listing.dockDoors" },
    clearHeightFt: { ...fact.number({ label: "clear height", column: listingChecks.clearHeightFt, unit: "ft", describe: "Clear height the broker stated, in feet." }), copyOf: "market_listing.clearHeightFt" },
    parkingSpaces: { ...fact.integer({ label: "parking", column: listingChecks.parkingSpaces, unit: "count", min: 0, describe: "Parking spaces the broker stated." }), copyOf: "market_listing.parkingSpaces" },
    sizeSf: fact.number({ label: "size", column: listingChecks.sizeSf, unit: "sq_ft", describe: "Size the broker stated, in square feet." }),
  },
  create: { required: ["listingKey", "address", "answerKey", "answeredAt"] },
  update: { forbidden: { listingKey: "an answer stays on its listing", answerKey: "an answer keeps its id", answeredAt: "an answer keeps its day" } },
  removable: { column: listingChecks.withdrawnAt, why: "an answer taken back leaves every page and count, kept with the day it was taken back (rule 5)" },
});

export const WORK_HANDOFF_STORE = entityStore(WORK_HANDOFF);
export const OWNER_FILE_STORE = entityStore(OWNER_FILE);
export const LISTING_CHECK_STORE = entityStore(LISTING_CHECK);
