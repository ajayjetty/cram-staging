/**
 * THE PAGE, ONE CONTRACT (entity contracts, G3.8, 10-17). Horizontal: every business hosts pages.
 *
 * A page is what the app hosts at /s/<slug>: a landing page, a weekly blog post, an FAQ or answers page, the business's own
 * home site (templateType "home"). One row of `microsites` each. Its facts, each typed and in its own column:
 *  - what it is and where it lives: its kind, its name, its address (slug, kept once made: links already sent open it);
 *  - its words: the search words and description, the headline, the line under it, the button's words, and its sections,
 *    a list of typed sections (micrositeSections.ts), in order;
 *  - its look and its own colour (pageDesign.ts), and the colour preset he picked on the screen;
 *  - the facts it states and nothing else (micrositeDetails.ts): the price as he said it and what it covers, whether it is
 *    free, its days, its times, where, the cap on places, the button's kind and link, terms and notes in his words;
 *  - its key figures and its tables of facts on file, child rows of their own (step 6, 10-19: PAGE_KEY_FACT, PAGE_FACT_TABLE
 *    and PAGE_FACT_TABLE_ROW below), written with the page by pages.ts and read back by pages.ts pageFigures;
 *  - the event and the deal it is for, by #id;
 *  - where it stands: a draft, or published (with the moment), and withdrawn, a mark (withdrawnAt), never a delete.
 *
 * Every write goes through PAGE_STORE, by way of server/pages.ts (the one door: the slug made once, the look a new page
 * takes, publish and withdraw). Publishing is its own door, held for his yes in chat (rule 6, shared/bands.ts
 * publish_content) and his own press on the screen. The view counter, what the crew made it for, the event a post was made
 * from and the automatic site updates' own state (siteGrowth.ts: growthPaused, growthLastRunAt, growthLastScore; its answers
 * and history, the child rows PAGE_GROWTH_ANSWER and PAGE_GROWTH_EVENT) are facts its own doors keep (keptByDoors), written
 * with the store and never on the record of changes.
 *
 * Its sections (`sections`) are a document, not a fact: the page's layout blocks of copy, written by the generator,
 * grounded against his records and rendered whole; no figure on the page is read out of them.
 *
 * THE LIVE PAGE (the hosted front door at /p/<id>, the dated blocks he publishes by chat) is a page too: LIVE_PAGE below,
 * one per business, and its blocks LIVE_BLOCK, a typed row each (liveBlocks, 0045), written only through LIVE_BLOCK_STORE
 * (livePage.ts).
 *
 * NOT PAGES OF THIS FAMILY, and why:
 *  - a client's page (real estate, clientPageWork.ts) is a document: a deliverable drawn in code from the client's search
 *    and the survey's listings, filed with the deliverables, held for his yes until sent (deliverables/publish.ts). Its
 *    facts are the search's and the listings'; it is the documents group's, never a row here.
 *  - an owner's page (/o/<slug>, owners.ts) is no page record at all: an address (ownerPages: a contact and a slug) for a
 *    view drawn live from the owner's buildings and repairs. It has no words, look or state of its own to keep.
 */
import { z } from "zod";
import { businesses, liveBlocksTable, microsites, pageFactTableRows, pageFactTables, pageGrowthAnswers, pageGrowthEvents, pageKeyFacts } from "../../../drizzle/schema";
import { defineEntity, type EntityContract, type Rule } from "../defineEntity";
import { fact, type TextFact, type WordsFact } from "../facts";
import { columnsOf, entityStore, registerDomainUndo } from "../store";
import { formBut } from "../saidFields";
import { DRAWN_VERSIONS, TEMPLATE_KEYS } from "../../design/templates";
import { micrositeSectionSchema } from "../../micrositeSections";
import { PAGE_TEMPLATES } from "../../pageDesign";

/** What a page is made as (the screen's list and every maker's). "home" is the business's own site; "post" a blog or answers page. */
export const PAGE_KINDS = ["event", "neighborhood", "seasonal", "persona", "post_event", "post", "home"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
/** The kinds a landing page is made as, by him or the chat (the others are made by their own doors: the blog, the home site). */
export const LANDING_KINDS = ["event", "neighborhood", "seasonal", "persona", "post_event"] as const;
/** Where a page stands. Withdrawn is the page's mark (withdrawnAt), out of every read. */
export const PAGE_STATUSES = ["draft", "published"] as const;
/** The page's looks (pageDesign.ts), one list. */
export const PAGE_LOOKS = PAGE_TEMPLATES.map((t) => t.key) as unknown as readonly ["classic_broker", "editorial", "modern_dark"];
/** What the page's button does. */
export const CTA_TYPES = ["form", "call", "link"] as const;

/** Words kept in a column with no length: no length is put on them here either (rule 1, no new cap). Pure. */
function uncapped<F extends TextFact | WordsFact>(f: F): F {
  return { ...f, maxLength: 0, schema: z.string().trim().min(1).describe(f.describe) };
}


/** A link a visitor may be sent to from a public page: http or https only. parse-only: a URL's scheme. */
function webLink(v: unknown): boolean {
  if (typeof v !== "string") return false;
  try { const u = new URL(v.trim()); return u.protocol === "http:" || u.protocol === "https:"; } catch { return false; }
}

/** Why a fact is no stated detail: the page's own writing, or its look. */
const WRITTEN = "the page's writing, the writer's";
const LOOKED = "the page's look";
/** The page's look as he names it in chat (the old landing page maker took it beside the page's links). */
export const HIS_LOOK = { look: LOOKED, accent: LOOKED } as const;

const RULES: Rule[] = [
  // A run's last day is on or after its first.
  (f, { touched }) => (touched("startDate", "endDate") && typeof f.startDate === "string" && typeof f.endDate === "string" && f.endDate < f.startDate
    ? "the last day is before the first day" : null),
  (f, { touched }) => (touched("ctaHref") && f.ctaHref != null && !webLink(f.ctaHref) ? "the button's link is not a web address (http or https)" : null),
  // parse-only: a colour's own shape, #rrggbb
  (f, { touched }) => (touched("accent") && f.accent != null && !/^#[0-9a-fA-F]{6}$/.test(String(f.accent)) ? "the colour is not a #rrggbb colour" : null),
];

/**
 * THE PAGE'S STATED DETAILS, EACH IN ITS OWN COLUMN (price, days, times, place, cap, its button): his terms and his notes may
 * hold none of them (their names, from here: a detail added is kept out of the words too).
 */
const PAGE_DETAIL_FACTS = {
  price: fact.text({ label: "price", column: microsites.price, maxLength: 200, describe: "The price as he said it, e.g. $5 or from $80; never one he did not say." }),
  priceUnit: fact.text({ label: "what the price covers", column: microsites.priceUnit, maxLength: 200, describe: "What the price covers, as he said it, e.g. entry, per session." }),
  free: fact.boolean({ label: "free", column: microsites.priceFree, describe: "True when he said it is free." }),
  startDate: fact.date({ label: "day", column: microsites.startDate, precision: microsites.startDatePrecision, describe: "The day it happens or starts, YYYY-MM-DD." }),
  endDate: fact.date({ label: "last day", column: microsites.endDate, precision: microsites.endDatePrecision, describe: "The last day of a run, YYYY-MM-DD; with no first day, it runs until then." }),
  startTime: fact.text({ label: "start time", column: microsites.startTime, maxLength: 60, describe: "The start time as he said it, e.g. 8pm." }),
  endTime: fact.text({ label: "end time", column: microsites.endTime, maxLength: 60, describe: "The end time as he said it." }),
  location: fact.text({ label: "where", column: microsites.location, maxLength: 400, describe: "Where it is, when it is not the business's own address." }),
  capacity: fact.integer({ label: "places", short: "places", column: microsites.capacity, unit: "count", describe: "The cap on places or attendees he stated, a whole number." }),
  ctaLabel: fact.text({ label: "button words", column: microsites.ctaLabel, maxLength: 200, describe: "The words on the page's call-to-action button, as he said them." }),
  ctaType: fact.enum({ label: "button kind", column: microsites.ctaType, vocabulary: CTA_TYPES, describe: "What the button does: form (the page's sign-up form), call (rings the business) or link (opens ctaHref)." }),
  ctaHref: fact.text({ label: "button link", column: microsites.ctaHref, maxLength: 2000, describe: "Where a link button goes, an http or https address." }),
};

export const PAGE = defineEntity({
  name: "page",
  label: "page",
  owner: "horizontal",
  table: microsites,
  // Kept on file and read by nothing (BUILD-1031 rule 1B, declared): oldContentJson, oldDetails, oldKeyFacts, oldFactTables.
  unread: [microsites.oldContentJson, microsites.oldDetails, microsites.oldKeyFacts, microsites.oldFactTables],
  idColumn: microsites.id,
  tenantColumn: microsites.businessId,
  changeKind: "page",
  labelField: "title", identity: ["title"],
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: {
    paletteKey: "the colour preset's own key",
    madeFor: "what the crew made it for, a key, ours",
    madeFromKind: "the event a post was made from, a key, ours",
    madeFromId: "the deal of the event a post was made from, by #id; the page's deal is said",
  } },
  facts: {
    templateType: fact.enum({ label: "kind of page", column: microsites.templateType, vocabulary: PAGE_KINDS, describe: "What the page is made as: a landing page (event, neighborhood, seasonal, persona, post_event), post (a blog or answers page) or home (his own site)." }),
    title: fact.text({ label: "name", column: microsites.title, maxLength: 255, describe: "The page's name, its concise subject (\"Grand Opening Sale\")." }),
    slug: fact.text({ label: "address", column: microsites.slug, maxLength: 255, describe: "The page's address, /s/<slug>; made once when the page is made." }),
    targetKeyword: fact.text({ label: "search words", column: microsites.targetKeyword, maxLength: 255, describe: "The words people search that the page is written for." }),
    metaDescription: uncapped(fact.text({ label: "search description", column: microsites.metaDescription, maxLength: 1, describe: "The line a search result shows under the page's name." })),
    heroHeadline: uncapped(fact.text({ label: "headline", column: microsites.heroHeadline, maxLength: 1, describe: "The page's headline, at the top." })),
    heroSubhead: uncapped(fact.text({ label: "supporting line", column: microsites.heroSubhead, maxLength: 1, describe: "The line under the headline." })),
    ctaText: fact.text({ label: "button", column: microsites.ctaText, maxLength: 120, describe: "The main button's words." }),
    sections: fact.list({ label: "sections", column: microsites.sections, item: micrositeSectionSchema, describe: "The page's sections, in order, each a typed section." }),
    look: fact.enum({ label: "look", column: microsites.look, vocabulary: PAGE_LOOKS, describe: "The page's look: classic_broker, editorial or modern_dark." }),
    // THE TEMPLATE IT IS DRAWN WITH (2.12, 0232): classic / 2026-11 for every one made before; another only on his word.
    drawnTemplate: { ...fact.enum({ label: "design", column: microsites.drawnTemplate, vocabulary: TEMPLATE_KEYS, describe: "The design it is drawn with." }), ownOf: "each page, post and document is drawn with its own design (2.12)" },
    drawnVersion: { ...fact.enum({ label: "design version", column: microsites.drawnVersion, vocabulary: DRAWN_VERSIONS, describe: "The version of that design." }), ownOf: "each page, post and document keeps its own design version (2.12)" },
    accent: fact.text({ label: "colour", column: microsites.accent, maxLength: 7, describe: "The page's own colour, #rrggbb, from his words or his brochure." }),
    paletteKey: fact.text({ label: "colour preset", column: microsites.paletteKey, maxLength: 24, describe: "The colour preset he picked on the screen (micrositePalettes.ts); brand is his own colours." }),
    eventId: fact.ref({ label: "event", column: microsites.eventId, to: "event", describe: "The event the page is for, by its #id: its sign-ups are the guest list." }),
    dealId: fact.ref({ label: "deal", column: microsites.dealId, to: "deal", describe: "The deal or listing the page is about, by its #id: its figures on file open the page." }),
    status: fact.enum({ label: "status", column: microsites.status, vocabulary: PAGE_STATUSES, describe: "draft (only he can open it) or published (public at its address)." }),
    publishedAt: fact.datetime({ label: "published", column: microsites.publishedAt, describe: "When it went public." }),
    ...PAGE_DETAIL_FACTS,
    terms: uncapped(fact.words({ label: "terms", column: microsites.terms, maxLength: 1, notFor: Object.keys(PAGE_DETAIL_FACTS), describe: "Terms or conditions he stated, in his words. Never a price, a day, a time, a place or a cap: each has its own field." })),
    notes: uncapped(fact.words({ label: "also true", column: microsites.notes, maxLength: 1, notFor: Object.keys(PAGE_DETAIL_FACTS), describe: "Anything else he wants the page to state, in his words. Never a price, a day, a time, a place or a cap: each has its own field." })),
    // KEPT BY THE PAGE'S OWN DOORS (pages.ts countPageView and keepGrowthState, reviewWall.ts, listingPosts.ts): Claude reads them and never sets one.
    views: fact.integer({ label: "views", column: microsites.views, unit: "count", min: 0, describe: "How many visits the public page has had, counted as they come." }),
    madeFor: fact.text({ label: "made for", column: microsites.madeFor, maxLength: 40, describe: "What the crew made it for (review_wall: the review wall); none: his own page." }),
    madeFromKind: { ...fact.text({ label: "made from the event", column: microsites.madeFromKind, maxLength: 24, describe: "The event a post was made from: just_listed or just_leased; one post per event." }), ownOf: "its own record's fact (page: the deal event a post was made from; a task's is the kind of record it was made from)" },
    madeFromId: fact.ref({ label: "made from the deal", column: microsites.madeFromId, to: "deal", describe: "The deal of the event a post was made from, by #id." }),
    growthPaused: fact.boolean({ label: "site updates paused", column: microsites.growthPaused, describe: "True when he paused the automatic site updates." }),
    growthLastRunAt: fact.datetime({ label: "site updates last ran", column: microsites.growthLastRunAt, describe: "When the automatic site updates last ran a pass." }),
    growthLastScore: fact.number({ label: "visibility score then", column: microsites.growthLastScore, unit: "count", min: 0, describe: "The visibility score recorded at the last pass, only from a real scan." }),
  },
  keptByDoors: { ...Object.fromEntries(["views", "madeFor", "madeFromKind", "madeFromId", "growthPaused", "growthLastRunAt", "growthLastScore"].map((k) => [k, "kept by the page's own doors (pages.ts, siteGrowth.ts, reviewWall.ts, listingPosts.ts), never passed"])), drawnTemplate: "set by the draw door (design/render.ts) from his word on a design, never passed", drawnVersion: "set with its template by the draw door, never passed" },
  create: {
    required: ["templateType", "title", "slug"],
    forbidden: {
      publishedAt: "stamped by the publish door",
    },
  },
  update: {
    forbidden: {
      templateType: "a page stays the kind it was made as",
      slug: "a page's address is kept once made: links already sent open it",
      status: "publishing and taking a page down are their own doors, a publish held for his yes",
      publishedAt: "stamped by the publish door",
    },
  },
  search: {
    exclude: {
      publishedAt: "when a page went public is said on the page itself; pages are found by their kind, state, days, places, event or deal",
      ctaType: "the button's kind is no way a page is looked for",
    },
  },
  rules: RULES,
  removable: { column: microsites.withdrawnAt, why: "a page he no longer wants is withdrawn: its address stops answering and it leaves every list; nothing is deleted (rule 5)" },
});

export const PAGE_STORE = entityStore(PAGE);

/**
 * AN AUTOMATIC SITE UPDATE PUT BACK (siteGrowth.ts, op "grow"): the sections it rewrote and the answers they replaced
 * (kept on its line, `$undo`), written as the line's undo; the site's history says it. The one undo of a site update, for
 * "undo the last site update" and "undo change #N" alike.
 */
registerDomainUndo(PAGE.changeKind, ["grow"], async (businessId, change) => {
  const { pushHistory } = await import("../../siteGrowth");
  const { growthOf, keepGrowthState } = await import("../../pages");
  const p = await PAGE_STORE.get(businessId, change.recordId);
  if (!p) return { said: "That page is not on file any more. Nothing was changed.", undone: false };
  // The state's columns are facts its doors keep (keptByDoors): read as the columns keep them.
  const state = await growthOf(businessId, { ...columnsOf(PAGE, p), id: p.id } as never);
  const kept = (change.before.$undo as { answers?: unknown } | undefined)?.answers;
  const next = pushHistory({ ...state, answers: Array.isArray(kept) ? kept as typeof state.answers : state.answers }, "reverted", "Put the previous version of the page back, at your ask.");
  const w = await keepGrowthState(businessId, change.recordId, next, { sections: change.before.sections ?? null }, { domain: true, op: "grow" });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: `Undone. **${p.label}** is back to the version before that site update.`, undone: true };
});

/**
 * The facts a page states in its own columns (its allow-list, micrositeDetails.ts MicrositeDetails), by name: the same names
 * as the contract's. Its key figures and tables are its child rows (pages.ts pageFigures).
 */
/** What is not a stated detail of a page (rule 1: the details are the rest of its create form, so one added is a detail). */
const NOT_A_DETAIL = {
  templateType: "the kind it is made as", title: "its name", slug: "its address, made once", status: "draft or published, by its own doors",
  targetKeyword: WRITTEN, metaDescription: WRITTEN, heroHeadline: WRITTEN, heroSubhead: WRITTEN, ctaText: WRITTEN, sections: WRITTEN,
  ...HIS_LOOK, paletteKey: "the colour preset he picks on the screen",
};
type PageField = keyof typeof PAGE.createShape & string;
/** The page's fields of one kind of fact, by the contract's own types (no names). */
export type OfKind<K extends string> = { [N in PageField]: N extends keyof typeof PAGE.facts ? ((typeof PAGE.facts)[N] extends { kind: K } ? N : never) : never }[PageField];
type DetailField = Exclude<PageField, keyof typeof NOT_A_DETAIL | OfKind<"ref">>;
export const PAGE_DETAIL_FIELDS = formBut(PAGE.createShape, NOT_A_DETAIL).filter((n) => PAGE.facts[n as keyof typeof PAGE.facts]?.kind !== "ref") as DetailField[];

/* ── The page's child rows (step 6, 10-19: they were JSON lists on the page's row) ───────────────────────────────── */

const pageParent = { fact: "micrositeId", to: () => PAGE as unknown as EntityContract, read: "whole" as const };

/** ONE KEY FIGURE ON A PAGE: its name and its value, verbatim, in the page's order. Written with the page (pages.ts makePage). */
export const PAGE_KEY_FACT = defineEntity({
  name: "page_key_fact",
  label: "key figure",
  owner: "horizontal",
  table: pageKeyFacts,
  idColumn: pageKeyFacts.id,
  tenantColumn: pageKeyFacts.businessId,
  changeKind: "page_key_fact",
  labelField: "label", identity: ["label"],
  parent: pageParent,
  facts: {
    micrositeId: fact.ref({ label: "page", column: pageKeyFacts.micrositeId, to: "page", describe: "The page it is on, by #id." }),
    position: fact.integer({ label: "place", column: pageKeyFacts.position, unit: "count", min: 0, describe: "Its place among the page's key figures, from 0." }),
    label: uncapped(fact.text({ label: "name", column: pageKeyFacts.label, maxLength: 1, describe: "The figure's name on the page, e.g. Size." })),
    value: uncapped(fact.text({ label: "value", column: pageKeyFacts.value, maxLength: 1, describe: "Its value as on file or as he said it, e.g. 9,000 SF." })),
  },
  create: { required: ["micrositeId", "position", "label", "value"] },
  update: {},
});

/** ONE TABLE OF FACTS ON A PAGE: its heading and its column names, verbatim; its rows are PAGE_FACT_TABLE_ROW. */
export const PAGE_FACT_TABLE = defineEntity({
  name: "page_fact_table",
  label: "table of facts",
  owner: "horizontal",
  table: pageFactTables,
  idColumn: pageFactTables.id,
  tenantColumn: pageFactTables.businessId,
  changeKind: "page_fact_table",
  labelField: "heading", identity: ["heading"],
  parent: pageParent,
  facts: {
    micrositeId: fact.ref({ label: "page", column: pageFactTables.micrositeId, to: "page", describe: "The page it is on, by #id." }),
    position: fact.integer({ label: "place", column: pageFactTables.position, unit: "count", min: 0, describe: "Its place among the page's tables, from 0." }),
    heading: uncapped(fact.text({ label: "heading", column: pageFactTables.heading, maxLength: 1, describe: "The table's heading, e.g. Tenants." })),
    columnNames: fact.list({ label: "columns", column: pageFactTables.columnNames, item: z.string().trim().min(1), describe: "Its column names, in order, verbatim." }),
  },
  create: { required: ["micrositeId", "position", "heading", "columnNames"] },
  update: {},
  search: { exclude: { columnNames: "a table is read whole with its page" } },
});

/** ONE ROW OF A PAGE'S TABLE OF FACTS: its cells in the table's column order, verbatim; a cell not on file is empty. */
export const PAGE_FACT_TABLE_ROW = defineEntity({
  name: "page_fact_table_row",
  label: "table row",
  owner: "horizontal",
  table: pageFactTableRows,
  idColumn: pageFactTableRows.id,
  tenantColumn: pageFactTableRows.businessId,
  changeKind: "page_fact_table_row",
  labelField: "position", identity: [],
  parent: { fact: "factTableId", to: () => PAGE_FACT_TABLE as unknown as EntityContract, read: "whole" },
  facts: {
    factTableId: fact.ref({ label: "table", column: pageFactTableRows.factTableId, to: "page_fact_table", describe: "The table it is in, by #id." }),
    position: fact.integer({ label: "place", column: pageFactTableRows.position, unit: "count", min: 0, describe: "Its place in the table, from 0." }),
    cells: fact.list({ label: "cells", column: pageFactTableRows.cells, item: z.string(), describe: "Its cells in the table's column order; one not on file is empty." }),
  },
  create: { required: ["factTableId", "position", "cells"] },
  update: {},
  search: { exclude: { cells: "a table is read whole with its page" } },
});

/** Where an answer the automatic site updates put on a page comes from (siteGrowth.ts AnswerSourceKind). */
export const GROWTH_SOURCE_KINDS = ["hours", "contact", "offer", "review", "note"] as const;
/** What a line of the site updates' history says happened (siteGrowth.ts GrowthEvent). */
export const GROWTH_EVENT_KINDS = ["drafted", "grown", "reverted", "paused", "resumed"] as const;

/** ONE ANSWER THE AUTOMATIC SITE UPDATES CARRY ON A PAGE, with the record it is traceable to. Kept by siteGrowth.ts only. */
export const PAGE_GROWTH_ANSWER = defineEntity({
  name: "page_growth_answer",
  label: "site update answer",
  owner: "horizontal",
  table: pageGrowthAnswers,
  idColumn: pageGrowthAnswers.id,
  tenantColumn: pageGrowthAnswers.businessId,
  changeKind: "page_growth_answer",
  labelField: "question", identity: ["question"],
  parent: pageParent,
  facts: {
    micrositeId: fact.ref({ label: "page", column: pageGrowthAnswers.micrositeId, to: "page", describe: "The page it is on, by #id." }),
    position: fact.integer({ label: "place", column: pageGrowthAnswers.position, unit: "count", min: 0, describe: "Its place in the ledger, from 0." }),
    question: uncapped(fact.text({ label: "question", column: pageGrowthAnswers.question, maxLength: 1, describe: "The question as the page asks it." })),
    answer: uncapped(fact.text({ label: "answer", column: pageGrowthAnswers.answer, maxLength: 1, describe: "The answer, restated from his records." })),
    sourceKind: fact.enum({ label: "from", column: pageGrowthAnswers.sourceKind, vocabulary: GROWTH_SOURCE_KINDS, describe: "What it is traceable to: hours, contact, offer, review or note." }),
    sourceIds: fact.list({ label: "from records", column: pageGrowthAnswers.sourceIds, item: z.number().int().positive(), describe: "The #ids of the offers, reviews or notes it restates." }),
  },
  create: { required: ["micrositeId", "position", "question", "answer", "sourceKind"] },
  update: {},
  search: { exclude: { sourceIds: "an answer is read with its page; the records it restates are named on it" } },
  removable: { column: pageGrowthAnswers.removedAt, why: "an answer whose source ended leaves the ledger, marked, never deleted (rule 5)" },
});

/** ONE LINE OF A PAGE'S SITE-UPDATE HISTORY. Only grows; kept by siteGrowth.ts only. */
export const PAGE_GROWTH_EVENT = defineEntity({
  name: "page_growth_event",
  label: "site update",
  owner: "horizontal",
  table: pageGrowthEvents,
  idColumn: pageGrowthEvents.id,
  tenantColumn: pageGrowthEvents.businessId,
  changeKind: "page_growth_event",
  labelField: "summary", identity: [],
  parent: pageParent,
  facts: {
    micrositeId: fact.ref({ label: "page", column: pageGrowthEvents.micrositeId, to: "page", describe: "The page it is on, by #id." }),
    position: fact.integer({ label: "place", column: pageGrowthEvents.position, unit: "count", min: 0, describe: "Its place in the history, from 0." }),
    at: fact.datetime({ label: "when", column: pageGrowthEvents.at, describe: "When it happened." }),
    kind: fact.enum({ label: "what", column: pageGrowthEvents.kind, vocabulary: GROWTH_EVENT_KINDS, describe: "drafted, grown, reverted, paused or resumed." }),
    summary: uncapped(fact.words({ label: "said", column: pageGrowthEvents.summary, maxLength: 1, notFor: [], describe: "The line said about it." })),
  },
  create: { required: ["micrositeId", "position", "at", "kind", "summary"] },
  update: {},
});

/** The page's child contracts, described (registry.ts DESCRIBED_ENTITIES): written and read by pages.ts and siteGrowth.ts. */
export const PAGE_CHILD_ENTITIES = [PAGE_KEY_FACT, PAGE_FACT_TABLE, PAGE_FACT_TABLE_ROW, PAGE_GROWTH_ANSWER, PAGE_GROWTH_EVENT] as unknown as EntityContract[];

/* ── The Live Page ───────────────────────────────────────────────────────────────────────────────────────────────── */

export const LIVE_BLOCK_KINDS = ["offer", "announcement", "update"] as const;
const WHOLE_WORDS = Number.MAX_SAFE_INTEGER;

/** One dated block on the Live Page, as livePage.ts writes it. */
export const LIVE_BLOCK = z.object({
  id: z.string().min(1),
  kind: z.enum(LIVE_BLOCK_KINDS),
  title: z.string(),
  body: z.string(),
  /** When it went live, ISO. Newest first is the page's only order. */
  publishedAt: z.string().min(1),
  /** After this moment it drops off the page; none: never. */
  expiresAt: z.string().nullable().optional(),
});
export type LiveBlock = z.infer<typeof LIVE_BLOCK>;

/**
 * THE LIVE PAGE: one per business, the business's own row (its id is the business's). Made with the business; never created
 * or withdrawn here. Its blocks are LIVE_BLOCK below, each its own typed row (0045; were one JSON list on the business's row).
 */
export const LIVE_PAGE = defineEntity({
  name: "live_page",
  label: "Live Page",
  owner: "horizontal",
  table: businesses,
  idColumn: businesses.id,
  tenantColumn: businesses.id,
  changeKind: "live_page",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "business", column: businesses.name, maxLength: 255, describe: "The business the Live Page is for (read only here)." }),
  },
  create: { required: ["name"] },
  update: { forbidden: { name: "the business's name is its profile's (kind business, op update)" } },
});

/**
 * ONE DATED BLOCK ON THE LIVE PAGE (0045; were businesses.livePageBlocks): its own key, its kind, its title and words, when it
 * went live and when it drops off. Published, edited and taken down only through LIVE_BLOCK_STORE (livePage.ts): taken down
 * is marked (removedAt), its undo puts it back; nothing is deleted (rule 5).
 */
export const LIVE_BLOCK_ENTITY = defineEntity({
  name: "live_page_block",
  label: "Live Page block",
  plural: "Live Page blocks",
  owner: "horizontal",
  table: liveBlocksTable,
  idColumn: liveBlocksTable.id,
  tenantColumn: liveBlocksTable.businessId,
  changeKind: "live_page_block",
  labelField: "title", identity: [],
  facts: {
    blockKey: fact.text({ label: "key", column: liveBlocksTable.blockKey, maxLength: 64, match: "whole", describe: "The block's own key: a re-publish of the same key edits it in place." }),
    position: fact.integer({ label: "place", column: liveBlocksTable.position, unit: "count", min: 0, describe: "The order it was put on the page." }),
    kind: fact.enum({ label: "kind", column: liveBlocksTable.kind, vocabulary: LIVE_BLOCK_KINDS, describe: "offer, announcement or update." }),
    title: fact.words({ label: "title", column: liveBlocksTable.title, maxLength: WHOLE_WORDS, notFor: [], describe: "Its title, as published." }),
    body: fact.words({ label: "words", column: liveBlocksTable.body, maxLength: WHOLE_WORDS, notFor: [], describe: "Its words, as published." }),
    publishedAt: fact.datetime({ label: "published", column: liveBlocksTable.publishedAt, describe: "When it went live; newest first is the page's order." }),
    expiresAt: fact.datetime({ label: "drops off", column: liveBlocksTable.expiresAt, describe: "After this moment it drops off the page; none: never." }),
  },
  create: { required: ["blockKey", "position", "kind", "publishedAt"] },
  update: { forbidden: { blockKey: "a block keeps its key", position: "a block keeps its place" } },
  search: { exclude: { position: "read in order" } },
  removable: { column: liveBlocksTable.removedAt, why: "a block taken down is kept, marked, out of every read; its undo puts it back (rule 5)" },
});

export const LIVE_BLOCK_STORE = entityStore(LIVE_BLOCK_ENTITY);
