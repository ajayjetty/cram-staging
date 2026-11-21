/**
 * A correction REPLACES the fact it corrects. It does not sit beside it.
 *
 * `remember` only ever added. "Her name is Dana", then "sorry, it's Deena, not Dana",
 * left both active, and asked the assistant's name the crew said Dana three runs in
 * three (M-03). Two versions of one fact read, to the model, as two facts, and it
 * picks whichever it likes.
 *
 * Claude names the earlier fact a correction replaces (remember's `replaces`); code finds
 * that note and archives it, pointing it at its replacement so the history is kept. No word
 * list decides a sentence is a correction and no second model judges it (Improvement 34).
 * When the named fact matches nothing, or several things, nothing is replaced: a duplicate is
 * a nuisance, a wrong replacement loses something the owner told us.
 *
 * Shared code: it names no trade.
 */
import { subjectKeyOf } from "./notes";

export type NoteLike = { id: number; body: string; subjectLabel?: string | null; subjectKey?: string | null; status?: string };

/**
 * ONE LAYER (Improvement 23): Claude names the earlier fact a correction replaces by its note
 * #id, and code only finds that note. Its words are never compared (rule 14, 10-16).
 */
export function namedNotes(
  replaces: string, notes: NoteLike[],
  opts: { exclude?: number; isOwnRecord?: (subjectKey: string) => boolean } = {},
): NoteLike[] {
  // ONLY BY ITS TYPED ID (the realtor's #3739, rule 5): a note replaces another only when Claude names that note's #id; words
  // that resemble an earlier note never archive it. Notes on the same thing otherwise sit beside each other with their day.
  const id = Number(String(replaces ?? "").trim().replace(/^note\s*/i, "").replace(/^#/, "")); // parse-only: our own "note #12" id form
  if (!Number.isInteger(id) || id <= 0) return [];
  return notes.filter((n) => n.id === id && n.status !== "archived" && n.id !== opts.exclude && !opts.isOwnRecord?.(n.subjectKey ?? ""));
}
