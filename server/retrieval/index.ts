/**
 * Indexing, turning everything a realtor owns into searchable chunks.
 *
 * One table holds every passage with BOTH representations: a Postgres tsvector for exact
 * terms and a pgvector embedding for meaning. Keeping them in one row is the whole reason
 * this stays simple. Two stores would need to be kept in sync, and they would drift.
 *
 * Indexing is idempotent. Every chunk carries a hash of its own text, so re-indexing a
 * document that has not changed writes nothing and costs no embedding calls. This matters
 * because the alternative is a background job that quietly re-embeds a 40 page memorandum
 * every hour.
 */
import { createHash } from "node:crypto";
import { getSql } from "../db";
import { embed, toVectorLiteral } from "./embeddings";
import { optionalRead, backgroundWriteFailed } from "../notRead";

export type SourceType = "note" | "document" | "deliverable" | "asset";

export type Chunk = {
  sourceType: SourceType;
  sourceId: number;
  label: string;
  ord: number;
  text: string;
};

export const hashOf = (s: string): string =>
  createHash("sha256").update(s).digest("hex").slice(0, 64);

/**
 * Chunking that respects where a document actually breaks.
 *
 * A blind 900-character window cuts a schedule of what customers pay in half mid-row and leaves the tenant's
 * name in one passage and their rent in another, which is the single worst thing you can
 * do to a document made of tables. So paragraphs are kept whole and only combined until
 * they reach the target size.
 */
export const TARGET = 900;
export const MAX = 1400;
/** The most passages one source is given. */
export const MAX_PASSAGES = 600;
/**
 * AN UPLOADED DOCUMENT IS INDEXED TO ITS END, EVERY PASSAGE (Bug 265; the owner, 10-19: nothing cut). It was held to 1,400
 * passages (MAX_DOCUMENT_PASSAGES, about 600,000 characters), deleted: a document's passages are all indexed (fileIndex.ts).
 */
export const EVERY_PASSAGE = Number.POSITIVE_INFINITY;

export function splitIntoChunks(text: string, target = TARGET, max = MAX, most = MAX_PASSAGES): string[] {
  // parse-only: whitespace / typography
  const clean = (text ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];

  const paras = clean.split(/\n\s*\n|\n(?=[A-Z0-9][^\n]{0,80}:)/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let buf = "";

  const flush = () => { if (buf.trim()) out.push(buf.trim()); buf = ""; };

  for (const para of paras) {
    // A single paragraph longer than the hard cap is split on sentences, not characters,
    // so a figure never ends up separated from the sentence that qualifies it.
    if (para.length > max) {
      flush();
      let sentBuf = "";
      for (const sent of para.split(/(?<=[.!?])\s+/)) {
        if (sentBuf.length + sent.length > target && sentBuf) { out.push(sentBuf.trim()); sentBuf = ""; }
        sentBuf += (sentBuf ? " " : "") + sent;
      }
      if (sentBuf.trim()) out.push(sentBuf.trim());
      continue;
    }
    if (buf.length + para.length > target && buf) flush();
    buf += (buf ? "\n" : "") + para;
  }
  flush();
  return out.slice(0, most);
}

/**
 * Write one source's chunks, replacing whatever was there before.
 *
 * Returns how many were newly embedded, which is the number worth watching: a healthy
 * re-index of unchanged content embeds zero.
 */
export async function indexChunks(businessId: number, chunks: Chunk[]): Promise<{ written: number; embedded: number; /** Passages whose write failed (G3.15b): said on the file, never only logged. */ failed: number }> {
  const sql = await getSql();
  if (!sql || !chunks.length) return { written: 0, embedded: 0, failed: 0 };

  const withHash = chunks.map((c) => ({ ...c, contentHash: hashOf(c.text) }));

  // What is already stored for these sources, so unchanged text is never re-embedded.
  const sources = Array.from(new Set(withHash.map((c) => `${c.sourceType}:${c.sourceId}`)));
  const existing = await sql`
    SELECT "sourceType", "sourceId", "ord", "contentHash"
    FROM "documentChunks"
    WHERE "businessId" = ${businessId}
      AND ("sourceType" || ':' || "sourceId") = ANY(${sources})
  `.catch((e) => optionalRead("the stored chunks, so unchanged text is embedded again", e));

  const seen = new Map<string, string>();
  for (const r of (existing ?? []) as Array<{ sourceType: string; sourceId: number; ord: number; contentHash: string }>) {
    seen.set(`${r.sourceType}:${r.sourceId}:${r.ord}`, r.contentHash);
  }

  const changed = withHash.filter((c) => seen.get(`${c.sourceType}:${c.sourceId}:${c.ord}`) !== c.contentHash);
  const vectors = changed.length ? await embed(changed.map((c) => c.text)) : [];

  let embedded = 0;
  const failedBy = new Map<string, number>();
  for (let i = 0; i < changed.length; i++) {
    const c = changed[i];
    const v = vectors[i];
    if (v) embedded++;
    await sql`
      INSERT INTO "documentChunks" ("businessId", "sourceType", "sourceId", "label", "ord", "text", "embedding", "contentHash")
      VALUES (${businessId}, ${c.sourceType}, ${c.sourceId}, ${c.label.slice(0, 300)}, ${c.ord}, ${c.text},
              ${v ? toVectorLiteral(v) : null}, ${c.contentHash})
      ON CONFLICT ("businessId", "sourceType", "sourceId", "ord")
      DO UPDATE SET "label" = EXCLUDED."label", "text" = EXCLUDED."text",
                    "embedding" = EXCLUDED."embedding", "contentHash" = EXCLUDED."contentHash"
    `.catch((e: unknown) => {
      console.error("[index] upsert failed:", (e as { message?: string })?.message);
      const k = `${c.sourceType}:${c.sourceId}`;
      failedBy.set(k, (failedBy.get(k) ?? 0) + 1);
    });
  }
  // A FILE OF HIS THAT DID NOT GO WHOLLY INTO THE INDEX IS MARKED ON THE FILE (G3.15b): its typed columns say when and how many
  // passages could not be written, and search_files says it; a later indexing that writes them all clears the mark.
  await markDocuments(businessId, sources, failedBy);

  // A document that got SHORTER leaves orphan chunks behind, and an orphan is a passage
  // quoting text that no longer exists anywhere. Trim them.
  for (const key of sources) {
    const [type, id] = key.split(":");
    const maxOrd = Math.max(...withHash.filter((c) => `${c.sourceType}:${c.sourceId}` === key).map((c) => c.ord));
    await sql`
      DELETE FROM "documentChunks"
      WHERE "businessId" = ${businessId} AND "sourceType" = ${type} AND "sourceId" = ${Number(id)} AND "ord" > ${maxOrd}
    `.catch((e) => backgroundWriteFailed("trimming old search passages", e));
  }

  const failed = Array.from(failedBy.values()).reduce((n, x) => n + x, 0);
  return { written: changed.length - failed, embedded, failed };
}

/** Each uploaded file indexed now, marked with the passages that could not be written, or its mark cleared (through UPLOAD_STORE). */
async function markDocuments(businessId: number, sources: string[], failedBy: Map<string, number>): Promise<void> {
  const docs = sources.filter((k) => k.startsWith("document:")).map((k) => Number(k.slice("document:".length)));
  if (!docs.length) return;
  const { UPLOAD_STORE } = await import("../entities/horizontal/upload");
  for (const id of docs) {
    const n = failedBy.get(`document:${id}`) ?? 0;
    if (!n) {
      const doc = await UPLOAD_STORE.get(businessId, id);
      if (!doc || doc.facts.indexFailedPassages == null) continue;
    }
    const w = await UPLOAD_STORE.write(businessId, id, {}, { columns: { indexFailedAt: n ? new Date() : null, indexFailedPassages: n || null } });
    if (!w.ok && !w.missing) throw new Error(w.refused);
  }
}

export async function removeSource(businessId: number, sourceType: SourceType, sourceId: number): Promise<void> {
  const sql = await getSql();
  if (!sql) return;
  await sql`
    DELETE FROM "documentChunks"
    WHERE "businessId" = ${businessId} AND "sourceType" = ${sourceType} AND "sourceId" = ${sourceId}
  `.catch((e) => backgroundWriteFailed("removing search passages", e));
}
