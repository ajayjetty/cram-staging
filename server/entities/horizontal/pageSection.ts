/**
 * ONE ORDERED PART OF A PIECE, ONE KIND (2.12, desk 1fy item 6; IMPACT-2.12 "templates and sections are registry records", 1dt). Horizontal:
 * every business's website, pages and posts, documents and print designs are made of these. Its owner by kind and #id, its place, its
 * library kind, its heading and words; its items (pageSectionItems), each part typed as stored; its records by #id (pageSectionRefs),
 * resolved at render through the one resolver. Code draws it by the owner's template (design/templates.ts); Claude picks a kind, its place,
 * its refs and its words, and never writes a value: every figure is a slot filled from a record (postFigures.ts).
 *
 * Every write goes through PAGE_SECTION_STORE (D9: inserts into pageSections elsewhere, 0). Nothing is deleted (rule 5): a section he takes
 * off, or one whose owner is taken off, is marked removed with the owner's change key, and every read leaves it out.
 */
import { z } from "zod";
import { pageSectionItems, pageSectionRefs, pageSections } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const WHOLE = Number.MAX_SAFE_INTEGER;

/** What a section belongs to (1dt: design is one more owner). */
export const SECTION_OWNERS = ["website", "page", "document", "design"] as const;

/**
 * THE LIBRARY'S KINDS (IMPACT-2.12 section 4): the 25 old kinds mapped (14 PageBlock, 11 MicrositeSection), none dropped, and the new
 * ones. `raw` is for old rows only and is never offered to Claude.
 */
export const LIBRARY_KINDS = [
  // From PageBlock (pageDesign.ts) and MicrositeSection (micrositeSections.ts), by the mapping.
  "hero", "facts", "terms", "table", "text", "features", "gallery", "cards", "faq", "map", "contact", "disclaimer", "form", "raw",
  "services", "pricing", "stats", "testimonials", "schedule", "cta",
  // New, with no old kind.
  "about", "team", "listings", "blog_index", "blog_post", "cover", "space_details", "photos", "location",
] as const;
export const OFFERED_KINDS = LIBRARY_KINDS.filter((k) => k !== "raw");

/** The kinds of record a section shows by #id (the build lane on slice 1, rule 4): the resolver switches on this type, never a free string. `found` is an item of the kept read of his sources (tracker W1). */
export const SECTION_REF_KINDS = ["media", "review", "market_listing", "found"] as const;

export const PAGE_SECTION = defineEntity({
  name: "page_section",
  label: "section",
  owner: "horizontal",
  table: pageSections,
  idColumn: pageSections.id,
  tenantColumn: pageSections.businessId,
  changeKind: "page_section",
  labelField: "heading", identity: [],
  facts: {
    ownerKind: fact.enum({ label: "part of", column: pageSections.ownerKind, vocabulary: SECTION_OWNERS, describe: "What it is a part of: website, page, document or design." }),
    ownerId: fact.integer({ label: "part of #", column: pageSections.ownerId, unit: "count", min: 1, describe: "That website's, page's, document's or design's #id." }),
    position: fact.integer({ label: "place", column: pageSections.position, unit: "count", min: 0, describe: "Its place in its piece, from 0." }),
    kind: fact.enum({ label: "kind of section", column: pageSections.kind, vocabulary: LIBRARY_KINDS, describe: "Its kind in the section library." }),
    heading: fact.words({ label: "heading", column: pageSections.heading, maxLength: WHOLE, notFor: [], describe: "Its heading, when it has one." }),
    words: fact.words({ label: "words", column: pageSections.words, maxLength: WHOLE, notFor: [], describe: "Its words; a figure in them is a slot filled from a record." }),
  },
  create: { required: ["ownerKind", "ownerId", "position", "kind"] },
  update: { forbidden: { ownerKind: "a section stays in its piece", ownerId: "a section stays in its piece" } },
  removable: { column: pageSections.removedAt, why: "a section he takes off, or one whose piece is taken off, leaves every read; nothing is deleted (rule 5)" },
});

export const PAGE_SECTION_STORE = entityStore(PAGE_SECTION);

/** ONE ITEM OF A SECTION, EACH PART TYPED AS STORED: a feature, a term, a table row, a card, a question, a tier, a stat, a quote, an event, a photo, a form field. */
export const PAGE_SECTION_ITEM = defineEntity({
  name: "page_section_item",
  label: "section item",
  owner: "horizontal",
  table: pageSectionItems,
  idColumn: pageSectionItems.id,
  tenantColumn: pageSectionItems.businessId,
  changeKind: "page_section_item",
  labelField: "title", identity: [],
  parent: { fact: "sectionId", to: () => PAGE_SECTION as unknown as EntityContract, read: "whole" },
  facts: {
    sectionId: fact.ref({ label: "section", column: pageSectionItems.sectionId, to: "page_section", describe: "The section it is in, by #id." }),
    position: fact.integer({ label: "place", column: pageSectionItems.position, unit: "count", min: 0, describe: "Its place in the section, from 0." }),
    title: fact.words({ label: "title", column: pageSectionItems.title, maxLength: WHOLE, notFor: [], describe: "Its title or name." }),
    detail: fact.words({ label: "detail", column: pageSectionItems.detail, maxLength: WHOLE, notFor: [], describe: "Its words under the title." }),
    label: fact.words({ label: "label", column: pageSectionItems.label, maxLength: WHOLE, notFor: [], describe: "A fact's or a stat's label." }),
    value: fact.words({ label: "value", column: pageSectionItems.value, maxLength: WHOLE, notFor: [], describe: "A fact's or a stat's value, as stored (old rows)." }),
    was: fact.words({ label: "was", column: pageSectionItems.was, maxLength: WHOLE, notFor: [], describe: "A term's earlier value, as stored." }),
    q: fact.words({ label: "question", column: pageSectionItems.q, maxLength: WHOLE, notFor: [], describe: "A question." }),
    a: fact.words({ label: "answer", column: pageSectionItems.a, maxLength: WHOLE, notFor: [], describe: "Its answer." }),
    quote: fact.words({ label: "quote", column: pageSectionItems.quote, maxLength: WHOLE, notFor: [], describe: "A quote, as stored (old rows; new ones by review #id)." }),
    attribution: fact.words({ label: "said by", column: pageSectionItems.attribution, maxLength: WHOLE, notFor: [], describe: "Who said the quote." }),
    rating: fact.integer({ label: "rating", column: pageSectionItems.rating, unit: "count", min: 0, describe: "A quote's stars." }),
    price: fact.words({ label: "price", column: pageSectionItems.price, maxLength: WHOLE, notFor: [], describe: "A price, kept as stored text (old rows)." }),
    cadence: fact.words({ label: "per", column: pageSectionItems.cadence, maxLength: WHOLE, notFor: [], describe: "What a price is per, as stored." }),
    when: fact.words({ label: "when", column: pageSectionItems.when, maxLength: WHOLE, notFor: [], describe: "An event's time, as stored." }),
    url: fact.text({ label: "address", column: pageSectionItems.url, maxLength: WHOLE, describe: "A photo's or a link's address, as stored (old rows)." }),
    caption: fact.words({ label: "caption", column: pageSectionItems.caption, maxLength: WHOLE, notFor: [], describe: "A photo's caption." }),
    cells: fact.list({ label: "cells", column: pageSectionItems.cells, item: z.string(), describe: "A table row's cells, in order." }),
  },
  // Values kept as text are old rows' only (rule 14; the build lane on slice 1): a new figure is a page_section_ref by #id with its field.
  keptByDoors: Object.fromEntries(["value", "price", "cadence", "was", "when", "quote", "url"].map((k) => [k, "written only by 0235's backfill and the old-row builders; a new figure is a page_section_ref"])),
  create: { required: ["sectionId", "position"] },
  update: {},
  removable: { column: pageSectionItems.removedAt, why: "an item leaves with its section; nothing is deleted (rule 5)" },
});

/** ONE RECORD A SECTION SHOWS, BY #ID: a photo, a review, a listing, a figure's record and field, a found item of his sources. */
export const PAGE_SECTION_REF = defineEntity({
  name: "page_section_ref",
  label: "section record",
  owner: "horizontal",
  table: pageSectionRefs,
  idColumn: pageSectionRefs.id,
  tenantColumn: pageSectionRefs.businessId,
  changeKind: "page_section_ref",
  labelField: "kind", identity: [],
  parent: { fact: "sectionId", to: () => PAGE_SECTION as unknown as EntityContract, read: "whole" },
  facts: {
    sectionId: fact.ref({ label: "section", column: pageSectionRefs.sectionId, to: "page_section", describe: "The section it is in, by #id." }),
    position: fact.integer({ label: "place", column: pageSectionRefs.position, unit: "count", min: 0, describe: "Its place in the section, from 0." }),
    kind: fact.enum({ label: "kind of record", column: pageSectionRefs.kind, vocabulary: SECTION_REF_KINDS, describe: "The record's kind." }),
    recordId: fact.integer({ label: "record #", column: pageSectionRefs.recordId, unit: "count", min: 1, describe: "The record's #id." }),
    field: fact.text({ label: "field", column: pageSectionRefs.field, maxLength: 64, describe: "For a figure: the record's field it shows." }),
  },
  create: { required: ["sectionId", "position", "kind", "recordId"] },
  update: {},
  removable: { column: pageSectionRefs.removedAt, why: "a record's place leaves with its section; nothing is deleted (rule 5)" },
});
