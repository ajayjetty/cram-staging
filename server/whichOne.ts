/**
 * WHICH ONE? CLAUDE PASSES THE ID (the audit of 10-05, category A: "code picks the input itself").
 *
 * A tool that needs a record (a draft, a post, a survey, an upload, a change, a photo) acts on the
 * one Claude passed by its id, and on no other. With none passed it writes nothing and hands Claude
 * a note: the candidates on file, each with its #id, and the argument to pass. The newest, the
 * first, the default and the record a name looked most like are never taken. A name Claude typed
 * may order or narrow the candidates shown; it never decides.
 *
 * One helper, so every tool says it the same way and nothing is said to the owner by code.
 */

/** A note for Claude, on its own paragraph. */
import { andMore } from "../shared/moreLine";

/** The mark a note for Claude opens with: its one definition (DECISIONS 1bx); every reader that takes such notes out imports it. */
export const FOR_CLAUDE_MARK = "[For you, not the owner:";
export const forClaude = (what: string): string => `${FOR_CLAUDE_MARK} ${what}]`;

/**
 * A FACT GOES ON ANY CONTACT (the realtor's live turn #3736, 10-15: "I couldn't add a note on the contact", said with
 * nothing tried). remember files a fact on the contact whose id it is given (aboutKind contact, aboutId), one just put on file included.
 */
export const NOTE_ON_ANY_CONTACT = forClaude("a fact can be kept on any contact, one just added included: remember with aboutKind \"contact\" and aboutId that contact's id.");

/** remember's result when no note was replaced by its #id (the realtor's #3741): earlier notes stand beside the new one. */
export const NOTES_STAND_BESIDE = forClaude("no note was replaced: replaces takes a note's #id, and none was replaced, so earlier notes on the same thing stand beside this one. Never say a note was rewritten, updated or replaced.");

/**
 * An id Claude passed, read forgivingly: 12, "12", "#12", " # 12 ". Null when nothing was passed,
 * or when what was passed is not a whole number above zero.
 */
export function idOf(v: unknown): number | null {
  if (v == null || typeof v === "boolean") return null;
  // parse-only: our own id format, digits after an optional "#"
  const t = String(v).trim().replace(/^#\s*/, "");
  // parse-only: digits of an id
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Several ids Claude passed, read forgivingly: a list, one id, or "12, #14". Each once, in order. */
export function idsOf(v: unknown): number[] {
  // parse-only: a list Claude sent as text is split at its commas, the shape of what was sent
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : v == null ? [] : [v];
  const out: number[] = [];
  // parse-only: each id once
  for (const x of raw) { const n = idOf(x); if (n != null && !out.includes(n)) out.push(n); }
  return out;
}

/** Whether Claude passed anything at all for an id (a wrong one is still refused, never ignored). */
export const passed = (v: unknown): boolean => v != null && String(v).trim() !== "";

export type Candidate = { id: number | string; line: string };

/**
 * The note when a tool needs a record Claude did not pass, or passed one that is not on file:
 * nothing was done, the candidates with their ids (the first `max`), and how to call again.
 */
export function whichOne(o: {
  /** The tool's name, as Claude calls it. */
  tool: string;
  /** The argument that takes the id. */
  arg: string;
  /** What the record is, in a few words: "email draft", "survey". */
  what: string;
  candidates: Candidate[];
  /** What was not done, after "nothing was": "sent", "posted", "undone". */
  done: string;
  /** Said first, when Claude passed an id that is not on file. */
  unknown?: string;
  /** Said when there is no candidate at all. */
  none?: string;
  max?: number;
}): string {
  const max = o.max ?? 8;
  const shown = o.candidates.slice(0, max);
  const list = shown.map((c) => `#${c.id} ${c.line}`).join("; ");
  // The rest past `max` by their #ids and names (bug 5): "(and N more)" with no ids left them unpickable.
  const rest = o.candidates.slice(max);
  const more = andMore(rest.length, rest.map((c) => `#${c.id} ${c.line}`).join("; "));
  const head = `${o.unknown ? `${o.unknown} ` : ""}Nothing was ${o.done}.`;
  if (!shown.length) return forClaude(`${head} ${o.none ?? `There is no ${o.what} on file.`}`);
  return forClaude(`${head} ${o.tool} needs ${o.arg}: the #id of the ${o.what} he means; it never picks one itself. `
    + `On file: ${list}${more ? ` (${more})` : ""}. Call it again with ${o.arg} set to one of these; if his words do not say which, ask him by its name.`);
}


