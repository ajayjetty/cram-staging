/**
 * HIS NOTES, ONE CONTRACT; THE CREW'S KEPT PAGES, ANOTHER (G3.15, 10-18). Horizontal: every business remembers things.
 *
 * NOTE: a note of his (remember writes it, forget archives it, a correction archives the old one with the new one's #id):
 * its words, what it is about (business, property, tenant, owner, contact, document, deal) and how he named that, the
 * record it is about by #id, and whether it stands (active) or is archived. Where it came from, its match key, who has it and
 * when a document last used it are the record's bookkeeping. The records it is also on (a deal, a client search, a tenant, a
 * building) are rows of their own (step 6, 10-19: NOTE_LINK below, table noteLinks; verticals/realestate/noteLinks.ts).
 *
 * NOTE_PAGE: a page the crew keeps in the same table, each of one kind (NOTE_PAGE_KINDS: his pinned profile, a
 * conversation's summary, the team and who holds what, an owner's limit and page, a listing check's answers, a support
 * thread's messages). Its words are the crew's working page, kept as its bookkeeping and never a line on the record of
 * changes (no fact he states); its label is its one fact. It is no record kind of the doors.
 *
 * Every write goes through NOTE_STORE or NOTE_PAGE_STORE (db.ts insertNote and updateNote are the note's door; each page
 * kind's own file writes its page through NOTE_PAGE_STORE). Nothing is deleted (rule 5).
 */
import { z } from "zod";
import { noteLinks, notes } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

/** active (it stands), archived (forgotten, or corrected by a newer version), deleted (his own delete: its words erased, the bare row kept). */
export const NOTE_STATUSES = ["active", "archived", "deleted"] as const;
/** How a knowledge entry came in (0130). */
export const KNOWLEDGE_MEDIA = ["text", "voice", "photo"] as const;
/** Who may see a knowledge entry (0130): private (his own chat only), internal (the default), publishable (on his yes). */
export const KNOWLEDGE_USAGES = ["private", "internal", "publishable"] as const;
export type KnowledgeUsage = typeof KNOWLEDGE_USAGES[number];
/** What a knowledge entry is about (0130): an open list, a word of his own is kept. */
export const KNOWLEDGE_KINDS = ["deal news", "space news", "market take", "client story", "business update", "photo", "personal"] as const;
/** The sensitivity flags Claude sets reading an entry at save time (0130), each its own typed column, with its words for him. */
export const SENSITIVITY_FLAGS = {
  clientConfidential: { column: "flagClientConfidential", words: "a client's or a deal's confidential matter" },
  dealTerms: { column: "flagDealTerms", words: "deal terms or rents that are not public" },
  personal: { column: "flagPersonal", words: "something personal" },
  complaint: { column: "flagComplaint", words: "a complaint" },
  opinionOfPerson: { column: "flagOpinionOfPerson", words: "an opinion about a person" },
  competitor: { column: "flagCompetitor", words: "something about a competitor" },
  profanity: { column: "flagProfanity", words: "strong language" },
  health: { column: "flagHealth", words: "health" },
  legal: { column: "flagLegal", words: "a legal matter" },
  money: { column: "flagMoney", words: "money" },
} as const;
export type SensitivityFlag = keyof typeof SENSITIVITY_FLAGS;
export const SENSITIVITY_KEYS = Object.keys(SENSITIVITY_FLAGS) as SensitivityFlag[];
/** The kinds of page the crew keeps in the notes table, by their status there: the one vocabulary, each writer's own. */
export const NOTE_PAGE_KINDS = { profile: "profile", summary: "summary", team: "team", ownerFile: "ownerfile", listingCheck: "listingcheck", support: "support" } as const;
const WHOLE = Number.MAX_SAFE_INTEGER;

export const NOTE = defineEntity({
  name: "note",
  label: "note",
  owner: "horizontal",
  table: notes,
  idColumn: notes.id,
  tenantColumn: notes.businessId,
  scope: { column: notes.status, values: NOTE_STATUSES },
  changeKind: "note_facts",
  labelField: "subjectLabel", identity: ["subjectLabel"],
  facts: {
    body: fact.words({ label: "note", column: notes.body, maxLength: WHOLE, notFor: [], describe: "The note, in his words." }),
    subjectType: fact.text({ label: "about", column: notes.subjectType, maxLength: 24, describe: "What it is about: business, property, tenant, owner, contact, document or deal." }),
    subjectLabel: fact.text({ label: "about whom", column: notes.subjectLabel, maxLength: 200, describe: "How he named what it is about." }),
    status: fact.enum({ label: "status", column: notes.status, vocabulary: NOTE_STATUSES, describe: "active, archived (forgotten or corrected), or deleted (by him: its words erased)." }),
    summary: fact.words({ label: "summary", column: notes.summary, maxLength: WHOLE, notFor: [], describe: "One line for what he told, in plain words." }),
    medium: fact.enum({ label: "came in as", column: notes.medium, vocabulary: KNOWLEDGE_MEDIA, describe: "How it came in: text, voice or photo." }),
    kind: fact.enum({ label: "kind", column: notes.kind, vocabulary: KNOWLEDGE_KINDS, open: "kind", describe: "What it is about." }),
    usage: fact.enum({ label: "use", column: notes.usage, vocabulary: KNOWLEDGE_USAGES, describe: "private (never outside his own chat), internal (reason, rank, remind; never sent or published) or publishable (approved by him for posts, emails, his website)." }),
    flagClientConfidential: fact.boolean({ label: "confidential", column: notes.flagClientConfidential, describe: "A client's or a deal's confidential matter." }),
    flagDealTerms: fact.boolean({ label: "deal terms", column: notes.flagDealTerms, describe: "Deal terms or rents that are not public." }),
    flagPersonal: fact.boolean({ label: "personal", column: notes.flagPersonal, describe: "Something personal." }),
    flagComplaint: fact.boolean({ label: "complaint", column: notes.flagComplaint, describe: "A complaint." }),
    flagOpinionOfPerson: fact.boolean({ label: "opinion of a person", column: notes.flagOpinionOfPerson, describe: "An opinion about a person." }),
    flagCompetitor: fact.boolean({ label: "competitor", column: notes.flagCompetitor, describe: "About a competitor." }),
    flagProfanity: fact.boolean({ label: "strong language", column: notes.flagProfanity, describe: "Strong language." }),
    flagHealth: fact.boolean({ label: "health", column: notes.flagHealth, describe: "Health." }),
    flagLegal: fact.boolean({ label: "legal", column: notes.flagLegal, describe: "A legal matter." }),
    flagMoney: fact.boolean({ label: "money", column: notes.flagMoney, describe: "Money." }),
    subjectKey: fact.text({ label: "about, as words", column: notes.subjectKey, maxLength: 200, describe: "What it is about as a match key from its words; empty for the business." }),
    source: fact.text({ label: "how it came in", column: notes.source, maxLength: 16, describe: "said (overheard), explicit (remember this) or manual (typed in)." }),
    lastUsedAt: fact.datetime({ label: "last used", column: notes.lastUsedAt, describe: "The last time a document used it." }),
    supersededBy: fact.integer({ label: "corrected by", column: notes.supersededBy, unit: "count", min: 1, describe: "The entry that corrected this one, by its #id." }),
    createdBy: fact.integer({ label: "said by", column: notes.createdBy, unit: "count", min: 1, describe: "The person who said it, by their login's id; none: the crew." }),
    assignedTo: fact.integer({ label: "with", column: notes.assignedTo, unit: "count", min: 1, describe: "Who a piece of work is given to, by their login's id." }),
    subjectId: fact.integer({ label: "about the record", column: notes.subjectId, unit: "count", min: 1, describe: "The record it is about, by its #id, with its kind; none: the business." }),
    usageApprovedAt: fact.datetime({ label: "approved for public use", column: notes.usageApprovedAt, describe: "When he said yes to its public use." }),
    usageApprovedBy: fact.integer({ label: "approved by", column: notes.usageApprovedBy, unit: "count", min: 1, describe: "Whose yes to public use it was, by their login's id." }),
    sensitivityReadAt: fact.datetime({ label: "read for sensitivity", column: notes.sensitivityReadAt, describe: "When Claude read it and set its sensitivity flags; none: never read, never publishable." }),
    publishOverrideAt: fact.datetime({ label: "made publishable", column: notes.publishOverrideAt, describe: "When he made a flagged entry publishable on his word." }),
    publishOverrideBy: fact.integer({ label: "made publishable by", column: notes.publishOverrideBy, unit: "count", min: 1, describe: "Whose word made it publishable, by their login's id." }),
    version: fact.integer({ label: "version", column: notes.version, unit: "count", min: 1, describe: "1 for a new entry; an edit is a new entry with the next version." }),
    photoOriginalId: fact.integer({ label: "his photo", column: notes.photoOriginalId, unit: "count", min: 1, describe: "His photo as he sent it, by its library #id." }),
    photoPublicId: fact.integer({ label: "public photo", column: notes.photoPublicId, unit: "count", min: 1, describe: "The copy for public use, location and camera details taken out, by its library #id." }),
    documentId: fact.integer({ label: "document kept", column: notes.documentId, unit: "count", min: 1, describe: "The document he said to keep in his knowledge, by its upload #id." }),
    extras: fact.object({ label: "other values", column: notes.extras, shape: z.object({}).catchall(z.object({ value: z.union([z.string(), z.number(), z.boolean(), z.null()]), unit: z.string().nullable(), raw: z.string().nullable() })), describe: "Every other value he gave, typed: {key: {value, unit, raw}}." }),
    deletedAt: fact.datetime({ label: "deleted", column: notes.deletedAt, describe: "His own delete: the words and photos erased, the bare row kept." }),
    deletedBy: fact.integer({ label: "deleted by", column: notes.deletedBy, unit: "count", min: 1, describe: "Whose delete it was, by their login's id." }),
  },
  // Kept by the knowledge's own doors (build-1031, the desk 10-30: keptByDoors): Claude reads each and never sets one.
  keptByDoors: Object.fromEntries(["subjectKey", "source", "lastUsedAt", "supersededBy", "createdBy", "assignedTo", "subjectId", "usageApprovedAt", "usageApprovedBy", "sensitivityReadAt", "publishOverrideAt", "publishOverrideBy", "version", "photoOriginalId", "photoPublicId", "documentId", "extras", "deletedAt", "deletedBy"].map((k) => [k, "kept by the knowledge's own doors (knowledge.ts, notes.ts), never passed"])),
  // The old JSON list of the records it is on (0058 moved it to noteLinks): kept, read by nothing.
  unread: [notes.oldLinks],
  create: { required: ["body"] },
  update: {},
  search: { exclude: {} },
});

export const NOTE_STORE = entityStore(NOTE);

export const NOTE_PAGE = defineEntity({
  name: "note_page",
  label: "kept page",
  owner: "horizontal",
  table: notes,
  idColumn: notes.id,
  tenantColumn: notes.businessId,
  scope: { column: notes.status, values: Object.values(NOTE_PAGE_KINDS) },
  changeKind: "note_page",
  labelField: "subjectLabel", identity: ["subjectLabel"],
  facts: {
    subjectLabel: fact.text({ label: "page", column: notes.subjectLabel, maxLength: 200, describe: "The page's name." }),
  },
  create: { required: [] },
  update: {},
});

export const NOTE_PAGE_STORE = entityStore(NOTE_PAGE);

/** Which page: its kind (its status in the table), what it is about and its key. */
export type PageKey = { status: string; subjectType: string; subjectKey: string };

/**
 * A KEPT PAGE'S ONE DOOR (G3.15): its words written over the page on file of that kind and key, through NOTE_PAGE_STORE,
 * or the page made when there is none. With `was` (the words it was read as), it is written only while the page still
 * holds them (checked under its row lock): false when another write came first, and nothing is saved. A refusal is thrown.
 */
export async function keepPage(businessId: number, page: PageKey & { subjectLabel: string | null }, body: string, opts: { was?: string | null; id?: number } = {}): Promise<boolean> {
  const { getDb } = await import("../../db");
  const { and, asc, eq } = await import("drizzle-orm");
  const { madeRow, wrote } = await import("../store");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const id = opts.id ?? (await db.select({ id: notes.id }).from(notes)
    .where(and(eq(notes.businessId, businessId), eq(notes.subjectType, page.subjectType), eq(notes.subjectKey, page.subjectKey), eq(notes.status, page.status)))
    .orderBy(asc(notes.id)).limit(1))[0]?.id;
  if (id == null) {
    if (opts.was != null) return false;
    madeRow(NOTE_PAGE_STORE, await NOTE_PAGE_STORE.add(businessId, { body, subjectType: page.subjectType, subjectKey: page.subjectKey, subjectLabel: page.subjectLabel, source: "said", status: page.status }));
    return true;
  }
  const want = opts.was === undefined ? undefined : opts.was ?? body;
  const w = await NOTE_PAGE_STORE.write(businessId, id, { body }, want === undefined ? {} : { onlyIf: (p) => (p.bookkeeping.body === want ? null : "the page was written by another turn first") });
  if (!w.ok && w.unmet) return false;
  return wrote(w);
}

/**
 * A NOTE ROW'S BOOKKEEPING MOVED (who has it), through the store of what it is: his note's (NOTE_STORE) or a kept
 * page's (NOTE_PAGE_STORE). False: not on file.
 */
export async function keepNoteColumns(businessId: number, row: { id: number; status: string }, values: Partial<typeof notes.$inferInsert>): Promise<boolean> {
  const { wrote } = await import("../store");
  const store = NOTE.covers({ status: row.status }) ? NOTE_STORE : NOTE_PAGE_STORE;
  return wrote(await store.write(businessId, row.id, values));
}

/**
 * ONE RECORD A NOTE IS ALSO ON (step 6, 10-19; table noteLinks): a deal, a client search, a tenant or a building, exactly one,
 * by its #id. Written by the note door's op link and unlink (verticals/realestate/noteLinks.ts); an untie is marked removed.
 */
export const NOTE_LINK = defineEntity({
  name: "note_link",
  label: "note's tie",
  owner: "horizontal",
  table: noteLinks,
  idColumn: noteLinks.id,
  tenantColumn: noteLinks.businessId,
  changeKind: "note_link",
  labelField: "position", identity: [],
  parent: { fact: "noteId", to: () => NOTE as unknown as EntityContract, read: "whole" },
  facts: {
    noteId: fact.ref({ label: "note", column: noteLinks.noteId, to: "note", describe: "The note, by #id." }),
    position: fact.integer({ label: "place", column: noteLinks.position, unit: "count", min: 0, describe: "Its place among the note's ties, from 0." }),
    dealId: fact.ref({ label: "deal", column: noteLinks.dealId, to: "deal", describe: "The deal it is on, by #id." }),
    searchId: fact.ref({ label: "client search", column: noteLinks.searchId, to: "search", describe: "The client search it is on, by #id." }),
    tenancyId: fact.ref({ label: "tenant", column: noteLinks.tenancyId, to: "tenancy", describe: "The tenant it is on, by #id." }),
    propertyId: fact.ref({ label: "building", column: noteLinks.propertyId, to: "property", describe: "The building it is on, by #id." }),
    contactId: fact.ref({ label: "contact", column: noteLinks.contactId, to: "contact", describe: "The contact it is on, by #id." }),
    listingId: fact.ref({ label: "space", column: noteLinks.listingId, to: "listing", describe: "The space it is on, by #id." }),
  },
  create: { required: ["noteId", "position"] },
  update: {},
  removable: { column: noteLinks.removedAt, why: "an untie is marked, never deleted (rule 5)" },
});
