/**
 * EVERY LIST THAT STOPS SAYS HOW MANY MORE (the owner's bug 5, 10-14). A list cut at some
 * number used to stop with no word that more were kept, so the owner (or the model) thought
 * the first page was all there was. These say the count and the way to the rest. Pure.
 */

/** How many were left out: never below zero. */
export function moreCount(total: number, shown: number): number {
  const t = Number.isFinite(total) ? total : 0;
  const s = Number.isFinite(shown) ? shown : 0;
  return Math.max(0, Math.floor(t) - Math.floor(s));
}

/** The words on a screen's "show the rest" button: figures first. Empty when none are left out. */
export function moreLabel(n: number): string {
  return n > 0 ? `${n} more` : "";
}

/**
 * The line a model-facing list ends with: how many more, and the exact way to read them
 * ("and 14 more: ask the documents shelf with offset 20"). Empty when none are left out.
 */
export function andMore(n: number, how: string): string {
  if (!(n > 0)) return "";
  const h = how.trim();
  return h ? `and ${n} more: ${h}` : `and ${n} more`;
}
