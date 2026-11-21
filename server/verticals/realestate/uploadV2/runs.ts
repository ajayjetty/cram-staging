/**
 * THE EXTRACTION RUN'S ROW (extraction_runs, 0096) and PHASE 4, THE CHECKS AFTER THE SAVE (UPLOAD-PLAN, the owner's approval
 * 10-22): stated against extracted counts, the null rate per field, rents far from the document's own middle (unit suspected).
 * Written on the run's row with one plain status line. Flags only: nothing here stops, changes or undoes a save.
 */
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { extractionRuns, listingHistory } from "../../../../drizzle/schema";
import { getDb } from "../../../db";
import { PIPELINE } from "./handback";
import type { ExtraKey } from "./prompt";
import { backgroundWriteFailed } from "../../../notRead";

type RunPatch = Partial<typeof extractionRuns.$inferInsert>;

/** A run's status, typed (extraction_runs.status): a run that saved, and one that saved for review (L102). */
export const RUN_SAVED = "saved";
export const RUN_REVIEW = "review";
/** Refused by the owner after review (scripts/rc1/upload-review.ts --reject): nothing saved, the hand-back kept, never in answers. */
export const RUN_REJECTED = "rejected";

/**
 * THE UPLOADS HELD FOR REVIEW (the owner, 10-23, L102b): an upload whose newest run that ended (status saved, review or rejected) is
 * marked review, or rejected by the owner (it never comes in). A held upload saved nothing to his records (job.ts), so this is read only to say where its read stands (reportBatch.ts);
 * released (scripts/rc1/upload-review.ts), its run is saved. An upload with no run at all (read before the pipeline) is never held.
 * One SQL array of upload ids. The account wall scopes the runs.
 */
const heldForReviewSql = (businessId: number): SQL => sql`array(select newest.doc_id from (select distinct on (${extractionRuns.docId}) ${extractionRuns.docId} as doc_id, ${extractionRuns.status} as status from ${extractionRuns} where ${extractionRuns.businessId} = ${businessId} and ${extractionRuns.status} in (${RUN_SAVED}, ${RUN_REVIEW}, ${RUN_REJECTED}) order by ${extractionRuns.docId}, ${extractionRuns.id} desc) newest where newest.status in (${RUN_REVIEW}, ${RUN_REJECTED}))`;

/** Which of these uploads are held for review (heldForReviewSql), in one read. Throws when it cannot be read. */
export async function heldForReview(businessId: number, docIds: number[]): Promise<Set<number>> {
  if (!docIds.length) return new Set();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.execute(sql`select unnest(${heldForReviewSql(businessId)}) as doc_id`);
  const list = (Array.isArray(rows) ? rows : (rows as { rows?: unknown[] }).rows ?? []) as Array<{ doc_id: number }>;
  const wanted = new Set(docIds);
  return new Set(list.map((r) => Number(r.doc_id)).filter((id) => wanted.has(id)));
}

export async function startRun(businessId: number, docId: number, jobId: number | null): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  const [r] = await db.insert(extractionRuns).values({ businessId, docId, jobId, status: "running" }).returning({ id: extractionRuns.id });
  return r?.id ?? null;
}

export async function patchRun(runId: number | null, patch: RunPatch): Promise<void> {
  if (runId == null) return;
  const db = await getDb();
  if (!db) return;
  await db.update(extractionRuns).set(patch).where(eq(extractionRuns.id, runId));
}

/** The fields whose null rate is measured on the stored suites: the fixed core columns, by column name. */
export const CHECKED_FIELDS = ["space", "sfMin", "sfMax", "rentMin", "rentMonthMin", "rentQuoteUnit", "leaseBasis", "availability", "availableBy", "contact", "contactEmail", "town", "zip"] as const;

/** How far from the document's middle rent a rent is flagged: this many times above or below it. */
const OUTLIER_TIMES = 4;

/** The checks after the save, on this document's stored suites only, written on the run's row. Never throws. */
export async function checkAfterSave(a: { businessId: number; docId: number; fileName: string; runId: number | null;
  stated: { listings: number | null; spaces: number | null; properties: number | null }; extracted: { suites: number; properties: number };
  storedProperties: number; fallbackPages: number[]; notStored: number;
  /** Each value stored as none with its raw, each extra kept as given (the hand-back's check and the save's). */ valueFlags: string[] }): Promise<{ statusLine: string; flags: string[] } | null> {
  const t0 = Date.now();
  try {
    const db = await getDb();
    if (!db) return null;
    const mine = and(eq(listingHistory.businessId, a.businessId), eq(listingHistory.documentId, a.docId), isNull(listingHistory.removedAt), eq(listingHistory.pipeline, PIPELINE));
    const cols = listingHistory as unknown as Record<string, import("drizzle-orm").AnyColumn>;
    const nulls = Object.fromEntries(CHECKED_FIELDS.map((k) => [k, sql<number>`count(*) filter (where ${cols[k]} is null)::int`]));
    const [agg] = await db.select({ n: sql<number>`count(*)::int`, median: sql<number | null>`percentile_cont(0.5) within group (order by ${listingHistory.rentMonthMin})`, ...nulls }).from(listingHistory).where(mine);
    const stored = Number(agg?.n ?? 0);
    const nullRate = Object.fromEntries(CHECKED_FIELDS.map((k) => [k, stored ? Math.round((Number((agg as Record<string, unknown>)[k]) / stored) * 1000) / 1000 : 0]));
    const median = agg?.median != null ? Number(agg.median) : null;
    const outliers = median && median > 0
      ? (await db.select({ suite: listingHistory.space, address: listingHistory.address, rent: listingHistory.rentMonthMin, quoted: listingHistory.rentRaw, page: listingHistory.sourcePage }).from(listingHistory)
        .where(and(mine, sql`${listingHistory.rentMonthMin} is not null`, sql`(${listingHistory.rentMonthMin} > ${median * OUTLIER_TIMES} or ${listingHistory.rentMonthMin} < ${median / OUTLIER_TIMES})`)))
        .map((r) => ({ suite: `${r.address}${r.suite ? `, ${r.suite}` : ""}`, rentPerSfMonth: Number(r.rent), quoted: r.quoted, page: r.page }))
      : [];
    const flags: string[] = [];
    if (a.stated.spaces != null && a.stated.spaces !== stored) flags.push(`the document states ${a.stated.spaces} suites; ${stored} are stored`);
    if (a.stated.properties != null && a.stated.properties !== a.storedProperties) flags.push(`the document states ${a.stated.properties} properties; ${a.storedProperties} are stored`);
    if (a.extracted.suites !== stored) flags.push(`${a.extracted.suites} suites were extracted; ${stored} are stored`);
    if (a.notStored) flags.push(`${a.notStored} suite${a.notStored === 1 ? "" : "s"} not stored (the same suite twice)`);
    if (a.fallbackPages.length) flags.push(`page${a.fallbackPages.length === 1 ? "" : "s"} ${a.fallbackPages.join(", ")} read one at a time`);
    flags.push(...a.valueFlags);
    if (outliers.length) flags.push(`${outliers.length} rent${outliers.length === 1 ? "" : "s"} far from the middle rent ($${median!.toFixed(2)}/SF/mo): unit to check`);
    const statusLine = `${stored.toLocaleString("en-US")} suites and ${a.storedProperties.toLocaleString("en-US")} properties saved from ${a.fileName}${flags.length ? `; ${flags.length} to check` : ""}.`;
    await patchRun(a.runId, { storedSpaces: stored, nullRate, rentOutliers: outliers, flags, statusLine, checkMs: Date.now() - t0 });
    return { statusLine, flags };
  } catch (e) {
    console.error(`[upload_v2] biz=${a.businessId} doc=${a.docId} the checks after the save could not run: ${(e as Error)?.message ?? e}`);
    await patchRun(a.runId, { flags: [`the checks after the save could not run: ${String((e as Error)?.message ?? e).slice(0, 300)}`], checkMs: Date.now() - t0 }).catch((e) => backgroundWriteFailed("noting that the checks after a save could not run", e));
    return null;
  }
}

/**
 * THE ACCOUNT'S EXTRAS KEYS (the owner's note, 10-22), for the prompt: each key with how many records hold it, its usual unit and
 * one example as printed, from the stored extras of his suites and buildings. The same query as the SQL lane's view
 * answers.v_extra_keys (0097); read here until that view is merged.
 */
export async function extraKeysOf(businessId: number): Promise<ExtraKey[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.execute(sql`
    select entity, key, count(*)::int as records, mode() within group (order by unit) as usual_unit, min(raw) as example_raw from (
      select 'suite' as entity, e.key, e.value->>'unit' as unit, e.value->>'raw' as raw from "listings" l, jsonb_each(l."extras") e
        where l."businessId" = ${businessId} and l."extras" is not null and jsonb_typeof(l."extras") = 'object' and l."removedAt" is null
      union all
      select 'property', e.key, e.value->>'unit', e.value->>'raw' from "properties" p, jsonb_each(p."extras") e
        where p."businessId" = ${businessId} and p."extras" is not null and jsonb_typeof(p."extras") = 'object' and p."removedAt" is null
    ) x group by entity, key order by entity, count(*) desc`);
  const list = (Array.isArray(rows) ? rows : (rows as { rows?: unknown[] }).rows ?? []) as Array<{ entity: string; key: string; records: number; usual_unit: string | null; example_raw: string | null }>;
  return list.map((r) => ({ entity: r.entity, key: r.key, records: Number(r.records), usualUnit: r.usual_unit, exampleRaw: r.example_raw }));
}
