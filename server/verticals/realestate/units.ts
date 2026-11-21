/**
 * A unit's label, read by its form. Its own small file, with nothing imported, so every reader
 * (the tenancy write, the portfolio's occupancy, a unit turn) uses the one rule.
 */

/** A unit as a key: "Suite 200", "suite 200" and "200" are one unit; so are "unit 4B" and "4b". A label's form, read by its first word. */
export function unitKey(unit: string | null | undefined): string {
  const words = String(unit ?? "").trim().toLowerCase().split(" ").filter(Boolean);
  if (words.length > 1 && ["unit", "suite", "ste", "ste.", "apt", "apt.", "apartment", "no", "no.", "#"].includes(words[0])) words.shift(); // parse-only: a unit label's form
  return words.join(" ").replace(/^#/, ""); // parse-only: the # in front of an id
}
/**
 * A unit's own number or name alone, as kept ("Suite 110" is "110", "unit 4B" is "4B"), for a form that prints the word
 * Suite or Unit itself (the tester's retest, 10-12, T6: "Suite Suite 110"). The same first-word rule as unitKey, the
 * case kept. Pure.
 */
export function unitNumberOf(unit: string | null | undefined): string {
  const words = String(unit ?? "").trim().split(" ").filter(Boolean);
  if (words.length > 1 && ["unit", "suite", "ste", "ste.", "apt", "apt.", "apartment", "no", "no.", "#"].includes(words[0].toLowerCase())) words.shift(); // parse-only: a unit label's form
  return words.join(" ").replace(/^#/, ""); // parse-only: the # in front of an id
}
/** A unit as it is said in a sentence: "unit 4B", and "suite 200" as it is (never "unit suite 200"). */
export function sayUnit(unit: string): string {
  return unitKey(unit) === unit.trim().toLowerCase().replace(/^#/, "") ? `unit ${unit.trim()}` : unit.trim(); // parse-only: the # in front of an id
}
