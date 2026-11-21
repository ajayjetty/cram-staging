/**
 * DOES THE ADDRESS HE WROTE DISAGREE WITH A BUILDING ON FILE? (the owner's number one, 10-10: one client's thing
 * never reaches another's; the desk's decision, his to reverse.)
 *
 * A building is kept by its number and street name in a town: the kind of street and a suite are dropped from its
 * key (deals.ts). So "12 Marsh Avenue" lands on 12 Marsh Street's record, and a deal opened on one went onto the
 * other with no question. Two addresses DISAGREE when both write a kind of street and the kinds differ. Writing
 * less (no kind), or the same kind another way ("St" for "Street"), is not a disagreement: that is the building,
 * as it always was.
 *
 * A DIFFERENT SUITE IS NOT A DISAGREEMENT HERE: a suite is a unit inside a building, and a second suite of a
 * building is its own listing on that same building, opened at once (listingDeals.ts; Bugs 177 and 178).
 *
 * The kinds are the ones the key already drops (deals.ts STREET_KINDS; no word is added here). "St" is "Street" by
 * a rule and not by pairs: one is the other's letters, in order, from the same first letter. Nothing is read for
 * meaning. Pure.
 */
import { STREET_KINDS } from "./deals";

/** One kind of street written another way: the same word, or one the other's letters in order from the same first letter. */
export function sameKind(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short || short[0] !== long[0]) return false;
  let at = 0;
  for (const letter of short) {
    at = long.indexOf(letter, at);
    if (at < 0) return false;
    at += 1;
  }
  return true;
}

/** The kind of street an address writes: the last such word of its street part (what stands before the first comma); "" with none. */
export function kindWritten(address: string | null | undefined): string {
  const street = String(address ?? "").split(",")[0].toLowerCase();
  const words = street.split(" ").map((w) => Array.from(w).filter((c) => c >= "a" && c <= "z").join("")).filter(Boolean);
  for (let i = words.length - 1; i >= 0; i--) if (STREET_KINDS.has(words[i])) return words[i];
  return "";
}

export function addressDisagrees(said: string | null | undefined, onFile: string | null | undefined): boolean {
  const k1 = kindWritten(said), k2 = kindWritten(onFile);
  return !!k1 && !!k2 && !sameKind(k1, k2);
}
