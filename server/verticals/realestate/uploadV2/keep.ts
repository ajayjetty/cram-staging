/**
 * THE PIPELINE'S HAND-BACK KEPT WITH ITS UPLOAD, AND SAVED AGAIN FROM IT WITH NO MODEL CALL (item 11, the owner's yes 10-21, kept for
 * the upload pipeline): once a document's save has landed, its checked suite and property lines are kept in uploadReadings
 * (format "jsonl"), with the hash of the text they were read from. A later fix to the save runs saveDocument again from them, in
 * one transaction, with no model call (resaveV2). A reading of the old read's format is not this one's to save again.
 */
import { createHash } from "node:crypto";
import type { PropertyLine, SuiteLine } from "./handback";

const hashOf = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** The lines kept, through the reading's store. Its id. */
export async function keepHandBack(businessId: number, uploadId: number, text: string, suites: SuiteLine[], fromFallback: boolean[], properties: PropertyLine[], parserId: number | null,
  /** The day the document says it is as of (report.json report_date), so a save from the kept lines dates its readings as the read would (L102b). */ reportDate: string | null = null): Promise<number> {
  const { UPLOAD_READING_STORE } = await import("../entities");
  const rowsFile = suites.map((s, i) => JSON.stringify({ line: s, fallback: fromFallback[i] === true })).join("\n");
  const labelsFile = JSON.stringify({ properties, parserId, reportDate });
  const w = await UPLOAD_READING_STORE.create(businessId, { uploadId, rowsFile, labelsFile, textHash: hashOf(text), spaces: suites.length, format: "jsonl" }, { op: "kept", said: "the upload pipeline's typed hand-back, kept with the upload" });
  if (!w.ok) throw new Error(`the hand-back of upload #${uploadId} was not kept: ${w.refused}`);
  return w.id;
}

/** The document saved again from its newest kept hand-back, with no model call; refused when its text has changed since. */
export async function resaveV2(businessId: number, uploadId: number): Promise<{ suitesStored: number; propertiesStored: number } | { why: string }> {
  const { getBusinessDocumentOf, getDb } = await import("../../../db");
  const { uploadReadings } = await import("../../../../drizzle/schema");
  const { and, desc, eq } = await import("drizzle-orm");
  const doc = (await getBusinessDocumentOf(businessId, uploadId)) as { id: number; fileName: string; extractedText?: string | null; createdAt?: Date | string | null } | undefined;
  if (!doc) return { why: `upload #${uploadId} is not on file` };
  // The newest hand-back kept, read through the reading's contract (R3, 2.10 B).
  const { rowsOf } = await import("../../../entities/store");
  const { UPLOAD_READING } = await import("../entities/uploadReading");
  const kept = (await rowsOf<typeof uploadReadings.$inferSelect>(UPLOAD_READING, businessId, { uploadId: [uploadId], format: ["jsonl"] })).reduce<typeof uploadReadings.$inferSelect | undefined>((a, r) => (!a || r.id > a.id ? r : a), undefined);
  if (!kept) return { why: `upload #${uploadId} has no hand-back of the upload pipeline kept` };
  if (kept.textHash !== hashOf(doc.extractedText ?? "")) return { why: `upload #${uploadId}'s text is not the text its hand-back was read from` };
  const lines = kept.rowsFile.split("\n").filter(Boolean).map((l) => JSON.parse(l) as { line: SuiteLine; fallback: boolean });
  const about = JSON.parse(kept.labelsFile) as { properties: PropertyLine[]; parserId: number | null; reportDate?: string | null };
  const { saveDocument } = await import("./save");
  const saved = await saveDocument({ businessId, doc: { id: doc.id, fileName: doc.fileName, createdAt: doc.createdAt ?? null }, reportDate: about.reportDate ?? null, suites: lines.map((l) => l.line), fromFallback: lines.map((l) => l.fallback),
    properties: about.properties, parserId: about.parserId, jobId: null });
  return { suitesStored: saved.suitesStored, propertiesStored: saved.propertiesStored };
}
