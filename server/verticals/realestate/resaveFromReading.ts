/**
 * A SAVE AGAIN FROM AN UPLOAD'S KEPT READING, WITH NO MODEL CALL (item 11, the owner's yes 10-21: "any later fix to the save
 * re-saves from that stored reading with no model call"). Every read that lands keeps the two files Claude's program wrote, the
 * program that read it and the hash of the file's text (keepReading; uploadReadings, 0093). A save again takes the newest kept
 * reading of an upload, refuses when the upload's text is no longer the text it was read from, turns the two files into the read
 * exactly as the read did (marketReportReader.ts readOfFiles, the fields on file now) and runs the one save (saveRead) in its
 * `again` mode: this file's own reading is written over, and a listing's value that is still what this file gave it is written
 * over; a value he said or another file put there stays (rule 2), its difference noted. The bases the reading declared new are
 * kept with their meaning. Dry run by default: the save runs in one transaction that is rolled back, and what it would change
 * is read from its lines on the record of changes before the rollback. Nothing here calls a model.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import { createHash } from "node:crypto";

/** sha256 of an upload's text as its upload read it. Pure. */
export const textHashOf = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** The two files a read's program wrote, by their names (reportSpaces.ts ROWS_FILE, LABELS_FILE). */
type ReadFiles = Array<{ name: string; text: string }>;

/**
 * THE READING KEPT WITH ITS UPLOAD, once its save has landed (marketReportReader.ts): through the reading's store. Returns what
 * was kept, said for the log; a reading that could not be kept is thrown, never said as kept.
 */
export async function keepReading(businessId: number, uploadId: number, files: ReadFiles, programUploadId: number | null, text: string, spaces: number): Promise<string> {
  const { ROWS_FILE, LABELS_FILE } = await import("./reportSpaces");
  const { UPLOAD_READING_STORE } = await import("./entities");
  const pick = (n: string) => files.filter((f) => f.name === n).pop()?.text;
  const rowsFile = pick(ROWS_FILE), labelsFile = pick(LABELS_FILE);
  if (rowsFile == null || labelsFile == null) throw new Error(`the read left no ${rowsFile == null ? ROWS_FILE : LABELS_FILE} to keep`);
  const w = await UPLOAD_READING_STORE.create(businessId, { uploadId, rowsFile, labelsFile, ...(programUploadId != null ? { programUploadId } : {}), textHash: textHashOf(text), spaces }, { op: "kept", said: "the read's own files, kept with the upload" });
  if (!w.ok) throw new Error(`the reading of upload #${uploadId} was not kept: ${w.refused}`);
  return `reading #${w.id} kept (${rowsFile.length.toLocaleString("en-US")} + ${labelsFile.length.toLocaleString("en-US")} characters)`;
}

/** One change the save again made (or would make): the record, its field, the value before and after. */
export type ResaveChange = { kind: string; recordId: number; field: string; before: unknown; after: unknown; noted: boolean };
export type Resaved = { uploadId: number; fileName: string; readingId: number; spaces: number; applied: boolean; changes: ResaveChange[] } | { uploadId: number; why: string };

class DryRun extends Error { constructor(readonly changes: ResaveChange[]) { super("dry run: rolled back"); } }

/** The newest kept reading of each upload of the business that has one, by upload id. Read only. */
export async function uploadsWithReadings(businessId: number): Promise<number[]> {
  const { rowsOf } = await import("../../entities/store");
  const { UPLOAD_READING } = await import("./entities");
  const rs = await rowsOf<{ uploadId: number }>(UPLOAD_READING as never, businessId, {});
  return Array.from(new Set(rs.map((r) => Number(r.uploadId)))).sort((a, b) => a - b);
}

/** The save again of one upload from its newest kept reading. `apply` false: nothing is written. Never a model call. */
export async function resaveFromReading(businessId: number, uploadId: number, opts: { apply: boolean }): Promise<Resaved> {
  oldPathCalled("resaveFromReading");
  const { getBusinessDocumentOf, getDb } = await import("../../db");
  const { rowsOf } = await import("../../entities/store");
  const { UPLOAD_READING, MARKET_LISTING } = await import("./entities");
  const { ROWS_FILE, LABELS_FILE, newBasesOf } = await import("./reportSpaces");
  const { readOfFiles, saveRead } = await import("./marketReportReader");
  const { fieldsOf } = await import("../../entities/customFields");
  const { inOneTransaction } = await import("../../tenant");
  const doc = (await getBusinessDocumentOf(businessId, uploadId)) as { id: number; fileName: string; extractedText?: string | null; createdAt?: Date | string | null } | undefined;
  if (!doc) return { uploadId, why: "no upload of this business has that id" };
  const kept = (await rowsOf<{ id: number; rowsFile: string; labelsFile: string; textHash: string; spaces: number }>(UPLOAD_READING as never, businessId, { uploadId: [uploadId] })).sort((a, b) => b.id - a.id)[0];
  if (!kept) return { uploadId, why: "no reading is kept for it (read before item 11): it is saved again only by a read again" };
  if (textHashOf(doc.extractedText ?? "") !== kept.textHash) return { uploadId, why: "its text is no longer the text the kept reading was read from" };
  const taken = readOfFiles([{ name: ROWS_FILE, text: kept.rowsFile }, { name: LABELS_FILE, text: kept.labelsFile }], await fieldsOf(businessId, MARKET_LISTING.name));
  if ("why" in taken) return { uploadId, why: `the kept reading does not convert: ${taken.why}` };
  const read = taken.read;
  if ("none" in read) return { uploadId, why: "the kept reading says it holds no listings" };
  if ("why" in read) return { uploadId, why: `the kept reading does not convert: ${read.why}` };
  const { recordChanges } = await import("../../../drizzle/schema");
  const { and, eq, gt, desc } = await import("drizzle-orm");
  // Read inside the save's own transaction (getDb gives it there): the lines it wrote, before they commit or roll back.
  const lines = async (after: number): Promise<ResaveChange[]> => {
    const db = (await getDb())!;
    const rows = await db.select().from(recordChanges).where(and(eq(recordChanges.businessId, businessId), gt(recordChanges.id, after)));
    return rows.flatMap((r) => Object.keys((r.patch ?? {}) as Record<string, unknown>).map((field) => ({
      kind: r.kind, recordId: r.recordId, field, before: ((r.before ?? {}) as Record<string, unknown>)[field] ?? null, after: (r.patch as Record<string, unknown>)[field], noted: r.status === "noted",
    })));
  };
  try {
    const changes = await inOneTransaction(businessId, async () => {
      const [last] = await (await getDb())!.select({ id: recordChanges.id }).from(recordChanges).where(eq(recordChanges.businessId, businessId)).orderBy(desc(recordChanges.id)).limit(1);
      const mark = last?.id ?? 0;
      await saveRead(businessId, { id: doc.id, fileName: doc.fileName, createdAt: doc.createdAt ?? null }, read, { again: true });
      const bases = newBasesOf(taken.about);
      if (bases.length) await (await import("./basisMeaning")).keepBases(businessId, bases, `declared by the kept reading of ${doc.fileName}`);
      const seen = await lines(mark);
      if (!opts.apply) throw new DryRun(seen);
      return seen;
    });
    return { uploadId, fileName: doc.fileName, readingId: kept.id, spaces: read.rows.length, applied: true, changes };
  } catch (e) {
    if (e instanceof DryRun) return { uploadId, fileName: doc.fileName, readingId: kept.id, spaces: read.rows.length, applied: false, changes: e.changes };
    throw e;
  }
}

/** What a save again changed, by field: how many, and the first few values before and after. Pure. */
export function resaveLines(r: Resaved): string[] {
  if ("why" in r) return [`upload #${r.uploadId}: not saved again: ${r.why}`];
  const shown = (v: unknown) => (v == null ? "none" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const by = new Map<string, ResaveChange[]>();
  for (const c of r.changes) { const k = `${c.kind}.${c.field}${c.noted ? " (kept as on file, the difference noted)" : ""}`; by.set(k, [...(by.get(k) ?? []), c]); }
  return [
    `upload #${r.uploadId} ${r.fileName}: reading #${r.readingId}, ${r.spaces} spaces; ${r.applied ? "SAVED AGAIN" : "dry run, nothing written"}: ${r.changes.length} changes in ${by.size} fields`,
    ...Array.from(by).sort((a, b) => b[1].length - a[1].length).map(([k, cs]) => `  ${k}: ${cs.length}; e.g. ${cs.slice(0, 3).map((c) => `#${c.recordId} ${shown(c.before)} -> ${shown(c.after)}`).join("; ")}`),
  ];
}
