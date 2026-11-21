/**
 * Turning what the client said they need into something we can score against.
 *
 * The scoring engine takes weighted criteria and ranks options against them. Nothing so
 * far produces those criteria. In practice they arrive in a sentence: "they need about
 * eight thousand feet in the East Bay, under two dollars, twenty-four foot clear, and
 * they have to be in by March". That is four criteria, one of them a hard requirement,
 * and it is the owner's own words rather than a form they filled in.
 *
 * CLAUDE READS THE SENTENCE; CODE KEEPS WHAT IT READ (Improvement 34, batch C). Which
 * figures are the size and the rent, whether "about" makes a size approximate, whether the
 * budget can stretch, which words are towns, which needs exist and which were dropped, what
 * the client does not want, and whether this is a new client or a change: all of that is
 * Claude's reading, passed to the client search's op open and op add as typed arguments. Code checks each figure's
 * shape and keeps Claude's typed values as they are, on the search's own row (the searches
 * table, 10-16: one TypedCriteria per say, each need's class, his words as words). The reader
 * reads those values; the owner's words are only for display. No regex over the sentence decides
 * a criterion, and nothing is written as a line of text to be parsed back.
 *
 * A search kept before Claude's reading was kept has no typed say. NOTHING READS ITS WORDS (the
 * owner, 10-05). It is shown as written (`asWritten`), and Claude reads it in a turn and passes
 * what it read to the client search's ops as typed criteria.
 *
 * Two rules still shape everything here.
 *
 * A figure is Claude's typed number, said back in the read-back so a wrong one is caught at once
 * (the audit, 10-05: nothing checks it against his words). A requirement that quietly reads 2.00
 * when the client said 1.80 filters out the buildings they would have taken, so it is always shown.
 *
 * A preference is not a requirement. Whether each need is a must, a preference, flexible,
 * or not yet known is Claude's class for it (Improvement 29, Bug 117), kept on the search
 * as a typed class. A need Claude did not class is classed by what it is: the brief itself (size, rent
 * or budget, where) is a must (Bug 35), anything else a preference.
 */
import { resultLine } from "../../sendResult";
import { dateAsSaid } from "../../entities/datePrecision";
import { isIsoDay } from "../../entities/facts";
import { asPeriod, DATE_PRECISIONS, periodSaid, type DatePrecision } from "../../entities/datePrecision";
import { oldPathCalled } from "./uploadV2/guard";
import { listArg } from "../../listArg";
import { isoDay as typedDay } from "./isoDay";
import { isTownAnywhere, miles, onSide, placeKey, townPoint, type Side } from "./places";
import type { Criterion } from "../../../shared/capabilities";
import { sayDay, sayFromToday } from "./moveIn";
import { numberArg } from "./typedArgs";

export type ReadRequirement = {
  criteria: Criterion[];
  /** Figures that appeared nowhere in what the owner said, dropped rather than used. */
  dropped: string[];
  /**
   * Things the owner said that we could not turn into anything scoreable. Always empty now:
   * Claude says what it heard, and no word list reads "you also mentioned" out of the
   * sentence (Improvement 34). Kept so old callers read an empty list, not undefined.
   */
  notUnderstood: string[];
  /**
   * The owner gave two different figures for the same thing ("under $1.85, up to
   * $2.10"). Guessing between them is inventing, so neither is used and the conflict
   * is read back instead. Absent when there is none, so old callers see no change.
   * (Only from an "unsettled" item already on a stored line; Claude passes one figure.)
   */
  conflicts?: string[];
  /**
   * Needs this say REMOVES ("they no longer need the showroom"): the attribute names an
   * amendment merge must delete from earlier segments. Absent when nothing was removed.
   */
  removals?: string[];
  /**
   * NEEDS NOBODY HAS CLASSED YET (Bug 117, second half). Claude heard them and did not hear
   * how much they matter ("unknown"): they are read back as a question for the client and
   * NEVER scored, not as a must, not as a preference. Absent when there are none.
   */
  asks?: Criterion[];
  /** What the client does NOT want, as said (Improvement 34): towns, uses or features. */
  exclusions?: string[];
  /**
   * EACH NEED AS IT WAS BEFORE A LATER SAY REPLACED IT (#96, the owner's live test 10-22): the earlier version, kept with the
   * say that replaced it (its place in the says, from 0), read from the says on file. Said back as earlier, never as a need
   * that stands. Absent when no say replaced one.
   */
  earlier?: Array<{ label: string; value: string; replacedBySay: number }>;
  /** The use as Claude heard it ("retail", "flex"), from the criteria line: every use said, one after another ("light industrial or flex"). */
  use?: string;
  /** Every use said, each as Claude passed it (the Thornbury run, 10-05: "light industrial or flex" was kept as "industrial"). */
  uses?: string[];
  /**
   * The kinds of space Claude chose to rank for this client, from the kinds of his exports
   * ("industrial" and "flex" together, Bug 126). Kept on the search, so "score my sheet again"
   * ranks the same kinds without being told again.
   */
  kinds?: string[];
  /** The place rules on the search, for code to work out from coordinates (Improvement 47). */
  area?: PlaceRule[];
  /**
   * A SEARCH STORED BEFORE CLAUDE'S READING WAS KEPT (no criteria line): the owner's words as
   * written, read by nothing. Shown so Claude reads them and passes typed criteria to
   * the client search's ops (the owner, 10-05). Absent on every search with a criteria line.
   */
  asWritten?: string;
};

/**
 * A criterion as read back to the owner: a size range carries its upper end too, and a
 * rent band carries its lower end (`required` stays the cap, the figure scoring enforces).
 */
export type ReadCriterion = Criterion & {
  /** What the client's copy prints for it (a page, a survey): the need alone, none of the owner's notes on it (when said, to confirm). */
  forClient?: string;
  /** A named need Claude said is counted from stored counts of his listings (SUMMABLE's names), and the least they must come to. */
  sumOf?: string[];
  sumAtLeast?: number;
  upTo?: number;
  atLeast?: number;
  /** The lease structure a rate was quoted against ("NNN", "Full Service"), when said. */
  structure?: string;
  /** A monthly budget Claude said is all-in (budgetAllIn): base rent and the charges on top together. */
  allIn?: boolean;
  /** The place names inside a location list, for matching against address text. */
  cities?: string[];
  /** "between San Mateo and Redwood City": the towns in between count too. */
  between?: boolean;
  /** "approximately 10,000 SF": read back as "about 10,000", not a floor. */
  approx?: boolean;
  /** "Downtown San Mateo": the towns said with "downtown" (Bug 20), kept as said. */
  downtown?: string[];
  /** The move-in date, "YYYY-MM-DD": free on or before it fits (Improvement 27, moveIn.ts). */
  by?: string;
  /** How exact the move-in day was said, when not a day (T6, 11-02): the search keeps it with the day, in the same write. */
  byPrecision?: string;
  /** Claude classed it flexible (Bug 117): scored exactly as a preference, read back as flexible. */
  flexible?: boolean;
  /** "Under $4 a foot, can stretch a little" (Improvement 34, budgetStretch): read back as said. */
  stretch?: boolean;
  /**
   * THE FIGURE THEY WOULD RATHER HAVE, beside the one they need (Bug 126): "at least 20 foot
   * clear, would strongly prefer 24" is required 20 and preferred 24 on one need. The must rules
   * out; the preferred ranks what is left, full marks at or past it.
   */
  preferred?: number;
  /** "Around $2 a foot": a figure to rank by, not a cap that rules out (Improvement 45). */
  around?: boolean;
  /**
   * A BUYER'S PRICE CAN STRETCH TO THIS FIGURE (the A1 bridge run, 10-06): Claude's typed priceStretch,
   * dollars. Over the cap and within it, a listing is close, not a fit; over it, ruled out.
   */
  stretchTo?: number;
  /** A named need tied to a field of his listings (FieldTie): the field it is checked on, how, and against what. */
  tie?: FieldTie;
};

/**
 * HOW A NEED TIED TO A FIELD OF HIS LISTINGS IS CHECKED ON IT (the restaurant ranking, 10-20: "ground floor" and "existing
 * restaurant infrastructure" were kept as free needs no listing field held, so nothing checked them). Claude's typed choice:
 *   match        the field holds this value (a choice, a yes or no, a number, a word as stored)
 *   at_least     the field's figure is at least this
 *   at_most      the field's figure is at most this
 *   within_days  the field's day is within this many days from today
 *   present      the field states it has it (any count above zero, a yes, any stated value)
 */
// lease_through (0211, the owner's FIX2 rule 1): the space can be held through the day: a direct lease, or a sublease that runs through it.
export const FIELD_TESTS = ["match", "at_least", "at_most", "within_days", "present", "lease_through"] as const;
export type FieldTest = (typeof FIELD_TESTS)[number];
/** A need tied to a field of his listings: the field (a listing column's name, or a field on file by its key), the test, the value in its type. */
export type FieldTie = { field: string; test: FieldTest; number?: number; text?: string; yes?: boolean; /** A day, YYYY-MM-DD (lease_through): the period's first day. */ day?: string;
  /** How exact the day is as said (FIX3, the owner 10-31: "through at least February 2029" is a month): the period's precision; none is a day. */ dayPrecision?: DatePrecision };
/** How exact a tied need's day is (0215): the registry's own date precisions (datePrecision.ts), the period kept as its first day. */
export const TIE_DAY_PRECISIONS = DATE_PRECISIONS;

/** The value a tie is checked against, in its own type (one of number, text, yes or no), or undefined for present. Pure. */
export const tieValue = (t: FieldTie): number | string | boolean | undefined => t.number ?? t.text ?? t.yes ?? t.day;

/** A need's own key from its name as said: our own feature: key form (lowercase, dashes). Pure. */
const keyOfName = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, "-"); // parse-only: our own feature: key

/**
 * The criterion of a need tied to a field (FieldTie), by its test: a match or a present is matched (met in full or not),
 * at_least ranks up to the figure and no further, at_most and within_days rank the lower the better under the figure.
 * One builder for the says and the stored columns, so the two read alike. Pure.
 */
export function tiedCriterion(key: string, label: string, tie: FieldTie): ReadCriterion {
  const base = { attribute: `feature:${key}`, label, weight: 1, tie } as const;
  if (tie.test === "at_least") return { ...base, direction: "higher", required: tie.number as number, metAtBar: true };
  if (tie.test === "at_most" || tie.test === "within_days") return { ...base, direction: "lower", required: tie.number as number, metAtBar: true };
  return { ...base, direction: "match", required: label };
}

/** What a requirement is built on: stated plainly, each is a must-have (Bug 35). */
const BRIEF_ANCHORS = new Set(["sizeSf", "rentPerSf", "monthlyBudget", "salePrice", "location"]);
/** An approximate must-have gives by a tenth either way (Bug 65). */
export const APPROX_TOLERANCE = 0.1;

/** A band said in percent ("give or take 5%") as the fraction a must gives by; none for anything not a figure from 0 to 50. Pure. */
export function bandOf(v: unknown): number | null {
  const n = typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n > 0 && n <= 50 ? Math.round(n * 100) / 10000 : null;
}

/**
 * THE KINDS OF SPACE THEIR USE IS, AS A NEED (Stable 1.0 item 2, 10-29: the use was kept and said back but never judged, so an industrial
 * space showed as fitting a medical office client). A must, as the brief's other parts are (Bug 35): met when a listing's typed kinds
 * (spaceUseKinds, the engine's `_useKinds`) hold EVERY one of these, unmet when they do not, not stated when the listing has none.
 * ALL OF THEM (m-1030 M4, 10-30): the kinds are what the one use IS, as the upload's read types a listing (medical office is
 * ["medical", "office"]); judged as any one, an office-only space met a medical office client. Pure.
 */
export function kindsCriterion(kinds: string[]): ReadCriterion {
  return { attribute: USE_KINDS_READ, label: "use", direction: "match", weight: 2, required: kinds.join(" and "), allOf: kinds, mustHave: true };
}
/** The engine's name for a listing's kinds of space (listingsTable.ts optionOfListing). */
export const USE_KINDS_READ = "_useKinds";

/*
 * An amendment is the next say: its typed reading follows the others (searches.criteria), and the reader gives later says priority
 * per attribute, so "rent is under $1.75" said a minute after the main requirement REPLACES the rent and touches nothing else. Its
 * words are the next of his words, one per say (searches.saidSays, D18): never a mark in one text.
 */

// ── Must, preference, flexible or unknown, as Claude heard it (Improvement 29, Bug 117) ──
//
// the client search's ops pass each need's class; code keeps the classes on the search as typed
// values (searches.needs: need -> class, a later say winning per need) and the reader applies
// them. Nothing is written as a line and nothing is parsed back.

/** A need's class (Bug 117, second half): flexible scores as a preference; unknown is never scored. */
export type NeedClass = "must" | "preference" | "flexible" | "unknown";
const NEED_NAMES: Record<string, string> = {
  sizeSf: "size", rentPerSf: "rent", monthlyBudget: "budget", salePrice: "price", location: "location", availableBy: "move-in",
  clearHeightFt: "clear height", dockDoors: "dock doors", parkingSpaces: "parking",
};
/** A need's name as it is said back, and in the tool's description. */
export function needName(attribute: string): string {
  return NEED_NAMES[attribute] ?? (attribute.startsWith("feature:") ? attribute.slice(8).replace(/-/g, " ") : attribute); // parse-only: our own feature: key
}
/** The need a name is: the names above exactly, else a feature by its key. */
export function needAttribute(name: string): string | null {
  const n = name.trim().toLowerCase().replace(/\s+/g, " "); // parse-only: whitespace and line breaks
  if (!n) return null;
  const known = Object.entries(NEED_NAMES).find(([, v]) => v === n);
  return known ? known[0] : `feature:${n.replace(/ /g, "-")}`; // parse-only: our own feature: key
}
/**
 * A NEED BY ITS TYPED KEY (rule 14, 10-17): Claude passes `key`, one of NEED_KEYS (our names: size, rent, dock doors...,
 * and this trade's named features: grade-door, hood...), and `need`, the name as said, for the read-back. With a key the
 * need is that one; with none it is our name exactly (needAttribute), else a feature under its own name. No word of the
 * name is read for which need it is. Null for no name and no key.
 */
export function canonicalNeed(name: string, key?: unknown): { attribute: string; label: string } | null {
  const label = String(name ?? "").trim().replace(/\s+/g, " "); // parse-only: whitespace and line breaks
  const k = typeof key === "string" ? key.trim() : "";
  const named = k ? Object.entries(NEED_NAMES).find(([, v]) => v === k)?.[0] : undefined;
  if (named) return { attribute: named, label: label || k };
  if (k && (FEATURE_KEYS as readonly string[]).includes(k)) return { attribute: `feature:${k}`, label: label || k.replace(/-/g, " ") }; // parse-only: membership in a typed list, our own keys or ids
  const known = needAttribute(label);
  return known ? { attribute: known, label } : null;
}
/**
 * THE NEED A PASSED NEED IS: one tied to a field of his listings (`field`) is a named need of its own, by its key or its
 * name as said, whatever its name; any other is canonicalNeed's. One function for the criteria and the classes, so a
 * need's class is always kept under the need it is. Null for no name and no key.
 */
export function needOfArg(n: unknown): { attribute: string; label: string } | null {
  const o = (n ?? {}) as { need?: unknown; key?: unknown; field?: unknown };
  const name = String(o.need ?? "").trim().replace(/\s+/g, " "); // parse-only: whitespace and line breaks
  if (typeof o.field === "string" && o.field.trim()) {
    const k = typeof o.key === "string" && (FEATURE_KEYS as readonly string[]).includes(o.key.trim()) ? o.key.trim() : name ? keyOfName(name) : ""; // parse-only: membership in a typed list, our own keys or ids
    return k ? { attribute: `feature:${k}`, label: name || k.replace(/-/g, " ") } : null;
  }
  return canonicalNeed(name, o.key);
}

/**
 * Claude's class for one need (Bug 117): one of the four words, or the older `must` flag
 * (true a must, false a preference), still accepted. Null when neither was given.
 */
export function needClassOf(n: unknown): NeedClass | null {
  const o = (n ?? {}) as { class?: unknown; must?: unknown };
  const c = String(o.class ?? "").trim().toLowerCase().replace(/^a\s+/, ""); // parse-only: typed class enum
  if (c === "must" || c === "preference" || c === "flexible" || c === "unknown") return c;
  const raw = o.must;
  if (raw === undefined || raw === null || raw === "") return null;
  return raw === true || String(raw).trim().toLowerCase() === "true" ? "must" : "preference";
}
/**
 * The classes Claude passed (the client search's ops' `needs`, and
 * `moveInMust`), each need by its code. Each name is one of our codes by canonicalNeed; no word of the owner's
 * sentence is read (Improvement 34), so a need Claude names is a need.
 */
export function classesFromArgs(needs: unknown, moveInMust: unknown): Array<{ attribute: string; cls: NeedClass }> {
  const out = new Map<string, NeedClass>();
  for (const n of Array.isArray(needs) ? needs : []) {
    const need = needOfArg(n);
    const cls = needClassOf(n);
    if (need && cls) out.set(need.attribute, cls);
  }
  if (moveInMust !== undefined && moveInMust !== null && moveInMust !== "") {
    out.set("availableBy", moveInMust === true || String(moveInMust).toLowerCase() === "true" ? "must" : "preference");
  }
  return Array.from(out.entries()).map(([attribute, cls]) => ({ attribute, cls }));
}

// ── The criteria, as Claude heard them (Improvement 34, batch C) ─────────────────────
//
// the client search's ops' typed arguments, checked for shape, kept as they are: one TypedCriteria per
// say, in order, on the search's own row (searches.criteria). Nothing is written as a line of
// text and nothing is parsed back (the owner's rule, 10-16).

/**
 * A PLACE RULE CLAUDE PICKS AND CODE COMPUTES (Improvement 47, Bug 119). "Nothing south of San
 * Carlos" is not a thing to match by name: no listing is in a town called that. Claude says
 * which rule the owner meant and of which place; code does the geography from coordinates.
 *   not_south_of X: nothing in a town that lies south of X (and so for north, east, west)
 *   within X, miles: nothing farther than that many miles from X
 */
export type PlaceRule = {
  rule: "not_south_of" | "not_north_of" | "not_east_of" | "not_west_of" | "within"; of: string; miles?: number;
  /**
   * The point of `of` when it is an ADDRESS, not a town ("south of 1400 Harlan St, San Mateo",
   * "within a mile of 385 First Ave, San Mateo"). Found by code once, when the rule is saved
   * (addressPoint.ts), and kept with the rule; never taken from Claude.
   */
  at?: { lat: number; lon: number };
};
const SIDE_RULES = ["not_south_of", "not_north_of", "not_east_of", "not_west_of"] as const;
/** A rule as it is written on the line and read back: "not south of San Carlos", "within 5 miles of San Mateo". */
export function sayPlaceRule(r: PlaceRule): string {
  return r.rule === "within" ? `within ${r.miles} miles of ${r.of}` : `${r.rule.replace(/_/g, " ")} ${r.of}`; // parse-only: our own enum key shown as words
}
/** The rule objects whose point code found (addressPoint.ts). Nothing that arrives as arguments can be in it. */
export const placedByCode = new WeakSet<object>();

/** What Claude's typed arguments come to, checked for shape. */
export type TypedCriteria = {
  client?: string;
  /** Filed with no client's name: its label is a stand-in (the use, its criteria), ours, not a name. */
  unnamed?: boolean;
  /** `gives` is on lines converted from an old search before 10-05: the floor gives by a tenth, with no ceiling. */
  size?: { min?: number; max?: number; approx?: boolean; gives?: boolean; /** The band said, a fraction (0.1 is 10%). */ tolerance?: number };
  /** `around`: said as about or around, so the figure ranks and rules nothing out. `approx` is an old search's only. */
  rent?: { max: number; from?: number; structure?: string; approx?: boolean; around?: boolean; /** The band said, a fraction (0.05 is 5%): a cap that gives by it. */ tolerance?: number };
  budget?: { max: number; allIn?: boolean; structure?: string; approx?: boolean; around?: boolean };
  /** A PURCHASE PRICE (the A1 bridge run, 10-06), whole dollars: the cap, a floor, and how far the cap can stretch. */
  price?: { min?: number; max?: number; stretch?: number };
  stretch?: boolean;
  towns?: string[];
  /** The towns said as downtown ("downtown San Mateo"), each by its postal name as in `towns` (Claude's typed downtownTowns). */
  downtown?: string[];
  between?: boolean;
  /** Every use Claude passed ("light industrial", "flex"), as passed. */
  use?: string[];
  /** The needs with a count or a height, and the figure when one was said. */
  /** `prefer`: the figure they would rather have, beside the one they need ("20, prefers 24"). */
  counted?: Array<{ attribute: "clearHeightFt" | "dockDoors" | "parkingSpaces"; value?: number; prefer?: number }>;
  /** The kinds of space to rank for them, from the kinds of the exports on file (Bug 126). */
  kinds?: string[];
  /** Place rules, worked out from coordinates by code (Improvement 47): "not south of San Carlos". */
  area?: PlaceRule[];
  /** `of`: the stored counts Claude said this need is counted from (SUMMABLE's names); `atLeast`: the least they must come to. */
  features?: Array<{ key: string; label: string; of?: string[]; atLeast?: number; /** Tied to a field of his listings. */ tie?: FieldTie }>;
  /** The move-in date, "YYYY-MM-DD". */
  moveIn?: string;
  /** How exact the move-in was said, when not a day (month, season, quarter, year...): said as that period, never as its first day (T6, 11-02). */
  moveInPrecision?: string;
  not?: string[];
  /** Needs (by their names on the line) and exclusions taken away. */
  drop?: string[];
  /** Figures Claude passed that are not in the owner's words: "size: 3,500". */
  leftOut?: string[];
  /** A contradiction on a line converted from an old search before 10-05, as it was read back then. */
  unsettled?: string[];
};

const COUNTED = new Set(["clearHeightFt", "dockDoors", "parkingSpaces"]);
/**
 * THE COUNTS HIS LISTINGS HOLD THAT A NAMED NEED CAN BE COUNTED FROM, each by its name and the field it is kept in
 * (the realtor, 10-09: "a minimum of two loading doors"; his reports print docks and drive-ins apart, and nothing
 * stored is called loading doors). WHICH of them a need means is Claude's to say on the need (`counts`); our code
 * adds the counts it was told and compares the sum with the need's figure. It holds no meaning of any word.
 */
export const SUMMABLE: Record<string, string> = { "dock doors": "dockDoors", "grade doors": "feature:grade-door", parking: "parkingSpaces" };
/** Claude's typed structure (the client search's `basis`): one of the fixed names, or a basis of his business's own as Claude passed it (item 10). */
const STRUCTURE_CHOICE: Record<string, string> = {
  nnn: "NNN", triple_net: "NNN", full_service: "Full Service", fs: "Full Service", industrial_gross: "Industrial Gross",
  ig: "Industrial Gross", modified_gross: "Modified Gross", mg: "Modified Gross", gross: "Gross",
  single_net: "Single Net", double_net: "Double Net", plus_utilities: "Plus Utilities", plus_electric: "Plus Electric",
};
export const structureOf = (v: unknown): string | undefined => {
  oldPathCalled("structureOf");
  return typeof v === "string" && v.trim() ? STRUCTURE_CHOICE[v.trim().toLowerCase().replace(/[\s-]+/g, "_")] ?? v.trim() : undefined; // parse-only: typed structure enum
};

/** One value as passed, on one line, as values were always kept. */
const clean = (s: string) => String(s ?? "").replace(/[;|=\n]+/g, " ").replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks

/** The arguments that carry criteria (the client search's ops', mapped from its typed fact names). */
export type CriteriaArgs = {
  client?: unknown; sfMin?: unknown; sfMax?: unknown; sizeApprox?: unknown;
  /** The give or take he said on the size and on the rent, in percent ("give or take 5%"): the band a must gives by (Stable 1.0 item 2). */
  sizeTolerancePct?: unknown; rentTolerancePct?: unknown;
  rentMax?: unknown; /** Said as about or around: the rent or the budget ranks and is not a cap. */ rentApprox?: unknown; budgetMax?: unknown; budgetStretch?: unknown;
  /** A purchase price range in dollars, and the most the cap can stretch to (priceArg reads "3.2M", "3,200,000", 3200000). */
  priceMin?: unknown; priceMax?: unknown; priceStretch?: unknown;
  /** The lease structure the rent or budget was said against: nnn, full_service, industrial_gross, modified_gross, gross. */
  structure?: unknown;
  /** The monthly budget was said as all-in. */
  budgetAllIn?: unknown;
  /** The kind or kinds of space to rank, Claude's choice from the kinds of the exports on file. */
  kind?: unknown;
  towns?: unknown; townsBetween?: unknown; use?: unknown;
  /** The towns said as downtown, each by its postal name (one of towns). */
  downtownTowns?: unknown;
  needs?: unknown; dropNeeds?: unknown; exclusions?: unknown; moveInBy?: unknown;
  /** How exact the move-in was said (month, season, quarter, year), when not a day: kept with it (T6, 11-02). */
  moveInByPrecision?: unknown;
  /** The towns an exclusion rules out, each by name, as Claude works them out (Bug 119). */
  excludedTowns?: unknown;
  /** Place rules: which rule the owner meant, and of which place; code computes it (Improvement 47). */
  placeRules?: unknown;
};

/** Claude's flag, as a boolean or the word it sometimes sends instead (Bug 78). */
const yes = (v: unknown): boolean => v === true || (typeof v === "string" && /^(?:true|yes)$/i.test(v.trim())); // parse-only: coercing a typed boolean-ish arg
// A list as Claude sent it, a JSON-array text too (server/listArg.ts, 10-05).
const strings = listArg;
const flat = (s: string) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
/**
 * Claude's typed criteria, checked for shape (Improvement 34; the audit, 10-05). Nothing here
 * reads the owner's sentence. A value that is not its shape (words where a number goes) is named
 * as left out, never used; a move-in that is not YYYY-MM-DD comes back as `unreadMoveIn`, for the
 * reply to say.
 */
export function criteriaFromArgs(args: CriteriaArgs): { typed: TypedCriteria; unreadMoveIn?: string } {
  const t: TypedCriteria = {};
  const leftOut: string[] = [];
  const figureArg = (v: unknown) => (typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "");

  // Whose needs these are: the client Claude typed, as typed (the audit, 10-05).
  const client = typeof args.client === "string" ? args.client.trim() : "";
  if (client) t.client = client;

  // THE FIGURES ARE CLAUDE'S NUMBERS (the owner, 10-05: no pattern code reads his words): square
  // feet, dollars per SF per month, dollars a month, a count. Code checks only that each is a number
  // in its range; one that is not is named as left out. Approximate only when Claude says so.
  const sqft = (label: string, v: unknown): number | undefined => {
    if (v == null || v === "") return undefined;
    const n = numberArg(v);
    if (n == null || n < 100) { leftOut.push(`${label}: ${String(v)}`); return undefined; }
    return n;
  };
  const minArg = args.sfMin, maxArg = args.sfMax;
  const min = sqft("size", minArg);
  const max = sqft("size", maxArg);
  if (min != null || max != null) {
    const [lo, hi] = min != null && max != null && min > max ? [max, min] : [min, max];
    const tol = bandOf(args.sizeTolerancePct);
    t.size = { ...(lo != null ? { min: lo } : {}), ...(hi != null && hi !== lo ? { max: hi } : {}), ...(yes(args.sizeApprox) ? { approx: true } : {}), ...(tol != null ? { tolerance: tol } : {}) };
  }

  // RENT per square foot, and a MONTHLY budget: the money parsers on Claude's own strings.
  const structure = structureOf(args.structure);
  const rentRaw = figureArg(args.rentMax);
  if (rentRaw) {
    const n = numberArg(args.rentMax);
    if (n == null || n <= 0 || n >= 100) leftOut.push(`rent per square foot: ${rentRaw}`);
    // "Around $2 a foot" (rentApprox): a figure to rank by, never a cap that rules out.
    // The structure is Claude's typed choice (structureOf): no word of the figure is read for it.
    else {
      // A band said on the rent ("give or take 5%") keeps it a cap that gives by the band (Stable 1.0 item 2), never "around".
      const tol = bandOf(args.rentTolerancePct);
      t.rent = { max: n, ...(structure ? { structure } : {}), ...(tol != null ? { tolerance: tol } : yes(args.rentApprox) ? { around: true } : {}) };
    }
  }
  const budgetRaw = figureArg(args.budgetMax);
  if (budgetRaw) {
    const n = numberArg(args.budgetMax);
    if (n == null || n < 500) leftOut.push(`monthly budget: ${budgetRaw}`);
    else t.budget = { max: n, ...(yes(args.budgetAllIn) ? { allIn: true } : {}), ...(structure ? { structure } : {}), ...(yes(args.rentApprox) ? { around: true } : {}) };
  }
  if (yes(args.budgetStretch)) t.stretch = true;

  // A PURCHASE PRICE (the A1 bridge run, 10-06: "under 3.2 million" was kept as a need called price
  // with no figure, and budgetMax is a month's rent). Claude's typed dollars; only the format is read.
  const price = (label: string, v: unknown): number | undefined => {
    const raw = figureArg(v);
    if (!raw) return undefined;
    const n = priceArg(v);
    if (n == null || n < 1000) { leftOut.push(`${label}: ${raw}`); return undefined; }
    return n;
  };
  const pMin = price("price", args.priceMin), pMax = price("price", args.priceMax), pStretch = price("price stretch", args.priceStretch);
  if (pMin != null || pMax != null) {
    const [lo, hi] = pMin != null && pMax != null && pMin > pMax ? [pMax, pMin] : [pMin, pMax];
    t.price = { ...(lo != null && lo !== hi ? { min: lo } : {}), ...(hi != null ? { max: hi } : {}), ...(hi != null && pStretch != null && pStretch > hi ? { stretch: pStretch } : {}) };
    if (hi == null && lo != null) t.price = { min: lo };
  }

  // WHERE: the towns Claude typed, as typed (the audit, 10-05). Never a word read as a town.
  const towns: string[] = strings(args.towns);
  if (towns.length) { t.towns = towns; if (yes(args.townsBetween) && towns.length === 2) t.between = true; }
  // Said as downtown: Claude's typed list of those towns, by their postal names (no word "downtown" is read).
  const downtown = strings(args.downtownTowns);
  if (downtown.length) t.downtown = downtown;

  // Every use said is kept (the Thornbury run, 10-05: "light industrial or flex" was saved as one of them).
  const uses = Array.from(new Set(listArg(args.use).map(clean).filter(Boolean)));
  if (uses.length) t.use = uses;
  // The kinds of space to rank are Claude's choice from the exports on file, not a figure of
  // the owner's: kept as passed, and scoring checks each against the kinds on file (Bug 126).
  const kinds = Array.from(new Set(strings(args.kind).map((k) => clean(k)).filter(Boolean)));
  if (kinds.length) t.kinds = kinds;

  // WHICH NEEDS EXIST is Claude's list (Improvement 34): a feature it names is a need; a count
  // or a height comes from the need's own figure, a number.
  for (const n of Array.isArray(args.needs) ? args.needs : []) {
    const need = needOfArg(n);
    if (!need) continue;
    // TIED TO A FIELD OF HIS LISTINGS (FieldTie): the field, the test and the value as Claude typed them, each checked for
    // its shape only (the field itself is checked against his listings' fields before anything is saved: searchOps.ts).
    const tied = n as { field?: unknown; test?: unknown; value?: unknown };
    if (typeof tied.field === "string" && tied.field.trim()) {
      const key = need.attribute.slice(8);
      const test = String(tied.test ?? "").trim() as FieldTest;
      if (!(FIELD_TESTS as readonly string[]).includes(test)) { leftOut.push(`${need.label}: checked how (${String(/* rule4-ok: the words said in place of a name not on file, never stored as a value */ tied.test ?? "not said")})`); continue; } // parse-only: membership in a typed list, our own keys or ids
      const v = tied.value;
      const tie: FieldTie = { field: tied.field.trim(), test };
      if (test === "at_least" || test === "at_most" || test === "within_days") {
        const num = typeof v === "number" && Number.isFinite(v) ? v : null;
        if (num == null) { leftOut.push(`${need.label}: ${v == null ? "no figure" : String(v)}`); continue; }
        tie.number = num;
      } else if (test === "match") {
        if (typeof v === "number" && Number.isFinite(v)) tie.number = v;
        else if (typeof v === "boolean") tie.yes = v;
        else if (typeof v === "string" && v.trim()) tie.text = clean(v);
        else { leftOut.push(`${need.label}: no value to match`); continue; }
      } else if (test === "lease_through") {
        // A PERIOD SAID AS A PERIOD IS KEPT AS ONE (FIX3, F3): "2029-02" is that month at precision month, "2029-Q1" a quarter, "2029" a
        // year (datePrecision.ts asPeriod, our own typed forms); YYYY-MM-DD a day he said.
        const p = asPeriod(v);
        if (!p) { leftOut.push(`${need.label}: ${v == null ? "no day" : `${String(v)}, not a period (YYYY-MM, YYYY-Qn, YYYY) or a day YYYY-MM-DD`}`); continue; }
        tie.day = p.day;
        if (p.precision !== "day") tie.dayPrecision = p.precision;
      }
      // resolver-ok: a need's label kept for display, not a record
      t.features = [...(t.features ?? []).filter((f) => f.key !== key), { key, label: need.label.toLowerCase(), tie }];
      continue;
    }
    if (COUNTED.has(need.attribute)) {
      const raw = figureArg((n as { figure?: unknown })?.figure);
      const kept = raw ? numberArg(raw) ?? undefined : undefined;
      if (raw && kept == null) leftOut.push(`${needName(need.attribute)}: ${raw}`);
      // The figure they would rather have, beside the one they need (Bug 126), a number the same.
      const preferRaw = figureArg((n as { prefer?: unknown })?.prefer);
      const prefer = preferRaw ? numberArg(preferRaw) ?? undefined : undefined;
      if (preferRaw && prefer == null) leftOut.push(`${needName(need.attribute)} preferred: ${preferRaw}`);
      const counted = (t.counted ??= []).filter((c) => c.attribute !== need.attribute);
      counted.push({ attribute: need.attribute as "clearHeightFt" | "dockDoors" | "parkingSpaces", ...(kept != null ? { value: kept } : {}), ...(prefer != null ? { prefer } : {}) });
      t.counted = counted;
    } else if (need.attribute.startsWith("feature:")) {
      const key = need.attribute.slice(8);
      // COUNTED FROM WHAT HIS LISTINGS HOLD, when Claude says from which counts (`counts`: SUMMABLE's names, as
      // typed; any case). A name that is not one of them is left out and named; with none the need is a plain feature.
      const told = strings((n as { counts?: unknown })?.counts).map((c) => flat(c));
      const of = Array.from(new Set(told.filter((c) => c in SUMMABLE)));
      const notCounts = told.filter((c) => c && !(c in SUMMABLE));
      if (notCounts.length) leftOut.push(`${need.label} counted from: ${notCounts.join(", ")}`);
      // THE FIGURE HE GAVE STAYS ON THE NEED, counts named or not (the test lane, 10-09: with no counts "at least
      // two" was dropped from the kept need). With no counts it is not compared with anything, and is said so.
      const leastRaw = figureArg((n as { figure?: unknown })?.figure);
      const least = leastRaw ? numberArg(leastRaw) ?? undefined : undefined;
      if (leastRaw && least == null) leftOut.push(`${need.label}: ${leastRaw}`);
      // resolver-ok: a need's label kept for display, not a record
      t.features = [...(t.features ?? []).filter((f) => f.key !== key), { key, label: need.label.toLowerCase(), ...(of.length ? { of } : {}), ...(least != null ? { atLeast: least } : {}) }];
    }
  }

  // Taken away: needs by our names, and any exclusion said again as taken away.
  const drop = strings(args.dropNeeds).map((d) => {
    const need = canonicalNeed(d);
    return need ? needName(need.attribute) : d;
  });
  if (drop.length) t.drop = drop;
  // What the client does not want, as Claude typed it (the audit, 10-05).
  const not = strings(args.exclusions);
  /**
   * THE TOWNS AN EXCLUSION RULES OUT, BY NAME (Bug 119). "Nothing south of San Carlos" was kept
   * as those words and ruled nothing out: no listing is in a town called "south of San Carlos".
   * Claude knows the map and names each town; code keeps a name only when it is a town on the map
   * (the audit, 10-05: his words are not read for it). Listings in those towns are then ruled out,
   * with the reason said.
   */
  for (const town of strings(args.excludedTowns)) {
    if (!isTownAnywhere(town)) { leftOut.push(`not wanted: ${town}`); continue; }
    if (!not.some((x) => flat(x) === flat(town))) not.push(town);
  }
  if (not.length) t.not = not;

  // PLACE RULES (Improvement 47): the rule is Claude's pick from a fixed list; the place and the
  // miles are Claude's typed values (the audit, 10-05).
  const area: PlaceRule[] = [];
  for (const raw of Array.isArray(args.placeRules) ? args.placeRules : args.placeRules && typeof args.placeRules === "object" ? [args.placeRules] : []) {
    const r = raw as { rule?: unknown; of?: unknown; miles?: unknown; at?: { lat?: unknown; lon?: unknown } };
    // An address's point, set by code before this runs (placeAddressRules); never Claude's. Only
    // a rule code itself marked carries one: an `at` that arrived with the arguments is not read.
    const at = placedByCode.has(raw as object) && r.at && Number.isFinite(Number(r.at.lat)) && Number.isFinite(Number(r.at.lon)) ? { at: { lat: Number(r.at.lat), lon: Number(r.at.lon) } } : {};
    const rule = String(r.rule ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"); // parse-only: typed rule enum
    const of = String(r.of ?? "").trim();
    if (!of) { leftOut.push("area: no place given"); continue; }
    if (rule === "within") {
      const milesRaw = figureArg(r.miles);
      const n = numberArg(r.miles) ?? NaN;
      if (!Number.isFinite(n) || n <= 0) { leftOut.push(`area: within ${milesRaw || "?"} miles of ${of}`); continue; }
      area.push({ rule: "within", of: clean(of), miles: n, ...at });
    } else if ((SIDE_RULES as readonly string[]).includes(rule)) area.push({ rule: rule as PlaceRule["rule"], of: clean(of), ...at }); // parse-only: membership in a typed list, our own keys or ids
    else leftOut.push(`area: ${String(r.rule ?? "")} ${of}`);
  }
  if (area.length) t.area = area;

  // THE MOVE-IN DATE, as Claude passes it (the owner, 10-05: no pattern code reads his words): the
  // day itself, YYYY-MM-DD, worked out by Claude ("by the end of May", "within 12 months"); anything
  // else is said back as unread, never guessed.
  let unreadMoveIn: string | undefined;
  const by = typeof args.moveInBy === "string" ? args.moveInBy.trim() : "";
  if (by) {
    const day = typedDay(by);
    if (day) {
      t.moveIn = day;
      // HOW EXACT IT WAS SAID (T6, 11-02: "by March 2027" was said back as "March 1, 2027", a day nobody gave): kept with the day.
      const prec = typeof args.moveInByPrecision === "string" ? args.moveInByPrecision : null;
      if (prec && prec !== "day") t.moveInPrecision = prec;
    } else unreadMoveIn = by;
  }

  if (leftOut.length) t.leftOut = Array.from(new Set(leftOut));
  return { typed: t, ...(unreadMoveIn ? { unreadMoveIn } : {}) };
}

/** Each need's class, as the search keeps them (searches.needs): the need's code to its class. */
export type NeedClasses = Record<string, NeedClass>;

/**
 * A CLIENT'S NEEDS AS STORED (the searches table, 10-16): Claude's typed reading of each say, in
 * the order said (`criteria`; null for a say kept before Claude's reading was kept, copied from
 * the old notes), the class of each need, a later say winning (`needs`), and his own words, kept
 * as words for display and never read for a value (`said`).
 */
export type Requirement = { criteria: Array<TypedCriteria | null>; needs: NeedClasses; said: string;
  /** His words, one per say, in order (D18); absent: one say, its words in said. */ says?: string[] };

/** A requirement in the shape a search's says were kept before G3.11 (a document's old copy had it too), checked for its shape only; null when it is not one. Pure. */
export function requirementOf(v: unknown): Requirement | null {
  const o = v as Partial<Requirement> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.criteria)) return null;
  return { criteria: o.criteria as Array<TypedCriteria | null>, needs: o.needs && typeof o.needs === "object" ? o.needs as NeedClasses : {}, said: typeof o.said === "string" ? o.said : "",
    ...(Array.isArray(o.says) ? { says: o.says.map(String) } : {}) };
}



/** Any value written with its keys in one order: the database hands a jsonb back with its keys reordered. Pure. */
function inKeyOrder(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => inKeyOrder(x === undefined ? null : x)).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${inKeyOrder(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Whether any say on it carries Claude's typed reading (a search copied from before has none). Pure. */
export const isTyped = (r: Requirement): boolean => r.criteria.some((c) => c != null);

/** What a monthly budget that can stretch says after its figure. */
const STRETCH_SAID = ", but can stretch for the right one";
/** A monthly budget as it is read back: "$20,000 a month all-in, but can stretch for the right one". Pure. */
export const budgetShown = (max: number, allIn: boolean, stretch: boolean): string =>
  `$${Math.round(max).toLocaleString("en-US")} a month${allIn ? " all-in" : ""}${stretch ? STRETCH_SAID : ""}`;
/** The towns as a criterion, before its class (the brief's: a must by kind); downtown only of the towns themselves. Pure. */
export function locationCriterion(cities: string[], between: boolean, downtownSaid: string[]): ReadCriterion {
  const downtown = downtownSaid.filter((d) => cities.includes(d)); // parse-only: membership in a typed list, our own keys or ids
  return {
    attribute: "location", label: "location", direction: "match", weight: 1, required: sayTowns(cities, between, downtown), cities,
    ...(between ? { between: true } : {}), ...(downtown.length ? { downtown } : {}),
  };
}
/** The move-in day as a criterion: free on or before it fits. Pure. */
// A period he said is said as said ("by June 2027 (said Oct 25)"), the day kept its first (L148); a day is a day.
export const moveInCriterion = (day: string, precision?: string | null, saidOn?: string | null): ReadCriterion =>
  ({ attribute: "availableBy", label: "move-in", direction: "lower", weight: 2, required: `by ${precision && precision !== "day" ? dateAsSaid(day, precision, saidOn) : sayDay(new Date(`${day}T00:00:00Z`))}`, by: day,
    // ON THE CLIENT'S COPY (tracker 21-25 T2, TRACE item 11c): the period alone, never when he said it or that it is to confirm.
    forClient: `by ${precision && precision !== "day" ? dateAsSaid(day, precision, null, false) : sayDay(new Date(`${day}T00:00:00Z`))}`,
    ...(precision && precision !== "day" ? { byPrecision: precision } : {}) });

/** A criterion for each thing Claude typed, classed by what it is until its class says. */
function criteriaOfTyped(t: TypedCriteria): ReadCriterion[] {
  const out: ReadCriterion[] = [];
  // The brief itself is a must by kind (Bug 35); approximate, it gives by a tenth (Bug 65).
  // A band said gives by itself; one said as "about" with no band, by a tenth (Bug 65).
  const brief = (c: ReadCriterion, approx?: boolean, band?: number): ReadCriterion => ({ ...c, mustHave: true, ...(band != null ? { tolerance: band } : approx ? { tolerance: APPROX_TOLERANCE } : {}) });
  if (t.size) {
    const { min, max, approx, gives, tolerance } = t.size;
    if (min != null) {
      out.push(brief({
        attribute: "sizeSf", label: "size", direction: "higher", weight: 3, required: min,
        ...(max != null ? { upTo: max } : {}), ...(approx && max == null ? { approx: true } : {}),
      }, approx || gives, tolerance));
    } else if (max != null) {
      // "Up to 5,000 SF" with no floor: the cap is the figure, read back as "at most".
      out.push(brief({ attribute: "sizeSf", label: "size", direction: "lower", weight: 3, required: max }, approx, tolerance));
    }
  }
  // "Around" a figure ranks by it and rules nothing out: a preference with the figure, until
  // Claude classes it a must (Improvement 45).
  const around = (c: ReadCriterion): ReadCriterion => ({ ...c, around: true });
  if (t.rent) {
    const c: ReadCriterion = {
      attribute: "rentPerSf", label: "rent per square foot", direction: "lower", weight: 3, required: t.rent.max,
      ...(t.rent.from != null ? { atLeast: t.rent.from } : {}), ...(t.rent.structure ? { structure: t.rent.structure } : {}),
      // Said with a monthly budget too, the stretch is the budget's, read back there.
      ...(t.stretch && !t.budget ? { stretch: true } : {}),
    };
    out.push(t.rent.around ? around(c) : brief(c, t.rent.approx, t.rent.tolerance));
  }
  if (t.budget) {
    const shown = budgetShown(t.budget.max, !!t.budget.allIn, !!t.stretch);
    const c: ReadCriterion = {
      attribute: "monthlyBudget", label: "monthly budget", direction: "lower", weight: 3, required: shown,
      ...(t.budget.structure ? { structure: t.budget.structure } : {}), ...(t.budget.allIn ? { allIn: true } : {}),
    };
    out.push(t.budget.around ? around(c) : brief(c, t.budget.approx));
  }
  // A purchase price: the cap is the brief, a must by kind; a floor alone ranks and rules nothing out.
  if (t.price && (t.price.max != null || t.price.min != null)) {
    const c: ReadCriterion = {
      attribute: "salePrice", label: "price", direction: "lower", weight: 3,
      ...(t.price.max != null ? { required: t.price.max } : {}), ...(t.price.min != null ? { atLeast: t.price.min } : {}),
      ...(t.price.stretch != null ? { stretchTo: t.price.stretch } : {}),
    };
    out.push(t.price.max != null ? brief(c) : c);
  }
  for (const [attribute, label, weight] of [["clearHeightFt", "clear height", 2], ["dockDoors", "dock doors", 2], ["parkingSpaces", "parking", 1]] as const) {
    const c = t.counted?.find((x) => x.attribute === attribute);
    if (c) out.push({ attribute, label, direction: "higher", weight, ...(c.value != null ? { required: c.value } : {}), ...(c.prefer != null ? { preferred: c.prefer } : {}) });
  }
  if (t.towns?.length) out.push(brief(locationCriterion(t.towns.map((x) => x.trim()).filter(Boolean), !!t.between, t.downtown ?? [])));
  if (t.kinds?.length) out.push(kindsCriterion(t.kinds));
  if (t.moveIn) out.push(moveInCriterion(t.moveIn, t.moveInPrecision ?? null));
  for (const f of t.features ?? []) {
    if (f.tie) { out.push(tiedCriterion(f.key, f.label, f.tie)); continue; }
    // A NEED THAT IS ITSELF ONE OF HIS LISTINGS' STORED COUNTS IS COUNTED FROM ITSELF (the test lane, 10-09, on the
    // live for-sale fix: a lease need "grade doors, at least 1" with no counts named read "not counted yet", and the
    // ranking told Claude it had not been checked, over listings that hold that very count). The need's own name
    // is the count; nothing is to be named for it.
    const own = !f.of?.length && f.atLeast != null ? Object.keys(SUMMABLE).find((name) => SUMMABLE[name] === `feature:${f.key}`) : undefined;
    const of = f.of?.length ? f.of : own ? [own] : undefined;
    out.push({ attribute: `feature:${f.key}`, label: f.label, direction: "match", weight: 1, required: f.label, ...(of ? { sumOf: of } : {}), ...(f.atLeast != null ? { sumAtLeast: f.atLeast } : {}) });
  }
  return out;
}

/**
 * THE READER OF CLAUDE'S TYPED SAYS (Improvement 34). Each say's typed criteria, in time order: a
 * later say wins per need, a drop deletes, a need said again with no figure keeps the figure
 * it had ("make the dock doors a must"), and a rent said again with no structure keeps the
 * structure it was quoted against. The owner's words are never read here.
 */
function readTyped(says: TypedCriteria[]): ReadRequirement {
  const byAttr = new Map<string, ReadCriterion>();
  let exclusions: string[] = [];
  let use: string[] | undefined;
  let kinds: string[] = [];
  let area: PlaceRule[] = [];
  const leftOut: string[] = [];
  const removals: string[] = [];
  // A contradiction carried from an old search stands until a rent is said again.
  let unsettled: string[] = [];
  // What a later say replaced, each need as it stood before (#96).
  const earlier: Array<{ c: ReadCriterion; say: number }> = [];
  const valueOf = (c: ReadCriterion) => rowOf(c).value;
  for (let sayAt = 0; sayAt < says.length; sayAt++) {
    const t = says[sayAt];
    if (t.rent) unsettled = [];
    if (t.unsettled?.length) unsettled = t.unsettled;
    for (const name of t.drop ?? []) {
      const attribute = needAttribute(name);
      if (attribute) { byAttr.delete(attribute); removals.push(attribute); }
      exclusions = exclusions.filter((x) => flat(x) !== flat(name));
    }
    // "It can stretch a little", said on its own: the money cap on file can stretch.
    if (t.stretch && !t.rent && !t.budget) {
      const rent = byAttr.get("rentPerSf");
      if (rent) byAttr.set("rentPerSf", { ...rent, stretch: true });
      const budget = byAttr.get("monthlyBudget");
      if (budget && !/can stretch/.test(String(budget.required))) byAttr.set("monthlyBudget", { ...budget, required: `${String(budget.required)}${STRETCH_SAID}` }); // parse-only: our own "can stretch" text written on the line below
    }
    for (const c of criteriaOfTyped(t)) {
      // A NEED TIED TO A FIELD REPLACES THE NEED TIED TO THE SAME FIELD BY THE SAME TEST (#96: "at least 400 amps" said after "at
      // least 300 amps", each under its own name, stood as two musts): one need per field and test, by their typed names, the
      // earlier one kept as the earlier version. No word of either need is read.
      if (c.tie) {
        for (const [attr, p] of Array.from(byAttr)) {
          if (attr !== c.attribute && p.tie && p.tie.field === c.tie.field && p.tie.test === c.tie.test) { byAttr.delete(attr); earlier.push({ c: p, say: sayAt }); }
        }
      }
      const prev = byAttr.get(c.attribute);
      let next: ReadCriterion = c;
      if (prev?.structure && !c.structure && (c.attribute === "rentPerSf" || c.attribute === "monthlyBudget")) next = { ...next, structure: prev.structure };
      if (prev && c.required === undefined && prev.required !== undefined) next = { ...next, required: prev.required };
      // Said again with no preferred figure, the one on file stands, as the needed figure does.
      if (prev?.preferred != null && c.preferred == null && c.required === undefined) next = { ...next, preferred: prev.preferred };
      // A NEW TOP OF THE SIZE SAID ALONE KEEPS THE FLOOR ON FILE (the owner's Flow 1 on the bridge, 10-08: "go up to 15,000" on a
      // need of 8,000 to 12,000 was kept as "at most 15,000", the 8,000 floor gone without a word, and 47 buildings fit where 16
      // do). A NEW MINIMUM SAID ALONE REPLACES THE RANGE (N4, the owner's yes 10-21: "at least 2,800" on 2,200 to 3,200 kept the
      // 3,200 top, and the suites above it were left out): the old range stays in the search's history. A floor the new top
      // crosses is not kept.
      if (c.attribute === "sizeSf" && prev && typeof c.required === "number" && typeof prev.required === "number") {
        const prevMin = prev.direction === "higher" ? prev.required : undefined;
        if (c.direction === "lower" && prevMin != null && c.required > prevMin) next = { ...prev, upTo: c.required };
      }
      // A price floor said alone keeps the cap on file, its class and its stretch.
      if (c.attribute === "salePrice" && prev && c.required === undefined) {
        next = { ...next, ...(prev.mustHave ? { mustHave: true } : {}), ...(prev.stretchTo != null ? { stretchTo: prev.stretchTo } : {}) };
      }
      // The need as it stood, kept as the earlier version when this say changes what it asks (#96).
      if (prev && valueOf(prev) !== valueOf(next)) earlier.push({ c: prev, say: sayAt });
      byAttr.set(c.attribute, next);
    }
    if (t.kinds?.length) kinds = t.kinds;
    // "area" in drop takes every place rule away. A rule said later replaces the rule of the
    // same kind (a new "not south of" for the old one, a new distance from the same place) and
    // leaves the others in force. It used to replace them ALL: "and keep it within 5 miles of
    // San Mateo" took "not south of San Carlos" off the search with nothing said, and the
    // listings it had ruled out came back (found by review, 10-01).
    if ((t.drop ?? []).some((d) => flat(d) === "area" || flat(d) === "area limit" || flat(d) === "place rule" || flat(d) === "place rules")) area = [];
    // One rule is taken away by its own words as they are read back ("not south of San Carlos").
    for (const d of t.drop ?? []) area = area.filter((r) => flat(sayPlaceRule(r)) !== flat(d));
    if (t.area?.length) area = mergePlaceRules(area, t.area);
    for (const x of t.not ?? []) if (!exclusions.some((e) => flat(e) === flat(x))) exclusions.push(x);
    if (t.use?.length) use = t.use;
    leftOut.push(...(t.leftOut ?? []));
  }
  // A town on the search that a place rule rules out comes off the search's own towns (the
  // test lane, 09-30, #2612: the towns still read "Burlingame to Redwood City" beside "not south
  // of San Carlos", and the reply asked whether Redwood City was still wanted). By the map.
  const loc = byAttr.get("location");
  if (loc && area.length) byAttr.set("location", townsUnderRules(loc, area));
  const criteria = Array.from(byAttr.values());
  // A figure left out stops being named once a later say supplies that need.
  const labels = criteria.map((c) => c.label);
  const dropped = Array.from(new Set(leftOut)).filter((l) => !labels.some((label) => l.startsWith(`${label}:`)));
  return {
    criteria, dropped, notUnderstood: [],
    ...(unsettled.length ? { conflicts: unsettled } : {}),
    ...(removals.length ? { removals } : {}),
    ...(exclusions.length ? { exclusions } : {}),
    // Said one after another for the read-back, the deal's use line and the card; each kept on `uses`.
    ...(use?.length ? { use: use.join(" or "), uses: use } : {}),
    ...(kinds.length ? { kinds } : {}),
    ...(area.length ? { area } : {}),
    ...(earlier.length ? { earlier: earlier.map((e) => ({ label: rowOf(e.c).label, value: valueOf(e.c), replacedBySay: e.say })) } : {}),
  };
}

/**
 * Place rules with later ones laid over them: one rule per side ("not south of" once) and one
 * distance. A later rule of the same kind replaces the earlier; the rest stand. Pure.
 */
export function mergePlaceRules(had: PlaceRule[], said: PlaceRule[]): PlaceRule[] {
  let out = [...had];
  const opposite: Record<string, string> = { not_south_of: "not_north_of", not_north_of: "not_south_of", not_east_of: "not_west_of", not_west_of: "not_east_of" };
  for (const r of said) {
    // One distance at a time, one limit per side, and the OTHER side of the same place goes
    // too: "sorry, nothing NORTH of San Carlos" is a correction, and both standing would rule
    // out everything but San Carlos.
    out = out.filter((x) => !(x.rule === r.rule || (x.rule === opposite[r.rule] && placeKey(x.of) === placeKey(r.of))));
    out.push(r);
  }
  return out;
}

/** Within this many miles of an address, a town's middle does not say which side a listing is on. */
export const ADDRESS_NEAR_MILES = 3;

/** The towns as they are read back: "A and B" for a between, "A, B or C" for a list. */
function sayTowns(cities: string[], between: boolean, downtown: string[]): string {
  const say = (c: string) => (downtown.includes(c) ? `downtown ${c}` : c); // parse-only: membership in a typed list, our own keys or ids
  return cities.length === 2 && between
    ? `${say(cities[0])} and ${say(cities[1])}`
    : cities.length > 1 ? `${cities.slice(0, -1).map(say).join(", ")} or ${say(cities[cities.length - 1])}` : say(cities[0] ?? "");
}

/**
 * The search's own towns with the place rules applied (Improvement 47): a town a side rule
 * rules out is taken off the list; when it was one end of a "between", the rule's own town
 * becomes that end ("between Burlingame and Redwood City", not south of San Carlos, is between
 * Burlingame and San Carlos). A town or a rule's place that is not on the map is left as it is.
 * A distance rule is about each listing, not a town, and changes no list. Pure.
 */
export function townsUnderRules(loc: ReadCriterion, rules: PlaceRule[], state = "CA"): ReadCriterion {
  let cities = [...(loc.cities ?? [])];
  if (!cities.length) return loc;
  let changed = false;
  for (const rule of rules) {
    if (rule.rule === "within") continue;
    // A rule about a STREET ADDRESS is judged listing by listing, from each one's own point: the
    // address's own town lies on both sides of it. So an address never becomes an end of a
    // "between" (it used to be put in as a town, which drew no corridor and let every town in),
    // and it takes a town off a list only when the whole town is plainly past it, the same three
    // miles the ranking uses (found by review, 10-01).
    const fine = !!rule.at;
    if (fine && loc.between && cities.length === 2) continue;
    const ref = rule.at ?? townPoint(rule.of, state);
    if (!ref) continue;
    const side = rule.rule.slice(4, -3) as Side;
    const out = (c: string) => {
      if (!fine && placeKey(c) === placeKey(rule.of)) return false;
      const p = townPoint(c, state);
      return !!p && onSide(p, ref, side) && (!fine || miles(p, ref) > ADDRESS_NEAR_MILES);
    };
    if (!cities.some(out)) continue;
    // Every town ruled out: the rule and the towns contradict each other. The towns are left
    // as said (the rule still rules each listing out, and the reply says so), never swapped
    // for a town that was not asked for.
    if (cities.every(out)) continue;
    changed = true;
    if (loc.between && cities.length === 2) {
      cities = cities.map((c) => (out(c) ? rule.of : c));
      // Both ends ruled out, or the two ends now the same town: that town alone.
      if (placeKey(cities[0]) === placeKey(cities[1])) cities = [cities[0]];
    } else cities = cities.filter((c) => !out(c));
  }
  if (!changed || !cities.length) return loc;
  const between = !!loc.between && cities.length === 2;
  const downtown = (loc.downtown ?? []).filter((d) => cities.includes(d)); // parse-only: membership in a typed list, our own keys or ids
  const { between: _b, downtown: _d, ...rest } = loc;
  return { ...rest, cities, required: sayTowns(cities, between, downtown), ...(between ? { between: true } : {}), ...(downtown.length ? { downtown } : {}) };
}

/**
 * Read a requirement as it is stored: Claude's typed says, then Claude's classes. A say copied
 * from before Claude's reading was kept (null) is read by nothing (the owner, 10-05): the words
 * are shown as written (`asWritten`) for Claude to read in a turn and pass back as typed criteria.
 */
export function readRequirement(r: Requirement): ReadRequirement {
  const says = (r?.criteria ?? []).filter((c): c is TypedCriteria => c != null);
  // The words of the says with no typed reading (copied from before it was kept), as written: read by nothing.
  const words = wordsOfSays(r);
  const asWritten = (r?.criteria ?? []).map((c, i) => (c == null ? (words[i] ?? "").trim() : "")).filter(Boolean).join("\n");
  const unread = asWritten ? { asWritten } : {};
  if (says.length) return { ...withClasses(readTyped(says), new Map(Object.entries(r.needs ?? {}))), ...unread };
  return { criteria: [], dropped: [], notUnderstood: [], ...unread };
}

/**
 * His words, one piece per say, in the order of the typed says (display only: which words were said with which say, to show them;
 * never read for a value): the says' own words (D18), or, for one say, its words. Pure.
 */
export function wordsOfSays(r: Requirement): string[] {
  return r?.says?.length ? r.says : [r?.said ?? ""];
}

/**
 * Claude's classes applied over the reading (Improvement 29, Bug 117): a must is a must (an
 * approximate one gives by its tolerance), a preference and a flexible need rank and rule
 * nothing out, and a need whose class is unknown leaves the criteria for the questions to
 * ask the client, so nothing scores against it. A need not classed keeps its class by kind.
 */
function withClasses(r: ReadRequirement, classes: Map<string, NeedClass>): ReadRequirement {
  if (!classes.size) return r;
  const criteria: Criterion[] = [];
  const asks: Criterion[] = [...(r.asks ?? [])];
  for (const c of r.criteria as Array<ReadCriterion & { tolerance?: number }>) {
    const cls = classes.get(c.attribute);
    if (!cls) { criteria.push(c); continue; }
    const { mustHave: _m, tolerance: _t, flexible: _f, ...rest } = c;
    if (cls === "unknown") { asks.push(rest); continue; }
    // The band said is kept (Stable 1.0 item 2: a 5% rent band read as 10%); one said as "about" with none gives by a tenth.
    if (cls === "must") criteria.push({ ...rest, mustHave: true, ...(c.tolerance ? { tolerance: c.tolerance } : c.approx ? { tolerance: APPROX_TOLERANCE } : {}) });
    else criteria.push({ ...rest, ...(cls === "flexible" ? { flexible: true } : {}) } as Criterion);
  }
  return { ...r, criteria, ...(asks.length ? { asks } : {}) };
}

/**
 * One more say on a stored search: its typed reading after the others, its classes over theirs
 * (a later class wins per need), and its words after theirs, one piece per say (wordsOfSays).
 * The same say twice in a row is one say: two tools given the same change in one turn kept it
 * twice (the test lane, 09-30, #2610).
 */
export function mergeRequirementSay(old: Requirement, add: Requirement): Requirement {
  if (!old.criteria.length) return add;
  const last = old.criteria[old.criteria.length - 1];
  const lastWords = wordsOfSays(old)[old.criteria.length - 1] ?? "";
  const sameSay = add.criteria.length === 1 && last !== undefined && inKeyOrder(last) === inKeyOrder(add.criteria[0])
    && Object.entries(add.needs).every(([k, v]) => old.needs[k] === v) && lastWords.trim() === add.said.trim();
  if (sameSay) return old;
  return {
    criteria: [...old.criteria, ...add.criteria],
    needs: { ...old.needs, ...add.needs },
    said: old.said,
    says: [...wordsOfSays(old), add.said.trim()],
  };
}

// ── Saying it back ──────────────────────────────────────────────────────────────

/** What the owner is shown before we go looking, so a misread is caught first. */
export function describeRequirement(r: ReadRequirement, zone: string, now: Date = new Date()): string {
  const tail: string[] = [];
  if (r.conflicts?.length) {
    // A contradiction is read back as one, never resolved by a guess.
    tail.push(`I could not use ${r.conflicts.join("; ")}`);
  }
  if (r.dropped.length) {
    tail.push(`I left out these and recorded the rest: ${r.dropped.join(", ")}.`);
  }
  const asks = askRows(r);
  // Stored before Claude's reading was kept: shown as written, for Claude to read (10-05).
  if (r.asWritten && !r.criteria.length && !asks.length) {
    return [
      "This search was saved before I kept my own reading of it, so nothing is read from it yet. As written:",
      `"${r.asWritten}"`,
      "Read it and pass what it needs to save_search on this search (searchIds [its #id]) to keep it.",
      ...tail,
    ].join("\n");
  }
  if (!r.criteria.length && !asks.length && !r.exclusions?.length && !r.area?.length) {
    return [
      "I could not pick a requirement out of that: no size, rent or need was passed.",
      ...tail,
      `\n${resultLine({}, [{ job: "save_search" }])}`,
    ].join("\n");
  }
  // HAS TO HAVE, PREFERENCE, FLEXIBLE, each said once (Improvement 29, Bug 117): what Claude
  // classed is read back grouped, so one sentence ("make the dock doors a must") corrects it.
  const rows = requirementRows(r);
  // The move-in day also says how far off it is, counted here in the business's time zone
  // (Bug 327): the model reads the distance off the line and never works it out from the date.
  const dayOf = new Map(rows.map((row, i) => [row, (r.criteria as ReadCriterion[])[i]]));
  const away = (row: (typeof rows)[number]) => {
    const c = dayOf.get(row);
    const far = c?.attribute === "availableBy" && typeof c.by === "string" ? sayFromToday(c.by, now, zone) : "";
    return far ? ` (${far})` : "";
  };
  const say = (xs: typeof rows) => xs.map((row) => `${row.label}${row.value ? ` ${row.value}` : ""}${away(row)}`).join("; ");
  const must = rows.filter((row) => row.mustHave);
  const pref = rows.filter((row) => !row.mustHave && !row.flexible);
  const flex = rows.filter((row) => row.flexible);
  // The example flips a feature when there is one: "make the size a preference" is not advice.
  const feature = rows.find((row, i) => row.mustHave && !BRIEF_ANCHORS.has((r.criteria as ReadCriterion[])[i].attribute));
  const hint = pref[0] ? { need: pref[0].label, cls: "must" } : { need: (feature ?? must[0])?.label ?? "size", cls: "preference" };
  // "- ", not "  - ": an indented first bullet rendered every bullet after it a level deeper.
  // "Scoring against:" read as though scoring were under way; this is what was UNDERSTOOD.
  // Not "Here's what I have for them": the read of a client's needs leads with "Here's what I have
  // for <name>." and said it twice (t1b, 10-05).
  return [
    "What they need:",
    must.length ? `- Has to have: ${say(must)}` : "",
    pref.length ? `- Preference: ${say(pref)}` : "",
    flex.length ? `- Flexible: ${say(flex)}` : "",
    r.exclusions?.length ? `- Not wanted: ${r.exclusions.join(", ")}` : "",
    // WHAT A LATER SAY REPLACED, AS THE EARLIER VERSION (#96): his first words stand on file, said as earlier, never as needs now.
    r.earlier?.length ? `- Earlier, replaced by a later instruction: ${r.earlier.map((e) => `${e.label}${e.value ? ` ${e.value}` : ""}`).join("; ")}` : "",
    r.area?.length ? `- Area: ${r.area.map(sayPlaceRule).join("; ")}` : "",
    // THE USE SAID, READ BACK (D14, the owner's yes 10-21: "flex" was kept, but the read-back left it out, so the reply said it was
    // not saved).
    r.uses?.length ? `- Use: ${r.uses.join(" or ")}` : "",
    // Unknown is a question for the client, never a criterion (Bug 117).
    asks.length ? `- Ask the client: ${asks.map((a) => `is ${a.label}${a.value ? ` (${a.value})` : ""} a must?`).join(" ")}` : "",
    r.asWritten ? `Saved before I kept my own reading, and not read: "${r.asWritten}"` : "",
    ...tail,
    rows.length ? `\n${resultLine({ need: hint.need, class: hint.cls }, [{ job: "save_search" }])}` : "",
  ].filter(Boolean).join("\n");
}

/** One criterion's value as read back: the whole "6,000 to 10,000 sq ft" phrase. */
function rowOf(c: ReadCriterion): { label: string; value: string; mustHave: boolean; flexible: boolean } {
  const fmtNum = (v: unknown) => (typeof v === "number" && v >= 1000 ? v.toLocaleString("en-US") : String(v));
  // "24 what? 24 inches, 24 feet?": the owner's own words on reading a unitless
  // read-back. Each figure carries the unit the trade means by it.
  const UNIT: Record<string, string> = { sizeSf: " sq ft", clearHeightFt: " ft", rentPerSf: "/sq ft" };
  // The move-in reads "by January 1, 2027" already (Improvement 27): no "at most" before it.
  const how = c.attribute === "availableBy" ? "" : c.direction === "lower" ? "at most" : c.direction === "higher" ? "at least" : "";
  const fmt = (v: unknown) => c.attribute === "rentPerSf" && typeof v === "number" ? `$${v.toFixed(2)}` : fmtNum(v);
  const value = c.required == null || String(c.required) === c.label
    ? ""
    : c.atLeast != null
      ? `${fmt(c.atLeast)} to ${fmt(c.required)}`
      : c.upTo != null
        ? `${fmt(c.required)} to ${fmt(c.upTo)}`
        : c.approx
          ? `about ${fmt(c.required)}`
          : c.around
            ? `around ${fmt(c.required)}`
            : `${how} ${fmt(c.required)}`.trim();
  if (c.attribute === "salePrice") return { label: c.label, value: priceRow(c), mustHave: !!c.mustHave, flexible: !!c.flexible };
  // A need tied to a field of his listings, said by what it asks, never by the field's name (the screen says what, rule 9).
  if (c.tie) return { label: c.label, value: tieSaid(c.tie, c.label), mustHave: !!c.mustHave, flexible: !!c.flexible };
  // Counted from his listings' own counts, as Claude said: "at least 2, counting dock doors and grade doors".
  // The need that is itself the count reads as its figure alone ("grade doors: at least 2").
  if (c.sumOf?.length === 1 && SUMMABLE[c.sumOf[0]] === c.attribute && c.sumAtLeast != null) return { label: c.label, value: `at least ${fmtNum(c.sumAtLeast)}`, mustHave: !!c.mustHave, flexible: !!c.flexible };
  if (c.sumOf?.length) return { label: c.label, value: `${c.sumAtLeast != null ? `at least ${fmtNum(c.sumAtLeast)}, ` : ""}counting ${c.sumOf.join(" and ")}`, mustHave: !!c.mustHave, flexible: !!c.flexible };
  // His figure with no counts named for it: kept and said, and said as not counted.
  if (c.attribute.startsWith("feature:") && c.sumAtLeast != null) return { label: c.label, value: `at least ${fmtNum(c.sumAtLeast)}, not counted yet`, mustHave: !!c.mustHave, flexible: !!c.flexible };
  const unit = value ? (UNIT[c.attribute] ?? "") : "";
  const structure = c.structure ? `, ${c.structure}` : "";
  const stretch = c.stretch ? ", can stretch" : "";
  // The figure they would rather have, said beside the one they need (Bug 126).
  const better = c.direction === "lower" ? "or less" : "or more";
  const preferred = c.preferred != null ? `${value ? ", " : ""}${fmt(c.preferred)}${UNIT[c.attribute] ?? ""} ${better} preferred` : "";
  return { label: c.label, value: value || preferred ? `${value}${unit}${structure}${stretch}${preferred}${bandSaid(c)}` : "", mustHave: !!c.mustHave, flexible: !!c.flexible };
}

/**
 * A MUST'S BAND, SAID WITH IT (Stable 1.0 item 2, 10-29: the bands were used but never shown): the give or take and the figures it reaches,
 * worked out here from the need's own figures, ", give or take 10% (2,520 to 3,960 sq ft)" or ", give or take 5% (up to $3.57)". "" for a
 * need with no band. Pure.
 */
export function bandSaid(c: ReadCriterion): string {
  const t = typeof c.tolerance === "number" && c.tolerance > 0 && c.mustHave ? c.tolerance : null;
  if (t == null) return "";
  const pct = `${Math.round(t * 1000) / 10}%`;
  const req = typeof c.required === "number" ? c.required : null;
  if (c.attribute === "sizeSf" && req != null) {
    const sf = (v: number) => Math.round(v).toLocaleString("en-US");
    const lo = c.direction === "higher" ? req : null;
    const hi = c.direction === "higher" ? (typeof c.upTo === "number" ? c.upTo : null) : req;
    const reach = lo != null && hi != null ? `${sf(lo * (1 - t))} to ${sf(hi * (1 + t))} sq ft` : lo != null ? `at least ${sf(lo * (1 - t))} sq ft` : hi != null ? `up to ${sf(hi * (1 + t))} sq ft` : "";
    return reach ? `, give or take ${pct} (${reach})` : "";
  }
  if (c.attribute === "rentPerSf" && req != null && c.direction === "lower") return `, give or take ${pct} (up to $${(Math.round(req * (1 + t) * 100) / 100).toFixed(2)})`;
  return "";
}

/** A tied need's day as exact as it was said: "February 2029" for a month, "Feb 1, 2029" for a day. Pure. */
// rule4-ok: a tied need's day kept with no precision is a day, by its declaration (a need kept before 0215 was a day)
export const tieDaySaid = (t: FieldTie): string => (t.day ? periodSaid(t.day, t.dayPrecision ?? "day") : "");

/** What a need tied to a field asks, in plain words: "at least 10", "within 90 days", "Restaurant", "no"; nothing more for a plain has-it. Pure. */
export function tieSaid(t: FieldTie, label: string): string {
  const n = (v: number) => (v >= 1000 ? v.toLocaleString("en-US") : String(v));
  if (t.test === "at_least") return `at least ${n(t.number ?? 0)}`;
  if (t.test === "at_most") return `at most ${n(t.number ?? 0)}`;
  if (t.test === "within_days") return `within ${n(t.number ?? 0)} days`;
  if (t.test === "lease_through" && t.day) return `a direct lease, or a sublease through at least ${tieDaySaid(t)}`;
  if (t.test === "match") {
    if (t.yes != null) return t.yes ? "" : "no";
    const v = t.number != null ? n(t.number) : t.text ?? "";
    return v.toLowerCase() === label.toLowerCase() ? "" : v;
  }
  return "";
}

/** A purchase price as read back: "at most $3,200,000, can stretch to $3,400,000", "$2,000,000 to $3,200,000". */
function priceRow(c: ReadCriterion): string {
  const $ = (n: unknown) => `$${Math.round(Number(n)).toLocaleString("en-US")}`;
  const cap = typeof c.required === "number" ? c.required : null;
  const band = c.atLeast != null && cap != null ? `${$(c.atLeast)} to ${$(cap)}` : cap != null ? `at most ${$(cap)}` : c.atLeast != null ? `from ${$(c.atLeast)}` : "";
  return `${band}${c.stretchTo != null ? `, can stretch to ${$(c.stretchTo)}` : ""}`;
}

/**
 * A DOLLAR FIGURE AS CLAUDE PASSES IT (the A1 bridge run, 10-06), parse-only: a number, digits with
 * thousands commas and a dollar sign ("3,200,000", "$3200000"), or with k, m or mm after it ("3.2M",
 * "$850k"). Format only; no word decides a meaning. Null when it is none of these. Pure.
 */
export function priceArg(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/\s+/g, "") : ""; // parse-only: money format
  // parse-only: the figure's own format.
  const m = /^\$?(\d+|\d{1,3}(?:,\d{3})+)(\.\d+)?(k|m|mm)?$/.exec(s);
  if (!m) return null;
  const n = Number(`${m[1].replace(/,/g, "")}${m[2] ?? ""}`); // parse-only: money or number format
  const times = m[3] === "k" ? 1_000 : m[3] === "m" || m[3] === "mm" ? 1_000_000 : 1;
  return Number.isFinite(n) ? Math.round(n * times) : null;
}

/**
 * The criteria as structured rows: one place that formats a criterion's value, shared by
 * the text read-back and the requirement CARD, so the two can never drift. `value` is the
 * whole "6,000 to 10,000 sq ft" / "at most $1.75/sq ft, NNN" phrase, already unit-and-
 * structure complete; `label`, `mustHave` and `flexible` ride alongside for the badge.
 */
export function requirementRows(r: ReadRequirement, audience: "owner" | "client" = "owner"): Array<{ label: string; value: string; mustHave: boolean; flexible: boolean }> {
  // The client's copy prints each need's client text where it has one (tracker 21-25 T2).
  return (r.criteria as ReadCriterion[]).map((c) => rowOf(audience === "client" && c.forClient ? { ...c, required: c.forClient } : c));
}

/** The needs whose class is not known yet, as rows (Bug 117): questions for the client, never scored. */
export function askRows(r: ReadRequirement): Array<{ label: string; value: string }> {
  return ((r.asks ?? []) as ReadCriterion[]).map((c) => { const row = rowOf(c); return { label: row.label, value: row.value }; });
}

/**
 * THE NAMED FEATURES A TENANT ASKS FOR, by key: doors, drains, hoods, storage, access. Claude passes one as a need's
 * typed `key` (NEED_KEYS); no pattern reads the name for it (rule 14, 10-17).
 */
export const FEATURE_KEYS = [
  "grade-door", "rollup-door", "outside-storage", "floor-drains", "power", "gas", "hood", "grease", "ada", "outdoor-seating",
  "showers", "ground-floor", "visibility", "signage", "restaurant-infra", "plumbing", "freeway", "loading", "open-floor",
  "high-ceilings", "extended-access", "outdoor-space", "dropoff", "childcare-use", "automotive-use", "showroom", "truck-access",
  "private-offices", "conference", "kitchen", "office-component",
] as const;
