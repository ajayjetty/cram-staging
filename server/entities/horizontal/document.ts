/**
 * A DOCUMENT HE HANDS A CLIENT, ONE CONTRACT (G3.15, 10-18). Horizontal: every business makes documents (a letter, a
 * survey, a flyer, a PDF made in the sandbox).
 *
 * Its title, what kind of document it is, where it stands (draft, ready, needs_owner, failed, withdrawn, superseded), and
 * the building and the deal it was made on, by #id. Its other typed columns (its stored file, the search, tenancy, form
 * and upload it was made from, when it was withdrawn, replaced or superseded and by which, the hold it is under and who
 * released or shared it), its sections (the composed document as rendered), its share slug, its PDF and who asked for it
 * are the record's bookkeeping; a trade's own values of it are that trade's typed tables (step 6, 10-19: the brokerage's
 * are verticals/realestate/entities/documentParts.ts). Its old JSON (`oldInputs`) and its enrichment are kept, read by
 * nothing.
 *
 * Every write goes through DOCUMENT_STORE (db.ts insertDeliverable, updateDeliverable and updateDeliverableIfStatus are its
 * door; the document door's supersede in records). Nothing is deleted (rule 5): one taken back is marked withdrawn.
 */
import { documentTitle } from "../../../shared/noDashes";
import { asc, desc, getTableColumns } from "drizzle-orm";
import { deliverableLegalFlags, deliverables } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { DRAWN_VERSIONS, TEMPLATE_KEYS } from "../../design/templates";
import { entityStore } from "../store";
import { entityView } from "../view";

export const DOCUMENT_STATUSES = ["draft", "ready", "needs_owner", "failed", "withdrawn", "superseded"] as const;

/** No length is put on what it keeps (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
/** Its machinery: kept by the record and read by its own work, never said on a card or a line (rule 9). */
const MACHINERY = {
  fileKey: "where its file is kept, ours", slug: "its link's own part, ours; the link is opened from its card", pdfUrl: "where its PDF is kept, ours",
  sharedById: "a login's number, ours", releasedById: "a login's number, ours", createdBy: "a login's number, ours",
  withdrawnFrom: "the status it is put back to, ours", supersededFrom: "the status it is put back to, ours",
} as const;
const MADE_FROM = "set when it is made, by the work that makes it";
const STANDS = "moved by the work that withdraws, replaces, holds, shares or releases it (its own door)";
const LOGIN = "a login's number, never a fact to find a document by";

import { documentKindWords } from "./documentKindWords";
export const DOCUMENT = defineEntity({
  name: "document",
  label: "document",
  owner: "horizontal",
  table: deliverables,
  idColumn: deliverables.id,
  tenantColumn: deliverables.businessId,
  changeKind: "document_facts",
  labelField: "title", identity: ["title"],
  // A DOCUMENT'S TITLE NAMES WHAT FOLLOWS (the owner 11-05): "Letter of intent: Client, 12 Main Street Suite 100", never a dash.
  // A title already read once (db.ts reads it through the same rule) keeps its one colon; any dash left is a comma.
  labelSaid: (v) => documentTitle(v),
  // Its old JSON (`inputs`) and its enrichment: kept on file, nothing writes or reads either (drizzle/schema.ts).
  unread: [deliverables.oldInputs, deliverables.enrichment],
  // Its rendered page: read whole by its own readers (the page, the PDF, the gate), never a fact, a filter or a change line (the desk 10-30).
  body: [deliverables.sections],
  // ITS KIND IS OUR CODE ("loi", "availability_survey"): said in plain words on every card and line (the owner 10-24: "kind of document:
  // loi" on its card; "show the document type in plain words"), by the trade's own words for its kinds (documentKindWords.ts).
  // ITS STATUS COUNTS ITS BLANKS (B1, the owner's build-1030: a letter with 12 blanks was said "ready"): a ready document with blanks
  // still empty is said "<n> still blank", by its typed count (blanksLeft); its stored status stays ready, so its link opens.
  display: { said: { kind: (v) => documentKindWords(v) }, saidWith: { status: (v, f) => (v === "ready" && typeof f.blanksLeft === "number" && f.blanksLeft > 0 ? `${f.blanksLeft} still blank` : null) },
    hide: { blanksLeft: "said with its status", ...MACHINERY } },
  // Its machinery is written with the work that moves it and kept on the record of changes, never said as a change of its own.
  cardLeavesOut: Object.keys(MACHINERY),
  facts: {
    title: fact.text({ label: "title", column: deliverables.title, maxLength: 255, describe: "The document's title." }),
    kind: fact.text({ label: "kind of document", column: deliverables.kind, maxLength: 32, describe: "What kind of document it is, e.g. availability_survey, flyer, loi." }),
    // THE TEMPLATE IT IS DRAWN WITH (2.12, 0232): classic / 2026-11 for every one made before; another only on his word.
    drawnTemplate: fact.enum({ label: "design", column: deliverables.drawnTemplate, vocabulary: TEMPLATE_KEYS, describe: "The design it is drawn with." }),
    drawnVersion: fact.enum({ label: "design version", column: deliverables.drawnVersion, vocabulary: DRAWN_VERSIONS, describe: "The version of that design." }),
    status: fact.enum({ label: "status", column: deliverables.status, vocabulary: DOCUMENT_STATUSES, describe: "draft, ready, needs_owner, failed, withdrawn or superseded.",
      // On a card, by the typed value, in his words (L110: "status: needs owner").
      said: { draft: "a draft", ready: "ready", needs_owner: "waiting for your look", failed: "could not be made", withdrawn: "taken off the shelf", superseded: "replaced by a newer copy" } }),
    propertyId: fact.ref({ label: "building", column: deliverables.propertyId, to: "property", describe: "The building it is about, by #id." }),
    dealId: fact.ref({ label: "deal", column: deliverables.dealId, to: "deal", describe: "The deal it was made on, by #id." }),
    listingId: fact.ref({ label: "space", column: deliverables.listingId, to: "market_listing", describe: "The listing on the market it is about, by #id: its deal's, linked when it is made." }),
    contactId: fact.ref({ label: "client", column: deliverables.contactId, to: "contact", describe: "His client it is for, by contact #id: its deal's client, linked when it is made." }),
    // OUT OF DATE, SAID ON ITS CARD (L153): when its deal changed after it was made; its status stays ready (its link opens). Make it again.
    blanksLeft: fact.integer({ label: "still blank", column: deliverables.blanksLeft, unit: "count", min: 0, describe: "How many of its blanks are still empty, counted from its paper when its blanks are written. Kept by the record." }),
    outOfDateAt: fact.datetime({ label: "out of date since", column: deliverables.outOfDateAt, describe: "When its deal changed after it was made: fill it again for a letter on the deal as it is now. Kept by the record." }),
    // ITS STORED FILE (a letter, a form, a packet, an addendum, a PDF made in the sandbox): served from it rather than rendered from its sections.
    fileKey: { ...fact.text({ label: "stored file", column: deliverables.fileKey, maxLength: WHOLE, describe: "Where its stored file is kept, when it is served from a file. Kept by the record." }), ownOf: "where the document's own made file is kept; an upload's or a form's is that file's own" },
    fileName: { ...fact.text({ label: "file name", column: deliverables.fileName, maxLength: WHOLE, describe: "Its stored file's own name, as it downloads." }), ownOf: "the name the document's own stored file downloads as; an upload's or a form's file name is that file's own" },
    // THE RECORDS IT WAS BUILT FROM, BY #ID (step 6), beside its building, deal, space and client above.
    searchId: fact.ref({ label: "client search", column: deliverables.searchId, to: "client_search", describe: "The client search it was made for (a survey, a client page), by #id." }),
    tenancyId: fact.ref({ label: "tenancy", column: deliverables.tenancyId, to: "tenancy", describe: "The tenancy a tenant letter is for, by #id." }),
    templateId: fact.ref({ label: "form", column: deliverables.templateId, to: "template", describe: "The form it was filled on, by #id." }),
    fromUploadId: fact.ref({ label: "made from the file", column: deliverables.fromUploadId, to: "upload", describe: "The upload its figures were read from (a flyer from a brochure on file), by #id." }),
    clientName: { ...fact.text({ label: "made for", column: deliverables.clientName, maxLength: WHOLE, describe: "Who it was made for, by name, as printed on it (a survey's cover); none for a stand-in." }), ownOf: "as printed on this document" },
    // WHERE IT STANDS, EACH PART ITS OWN COLUMN (step 6): moved by the work that withdraws, replaces, supersedes, holds, shares and releases it.
    withdrawnFrom: fact.enum({ label: "status before it was taken off", column: deliverables.withdrawnFrom, vocabulary: DOCUMENT_STATUSES, describe: "The status it had when it was taken off the shelf. Kept by the record." }),
    withdrawnAt: fact.datetime({ label: "taken off the shelf", column: deliverables.withdrawnAt, describe: "When it was taken off the shelf." }),
    replacedAt: fact.datetime({ label: "replaced by a newer run", column: deliverables.replacedAt, describe: "When a newer run replaced it (an owner statement, a reconciliation's statements); which ones are its replaced_by links." }),
    supersededById: fact.ref({ label: "replaced by", column: deliverables.supersededById, to: "document", describe: "The newer document that replaces it, by #id." }),
    supersededFrom: fact.enum({ label: "status before it was replaced", column: deliverables.supersededFrom, vocabulary: DOCUMENT_STATUSES, describe: "The status it had when it was marked replaced. Kept by the record." }),
    supersededAt: { ...fact.datetime({ label: "marked replaced", column: deliverables.supersededAt, describe: "When it was marked replaced by a newer document." }), ownOf: "when this document was marked replaced; another record's is its own" },
    heldUntilShared: fact.boolean({ label: "yours until sent or shared", column: deliverables.heldUntilShared, describe: "true for a letter, form or packet that is his alone until his approved email to it goes or he shares its link." }),
    sharedAt: fact.datetime({ label: "sent or shared", column: deliverables.sharedAt, describe: "When it was sent or its link shared." }),
    sharedById: fact.integer({ label: "sent or shared in the login of", column: deliverables.sharedById, unit: "count", min: 0, describe: "The login that sent or shared it. Kept by the record." }),
    offMarket: fact.boolean({ label: "asks the reader's name first", column: deliverables.offMarket, describe: "true on an off-market deal: its link asks the reader's name first; each name typed is an acknowledgment row." }),
    // THE GATE'S HOLD (deliverables/publish.ts), each part its own column; its legal flags are documentLegalFlag rows.
    heldForOwner: fact.boolean({ label: "held for your look", column: deliverables.heldForOwner, describe: "true when the gate held it for his look because it repeats a confidential file of his." }),
    heldSaid: fact.words({ label: "why it is held", column: deliverables.heldSaid, maxLength: WHOLE, notFor: [], describe: "Why it is held, in the words the gate wrote." }),
    gateHeldUntilShared: fact.boolean({ label: "held by rule until sent or shared", column: deliverables.gateHeldUntilShared, describe: "true for a survey the gate held by rule only until he sends or shares it." }),
    releasedById: fact.integer({ label: "released in the login of", column: deliverables.releasedById, unit: "count", min: 0, describe: "The login whose yes released it. Kept by the record." }),
    releasedAt: fact.datetime({ label: "released", column: deliverables.releasedAt, describe: "When his yes released it." }),
    slug: { ...fact.text({ label: "share link", column: deliverables.slug, maxLength: 64, describe: "Its public share link's own part, the link the broker sends a client. Kept by the record." }), ownOf: "this document's own share link; a page's address is that page's own" },
    pdfUrl: fact.text({ label: "PDF", column: deliverables.pdfUrl, maxLength: WHOLE, describe: "Where its PDF is kept. Kept by the record." }),
    createdBy: fact.integer({ label: "asked for in the login of", column: deliverables.createdBy, unit: "count", min: 0, describe: "The person who asked for it (a login); none: the crew, or before. Kept by the record." }),
  },
  keptByDoors: { drawnTemplate: "set by the draw door (design/render.ts) from his word on a design, never passed", drawnVersion: "set with its template by the draw door, never passed" },
  create: { required: ["title", "kind"] },
  // ITS LINKS (build-1031 Rule 1C, the desk's ruling 10-30): a document is always about his client, a deal, a building or a space; a blank
  // form he keeps as a template is about none.
  links: { required: [["contactId", "dealId", "propertyId", "listingId"]], exempt: { fact: "kind", values: ["form", "availability_survey"], why: "a blank form he keeps as a template is about no client or space; a survey's places are its rows, every one, and it is on its client's search and deal when it has them (the desk's ruling 11-02: no one place is picked by code)" } },
  update: { forbidden: { status: "where a document stands moves by the work that makes, sends, replaces or withdraws it", outOfDateAt: "kept by the record when its deal changes after it was made", blanksLeft: "counted from its paper when its blanks are written",
    ...Object.fromEntries(["fileKey", "fileName", "searchId", "tenancyId", "templateId", "fromUploadId", "clientName"].map((k) => [k, MADE_FROM])),
    ...Object.fromEntries(["withdrawnFrom", "withdrawnAt", "replacedAt", "supersededById", "supersededFrom", "supersededAt", "heldUntilShared", "sharedAt", "sharedById",
      "offMarket", "heldForOwner", "heldSaid", "gateHeldUntilShared", "releasedById", "releasedAt", "slug", "pdfUrl", "createdBy"].map((k) => [k, STANDS])) } },
  search: { exclude: { sharedById: LOGIN, releasedById: LOGIN, createdBy: LOGIN } },
});

export const DOCUMENT_STORE = entityStore(DOCUMENT);

/** A LEGAL FLAG ON A DOCUMENT AS ITS HOLD READS IT (step 6, 10-19; 0067): written by deliverables/publish.ts with the document's hold. */
export const DOCUMENT_LEGAL_FLAG = defineEntity({
  name: "documentLegalFlag", label: "legal flag on a document", plural: "legal flags on a document", owner: "horizontal",
  table: deliverableLegalFlags, idColumn: deliverableLegalFlags.id, tenantColumn: deliverableLegalFlags.businessId,
  changeKind: "document_legal_flag", labelField: "match", identity: [],
  parent: { fact: "deliverableId", to: () => DOCUMENT as unknown as EntityContract, read: "whole" },
  facts: {
    deliverableId: fact.ref({ label: "document", column: deliverableLegalFlags.deliverableId, to: "document", describe: "The document, by #id." }),
    position: fact.integer({ label: "place", column: deliverableLegalFlags.position, unit: "count", min: 0, describe: "Its place, from 0." }),
    match: fact.words({ label: "phrase", column: deliverableLegalFlags.match, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "The phrase flagged, as it appears." }),
    category: fact.text({ label: "kind", column: deliverableLegalFlags.category, maxLength: Number.MAX_SAFE_INTEGER, describe: "The kind of rule." }),
    why: fact.words({ label: "why", column: deliverableLegalFlags.why, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "Why, in plain words." }),
    suggestion: fact.words({ label: "suggestion", column: deliverableLegalFlags.suggestion, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "What to say instead." }),
    severity: fact.enum({ label: "how serious", column: deliverableLegalFlags.severity, vocabulary: ["block", "warn", "note"] as const, describe: "block, warn or note." }),
    removedAt: fact.datetime({ label: "taken off", column: deliverableLegalFlags.removedAt, describe: "When a rewrite of its document took it off (kept, never deleted)." }),
  },
  create: { required: ["deliverableId", "position", "match", "category", "why"], forbidden: { removedAt: "taken off when its document's flags are written again; kept, never deleted (rule 5)" } },
  update: {},
});

// ── Its named views (entities/view.ts): the reads its screens need, each in its own shape, this business's alone ──

/** A document's row as it is kept, its old JSON and its enrichment left out (db.ts DOCUMENT_COLUMNS). */
const { oldInputs: _oldInputs, enrichment: _enrichment, ...DOCUMENT_ROW } = getTableColumns(deliverables);
const NEWEST_FIRST = () => [desc(deliverables.id)];

/** Every document, its whole row, newest first (db.ts getDeliverablesByBusinessId; draftChanges.ts, one by its id or link). */
export const DOCUMENT_ROWS = entityView(DOCUMENT, { name: "documents", select: DOCUMENT_ROW, order: NEWEST_FIRST, shape: (r) => r });

/** Each document's kind, title, link, where it stands and the client search it was made for (clientsScreen.ts readClients). */
export const DOCUMENT_SEARCHES = entityView(DOCUMENT, {
  name: "documents by their search",
  select: { id: deliverables.id, kind: deliverables.kind, title: deliverables.title, slug: deliverables.slug, status: deliverables.status, searchId: deliverables.searchId },
  shape: (r) => r,
});

/** Who made each document and when, newest first (teamActivity.ts whatPeopleDid). */
export const DOCUMENTS_MADE = entityView(DOCUMENT, {
  name: "documents by who made them",
  select: { userId: deliverables.createdBy, title: deliverables.title, at: deliverables.createdAt },
  order: () => [desc(deliverables.createdAt)],
  shape: (r) => r,
});

/** The documents with their hold as the gate wrote it, newest first (docWork.ts heldDocs). */
export const DOCUMENT_HOLDS = entityView(DOCUMENT, {
  name: "documents with their hold",
  select: {
    id: deliverables.id, title: deliverables.title, kind: deliverables.kind, slug: deliverables.slug,
    heldForOwner: deliverables.heldForOwner, heldSaid: deliverables.heldSaid, gateHeldUntilShared: deliverables.gateHeldUntilShared,
  },
  order: NEWEST_FIRST,
  shape: (r) => r,
});

/** Each document with the records it was made on and when, newest first (documentSources.ts outOfDateDocuments). */
export const DOCUMENT_MADE_ON = entityView(DOCUMENT, {
  name: "documents with what they were made on",
  select: {
    id: deliverables.id, kind: deliverables.kind, title: deliverables.title, createdAt: deliverables.createdAt,
    dealId: deliverables.dealId, searchId: deliverables.searchId, status: deliverables.status,
  },
  order: NEWEST_FIRST,
  shape: (r) => r,
});

/** The legal flags on documents: each one's phrase and why, each document's in order (docWork.ts legalFlagsOf). */
export const DOCUMENT_LEGAL_FLAGS = entityView(DOCUMENT_LEGAL_FLAG, {
  name: "legal flags",
  select: { deliverableId: deliverableLegalFlags.deliverableId, match: deliverableLegalFlags.match, why: deliverableLegalFlags.why },
  order: () => [asc(deliverableLegalFlags.deliverableId), asc(deliverableLegalFlags.position)],
  shape: (r) => r,
});
