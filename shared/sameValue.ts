/**
 * ONE COMPARISON FOR STRUCTURED VALUES (the owner, 10-17): every place that asks "did this value change?" asks it here,
 * on the server and in the app, so a value read back from jsonb in another key order is never a change, and a change
 * inside an object is never missed. Nothing is compared as raw text (JSON.stringify or String()). Pure.
 *
 * The rules:
 * - Objects: the same keys holding the same values, in any key order.
 * - No value: null, undefined and a missing key are all "no value", and equal to each other (the store's rule: a column
 *   with null holds nothing). "No value" is never equal to "", 0 or false.
 * - Arrays: the same values in the same order; order is part of the value. A caller that means a set (the order carries
 *   nothing) passes `{ asSet: true }`, which applies to the two values given (arrays at the top), and says why at the call.
 * - Types: a number is never equal to a string (5 is not "5"). A caller that compares a stored column (Postgres numeric
 *   comes back as text) compares the value in that column's own form (the store formats with toColumns first).
 * - Numbers: NaN equals NaN; 0 equals -0.
 * - Dates: by time. A Date equals a string only when the string is its ISO form, the form a Date is kept in as JSON.
 * - Anything else (text, booleans, bigints): ===.
 */
export function sameValue(a: unknown, b: unknown, opts: { asSet?: boolean } = {}): boolean {
  if (opts.asSet && Array.isArray(a) && Array.isArray(b)) return sameSet(a, b);
  return same(a, b);
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const noneA = a === null || a === undefined;
  const noneB = b === null || b === undefined;
  if (noneA || noneB) return noneA && noneB;
  if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b);
  if (a instanceof Date || b instanceof Date) return sameTime(a, b);
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => same(x, b[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return Object.keys(ra).every((k) => same(ra[k], rb[k])) && Object.keys(rb).every((k) => k in ra || same(undefined, rb[k]));
}

function sameTime(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime() || (Number.isNaN(a.getTime()) && Number.isNaN(b.getTime()));
  const [d, other] = a instanceof Date ? [a, b] : [b as Date, a];
  return typeof other === "string" && !Number.isNaN(d.getTime()) && d.toISOString() === other;
}

/** The same values, each as many times, in any order. */
function sameSet(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...b];
  for (const x of a) {
    const i = left.findIndex((y) => same(x, y));
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}
