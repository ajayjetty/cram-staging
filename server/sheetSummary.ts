/**
 * A SPREADSHEET, SUMMED UP FROM EVERY ROW (the owner, 10-04: "tell me everything in this file I
 * attached" on a 472-row listings sheet read 3 of its 11 text parts and said it had not counted the
 * rows. "What is even working if we can't upload a file and extract the very basics.")
 *
 * Any spreadsheet he uploads, read as listings or not: for each sheet, how many rows; each column with
 * how many rows have a value; for a column with few different values, how many rows have each; for a
 * column with many, the most common; for a number column, the lowest, the median and the highest.
 * Counted here by code over every row, never by a model paging through the text. Pure.
 *
 * Drafted by the bug lane, taken on by the build lane (B, 10-04): read_file puts it at the top of a
 * spreadsheet's whole text (readFile.ts), so a count over the file is answered from code, not by the model counting.
 */

import { cellNumber, rowsOf, splitRow } from "../shared/rowCells";

/** A column with this many different values or fewer is counted value by value. */
export const FEW_VALUES = 12;
/** How many of the most common values a column with many is shown with. */
const TOP = 5;

type Sheet = { name: string; rows: string[][] };

/** The sheets of a workbook as documents.ts writes them ("# Sheet: name", tab-separated rows). */
function sheetsOfWorkbook(text: string): Sheet[] {
  const out: Sheet[] = [];
  let cur: Sheet | null = null;
  for (const line of text.split("\n")) {
    const head = /^# Sheet: (.*)$/.exec(line);
    if (head) { cur = { name: head[1].trim(), rows: [] }; out.push(cur); continue; }
    if (!cur || !line.trim()) continue;
    cur.rows.push(splitRow(line, "\t"));
  }
  return out;
}

/** The sheets of a file, when it is a spreadsheet: a workbook as stored, or a CSV. Else null. */
export function sheetsOf(fileName: string, text: string): Sheet[] | null {
  // parse-only: number cell / sheet export format
  if (/^# Sheet: /m.test(text) && /\.(xlsx|xlsm|xls)$/i.test(fileName)) return sheetsOfWorkbook(text);
  // parse-only: number cell / sheet export format
  if (/\.csv$/i.test(fileName)) {
    const rows = rowsOf(text);
    return rows.length ? [{ name: fileName, rows }] : null;
  }
  return null;
}

/** A cell read as a number: the one number cell (shared/rowCells.ts). */
export { cellNumber };

const say = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : (Math.round(n * 100) / 100).toLocaleString("en-US"));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** One column over every row, in a line or a few. */
function columnLines(name: string, values: string[], total: number): string[] {
  const filled = values.filter((v) => v !== "");
  const head = `- ${name || "(no heading)"}: ${say(filled.length)} of ${say(total)} rows have a value`;
  if (!filled.length) return [head];
  const counts = new Map<string, number>();
  for (const v of filled) counts.set(v, (counts.get(v) ?? 0) + 1);
  const nums = filled.map(cellNumber).filter((n): n is number => n != null);
  // Ten digits or more with no fraction is a phone number or a reference, not an amount: no spread.
  const identifiers = nums.length > 0 && nums.every((n) => Number.isInteger(n) && Math.abs(n) >= 1e9);
  // A number column: most of its values are numbers. Its spread, from the rows that state one.
  if (!identifiers && nums.length >= Math.max(1, filled.length * 0.9) && counts.size > FEW_VALUES) {
    return [`${head}; numbers from ${say(Math.min(...nums))} to ${say(Math.max(...nums))}, median ${say(median(nums))}`];
  }
  const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (counts.size <= FEW_VALUES) return [`${head}; ${ranked.map(([v, n]) => `${v}: ${say(n)}`).join(", ")}`];
  return [`${head}; ${say(counts.size)} different values, the most common ${ranked.slice(0, TOP).map(([v, n]) => `${v} (${say(n)})`).join(", ")}`];
}

/**
 * The summary of every sheet, for the top of the file as read_file opens it. The headings are the row
 * Claude named when it named the file (columns.headerRow: a title row above them is not a heading,
 * Flow 1 bridge run, 10-05); with none named, the first row of a sheet. Null when the file is not a
 * spreadsheet or holds no rows.
 */
export function summarizeSheets(fileName: string, text: string, opts: { endNotKept?: boolean;
  /** Which row of a sheet holds the headings, as Claude named it for the file (the trade's own reading); row 0 without it. */
  headingRow?: (rows: string[][]) => number } = {}): string | null {
  const sheets = sheetsOf(fileName, text)?.filter((s) => s.rows.length) ?? [];
  if (!sheets.length) return null;
  const out: string[] = [
    `EVERY ROW OF ${fileName}, COUNTED BY CODE (answer what is in this file, its counts, breakdowns and ranges from this, not from the text below; never page through the text for them):`,
    // The end of the file is not on file (Bug 265): the counts are of the rows that are, and say so.
    ...(opts.endNotKept ? ["These counts cover the rows on file; the end of this file was not kept, so say the totals may be short."] : []),
  ];
  for (const s of sheets) {
    const at = opts.headingRow?.(s.rows) ?? 0;
    const [headings, ...rows] = s.rows.slice(at);
    const width = Math.max(headings.length, ...rows.map((r) => r.length));
    const above = at ? ` The ${say(at)} row${at === 1 ? "" : "s"} above the headings (a title or notes) ${at === 1 ? "is" : "are"} not counted.` : "";
    out.push("", `Sheet "${s.name}": ${say(rows.length)} rows under ${say(headings.filter(Boolean).length)} headings.${above}`);
    // No heading row named for this file yet: the first row is taken, and Claude sees what it holds,
    // so a title row above the real headings is caught by Claude, never guessed by code (the re-check, 10-05).
    if (!opts.headingRow) {
      const cells = (r: string[] | undefined) => (r ?? []).filter((x) => String(x ?? "").trim()).slice(0, 8).map((x) => `"${String(x).trim().slice(0, 40)}"`).join(", ");
      out.push(`[For you, not the owner: these headings are the sheet's first row (${cells(headings)}); the rows under it begin ${cells(rows[0])}; then ${cells(rows[1])}. If the real headings are on a later row, count from that row yourself (open_files, code over the file) before you answer.]`);
    }
    for (let c = 0; c < width; c++) out.push(...columnLines(headings[c] ?? "", rows.map((r) => r[c] ?? ""), rows.length));
  }
  return out.join("\n");
}
