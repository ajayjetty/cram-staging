/**
 * ONE CHANGE, ONE LINE (screen-rules M2, the owner 11-04): "Move-in: March 31, 2027 → March 2027 (Nov 2)". The field, the old value,
 * an arrow, the new value, and the day it was said once. Every change line on a screen is built here. Pure.
 */
export function changeLine(field: string, before: string, after: string, day?: string | null): string {
  const f = field.trim();
  const label = f ? f.charAt(0).toUpperCase() + f.slice(1) : f;
  return `${label}: ${before.trim()} → ${after.trim()}${day ? ` (${day})` : ""}`;
}

/**
 * TEXT ENDS AT A SENTENCE (screen-rules M3): the sentences of `text` that fit in about `room` characters, whole; never a word cut.
 * The first sentence is kept whole even when it is longer. Pure.
 */
export function sentenceCut(text: string, room: number): string {
  const t = text.trim();
  if (t.length <= room) return t;
  const parts = t.match(/[^.!?\n]+[.!?]*\s*/g) ?? [t]; // parse-only: sentence ends in our own display text
  let out = "";
  for (const p of parts) { if (out && (out + p).trim().length > room) break; out += p; }
  return out.trim();
}
