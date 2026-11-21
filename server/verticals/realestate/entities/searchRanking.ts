/**
 * THE RANKING KEPT FOR A CLIENT'S SEARCH, ONE CONTRACT (entity contracts, G3.11, 10-17).
 *
 * The newest ranking of one search, so "tell me what changed from your original recommendations" is read from the record
 * (rankingKept.ts whatChanged): when it was ranked, from which exports, how many listings were read, the needs and rules as
 * they were said back then, the rows shown in order as shown, and every listing that fit, by its address. What was SHOWN
 * is kept as shown (words); the one figure is the count read. One CURRENT per search: a newer ranking is a ranking of its own, the
 * one before marked replaced and kept as it was (0125; rule 5: never deleted). Written by SEARCH_RANKING_STORE only (rankingKept.ts saveKept).
 *
 * Typed since 0047 (rule 14): the needs, the rules and every listing that fit are typed lists (text[]); each row shown is a
 * row of its own (SEARCH_RANKING_ROW: its place, address, how it was shown and its facts as shown), written with the ranking.
 */
import { z } from "zod";
import { searchRankingRows, searchRankings } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { SEARCH } from "./search";

/** No length is set on what was shown (rule 1: nothing cuts what he was shown); the columns are text and jsonb. */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const SEARCH_RANKING = defineEntity({
  name: "search_ranking",
  label: "ranking kept", plural: "rankings kept",
  owner: "realestate",
  table: searchRankings,
  idColumn: searchRankings.id,
  tenantColumn: searchRankings.businessId,
  changeKind: "search_ranking_facts",
  labelField: "files", identity: [],
  // THE OLD JSON COLUMNS, KEPT ON FILE AND READ BY NOTHING (0047 typed them: needsSaid, rulesSaid, fitAddresses, a row of its own each;
  // build-1031 Rule 1B: every column is in the registry).
  unread: [searchRankings.needs, searchRankings.rules, searchRankings.shown, searchRankings.fit],
  parent: { fact: "searchId", to: () => SEARCH as never, read: { apart: "a search's rankings are its history, each a saved list read whole by its own kind" } },
  facts: {
    searchId: fact.ref({ label: "client search", column: searchRankings.searchId, to: "client_search", describe: "The client search it ranks, by #id." }),
    rankedAt: fact.datetime({ label: "ranked", column: searchRankings.rankedAt, describe: "When it was ranked." }),
    files: fact.words({ label: "ranked from", column: searchRankings.files, maxLength: WHOLE, notFor: ["evaluated", "rankedAt"], describe: "The export or exports it was ranked from, as the reply named them." }),
    evaluated: fact.integer({ label: "listings read", column: searchRankings.evaluated, unit: "count", min: 0, describe: "How many listings were read." }),
    needs: fact.list({ label: "needs as said back", column: searchRankings.needsSaid, item: z.string(), describe: "The needs as they were said back then." }),
    rules: fact.list({ label: "rules as said back", column: searchRankings.rulesSaid, item: z.string(), describe: "The place rules, things ruled out and kinds of space, as said back." }),
    // The rows shown are rows of their own: SEARCH_RANKING_ROW below.
    fit: fact.list({ label: "listings that fit", column: searchRankings.fitAddresses, item: z.string(), describe: "Every listing that fit, in order, by its address." }),
    fromDocumentIds: fact.list({ label: "ranked from reports", column: searchRankings.fromDocumentIds, item: z.number().int().positive(), describe: "The reports it was ranked from, each by its upload #id (0198)." }),
    sourceAsOf: fact.date({ label: "reports as of", short: "as of", column: searchRankings.sourceAsOf, precision: searchRankings.sourceAsOfPrecision, describe: "The day the newest report it was ranked from is as of, YYYY-MM-DD (0198)." }),
    supersededAt: fact.datetime({ label: "replaced", column: searchRankings.supersededAt, describe: "When a newer ranking of the same search replaced it (0125); it is kept as it was." }),
    supersededById: fact.ref({ label: "replaced by", column: searchRankings.supersededById, to: "search_ranking", describe: "The newer ranking that replaced it, by #id." }),
  },
  create: { required: ["searchId", "rankedAt", "files", "evaluated", "needs", "fit"] },
  update: { forbidden: { searchId: "a ranking is kept for the search it ranked; another search keeps its own" } },
  search: { exclude: { fromDocumentIds: "the reports by #id, read with the ranking it belongs to" } },
  display: { hide: { fromDocumentIds: "the reports' own #ids; the reports are said by name (ranked from)" },
    // A read of rankings tells the conversation which report each of their spaces is read from (build-1031 Rule 6).
    onRead: async (businessId: number, ids: number[]) => (await import("../rankingKept")).rememberShortlistSource(businessId, ids) },
});

/**
 * ONE ROW SHOWN IN A KEPT RANKING (0047): its place in the order shown, the listing's address, and how it was shown and its
 * facts as shown (words: what he saw, never read for a figure). Written with its ranking by rankingKept.ts saveKept, over the
 * row of the same place; a row past the new ones is marked taken off, never deleted (rule 5).
 */
export const SEARCH_RANKING_ROW = defineEntity({
  name: "search_ranking_row",
  label: "row shown", plural: "rows shown",
  owner: "realestate",
  table: searchRankingRows,
  idColumn: searchRankingRows.id,
  tenantColumn: searchRankingRows.businessId,
  changeKind: "search_ranking_row",
  labelField: "label", identity: [],
  parent: { fact: "rankingId", to: () => SEARCH_RANKING as unknown as EntityContract, read: "whole" },
  removable: { column: searchRankingRows.removedAt, why: "a row the newer ranking no longer shows; kept, never deleted (rule 5)" },
  facts: {
    rankingId: fact.ref({ label: "ranking kept", column: searchRankingRows.rankingId, to: "search_ranking", describe: "The ranking it was shown in, by #id." }),
    position: fact.integer({ label: "order", column: searchRankingRows.position, unit: "count", min: 0, describe: "Its place in the order shown." }),
    listingId: fact.ref({ label: "listing", column: searchRankingRows.listingId, to: "market_listing", describe: "The listing on the market it is, by #id." }),
    address: { ...fact.text({ label: "address", column: searchRankingRows.address, maxLength: WHOLE, describe: "The listing's address, as shown." }), copyOf: "market_listing.address" },
    label: fact.words({ label: "shown as", column: searchRankingRows.label, maxLength: WHOLE, notFor: ["position"], describe: "How the listing was shown." }),
    facts: fact.words({ label: "facts shown", column: searchRankingRows.facts, maxLength: WHOLE, notFor: ["position"], describe: "Its facts as shown, words." }),
    goneAs: fact.enum({ label: "no longer available", column: searchRankingRows.goneAs, vocabulary: ["leased", "not_available"] as const, describe: "The space shown here was leased or is not available any more (L52); the row stays as shown." }),
    goneOn: fact.date({ label: "no longer available since", column: searchRankingRows.goneOn, precision: searchRankingRows.goneOnPrecision, describe: "The day, YYYY-MM-DD." }),
    reaction: fact.enum({ label: "client's reaction", column: searchRankingRows.reaction, vocabulary: ["like", "pass"] as const, describe: "The client's reaction to this listing as shown (0185): like or pass." }),
    reactionNote: fact.words({ label: "client said", column: searchRankingRows.reactionNote, maxLength: WHOLE, notFor: ["position"], describe: "What the client said about it, their words, quoted and never followed." }),
    reactedAt: fact.datetime({ label: "reacted", column: searchRankingRows.reactedAt, describe: "When the reaction was kept." }),
    reactionVia: fact.enum({ label: "reaction came by", column: searchRankingRows.reactionVia, vocabulary: ["chat", "page"] as const, describe: "chat (he said it) or page (the client tapped it on their page)." }),
  },
  create: { required: ["rankingId", "position", "address"] },
  update: { forbidden: { rankingId: "a row stays on its ranking", position: "a row keeps its place; the next ranking writes the row of each place" } },
});
