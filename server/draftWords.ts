/**
 * A DRAFT SAID IN HIS WORDS (the owner's spec 10-22): the lines of a draft that carry bound figures, with each figure as it reads
 * now, so the reply and the held card say what the page shows, figures first, without a marker or a column's name in them.
 * Shared code: it names no trade. Pure.
 */
import { NOT_ON_FILE, withMarkers } from "./drafts";
import type { BoundValue } from "./draftValues";

/** A line's page marks taken off (a heading's #, a point's dash, **bold**, a link's brackets). parse-only: our own page text's marks. */
function plainLine(line: string): string {
  let t = line.trim();
  while (t.startsWith("#")) t = t.slice(1);
  t = t.trim();
  if (t.startsWith("- ") || t.startsWith("* ")) t = t.slice(2);
  // parse-only: our own page text's bold and link marks
  return t.split("**").join("").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
}

/** Each line of the content that carries a bound figure, with the figures as they read now (not on file where none is). */
export function linesWithFigures(content: string, values: BoundValue[]): string[] {
  const shown = new Map(values.map((v) => [v.marker, v.shown ?? NOT_ON_FILE] as const));
  const out: string[] = [];
  for (const line of content.split("\n")) {
    if (line.indexOf("{{") < 0) continue;
    const filled = plainLine(withMarkers(line, (m) => shown.get(m) ?? NOT_ON_FILE));
    if (filled && out.indexOf(filled) < 0) out.push(filled);
  }
  return out;
}
