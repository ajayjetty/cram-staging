/**
 * WHAT A READ COULD NOT PLACE, SAID BEFORE IT SAYS DONE (build-1030 M3, L217: a report's "Building Contig SF" and "Divisible" were
 * kept aside among the extras, its towns were empty, and the upload said it was finished; matching then judged every space by the
 * building's range). From this document's own read lines, no model call and no word read: each extras key the read kept aside,
 * with how many rows hold it and one value as printed; and each of the fields matching needs (OUR fields, a fixed list) that no row
 * states. Those are asked before the upload says done. Pure.
 */
import type { PropertyLine, SuiteLine } from "./handback";

/** The fields matching and comparing need, each by the suite fields that state it (any one stating it counts) and its plain name. */
const NEEDED: Array<{ fields: Array<keyof SuiteLine>; said: string }> = [
  { fields: ["sf_min", "sf_max"], said: "the size" },
  { fields: ["largest_contiguous_sf"], said: "the largest contiguous size" },
  { fields: ["divisible"], said: "whether a space is divisible" },
  { fields: ["rent_min", "rent_max"], said: "the asking rent" },
  { fields: ["space_use_kinds"], said: "the kind of space" },
  { fields: ["city", "zip"], said: "the town or ZIP" },
  { fields: ["availability"], said: "when it is available" },
];

export type Unplaced = {
  /** Each key kept aside among the extras: the rows that hold it and one value as printed. */
  keptAside: Array<{ key: string; rows: number; example: string }>;
  /** Each needed field no row states, by its plain name. */
  notStated: string[];
};

const stated = (x: unknown): boolean => {
  const v = (x as { value?: unknown } | null | undefined)?.value;
  return v != null && !(Array.isArray(v) && !v.length);
};

/** What this read kept aside and which needed fields no row states. Pure. */
export function unplacedOf(suites: SuiteLine[], properties: PropertyLine[]): Unplaced {
  const kept = new Map<string, { rows: number; example: string }>();
  for (const line of [...suites, ...properties]) {
    for (const [key, e] of Object.entries((line as { extras?: Record<string, { raw?: string }> }).extras ?? {})) {
      const k = kept.get(key) ?? { rows: 0, example: String(e?.raw ?? "") };
      k.rows++;
      kept.set(key, k);
    }
  }
  const keptAside = Array.from(kept.entries()).map(([key, k]) => ({ key, ...k })).sort((a, b) => b.rows - a.rows || a.key.localeCompare(b.key));
  const notStated = suites.length ? NEEDED.filter((n) => !suites.some((s) => n.fields.some((f) => stated(s[f])))).map((n) => n.said) : [];
  return { keptAside, notStated };
}

/** A key as words for the owner: the read's own name for the column, its underscores as spaces. Pure. */
const keySaid = (key: string) => key.split("_").join(" ");

/** The lines said with the upload's result: the columns kept aside, then the question for each needed field no row states. Pure. */
export function unplacedLines(u: Unplaced): string {
  const aside = u.keptAside.length
    ? ` Kept aside, not placed in a field: ${u.keptAside.map((k) => `${keySaid(k.key)} (${k.rows.toLocaleString("en-US")} row${k.rows === 1 ? "" : "s"}${k.example ? `, e.g. "${k.example}"` : ""})`).join("; ")}.`
    : "";
  const ask = u.notStated.length
    ? ` Before this is done: no row states ${u.notStated.length > 1 ? `${u.notStated.slice(0, -1).join(", ")} or ${u.notStated[u.notStated.length - 1]}` : u.notStated[0]}. Which column holds ${u.notStated.length === 1 ? "it" : "each"}, or is it not in this file?`
    : "";
  return `${aside}${ask}`;
}
