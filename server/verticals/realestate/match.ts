/**
 * WHICH SPACES FIT A CLIENT'S SEARCH, AND WHAT THEY COST SIDE BY SIDE: THE ONE PATH (m-1030 M4 and M5, the owner's order 10-30).
 *
 * What went wrong: "which spaces fit" was answered by the model reading rows and judging them itself. A 925 to 6,725 SF building met a
 * 2,500 to 3,500 SF need by its range whatever its largest contiguous space was, a 13,717 SF space that cannot be divided met it too,
 * an office-only space met a medical office need, and 1,589 SF was called a fit. The model reads his words into typed values and picks
 * this workflow; CODE computes every fact here, from typed columns only, through the judgements the client page and the shortlist
 * already use (clientPage.ts verdictFor, sizeAgainstNeed, rentAgainstCap; requirement.ts kindsCriterion; entities/search.ts
 * readingOfFacts). No second scorer, no word read, no figure filled in.
 *
 *   match(businessId, { searchId, inFiles? })   every listing on file (or in the uploads named by #id) against the search's needs
 *   compare(businessId, { listingIds, searchId? })   each space's monthly cost (spaceCosts.ts) and, with a search, its match verdict
 *
 * EACH NEED, PER LISTING: met, unmet, or unknown (the listing has no typed field that holds it, or holds nothing in it: "plumbing for
 * dental chairs" has no listing field, so it is unknown on every listing, never guessed). EMPTY MEANS UNKNOWN (build-1031 Rule 4): no
 * field fills another, and an unknown is never counted as met. A space that fits only because a must is unknown is a fit only if what is
 * not on file holds: said apart from the fits every must of which is met, each unknown named (MatchRow.unknown).
 *   size        by the largest contiguous space: what it offers runs from its smallest space to its largest contiguous one, and meets
 *               when that overlaps the need's least to most (each given by the search's own size tolerance, when it has one)
 *   rent        its lowest asking rent per SF a month at or under the cap (and its band); a different lease structure (gross, NNN,
 *               full service) is said beside it as a fact, never a reason it fails
 *   location    its town (the file's, or its ZIP's: townSource) one of the towns asked
 *   use         its typed kinds of space hold EVERY kind the search's use is (kindsCriterion: medical office is medical and office)
 *   move-in     free on or before the day
 *   the rest    as verdictFor judges them
 *
 * THE VERDICT, from the musts alone (a preference is listed with its status and never moves a listing between groups):
 *   fit                  no must unmet, and a rent on file when rent is a must; said apart as confirmed (every must met) or as a fit
 *                        only if what is not on file holds (its unknown musts named)
 *   size_fits_no_rent    size met, nothing unmet, and the rent a must with no rent on file
 *   near_miss            exactly one must unmet, and it is one a broker can talk around: a rent over the cap, a late move-in, a
 *                        named need its field says no to, or a size just outside (within NEAR_SIZE of the need's band), or a
 *                        single space that cannot be divided and is over the most
 *   not_fit              a town or a use unmet, a size beyond NEAR_SIZE of the band, or two musts or more unmet
 */
import { APPROX_TOLERANCE, SUMMABLE, USE_KINDS_READ, tieDaySaid, tieSaid, type ReadCriterion } from "./requirement";
import { propertyFrom, rentAgainstCap, sizeAgainstNeed, valueFor, verdictFor, type Verdict } from "./clientPage";
import { optionOfListing, type ListingFields } from "./listingsTable";
import { LEASE_BASIS_OF_READ, type LeaseBasis, type ReadBasis } from "./entities/vocabularies";
import { costLines, costRowOf, cheapestFirst, type CostRow } from "./spaceCosts";
import { labelJudgment } from "../../_core/judgmentLabels";
import { CONFIRMING_SOURCES, CUSTOM_READS, EXTRA_READS, FEATURE_FAMILY, FEATURE_SOURCED, SOURCE_SAID } from "./entities/marketListing";
/** The kept group of spaces whose size fits with only the rent not on file, as he reads it (the owner's T3 line, 10-31). */
const RENT_NOT_ON_FILE = "rent not on file, check with the broker";
/** A space as a reply names it: its address and suite. */
const placeOf = (r: { address: string; space: string | null }) => `${r.address}${r.space ? `, ${spaceSaid(r.space)}` : ""}`;
import { leaseThroughOf, readingOfSearch, searchById, spaceSaid, tiedValueOf, typedOf, withListingFields } from "./scoreWork";
import { daysFromNow } from "./moveIn";
import { zoneOf } from "./zone";
import type { ListCard } from "../../../shared/cards";

/**
 * HOW FAR OUTSIDE THE SIZE NEED IS "JUST OUTSIDE" (a near miss, not a misfit): the same give an "about" size takes when no band is
 * said (requirement.ts APPROX_TOLERANCE, 10%), measured past the need's own band. 2,274 SF against a 2,500 SF least is 9% under: a
 * near miss; 1,734 SF is 31% under: too small. It never makes a listing fit; it only says which misfits are worth a call.
 */
export const NEAR_SIZE = APPROX_TOLERANCE;

// "unverified" is Rule 4's unknown (build-1031): the word the matching key reads (scripts/keys/match.key.ts), kept until the desk rules on it.
type NeedStatus = "met" | "unmet" | "unverified";
type MatchVerdict = "fit" | "not_on_file" | "size_fits_no_rent" | "near_miss" | "not_fit";
type MatchRequirement = { need: string; must: boolean; status: NeedStatus; reason: string };
export type MatchRow = {
  listingId: number; address: string; space: string | null; town: string | null;
  verdict: MatchVerdict; requirements: MatchRequirement[];
  /** Why it is not a fit, in plain words and figures; for a fit, what is still to confirm (or null). */
  reason: string | null;
  /** The line a broker reads, figures first. */
  line: string;
  /** The musts not on file for it (build-1031 Rule 4). */
  unknown: string[];
  /** Of those, the core requirements (size, rent, town, use): it ranks below the fits, in a part named by them (rule 2). */
  notOnFile: string[];
  /** Of those, the must-have features (plumbing, a door): to check with the broker; they never move it (rule 2). */
  checkWithBroker: string[];
  /** The musts it misses. */
  missed: string[];
  /** A feature of it on file whose source confirms it: the broker's word or a tour (0213). */
  confirmed?: true;
  /** A near miss's gap, figures first ("$0.50 over", "356 SF under"), and its share of the need, for closest first (the owner's ruling 11-02). */
  gap?: { said: string; share: number };
  /** The card's short verdict, figures first ("Fit · $2.94 to $3.36/SF/mo NNN · 2,085 SF contiguous", "Near miss · $0.50 over"). */
  short: string;
};
type MatchResult = {
  searchId: number; searchLabel: string; needs: string[]; listingsRead: number;
  /** The search's rent need, by its label, when it has one (the size-fits group is the one with only that not on file). */
  rentNeed?: string;
  fit: MatchRow[];
  /** No must missed, but a core requirement (size, use, town) not on file: never a fit (the owner's FIX2 rule 1), its own group by what is not on file. */
  notOnFile: MatchRow[];
  sizeFitsNoRent: MatchRow[]; nearMiss: MatchRow[]; notFit: MatchRow[];
  lines: string[];
};
type MatchInput = { searchId: number; inFiles?: number[] };
type CompareInput = { listingIds: number[]; searchId?: number };
type CompareResult = {
  costs: CostRow[];
  /** The cheapest among the spaces whose monthly total holds every cost on file, a space that is not a fit of the search left out; null when none. */
  cheapest: number | null;
  /** The ids asked for that are not among his listings on file. */
  unknown: number[];
  /** With a search: each listing's match verdict, in the order asked. */
  verdicts: MatchRow[] | null;
  lines: string[];
};

export type Listing = { id: number; fileName: string; fields: ListingFields };
/** The values a tied need reads that are not typed columns (custom:<key>, extra:<key>), by listing #id. */
type TiedAttributes = Map<number, Record<string, number | string | null>>;

const sf = (n: number) => `${Math.round(n).toLocaleString("en-US")} SF`;
const money = (n: number) => `$${n.toFixed(2)}`;
const rentSaid = (lo: number | null | undefined, hi: number | null | undefined) =>
  lo == null ? null : hi != null && hi !== lo ? `${money(lo)} to ${money(hi)}/SF/mo` : `${money(lo)}/SF/mo`;
const BASIS_SAID: Record<LeaseBasis, string> = { nnn: "NNN", gross: "gross", modified_gross: "modified gross", full_service: "full service", industrial_gross: "industrial gross", single_net: "single net", double_net: "double net", plus_utilities: "plus utilities", plus_electric: "plus electric" };
/** A listing's typed lease basis as the one list keeps it, or null when it is none of the list's. Pure. */
const basisOf = (v: unknown): LeaseBasis | null => (typeof v === "string" && Object.prototype.hasOwnProperty.call(LEASE_BASIS_OF_READ, v) ? LEASE_BASIS_OF_READ[v as ReadBasis] : null);
const dayOf = (v: unknown): string | null => (v == null ? null : String(v instanceof Date ? v.toISOString() : v).slice(0, 10));
const monthSaid = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const daySaid = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const either = (xs: readonly string[], join = "or") => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${join} ${xs[xs.length - 1]}`);
const status = (v: Verdict): NeedStatus => (v === "meets" ? "met" : v === "misses" ? "unmet" : "unverified");

/** One need of one listing: its status and its reason in figures. `kind` says how an unmet one weighs on the verdict. Pure. */
type Judged = MatchRequirement & { attribute: string; kind: "size_under" | "size_over_whole" | "size_over" | "size_far" | "hard" | "soft" | null;
  /** An unmet rent, size or move-in's gap: said figures first, and its share of the need (the owner's near-miss ruling, 11-02). */
  gap?: { said: string; share: number };
  /** A feature with no typed value to judge but its words on file, said with their source (0213): its state says them, not "check with the broker". */
  onFile?: true };

/**
 * A FEATURE'S VALUES ON FILE WITH WHERE EACH COMES FROM (0213, the owner's FIX2): each fact of the feature (marketListing.ts FEATURE_FAMILY)
 * the listing holds, its value and its source (report, confirmed by the broker, ...) and who relayed it; a value with no source on file
 * says so. Pure.
 */
function onFileOf(f: ListingFields, attrs: readonly string[]): string[] {
  const g = f as unknown as Record<string, unknown>;
  const facts = Array.from(new Set(attrs.flatMap((a) => FEATURE_FAMILY[a] ?? [])));
  return facts.filter((k) => g[k] != null && g[k] !== "").map((k) => {
    const src = g[`${k}Source`] as keyof typeof SOURCE_SAID | null | undefined, via = g[`${k}Via`];
    return `${typeof g[k] === "number" ? g[k] : `"${String(g[k])}"`} (${src ? `${SOURCE_SAID[src]}${via ? `, relayed by contact #${via}` : ""}` : "where it comes from not on file"})`;
  });
}

function judge(c: ReadCriterion, l: Listing, needBasis: LeaseBasis | null, today: Date, tied?: Record<string, number | string | null>): Judged {
  const f = l.fields;
  const must = !!c.mustHave;
  const base = { need: c.label, must, attribute: c.attribute };
  if (c.attribute === "sizeSf") {
    const s = sizeAgainstNeed(c, { sfMin: f.sfMin, sfMax: f.sfMax, maxContigSf: f.maxContigSf });
    const single = s.low != null && s.high != null && s.low === s.high;
    // What is stated only (build-1031 Rule 4): its largest contiguous space and its smallest, each "not on file" when it is not.
    const highSaid = s.high == null ? "largest contiguous not on file" : single ? sf(s.high) : `${sf(s.high)}${f.maxContigSf != null ? " contiguous" : ""}`;
    const offered = s.low == null && s.high == null ? null : single ? sf(s.high!) : `${highSaid}${s.low != null ? `, from ${sf(s.low)}` : ""}`;
    if (s.verdict == null) return { ...base, status: "unverified", reason: s.least == null && s.most == null ? (offered ? "no size figure asked" : "no size on file") : offered ? `${offered}, not judged: ${s.high == null ? "its largest contiguous space is not on file" : "its smallest space is not on file"}` : "no size on file", kind: null };
    if (s.verdict === "meets") return { ...base, status: "met", reason: offered!, kind: null };
    if (s.least != null && s.high != null && s.high < s.least) {
      const under = Math.round((1 - s.high / s.least) * 100);
      const gap = { said: `${sf(s.least - s.high)} under`, share: (s.least - s.high) / s.least };
      return { ...base, status: "unmet", reason: `${gap.said}: ${single ? sf(s.high) : `${sf(s.high)} largest contiguous`}, ${under}% under the ${sf(s.least)} least`, kind: "size_under", gap };
    }
    const most = s.most!, low = s.low!;
    const over = { said: `${sf(low - most)} over`, share: (low - most) / most };
    if (single && f.divisible === false) return { ...base, status: "unmet", reason: `${over.said}: ${sf(low)} single, not divisible, over the ${sf(most)} most`, kind: "size_over_whole", gap: over };
    return { ...base, status: "unmet", reason: `${over.said}: ${single ? sf(low) : `smallest space ${sf(low)}`}, over the ${sf(most)} most`, kind: "size_over", gap: over };
  }
  if (c.attribute === "rentPerSf") {
    const r = rentAgainstCap(c, f.rentMonthMin, f.rentMonthMax);
    const asked = rentSaid(f.rentMonthMin, f.rentMonthMax);
    const basis = basisOf(f.leaseBasis);
    const how = basis ? BASIS_SAID[basis] : typeof f.leaseBasis === "string" && f.leaseBasis.trim() ? f.leaseBasis.trim() : "lease basis not on file";
    // A STRUCTURE DIFFERENCE IS A NAMED FACT, NEVER A REJECTION (as the scorer has always held: shortlistAgainstRequirement).
    const differs = needBasis && basis && basis !== needBasis ? `, quoted ${BASIS_SAID[basis]} against ${BASIS_SAID[needBasis]} asked` : needBasis && basis === needBasis ? `, ${BASIS_SAID[needBasis]} as asked` : "";
    if (r.verdict == null) return { ...base, status: "unverified", reason: asked ? `${asked}, no cap to judge it by` : "no rent on file", kind: null };
    const capSaid = `${money(r.top!)}/SF/mo${r.top !== r.cap ? ` (${money(r.cap!)} and its band)` : ""}`;
    if (r.verdict === "meets") return { ...base, status: "met", reason: `${asked} ${how}, within ${capSaid}${differs}`, kind: null };
    // Its gap: its lowest asking rent over the cap's top, a share of the cap (the owner's near-miss ruling, 11-02).
    const gap = { said: `${money(Number(f.rentMonthMin) - r.top!)} over`, share: (Number(f.rentMonthMin) - r.top!) / r.top! };
    return { ...base, status: "unmet", reason: `${gap.said}: ${asked} ${how}, over budget, the most is ${capSaid}${differs}`, kind: "soft", gap };
  }
  // The rest as the client page and the shortlist judge them (verdictFor), on the listing as the comparison engine reads it.
  const option = optionOfListing({ id: String(l.id), fileName: l.fileName, fields: f });
  if (tied) option.attributes = { ...option.attributes, ...tied };
  const p = propertyFrom(option, { town: f.town ?? null, zip: f.zip ?? null });
  // A NEED TIED TO A FIELD OF HIS LISTINGS (FieldTie), resolved by the ranking's one resolver (scoreWork.ts tiedValueOf): met when it
  // gives the need's own label (or, for a figure or a count of days, meets the bar its own direction sets), not stated when it gives
  // none, else missed with the value it gives (0211: a sublease ending before the day).
  if (c.tie) {
    const got = tiedValueOf(c as ReadCriterion & { tie: NonNullable<ReadCriterion["tie"]> }, option.attributes, today);
    const wanted = tieSaid(c.tie, c.label);
    // A sublease's end is kept as the first day of the month the file names (marketListing.ts subleaseEndsOn): said as that month.
    const endSaid = () => monthSaid(dayOf(f.subleaseEndsOn)!);
    // FIX3 (F3): a sublease ending inside the need's period (or in the month of a need said as a day): its day is not on file, said with
    // its end, to check with the broker.
    if (got == null && c.tie.test === "lease_through" && leaseThroughOf(c.tie, f.leaseKind, f.subleaseEndsOn).state === "within")
      return { ...base, status: "unverified", kind: "soft", onFile: true, reason: `sublease through ${endSaid()}, its day not on file against ${tieDaySaid(c.tie)}: check with the broker` };
    if (got == null) return { ...base, status: "unverified", kind: "soft", reason: `${c.label} not on file` };
    // at_least, at_most and within_days give a figure or a count of days (tiedValueOf): met against the bar in its direction, as the
    // ranking judges it (clientPage.ts verdictFor); the figure itself is met.
    if (typeof got === "number") {
      const bar = typeof c.required === "number" ? c.required : typeof c.tie.number === "number" ? c.tie.number : null;
      const met = bar != null && (c.direction === "higher" ? got >= bar : c.direction === "lower" ? got <= bar : false);
      if (bar != null && (c.direction === "higher" || c.direction === "lower"))
        return { ...base, status: met ? "met" : "unmet", kind: "soft", reason: `${String(got)}${wanted ? `, ${met ? "" : "not "}${wanted}` : ""}` };
    }
    if (got === c.label) return { ...base, status: "met", kind: "soft", reason: c.tie.test === "lease_through" ? (f.leaseKind === "direct" ? "a direct lease" : `sublease through ${endSaid()}`) : wanted || c.label };
    const through = c.tie.test === "lease_through" && f.subleaseEndsOn != null ? `sublease through ${endSaid()}, before ${tieDaySaid(c.tie)}` : null;
    return { ...base, status: "unmet", kind: "soft", reason: through ?? `${String(got)}${wanted ? `, not ${wanted}` : ""}` };
  }
  const v = verdictFor(c, p, option.attributes);
  const st = status(v);
  if (c.attribute === "location") {
    const towns = c.cities ?? [];
    return { ...base, status: st, kind: "hard", reason: st === "met" ? `${f.town}` : st === "unmet" ? `${f.town}, not ${either(towns)}` : f.town ? `${f.town}, not judged against the area asked` : "no town on file" };
  }
  if (c.attribute === USE_KINDS_READ) {
    const want = c.allOf ?? c.anyOf ?? [];
    const have = (f.spaceUseKinds ?? []).map(String);
    const word = typeof f.spaceUse === "string" && f.spaceUse.trim() ? f.spaceUse.trim() : null;
    return { ...base, status: st, kind: "hard", reason: st === "met" ? `${either(have, "and")}` : st === "unmet" ? `${either(have, "and")}, not ${either(want, c.allOf ? "and" : "or")}` : `kinds of space not on file${word ? ` (the file says "${word}")` : ""}` };
  }
  if (c.attribute === "availableBy") {
    const free = dayOf(f.availableBy);
    // A late move-in's gap: the days from the day asked to the day it is free, a share of a year (the owner's near-miss ruling, 11-02).
    const days = st === "unmet" ? Math.round((Date.parse(`${free}T12:00:00Z`) - Date.parse(`${c.by}T12:00:00Z`)) / 86_400_000) : 0;
    const late = st === "unmet" ? { said: `${days} days late`, share: days / 365 } : undefined;
    return { ...base, status: st, kind: "soft", reason: st === "met" ? `free ${daySaid(free!)}` : st === "unmet" ? `${late!.said}: free ${daySaid(free!)}, after ${daySaid(c.by!)}` : "no available date on file", ...(late ? { gap: late } : {}) };
  }
  // A NEED COUNTED FROM HIS LISTINGS' STORED COUNTS (requirement.ts SUMMABLE; the owner's FIX2 rule 1: a feature on file is named): the
  // sum of the counts each listing states, against the least asked; none stated is not on file, never none.
  if (c.sumOf?.length) {
    const counts = c.sumOf.map((n) => ({ n, v: option.attributes[SUMMABLE[n] ?? ""] })).filter((x) => typeof x.v === "number") as Array<{ n: string; v: number }>;
    const onFile = onFileOf(f, c.sumOf.map((n) => SUMMABLE[n] ?? ""));
    if (!counts.length) return onFile.length ? { ...base, status: "unverified", kind: "soft", reason: `no count on file; on file: ${onFile.join("; ")}`, onFile: true } : { ...base, status: "unverified", kind: "soft", reason: `${c.label} not on file` };
    const sum = counts.reduce((t, x) => t + x.v, 0);
    const said = `${counts.map((x) => `${x.v} ${x.n}`).join(" and ")}${onFile.length ? `; on file: ${onFile.join("; ")}` : ""}`;
    const least = c.sumAtLeast ?? 1;
    return sum >= least ? { ...base, status: "met", kind: "soft", reason: said } : { ...base, status: "unmet", kind: "soft", reason: `${said}, under the ${least} asked` };
  }
  const said = valueFor(c, p, option.attributes, "month");
  return { ...base, status: st, kind: "soft", reason: st === "met" ? (said ?? `${c.label}: yes`) : st === "unmet" ? `${said ? `${said}, ` : ""}${c.label}: not as asked` : `${c.label} not on file` };
}

/** The listing's verdict from its judged needs (the musts alone), with its reason. Pure. */
function verdictOf(judged: Judged[]): { verdict: MatchVerdict; reason: string | null } {
  const musts = judged.filter((j) => j.must);
  const unmet = musts.filter((j) => j.status === "unmet");
  const unknownMusts = musts.filter((j) => j.status === "unverified");
  const rent = musts.find((j) => j.attribute === "rentPerSf");
  const size = musts.find((j) => j.attribute === "sizeSf");
  const noRent = rent?.status === "unverified";
  const toConfirm = (xs: Judged[]) => (xs.length ? xs.map((j) => (j.attribute === "rentPerSf" ? "no rent on file" : j.reason)).join("; ") : null);
  if (!unmet.length) {
    if (noRent && size?.status === "met") return { verdict: "size_fits_no_rent", reason: toConfirm(unknownMusts) };
    // A CORE REQUIREMENT NOT ON FILE IS NEVER A FIT (the owner's FIX2 rule 1): its own group; a must-have feature not on file is to check
    // with the broker and leaves it a fit.
    if (unknownMusts.some(isCore)) return { verdict: "not_on_file", reason: toConfirm(unknownMusts) };
    return { verdict: "fit", reason: toConfirm(unknownMusts) };
  }
  // A NEAR MISS (the owner's ruling 11-02, reading B): exactly one must missed, and it is the rent, the size or the move-in; a town or a use
  // missed is not a fit; every other core requirement on file and met (a must-have feature not on file is to check with the broker and
  // keeps it a near miss, as it keeps a fit a fit). No size band: a space too small by any margin is a near miss, its gap said.
  if (unmet.length === 1 && NEAR_MISS_NEEDS.has(unmet[0].attribute) && !unknownMusts.some(isCore)) return { verdict: "near_miss", reason: unmet[0].reason };
  const hard = unmet.find((j) => j.kind === "hard");
  return { verdict: "not_fit", reason: [...(hard ? [hard] : []), ...unmet.filter((j) => j !== hard), ...unknownMusts.filter(isCore)].map((j) => (unmet.indexOf(j) < 0 ? `${j.need} not on file` : j.reason)).join("; ") };
}

/** The needs a near miss may miss (the owner's ruling 11-02, reading B): the rent, the size, the move-in. A town or a use missed is not a fit. */
const NEAR_MISS_NEEDS = new Set<string>(["rentPerSf", "sizeSf", "availableBy"]);

/** Each need of one listing judged. Pure. */
function judgeOne(criteria: ReadCriterion[], needBasis: LeaseBasis | null, l: Listing, usesUntyped: string[], today: Date, tied?: Record<string, number | string | null>): Judged[] {
  const judged = criteria.map((c) => judge(c, l, needBasis, today, tied));
  // A USE SAID WITH NO KINDS OF SPACE TYPED ON THE SEARCH: the need is there, and nothing typed can judge it, so it is unknown on
  // every listing (never guessed from the words on either side).
  if (usesUntyped.length) {
    const word = typeof l.fields.spaceUse === "string" && l.fields.spaceUse.trim() ? `; the file says "${l.fields.spaceUse.trim()}"` : "";
    judged.push({ need: "use", must: true, attribute: USE_KINDS_READ, status: "unverified", kind: "hard", reason: `use (${either(usesUntyped)}) not judged, its kinds of space not on the search${word}` });
  }
  return judged;
}

/**
 * WHICH UNKNOWNS RANK A LISTING DOWN (the owner's fix rule 2, 10-30): an unknown on a core requirement (its size, rent, town, or the kinds
 * of space its use is) puts it in its own group below the fits, named by what is not on file ("use not on file"); an unknown on a must-have
 * feature (plumbing, a door, a move-in day) never moves it: it is a fit to check with the broker. Pure.
 */
const CORE = new Set<string>(["sizeSf", "rentPerSf", "location", USE_KINDS_READ]);
const isCore = (j: Judged) => CORE.has(j.attribute);

/** One listing against the search's needs, its judged needs given. Pure. */
function matchOne(judged: Judged[], l: Listing): MatchRow {
  const { verdict, reason } = verdictOf(judged);
  const f = l.fields;
  const name = `${f.address}${f.space ? `, ${spaceSaid(String(f.space))}` : ""}`;
  const unknownMusts = judged.filter((j) => j.must && j.status === "unverified");
  const broker = unknownMusts.filter((j) => !isCore(j)).map((j) => j.need);
  // THE LINE: EVERY REQUIREMENT WITH ITS STATE (the owner's FIX2 rule 2), in the search's order, each with match's reason in figures: met,
  // missed, not on file (a core requirement), or to check with the broker (a must-have feature).
  const stateOf = (j: Judged) => j.status === "met" ? `${j.need} met: ${j.reason}`
    : j.status === "unmet" ? `${j.need} missed: ${j.reason}`
    : isCore(j) || !j.must ? `${j.need} not on file${j.reason && j.reason !== `${j.need} not on file` ? ` (${j.reason})` : ""}`
    : j.onFile ? `${j.need}: ${j.reason}` : `${j.need}: check with the broker`;
  // Its #id beside its name, so the spaces Claude names from these groups can be kept by their #ids (op shortlist); never his to read.
  const line = `${name}${f.town ? ` (${f.town})` : ""} (#${l.id}): ${judged.map(stateOf).join("; ")}`;
  const missed = judged.filter((j) => j.must && j.status === "unmet");
  const gap = verdict === "near_miss" ? missed[0]?.gap : undefined;
  return {
    listingId: l.id, address: String(f.address ?? ""), space: f.space ? String(f.space) : null, town: f.town ?? null,
    ...(gap ? { gap } : {}), short: shortOf(verdict, f, gap, missed, unknownMusts.filter(isCore)),
    verdict, reason, line, unknown: unknownMusts.map((j) => j.need),
    notOnFile: unknownMusts.filter(isCore).map((j) => j.need), checkWithBroker: broker,
    missed: judged.filter((j) => j.must && j.status === "unmet").map((j) => j.need),
    ...(FEATURE_SOURCED.some((k) => CONFIRMING_SOURCES.indexOf(String((f as unknown as Record<string, unknown>)[`${k}Source`] ?? "")) >= 0) ? { confirmed: true as const } : {}),
    requirements: judged.map(({ need, must, status: s, reason: r }) => ({ need, must, status: s, reason: r })),
  };
}

/**
 * THE CARD'S SHORT VERDICT, FIGURES FIRST (the plan 11-02, step 9: "each row a short verdict, not a run-on of every need"): a fit's rent and
 * size; a size fit's size with its rent not on file; a near miss's gap; what a space misses or has not on file. From typed fields. Pure.
 */
function shortOf(verdict: MatchVerdict, f: ListingFields, gap: { said: string } | undefined, missed: Judged[], notOnFile: Judged[]): string {
  const basis = basisOf(f.leaseBasis);
  const how = basis ? BASIS_SAID[basis] : typeof f.leaseBasis === "string" && f.leaseBasis.trim() ? f.leaseBasis.trim() : "";
  const rent = rentSaid(f.rentMonthMin, f.rentMonthMax);
  const single = f.sfMin != null && f.sfMax != null && f.sfMin === f.sfMax;
  const size = f.maxContigSf != null ? `${sf(f.maxContigSf)} contiguous` : single ? sf(f.sfMax!) : f.sfMax != null ? `up to ${sf(f.sfMax)}` : null;
  const parts = (head: string, ...xs: Array<string | null>) => [head, ...xs.filter((x): x is string => !!x)].join(" · ");
  if (verdict === "fit") return parts("Fit", rent ? `${rent}${how ? ` ${how}` : ""}` : null, size);
  if (verdict === "size_fits_no_rent") return parts("Rent not on file", size);
  if (verdict === "near_miss") return parts("Near miss", gap?.said ?? null);
  if (verdict === "not_on_file") return parts("Not on file", either(notOnFile.map((j) => j.need), "and"));
  return parts("Not a fit", missed.length ? `misses ${either(missed.map((j) => j.need), "and")}` : null, notOnFile.length ? `${either(notOnFile.map((j) => j.need), "and")} not on file` : null);
}

/** Rows parted by what core requirement is not on file (none first), each part named; `leave` a need not counted (a size fit's rent). Pure. */
function byNotOnFile(rows: MatchRow[], leave: string | undefined): Array<{ notOnFile: string[]; rows: MatchRow[] }> {
  const parts = new Map<string, { notOnFile: string[]; rows: MatchRow[] }>();
  for (const r of rows) {
    const k = r.notOnFile.filter((n) => n !== leave);
    const key = k.join(" and ");
    (parts.get(key) ?? parts.set(key, { notOnFile: k, rows: [] }).get(key)!).rows.push(r);
  }
  return Array.from(parts.values()).sort((a, b) => a.notOnFile.length - b.notOnFile.length);
}

/**
 * The listings against a search's reading, grouped. Pure; `tied` is the fields a tied need reads, by listing #id, and `today` is
 * today on the business's own calendar as a UTC midnight (moveIn.ts daysFromNow), which a "within days" need counts from; without
 * it the UTC day is used. matchListingsWithFields loads both.
 */
export function matchListings(search: { id: number; label: string; typed?: import("./entities").RequirementFacts }, listings: Listing[], tied?: TiedAttributes, today?: Date): MatchResult {
  const reading = readingOfSearch(search);
  const criteria = reading.criteria as ReadCriterion[];
  const needBasis = typedOf(search).rent?.basis ?? null;
  const typedUse = criteria.some((c) => c.attribute === USE_KINDS_READ);
  const usesUntyped = typedUse ? [] : (reading.uses ?? []);
  const day = today ?? new Date(new Date().toISOString().slice(0, 10));
  const rows = listings.map((l) => matchOne(judgeOne(criteria, needBasis, l, usesUntyped, day, tied?.get(l.id)), l));
  const rentLow = (r: MatchRow) => listings.find((l) => l.id === r.listingId)?.fields.rentMonthMin ?? Infinity;
  const fit = rows.filter((r) => r.verdict === "fit").sort((a, b) => rentLow(a) - rentLow(b) || a.listingId - b.listingId);
  const notOnFile = rows.filter((r) => r.verdict === "not_on_file").sort((a, b) => rentLow(a) - rentLow(b) || a.listingId - b.listingId);
  // THE RENT-NOT-ON-FILE GROUP, LARGEST FIRST (the desk's ruling 10-31): by its largest space on file; one with no size on file last.
  // Set here, so the order shown and the order kept are one.
  const sizeHigh = (r: MatchRow) => listings.find((l) => l.id === r.listingId)?.fields.sfMax ?? -Infinity;
  const sizeFitsNoRent = rows.filter((r) => r.verdict === "size_fits_no_rent").sort((a, b) => sizeHigh(b) - sizeHigh(a) || a.listingId - b.listingId);
  // NEAR MISSES CLOSEST FIRST (the owner's ruling 11-02): by the gap's share of the need, then by #id.
  const nearMiss = rows.filter((r) => r.verdict === "near_miss").sort((a, b) => (a.gap?.share ?? Infinity) - (b.gap?.share ?? Infinity) || a.listingId - b.listingId);
  const notFit = rows.filter((r) => r.verdict === "not_fit").sort((a, b) => a.listingId - b.listingId);
  const needs = [...criteria.map((c) => `${c.label}${c.mustHave ? " (must)" : ""}`), ...(usesUntyped.length ? ["use (must, its kinds of space not on the search)"] : [])];
  const rentNeed = criteria.find((c) => c.attribute === "rentPerSf")?.label;
  const named = (head: string, notOnFile: string[], n: number) => `${head}${notOnFile.length ? `, ${notOnFile.join(" and ")} not on file` : ""} (${n}):`;
  // THE NOT-FITS AS COUNTS (the owner's fix rule 9, 10-30, and the desk's yes): by the musts each one misses, with their #ids; each one's
  // figures by compare, and every one on the card under the reply. 1,360 lines were 374,168 characters sent in each later round.
  const missedBy = new Map<string, number[]>();
  for (const r of notFit) { const k = either(r.missed, "and") || "a must"; (missedBy.get(k) ?? missedBy.set(k, []).get(k)!).push(r.listingId); }
  const lines = [
    `${search.label}: ${listings.length} listings read against ${needs.join(", ")}.`,
    // RANKED (rule 2): the fits, then each part with a core requirement not on file, below them; a must-have feature not on file is said on
    // its line as one to check with the broker.
    `Fit (${fit.length})${fit.length ? "" : ": no listing has every core requirement on file and met"}:`, ...fit.map((r) => `- ${r.line}`),
    ...byNotOnFile(notOnFile, undefined).flatMap((g) => [`${g.notOnFile.join(" and ")} not on file (${g.rows.length}):`, ...g.rows.map((r) => `- ${r.line}`)]),
    ...byNotOnFile(sizeFitsNoRent, rentNeed).flatMap((g) => [named("Size fits, no rent on file", g.notOnFile, g.rows.length), ...g.rows.map((r) => `- ${r.line}`)]),
    // A NEAR MISS IS ALWAYS LISTED WITH ITS GAP, CLOSEST FIRST (rule 2; the owner's ruling 11-02), each to be named in the reply.
    ...(nearMiss.length ? [`Near miss (${nearMiss.length}), closest first, each with its gap; name every one in your answer:`, ...nearMiss.map((r) => `- ${r.gap?.said ?? ""}: ${r.line}`)] : []),
    `Not a fit (${notFit.length}), by the musts each misses; each one's figures by compare with its #id:`,
    ...Array.from(missedBy.entries()).sort((a, b) => b[1].length - a[1].length).map(([k, ids]) => `- ${k} (${ids.length}): ${ids.map((i) => `#${i}`).join(", ")}`),
  ];
  return { searchId: search.id, searchLabel: search.label, needs, ...(rentNeed ? { rentNeed } : {}), listingsRead: listings.length, fit, notOnFile, sizeFitsNoRent, nearMiss, notFit, lines };
}

const VERDICT_SAID_CARD: Record<MatchVerdict, string> = { fit: "Fit", not_on_file: "Not on file", size_fits_no_rent: "Size fits, no rent on file", near_miss: "Near miss", not_fit: "Not a fit" };
/**
 * EVERY LISTING JUDGED, ON THE CARD UNDER THE REPLY (rule 9): the model is sent the groups and the not-fits as counts; the owner sees every
 * row, its verdict and why, in the order of the groups, and can sort and download them. Pure.
 */
export function matchCardOf(result: MatchResult, day: string): ListCard {
  // THE CARD COUNTS FITS AND LISTS FITS, RENT NOT ON FILE, NEAR MISSES, THE REST (the plan 11-02, step 9; the owner: "Title = number of fits; rows in
  // fit / rent not on file / near miss / rest order; each row a short verdict").
  const results = [...result.fit, ...result.sizeFitsNoRent, ...result.nearMiss, ...result.notOnFile];
  const order = [...results, ...result.notFit];
  const said = (r: MatchRow) => `${VERDICT_SAID_CARD[r.verdict]}${r.notOnFile.length ? `, ${r.notOnFile.join(" and ")} not on file` : ""}`;
  const name = (r: MatchRow) => `${r.address}${r.space ? `, ${spaceSaid(r.space)}` : ""}`;
  const why = (r: MatchRow) => r.line.slice(r.line.indexOf(": ") + 2);
  return {
    kind: "list", title: `${result.searchLabel}: ${result.fit.length} fit`, noun: { one: "space", many: "spaces" },
    // THE CARD'S ROWS AND ITS "AND N MORE" ARE THIS SEARCH'S RESULTS (R1 round 2 item 4): the fits, size fits, near misses and those with a
    // core requirement not on file; the not-fits of the whole market are in the table only, to sort and download.
    rows: results.map((r) => ({ name: name(r), meta: r.short, id: r.listingId })), total: results.length,
    table: {
      name: "space", columns: [{ label: "verdict", figure: false }, { label: "why", figure: false }],
      rows: order.map((r) => ({ id: r.listingId, name: name(r), cells: [{ text: said(r), sort: said(r) }, { text: why(r), sort: why(r) }],
        whole: r.requirements.map((q) => ({ label: `${q.need}${q.must ? " (must)" : ""}`, value: q.status === "met" ? q.reason : q.status === "unmet" ? `missed: ${q.reason}` : `not on file: ${q.reason}` })),
        notStated: r.unknown })),
      file: `${result.searchLabel} matched ${day}`,
    },
  };
}

/** A search by its #id (open or archived), or null when it is not on file. */
const searchOf = (businessId: number, searchId: number) => searchById(businessId, searchId);

/**
 * THE FIELDS A TIED NEED READS THAT ARE NOT TYPED COLUMNS (custom:<key>, extra:<key>), from the stored listings by #id: the user's
 * own fields and the other facts kept in extras, put on each listing's attributes by scoreWork.ts withListingFields. Throws when
 * they cannot be read (a tied need is never judged on values that were not read).
 */
async function tiedAttributes(businessId: number, search: { id: number; label: string; typed?: import("./entities").RequirementFacts }, listings: Listing[]): Promise<TiedAttributes> {
  const out: TiedAttributes = new Map();
  const criteria = (readingOfSearch(search).criteria as ReadCriterion[]).filter((c) => c.tie);
  if (!criteria.length || !listings.length) return out;
  const options = listings.map((l) => optionOfListing({ id: String(l.id), fileName: l.fileName, fields: l.fields }));
  await withListingFields(businessId, options, criteria);
  for (const o of options) {
    const attrs: Record<string, number | string | null> = {};
    for (const [k, v] of Object.entries(o.attributes)) if (k.startsWith(CUSTOM_READS) || k.startsWith(EXTRA_READS)) attrs[k] = v;
    if (Object.keys(attrs).length) out.set(Number(o.listingId), attrs);
  }
  return out;
}

/**
 * The listings judged against a search's reading, with the fields a tied need reads loaded from the stored listings: the one path
 * every caller takes (matchFor, judgedOf, verdictsNow, compare and surveyWork.ts). matchListings stays pure over what it is given.
 */
export async function matchListingsWithFields(businessId: number, search: { id: number; label: string; typed?: import("./entities").RequirementFacts }, listings: Listing[]): Promise<MatchResult> {
  const tied = await tiedAttributes(businessId, search, listings);
  // A within_days need counts from today on the business's own calendar, as the ranking does (resolveOptions): only then is its zone read.
  const needsDay = (readingOfSearch(search).criteria as ReadCriterion[]).some((c) => c.tie?.test === "within_days");
  const today = needsDay ? daysFromNow(0, "day", new Date(), await zoneOf(businessId)) : undefined;
  return matchListings(search, listings, tied, today);
}

/**
 * EVERY LISTING JUDGED CARRIES ITS OWN VERDICT AS A LABEL (the owner's PLAN 11-02 step 5: "a claim is checked against that listing's own
 * label"): fit (every core requirement on file and met), meets_all (a fit with nothing unknown), near_miss, and, for every other listing
 * judged, not_on_file (a core requirement not on file) or not_fit. So a reply calling 1704 Miravale Ave a fit is checked against that
 * space's own not_fit, not against the fit label of another. Used by match, the shortlist and compare alike.
 */
function labelVerdicts(rows: MatchRow[]): void {
  const of = (f: (v: MatchRow) => boolean) => rows.filter(f);
  const fit = (v: MatchRow) => v.verdict === "fit" && !v.notOnFile.length;
  for (const [label, group] of [
    ["fit", of(fit)], ["meets_all", of((v) => v.verdict === "fit" && !v.unknown.length)], ["near_miss", of((v) => v.verdict === "near_miss")],
    ["not_on_file", of((v) => (v.verdict === "fit" && !fit(v)) || v.verdict === "not_on_file" || v.verdict === "size_fits_no_rent")],
    ["not_fit", of((v) => v.verdict === "not_fit")],
  ] as const) if (group.length) labelJudgment(label, "market_listing", group.map((v) => v.listingId), group.map(placeOf), group.map((v) => v.gap?.said ?? ""));
}

/**
 * THE SHORTLIST IS MATCHING'S FITS GROUP, THEN ITS "RENT NOT ON FILE" GROUP (the owner's FIX2 rule 1 and his T3 line, 10-31): every space
 * with each core requirement on file and met, then every space whose size fits with only its rent not on file (to check with the broker),
 * in the order shown. Any other core requirement not on file is its own group, never kept; a must-have feature not on file is said as one
 * to check with the broker. The judgments are labeled here (the owner's general rule, 10-31). Kept by match and by the shortlist op alike.
 */
/** The spaces the shortlist keeps, two groups: the fits with nothing not on file, and the size fits with only the rent not on file. Pure. */
export function shortlistOf(out: MatchResult): { fits: MatchRow[]; rentOnly: MatchRow[] } {
  return { fits: out.fit.filter((r) => !r.notOnFile.length), rentOnly: out.sizeFitsNoRent.filter((r) => r.notOnFile.length <= 1) };
}

/**
 * THE GROUPS' COUNTS IN ONE LINE, BUILT BY CODE (R1 P1 9 and N2, the owner 11-04: one answer said "Fit (2)", "saved with 4 spaces" and
 * "Twelve more spaces"): "2 fit · 2 more fit in size with no rent on file · 12 more with no use on file · 7 near misses · 4 kept on the
 * shortlist", each figure the length of its group as judged, in the groups' order. Printed under the reply and read by Claude. Pure.
 */
export function matchCountsLine(out: MatchResult): string {
  const rentNeed = out.rentNeed;
  const notSaid = (xs: string[]) => xs.map((x) => `no ${x}`).join(" and ");
  const kept = shortlistOf(out);
  return [
    `${out.fit.length} fit`,
    ...byNotOnFile(out.sizeFitsNoRent, rentNeed).map((g) => `${g.rows.length} more fit in size with no rent on file${g.notOnFile.length ? `, ${notSaid(g.notOnFile)} on file` : ""}`),
    ...byNotOnFile(out.notOnFile, undefined).map((g) => `${g.rows.length} more with ${notSaid(g.notOnFile)} on file`),
    ...(out.nearMiss.length ? [`${out.nearMiss.length} ${out.nearMiss.length === 1 ? "near miss" : "near misses"}`] : []),
    `${kept.fits.length + kept.rentOnly.length} could go on the shortlist`,
  ].join(" · ");
}

/**
 * THE GROUPS UNDER THEIR OWN HEADINGS, BUILT BY CODE (R1 round 2 item 3, the owner 11-04: spaces with no rent or no use on file read
 * under "Fit"): each group a heading with its count, then one line a space (its address and its card line), the counts line last. Printed
 * under the reply for him; the not-fits are counted there and listed on the card. Pure.
 */
export function matchOwnerLines(out: MatchResult): string[] {
  const name = (r: MatchRow) => `${r.address}${r.space ? `, ${spaceSaid(r.space)}` : ""}`;
  const notSaid = (xs: string[]) => xs.map((x) => `no ${x}`).join(", ");
  // Under its heading a space's line is its figures only: the card line's verdict (its first part) is the heading's, and a part that is only
  // a requirement's name not on file is the heading's too.
  const figures = (r: MatchRow) => r.short.split(" · ").slice(1).filter((p) => r.notOnFile.indexOf(p) < 0).join(" · "); // parse-only: our own card line's parts
  const group = (head: string, rows: MatchRow[]) => (rows.length ? [`**${head} (${rows.length})**`, ...rows.map((r) => `- ${name(r)}${figures(r) ? `: ${figures(r)}` : ""}`), ""] : []);
  return [
    ...group("Fit", out.fit),
    ...byNotOnFile(out.sizeFitsNoRent, out.rentNeed).flatMap((g) => group(`Size fits, no rent on file${g.notOnFile.length ? `, ${notSaid(g.notOnFile)} on file` : ""}`, g.rows)),
    ...byNotOnFile(out.notOnFile, undefined).flatMap((g) => group(`${notSaid(g.notOnFile).replace(/^no/, "No")} on file`, g.rows)), // parse-only: our own heading's first letter
    ...group("Near misses, closest first", out.nearMiss),
    matchCountsLine(out),
  ];
}

export function keptOf(out: MatchResult): Array<{ id: number; why: string; shownAs?: string; notFit?: true }> {
  const { fits, rentOnly } = shortlistOf(out);
  labelVerdicts([...out.fit, ...out.notOnFile, ...out.sizeFitsNoRent, ...out.nearMiss, ...out.notFit]);
  // A FEATURE CONFIRMED (0213): a space shown whose feature's source is the broker's word or a tour carries the typed label "confirmed".
  const confirmed = [...out.fit, ...out.notOnFile, ...out.sizeFitsNoRent, ...out.nearMiss].filter((r) => r.confirmed);
  if (confirmed.length) labelJudgment("confirmed", "market_listing", confirmed.map((r) => r.listingId), confirmed.map(placeOf));
  const broker = (r: MatchRow) => (r.checkWithBroker.length ? `; check with the broker: ${r.checkWithBroker.join(", ")}` : "");
  return [
    ...fits.map((r) => ({ id: r.listingId, why: `fit${broker(r)}` })),
    ...rentOnly.map((r) => ({ id: r.listingId, shownAs: RENT_NOT_ON_FILE, notFit: true as const, why: `${RENT_NOT_ON_FILE}${r.checkWithBroker.length ? `; also ${r.checkWithBroker.join(", ")}` : ""}` })),
  ];
}

/**
 * WHICH SPACES FIT: every listing on file (only those in the uploads named by #id, when `inFiles` is given), each judged against the
 * search's needs, grouped fit / size fits with no rent / near miss / not a fit. Reads only. Throws when the listings cannot be read.
 */
export async function matchFor(businessId: number, input: MatchInput): Promise<MatchResult | { refused: string }> {
  const search = await searchOf(businessId, input.searchId);
  if (!search) return { refused: `Client search #${input.searchId} is not on file. Nothing was matched.` };
  const { listingsFound } = await import("./listingSearch");
  const { readingOf } = await import("./entities/marketListing");
  const found = await listingsFound(businessId, {}, input.inFiles?.length ? { inFiles: input.inFiles } : {});
  if ("refused" in found) return found;
  const listings: Listing[] = found.rows.map((p) => ({ id: p.id, fileName: String(p.facts.lastFileName ?? ""), fields: readingOf(p.facts, undefined) as ListingFields }));
  return matchListingsWithFields(businessId, search, listings);
}

/**
 * WHICH SPACES FIT, WITH THE UPLOADS MATCHED IN. A QUESTION CHANGES NOTHING (the owner, 2026-11-22, after the paid eval: asking which
 * spaces fit wrote four rows): this only reads. The shortlist is kept when he asks for it, by change_record op shortlist.
 */
export async function match(businessId: number, input: MatchInput): Promise<MatchResult | { refused: string }> {
  const out = await matchFor(businessId, input);
  if ("refused" in out) return out;
  // A FILE NAMED THAT HOLDS NO LISTING IS NOT "NOTHING FITS" (the paid eval of 2026-11-22: a made-up file #1 read as none fit).
  if (input.inFiles?.length && !out.fit.length && !out.notOnFile.length && !out.sizeFitsNoRent.length && !out.nearMiss.length && !out.notFit.length) {
    return { refused: `No listing was read from file${input.inFiles.length === 1 ? "" : "s"} ${input.inFiles.map((f) => `#${f}`).join(", ")}, so nothing was matched. Match again without inFiles to use every listing on file.` };
  }
  const kept = keptOf(out);
  // Every listing was judged and none fits: that is the typed none a reply may state.
  if (!out.fit.length && !out.sizeFitsNoRent.length) labelJudgment("none", "market_listing", [], []);
  out.lines.push("", kept.length
    ? `Nothing was saved. If the owner asks to keep these as ${out.searchLabel}'s shortlist: change_record {"kind":"client_search","targetId":${out.searchId},"op":"shortlist"}.`
    : `No space has every core requirement on file and met, or only its rent to check. Nothing was saved.`);
  return out;
}

const VERDICT_SAID: Record<MatchVerdict, string> = { fit: "fit", not_on_file: "not on file", size_fits_no_rent: "size fits, no rent on file", near_miss: "near miss", not_fit: "not a fit" };
/** Each listing's verdict, one line each, in the order given. Pure. */
function verdictLines(verdicts: MatchRow[]): string[] {
  return [
    // RANKED AS MATCH RANKS IT (rule 2): a core requirement not on file named with the verdict, a must-have feature to check with the broker.
    ...verdicts.map((v) => `- ${v.address}${v.space ? `, ${spaceSaid(v.space)}` : ""} (#${v.listingId}): ${VERDICT_SAID[v.verdict]}${v.notOnFile.length ? `, ${v.notOnFile.join(" and ")} not on file` : ""}${v.verdict !== "fit" && v.reason ? `; ${v.reason}` : ""}${v.checkWithBroker.length ? `; check with the broker: ${v.checkWithBroker.join(", ")}` : ""}.`),
  ];
}

/** EVERY SPACE COMPARED, PRICED, ON THE CARD UNDER THE REPLY (rule 9): its monthly total and working, or why it has none, and its verdict. Pure. */
export function compareCardOf(result: CompareResult, day: string): ListCard {
  const usdOf = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const span = (x: { low: number; high: number }) => (x.low === x.high ? usdOf(x.low) : `${usdOf(x.low)} to ${usdOf(x.high)}`);
  const verdictOfId = new Map((result.verdicts ?? []).map((v) => [v.listingId, `${VERDICT_SAID_CARD[v.verdict]}${v.notOnFile.length ? `, ${v.notOnFile.join(" and ")} not on file` : ""}`]));
  const cost = (c: CostRow) => (c.monthly ? `${span(c.monthly)} a month` : `no total: ${c.flag ?? "a cost not on file"}`);
  return {
    kind: "list", title: `${result.costs.length} spaces side by side`, noun: { one: "space", many: "spaces" },
    rows: result.costs.map((c) => ({ name: c.name, meta: [cost(c), verdictOfId.get(c.listingId)].filter(Boolean).join(" · "), id: c.listingId })), total: result.costs.length,
    table: {
      name: "space",
      columns: [{ label: "a month", figure: true }, { label: "working", figure: false }, ...(result.verdicts ? [{ label: "verdict", figure: false }] : [])],
      rows: result.costs.map((c) => ({ id: c.listingId, name: c.name,
        cells: [{ text: cost(c), sort: c.monthly?.low ?? null }, { text: c.calc ?? "", sort: c.calc ?? null }, ...(result.verdicts ? [{ text: verdictOfId.get(c.listingId) ?? "", sort: verdictOfId.get(c.listingId) ?? null }] : [])],
        whole: [{ label: "a month", value: cost(c) }, ...(c.calc ? [{ label: "working", value: c.calc }] : []), ...(c.term ? [{ label: "term", value: c.term }] : []), ...(c.freeRent ? [{ label: "free rent", value: c.freeRent }] : []), ...(c.structure ? [{ label: "direct or sublease", value: c.structure }] : [])],
        notStated: [...(c.monthly ? [] : ["a month"]), ...(c.term ? [] : ["term"]), ...(c.freeRent ? [] : ["free rent"])] })),
      file: `spaces side by side ${day}`,
    },
  };
}

/**
 * THE ONE JUDGE FOR OTHERS TO READ (the desk, 10-30, check R5-tradeoffs-one-judge: the shortlist's trade-off lines judged location again,
 * with no town, and said "not on file: location" on 570 El Paseo Real and 400 Seagate Ct, which match judges met): each listing given, as
 * given (its figures as the caller read them), judged against the search's needs by match's path. Null when the search is not on file.
 */
export async function judgedOf(businessId: number, searchId: number, listings: Listing[]): Promise<Map<number, MatchRow> | null> {
  const search = await searchOf(businessId, searchId);
  if (!search) return null;
  const m = await matchListingsWithFields(businessId, search, listings);
  return new Map([...m.fit, ...m.notOnFile, ...m.sizeFitsNoRent, ...m.nearMiss, ...m.notFit].map((r) => [r.listingId, r]));
}

/**
 * THE LISTINGS NAMED, EACH JUDGED AGAINST THE SEARCH'S NEEDS ON FILE NOW, by the path match takes (real-run-1031 item 7: the ranking view
 * printed a ranking kept Oct 29 whose "4 of 4 fit" held 1785 San Carlos Ave and 51 Rinaldo Ct, each too small by today's judgement, and the
 * survey was made from it). Lines as compare says them; an id not among his listings is named. Reads only.
 */
export async function verdictsNow(businessId: number, searchId: number, listingIds: number[]): Promise<string[] | { refused: string }> {
  const search = await searchOf(businessId, searchId);
  if (!search) return { refused: `Client search #${searchId} is not on file.` };
  const { listingsOfIds } = await import("./listingSearch");
  const { rows, unknown } = await listingsOfIds(businessId, listingIds.map(String));
  const listings: Listing[] = rows.map((r) => ({ id: Number(r.id), fileName: r.fileName, fields: r.fields }));
  const matched = await matchListingsWithFields(businessId, search, listings);
  const byId = new Map([...matched.fit, ...matched.notOnFile, ...matched.sizeFitsNoRent, ...matched.nearMiss, ...matched.notFit].map((r) => [r.listingId, r]));
  return [...verdictLines(listings.map((l) => byId.get(l.id)!)), ...(unknown.length ? [`Not among the listings on file: ${unknown.map((u) => `#${u}`).join(", ")}.`] : [])];
}

/**
 * THE SPACES SIDE BY SIDE: each one's monthly cost through spaceCosts.ts (a cost not on file is flagged, never zero; the cheapest named
 * only among totals that hold every cost), and, with a search, each one's match verdict by the same path as match. Reads only.
 */
export async function compare(businessId: number, input: CompareInput): Promise<CompareResult | { refused: string }> {
  const ids = Array.from(new Set((input.listingIds ?? []).filter((n) => Number.isInteger(n) && n > 0)));
  if (!ids.length) return { refused: "Which listings? Nothing was compared: listingIds, the listings by their #ids." };
  const search = input.searchId != null ? await searchOf(businessId, input.searchId) : null;
  if (input.searchId != null && !search) return { refused: `Client search #${input.searchId} is not on file. Nothing was compared.` };
  const { listingsOfIds } = await import("./listingSearch");
  const { rows, unknown } = await listingsOfIds(businessId, ids.map(String));
  const costs = rows.map((r) => costRowOf(Number(r.id), r.fields as never));
  const listings: Listing[] = rows.map((r) => ({ id: Number(r.id), fileName: r.fileName, fields: r.fields }));
  const matched = search ? await matchListingsWithFields(businessId, search, listings) : null;
  const byId = matched ? new Map([...matched.fit, ...matched.notOnFile, ...matched.sizeFitsNoRent, ...matched.nearMiss, ...matched.notFit].map((r) => [r.listingId, r])) : null;
  const verdicts = byId ? listings.map((l) => byId.get(l.id)!) : null;
  // Each one's verdict against the search, as labels (the owner's general rule, 10-31), as match labels them.
  if (verdicts) labelVerdicts(verdicts);
  // WITH A SEARCH, A SPACE THAT IS NOT A FIT IS COUNTED, NOT PRICED (rule 9): the priced rows and the cheapest are of the rest; every
  // priced row is on the card under the reply.
  const out = new Set(verdicts?.filter((v) => v.verdict === "not_fit").map((v) => v.listingId) ?? []);
  const lines = costLines(costs.filter((c) => !out.has(c.listingId)));
  if (verdicts && matched && search) {
    lines.push(`Against ${search.label}'s needs:`, ...verdictLines(verdicts.filter((v) => !out.has(v.listingId))));
    const missedBy = new Map<string, number[]>();
    for (const v of verdicts.filter((x) => out.has(x.listingId))) { const k = either(v.missed, "and") || "a must"; (missedBy.get(k) ?? missedBy.set(k, []).get(k)!).push(v.listingId); }
    if (missedBy.size) lines.push(`Not a fit, not priced here (${out.size}), by the musts each misses:`, ...Array.from(missedBy.entries()).map(([k, ids]) => `- ${k} (${ids.length}): ${ids.map((i) => `#${i}`).join(", ")}`));
  }
  if (unknown.length) lines.push(`Not among the listings on file: ${unknown.map((u) => `#${u}`).join(", ")}.`);
  const cheapest = cheapestFirst(costs.filter((c) => !out.has(c.listingId))).ranked[0]?.listingId ?? null;
  // CHEAPEST, AS A LABEL (the owner's general rule, 10-31): named only among the full totals, as the lines name it.
  if (cheapest != null) labelJudgment("cheapest", "market_listing", [cheapest], listings.filter((l) => l.id === cheapest).map((l) => `${l.fields.address ?? ""}${l.fields.space ? `, ${spaceSaid(String(l.fields.space))}` : ""}`));
  return { costs, cheapest, unknown: unknown.map(Number), verdicts, lines };
}
