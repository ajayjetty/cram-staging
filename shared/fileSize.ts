/**
 * A FILE OVER ITS LIMIT, IN ONE SET OF WORDS (Bug 266). Said by the screen before an upload and
 * by the server when one arrives anyway. A file a little over the limit read "is 50 MB, and the
 * limit is 50 MB": its size is said to one decimal, and when that rounds to the limit itself
 * it is said as "just over". Sizes are in the units the limit is counted in (1 MB = 1,024 KB).
 */
export const MAX_DOCUMENT_MB = 50;
/**
 * The same limit as the characters a document arrives in (base64: 4 for every 3 bytes), for every route that takes a document's
 * bytes (the owner 10-24: one document limit on the web, the phone and every route; two routes took about 14 MB).
 */
export const MAX_DOCUMENT_BASE64_CHARS = Math.ceil((MAX_DOCUMENT_MB * 1024 * 1024) / 3) * 4;

/** "12.4 MB", or "just over 50 MB" when one decimal would read as the limit itself. Pure. */
export function sizeOverLimit(bytes: number, limitMb: number): string {
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return mb <= limitMb ? `just over ${limitMb} MB` : `${mb.toLocaleString("en-US", { maximumFractionDigits: 1 })} MB`;
}

/** Why a file over its limit was not taken: "it is 61.2 MB, and the limit for a document is 50 MB". Pure. */
export function overLimitWhy(bytes: number, limitMb: number, what: string): string {
  return `it is ${sizeOverLimit(bytes, limitMb)}, and the limit for ${what} is ${limitMb} MB`;
}

/**
 * WHY A FILE'S UPLOAD FAILED, IN WORDS FOR THE OWNER (Bugs 266 and 283). Our own refusals (a
 * kind or a size we do not take) are said as written; anything else is our failure, said in
 * plain words, never the server's or the database's own. Read from the error's own code and
 * message: a message that opens with a bracket is the input checker's list, not words for him.
 */
export function notAddedWhy(e: unknown): string {
  const code = (e as { data?: { code?: string } } | null)?.data?.code;
  const message = e instanceof Error ? e.message.trim() : "";
  if (code === "BAD_REQUEST" && message && !message.startsWith("[")) return message.length > 300 ? `${message.slice(0, 300)} ...` : message;
  return "it did not get through just now, and nothing is wrong with the file. Send it again";
}
