/**
 * A FILE HE UPLOADED, ONE CONTRACT (G3.15, 10-18). Horizontal: every business keeps its files.
 *
 * Its file name, his own name for it, what kind of file Claude named it (the upload op name: code only stores it), the building and
 * the tenancy it is filed under (by #id), and a market export's row count under its heading row. Its text as read, its
 * fingerprint, where the original is kept, its type and size, and who uploaded it are the record's bookkeeping.
 *
 * Every write goes through UPLOAD_STORE (db.ts insertBusinessDocument and the file doors are its door). Nothing is deleted
 * (rule 5): a file he takes off is marked removed (removedAt) and every read leaves it out.
 */
import { desc, getTableColumns, sql } from "drizzle-orm";
import { z } from "zod";
import { businessDocuments } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";
import { entityView } from "../view";

/** How a file may come (D8, 0150): chat (sent with one of his messages), web (a screen), app (the phone's screens), email (his reports
 *  address, plan item d). */
export const UPLOAD_CAME_BY = ["chat", "web", "app", "email"] as const;
/** Where a report's coverage is from (0184, freshness.ts Coverage.from): the filters it prints, or worked out from its own rows. */
const COVERAGE_FROM = ["printed", "rows"] as const;
/** Its machinery: kept by the record and read by its own work, never said on a card or a line (rule 9). */
const MACHINERY = {
  mimeType: "the file's type, ours", fileKey: "where its original is kept, ours", contentHash: "its fingerprint, ours",
  uploadedBy: "a login's number, ours", conversationWroteAt: "the mark that a conversation wrote from it, ours",
  indexFailedAt: "when its passages last failed to index, ours", indexFailedPassages: "how many passages failed to index, ours",
  threadId: "the chat it was sent in, by its number, ours",
} as const;
const LOGIN = "a login's number, never a fact to find a file by";

export const UPLOAD = defineEntity({
  name: "upload",
  label: "file",
  owner: "horizontal",
  table: businessDocuments,
  idColumn: businessDocuments.id,
  tenantColumn: businessDocuments.businessId,
  changeKind: "upload_facts",
  labelField: "fileName", identity: ["fileName", "label"],
  // Its extracted text: read whole by its own readers (read_file, the index), never a fact, a filter or a change line (the desk 10-30).
  body: [businessDocuments.extractedText],
  facts: {
    fileName: fact.text({ label: "file name", column: businessDocuments.fileName, maxLength: 512, describe: "The file's name as it came." }),
    label: fact.text({ label: "name", column: businessDocuments.label, maxLength: 200, describe: "His own name for it, e.g. the Harrison lease." }),
    kind: fact.text({ label: "kind of file", column: businessDocuments.kind, maxLength: 48, describe: "What the file is, as Claude named it (the upload op name)." }),
    propertyId: fact.ref({ label: "building", column: businessDocuments.propertyId, to: "property", describe: "The building it is filed under, by #id." }),
    tenancyId: fact.ref({ label: "tenancy", column: businessDocuments.tenancyId, to: "tenancy", describe: "The tenancy it is filed under, by #id." }),
    pageCount: fact.integer({ label: "pages", column: businessDocuments.pageCount, unit: "count", min: 0, describe: "The file's own page count (a PDF's, as the PDF counts them), set when it came (L14)." }),
    rowsInFile: fact.integer({ label: "rows in the file", column: businessDocuments.rowsInFile, unit: "count", min: 0, describe: "A market export's rows under its heading row." }),
    // The program that read the file, whole (0079): no length is set on it, so a long program is never refused or cut.
    readCode: fact.text({ label: "program that read it", column: businessDocuments.readCode, maxLength: Number.MAX_SAFE_INTEGER, describe: "The Python program Claude wrote and ran to read this file, kept whole." }),
    readCodeSpaces: fact.integer({ label: "spaces its program read", column: businessDocuments.readCodeSpaces, unit: "count", min: 0, describe: "How many spaces of the file were stored from the read its program made." }),
    // THE FILE AS STORED (its original's type, size, place and fingerprint; who handed it over and how it came): set when it comes.
    mimeType: fact.text({ label: "file type", column: businessDocuments.mimeType, maxLength: 128, describe: "The file's type as it came (application/pdf...). Kept by the record." }),
    charCount: fact.integer({ label: "characters read", column: businessDocuments.charCount, unit: "count", min: 0, describe: "How many characters of text were read from it." }),
    fileKey: fact.text({ label: "stored original", column: businessDocuments.fileKey, maxLength: 512, describe: "Where its original is kept; none when storage was not set up when it came. Kept by the record." }),
    fileSize: fact.integer({ label: "size in bytes", column: businessDocuments.fileSize, unit: "count", min: 0, describe: "The original file's size, in bytes." }),
    contentHash: fact.text({ label: "fingerprint", column: businessDocuments.contentHash, maxLength: 64, describe: "The sha256 of its bytes: the same file handed over again is known, not stored twice. Kept by the record." }),
    uploadedBy: fact.integer({ label: "uploaded in the login of", column: businessDocuments.uploadedBy, unit: "count", min: 0, describe: "The person who uploaded it (a login); none: the crew, or before. Kept by the record." }),
    uploadedVia: fact.enum({ label: "came by", column: businessDocuments.uploadedVia, vocabulary: UPLOAD_CAME_BY, describe: "How it came: chat (sent with one of his messages), web, app or email; none: stored before 0150." }),
    chatSource: fact.enum({ label: "chat history from", column: businessDocuments.chatSource, vocabulary: ["ChatGPT", "Claude", "Gemini"], describe: "The assistant an imported chat history came from; none for any other file (item 2.8). Kept by the record." }),
    conversationWroteAt: fact.datetime({ label: "a conversation wrote from it", column: businessDocuments.conversationWroteAt, describe: "When a conversation turn of his last wrote with it opened (its background import holds nothing more from it). Kept by the record." }),
    // ITS INDEX'S FAILURE MARK (retrieval/index.ts): written by the indexer through the store's columns and read back by it to retry.
    indexFailedAt: fact.datetime({ label: "indexing failed at", column: businessDocuments.indexFailedAt, describe: "When its passages last failed to index; none when indexed. Kept by the record." }),
    indexFailedPassages: fact.integer({ label: "passages not indexed", column: businessDocuments.indexFailedPassages, unit: "count", min: 0, describe: "How many of its passages failed to index; none when all are. Kept by the record." }),
    readAfter: fact.datetime({ label: "read overnight from", column: businessDocuments.readAfter, describe: "A report or flyer waiting for his overnight read, by when it starts; none once it started, or when it was read at once." }),
    // A REPORT'S COVERAGE (0184, freshness.ts): typed, from the filters it prints or worked out in SQL from its own rows.
    reportDate: fact.date({ label: "report as of", column: businessDocuments.reportDate, precision: businessDocuments.reportDatePrecision, describe: "The day the report is as of, YYYY-MM-DD." }),
    coverageTowns: fact.list({ label: "towns it covers", column: businessDocuments.coverageTowns, item: z.string(), describe: "The towns the report covers." }),
    coverageTypes: fact.list({ label: "space uses it covers", column: businessDocuments.coverageTypes, item: z.string(), describe: "The space uses the report covers." }),
    coverageSfMin: fact.integer({ label: "smallest size it covers", column: businessDocuments.coverageSfMin, unit: "sq_ft", min: 0, describe: "The smallest space size the report covers, SF." }),
    coverageSfMax: fact.integer({ label: "largest size it covers", column: businessDocuments.coverageSfMax, unit: "sq_ft", min: 0, describe: "The largest space size the report covers, SF." }),
    // THE CHAT IT WAS SENT IN (tracker 21-25 T5, 0231): kept by the upload's own door (routers.ts addDocument), read by a read of it
    // started with no chat in scope (fileImport.ts chatOfUpload).
    threadId: fact.integer({ label: "sent in the chat", column: businessDocuments.threadId, unit: "count", min: 0, describe: "The conversation it was sent in, by its number; none: added outside a chat." }),
    coverageFrom: fact.enum({ label: "coverage from", column: businessDocuments.coverageFrom, vocabulary: COVERAGE_FROM, describe: "printed (the filters the report prints) or rows (worked out from its own rows)." }),
  },
  display: { hide: MACHINERY },
  // Its machinery is written with the work that moves it and kept on the record of changes, never said as a change of its own.
  cardLeavesOut: Object.keys(MACHINERY),
  create: { required: ["fileName"] },
  update: {},
  keptByDoors: { threadId: "kept by the upload's own door (routers.ts addDocument), never passed" },
  search: { exclude: { threadId: "the chat it was sent in, never a fact to find a file by", uploadedBy: LOGIN, charCount: "how much text was read, never a fact to find a file by", fileSize: "its size in bytes, never a fact to find a file by" } },
  removable: { column: businessDocuments.removedAt, why: "a file he takes off leaves every list and every reading; its original and its text are kept (rule 5)" },
});

export const UPLOAD_STORE = entityStore(UPLOAD);

/**
 * ON THE KNOWLEDGE SHELF (the owner, 10-23, D8; the rule of a chat picture, L112): a document sent with his words (uploadedVia chat)
 * is filed in the Library and is on the Knowledge shelf only while an active knowledge entry of his keeps it (notes.documentId, the
 * knowledge tool's keep on his word). Every other file, and every file stored before 0150 (none), is on it as before. The one rule:
 * the Knowledge screen, the Library, the kept line and what the phone line reads all take it from here, in SQL.
 */
// Every column named with its table: inside the subquery a bare "id" would be the entry's own (drizzle writes a view's columns bare).
export const ON_KNOWLEDGE_SHELF = sql<boolean>`("businessDocuments"."uploadedVia" is distinct from 'chat' or exists (select 1 from "notes" "kept" where "kept"."businessId" = "businessDocuments"."businessId" and "kept"."documentId" = "businessDocuments"."id" and "kept"."status" = 'active'))`;
/**
 * HIS FILES AS A LIST, NEVER WITH THEIR TEXT (Bug 284: a file's text is kept up to 600,000 characters, and a list that read it
 * took ten seconds). Both views leave the text out (refused in their columns when they are made); a reader that needs a
 * file's text reads that file alone (db.ts getBusinessDocumentOf, getBusinessDocumentTexts). Newest first, as he handed
 * them over (a file handed over again is the newest).
 */
const LIST = {
  leaveOut: [businessDocuments.extractedText],
  order: () => [desc(businessDocuments.createdAt)],
};

/** Each file's name, kind, size, his label, where its original is kept and what it is filed under (db.ts getBusinessDocumentRows). */
export const UPLOAD_ROWS = entityView(UPLOAD, {
  name: "files without their text", ...LIST,
  select: {
    id: businessDocuments.id, businessId: businessDocuments.businessId, fileName: businessDocuments.fileName,
    mimeType: businessDocuments.mimeType, charCount: businessDocuments.charCount, fileKey: businessDocuments.fileKey,
    fileSize: businessDocuments.fileSize, contentHash: businessDocuments.contentHash, label: businessDocuments.label,
    propertyId: businessDocuments.propertyId, tenancyId: businessDocuments.tenancyId, createdAt: businessDocuments.createdAt,
    kind: businessDocuments.kind, pageCount: businessDocuments.pageCount,
  },
  shape: (r) => r,
});

/** Each file's key, never its text: id, name, size, fingerprint, kind and when it came, so a new, changed or taken off file is known before any text is read (db.ts getBusinessDocumentKeys). */
export const UPLOAD_KEYS = entityView(UPLOAD, {
  name: "files by their keys", ...LIST,
  select: {
    id: businessDocuments.id, fileName: businessDocuments.fileName, charCount: businessDocuments.charCount,
    contentHash: businessDocuments.contentHash, createdAt: businessDocuments.createdAt, kind: businessDocuments.kind,
  },
  shape: (r) => r,
});

/** Files with their age on the database's own clock (now() less when each came), never their text (reportBatch.ts readsOfFiles). */
export const UPLOAD_AGES = entityView(UPLOAD, {
  name: "files with their age", leaveOut: LIST.leaveOut,
  select: {
    id: businessDocuments.id, fileName: businessDocuments.fileName, kind: businessDocuments.kind, createdAt: businessDocuments.createdAt,
    ageS: sql<number>`extract(epoch from (now() - ${businessDocuments.createdAt}))::float8`,
  },
  shape: (r) => r,
});

/**
 * THE PROGRAMS THAT READ HIS FILES (0079), newest first, never with the files' text: each file's id, its names and type, its
 * program and how many spaces were stored from the read it made (marketReportReader.ts: given to the next read of its kind).
 */
export const UPLOAD_READ_CODES = entityView(UPLOAD, {
  name: "files with the program that read them", ...LIST,
  select: {
    id: businessDocuments.id, fileName: businessDocuments.fileName, label: businessDocuments.label, mimeType: businessDocuments.mimeType,
    readCode: businessDocuments.readCode, readCodeSpaces: businessDocuments.readCodeSpaces,
  },
  shape: (r) => r,
});

/** ONE FILE WITH ITS TEXT, the read for a reader that needs the text: the whole row, asked by its id (db.ts getBusinessDocumentOf). */
export const UPLOAD_WITH_TEXT = entityView(UPLOAD, { name: "a file with its text", select: { ...getTableColumns(businessDocuments), onKnowledgeShelf: ON_KNOWLEDGE_SHELF }, shape: (r) => r });

/** The documents screen's list: each file with the first 200 characters of its text, cut in the database (db.ts getBusinessDocumentPreviews). */
export const UPLOAD_PREVIEWS = entityView(UPLOAD, {
  name: "files with their first lines", ...LIST,
  select: {
    id: businessDocuments.id, fileName: businessDocuments.fileName, mimeType: businessDocuments.mimeType,
    charCount: businessDocuments.charCount, createdAt: businessDocuments.createdAt, kind: businessDocuments.kind,
    preview: sql<string>`substr(${businessDocuments.extractedText}, 1, 200)`,
    uploadedVia: businessDocuments.uploadedVia, onKnowledgeShelf: ON_KNOWLEDGE_SHELF,
  },
  shape: (r) => r,
});
