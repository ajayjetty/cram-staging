/**
 * A FILE'S TEXT IS KEPT WHOLE, AND GIVEN WHOLE (the owner, 10-19: "upload a file and ask about it: the answer comes from the
 * WHOLE file in the same turn"). Its own small file, with no imports, so the reader of his files can ask without loading the
 * PDF and Word readers.
 *
 * Nothing here cuts. The stored text was cut at 600,000 characters (2,000,000 for a table) and said as cut; both cuts are
 * deleted (documents.ts stores what was read). What is left is one measure: whether a file's whole text fits beside the turn
 * in what the chat model takes in one call (its context window, CHAT_CONTEXT_TOKENS: Claude Opus 5.5 takes 1,000,000 tokens).
 * A file that does not fit is not cut either: it goes to the model in its code sandbox, whole, and the model is told so
 * plainly (chatRouter.ts, readFile.ts). The measure counts characters at about three to a token (a report's figures and
 * names), and keeps a fifth of the window for the turn's own instructions, tools, history and answer.
 */
/** The chat model's context window, in tokens (CHAT_CONTEXT_TOKENS; 1,000,000 for Claude Opus 5.5). Read when used. */
export function contextTokens(): number {
  const v = Number(process.env.CHAT_CONTEXT_TOKENS);
  return Number.isFinite(v) && v > 0 ? v : 1_000_000;
}
/** About how many characters of a file's text one token holds. */
const CHARS_PER_TOKEN = 3;
/** About how many tokens this many characters make, by the same measure as a file's text (three characters a token). Pure. */
export function tokensOfChars(chars: number): number {
  return Math.ceil(Math.max(0, chars) / CHARS_PER_TOKEN);
}
/**
 * THE CONVERSATION GOES WORD FOR WORD UNTIL IT IS THIS LONG (the owner, 10-19: the whole conversation, not the last 20
 * messages). In estimated tokens (tokensOfChars), CHAT_HISTORY_WHOLE_TOKENS, 600,000 by default of the model's 1,000,000.
 * Past it the running summary covers the oldest messages and the newest stay word for word up to it (chatRouter.ts
 * keptWhole). Read when used.
 */
export function historyWholeTokens(): number {
  const v = Number(process.env.CHAT_HISTORY_WHOLE_TOKENS);
  return Number.isFinite(v) && v > 0 ? v : 600_000;
}
/** The share of the window kept for the turn itself (its instructions, tools, history and answer). */
const TURN_SHARE = 0.2;
/** How many characters of file text fit beside a turn in one model call. Pure but for the setting. */
export function fileRoomChars(): number {
  return Math.floor(contextTokens() * (1 - TURN_SHARE) * CHARS_PER_TOKEN);
}
/** Whether this much more file text fits in the turn, beside what is already given. Never a cut: one that does not fit goes to the sandbox whole. */
export function fitsInTurn(chars: number, alreadyGiven = 0): boolean {
  return alreadyGiven + chars <= fileRoomChars();
}

/** A spreadsheet or a CSV: read row by row, so cut at the end of a row. A format, from the name and type. */
export function isTableFile(fileName: string, mimeType?: string | null): boolean {
  const name = fileName.toLowerCase();
  // parse-only: file name / extension / MIME
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  // parse-only: file name / extension / MIME
  return ["xlsx", "xlsm", "xls", "csv"].includes(ext)
    || mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    || mimeType === "application/vnd.ms-excel";
}

/** A PDF with less text than this, and bigger than a page of text would be, is a scan or mostly pictures. */
export const SCAN_TEXT = 400, SCAN_BYTES = 40_000;

/**
 * Whether a file is a scan or mostly pictures: a PDF bigger than a page of text would be, with
 * next to no text read from it. ONE rule: the list of his files Claude reads (readFile.ts,
 * textSay) and what he is told when it is uploaded (fileKind.ts, uploadReading) both call this
 * (Bug 323: the upload said "filed and searchable" of a file the list called a scan). Only a
 * PDF can be one: a short note or a small spreadsheet is just short. Counted from the file,
 * never read from its words. Pure.
 */
export function isScan(fileName: string, mimeType: string | null | undefined, chars: number, /** Null: its size is not on file (Rule 4). */ bytes: number | null): boolean {
  // parse-only: file name / extension / MIME
  const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase() : "";
  const pdf = ext === "pdf" || mimeType === "application/pdf";
  return pdf && chars < SCAN_TEXT && bytes != null && bytes > SCAN_BYTES;
}

/**
 * A PAGE CODE CANNOT READ, DECIDED PAGE BY PAGE (the owner's lifecycle order, 10-20: a report with some scanned pages lost
 * those pages' text whole, because isScan above decides for the whole file and the report reader refused a scan). A page with
 * fewer printed characters than this has no text layer to read by code. Counted from the page, never read from its words.
 * No reader calls it since the one-call report read (10-20); kept until the desk says.
 */
export const PAGE_TEXT_MIN = 20;
/** Whether one page goes to Claude's eyes: fewer printed characters than PAGE_TEXT_MIN. Pure. */
export const pageNeedsEyes = (chars: number): boolean => chars < PAGE_TEXT_MIN;

/**
 * A VALUE READ OFF A SCANNED PAGE (the desk, 10-14, under the owner's no-caps rule): a scan's stored text holds next to
 * nothing, so a value Claude read from its pages by sight cannot be matched with it. It is kept, and carries these words
 * where it is said and a typed `scanned` mark where it is stored.
 */
export const SCAN_CHECK = "read from a scanned page: please check";

/** Whether an upload is a scan, by the one rule above, from its stored row. Pure. */
export function scannedRow(d: { fileName?: string | null; mimeType?: string | null; extractedText?: string | null; fileSize?: number | null }): boolean {
  return isScan(d.fileName ?? "", d.mimeType, (d.extractedText ?? "").trim().length, d.fileSize == null ? null : Number(d.fileSize));
}
