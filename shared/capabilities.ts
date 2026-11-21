/**
 * What each worker can actually do, named.
 *
 * A worker is not a job title with an industry attached. Reed is not "the real estate
 * paperwork person"; Reed is the one who assembles structured documents, and a commercial
 * lease, a mechanic's work authorisation and a construction pay application are the same
 * job wearing different clothes. The moment a worker's definition mentions an industry,
 * the next industry needs a new worker, and ten industries becomes forty names nobody can
 * hold in their head.
 *
 * So each worker owns a small set of NAMED CAPABILITIES with typed inputs and outputs.
 * Everything industry-specific arrives as data: the template, the rules, the criteria,
 * the vocabulary. None of it is written here, and a test enforces that.
 *
 * Read the names aloud. If one of them only makes sense to a realtor, it is wrong.
 */

// ── Reed. Assembling documents from a form and typed data. ──────────────────────

/** A rule is data, evaluated in code. No model decides whether a clause applies. */
export type ClauseRule = {
  clauseId: string;
  /** Plain words, shown to the owner when the clause is included. */
  describedAs: string;
  /** All conditions must hold. An empty list means always include. */
  when: ClauseCondition[];
};

export type ClauseCondition = {
  field: string;
  op: "equals" | "notEquals" | "greaterThan" | "lessThan" | "exists" | "missing" | "contains";
  value?: string | number | boolean;
};

// ── Wren. Comparing options against what somebody actually needs. ───────────────

/** One thing being compared. Attributes are open, because every trade measures differently. */
export type ComparableOption = {
  id: string;
  label: string;
  attributes: Record<string, number | string | null>;
  /**
   * The same thing listed more than once (a building with two spaces, each with its own size,
   * rent and broker): every further listing's own stated facts. `attributes` is the first.
   */
  otherListings?: Array<Record<string, number | string | null>>;
};

export type Criterion = {
  /** The attribute being judged. */
  attribute: string;
  /** What the owner calls it. */
  label: string;
  /** higher is better, lower is better, or it simply has to match. */
  direction: "higher" | "lower" | "match";
  /** Relative importance. Normalised across criteria, so any scale works. */
  weight: number;
  /** For "match": the value required. */
  required?: string | number;
  /** A hard requirement rather than a preference. */
  mustHave?: boolean;
  /** "About 6,000 SF": a must-have's bounds give by this fraction either way (Bug 65). */
  tolerance?: number;
  /**
   * The value is a COUNT of things (the fact's own unit is a count): with no figure asked, having any is what is asked
   * (present or absent, never more is better); with a figure, at least it, and no more credit past it.
   */
  count?: boolean;
  /** A bar the client set that is met in full at it (a need tied to a field: at least, at most, within so many days): short of it, marked down by how far. */
  metAtBar?: boolean;
  /**
   * For "match" over a list (Stable 1.0 item 2, 10-29: the kinds of space a client's use is): met when the option's list, our own comma
   * join of typed keys (listingsTable.ts `_useKinds`), holds any one of these; not stated when the option has none.
   */
  anyOf?: string[];
  /**
   * For "match" over a list, ALL OF THESE (m-1030 M4, the owner's order 10-30: a medical office client was met by an office-only space,
   * because ["medical", "office"] was judged as any one): met when the option's list of typed keys holds every one of these.
   */
  allOf?: string[];
};

/**
 * A STATED PART OF AN ATTRIBUTE'S VALUE, under `${LEAST_OF}${attribute}` beside it: the whole is not stated, but it is at
 * least this (an all-in monthly cost whose base rent is stated and whose charges are not). The scorer reads it only for
 * an attribute whose own value is not stated.
 */
export const LEAST_OF = "_least:";

// ── The contract the registry enforces ──────────────────────────────────────────

