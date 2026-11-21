/**
 * Ranking options against what somebody actually needs.
 *
 * A client says what they want. Several things might fit. Somebody has to put them in an
 * order and then defend that order to a client who is spending real money.
 *
 * Nothing here knows what is being compared. Floor space against rent is structurally the
 * same problem as transit days against a lane rate, or a supplier's lead time against
 * their unit price. Attribute names and weights arrive as data, because the moment one is
 * written into this file it belongs to one trade and the next trade needs its own copy.
 *
 * Three decisions worth knowing before changing anything:
 *
 *   THE SCORE IS EXPLAINED PER CRITERION. "First on size and rate, third on location" is
 *   something a professional will argue with and then trust. A single number is not, and
 *   an order nobody can question is an order nobody will use.
 *
 *   A FAILED REQUIREMENT IS SHOWN, NOT DROPPED. If somebody asked for ground floor and
 *   the best space in the market is on the second, they want to know it exists and why it
 *   was set aside. Silently removing it looks like we never found it.
 *
 *   A MISSING ATTRIBUTE ON A PREFERENCE SCORES NEUTRAL, NOT ZERO. Not knowing a building's ceiling
 *   height is not the same as it having none, and scoring it zero would bury a good option for
 *   the crime of an incomplete listing. A preference with no bar has no line to meet, so the
 *   middle is the honest place for a value nobody stated.
 *
 *   UNKNOWN IS NOT AVERAGE AGAINST A BAR (the restaurant ranking, 10-20: spaces with no rent stated
 *   ranked above a known rent that fits the budget). A must-have carries a bar the client set (a
 *   budget, a least size, a town, a feature). An option that does not state it has not met it: it
 *   earns nothing on that need and ranks below every option that states it and meets it (`unstated`,
 *   the first thing the order reads after what is ruled out). It is still ranked, never dropped, and
 *   it is named as still to confirm. A stated part of the value that already meets the bar (LEAST_OF:
 *   the base rent of an all-in cost whose charges are not stated) counts half.
 *
 *   A COUNT ASKED WITH NO FIGURE IS PRESENT OR ABSENT (Criterion.count). "Has parking" is met by any
 *   parking: 880 spaces is not better than 10 for it. With a figure, at least it, and nothing more.
 */
import { LEAST_OF, type ComparableOption, type Criterion } from "../../shared/capabilities";

export type Contribution = {
  criterion: string;
  /** The typed attribute the criterion judges (Criterion.attribute), so code reads the key, never the label's words. */
  attribute?: string;
  /** 0 to 1, where 1 is the best value seen across the options for this criterion. */
  normalized: number;
  /** The contribution after weighting. */
  weighted: number;
  /** Plain words, for the owner and the client. */
  note?: string;
  /**
   * Inside a must-have range (mustBand): full marks that every fit gets alike, so it separates
   * nothing and is never named as a strength.
   */
  flat?: true;
};

export type ScoredOption = {
  option: ComparableOption;
  /** 0 to 100. Relative to the set being compared, never an absolute quality. */
  score: number;
  contributions: Contribution[];
  /** Which requirement it failed, when it failed one. Still returned. */
  excludedBy?: string;
  /**
   * Requirements we could not check because the option does not report them.
   *
   * Found by running the engine on real listings: a space with no stated a measured attribute
   * ranked first against a client who required twenty feet. Failing it would be wrong,
   * because a missing figure is not a bad one. Passing it silently is worse, because the
   * client reads the top of the list as "meets everything you asked for". So it ranks,
   * and it says what still needs checking.
   */
  unverified?: string[];
  /**
   * How many must-haves the option does not state (a stated part that meets the bar counts half). The order reads it right
   * after what is ruled out: an option that states and meets a must ranks above one that does not state it. Absent: none.
   */
  unstated?: number;
};

const numberOf = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined) return null;
  // "$1.52", "9,800 SF" and "24 feet" all carry one figure that matters. A comparison
  // should not care how somebody typed it.
  // parse-only: the number in a figure
  const m = String(v).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
};

const present = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== "";

const same = (a: unknown, b: unknown): boolean =>
  String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
/**
 * A match: the value required, or every one of a typed list (Criterion.allOf), or any one of one (Criterion.anyOf), in the option's own
 * list of typed keys. Pure.
 */
export const fits = (raw: unknown, c: { required?: unknown; anyOf?: string[]; allOf?: string[] }): boolean => {
  const have = String(raw ?? "").split(",").map((k) => k.trim()); // parse-only: our own comma join of typed keys
  if (c.allOf?.length) return c.allOf.every((k) => have.indexOf(k) >= 0);
  return c.anyOf?.length ? have.some((k) => c.anyOf!.indexOf(k) >= 0) : same(raw, c.required);
};

/**
 * Where a value sits between the worst and best in THIS set.
 *
 * Relative on purpose. There is no absolute scale for a good rent; there is only a good
 * rent among the things a client is actually choosing between, and a client comparing
 * five spaces wants to know which of those five is cheapest.
 */
export function normalize(
  value: number,
  min: number,
  max: number,
  direction: "higher" | "lower",
): number {
  // Every option identical on this criterion means it separates nothing, and calling them
  // all perfect or all worthless would both be wrong.
  if (max === min) return 0.5;
  const span = (value - min) / (max - min);
  return direction === "higher" ? span : 1 - span;
}

/**
 * Weights are relative. A trade can write 3 and 1, or 300 and 100, and mean the same thing. A must-have that only has to
 * match weighs nothing: it passes or rules out, and every option it leaves has it alike. A PREFERENCE that has to match
 * weighs its weight (it used to weigh nothing, so a feature the client preferred never moved the order).
 */
export function normalizeWeights(criteria: Criterion[]): Map<string, number> {
  const usable = criteria.filter((c) => !(c.direction === "match" && c.mustHave) && (c.weight ?? 0) > 0);
  const total = usable.reduce((t, c) => t + c.weight, 0);
  const out = new Map<string, number>();
  for (const c of usable) out.set(c.attribute, total > 0 ? c.weight / total : 0);
  return out;
}

export type ScoreResult = {
  ranked: ScoredOption[];
  /** Criteria that separated nothing, so a trade can drop them. */
  uninformative: string[];
};

/** A criterion as the readers hand it over: a range's top end and the approximate flag ride along. */
type RangeCriterion = Criterion & { upTo?: string | number; approx?: boolean; preferred?: number };

/**
 * Why an option fails a requirement, decided from its own figures alone, never from the set: the
 * same answer whichever other options are compared with it. Undefined when it fails none.
 */
function failsRequirement(option: ComparableOption, criteria: Criterion[]): string | undefined {
  for (const c0 of criteria) {
    const c = c0 as RangeCriterion;
    const raw = option.attributes[c.attribute];
    if (c.direction === "match") {
      // Nothing stated against a requirement is a question, not a failure.
      if (c.mustHave && !present(raw)) continue;
      if (c.mustHave && !fits(raw, c)) return `${c.label} is ${raw ?? "not stated"}, and ${c.required} was required`;
      continue;
    }
    const value = numberOf(raw);
    if (value === null || !c.mustHave || c.required === undefined) continue;
    // An approximate must-have ("about 6,000 SF") gives by its tolerance either way.
    const give = c.tolerance ?? 0;
    const about = give ? "about " : "";
    const bar = numberOf(c.required);
    if (bar !== null) {
      const fails = c.direction === "higher" ? value < bar * (1 - give) : value > bar * (1 + give);
      if (fails) return `${c.label} is ${raw}, and ${c.direction === "higher" ? "at least" : "no more than"} ${about}${c.required} was required`;
    }
    // A RANGE binds at both ends. A reader that heard "8,000 to 12,000" puts the low
    // end in `required` and rides the top along as `upTo`, and under a must-have the
    // top is as hard a wall as the bottom: a 40,000 sf building is not an answer to a
    // client who asked for at most 12,000, and it used to rank FIRST, because
    // "higher is better" only ever checked the floor.
    // "About 10,000 SF" is near 10,000 both ways: a ceiling as well as a floor (Bug 65).
    const approxOnly = !!give && c.approx && c.direction === "higher";
    const cap = numberOf(c.upTo) ?? (approxOnly ? bar : null);
    if (cap !== null && value > cap * (1 + give)) return `${c.label} is ${raw}, and no more than ${about}${c.upTo ?? c.required} was required`;
  }
  return undefined;
}

/**
 * A MUST-HAVE RANGE WITH BOTH ENDS SAID ("12,000 to 20,000 SF"): the band, low then high, when the
 * criterion is one. Inside it a value meets the need in full, so bigger (or smaller) inside it earns
 * nothing more, and price and the other needs decide between the options that fit. A one-sided must
 * ("at least 8,000") and a range that is only preferred are not one.
 */
export function mustBand(c: Criterion): { low: number; high: number } | null {
  if (!c.mustHave || c.direction === "match") return null;
  const low = numberOf(c.required);
  const high = numberOf((c as RangeCriterion).upTo);
  if (low === null || high === null) return null;
  return { low: Math.min(low, high), high: Math.max(low, high) };
}

export type ScoreOptionsOpts = {
  /**
   * The options still in play after every rule the caller applies (a place, a use, a price cap, a
   * doubtful figure, a requirement on another basis), by label: the fits and the close ones. Only
   * they set a criterion's range, so "best of these" is said among them. Every other option is
   * scored against the whole set as before and keeps its reason. Without it, the options in play
   * are the ones that fail no requirement here.
   */
  inPlay?: ReadonlySet<string>;
};

/** The range of each measurable criterion across `options`, ignoring options that do not report it. */
function rangesOver(options: ComparableOption[], criteria: Criterion[]): { ranges: Map<string, { min: number; max: number }>; uninformative: string[] } {
  const ranges = new Map<string, { min: number; max: number }>();
  const uninformative: string[] = [];
  for (const c of criteria) {
    if (c.direction === "match") continue;
    const values = options.map((o) => numberOf(o.attributes[c.attribute])).filter((n): n is number => n !== null);
    if (!values.length) { uninformative.push(c.label); continue; }
    const min = Math.min(...values);
    const max = Math.max(...values);
    if (min === max) uninformative.push(c.label);
    ranges.set(c.attribute, { min, max });
  }
  return { ranges, uninformative };
}

/**
 * Two passes. First, what is ruled out: every requirement checked on the option's own figures
 * (or, when the caller has applied rules of its own, its `inPlay`). Then the scores: each criterion's
 * range (its worst and best, "best of these") is taken over the options still in play only, so a
 * ruled-out option can never be the yardstick a fit is measured against. A ruled-out option is
 * still scored and listed after, against the whole set as before, with its reason unchanged.
 */
export function scoreOptions(options: ComparableOption[], criteria: Criterion[], opts: ScoreOptionsOpts = {}): ScoreResult {
  if (!options.length) return { ranked: [], uninformative: [] };

  const weights = normalizeWeights(criteria);

  // Pass one: what is out, and why.
  const excludedOf = new Map<ComparableOption, string | undefined>(options.map((o) => [o, failsRequirement(o, criteria)]));
  const playing = (o: ComparableOption) => (opts.inPlay ? opts.inPlay.has(o.label) : !excludedOf.get(o));
  const inPlay = options.filter(playing);

  // The ranges: over the options in play for them, and over the whole set for the ones set aside,
  // so a ruled-out option reads as it always has.
  const whole = rangesOver(options, criteria);
  const played = inPlay.length ? rangesOver(inPlay, criteria) : whole;
  const uninformative = played.uninformative;

  // Pass two: the scores.
  const scored: ScoredOption[] = options.map((option) => {
    const contributions: Contribution[] = [];
    const excludedBy = excludedOf.get(option);
    const out = !playing(option);
    const ranges = out ? whole.ranges : played.ranges;
    const unverified: string[] = [];
    let total = 0;
    let unstated = 0;

    for (const c0 of criteria) {
      const c = c0 as RangeCriterion;
      const raw = option.attributes[c.attribute];

      const weight = weights.get(c.attribute) ?? 0;

      if (c.direction === "match") {
        // Nothing stated against a requirement is a question, not a failure: to confirm, and below every option that
        // states it (unstated). Against a preference it is neutral.
        if (!present(raw)) {
          if (c.mustHave) { unverified.push(c.label); unstated += 1; }
          const normalized = c.mustHave ? 0 : 0.5;
          total += normalized * weight;
          contributions.push({ criterion: c.label, attribute: c.attribute, normalized, weighted: normalized * weight, note: "not stated" });
          continue;
        }
        const matches = fits(raw, c);
        total += (matches ? 1 : 0) * weight;
        contributions.push({
          criterion: c.label, attribute: c.attribute,
          normalized: matches ? 1 : 0,
          weighted: (matches ? 1 : 0) * weight,
          note: matches ? `${c.required} as asked` : `not ${c.required}`,
        });
        continue;
      }

      const range = ranges.get(c.attribute);
      const value = numberOf(raw);

      if (value === null || !range) {
        if (c.mustHave) {
          // UNKNOWN IS NOT AVERAGE AGAINST A BAR: nothing earned, to confirm, and below every option that states it and
          // meets it. A stated part that already meets the bar (LEAST_OF) counts half: it is known not to fail by it.
          unverified.push(c.label);
          const least = c.direction === "lower" ? numberOf(option.attributes[`${LEAST_OF}${c.attribute}`]) : null;
          const bar = numberOf(c.required);
          unstated += least !== null && bar !== null && least <= bar * (1 + (c.tolerance ?? 0)) ? 0.5 : 1;
          contributions.push({ criterion: c.label, attribute: c.attribute, normalized: 0, weighted: 0, note: "not stated" });
          continue;
        }
        // A preference: neutral, not zero. Not knowing a ceiling height is not the same as having none, and a zero would
        // bury a good option for an incomplete listing.
        contributions.push({
          criterion: c.label, attribute: c.attribute, normalized: 0.5, weighted: 0.5 * weight, note: "not stated",
        });
        total += 0.5 * weight;
        continue;
      }

      // A COUNT (Criterion.count): asked with no figure, any of it meets the need in full and none is none. A COUNT OR A BAR
      // MET AT IT (Criterion.metAtBar) asked with a figure: at or past it meets it in full, short of it by how far. More past
      // the need earns nothing.
      if ((c.count || c.metAtBar) && numberOf(c.preferred) === null) {
        const bar = numberOf(c.required);
        const meets = bar !== null && (c.direction === "higher" ? value >= bar : value <= bar);
        const normalized = c.direction === "higher"
          ? (bar === null || bar <= 0 ? (c.count ? (value > 0 ? 1 : 0) : null) : meets ? 1 : Math.max(0, value / bar))
          : bar === null ? null : meets ? 1 : value > 0 && bar > 0 ? Math.max(0, bar / value) : 0;
        if (normalized !== null) {
          const weighted = normalized * weight;
          total += weighted;
          contributions.push({
            criterion: c.label, attribute: c.attribute, normalized, weighted,
            note: bar === null ? (value > 0 ? `${raw}` : "none") : `${raw}, ${meets ? "meets" : "short of"} ${bar}`,
          });
          continue;
        }
      }

      // A PREFERRED FIGURE beside the needed one ("at least 20, would rather 24"): at or past it
      // the wish is met in full, however much further another option goes; short of it, marked
      // down by how far, from the needed figure (or the lowest in the set when none was needed).
      const preferred = numberOf(c.preferred);
      if (preferred !== null) {
        const meets = c.direction === "higher" ? value >= preferred : value <= preferred;
        const bar = numberOf(c.required);
        const from = bar !== null ? bar : c.direction === "higher" ? Math.min(range.min, preferred) : Math.max(range.max, preferred);
        const span = Math.abs(preferred - from);
        const normalized = meets ? 1 : span > 0 ? Math.max(0, Math.min(1, 1 - Math.abs(preferred - value) / span)) : 0;
        const weighted = normalized * weight;
        total += weighted;
        contributions.push({
          criterion: c.label, attribute: c.attribute, normalized, weighted,
          note: `${raw}, ${meets ? "meets" : "short of"} the preferred ${preferred}`,
        });
        continue;
      }

      // Inside a must-have range the need is met in full: no bonus for more of it (mustBand). An
      // option set aside reads as it always has.
      const band = out ? null : mustBand(c);
      if (band && value >= band.low && value <= band.high) {
        const weighted = weight;
        total += weighted;
        contributions.push({ criterion: c.label, attribute: c.attribute, normalized: 1, weighted, note: `${raw}`, flat: true });
        continue;
      }

      const normalized = normalize(value, range.min, range.max, c.direction);
      const weighted = normalized * weight;
      total += weighted;
      contributions.push({
        criterion: c.label, attribute: c.attribute, normalized, weighted,
        note: `${raw}${range.min === range.max ? "" : normalized >= 0.999 ? ", best of these" : normalized <= 0.001 ? ", worst of these" : ""}`,
      });
    }

    return {
      option, score: Math.round(total * 1000) / 10, contributions, excludedBy,
      ...(unverified.length ? { unverified } : {}),
      ...(unstated ? { unstated } : {}),
    };
  });

  // Options that failed a requirement sink below the rest but are still returned, because
  // a client wants to know the best space exists and why it was set aside. Then the musts not
  // stated: an option that states and meets them comes before one that does not.
  scored.sort((a, b) => {
    if (!!a.excludedBy !== !!b.excludedBy) return a.excludedBy ? 1 : -1;
    return (a.unstated ?? 0) - (b.unstated ?? 0) || b.score - a.score || a.option.label.localeCompare(b.option.label);
  });

  return { ranked: scored, uninformative: Array.from(new Set(uninformative)) };
}

/** Why this one came first, in words a client can read. */
export function explain(s: ScoredOption, topN = 2): string {
  if (s.excludedBy) return `Set aside: ${s.excludedBy}.`;

  const best = [...s.contributions]
    // A need met in full inside its must-have range is met alike by every fit: it is no strength.
    .filter((c) => c.weighted > 0 && c.note !== "not stated" && !c.flat)
    .sort((a, b) => b.weighted - a.weighted)
    .slice(0, topN);

  const strength = best.length
    ? `Strongest on ${best.map((b) => `${b.criterion.toLowerCase()} (${b.note ?? ""})`.trim()).join(" and ")}.`
    : "Nothing separated it from the others.";

  // Said out loud, because the top of a list reads as "meets everything you asked for".
  return s.unverified?.length
    ? `${strength} Still to confirm: ${s.unverified.join(", ").toLowerCase()}.`
    : strength;
}
