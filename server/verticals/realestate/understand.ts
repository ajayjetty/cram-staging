/**
 * Understanding the OPEN-ENDED half of a requirement, the part rules cannot bound.
 *
 * The deterministic reader (requirement.ts) is precise and safe for the things that have a
 * shape: sizes, rents, clear heights, dock doors, parking, towns. Every figure it emits is
 * checked against the owner's own words, so it can never invent a number. That is exactly
 * what it should keep doing.
 *
 * But "they sell high-end plumbing fixtures and want a showroom in front and warehouse in
 * back" is not a shape. A regex for "warehouse" is one more brittle rule, and the next
 * broker says "storage at the rear" or "back-of-house for stock" and it misses again. The
 * space TYPE, the front/back LAYOUT, what the client's BUSINESS actually is, and the
 * difference between a building spec and a description of the client's product, those are
 * language, and a small model reads them where a rule cannot.
 *
 * So this is a narrow model pass that returns ONLY those open-ended fields, and is told in
 * the prompt to emit NO numbers. The numbers stay with the guarded reader; nothing here can
 * reach a terms row or a document. If the call fails, or its reply holds no JSON, the error
 * is thrown as it is: no empty reading stands in for it, and none is kept in the cache.
 */
import { createHash } from "node:crypto";
import { invokeLLM } from "../../_core/llm";
import { cachedPlaces } from "../../placesCache";
import { extractJsonObject } from "../../businessContext";

export type Understanding = {
  /** The space type in a broker's words: "flex (showroom + warehouse)", "restaurant", … */
  spaceUse?: string;
  /** A front/back or percentage split, as the client put it. */
  layout?: string;
  /** What the client's business is, in a few words. */
  business?: string;
  /** Phrases that describe the client's PRODUCT/business, not a building requirement. */
  notBuildingSpecs: string[];
};

const EMPTY: Understanding = { notBuildingSpecs: [] };

/**
 * The same words get the same reading, every time.
 *
 * A requirement is understood by a model, and a model asked twice does not always say the
 * same thing: "3,000 feet medical office" was saved as medical, then read back a minute
 * later as office, and the card changed under the owner's eyes. So the reading is kept
 * by the text it came from, across restarts. A search whose words have not changed is
 * never re-read.
 */
export async function understandRequirement(said: string): Promise<Understanding> {
  // The owner's words only (the search's `said`, 10-16: his words kept as words, nothing of ours
  // under them), so the cache key stays what it was.
  const text = (said ?? "").trim();
  // HIS WORDS ARE READ WHATEVER THEIR LENGTH (the desk, 10-14, the owner's no-caps rule): only no words at all is nothing to read.
  if (!text) return EMPTY;
  const key = `understand:${createHash("sha1").update(text).digest("hex")}`;
  return cachedPlaces(key, UNDERSTANDING_TTL_MS, () => understandFresh(text));
}

/** A year: the words are the key, so a stale reading can only mean the words changed. */
const UNDERSTANDING_TTL_MS = 365 * 24 * 60 * 60 * 1000;

async function understandFresh(text: string): Promise<Understanding> {

  const prompt =
`You are a commercial real-estate tenant-rep assistant reading a client's space requirement.
Return ONLY a JSON object with the fields below and nothing else. Do NOT include any size,
rent, budget, or number, those are handled separately and must not appear here.

{
  "spaceUse": "the property TYPE a broker would search, e.g. retail, restaurant, office, medical, industrial, warehouse, flex, R&D, auto, coworking. If the client wants a showroom AND a warehouse, answer 'flex (showroom + warehouse)'. null if genuinely unclear.",
  "layout": "any front/back or split the client described, in their words, e.g. 'showroom in front, warehouse in back', '50% office / 50% lab'. null if none.",
  "business": "what the client's business IS, 2-4 words, e.g. 'plumbing-fixtures dealer'. null if not stated.",
  "notBuildingSpecs": ["any phrase that describes the client's PRODUCT or business, NOT a building requirement, e.g. 'high-end plumbing fixtures'. [] if none."]
}

Client requirement: "${text}"

JSON:`;

  const res = await invokeLLM({ messages: [{ role: "user", content: prompt }] } as never);
  const raw = ((res as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content ?? "") as string;
  const obj = extractJsonObject(raw);
  if (!obj) throw new Error(`Claude's reading of the requirement held no JSON, so the kind of space was not read. Its reply was: ${raw.trim().slice(0, 300) || "(empty)"}`);
  const str = (v: unknown): string | undefined => {
    const s = typeof v === "string" ? v.trim() : "";
    return s && s.toLowerCase() !== "null" ? s : undefined;
  };
  const list = Array.isArray(obj.notBuildingSpecs)
    ? obj.notBuildingSpecs.filter((x): x is string => typeof x === "string" && !!x.trim()).map(s => s.trim())
    : [];
  return { spaceUse: str(obj.spaceUse), layout: str(obj.layout), business: str(obj.business), notBuildingSpecs: list };
}

/**
 * A space's kind, as its own words say it (the owner, 10-05: no keyword list sorts a use into a kind).
 * The export's Space Use, or the kind Claude named, tidied for comparing: "industrial" and
 * "Industrial" are one kind; "Warehouse" is its own. Null for no words. Pure.
 */
export function exportForUse(spaceUse: string): string | null {
  const s = String(spaceUse ?? "").replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : null;
}

/**
 * Every Space Use a file's rows state, with how many rows state each, most first (a count). What
 * the inventory tells Claude, so a mixed file is said as mixed, with its numbers. Pure.
 */
export function exportUsesOf(listings: Array<{ attributes?: Record<string, unknown> }>): Array<{ use: string; rows: number }> {
  const tally = new Map<string, number>();
  for (const l of listings) {
    const v = l.attributes?.spaceUse;
    const use = typeof v === "string" ? exportForUse(v) : null;
    if (use) tally.set(use, (tally.get(use) ?? 0) + 1);
  }
  return Array.from(tally.entries()).map(([use, rows]) => ({ use, rows })).sort((a, b) => b.rows - a.rows);
}

/**
 * What kind of export a file is, from its rows' own Space Use: the use most of them state (a count).
 *
 * A CoStar lease export writes each listing's Space Use; when most rows agree, that is
 * the file. A file whose rows say nothing has no kind (its name is not read for one). Returns
 * the use and how many rows said so, or null when the file does not declare itself either way.
 * The kind marks a client page's listing "may have leased" with no turn of Claude's in it, so it
 * stays strict; Claude is told every use with its count instead (exportUsesOf, the inventory).
 */
export function exportUseOf(
  _fileName: string,
  listings: Array<{ attributes?: Record<string, unknown> }>,
): { use: string; rows: number; of: number } | null {
  const uses = exportUsesOf(listings);
  const counted = uses.reduce((n, u) => n + u.rows, 0);
  if (!counted) return null;
  // A file that is mostly one thing is that thing; a mixed file is nobody's mismatch.
  return uses[0].rows / counted >= 0.6 ? { use: uses[0].use, rows: uses[0].rows, of: counted } : null;
}
