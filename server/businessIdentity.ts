/**
 * Identity drift, when the business's free-text notes contradict its real record.
 *
 * THE BUG THIS EXISTS FOR
 * -----------------------
 * `businesses.knowledgeBase` is prose the AI reads on every call. It had accumulated:
 *
 *   "Demo Dental Care is located at 650 California St, San Francisco, CA and can be
 *    reached at +91 9873704932..."
 *
 * while the actual record said Dental Beauty Islington, 103-104 Upper St London N1,
 * 020 7359 6103. `buildBusinessContext` injects BOTH into the same prompt, so every
 * model call was handed two contradictory answers for the same question and picked one.
 * That is not a stale-data problem, it is a TWO-SOURCES-OF-TRUTH problem.
 *
 * THE RULE
 * --------
 * Identity, name, address, phone, website, lives in structured columns and is already
 * injected structurally. Notes must never restate it. Notes are for what has no column:
 * services, specialisms, staff, policies.
 *
 * The defence: `detectIdentityDrift()` finds drift already frozen into prose, so the owner
 * can be ASKED. We never silently rewrite the owner's own words. (The other one,
 * `restatesIdentity()`, guarded the background fact capture, which went with the old
 * planner in Improvement 35.)
 *
 * Detection is deliberately CONSERVATIVE. A false positive here is a notice accusing an
 * owner of being wrong about their own business, so every check demands a concrete,
 * comparable value on both sides; anything ambiguous returns nothing.
 */

// The business NAME is not compared: picking a name out of the owner's prose needs a reading of
// what the sentence claims, and no model reads these notes here (the pattern went 10-05).
export type IdentityField = "phone" | "address" | "website";

export type IdentityDrift = {
  field: IdentityField;
  /** What the structured record says, the value we'd switch to. */
  profileValue: string;
  /** The contradicting value found in the notes, quoted back to the owner. */
  notesValue: string;
  /** The sentence it appeared in, so the owner can judge for themselves. */
  context: string;
};

type BizLike = {
  name?: string | null;
  phone?: string | null;
  address?: string | null;
  website?: string | null;
  knowledgeBase?: string | null;
};

// ── helpers ─────────────────────────────────────────────────────────────────

/** Digits only, so "+91 9873704932", "(020) 7359 6103" and "02073596103" compare. */
export function phoneDigits(s: string): string {
  return (s ?? "").replace(/\D+/g, ""); // parse-only: the digits of a number
}

/** Two phone numbers are "the same" if one's significant tail matches the other's.
 *  Country codes and trunk zeros make exact comparison useless (+44 20 7359 6103 vs
 *  020 7359 6103 are the same line). Compare the last 7 digits, enough to be a real
 *  subscriber number, short enough to survive prefix differences. */
export function samePhone(a: string, b: string): boolean {
  const A = phoneDigits(a), B = phoneDigits(b);
  if (A.length < 7 || B.length < 7) return false;
  return A.slice(-7) === B.slice(-7);
}

// Abbreviations whose trailing period is NOT a sentence end. Without these,
// "The practice is led by Dr. Mary Anne Baysac" splits into three "sentences" and
// stripDriftingSentences rejoins them across newlines, shredding the owner's notes.
const ABBREV = /\b(?:dr|drs|mr|mrs|ms|miss|prof|rev|hon|st|ave|rd|blvd|apt|ste|no|inc|ltd|llc|plc|co|corp|dept|est|approx|vs|etc|e\.g|i\.e|a\.m|p\.m|u\.k|u\.s)\.$/i;

/** Split prose into sentences so a drift can be quoted in context. */
function sentences(text: string): string[] {
  const out: string[] = [];
  for (const block of String(text ?? "").split(/\n+/)) {
    let buf = "";
    // Keep the delimiter with its chunk so abbreviation checks can see the period.
    for (const chunk of block.split(/(?<=[.!?])\s+/)) {
      buf = buf ? `${buf} ${chunk}` : chunk;
      // A chunk ending in a known abbreviation isn't a sentence end, keep accumulating.
      // Same for a lone initial ("A."), which is how middle names break.
      if (ABBREV.test(buf) || /\b[A-Z]\.$/.test(buf)) continue; // parse-only: sentence boundaries for quoting a sentence back; decides nothing
      out.push(buf.trim());
      buf = "";
    }
    if (buf.trim()) out.push(buf.trim());
  }
  return out.filter(Boolean);
}

const PHONE_RE = /(\+?\d[\d\s().-]{6,}\d)/g;
const URL_RE = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)\b/gi;

/** Host without protocol/www, lowercased, "https://www.x.co.uk/a" -> "x.co.uk". */
export function hostOf(s: string): string | null {
  const raw = String(s ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); // parse-only: a URL's scheme
    return u.hostname.replace(/^www\./i, "").toLowerCase(); // parse-only: a host name's www
  } catch {
    return null;
  }
}

// ── find drift already frozen into prose ────────────────────────────────────

/**
 * Compare the notes against the structured record. Returns only CONCRETE
 * contradictions, a value present on both sides that disagrees. Missing data,
 * vagueness, or an unparseable note yields nothing rather than a guess.
 */
export function detectIdentityDrift(biz: BizLike): IdentityDrift[] {
  const notes = String(biz.knowledgeBase ?? "").trim();
  if (!notes) return [];
  const drifts: IdentityDrift[] = [];

  //, phone -
  if (biz.phone && phoneDigits(biz.phone).length >= 7) {
    for (const s of sentences(notes)) {
      for (const m of Array.from(s.matchAll(PHONE_RE))) { // parse-only: a phone number's form
        const found = m[1].trim();
        if (phoneDigits(found).length < 7) continue;
        if (samePhone(found, biz.phone)) continue;
        drifts.push({ field: "phone", profileValue: biz.phone, notesValue: found, context: s });
        break;
      }
      if (drifts.some((d) => d.field === "phone")) break;
    }
  }

  //, address, not compared: which sentence of the notes claims where the business is needs a reading of
  // what it says, and no word list decides that (the owner's rule 14, 10-16: "located at", "based in" went).

  //, website -
  if (biz.website && hostOf(biz.website)) {
    const realHost = hostOf(biz.website)!;
    outer: for (const s of sentences(notes)) {
      for (const m of Array.from(s.matchAll(URL_RE))) { // parse-only: a URL's form
        const h = hostOf(m[1]);
        // Ignore bare words that merely look domain-ish, and non-site mentions.
        if (!h || !h.includes(".") || h === realHost) continue; // parse-only: a host name's dot
        if (/\.(png|jpg|jpeg|gif|svg|webp)$/i.test(h)) continue; // parse-only: a file name's extension
        drifts.push({ field: "website", profileValue: biz.website, notesValue: h, context: s });
        break outer;
      }
    }
  }

  return drifts;
}

/** One-line, owner-readable summary for the notice. */
export function describeDrift(drifts: IdentityDrift[]): string {
  if (!drifts.length) return "";
  const label: Record<IdentityField, string> = {
    phone: "phone number", address: "location", website: "website",
  };
  const parts = drifts.map((d) => `your notes say your ${label[d.field]} is “${d.notesValue}”, but your profile says “${d.profileValue}”`);
  if (parts.length === 1) return `Quick check: ${parts[0]}.`;
  return `Quick check: ${parts.slice(0, -1).join("; ")}; and ${parts[parts.length - 1]}.`;
}

/**
 * Remove the sentences that carry drift, leaving everything else untouched.
 * Used only when the owner explicitly says "use my profile", we never rewrite an
 * owner's words on our own initiative, and we delete whole sentences rather than
 * surgically editing them, because half-rewritten prose reads worse than a gap.
 */
export function stripDriftingSentences(notes: string, drifts: IdentityDrift[]): string {
  if (!drifts.length) return notes;
  const bad = new Set(drifts.map((d) => d.context.trim()));
  return sentences(notes).filter((s) => !bad.has(s.trim())).join("\n").trim();
}
