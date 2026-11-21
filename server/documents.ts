/**
 * Business document ingestion + context.
 *
 * The owner uploads reference material (PDFs, price lists, FAQs, notes). We
 * extract the TEXT and store it, then inject a trimmed version into the AI
 * agents' prompts so the receptionist (and other agents) can ground answers in
 * the real documents instead of guessing. No S3 needed, we keep only the text.
 */
import { createHash } from "node:crypto";
import { PDFParse } from "pdf-parse";
import { getBusinessDocumentStarts } from "./db";
import { backgroundWriteFailed } from "./notRead";
import { kindOf } from "./fileNames";
import { isConfidentialKind } from "./confidential";

// Keep the injected blob bounded so a big PDF can't blow the prompt/token budget.
const PER_DOC_LIMIT = 4000;
const TOTAL_CONTEXT_LIMIT = 8000;

function extOf(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  return i === -1 ? "" : fileName.slice(i + 1).toLowerCase();
}

/**
 * Is this buffer, on its face, a plain text file? Decides whether a file whose name
 * lies about its type (notes.txt renamed to .pdf) can be read for what it is. Strict on
 * purpose: a NUL byte, an invalid UTF-8 sequence or a run of control characters means
 * binary, and binary must stay refused rather than be stored as mojibake.
 */
function looksLikePlainText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 4096);
  // parse-only: a NUL byte means binary
  if (sample.length === 0 || sample.includes(0)) return false;
  const text = sample.toString("utf8");
  // parse-only: the replacement character means invalid UTF-8
  if (text.includes("�")) return false; // invalid UTF-8, not text
  let printable = 0;
  let total = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    total++;
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127)) printable++;
  }
  return total > 0 && printable / total > 0.97;
}


/** The largest document that is taken, in MB: what the server's own request limit allows (Bug 266; it was 10 on the screen). */
export { MAX_DOCUMENT_MB } from "../shared/fileSize";

/** A Word file (.docx), by its name or its type. */
export function isWordFile(fileName: string, mimeType?: string): boolean {
  return extOf(fileName) === "docx" || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}

/**
 * A WORD FILE AS PLAIN TEXT (Bug 266, the desk's decision 10-01). A Word file was refused as an
 * unsupported type, and his Word letter never arrived. It is read as a document now: its
 * words, in order, with its tables' cells. Nothing else is done with it by itself.
 */
export async function extractWordText(buffer: Buffer): Promise<string> {
  // The one Word reader, its stored mode (templates/docx.ts wordText; G3.14b): the final text, struck words left out.
  const { wordText } = await import("./templates/docx");
  const value = wordText(buffer, "stored");
  // A redlined file's tracked changes, read from its own markup, kept after its text (Improvement 57).
  const { trackedChanges, changesSection } = await import("./redline");
  const changes = changesSection(trackedChanges(buffer));
  // parse-only: collapses blank lines
  return [(value || "").replace(/\n{3,}/g, "\n\n").trim(), changes].filter(Boolean).join("\n\n");
}

/** Schedules, statements and data exports arrive as spreadsheets, not prose. */
export function isSpreadsheet(fileName: string, mimeType?: string): boolean {
  const ext = extOf(fileName);
  return (
    ext === "xlsx" || ext === "xlsm" || ext === "xls" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mimeType === "application/vnd.ms-excel"
  );
}

/**
 * A workbook as plain text: one line per row, cells tab-separated, each sheet
 * under its own heading. Deliberately dumb, a schedule of what customers pay's meaning lives in its
 * layout, and a model reads that layout better from the raw grid than from any
 * structure we would impose on it here.
 */
export async function extractSpreadsheetText(buffer: Buffer): Promise<string> {
  const out: string[] = [];
  for (const sheet of await workbookRows(buffer)) {
    const rows: string[] = [];
    /**
     * THE SHEET'S OWN ROW NUMBERS (B12, 10-06: a blank row in an AppFolio title block was dropped, so
     * every row number Claude read off the sheet was one off and a tenant row went in as a building).
     * A blank row stays as an empty line, so line N under a sheet's heading is the sheet's row N.
     * Readers that split rows skip empty lines, as before.
     */
    let at = 0;
    for (const { n, cells } of sheet.rows) {
      // A long run of empty rows (a stray cell far below) is not padded past this many lines.
      for (let gap = Math.min(n - at - 1, 5000); gap > 0; gap--) rows.push("");
      rows.push(cells.join("\t"));
      at = n;
    }
    if (rows.some((r) => r !== "")) out.push(`# Sheet: ${sheet.name}\n${rows.join("\n")}`);
  }
  return out.join("\n\n").trim();
}

/**
 * A WORKBOOK'S CELLS, SHEET BY SHEET: each row that holds a value, by its own row number, every cell from the first as text.
 * The one cell reading of every workbook (extractSpreadsheetText writes it as text); a reader that needs a cell whole, its line
 * breaks too (the read's own workbook, marketReportReader.ts readingOfFiles), takes the cells from here.
 */
export async function workbookRows(buffer: Buffer): Promise<Array<{ name: string; rows: Array<{ n: number; cells: string[] }> }>> {
  const ExcelJS = (await import("exceljs")).default as any;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const out: Array<{ name: string; rows: Array<{ n: number; cells: string[] }> }> = [];
  wb.eachSheet((sheet: any) => {
    const rows: Array<{ n: number; cells: string[] }> = [];
    let at = 0;
    sheet.eachRow({ includeEmpty: false }, (row: any) => {
      // Every column from the first, a blank one too, so each cell stays under its heading (the
      // corpus, 10-04: a row whose first cells were blank had its cells moved left, "TOTAL SF" into Address).
      const cells: string[] = [];
      const width = Math.max(row.cellCount ?? 0, row.actualCellCount ?? 0);
      for (let c = 1; c <= width; c++) {
        const cell = row.getCell(c);
        const v = cell?.value;
        let text = "";
        if (v === null || v === undefined) text = "";
        else if (typeof v === "object") {
          // Formulas carry {result}, rich text carries {richText}, dates are Dates.
          if (v instanceof Date) text = v.toISOString().slice(0, 10);
          else if ("result" in v) text = String((v as any).result ?? "");
          else if ("richText" in v) text = ((v as any).richText ?? []).map((r: any) => r.text).join("");
          else if ("text" in v) text = String((v as any).text ?? "");
          else text = "";
        } else text = String(v);
        cells.push(text.trim());
      }
      while (cells.length && cells[cells.length - 1] === "") cells.pop();
      if (!cells.some((c) => c !== "")) return;
      const n = Number(row.number) || at + 1;
      rows.push({ n, cells });
      at = n;
    });
    out.push({ name: sheet.name, rows });
  });
  return out;
}

/**
 * Extract plain text from an uploaded document buffer. Throws a friendly error
 * for unsupported types so the UI can tell the owner.
 */
export async function extractDocumentText(
  fileName: string,
  mimeType: string | undefined,
  buffer: Buffer,
): Promise<string> {
  // A NUL character is never text, and Postgres refuses to keep one (the realtor's RetailReport.pdf
  // read with 158 of them, 10-04): taken out of whatever was read.
  // parse-only: strips NUL characters
  return (await extractDocumentTextAndPages(fileName, mimeType, buffer)).text;
}

/**
 * THE TEXT AND THE FILE'S OWN PAGE COUNT (L14, the owner 10-22): a PDF's pages as the PDF counts them, kept typed on the
 * document (businessDocuments.pageCount) so a turn can tell a long report from a brochure without reading a word. Null for a
 * file that has no pages of its own (a sheet, a Word file, text).
 */
export async function extractDocumentTextAndPages(
  fileName: string,
  mimeType: string | undefined,
  buffer: Buffer,
): Promise<{ text: string; pages: number | null }> {
  const pages: { n: number | null } = { n: null };
  // parse-only: strips NUL characters
  const text = (await extractRaw(fileName, mimeType, buffer, pages)).replace(/\u0000/g, "");
  return { text, pages: pages.n };
}

async function extractRaw(
  fileName: string,
  mimeType: string | undefined,
  buffer: Buffer,
  pages: { n: number | null } = { n: null },
): Promise<string> {
  const ext = extOf(fileName);
  const isPdf = mimeType === "application/pdf" || ext === "pdf";

  if (isSpreadsheet(fileName, mimeType)) {
    // Never the library's own words (the test lane, 10-09: a spreadsheet that would not open was refused with
    // "Corrupted zip: can't find end of central directory"): one plain sentence, as for a PDF and a Word file below.
    try {
      return await extractSpreadsheetText(buffer);
    } catch {
      throw new Error("This file could not be opened. Save it again and send it.");
    }
  }

  if (isPdf) {
    // The NAME says .pdf; the first bytes say what it actually is. Export tools and
    // rename mistakes produce text files wearing a .pdf extension constantly, and the
    // parser's own failure ("Invalid PDF structure.") is jargon about our internals, not
    // an answer for the owner who dropped the file. A file with no %PDF header that reads
    // cleanly as text IS text, take the content, which is what they wanted stored.
    // parse-only: the PDF file signature
    const hasPdfHeader = buffer.subarray(0, 1024).toString("latin1").includes("%PDF-");
    if (!hasPdfHeader && looksLikePlainText(buffer)) {
      return buffer.toString("utf8").trim();
    }
    try {
      const parser = new PDFParse({ data: buffer });
      const result = await parser.getText();
      pages.n = Number.isInteger(result.total) && result.total > 0 ? result.total : null;
      // parse-only: collapses blank lines
      return (result.text || "").replace(/\n{3,}/g, "\n\n").trim();
    } catch {
      // Honest and actionable, never the parser's own words. Genuine binary garbage
      // lands here too, and refusing it is right, there is no text to fall back to.
      throw new Error(
        hasPdfHeader
          ? `I couldn't read "${fileName}": the PDF seems damaged. Re-export it and send it again.`
          : `"${fileName}" has a .pdf name but isn't a readable PDF. If it's really text, save it as .txt and drop it again.`,
      );
    }
  }

  if (isWordFile(fileName, mimeType)) {
    try {
      return await extractWordText(buffer);
    } catch {
      throw new Error(`I couldn't read "${fileName}": the Word file seems damaged. Save it again from Word, or as a PDF, and send that.`);
    }
  }
  // The older Word format is a different file inside: said as that, with what to do.
  if (ext === "doc") {
    throw new Error(`"${fileName}" is an older Word file (.doc), which I cannot read. Save it as .docx or as a PDF and send that.`);
  }

  const isText =
    mimeType?.startsWith("text/") ||
    mimeType === "application/json" ||
    // parse-only: file extensions
    ["txt", "md", "markdown", "csv", "json", "log"].includes(ext);
  if (isText) {
    return buffer.toString("utf8").trim();
  }

  throw new Error(
    `Unsupported file type "${fileName}". Upload a PDF, a Word file, a spreadsheet or a text file (.pdf, .docx, .xlsx, .csv, .txt, .md).`,
  );
}

/**
 * Build the "REFERENCE DOCUMENTS" block injected into AI prompts. Returns an
 * empty string when the business has no documents.
 */
export async function buildDocumentsContext(businessId: number): Promise<string> {
  // Each file's start only (Bug 284): enough to classify it (the classifier reads no more) and to
  // take its first PER_DOC_LIMIT characters; never every file's whole text.
  const { CLASSIFY_CHARS } = await import("./fileKind");
  const docs = (await getBusinessDocumentStarts(businessId, CLASSIFY_CHARS)).map((d) => ({ ...d, extractedText: d.start }));
  if (!docs.length) return "";

  // NEVER A DOCUMENT GIVEN IN CONFIDENCE (Bug 83). This block is what the phone line answers
  // callers from, and it read every upload, including what was given in confidence (another
  // party's draft, a client's figures, an application). A file Claude named one of the
  // confidential kinds (the upload op name; the same test the publish gate uses, server/confidential.ts)
  // never reaches a caller.
  let budget = TOTAL_CONTEXT_LIMIT;
  const blocks: string[] = [];
  for (const d of docs) {
    if (budget <= 0) break;
    const text = d.extractedText || "";
    // His history from another assistant (New feature 86) is his own conversations: never read to callers.
    if ((d as { chatSource?: string | null }).chatSource != null) continue;
    if (isConfidentialKind(kindOf(d as { kind?: string | null }) as never)) continue;
    // A document only sent with one of his messages is filed in his Library, not his knowledge (D8): never read to callers.
    if (!(d as { onKnowledgeShelf?: boolean }).onKnowledgeShelf) continue;
    // A file Claude has not named yet is not known not to be confidential: it waits until named (fail closed).
    if (!(d as { kind?: string | null }).kind) continue;
    const slice = text.slice(0, Math.min(PER_DOC_LIMIT, budget)).trim();
    if (!slice) continue;
    budget -= slice.length;
    blocks.push(`--- ${d.fileName} ---\n${slice}`);
  }
  if (!blocks.length) return "";

  return [
    "REFERENCE DOCUMENTS (uploaded by the business owner, treat as authoritative facts about this business; quote details like prices, hours, policies and services from here):",
    ...blocks,
  ].join("\n");
}


/**
 * A FILE WHOSE END WAS NOT KEPT IS READ AGAIN FROM ITS STORED ORIGINAL (Bug 265). Nothing is cut at upload any more
 * (10-19: the 600,000 and 2,000,000 character cuts are deleted); files stored before were cut at the old limits, and the original is in storage: the first time
 * one is opened it is read again, the fuller text is stored and indexed, and the owner is
 * never asked to send again a file we hold. Returns the fuller text with the whole length
 * read, or null when there is nothing more to be had (no stored original, it cannot be
 * fetched or read, it is not the same file, or it reads no longer than what is on file).
 *
 * - Reads of one file at the same moment share ONE read.
 * - Tried once an hour at most for a file that gave nothing more.
 * - The bytes must be the bytes that were uploaded (their hash, or their size on an older
 *   row): a stored object that is another file is never read into this one.
 * - A turn waits REREAD_WAIT_MS for it at most. A slower read carries on by itself and is
 *   there the next time the file is opened: the caller is told "reading", so it never says
 *   the end was not kept while the end is on its way.
 */
export const REREAD_WAIT_MS = 20_000;
type Reread = { text: string; whole: number };
/** For tests: the wait, shortened. */
let rereadWait = REREAD_WAIT_MS;
export function setRereadWait(ms: number): void { rereadWait = ms; }
const rereadTried = new Map<number, number>();
const rereadNow = new Map<number, Promise<Reread | null>>();
export async function rereadStoredDocument(doc: {
  id: number; businessId: number; fileName: string; mimeType?: string | null; fileKey?: string | null; extractedText?: string | null;
  contentHash?: string | null; fileSize?: number | null;
}, /** `index: false`: the caller rebuilds the search index itself and waits for it (the one-time script). */ opts: { index?: boolean } = {}): Promise<Reread | "reading" | null> {
  if (!doc.fileKey) return null;
  const last = rereadTried.get(doc.id);
  if (last && Date.now() - last < 60 * 60 * 1000) return null;
  let work = rereadNow.get(doc.id);
  if (!work) {
    work = rereadOnce(doc, opts.index !== false)
      .then((r) => { if (!r) rereadTried.set(doc.id, Date.now()); return r; })
      .finally(() => { rereadNow.delete(doc.id); });
    rereadNow.set(doc.id, work);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<"reading">((resolve) => { timer = setTimeout(() => resolve("reading"), rereadWait); });
  try { return await Promise.race([work, waited]); } finally { if (timer) clearTimeout(timer); }
}

async function rereadOnce(doc: Parameters<typeof rereadStoredDocument>[0], index = true): Promise<Reread | null> {
  try {
    const { storageGetBytes } = await import("./storage");
    const bytes = await storageGetBytes(doc.fileKey as string);
    const same = doc.contentHash
      ? createHash("sha256").update(bytes).digest("hex") === doc.contentHash
      : doc.fileSize ? bytes.length === Number(doc.fileSize) : true;
    if (!same) {
      console.warn(`[documents] file ${doc.id}: the stored original is not the file that was uploaded (its hash or size differs); not read again`);
      return null;
    }
    const whole = await extractDocumentText(doc.fileName, doc.mimeType ?? undefined, bytes);
    // Kept whole: nothing is cut (documentLimits.ts).
    const kept = whole.replace(/\u0000/g, ""); // parse-only: a NUL cannot be stored
    if (kept.length <= (doc.extractedText ?? "").length) return null;
    const { updateBusinessDocumentText } = await import("./db");
    await updateBusinessDocumentText(doc.businessId, doc.id, kept, whole.length);
    // Searchable to its end too: the index was built from the text as it was cut.
    if (index) void import("./retrieval/fileIndex").then((m) => m.indexDocument(doc.businessId, { id: doc.id, fileName: doc.fileName, extractedText: kept })).catch((e) => backgroundWriteFailed(`indexing file ${doc.id} for search`, e));
    console.log(`[documents] biz=${doc.businessId} file ${doc.id} read again from its stored original: ${(doc.extractedText ?? "").length} -> ${kept.length} characters`);
    return { text: kept, whole: whole.length };
  } catch (e) {
    console.warn(`[documents] file ${doc.id} could not be read again from storage: ${(e as Error)?.message}`);
    return null;
  }
}
/** For tests: forget which files were tried. */
export function forgetRereads(): void { rereadTried.clear(); rereadNow.clear(); rereadWait = REREAD_WAIT_MS; }
