/**
 * WHAT A WRITE KEPT, SAID FROM THE STORE'S OWN ANSWER (the owner's lifecycle rule 5, 10-20: an op's words say what is on
 * file, never what it was sent): each field the store's write changed (Written.changed), by its contract's label, with the
 * value the record holds after the write (Written.after), as the display says a value. Links by #id are never said (rule
 * 9). change_record reads the change back again after the commit (change.ts storedChanges) beside these words. Pure.
 */
import type { EntityContract, Projection } from "./defineEntity";
import { flatFields } from "./store";
import { factValueSaid } from "./display";

export function writtenSaid(c: EntityContract, w: { changed: string[]; after: Projection }): string[] {
  const held = flatFields(c, w.after);
  return w.changed
    .filter((f) => { const d = c.fields[f]; return !!d && c.facts[d.fact]?.kind !== "ref"; })
    .map((f) => { const v = factValueSaid(c, f, held[f], undefined, undefined, held); return `${c.fieldLabel(f)} ${v === "none" ? "taken off" : v}`; });
}

/**
 * WHAT MOVED BETWEEN TWO READS OF ONE RECORD (rule 5, for a door whose write hands back no Written: a vacancy saved whole):
 * each field of the contract whose value read after the write differs from the one read before, by its label and the
 * value on file now. Links by #id are never said. Pure.
 */
export function movedSaid(c: EntityContract, before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return Object.keys(c.fields)
    .filter((f) => c.facts[c.fields[f].fact]?.kind !== "ref" && JSON.stringify(before[f] ?? null) !== JSON.stringify(after[f] ?? null))
    .map((f) => { const v = factValueSaid(c, f, after[f], undefined, undefined, after); return `${c.fieldLabel(f)} ${v === "none" ? "taken off" : v}`; });
}
