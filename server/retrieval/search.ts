/**
 * Hybrid search: lexical, semantic, fused.
 *
 * Neither half is sufficient on its own, and the failures are opposite.
 *
 * Lexical alone misses paraphrase. A realtor asks for the ceiling height and the
 * memorandum says "a measured attribute 24'". No shared word, no result, and no ranking function
 * can rescue a term that is simply absent from the page.
 *
 * Semantic alone is dangerous with exactly the tokens this industry runs on. Suite 210
 * and Suite 310 sit almost on top of each other in embedding space, as do $66.00 and
 * $86.00, and APNs are noise to a model that has never seen that parcel. Confidently
 * returning the wrong suite is worse than returning nothing.
 *
 * So: run both, fuse the RANKS (server/retrieval/fusion.ts), and then apply one domain
 * rule on top. When the question contains a token that must match exactly, a passage
 * without it is demoted, no matter how well it scored.
 */
import { getSql } from "../db";
import { embedSaid, toVectorLiteral, type EmbedState } from "./embeddings";
import { ranked, reciprocalRankFusion } from "./fusion";

export type Hit = {
  id: number;
  sourceType: string;
  sourceId: number;
  label: string;
  text: string;
  /** The passage's place in its source, in order from 0. */
  ord?: number;
  score: number;
  /** Where each search put it, so a result can explain itself. */
  ranks: Record<string, number>;
};

/** How deep each search goes before fusion. Wider than the final cut on purpose: a
 *  passage ranked 30th by one search and 2nd by the other is exactly what fusion is for. */
export const DEPTH = 40;
export const DEFAULT_LIMIT = 8;

/**
 * Postgres drops English stop words when it builds a tsvector, so passing them into a
 * tsquery produces an empty lexeme and a syntax error rather than a harmless no-op.
 */
const TS_STOP = new Set([
  "what", "whats", "when", "where", "which", "who", "whose", "how", "why", "the", "and",
  "are", "was", "were", "for", "with", "that", "this", "there", "does", "did", "has",
  "have", "had", "can", "could", "would", "should", "much", "many", "any", "all", "about",
  "from", "our", "their", "its", "you", "your", "his", "her", "not", "but", "into", "than",
  "then", "them", "they", "been", "being", "will", "just", "get", "got",
]);

const sanitize = (t: string): string[] =>
  // parse-only: tokens for the search index; nothing is decided from them
  t.toLowerCase().replace(/[^a-z0-9' ]/g, " ").trim().split(/\s+/).filter(Boolean);

/**
 * The realtor's own words, as a tsquery.
 *
 * No weight labels. A weight in a tsquery is a FILTER, not a boost: `parking:A` means
 * "match parking only where the vector marked it weight A", and a vector built by plain
 * to_tsvector marks everything D. That mistake cost a whole debugging round where the
 * lexical half silently returned nothing on every question.
 */
export function buildTsQuery(question: string): string {
  const words = sanitize(question ?? "");
  const own = Array.from(new Set(words.filter((w) => w.length > 2 && !TS_STOP.has(w)))).slice(0, 24);
  return own.join(" | ");
}

/**
 * How much each search is trusted when the two rankings are merged: the realtor's own words
 * and their meaning are equals. (No synonym search: no code reads his words for synonyms.)
 */
export const WEIGHTS = { lexical: 1, semantic: 1 };

export type SearchOpts = {
  limit?: number; depth?: number; sourceTypes?: string[];
  /** Only these sources (with sourceTypes): the files Claude named for search_files. */
  sourceIds?: number[];
  /** Every source but these of one type: the files the chat loop leaves out of a search of everything (search_files). */
  leaveOut?: { sourceType: string; sourceIds: number[] };
};

const leftOutOf = (l?: { sourceType: string; sourceIds: number[] }) => {
  const ids = (l?.sourceIds ?? []).filter((n) => Number.isInteger(n) && n > 0);
  return l && ids.length ? { sourceType: l.sourceType, ids } : null;
};

/**
 * How the search by meaning went (G3.15b): "searched", "unavailable" (not set up: words only, said as such), or "failed" (the
 * embeddings service was asked and did not answer: the hits are by his words only, and the caller SAYS that the search by
 * meaning failed, never passes over it).
 */
export type MeaningState = "searched" | "unavailable" | "failed";
const meaningOf = (s: EmbedState): MeaningState => (s === "made" ? "searched" : s);

/** The search, with how its half by meaning went: a caller that answers him says a failed one. */
export async function hybridSearchSaid(
  businessId: number,
  question: string,
  opts: SearchOpts = {},
): Promise<{ hits: Hit[]; meaning: MeaningState }> {
  // A SEARCH THAT FAILS IS A FAILED READ, NEVER "NO MATCH" (G3.14a): no database, or either half's query refused, throws,
  // and each caller says it could not search. Only a question with no word to match on and no meaning is an empty answer.
  const sql = await getSql();
  if (!sql) throw new Error("the search index could not be reached");
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const depth = opts.depth ?? DEPTH;
  const tsq = buildTsQuery(question);
  if (!tsq) return { hits: [], meaning: "searched" };

  const types = opts.sourceTypes?.length ? opts.sourceTypes : null;
  const only = opts.sourceIds?.length ? opts.sourceIds.filter((n) => Number.isInteger(n) && n > 0) : null;
  const out = leftOutOf(opts.leaveOut);

  const lexSearch = async (q: string) => {
    if (!q) return [] as Array<{ id: number }>;
    return sql`
      SELECT "id", ts_rank_cd("tsv", to_tsquery('english', ${q})) AS rank
      FROM "documentChunks"
      WHERE "businessId" = ${businessId}
        AND "tsv" @@ to_tsquery('english', ${q})
        ${types ? sql`AND "sourceType" = ANY(${types})` : sql``}
        ${only ? sql`AND "sourceId" = ANY(${only})` : sql``}
        ${out ? sql`AND NOT ("sourceType" = ${out.sourceType} AND "sourceId" = ANY(${out.ids}))` : sql``}
      ORDER BY rank DESC
      LIMIT ${depth}
    `.catch((e: unknown) => {
      throw new Error(`the search by words failed: ${(e as { message?: string })?.message ?? e}`);
    });
  };

  const lexRows = await lexSearch(tsq);

  // Semantic. With embeddings not set up, or the service failing, the search is by his words alone, and how it went is
  // handed back (MeaningState) so the answer says so: a failed request is never silent (G3.15b).
  const embedded = await embedSaid([question]);
  const meaning = meaningOf(embedded.state);
  const qv = embedded.vectors[0] ?? null;
  const vecRows = qv
    ? await sql`
        SELECT "id"
        FROM "documentChunks"
        WHERE "businessId" = ${businessId}
          AND "embedding" IS NOT NULL
          ${types ? sql`AND "sourceType" = ANY(${types})` : sql``}
          ${only ? sql`AND "sourceId" = ANY(${only})` : sql``}
          ${out ? sql`AND NOT ("sourceType" = ${out.sourceType} AND "sourceId" = ANY(${out.ids}))` : sql``}
        ORDER BY "embedding" <=> ${toVectorLiteral(qv)}::vector
        LIMIT ${depth}
      `.catch((e: unknown) => {
        throw new Error(`the search by meaning failed: ${(e as { message?: string })?.message ?? e}`);
      })
    : [];

  const fused = reciprocalRankFusion({
    lexical: ranked((lexRows as Array<{ id: number }>).map((r) => r.id)),
    semantic: ranked((vecRows as Array<{ id: number }>).map((r) => r.id)),
  }, { weights: WEIGHTS });
  if (!fused.length) return { hits: [], meaning };

  const ids = fused.slice(0, depth * 2).map((f) => f.id);
  const rows: Array<Record<string, unknown>> = await sql`
    SELECT "id", "sourceType", "sourceId", "label", "text", "ord"
    FROM "documentChunks" WHERE "businessId" = ${businessId} AND "id" = ANY(${ids})
  `;

  // A DOCUMENT TAKEN OFF THE SHELF IS NOT QUOTED (Bug 249, and its read of 10-01). Withdrawing
  // or replacing one takes its passages out of the index from now on; the ones taken off the
  // shelf before that, and one indexed a moment after it was withdrawn, are still in it. So
  // the document's own status is read here, where every search passes: a withdrawn one is left
  // out, with nothing to clean up. A check that cannot be made throws: a withdrawn one is never quoted on a guess.
  const drafted = Array.from(new Set((rows as Array<{ sourceType: string; sourceId: number }>).filter((r) => r.sourceType === "deliverable").map((r) => Number(r.sourceId))));
  const offShelf = new Set<number>(drafted.length
    ? ((await sql`SELECT "id" FROM "deliverables" WHERE "id" = ANY(${drafted}) AND "status" = 'withdrawn'`) as Array<{ id: number }>).map((r) => Number(r.id))
    : []);

  const byId = new Map<number, { sourceType: string; sourceId: number; label: string; text: string; ord?: number }>();
  for (const r of rows as Array<{ id: number; sourceType: string; sourceId: number; label: string; text: string; ord?: number }>) {
    if (r.sourceType === "deliverable" && offShelf.has(Number(r.sourceId))) continue;
    byId.set(r.id, r);
  }

  const hits: Hit[] = [];
  for (const f of fused) {
    const row = byId.get(f.id);
    if (!row) continue;
    // No token of the question is pattern-read to rank a passage down: the fused rank stands,
    // and Claude reads the passages it gets.
    hits.push({ id: f.id, ...row, score: f.score, ranks: f.ranks });
  }

  return { hits: hits.sort((a, b) => b.score - a.score).slice(0, limit), meaning };
}

/**
 * HOW MANY PASSAGES HOLD THE QUESTION'S WORDS (the owner, 10-10: a search that kept its best eight said nothing
 * of the rest, and a Next button then offered a "rest" that could not be shown). The ranking by meaning has no
 * count: every passage has a distance. The ranking by his words does: the passages whose words match. `total` is
 * that count within the same sources the search looked in; `among` is how many of the ids given (the passages
 * shown) are in it. Null when the question has no word to match on or the count could not be made; never a guess.
 */
export async function passagesWithTheWords(
  businessId: number, question: string, opts: { sourceTypes?: string[]; sourceIds?: number[]; leaveOut?: SearchOpts["leaveOut"]; among?: number[] } = {},
): Promise<{ total: number; among: number } | null> {
  const sql = await getSql();
  const q = buildTsQuery(question);
  if (!sql || !q) return null;
  const types = opts.sourceTypes?.length ? opts.sourceTypes : null;
  const only = opts.sourceIds?.length ? opts.sourceIds.filter((n) => Number.isInteger(n) && n > 0) : null;
  const out = leftOutOf(opts.leaveOut);
  const shown = (opts.among ?? []).filter((n) => Number.isInteger(n) && n > 0);
  try {
    const [row] = (await sql`
      SELECT count(*)::int AS "total", count(*) FILTER (WHERE "id" = ANY(${shown}))::int AS "among"
      FROM "documentChunks"
      WHERE "businessId" = ${businessId}
        AND "tsv" @@ to_tsquery('english', ${q})
        ${types ? sql`AND "sourceType" = ANY(${types})` : sql``}
        ${only ? sql`AND "sourceId" = ANY(${only})` : sql``}
        ${out ? sql`AND NOT ("sourceType" = ${out.sourceType} AND "sourceId" = ANY(${out.ids}))` : sql``}
    `) as Array<{ total: number; among: number }>;
    return row ? { total: Number(row.total), among: Number(row.among) } : null;
  } catch (e) {
    console.error("[search] the count of passages that hold the words failed:", (e as { message?: string })?.message);
    return null;
  }
}
