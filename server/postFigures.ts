/**
 * A POST'S FIGURES COME ONLY FROM HIS RECORDS (desk 1fy item 9; IMPACT-2.12 section 5, the desk's 1de 3, rules 3 and 4).
 *  - Claude names each figure a post states as {ref: {kind, id}, field}; code reads it from that record's typed column through the one
 *    resolver and prints it as the record shows it (entities/display.ts saidOf: "$1.55/SF/mo NNN"). None on file: "not on file", named.
 *  - The writer is given each figure as a slot [[n]] and writes the slot, never the figure; code fills the slot.
 *  - A digit in the writer's words that is not in a slot and not in his own words for this post is refused as data (figure_in_words),
 *    and nothing is saved. A character comparison with his words; no meaning is read.
 */
export type FigureAsked = { ref: { kind: string; id: number }; field: string };
export type FigureSlot = { n: number; kind: string; id: number; field: string;
  /** The record's name, as the one resolver gives it. */ of: string;
  /** As the record shows it; null when none is on file. */ said: string | null };
export const NOT_ON_FILE = "not on file";

export class PostRefused extends Error {
  constructor(readonly data: { refused: "figure_in_words"; where: string[] } | { refused: "unknown_slot"; slots: number[] } | { refused: "figure_not_read"; figures: Array<{ kind: string; id: number; field: string; why: string }> }) {
    super(`the post was not saved: ${data.refused}`);
  }
}

/** Each figure asked, read from its record by #id in this account. A record or field not on file is refused as data, never guessed. */
export async function readFigures(businessId: number, asked: FigureAsked[]): Promise<FigureSlot[]> {
  if (!asked.length) return [];
  const [{ recordsFor }, { zoneOfId }, { allEntities }, { storeOf }, { saidOf, NOT_STATED }, { resolveRef }] = await Promise.all([
    import("./verticalModule"), import("./zone"), import("./entities/registry"), import("./entities/store"), import("./entities/display"), import("./resolver")]);
  const [kinds, tz, all] = await Promise.all([recordsFor(businessId), zoneOfId(businessId), allEntities()]);
  const out: FigureSlot[] = [];
  const failed: Array<{ kind: string; id: number; field: string; why: string }> = [];
  for (let i = 0; i < asked.length; i++) {
    const f = asked[i];
    const r = await resolveRef(businessId, { by: "id", kind: f.ref.kind, id: f.ref.id }, kinds, tz);
    if (!("one" in r)) { failed.push({ ...f.ref, field: f.field, why: "refused" in r ? r.refused : "no such record on file" }); continue; }
    let said: string | null | undefined;
    for (const name of kinds.find((k) => k.kind === f.ref.kind)?.entities ?? []) {
      const c = all.get(name);
      if (!c) continue;
      // A field, a fact, or a range by its own name (a market listing's "rent"): a range is said whole where its smallest fact stands.
      const range = (c.ranges as Record<string, { min: string }> | undefined)?.[f.field];
      const fact = range?.min ?? c.fields[f.field]?.fact ?? (c.facts[f.field] ? f.field : null);
      if (!fact) continue;
      const p = await storeOf(c as never).get(businessId, f.ref.id);
      if (!p) continue;
      const v = saidOf(c as never, p as never, tz)[fact];
      said = v == null || v === "" || v === NOT_STATED ? null : v;
      break;
    }
    if (said === undefined) { failed.push({ ...f.ref, field: f.field, why: `a ${f.ref.kind} keeps no field ${f.field}` }); continue; }
    out.push({ n: i + 1, kind: f.ref.kind, id: f.ref.id, field: f.field, of: r.one.display, said });
  }
  if (failed.length) throw new PostRefused({ refused: "figure_not_read", figures: failed });
  return out;
}

// parse-only: our own slot form [[n]], never his words
const SLOT = /\[\[(\d+)\]\]/g;
// parse-only: a run of digits, compared character by character with his own words (the desk's 1de 3, 1df)
const DIGITS = /\d+/g;

/** The digit runs in words that are neither a slot nor in his own words for this post. Pure. */
export function digitsBeyond(words: string, his: string): string[] {
  // parse-only: the digit runs of his own words, compared by character (the desk's 1de 3, 1df), no meaning read
  const own = new Set(his.match(DIGITS) ?? []);
  // parse-only: the writer's digit runs outside our own slots, compared by character with his, no meaning read
  return (words.replace(SLOT, "").match(DIGITS) ?? []).filter((d) => !own.has(d));
}

/** Words with each slot filled from its figure; the slot numbers that name no figure. Pure. */
export function fillSlots(words: string, slots: FigureSlot[]): { text: string; unknown: number[] } {
  const unknown: number[] = [];
  const text = words.replace(SLOT, (all, n: string) => {
    const s = slots.find((x) => x.n === Number(n));
    if (!s) { unknown.push(Number(n)); return all; }
    return s.said ?? NOT_ON_FILE;
  });
  return { text, unknown };
}

/** Every string at one of `keys` (the writer's own words, PAGE_WORDS), through `fn`, the rest as it is. Pure. */
export function atWords<T>(value: T, keys: ReadonlySet<string>, fn: (key: string, words: string) => string): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object" || v instanceof Date) return v;
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, typeof x === "string" ? (keys.has(k) ? fn(k, x) : x) : walk(x)]));
  };
  return walk(value) as T;
}

/** The figures with none on file, as the result names them. Pure. */
export const notOnFile = (slots: FigureSlot[]) => slots.filter((s) => s.said == null).map((s) => ({ kind: s.kind, id: s.id, field: s.field, of: s.of }));
