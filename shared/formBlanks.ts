/**
 * A FORM'S BLANKS AS HE IS SHOWN THEM (Improvement 162, the form check at upload): three lists, each blank by
 * the words of its own line. One place for the web's card, the phone and the message in chat, so the three can
 * never sort a blank differently. Nothing here reads a form for meaning: which field a blank takes is Claude's
 * reading, stored on the form; this only sorts what is stored and shows it. Pure.
 */

/** A blank Claude said to leave exactly as the form writes it (server/templates/mapping.ts OPTIONAL_BLANK). */
export const LEFT_AS_WRITTEN = "optional";

export type FormBlank = {
  token: string; label?: string; rowLabel?: string; field: string | null;
  /** The token is words of the blank's own line, and only this part of them is replaced. */
  part?: string;
};

/**
 * A blank by the words of its own line: named with its line, those words with the part the value replaces shown
 * as "..." ("On behalf of ..."); else the words to its left on its row, or its own label. Parse-only.
 */
export function blankShown(p: FormBlank): string {
  const token = String(p.token ?? "");
  // parse-only: a blank's token inside its own form line (DOCX structure)
  if (p.part && p.part !== token && token.includes(p.part)) return token.replace(p.part, "...").replace(/\s+/g, " ").trim();
  // A row label that holds another blank names that one (the tester's retest, 10-12, T3: "(City)" was shown as
  // "Property: (Property Address),"): then the blank is shown by its own words. The same rule as the fill (generate.ts).
  // parse-only: a parenthesis in a row label (form structure)
  const rowNamesItself = !!p.rowLabel && !/\([^()]*[A-Za-z][^()]*\)/.test(p.rowLabel);
  // parse-only: a trailing colon on a label
  return ((rowNamesItself ? p.rowLabel : "") || p.label || p.rowLabel || token).replace(/:$/, "").trim() || token;
}

/**
 * A BLANK WHOSE ROW LABEL HOLDS ANOTHER BLANK OF THE FORM IS NAMED BY THE WORDS AROUND THAT ONE (the test lane's Flow 5,
 * 10-15: the city blank was named "Property: ______," and a signature's date "Owner signature: ______ Date", a second
 * signature). The words after the other blank name this one, beside the words before it ("Date (beside Owner
 * signature)"); with no words after it, it is the blank after them. Null when the row label holds no other blank, or
 * no words are left. `others` are the marks of the form's other blanks (each one's part, else its token). Parse-only.
 */
export function blankOnLineNamed(p: FormBlank, others: string[]): string | null {
  const row = String(p.rowLabel ?? "");
  let at = -1, end = -1;
  for (const o of others) {
    const mark = String(o ?? "");
    if (!mark || mark === (p.part ?? p.token)) continue;
    const i = row.lastIndexOf(mark);
    if (i >= 0 && i + mark.length > end) { at = i; end = i + mark.length; }
  }
  if (at < 0) return null;
  // parse-only: underscores, punctuation and whitespace around a blank
  const trim = (t: string) => t.replace(/_{2,}/g, " ").replace(/^[\s,:;.]+|[\s,:;.]+$/g, "").replace(/\s+/g, " ").trim();
  const head = trim(row.slice(0, at));
  const tail = trim(row.slice(end));
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  if (tail && head) return `${cap(tail)} (beside ${head})`;
  if (tail) return cap(tail);
  return head ? `The blank after ${head}` : null;
}

/** The three lists: what fills from a deal, what nothing of a deal fits, and what is left as the form writes it. */
export function formLists<T extends FormBlank>(blanks: T[] | null | undefined): { fills: T[]; nothing: T[]; asWritten: T[] } {
  const all = blanks ?? [];
  return {
    fills: all.filter((p) => !!p.field && p.field !== LEFT_AS_WRITTEN),
    nothing: all.filter((p) => !p.field),
    asWritten: all.filter((p) => p.field === LEFT_AS_WRITTEN),
  };
}

/**
 * THE FORM'S OWN LINE A BLANK STANDS IN, whole, as text: the line holding its token (and its row label, when it has one).
 * Found as text, nothing read for meaning; null when no line holds it. `lines` are the form's lines, trimmed. Parse-only.
 */
export function lineOfBlank(p: { token: string; rowLabel?: string }, lines: string[]): string | null {
  // parse-only: the form line that holds a blank's token
  return lines.find((l) => l.includes(p.token) && (!p.rowLabel || l.includes(p.rowLabel.trim()))) ?? lines.find((l) => l.includes(p.token)) ?? null;
}

export const FORM_LIST_TITLES = {
  fills: "Fills from a deal",
  nothing: "Nothing of a deal fits it",
  asWritten: "Left as the form writes it",
} as const;

/** Said under the second list. */
export const NOTHING_FITS_SAID = "These stay as the form writes them until you say what each is, once, in plain words. From then on the form remembers.";
/** Said under the third list. */
export const AS_WRITTEN_SAID = "These read as notes of the form, not blanks. If one is a blank, say \"that one is a blank for ...\" and it is placed.";
