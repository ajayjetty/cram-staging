/**
 * ONE MONTH, WRITTEN TWO WAYS, IS ONE MONTH (Bug 248).
 *
 * An owner statement's month is free text, and so is its building's address. "Oct 2026" and
 * "October 2026" for one building were two statements: both ready, both counted in the fees
 * and the income, and making it again replaced neither. Every reader that asks "is this the
 * same building and month" asks here, so they cannot disagree: the fees answer, the
 * portfolio's income, the lender packet, and the replacement of an earlier statement.
 *
 * A month and a year, however written, is that month ("2026-10"). Anything else (a quarter, a
 * range, a note) is compared as written, case, spacing and punctuation aside: nothing is
 * guessed into a month. An address is compared by its words, case and punctuation aside.
 * No database in it. Pure.
 */
export const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The words of a label: lower case, split wherever it is not a letter or a digit. */
const wordsOf = (v: unknown): string[] => {
  const out: string[] = [];
  let word = "";
  for (const ch of String(v ?? "").toLowerCase()) {
    if ((ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9")) word += ch;
    else if (word) { out.push(word); word = ""; }
  }
  if (word) out.push(word);
  return out;
};
const allDigits = (w: string) => w.length > 0 && Array.from(w).every((ch) => ch >= "0" && ch <= "9");

/** "October 2026", "Oct. 2026", "10/2026", "2026-10": "2026-10". Anything else: its own words. "" for none. */
export function periodKey(label: unknown): string {
  const words = wordsOf(label);
  if (words.length === 2) {
    const year = words.find((w) => w.length === 4 && allDigits(w) && (w.startsWith("19") || w.startsWith("20")));
    const other = words.find((w) => w !== year) ?? "";
    if (year && other) {
      // A month by its name or the start of it ("oct", "sept"), or by its number beside the year.
      const named = other.length >= 3 && !allDigits(other) ? MONTHS.findIndex((m) => m.startsWith(other)) + 1 : 0;
      const numbered = allDigits(other) && other.length <= 2 && Number(other) >= 1 && Number(other) <= 12 ? Number(other) : 0;
      const month = named || numbered;
      if (month) return `${year}-${String(month).padStart(2, "0")}`;
    }
  }
  return words.join(" ");
}

/** An address by its words: "500 Fixture Blvd, Sunnyvale" and "500 fixture blvd sunnyvale" are one. */
export const addressKey = (address: unknown): string => wordsOf(address).join(" ");

/** One building's one period, or null when the statement names no period (then it is its own). */
export function statementKey(address: unknown, periodLabel: unknown): string | null {
  const period = periodKey(periodLabel);
  return period ? `${addressKey(address)}|${period}` : null;
}
