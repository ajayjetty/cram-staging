/**
 * A DRAFT AND ITS ROWS, ONE CONTRACT EACH (the owner's spec 10-22, HORIZONTAL-ONE-WAY; migration 0102). Horizontal: every
 * business has pages, posts, emails, documents, pictures and reminders written for it.
 *
 * DRAFT: one version of something Claude wrote (its kind, its version and the version it revises, where it stands, its title,
 * its words, a page's address). A revision is a NEW record pointing back to the one it revises; the earlier one is marked
 * superseded, its words never written over. Where it stands moves only by the draft door (server/drafts.ts): made, held for his
 * yes, done once its action ran, superseded by a newer version.
 * DRAFT_LINK: one record the draft is about, by its typed id, exactly one per row.
 * DRAFT_BINDING: one bound figure of a living draft: the view, the row's id and the column it is read from every time it is shown.
 * DRAFT_FLAG: one figure the number check flagged (never a block).
 * DRAFT_ACTION: one real-world action run on his yes: who approved it, when, what went out, the result.
 *
 * Every write goes through these stores, by way of server/drafts.ts and server/draftAct.ts; nothing is deleted (rule 5). A draft
 * is a record kind read by query_records (draftViews.ts), its door read only: change_record never writes a draft, so a version is
 * never edited in place. Its rows are store-only.
 */
import { draftActions, draftBindings, draftFlags, draftLinks, draftRecipients, drafts } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";
import { DRAFTED_PLATFORMS } from "../../socialPlatforms";
import { recipientNow } from "../follows";
import { sql } from "drizzle-orm";

/** The kinds of draft: an open list in the column (a new kind is a new renderer, never a new tool); these are the ones rendered. */
export const DRAFT_KINDS = ["page", "post", "email", "document", "image", "reminder"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
/** EACH KIND OF DRAFT'S COLOUR AND ICON ON EVERY SCREEN (shared/looks.ts, the colour map, L110): typed, one place for drafts. */
export const DRAFT_LOOKS: Record<DraftKind, import("../../../shared/looks").DocLook> = {
  page: "marketing", post: "message", email: "message", document: "letter", image: "marketing", reminder: "message",
};
/** erased (0130): its words were erased because it used an entry of his knowledge that he deleted; the bare row stays. */
export const DRAFT_STATUSES = ["draft", "flagged", "held", "done", "superseded", "erased"] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];
/** The real-world actions a draft can have, each only on his yes. */
export const DRAFT_ACTIONS = ["send", "post", "publish", "schedule"] as const;
export type DraftActionName = (typeof DRAFT_ACTIONS)[number];
/** How a bound figure is written on the page. */
export const BINDING_FORMATS = ["number", "money", "date", "text"] as const;
export type BindingFormat = (typeof BINDING_FORMATS)[number];
export const FLAG_REASONS = ["not_read", "not_on_file", "no_address", "no_review_link", "no_recipient", "no_subject", "bad_recipient"] as const;
export const ACTION_OUTCOMES = ["done", "failed"] as const;
/** What an email is for: a message to the people named, a campaign to a list of his contacts, or a review ask. */
export const EMAIL_PURPOSES = ["message", "campaign", "review_ask"] as const;
export type EmailPurpose = (typeof EMAIL_PURPOSES)[number];

/** No length is put on his words (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const DRAFT = defineEntity({
  name: "draft",
  label: "draft",
  owner: "horizontal",
  table: drafts,
  idColumn: drafts.id,
  tenantColumn: drafts.businessId,
  changeKind: "draft",
  labelField: "title", identity: ["title"],
  facts: {
    // A document is no longer made as a draft (batch A, DECISIONS 1ac: a document is filled by code); a page and a post are, as today (1be).
    // Stored document drafts keep reading as they are (rule 18; the 2 on file, 1q).
    kind: fact.enum({ label: "kind", column: drafts.kind, vocabulary: DRAFT_KINDS, notMade: ["document"], describe: "What it is: page, post, email, image or reminder." }),
    version: fact.integer({ label: "version", column: drafts.version, unit: "count", min: 1, describe: "1 for a new draft; the version it revises plus one." }),
    previousDraftId: fact.ref({ label: "revises", column: drafts.previousDraftId, to: "draft", describe: "The version this one revises, by #id." }),
    status: fact.enum({ label: "status", column: drafts.status, vocabulary: DRAFT_STATUSES, describe: "draft, flagged (a figure was not in what was read), held for his yes, done, superseded by a newer version, or erased (it used something he told and then deleted)." }),
    title: fact.text({ label: "title", column: drafts.title, maxLength: WHOLE, describe: "Its title." }),
    content: fact.words({ label: "words", column: drafts.content, maxLength: WHOLE, notFor: [], describe: "The words as written, a bound figure by its marker." }),
    slug: fact.text({ label: "address", column: drafts.slug, maxLength: 120, describe: "A page's address, the same for every version of it." }),
    publishedAt: fact.datetime({ label: "published", column: drafts.publishedAt, describe: "When this version was published." }),
    supersededAt: fact.datetime({ label: "superseded", column: drafts.supersededAt, describe: "When a newer version took its place." }),
    platform: fact.enum({ label: "account", column: drafts.platform, vocabulary: DRAFTED_PLATFORMS, describe: "A post's account: facebook, instagram, twitter, google or yelp." }),
    purpose: fact.enum({ label: "for", column: drafts.purpose, vocabulary: EMAIL_PURPOSES, describe: "An email's purpose: message, campaign or review_ask." }),
    reviewSite: fact.text({ label: "review site", column: drafts.reviewSite, maxLength: 32, describe: "A review ask's site, as he names it (google, yelp, ...)." }),
    // Written with the version by the draft door (drafts.ts saveDraft), beside its facts.
    createdBy: fact.integer({ label: "written in the login of", column: drafts.createdBy, unit: "count", min: 0, describe: "The signed-in person whose turn wrote it (a login). Kept by the record." }),
    imageUrl: fact.text({ label: "picture", column: drafts.imageUrl, maxLength: WHOLE, describe: "A post's picture, drawn for it or his own photo: where it is kept; none when it has none." }),
  },
  display: { hide: { createdBy: "a login's number, ours", imageUrl: "where its picture is kept, ours; the picture is shown with the post" } },
  create: {
    required: ["kind", "version", "status", "content"],
    forbidden: {
      publishedAt: "a version is published only on his yes, by the draft door",
      supersededAt: "a version is superseded only when a newer one is made",
    },
  },
  update: {
    forbidden: {
      kind: "a draft is the kind it was written as; another kind is another draft",
      version: "a version keeps its number",
      previousDraftId: "a version revises the one it was made from",
      title: "a revision is a new version; the words of this one stay as written",
      content: "a revision is a new version; the words of this one stay as written",
      slug: "a page keeps its address across its versions",
      platform: "a post stays on the account it was written for; another account is another draft",
      purpose: "an email is what it was written as; another purpose is another draft",
      createdBy: "the login whose turn wrote this version",
      imageUrl: "a post's picture is kept with the version it was drawn for; another picture is another version",
    },
  },
  search: { exclude: { content: "a draft's words are read whole with it, never searched", createdBy: "a login's number, never a fact to find a draft by" } },
});
export const DRAFT_STORE = entityStore(DRAFT);

export const DRAFT_LINK = defineEntity({
  name: "draft_link",
  label: "draft's record",
  plural: "drafts' records",
  owner: "horizontal",
  table: draftLinks,
  idColumn: draftLinks.id,
  tenantColumn: draftLinks.businessId,
  changeKind: "draft_link",
  labelField: "draftId", identity: [],
  parent: { fact: "draftId", to: () => DRAFT as unknown as EntityContract, read: "whole" },
  facts: {
    draftId: fact.ref({ label: "draft", column: draftLinks.draftId, to: "draft", describe: "The draft, by #id." }),
    propertyId: fact.ref({ label: "building", column: draftLinks.propertyId, to: "property", describe: "A building it is about, by #id." }),
    listingId: fact.ref({ label: "space", column: draftLinks.listingId, to: "listing", describe: "A space it is about, by #id." }),
    contactId: fact.ref({ label: "contact", column: draftLinks.contactId, to: "contact", describe: "A person or company it is about or for, by #id." }),
    dealId: fact.ref({ label: "deal", column: draftLinks.dealId, to: "deal", describe: "A deal it is about, by #id." }),
    searchId: fact.ref({ label: "client search", column: draftLinks.searchId, to: "search", describe: "A client's search it is about, by #id." }),
    documentId: fact.ref({ label: "document", column: draftLinks.documentId, to: "document", describe: "A document of his it is about or carries, by #id." }),
    noteId: fact.ref({ label: "what you told", column: draftLinks.noteId, to: "note", describe: "An entry of his knowledge it used, by #id." }),
  },
  create: { required: ["draftId"] },
  update: { forbidden: { draftId: "a link stays on its draft" } },
  rules: [
    (f) => {
      const set = ["propertyId", "listingId", "contactId", "dealId", "searchId", "documentId", "noteId"].filter((k) => f[k] != null).length;
      return set === 1 ? null : "a draft's link names exactly one record.";
    },
  ],
});
export const DRAFT_LINK_STORE = entityStore(DRAFT_LINK as never);

export const DRAFT_BINDING = defineEntity({
  name: "draft_binding",
  label: "bound figure",
  owner: "horizontal",
  table: draftBindings,
  idColumn: draftBindings.id,
  tenantColumn: draftBindings.businessId,
  changeKind: "draft_binding",
  labelField: "marker", identity: ["marker"],
  parent: { fact: "draftId", to: () => DRAFT as unknown as EntityContract, read: "whole" },
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { marker: "the marker in the words, the draft's own machinery", extrasKey: "a column's own key" } },
  facts: {
    draftId: fact.ref({ label: "draft", column: draftBindings.draftId, to: "draft", describe: "The draft, by #id." }),
    marker: fact.text({ label: "marker", column: draftBindings.marker, maxLength: 64, describe: "The marker in the words, without its braces." }),
    viewName: fact.text({ label: "view", column: draftBindings.viewName, maxLength: 64, describe: "The view it is read from." }),
    rowId: fact.integer({ label: "row", column: draftBindings.rowId, unit: "count", min: 1, describe: "The row's #id in the view's own id column." }),
    columnName: fact.text({ label: "column", column: draftBindings.columnName, maxLength: 64, describe: "The view's column." }),
    extrasKey: fact.text({ label: "extras key", column: draftBindings.extrasKey, maxLength: 120, describe: "For an extras column: the key whose value is shown." }),
    format: fact.enum({ label: "format", column: draftBindings.format, vocabulary: BINDING_FORMATS, describe: "How the value is written: number, money, date or text." }),
  },
  create: { required: ["draftId", "marker", "viewName", "rowId", "columnName", "format"] },
  update: { forbidden: { draftId: "a binding stays on its draft", marker: "a version's bindings stay as made", viewName: "a version's bindings stay as made", rowId: "a version's bindings stay as made", columnName: "a version's bindings stay as made" } },
});
export const DRAFT_BINDING_STORE = entityStore(DRAFT_BINDING as never);

export const DRAFT_FLAG = defineEntity({
  name: "draft_flag",
  label: "flagged figure",
  owner: "horizontal",
  table: draftFlags,
  idColumn: draftFlags.id,
  tenantColumn: draftFlags.businessId,
  changeKind: "draft_flag",
  labelField: "figure", identity: ["figure"],
  parent: { fact: "draftId", to: () => DRAFT as unknown as EntityContract, read: "whole" },
  facts: {
    draftId: fact.ref({ label: "draft", column: draftFlags.draftId, to: "draft", describe: "The draft, by #id." }),
    figure: fact.text({ label: "figure", column: draftFlags.figure, maxLength: 120, describe: "The figure as written, or a binding's marker." }),
    reason: fact.enum({ label: "why", column: draftFlags.reason, vocabulary: FLAG_REASONS, describe: "not_read: in no record read this turn; not_on_file: a binding's record or value is not on file; no_address: a recipient has no email on file; no_recipient: an email with no one to go to yet; no_subject: an email with no subject yet; bad_recipient: a recipient passed that is not a contact on file or an email address (F7/10)." }),
  },
  create: { required: ["draftId", "figure", "reason"] },
  update: {},
});
export const DRAFT_FLAG_STORE = entityStore(DRAFT_FLAG as never);

export const DRAFT_ACTION = defineEntity({
  name: "draft_action",
  label: "action on a draft",
  owner: "horizontal",
  table: draftActions,
  idColumn: draftActions.id,
  tenantColumn: draftActions.businessId,
  changeKind: "draft_action",
  labelField: "action", identity: [],
  parent: { fact: "draftId", to: () => DRAFT as unknown as EntityContract, read: "whole" },
  facts: {
    draftId: fact.ref({ label: "draft", column: draftActions.draftId, to: "draft", describe: "The draft, by #id." }),
    action: fact.enum({ label: "action", column: draftActions.action, vocabulary: DRAFT_ACTIONS, describe: "send, post, publish or schedule." }),
    heldTaskId: fact.ref({ label: "waiting item", column: draftActions.heldTaskId, to: "task", describe: "The waiting item his yes answered, by #id." }),
    approvedBy: fact.integer({ label: "approved by", column: draftActions.approvedBy, unit: "count", min: 1, describe: "The signed-in person whose yes ran it, by id." }),
    approvedAt: fact.datetime({ label: "approved", column: draftActions.approvedAt, describe: "When his yes came." }),
    wentOut: fact.words({ label: "what went out", column: draftActions.wentOut, maxLength: WHOLE, notFor: [], describe: "What went out, whole." }),
    outcome: fact.enum({ label: "outcome", column: draftActions.outcome, vocabulary: ACTION_OUTCOMES, describe: "done or failed." }),
    result: fact.words({ label: "result", column: draftActions.result, maxLength: WHOLE, notFor: [], describe: "The result in the sender's own words." }),
  },
  create: { required: ["draftId", "action", "outcome"] },
  update: { forbidden: { draftId: "an action stays on its draft", action: "an action is what it was" } },
});
export const DRAFT_ACTION_STORE = entityStore(DRAFT_ACTION as never);

export const DRAFT_RECIPIENT = defineEntity({
  name: "draft_recipient",
  label: "email's recipient",
  owner: "horizontal",
  table: draftRecipients,
  // RC1, the owner 10-23: no copies. While the draft has not gone (draft, flagged, held), its recipient as their contact holds them now,
  // by its #id; once done or replaced, as it was.
  follows: (() => {
    const open = sql`(select ${drafts.status} from ${drafts} where ${drafts.id} = ${draftRecipients.draftId}) in ('draft', 'flagged', 'held')`;
    return { name: recipientNow(draftRecipients.contactId, draftRecipients.businessId, "name", draftRecipients.name, open), email: recipientNow(draftRecipients.contactId, draftRecipients.businessId, "email", draftRecipients.email, open) };
  })(),
  idColumn: draftRecipients.id,
  tenantColumn: draftRecipients.businessId,
  changeKind: "draft_recipient",
  labelField: "name", identity: ["name"],
  parent: { fact: "draftId", to: () => DRAFT as unknown as EntityContract, read: "whole" },
  facts: {
    draftId: fact.ref({ label: "draft", column: draftRecipients.draftId, to: "draft", describe: "The draft, by #id." }),
    position: fact.integer({ label: "place", column: draftRecipients.position, unit: "count", min: 0, describe: "Its place among the email's recipients, from 0." }),
    contactId: fact.ref({ label: "contact", column: draftRecipients.contactId, to: "contact", describe: "The contact, by #id, when on file." }),
    name: fact.text({ label: "name", column: draftRecipients.name, maxLength: WHOLE, describe: "Their name as drafted." }),
    // Read through its contact while the draft waits (follows above); once gone, as it went: a copy of the contact's email (Rule 5).
    email: { ...fact.text({ label: "email", column: draftRecipients.email, maxLength: 320, describe: "Their address as drafted; none when not on file." }), copyOf: "contact.email" },
  },
  create: { required: ["draftId", "position"] },
  update: { forbidden: { draftId: "a recipient stays on its draft" } },
});
export const DRAFT_RECIPIENT_STORE = entityStore(DRAFT_RECIPIENT as never);

/** The draft's own rows, for the registry (store-only: no record kind of the doors; read with their draft). */
export const DRAFT_CHILD_ENTITIES: EntityContract[] = [DRAFT_LINK, DRAFT_BINDING, DRAFT_FLAG, DRAFT_ACTION, DRAFT_RECIPIENT] as unknown as EntityContract[];
