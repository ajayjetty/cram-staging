/**
 * WHAT WAITS FOR HIS EYES, THE DOCUMENTS A HELD EMAIL CARRIES, HIS SHORTLIST OF LOCAL BUSINESSES AND WHAT PARTNERS WRITE:
 * FOUR CONTRACTS (step "every table has a definition", 10-19). Horizontal: every business has them.
 *
 *  - REVIEW_ITEM (reviewItems): one thing for him to look over (a drafted document, a filled contract, a counter): its
 *    kind, title, one line on what to look at, where it stands (open, read, done, dismissed) and its days. What it points
 *    at is a kind and an #id (subjectType, subjectId: a reference to one of several kinds, the row's bookkeeping until step 6
 *    gives each kind its own reference).
 *  - TASK_DOCUMENT (taskDocuments): a task holding an email for his yes and one document it attaches, each by #id.
 *  - SAVED_BUSINESS (savedBusinesses): a local business he shortlisted as a lead or a partner: its name, address, category,
 *    rating and reviews as the map gave them, why the crew put it forward, the offer suggested, his note, and where it stands.
 *  - PARTNER_MESSAGE (partnershipMessages): one message between two partner businesses: the partnership, the business that
 *    wrote it and its words. Both sides read it (its row rule is the partnership's two sides); its tenant here is the side
 *    that wrote it.
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (registry.ts DESCRIBED_ENTITIES); every
 * read and write still goes through its own code until step 4 moves them onto it. Typed in step 6 (10-19; migrations
 * 0055_plan_reading_values and 0056_reading_figures): the values read out of a review item's `payload` (the file it opens,
 * an owner's answer, a client's reaction, who and their words, the property) are typed columns, and what stays in the
 * payload is a document, not a fact: the check's own rows kept verbatim (a flag's leaks or findings, a filled contract's
 * paragraphs and what was dropped), which no code reads a value out of; a saved business's rating and distance are figures
 * (ratingValue, distanceMilesValue), the text columns they were kept in left as they were and no longer written or read.
 */
import { partnershipMessages, reviewItems, savedBusinesses, taskDocuments } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";

const WHOLE = Number.MAX_SAFE_INTEGER;
/** A building owner's answer on a document, and a client's reaction on their page. */
export const REVIEW_DECISIONS = ["approve", "changes"] as const;
export const REVIEW_REACTIONS = ["like", "pass"] as const;

export const REVIEW_ITEM_STATUSES = ["open", "read", "done", "dismissed"] as const;

export const REVIEW_ITEM = defineEntity({
  name: "review_item",
  label: "item to look over",
  owner: "horizontal",
  table: reviewItems,
  idColumn: reviewItems.id,
  tenantColumn: reviewItems.businessId,
  changeKind: "review_item_facts",
  labelField: "title", identity: ["title"],
  facts: {
    kind: fact.text({ label: "kind", column: reviewItems.kind, maxLength: 40, match: "whole", describe: "What it is: draft_document, fill_contract, flag_confidential, review_counter, ..." }),
    title: fact.text({ label: "title", column: reviewItems.title, maxLength: 240, describe: "What it is, in a line." }),
    summary: fact.words({ label: "what to look at", column: reviewItems.summary, maxLength: WHOLE, notFor: [], describe: "One line on what to look at, in his words." }),
    status: fact.enum({ label: "where it stands", column: reviewItems.status, vocabulary: REVIEW_ITEM_STATUSES, describe: "open, read, done or dismissed." }),
    readAt: fact.datetime({ label: "read", column: reviewItems.readAt, describe: "When he read it, ISO with its offset." }),
    resolvedAt: fact.datetime({ label: "finished", column: reviewItems.resolvedAt, describe: "When it was done or dismissed, ISO with its offset." }),
    fileKey: fact.text({ label: "file", column: reviewItems.fileKey, maxLength: 1024, describe: "The stored file it opens (a filled contract's PDF), by its storage key." }),
    decision: fact.enum({ label: "answer", column: reviewItems.decision, vocabulary: REVIEW_DECISIONS, describe: "A building owner's answer on a document: approve or changes." }),
    reaction: fact.enum({ label: "reaction", column: reviewItems.reaction, vocabulary: REVIEW_REACTIONS, describe: "A client's reaction on their page: like or pass." }),
    fromName: fact.text({ label: "from", column: reviewItems.fromName, maxLength: 120, describe: "Who answered, as they wrote their name." }),
    comment: fact.words({ label: "their words", column: reviewItems.comment, maxLength: WHOLE, notFor: ["decision", "reaction"], describe: "What they wrote with it." }),
    propertyAddress: fact.text({ label: "property", column: reviewItems.propertyAddress, maxLength: WHOLE, describe: "The property a client reacted to, as their page names it." }),
    subjectType: fact.text({ label: "points at", column: reviewItems.subjectType, maxLength: 24, describe: "What it points at: a deliverable, a deal or a document." }),
    subjectId: fact.integer({ label: "points at the record", column: reviewItems.subjectId, unit: "count", min: 1, describe: "The record it points at, by its #id." }),
  },
  keptByDoors: Object.fromEntries(["subjectType", "subjectId"].map((k) => [k, "kept by the inbox's own doors, never passed"])),
  // The old JSON payload (0055 moved its values to typed columns): kept, read by nothing.
  unread: [reviewItems.payload],
  create: { required: ["kind", "title"] },
  update: {},
  display: { card: ["title", "status", "summary"] },
});

export const TASK_DOCUMENT = defineEntity({
  name: "task_document",
  label: "held email's document",
  owner: "horizontal",
  table: taskDocuments,
  idColumn: taskDocuments.id,
  tenantColumn: taskDocuments.businessId,
  changeKind: "task_document_facts",
  labelField: "documentId", identity: [],
  facts: {
    taskId: fact.ref({ label: "held email", column: taskDocuments.taskId, to: "task", describe: "The task holding the email, by #id." }),
    documentId: fact.ref({ label: "document", column: taskDocuments.documentId, to: "document", describe: "The document it attaches, by #id." }),
  },
  create: { required: ["taskId", "documentId"] },
  update: { forbidden: { taskId: "a link is only added", documentId: "a link is only added" } },
  /** Once per held email and document (taskDocuments_task_document_uq): kept again, nothing is written. */
  put: { on: ["taskId", "documentId"] },
  display: { card: ["documentId", "taskId"] },
});

export const SAVED_RELATIONSHIPS = ["lead", "partner"] as const;
export const SAVED_STATUSES = ["saved", "contacted", "won", "dropped"] as const;

export const SAVED_BUSINESS = defineEntity({
  name: "saved_business",
  label: "shortlisted business",
  owner: "horizontal",
  table: savedBusinesses,
  idColumn: savedBusinesses.id,
  tenantColumn: savedBusinesses.businessId,
  changeKind: "saved_business_facts",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "name", column: savedBusinesses.name, maxLength: 512, match: "whole", describe: "The business's name as the map gave it." }),
    relationship: fact.enum({ label: "as a", column: savedBusinesses.relationship, vocabulary: SAVED_RELATIONSHIPS, describe: "lead or partner, as he means to treat them." }),
    status: fact.enum({ label: "where it stands", column: savedBusinesses.status, vocabulary: SAVED_STATUSES, describe: "saved, contacted, won or dropped." }),
    address: fact.text({ label: "address", column: savedBusinesses.address, maxLength: 512, match: "whole", describe: "Its address as the map gave it." }),
    category: fact.text({ label: "category", column: savedBusinesses.category, maxLength: 160, match: "whole", describe: "Its category as the map gave it." }),
    rating: fact.number({ label: "rating", short: "stars", column: savedBusinesses.ratingValue, unit: "stars", min: 0, describe: "Its map rating, 0 to 5 (4.6)." }),
    reviewCount: fact.integer({ label: "reviews", column: savedBusinesses.reviewCount, unit: "count", min: 0, describe: "How many reviews the map shows." }),
    distanceMiles: fact.number({ label: "distance", short: "mi", column: savedBusinesses.distanceMilesValue, unit: "miles", min: 0, describe: "How far it is, in miles." }),
    photoUrl: fact.text({ label: "photo", column: savedBusinesses.photoUrl, maxLength: 1024, describe: "Our path to its photo." }),
    mapsUrl: fact.text({ label: "map link", column: savedBusinesses.mapsUrl, maxLength: 1024, describe: "Its map link." }),
    whyFit: fact.words({ label: "why it fits", column: savedBusinesses.whyFit, maxLength: WHOLE, notFor: [], describe: "Why the crew put it forward, as written then." }),
    suggestedOffer: fact.words({ label: "offer suggested", column: savedBusinesses.suggestedOffer, maxLength: WHOLE, notFor: [], describe: "The offer the crew suggested." }),
    note: fact.words({ label: "your note", column: savedBusinesses.note, maxLength: WHOLE, notFor: ["status"], describe: "His own words on it." }),
    // The map's own id for the place: the shortlist's key with the business (savedBusinesses.ts saves, finds and takes off by it).
    placeId: fact.text({ label: "map place", column: savedBusinesses.placeId, maxLength: 255, describe: "The map's own id for the place. Kept by the record." }),
  },
  keptByDoors: { placeId: "set when it is shortlisted by its own door (savedBusinesses.ts), never passed" },
  create: { required: ["name", "relationship"] },
  update: {},
  display: { hide: { photoUrl: "the photo is shown, never its path", placeId: "the map's own id, ours" }, card: ["name", "relationship", "status", "rating"] },
  removable: { column: savedBusinesses.removedAt, why: "one he takes off his shortlist leaves every list; nothing is deleted (rule 5)" },
});

export const PARTNER_MESSAGE = defineEntity({
  name: "partner_message",
  label: "partner message",
  owner: "horizontal",
  table: partnershipMessages,
  idColumn: partnershipMessages.id,
  tenantColumn: partnershipMessages.senderBusinessId,
  changeKind: "partner_message_facts",
  labelField: "body", identity: [],
  facts: {
    partnershipId: fact.ref({ label: "partnership", column: partnershipMessages.partnershipId, to: "partner", describe: "The partnership it is in, by #id." }),
    body: fact.words({ label: "message", column: partnershipMessages.body, maxLength: WHOLE, notFor: [], describe: "The message as written." }),
  },
  create: { required: ["partnershipId", "body"] },
  update: {},
  display: { card: ["body"] },
});
