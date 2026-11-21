/**
 * NO EM DASHES IN WHAT THE OWNER READS (Bug 45).
 *
 * The owner's rule, for every word that reaches them. The fixed sentences were cleaned
 * one by one, and the replies still carried dashes: the model writes them by habit
 * ("Got the update on 480-484 Oakmead Pky, base rate is now set at $2.30"), and tool
 * text handed them to it. So the rule is kept where a reply is written, in code, for
 * every path at once. A dash between words becomes a comma; one at the edge of a line
 * goes. An en dash between two figures is a range and reads "to" ("10,000 to 35,000",
 * the owner, 10-05); an en dash anywhere else stays.
 */
/**
 * OUR LOG LINES ARE NEVER WORDS FOR THE OWNER (the desk, 09-29). "[OneLayer] the answer round
 * wrote nothing" is what the server tells itself; no reply may carry a line like it, whatever
 * path wrote the reply. Only our own prefixes: "[Retail · CBRE]" and "[Open](url)" stay.
 */
const LOG_LINE = /^\s*\[(?:OneLayer|ChatRouter|LLM|Orchestrator|Chat|Scheduler|documents|Documents|requirement|asked)\]/;
export function withoutLogLines(text: string): string {
  if (!text || !text.includes("[")) return text; // parse-only: a bracket character, before the log-line check
  const lines = text.split("\n");
  const kept = lines.filter((l) => !LOG_LINE.test(l)); // parse-only: our own server log prefixes
  return kept.length === lines.length ? text : kept.join("\n");
}

/**
 * A TABLE CELL THAT IS ONLY A DASH IS A VALUE NOT STATED (the owner's test, 10-18: the dash rule below turned a "-" cell
 * into a stray ","). Said as "not stated", the words every record uses for a missing value. A table's own rule row
 * ("|---|:--|") is left as it is. Pure.
 */
function dashCellsNotStated(line: string): string {
  const t = line.trim();
  // parse-only: a markdown table row, and its rule row of pipes, dashes and colons
  if (!t.startsWith("|") || /^[|:\-\s]+$/.test(t)) return line;
  // parse-only: a cell holding nothing but one dash character
  return line.replace(/\|[ \t]*[-–—][ \t]*(?=\|)/g, "| not stated ");
}

export function withoutEmDashes(text: string): string {
  text = withoutLogLines(text);
  // parse-only: a pipe character, before the table-cell check
  if (text && text.includes("|")) text = text.split("\n").map(dashCellsNotStated).join("\n");
  // A range between two figures reads "to" (parse-only: digits either side of the dash).
  if (text && text.includes("\u2013")) text = text.replace(/(\d)[ \t]*\u2013[ \t]*(?=\$?\d)/g, "$1 to ");
  // An en dash standing for a minus before a figure, in a table or a line ("\u2013$17,440", the realtor's #3747), is a plain
  // minus sign (parse-only: the dash right before a figure, at a cell or word start).
  if (text && text.includes("\u2013")) text = text.replace(/(^|[\s|(])\u2013(?=\$?\d)/gm, "$1-");
  // dash-ok: the cleaner looks for the dash it removes
  if (!text || !text.includes("—")) return text; // parse-only: em dash punctuation
  return text
    .split("\n")
    .map((line) => line
      // At the start or end of a line (after list markers or bold), there is nothing to join.
      .replace(/^(\s*(?:[-*]|\d+\.)?\s*(?:\*\*)?)\s*—\s*/, "$1") // parse-only: em dash punctuation
      .replace(/\s*—\s*((?:\*\*)?\s*)$/, "$1") // parse-only: em dash punctuation
      // Between words: a comma, and no doubled punctuation.
      .replace(/([,;:.!?])?\s*—\s*/g, (_m, p: string | undefined) => (p ? `${p} ` : ", ")) // parse-only: em dash punctuation
      .replace(/,\s*,/g, ",")) // parse-only: doubled commas left by the dash rule
    .join("\n");
}

/** The same rule on a chat result's `reply`, whatever else the result carries (Bug 45). */
export function withoutEmDashesIn<T>(result: T): T {
  const r = result as unknown as { reply?: unknown } | null;
  return r && typeof r === "object" && typeof r.reply === "string"
    ? ({ ...(r as object), reply: withoutEmDashes(r.reply) } as T)
    : result;
}

/** A title's first em dash is its colon ("Letter of intent — 23482 Farley St" reads "Letter of intent: 23482 Farley St", Bug 81). */
/**
 * A DOCUMENT'S TITLE, THE ONE RULE (the owner 11-05: a client and street joined by a dash in the chip, the panel and the forms card): the
 * kind's colon names what follows ("Letter of intent: ..."); every other spaced dash in it is a comma. Used where a title is written and
 * where one is read. Pure.
 */
export function documentTitle(title: string): string {
  const t = title ?? "";
  return nameWithoutDashes(t.includes(": ") ? t : titleWithoutEmDashes(t)); // parse-only: our own colon, put there by this rule
}

export function titleWithoutEmDashes(title: string): string {
  // The first spaced dash names what follows (an em dash, or an en dash between words, 11-05); a range of figures stays a range.
  return withoutEmDashes((title ?? "").replace(/\s*—\s*|(?<![\d:]|[AaPp][Mm])\s+–\s+(?!\$?\d+(?:[.,:]\d+)*\s*(?:[AaPp][Mm])?$)/, ": ")); // parse-only: dash punctuation
}

/**
 * The same rule for what the server lays out for the owner beside a reply: a card, a row on
 * Today, a notification (the sweep of 10-01). Only the fields that hold OUR wording are
 * cleaned: a title, a label, a line. A drafted message, a record's own value, a link and what
 * a button sends are left exactly as they are, so nothing the owner typed is changed and
 * nothing a button says is altered.
 */
export const OUR_WORDING = new Set([
  "title", "subtitle", "note", "label", "rightLabel", "meta", "right", "line", "when", "next", "needsYou", "needs",
  "waitingOn", "wouldDo", "worthALook", "alsoHeard", "why", "sub", "what", "confirm", "fit", "facts", "name", "reason", "heading",
  "soWhat", "hint",
]);

export function withoutEmDashesAt<T>(value: T, keys: ReadonlySet<string> = OUR_WORDING): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object" || v instanceof Date) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      out[k] = typeof x === "string"
        // dash-ok: the cleaner looks for the dash it removes
        ? (keys.has(k) && x.includes("\u2014") ? (k === "title" || k === "name" ? titleWithoutEmDashes(x) : withoutEmDashes(x)) : x) // parse-only: em dash punctuation
        : walk(x);
    }
    return out;
  };
  return walk(value) as T;
}

/**
 * A NAME WITH NO DASH (Stable 1.0 item 1, the desk 10-28: a deal Claude named "<client> \u2013 <street> Suite <suite>" read so on
 * his card and in its asks): a name's parts joined by a dash with a space either side, en or em, are joined by a comma. For a record's
 * name only (a deal, a document), never running text: "9:00 AM \u2013 5:00 PM" in a sentence is a range, said by withoutEmDashes. The stored
 * name is untouched; this is what the screen says. Pure.
 */
export function nameWithoutDashes(name: string): string {
  return withoutEmDashes(name).replace(/[ \t]+[\u2013\u2014][ \t]+/g, ", "); // parse-only: a spaced dash inside a record's own name
}
