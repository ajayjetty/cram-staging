import { forClaude } from "../../whichOne";

/**
 * A FIGURE AS CLAUDE PASSES IT (the owner, 10-05: no pattern code reads his words). Claude turns "two
 * dollars", "ten thousand feet" or "a couple of weeks" into the number itself; code checks only that it
 * is a number (a JSON number, or digits with an optional decimal point, thousands commas and a leading
 * dollar sign, as Claude may write one). Null otherwise. Pure.
 */
export function numberArg(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = typeof v === "string" ? v.trim() : "";
  // parse-only: a typed number with $ and commas
  return /^-?\$?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s) ? Number(s.replace(/[$,]/g, "")) : null;
}

/** A whole number of at least one (a count, a number of days). Null otherwise. Pure. */
export function countArg(v: unknown): number | null {
  const n = numberArg(v);
  return n != null && Number.isInteger(n) && n >= 1 ? n : null;
}


/**
 * A save that failed for a moment (audit D, 10-06: "say it again in a moment" scripted the owner).
 * The fact of what was and was not kept stays in the result; this paragraph tells Claude that the same
 * call, with the same arguments, tries it again. Pure.
 */
export const retryNote = (): string =>
  `\n\n${forClaude("the write named above failed for a moment; the same call with the same arguments tries it again.")}`;

/**
 * A failed save's own words, as the database gave them (Flow 4 on the bridge, 10-06: a swallowed error
 * left "could not file it just now" with no reason). The query layer wraps the database's error as
 * "Failed query: <the SQL>"; the database's message is its cause. Pure.
 */
export function failedWords(e: unknown): string {
  const cause = (e as { cause?: unknown })?.cause;
  const own = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  const words = (own || (e instanceof Error ? e.message : String(e ?? ""))).trim();
  return (words || "the database gave no reason").slice(0, 300);
}

/**
 * No client's needs to work from (audit D, 10-06: "Tell me what the client needs" scripted the owner).
 * The fact stays in the result; this paragraph names the tool and the typed arguments that take a
 * client's needs down, under the client named when there is one. Pure.
 */
export const needsNote = (client = ""): string =>
  `\n\n${forClaude(`save_search with ${client ? `the client "${client}" (its #id) and ` : ""}the needs he gives, each in its own list with his words (bounds, moveIn, towns, kinds, namedNeeds, featureNeeds), takes down what the client needs (searchIds [#id] for a search on file); if he has not said them, ask him.`)}`;
