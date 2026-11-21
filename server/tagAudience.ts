/**
 * HIS OWN TAGS AS AN AUDIENCE (Flow 6, 10-06). the contact door's op tag put "past client" on a contact, and
 * "email my past clients" was refused: create_campaign took only regulars, lapsed, lost, new and
 * occasional. Claude passes the tag names it read (typed `tags`); this reads them against the tags
 * his contacts actually carry, forgiving case and format only, and says which are not on anyone.
 * Which tag he means is Claude's call; nothing here reads his sentence.
 */
import type { SegmentCriteria } from "./segments";

/** Tag names Claude passed, read forgivingly: a list, one name, or "a, b". Each once, in order. */
export function tagNamesOf(v: unknown): string[] {
  // parse-only: a list Claude sent as text is split at its commas, the shape of what was sent
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  const out: string[] = [];
  for (const x of raw) {
    const t = String(x ?? "").trim();
    if (t && !out.some((o) => tagKey(o) === tagKey(t))) out.push(t);
  }
  return out;
}

/**
 * A tag's key, for comparing two spellings of one tag: case, spaces, hyphens and underscores do
 * not count, and neither does a plural "s" at the end ("Past-Clients" is "past client").
 */
export function tagKey(t: string): string {
  // parse-only: format of a label (case, separators, a trailing plural s), never its meaning
  return String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/s$/, "");
}

/** Every tag his contacts carry, each once, as first stored. */
export function tagsOnFile(contacts: Array<{ tags?: unknown }>): string[] {
  const out: string[] = [];
  for (const c of contacts) {
    for (const t of Array.isArray(c.tags) ? c.tags : []) {
      const s = String(t ?? "").trim();
      if (s && !out.some((o) => tagKey(o) === tagKey(s))) out.push(s);
    }
  }
  return out;
}

/**
 * The tags Claude passed, read against his: `found` holds every stored spelling of each asked tag
 * (so a contact tagged "Past client" and one tagged "past clients" are both reached), `missing`
 * the asked names no contact carries.
 */
export function matchTags(asked: string[], contacts: Array<{ tags?: unknown }>): { found: string[]; missing: string[]; onFile: string[] } {
  const stored: string[] = [];
  for (const c of contacts) for (const t of Array.isArray(c.tags) ? c.tags : []) {
    const s = String(t ?? "").trim();
    if (s && !stored.includes(s)) stored.push(s); // parse-only: membership in a typed list, our own keys or ids
  }
  const found: string[] = [];
  const missing: string[] = [];
  for (const a of asked) {
    const hits = stored.filter((s) => tagKey(s) === tagKey(a));
    if (!hits.length) missing.push(a);
    for (const h of hits) if (!found.includes(h)) found.push(h); // parse-only: membership in a typed list, our own keys or ids
  }
  return { found, missing, onFile: tagsOnFile(contacts) };
}

/** The contacts carrying any of these tags (as stored). */
export function carryingTags<T extends { tags?: unknown }>(contacts: T[], tags: string[]): T[] {
  const want = new Set(tags.map(tagKey));
  return contacts.filter((c) => (Array.isArray(c.tags) ? c.tags : []).some((t) => want.has(tagKey(String(t ?? "")))));
}

/** The saved audience's name and criteria for these tags, as asked. */
export function tagAudience(asked: string[], found: string[]): { name: string; criteria: SegmentCriteria } {
  return { name: `Tagged ${asked.join(" or ")}`, criteria: { tags: found } };
}
