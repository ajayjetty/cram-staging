/**
 * PHASE 1 OF THE UPLOAD PIPELINE: THE TEXT OF EACH PAGE (UPLOAD-PLAN, the owner's approval 10-22). The text is the upload's own
 * extraction (documents.ts extractDocumentText: pdf.js through pdf-parse, which ends each page with its own line "-- N of M --");
 * pdftotext is not on the laptop and is not on Anthropic's list of what the code sandbox holds, so it is not used. The pages are
 * cut from that text at those lines, in order, and stored in source_pages, one row per page, in one statement.
 *
 * The layout fingerprint (for the parser cache) is made from the pages' line SHAPES only: every letter one mark, every digit
 * another, so two documents of one template and different data share it. No word is read for what it means (rule 4).
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { sourcePages } from "../../../../drizzle/schema";
import { getDb } from "../../../db";

export type Page = { pageNo: number; text: string };

/**
 * A document's pages from the upload's text: cut at pdf-parse's own page lines "-- k of M --", k = 1..M in order (our own
 * extracted-text layout, never the document's words). Text with no such lines (a sheet, a Word file, text in a .pdf name) is
 * one page. Pure.
 */
export function pagesOf(text: string): Page[] {
  const lines = text.split("\n");
  const out: Page[] = [];
  let at: string[] = [];
  let total: number | null = null;
  for (const line of lines) {
    const k = out.length + 1;
    const t = line.trim();
    // parse-only: our own extracted-text layout, the page line pdf-parse writes after each page
    const mark = t.startsWith(`-- ${k} of `) && t.endsWith(" --") ? Number(t.slice(`-- ${k} of `.length, -" --".length)) : NaN;
    if (Number.isInteger(mark) && mark >= k && (total == null || mark === total)) {
      total = mark;
      out.push({ pageNo: k, text: at.join("\n").trim() });
      at = [];
      continue;
    }
    at.push(line);
  }
  const rest = at.join("\n").trim();
  if (!out.length) return [{ pageNo: 1, text: text.trim() }];
  if (rest) out.push({ pageNo: out.length + 1, text: rest });
  return out;
}

/** A line's shape: each run of letters one "a", each run of digits one "9", spaces one, other marks kept. Format only. Pure. */
function shapeOf(line: string): string {
  let out = "";
  let last = "";
  for (const ch of line.trim()) {
    const lower = ch.toLowerCase(), upper = ch.toUpperCase();
    const c = ch >= "0" && ch <= "9" ? "9" : lower !== upper ? "a" : ch === " " || ch === "\t" ? " " : ch;
    if (c !== last || (c !== "a" && c !== "9" && c !== " ")) out += c;
    last = c;
  }
  return out;
}

/**
 * THE LAYOUT FINGERPRINT: the line shapes that recur on at least two of the sampled pages (the first three, the middle and
 * the last), as one sorted set, hashed. Two reports printed from one template share it; another layout does not. Pure.
 */
export function fingerprintOf(pages: Page[]): string {
  const n = pages.length;
  const pick = Array.from(new Set([0, 1, 2, Math.floor(n / 2), n - 1].filter((i) => i >= 0 && i < n)));
  const seen = new Map<string, number>();
  for (const i of pick) for (const s of Array.from(new Set(pages[i].text.split("\n").map(shapeOf).filter((x) => x.length > 1)))) seen.set(s, (seen.get(s) ?? 0) + 1);
  const shapes = Array.from(seen).filter(([, c]) => c >= 2 || pick.length === 1).map(([s]) => s).sort();
  return createHash("sha256").update(JSON.stringify({ shapes, onePage: n === 1 })).digest("hex");
}

/** The pages stored for the document, in one statement (each page once: a page stored before is written over). */
export async function storePages(businessId: number, docId: number, pages: Page[], method: "pdfjs" | "ocr"): Promise<void> {
  const db = await getDb();
  if (!db || !pages.length) return;
  const { sql } = await import("drizzle-orm");
  await db.insert(sourcePages).values(pages.map((p) => ({ businessId, docId, pageNo: p.pageNo, text: p.text, method })))
    .onConflictDoUpdate({ target: [sourcePages.docId, sourcePages.pageNo], set: { text: sql`excluded.text`, method: sql`excluded.method` } });
}

/** The stored text of some pages of a document, by page. */
export async function pagesStored(businessId: number, docId: number): Promise<Page[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ pageNo: sourcePages.pageNo, text: sourcePages.text }).from(sourcePages)
    .where(and(eq(sourcePages.businessId, businessId), eq(sourcePages.docId, docId))).orderBy(sourcePages.pageNo);
  return rows;
}
