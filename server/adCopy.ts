/**
 * Ad copy that is BORN inside the platform character limits.
 *
 * THE BUG THIS EXISTS FOR: the creative-generation prompts never mentioned the limits at
 * all. On a real plan, 3 of 4 Meta descriptions came back at 46–86 characters against
 * Meta's 30, and a Google headline at 31 against a hard 30, so the owner opened a plan
 * the crew had just written for them and got a wall of red warnings from the handoff
 * checklist. The copy was over-length at the moment it was created.
 *
 * Two halves, and BOTH are needed:
 *   1. `creativeLimitsPromptBlock()` tells the model the real numbers, per field, per
 *      platform, and what going over actually costs (Google rejects, Meta truncates).
 *   2. Everything below it is the deterministic net. An LLM cannot reliably count
 *      characters, it will confidently return a 34-character "30-character" headline -
 *      so the prompt reduces how much trimming is needed, it does not remove the need
 *      for it. `enforceCreativeLimits()` runs on the model's output BEFORE anything is
 *      persisted, so nothing over-limit ever reaches the database or the checklist.
 *
 * Everything here is pure and only ever SHORTENS copy. It never lengthens a field and
 * never writes a claim about the business, inventing "Same-Day Appointments!" to pad a
 * headline would be putting words in the owner's mouth.
 */

import { CREATIVE_LIMITS } from "./adPlatformSpecs";

// ─── Character counting ──────────────────────────────────────────────────────

/**
 * Code points, not UTF-16 units, an emoji is ONE character to Meta and Google and two
 * to `String.length`. Real generated copy in this app contains emoji (🌟), so counting
 * with `.length` both over-reports the length and would make us trim copy that fits.
 * `server/ads.ts` counts the same way; if these two ever disagree the owner sees a
 * warning about copy we already "fixed".
 */
export const charLen = (s: string): number => Array.from(s).length;

// ─── Trimming ────────────────────────────────────────────────────────────────

const SPACE = new Set([" ", "\t", "\n", "\r", " "]);

/**
 * Characters that are not part of a word. Deliberately a set rather than a `\p{...}`
 * regex: tsconfig sets no `target`, so TS treats it as ES5 and rejects the `u` flag.
 */
const PUNCT = new Set([
  ".", ",", "!", "?", ";", ":", "…",
  "\"", "'", "‘", "’", "“", "”",
  "(", ")", "[", "]", "{", "}",
  // dash-ok: a character set this trims at, never printed
  "-", "–", "—", "/", "|", "&", "*", "+", "=", "%", "@", "#", "~", "^", "<", ">", "`", "\\", "$",
]);

/**
 * A separator left hanging by a cut: a trailing comma, ampersand, dash or opening
 * bracket reads as though the sentence was severed (it was). Terminal `.`, `!`, `?` and
 * `…` are NOT in here, those are how a sentence is supposed to end.
 */
// dash-ok: a character set this trims at, never printed
const DANGLING = new Set([",", ";", ":", "&", "/", "|", "-", "–", "—", "(", "[", "{", "+", "*", "="]);

const isSpace = (c: string | undefined): boolean => c !== undefined && SPACE.has(c);
const isWordChar = (c: string | undefined): boolean => c !== undefined && !SPACE.has(c) && !PUNCT.has(c);

/** Drop trailing whitespace and any separator the cut left dangling. Only shrinks. */
function stripDangling(s: string): string {
  // parse-only: trims trailing whitespace when fitting ad copy to a character limit
  let out = s.replace(/\s+$/, "");
  while (out.length && DANGLING.has(out.charAt(out.length - 1))) {
    // parse-only: trims trailing whitespace when fitting ad copy to a character limit
    out = out.slice(0, -1).replace(/\s+$/, "");
  }
  return out;
}

/**
 * Hard cut at `max`, backing up to a word boundary ONLY when the cut lands inside a word.
 *
 * ⚠️ Learned the hard way: "Special Offer for New Patients!" is 31 characters, and the
 * ONLY character over is the `!`. The naive implementation ("cut, then back up to the
 * previous space") turns it into "Special Offer for New", silently deleting a word to
 * shed one exclamation mark. So we look at the character we are about to drop: if it is
 * punctuation or a space, the cut is already on a clean boundary and we keep the word.
 */
function wordBoundaryCut(chars: string[], max: number): string {
  let kept = chars.slice(0, max);
  const dropped = chars[max];
  if (isWordChar(dropped) && !isSpace(kept[kept.length - 1])) {
    let i = kept.length - 1;
    while (i >= 0 && !isSpace(kept[i])) i--;
    // `i <= 0` means one unbroken run of characters (a long URL, a compound word). There
    // is no boundary to back up to, so the hard cut stands rather than returning "".
    if (i > 0) kept = kept.slice(0, i);
  }
  return stripDangling(kept.join(""));
}

/**
 * The longest prefix within `max` that ends at a natural stop, end of sentence, or end
 * of a clause before a comma/semicolon/dash. A hard trim of copy that is wildly over
 * (86 → 30) reads like a transmission failure; stopping at a real boundary reads like
 * short copy. Returns "" when there is no such stop.
 */
function cleanStopCut(chars: string[], max: number): string {
  let best = -1;
  const n = Math.min(max, chars.length);
  for (let i = 0; i < n; i++) {
    const c = chars[i];
    const next = chars[i + 1];
    if (c === "." || c === "!" || c === "?" || c === "…") {
      // `next` being a space (or nothing) is what separates a sentence end from a
      // decimal point in "$4.50" or an initial in "A.M.", those we must not stop at.
      if (next === undefined || isSpace(next)) best = i + 1;
    // dash-ok: a character set this trims at, never printed
    } else if (c === "," || c === ";" || c === ":" || c === "–" || c === "—") {
      if (isSpace(next)) best = i; // exclude the separator itself
    }
  }
  return best > 0 ? stripDangling(chars.slice(0, best).join("")) : "";
}

/**
 * How much of the word-boundary trim we are willing to give up to end at a real stop.
 * Ending "Gentle care for kids." (21) instead of "Gentle care for kids. Ask" (25) is a
 * good trade; ending "We fix teeth fast." (18) instead of "We fix teeth fast. Call us"
 * (26) throws away a call to action to buy a full stop, and is not.
 */
const CLEAN_STOP_KEEP_RATIO = 0.8;

/**
 * Fit `text` into `max` characters, preferring readable stops, never lengthening.
 * Copy that already fits is returned UNCHANGED (same string, not a re-joined copy).
 */
export function fitToLimit(text: string, max: number): string {
  if (typeof text !== "string" || !text) return text;
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  if (max <= 0) return "";

  const word = wordBoundaryCut(chars, max);
  const clean = cleanStopCut(chars, max);
  if (clean && charLen(clean) >= charLen(word) * CLEAN_STOP_KEEP_RATIO) return clean;
  return word;
}

// ─── Per-platform enforcement ────────────────────────────────────────────────

export type CreativeField = "headline" | "primaryText" | "description";
const FIELDS: CreativeField[] = ["headline", "primaryText", "description"];

/** "any" = the creative never said which platform it is for. */
export type CreativePlatformKey = "google" | "meta" | "any";

/**
 * Which billing platform a creative belongs to. Matches `creativesFor` in `server/ads.ts`
 * on purpose, if the checklist thinks a creative is Meta's and we trimmed it to Google's
 * limits, the warning the owner sees is the one we were trying to prevent.
 */
export function creativePlatformKey(platform: unknown): CreativePlatformKey {
  const p = String(platform ?? "").toLowerCase();
  if (p.startsWith("google")) return "google";
  if (p.startsWith("meta") || p.startsWith("instagram") || p.startsWith("facebook")) return "meta";
  return "any";
}

/**
 * The limit for one field on one platform, straight from `CREATIVE_LIMITS` so the numbers
 * can never drift from the ones the checklist validates against. `null` = that platform
 * has no such field (Google responsive search ads have no primaryText).
 *
 * An UNTAGGED creative gets the STRICTER of the two, because `server/ads.ts` falls back
 * to showing untagged creatives under BOTH platforms, copy that only fits Meta would be
 * rejected the moment it appears under Google.
 */
export function limitFor(key: CreativePlatformKey, field: CreativeField): number | null {
  const g = (CREATIVE_LIMITS.google as Record<string, { max: number } | undefined>)[field]?.max;
  const m = (CREATIVE_LIMITS.meta as Record<string, { max: number } | undefined>)[field]?.max;
  if (key === "google") return g ?? null;
  if (key === "meta") return m ?? null;
  const both = [g, m].filter((n): n is number => typeof n === "number");
  return both.length ? both.reduce((a, b) => Math.min(a, b)) : null;
}

/**
 * Is this field one the platform can simply do without?
 *
 * Meta's link description is optional (`minCount: 0`); Google's responsive search ad
 * needs at least two descriptions or it is rejected. That difference decides what we do
 * when copy is too long to salvage, see `enforceCreativeLimits`.
 */
export function isOptionalField(key: CreativePlatformKey, field: CreativeField): boolean {
  const spec = (c: typeof CREATIVE_LIMITS.google | typeof CREATIVE_LIMITS.meta) =>
    (c as Record<string, { minCount?: number } | undefined>)[field]?.minCount;
  const g = spec(CREATIVE_LIMITS.google);
  const m = spec(CREATIVE_LIMITS.meta);
  if (key === "google") return g === 0;
  if (key === "meta") return m === 0;
  // Untagged copy can surface under either console, so it is only safely droppable when
  // NEITHER platform requires it.
  return g === 0 && m === 0;
}

/** Does this read as a finished thought, or did we cut someone off mid-sentence? */
// parse-only: sentence punctuation, to cut ad copy at a full stop under a platform limit
const endsCleanly = (v: string) => /[.!?]$/.test(v.trim());

/**
 * The longest COMPLETE sentence that fits in `max`, or "" if none does.
 *
 * `fitToLimit` deliberately won't give up a lot of copy just to end on a full stop, a
 * 26-character call to action beats an 18-character one. But when the alternative is
 * dropping the field entirely, a short whole sentence wins over nothing, so this is the
 * second thing we try rather than the first.
 */
function longestSentenceWithin(value: string, max: number): string {
  const chars = Array.from(value);
  let best = "";
  for (let i = 0; i < Math.min(chars.length, max); i++) {
    // parse-only: sentence punctuation, to cut ad copy at a full stop under a platform limit
    if (!/[.!?]/.test(chars[i])) continue;
    // "$4.50" is not the end of a sentence.
    // parse-only: a decimal point between digits is not a full stop
    if (chars[i] === "." && /\d/.test(chars[i + 1] ?? "") && /\d/.test(chars[i - 1] ?? "")) continue;
    best = chars.slice(0, i + 1).join("").trim();
  }
  return best;
}

/** One thing the net had to fix, so the caller can log what the model got wrong. */
export type CreativeFix = {
  index: number;
  platform: CreativePlatformKey;
  field: CreativeField;
  max: number;
  from: number;
  to: number;
  before: string;
  after: string;
};

/** Log-friendly one-liner: `Ad 2 (meta) description 86→30 chars (limit 30)`. */
export function describeFix(f: CreativeFix): string {
  return `Ad ${f.index + 1} (${f.platform}) ${f.field} ${f.from}→${f.to} chars (limit ${f.max})`;
}

/**
 * Trim every creative field to its platform's limit. Returns the corrected list plus
 * what had to change; creatives that were already compliant come back as the SAME object
 * reference, so "nothing to do" is genuinely a no-op.
 */
export function enforceCreativeLimits<T extends Record<string, any>>(
  creatives: T[] | unknown,
): { creatives: T[]; fixes: CreativeFix[] } {
  if (!Array.isArray(creatives)) return { creatives: [], fixes: [] };
  const fixes: CreativeFix[] = [];

  const out = creatives.map((c, index) => {
    if (!c || typeof c !== "object") return c;
    const key = creativePlatformKey((c as any).platform);
    let patched: Record<string, any> | null = null;

    for (const field of FIELDS) {
      const value = (c as any)[field];
      if (typeof value !== "string" || !value) continue;
      const max = limitFor(key, field);
      if (max === null) continue;
      let fitted = fitToLimit(value, max);
      if (fitted === value) continue;

      // Trimming 86 characters into 30 cannot end well: the real plan produced
      // "Caring and professional dental" and "Your journey to a healthier", fragments
      // that stop mid-thought and would run as live ad copy. When nothing salvageable
      // fits AND the platform treats the field as optional, an absent description beats
      // a broken one. Required fields (Google needs its descriptions) keep the trim,
      // because a rejected ad is worse still.
      if (!endsCleanly(fitted) && isOptionalField(key, field)) {
        fitted = longestSentenceWithin(value, max); // "" when nothing whole fits
      }

      fixes.push({
        index, platform: key, field, max,
        from: charLen(value), to: charLen(fitted),
        before: value, after: fitted,
      });
      const target: Record<string, any> = patched ?? { ...(c as any) };
      target[field] = fitted;
      // SHOWN AS SHORTENED, THE ORIGINAL BESIDE IT (the desk, 10-13, under the owner's rule 1: nothing changed
      // unseen). Kept on the creative with what it became, so the plan says it while the line still reads that way;
      // once he writes the line himself it is his, and nothing is said (shortenedLines).
      target.shortened = { ...(target.shortened ?? {}), [field]: { from: value, to: fitted, max } };
      patched = target;
    }
    return (patched ?? c) as T;
  });

  return { creatives: out as T[], fixes };
}

// ─── Prompt text ─────────────────────────────────────────────────────────────

const fieldRules = (key: "google" | "meta"): string => {
  const spec = CREATIVE_LIMITS[key] as Record<string, { max: number } | undefined>;
  return FIELDS.filter((f) => spec[f]).map((f) => `${f} ≤ ${spec[f]!.max} characters`).join(", ");
};

/**
 * The limits, in the prompt, in the form a copywriter needs them: which field, which
 * platform, how many characters, and what it costs to go over. Every number is
 * interpolated from `CREATIVE_LIMITS`, hardcoding them here is how a prompt ends up
 * teaching the model a limit the validator no longer agrees with.
 */
export function creativeLimitsPromptBlock(): string {
  const g = CREATIVE_LIMITS.google;
  const m = CREATIVE_LIMITS.meta;
  return `CHARACTER LIMITS: these are hard platform limits, not style guidance. Write copy that ALREADY fits. Do not write a long line and assume it will be shortened later.
- Google creatives ("google_search", "google_display"): ${fieldRules("google")}. Google REJECTS an asset that is over the limit, so one long headline means the ad never runs. Google Search has no primaryText, put the offer in the headline and description.
- Meta creatives ("meta_feed", "instagram_feed", "instagram_stories"): ${fieldRules("meta")}. Meta does not reject over-length copy, it TRUNCATES it mid-sentence in the feed, so the owner pays to show a sentence that stops halfway.
- The two that get missed most are the Meta description (${m.description.max} characters) and the Google headline (${g.headline.max} characters). At that length you are writing about four short words, a PHRASE, not a sentence. Do not start a sentence you cannot finish inside it.
- Count EVERY character: spaces, punctuation and emoji all count, and one emoji counts as one character.
- Across your "google_*" creatives, provide at least ${g.headline.minCount} distinct headlines and ${g.description.minCount} distinct descriptions, or Google rejects the ad at upload.
- Before returning, re-read each creative and count the characters in each field. If a field is over, rewrite it SHORTER: do not pad, do not abbreviate into nonsense.`;
}

/**
 * The customNote rule for both prompts. See NOTE_RESTATEMENTS for the failure this
 * prevents.
 */
export const CUSTOM_NOTE_PROMPT_RULE = `"audience.customNote" must describe WHO to target and WHY, qualitatively, the kind of person, their situation, the moment they'd search. It must NEVER restate the service radius, the daily budget, the age range or the campaign duration: those are stored as structured fields (radiusMiles, budgetDaily, ageBrackets, durationDays) and shown to the owner separately, so repeating them here makes the note WRONG the second the owner edits one of them. Write "neighbourhood families who need an appointment this week", never "target residents within a 5-mile radius on a $25/day budget".`;

/**
 * AT LAUNCH, WHOLE OR NOT AT ALL (the owner's rule 1, 10-13: what he approves is exactly what goes). Copy over a
 * platform's limit is never cut once he has said yes: the launch stops before anything is created, and says which
 * line, how long it is and what the platform takes. Returns the text unchanged when it fits. Pure.
 */
export function wholeAtLaunch(text: string, max: number, what: string, platform: string): string {
  const n = charLen(text);
  if (n > max) throw new Error(`The ${what} "${text}" is ${n} characters and ${platform} takes at most ${max}. Nothing was sent: it needs to be shorter first; it is never cut to fit.`);
  return text;
}

/** A line the crew's copy was shortened on, said beside the original. Only while the line still reads as shortened. */
export type ShortenedLine = { field: CreativeField; from: string; to: string; max: number };

/** The lines of one creative shortened before he saw them, that still read that way. Pure: the web client says them. */
export function shortenedLines(creative: unknown): ShortenedLine[] {
  const c = (creative ?? {}) as Record<string, any>;
  const s = (c.shortened ?? {}) as Record<string, { from?: unknown; to?: unknown; max?: unknown }>;
  return FIELDS.flatMap((field) => {
    const x = s[field];
    if (!x || typeof x.from !== "string" || typeof x.to !== "string") return [];
    return String(c[field] ?? "") === x.to ? [{ field, from: x.from, to: x.to, max: Number(x.max) || 0 }] : [];
  });
}
