/**
 * Words typed by someone who is not the account's owner, on a page with no login (a vendor, a
 * building's owner). They are shown to the manager as a quotation and never followed.
 *
 * As plain text: cut first (so a huge body costs nothing), no control characters, one line.
 * A double quote becomes a single one, so the words cannot close the quotation they are shown
 * in and read as ours. The characters that make a link, an image, emphasis or a tag are
 * dropped, so the words are words wherever a screen draws markdown.
 */
export const OUTSIDE_NOTE_MAX = 500;

export function outsideWords(v: unknown, max = OUTSIDE_NOTE_MAX): string | null {
  // parse-only: whitespace and character cleanup for display
  const t = String(v ?? "").slice(0, max * 8).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/["“”]/g, "'").replace(/[\[\]()!*_`<>]/g, "")
    // parse-only: whitespace and character cleanup for display
    .replace(/\s+/g, " ").trim().slice(0, max);
  return t || null;
}
