/**
 * HIS FILES IN THE SEARCH INDEX, EVERY KIND (search_files).
 *
 * An upload is read to text once (server/documents.ts: PDF, Word, Excel, CSV, text, and whatever
 * text a scan carries), and that text is what is indexed here, the same way for every kind:
 * passages of the stored text, each with the file's name as its label. One door, so the upload,
 * a file read again from its original, a file another reader wrote, and the backfill all index
 * a file the same way.
 *
 * Hashed (server/retrieval/index.ts): a file indexed twice embeds nothing the second time.
 * A file still being indexed is known here, so the search can say it is still being read.
 *
 * HIS PHOTOS TOO (G3.14a): what the app saw in a photo (its caption, written by the vision read or by him) is one
 * passage here, so search_files finds a photo by what is in it. This is the one indexer; the old whole-business
 * rebuild (retrieval/sync.ts) that alone indexed captions is deleted.
 */
import { getBusinessDocumentOf, getSql } from "../db";
import { indexChunks, MAX, EVERY_PASSAGE, removeSource, splitIntoChunks, TARGET } from "./index";
import { backgroundWriteFailed } from "../notRead";

type DocText = { id: number; fileName: string; extractedText?: string | null };

/** The files being indexed right now, by business. */
const now = new Map<number, Map<number, Promise<unknown>>>();

/** The passages of one stored file, as they are indexed. Pure. */
export function filePassages(doc: DocText): Array<{ text: string; ord: number }> {
  return splitIntoChunks(doc.extractedText ?? "", TARGET, MAX, EVERY_PASSAGE).map((text, ord) => ({ text, ord }));
}

/**
 * Index one stored file. Resolves when its passages are written; never throws. A file with no
 * text (a picture, a scan with nothing read from it) has nothing to index.
 */
export function indexDocument(businessId: number, doc: DocText): Promise<{ written: number; embedded: number }> {
  const mine = now.get(businessId) ?? new Map<number, Promise<unknown>>();
  now.set(businessId, mine);
  // A newer text of a file being indexed waits its turn: it is indexed after, never dropped.
  const before = mine.get(doc.id) ?? Promise.resolve();
  const work: Promise<{ written: number; embedded: number }> = before.catch((e) => backgroundWriteFailed(`the earlier index of file ${doc.id}`, e)).then(() => indexChunks(businessId, filePassages(doc).map((p) => ({
    sourceType: "document" as const, sourceId: doc.id, ord: p.ord, label: doc.fileName, text: p.text,
  }))))
    .catch(async (e: unknown) => {
      console.error(`[fileIndex] biz=${businessId} file ${doc.id} not indexed: ${(e as Error)?.message}`);
      // Said on the file, never only logged (G3.15b): every passage of it is marked as not written.
      const passages = filePassages(doc).length;
      if (passages) {
        const { UPLOAD_STORE } = await import("../entities/horizontal/upload");
        await UPLOAD_STORE.write(businessId, doc.id, {}, { columns: { indexFailedAt: new Date(), indexFailedPassages: passages } })
          .catch((err) => backgroundWriteFailed(`marking file ${doc.id} as not in the search index`, err));
      }
      return { written: 0, embedded: 0 };
    })
    .finally(() => { if (mine.get(doc.id) === work) mine.delete(doc.id); });
  mine.set(doc.id, work);
  return work;
}

/** Index one stored file by its id, its text read here. A file that could not be read throws; it is never "no file". */
export async function indexDocumentById(businessId: number, id: number): Promise<{ written: number; embedded: number }> {
  const doc = await getBusinessDocumentOf(businessId, id);
  if (!doc) return { written: 0, embedded: 0 };
  return indexDocument(businessId, doc);
}

/**
 * ONE PHOTO'S CAPTION IN THE INDEX, as one passage (sourceType "asset"). Called wherever a caption is written (the vision
 * read, his own caption on the library and as a record change). A caption taken off takes its passage out. Throws when the
 * index cannot be written: the caller says so, never that it was kept.
 */
export async function indexAssetCaption(businessId: number, asset: { id: number; caption?: string | null }): Promise<{ written: number; embedded: number }> {
  const text = (asset.caption ?? "").trim();
  if (!text) {
    await removeSource(businessId, "asset", asset.id);
    return { written: 0, embedded: 0 };
  }
  return indexChunks(businessId, [{ sourceType: "asset", sourceId: asset.id, ord: 0, label: "photo", text }]);
}

/** A photo taken out of his library takes its caption's passage out of the index. */
export async function removeAssetCaption(businessId: number, assetId: number): Promise<void> {
  await removeSource(businessId, "asset", assetId);
}

/** The ids of this business's files being indexed at this moment. */
export function indexingNow(businessId: number): Set<number> {
  return new Set(now.get(businessId)?.keys() ?? []);
}

export type FileState = { id: number; fileName: string; chars: number; indexed: boolean; /** When it was sent. */ createdAt?: Date | null;
  /** Passages of its last indexing that could not be written (businessDocuments.indexFailedPassages, G3.15b); null: none. */ indexFailedPassages?: number | null };

/** Every stored file of this business, with whether any of its passages is in the index. */
export async function fileStates(businessId: number): Promise<FileState[]> {
  const sql = await getSql();
  if (!sql) return [];
  const rows = (await sql`
    SELECT d."id", d."fileName", d."createdAt", length(d."extractedText")::int AS "chars", d."indexFailedPassages",
           EXISTS (SELECT 1 FROM "documentChunks" c
                   WHERE c."businessId" = d."businessId" AND c."sourceType" = 'document' AND c."sourceId" = d."id") AS "indexed"
    FROM "businessDocuments" d
    WHERE d."businessId" = ${businessId} AND d."removedAt" IS NULL
    ORDER BY d."createdAt" DESC, d."id" DESC
  `) as unknown as Array<{ id: number; fileName: string; chars: number; indexed: boolean; createdAt?: Date | string | null; indexFailedPassages?: number | null }>;
  return rows.map((r) => ({ id: Number(r.id), fileName: r.fileName, chars: Number(r.chars ?? 0), indexed: !!r.indexed, createdAt: r.createdAt ? new Date(r.createdAt) : null, indexFailedPassages: r.indexFailedPassages == null ? null : Number(r.indexFailedPassages) }));
}

/** The files of this business with text and no passage in the index yet. */
export async function missingFiles(businessId: number): Promise<FileState[]> {
  return (await fileStates(businessId)).filter((f) => f.chars > 0 && !f.indexed);
}

/** One run per business at a time: a second ask while one runs joins it. */
const backfilling = new Map<number, Promise<number>>();

/**
 * Index this business's files that have text and no passages, one after another. Returns how
 * many were indexed. Safe to call as often as you like: a file already indexed is not touched,
 * and one being indexed is joined.
 */
export function indexMissingFiles(businessId: number): Promise<number> {
  const running = backfilling.get(businessId);
  if (running) return running;
  const work = (async () => {
    let n = 0;
    for (const f of await missingFiles(businessId)) {
      const r = await indexDocumentById(businessId, f.id);
      if (r.written > 0) n++;
    }
    if (n) console.log(`[fileIndex] biz=${businessId} indexed ${n} stored file${n === 1 ? "" : "s"} that had no passages`);
    return n;
  })().finally(() => { backfilling.delete(businessId); });
  backfilling.set(businessId, work);
  return work;
}

/**
 * THE ONE-TIME INDEX OF FILES STORED BEFORE EVERY KIND WAS INDEXED. Run once per process from the
 * timed jobs (server/_core/scheduler.ts), in the background. Which businesses have such a file is
 * read across accounts on purpose (outsideScope); each business's files are then indexed inside
 * its own scope. Returns how many files were indexed.
 */
export async function backfillAllFiles(): Promise<number> {
  const { outsideScope, withBusinessScope } = await import("../tenant");
  const businesses = await outsideScope(async () => {
    const sql = await getSql();
    if (!sql) return [] as number[];
    const rows = (await sql`
      SELECT DISTINCT d."businessId" AS "businessId"
      FROM "businessDocuments" d
      WHERE length(d."extractedText") > 0 AND d."removedAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "documentChunks" c
                        WHERE c."businessId" = d."businessId" AND c."sourceType" = 'document' AND c."sourceId" = d."id")
    `) as unknown as Array<{ businessId: number }>;
    return rows.map((r) => Number(r.businessId)).filter((n) => Number.isInteger(n) && n > 0);
  });
  // Photos captioned before captions were indexed here: each caption with no passage, indexed once (the same one-time run).
  const captioned = await outsideScope(async () => {
    const sql = await getSql();
    if (!sql) return [] as Array<{ businessId: number; id: number; caption: string }>;
    return (await sql`
      SELECT a."businessId" AS "businessId", a."id" AS "id", a."caption" AS "caption"
      FROM "mediaAssets" a
      WHERE length(trim(coalesce(a."caption", ''))) > 0 AND a."removedAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "documentChunks" c
                        WHERE c."businessId" = a."businessId" AND c."sourceType" = 'asset' AND c."sourceId" = a."id")
    `) as unknown as Array<{ businessId: number; id: number; caption: string }>;
  });
  let captions = 0;
  for (const a of captioned) {
    try { await withBusinessScope(Number(a.businessId), () => indexAssetCaption(Number(a.businessId), { id: Number(a.id), caption: a.caption })); captions++; }
    catch (e) { console.error(`[fileIndex] backfill: photo ${a.id} of business ${a.businessId} not indexed: ${(e as Error)?.message}`); }
  }
  if (captioned.length) console.log(`[fileIndex] backfill: ${captions} of ${captioned.length} photo captions indexed`);
  let total = 0;
  const failed: number[] = [];
  for (const b of businesses) {
    try { total += await withBusinessScope(b, () => indexMissingFiles(b)); }
    catch (e) { failed.push(b); console.error(`[fileIndex] backfill: business ${b} not indexed: ${(e as Error)?.message}`); }
  }
  if (businesses.length) console.log(`[fileIndex] backfill: ${total} stored files indexed across ${businesses.length} businesses${failed.length ? `; ${failed.length} could not be read (${failed.join(", ")})` : ""}`);
  return total;
}
