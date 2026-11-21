/**
 * THE SHORTLIST'S TRADE-OFFS AND ITS COVERAGE, SAID BY CODE (feature lane, feature 1, the owner's order 10-24, Paul's workflow).
 *
 * Paul picks a handful of spaces that best fit, says the trade-offs, and lets the client decide. Which spaces and in what order is
 * Claude's (op shortlist, searchOps.ts); every figure and every trade-off said about them is worked out here from typed values only:
 * each listing's columns (listingsOfIds, read by its contract), checked against the client's search's needs as match judges them (match.ts judgedOf, the one judge), and against the other spaces on the same shortlist (the lowest
 * rent, the largest, the earliest free). A need the listing does not state is said as "not on file: parking", never guessed. No model call, no word read.
 *
 * What a search asks that no report covers is typed here (notCoveredBy, from the reports' typed coverage, 0184); the footer that says
 * it, and the files the rows came from, is answerFooter.ts's, the one footer of every answer (FIX3).
 */
import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import type { ComparableOption } from "../../../shared/capabilities";
import { propertyFrom, rentText, sfText, type ClientPageProperty } from "./clientPage";
import type { MatchRow } from "./match";

type Prop = Omit<ClientPageProperty, "checks" | "lat" | "lon">;
/** One listing on the shortlist as code says it: its figures, what it meets, and its trade-offs. */
export type ShortlistLine = { listingId: number; address: string; figures: string; meets: string[]; tradeOffs: string[] };

const dayOf = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : v instanceof Date ? v.toISOString().slice(0, 10) : null); // parse-only: an ISO day's shape
const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const commas = (n: number) => n.toLocaleString("en-US");

/** A listing's figures as one line, from its typed columns: space, size, rent and basis, free, parking. Pure. */
export function figuresOf(p: Prop, unit: "month" | "year" | null, /** Its typed free day, YYYY-MM-DD, said as a day; else the export's own words. */ freeDay: string | null = null,
  /** The day of the report these figures are read from, YYYY-MM-DD (build-1031 W5): its availability is said as that report printed
   *  it, as of that day; none: as before. */ reportDay: string | null = null): string {
  const rent = rentText(p, unit);
  return [
    sfText(p),
    rent ? `${rent}${p.leaseStructure ? ` ${p.leaseStructure}` : ""}` : "no rent listed",
    reportDay ? (p.availability || freeDay ? `available ${p.availability ?? sayDay(freeDay!)} as of the ${sayDay(reportDay)} report` : null)
      : freeDay ? `free ${sayDay(freeDay)}` : p.availability ? `free ${p.availability}` : null,
    p.parking != null ? `${commas(p.parking)} parking spaces` : null,
  ].filter(Boolean).join(" · ");
}

/**
 * EACH LISTING'S CHECKS AND TRADE-OFFS, against the client's needs and against the rest of the shortlist. `rows` are the listings in
 * Claude's order, each as its option (optionOfListing) with match's verdict on it (match.ts judgedOf). ONE JUDGE (the desk, 10-30, check
 * R5-tradeoffs-one-judge): what a listing meets, misses or has not on file is match's own verdict per requirement, said with match's
 * reason; nothing is judged here again. A core requirement not on file is "not on file", a must-have feature "check with the broker"
 * (the owner's fix rules 1 and 2). Pure.
 */
export function shortlistLinesOf(
  rows: Array<{ listingId: number; option: ComparableOption; judged: MatchRow; /** The day of the report its figures are read from (W5). */ reportDay?: string | null }>,
  unit: "month" | "year" | null,
): ShortlistLine[] {
  const props = rows.map((r) => ({ ...r, p: propertyFrom(r.option, {}) }));
  // Across the shortlist: the lowest rent, the largest space and the earliest free day, only when two or more state it.
  const rents = props.filter((x) => x.p.rentMin != null);
  const lowRent = rents.length >= 2 ? Math.min(...rents.map((x) => x.p.rentMin!)) : null;
  // EMPTY MEANS UNKNOWN (build-1031 Rule 4): the largest is read by each one's contiguous space only; with none on file it is said
  // "not on file", never stood in for by the largest stated size (the owner's order 11-04).
  const sizeOf = (p: Pick<ClientPageProperty, "contigSf">) => p.contigSf;
  const sizes = props.filter((x) => sizeOf(x.p) != null);
  const bigSize = sizes.length >= 2 ? Math.max(...sizes.map((x) => sizeOf(x.p)!)) : null;
  const frees = props.map((x) => dayOf(x.option.attributes.availableBy)).filter((d): d is string => !!d);
  const earliest = frees.length >= 2 ? frees.reduce((m, d) => (d < m ? d : m)) : null;
  const n = rows.length;
  return props.map(({ listingId, option, judged, p, reportDay }) => {
    const free = dayOf(option.attributes.availableBy);
    const strengths: string[] = [];
    if (lowRent != null && p.rentMin === lowRent && rents.filter((x) => x.p.rentMin === lowRent).length === 1) strengths.push(`lowest rent of the ${n} (${rentText(p, unit)}${p.leaseStructure ? ` ${p.leaseStructure}` : ""})`);
    if (bigSize != null && sizeOf(p) === bigSize && sizes.filter((x) => sizeOf(x.p) === bigSize).length === 1) strengths.push(`largest of the ${n} (${sfText(p)})`);
    if (earliest && free === earliest && frees.filter((d) => d === earliest).length === 1) strengths.push(`earliest free of the ${n} (${sayDay(free)})`);
    const req = judged.requirements;
    const meets = req.filter((q) => q.status === "met").map((q) => `${q.need}: ${q.reason}`);
    const misses = req.filter((q) => q.status === "unmet").map((q) => `${q.must ? "misses a must, " : ""}${q.need}: ${q.reason}`);
    const broker = new Set(judged.checkWithBroker);
    const unknown = [...req.filter((q) => q.status === "unverified" && !broker.has(q.need)).map((q) => q.need), ...(p.contigSf == null ? ["contiguous size"] : [])];
    const against = [...misses, ...(unknown.length ? [`not on file: ${unknown.join(", ")}`] : []), ...(broker.size ? [`check with the broker: ${judged.checkWithBroker.join(", ")}`] : [])];
    const tradeOffs = strengths.length && against.length
      ? [`${strengths.join(", ")}, but ${against.join("; ")}`]
      : [...strengths, ...against];
    return { listingId, address: p.address, figures: figuresOf(p, unit, free, reportDay ?? null), meets, tradeOffs };
  });
}

/** One listing's line as kept on the row shown (searchRankingRows.facts) and said: Claude's why, then code's figures and trade-offs. Pure. */
export function rowWords(why: string, l: ShortlistLine): string {
  const own = why.trim().replace(/[.\s]+$/, ""); // parse-only: the stop at the end of Claude's line, so the next one adds its own
  return [own, l.figures, l.tradeOffs.length ? `Trade-offs: ${l.tradeOffs.join("; ")}` : "Trade-offs: none on its figures"].filter(Boolean).join(". ");
}

// ── Coverage ──────────────────────────────────────────────────────────────────────

type Report = { id: number; reportDate: string | Date | null; towns: string[] | null; types: string[] | null; sfMin?: number | null; sfMax?: number | null };
/** The search's size, typed: at least, at most (either may be missing). */
export type SearchSize = { min: number | null; max: number | null };

/** The search's size from its typed size need (requirement.ts: higher with upTo, or lower as the cap). Pure. */
export function searchSizeOf(criteria: Array<{ attribute: string; direction?: string; required?: unknown; upTo?: number | null }>): SearchSize | null {
  const c = criteria.find((x) => x.attribute === "sizeSf");
  if (!c || typeof c.required !== "number") return null;
  return c.direction === "lower" ? { min: null, max: c.required } : { min: c.required, max: c.upTo ?? null };
}

/**
 * WHAT THE SEARCH ASKS THAT NO REPORT COVERS, TYPED (FIX3: the footer is answerFooter.ts's, naming only the files the rows came from; this
 * names no file): the search's towns no report on file covers, and its size when no report the rows came from lists spaces of it. Pure.
 */
export function notCoveredBy(onFile: Report[], restsOn: Report[], searchTowns: string[], size: SearchSize | null = null): { towns: string[]; size: string | null } {
  const key = (t: string) => t.trim().toLowerCase(); // parse-only: case of a typed town
  const towns = searchTowns.filter((t) => !onFile.some((r) => (r.towns ?? []).some((x) => key(x) === key(t))));
  // The size the search wants that no report it rests on reaches: compared as figures, typed on both sides.
  const sized = restsOn.filter((r) => r.sfMin != null || r.sfMax != null);
  const reaches = (r: Report) => (size?.min == null || r.sfMax == null || r.sfMax >= size.min) && (size?.max == null || r.sfMin == null || r.sfMin <= size.max);
  const beyond = size && (size.min != null || size.max != null) && sized.length && !sized.some(reaches)
    ? size.min != null && size.max != null ? `${commas(size.min)} to ${commas(size.max)} SF` : size.min != null ? `${commas(size.min)} SF and up` : `up to ${commas(size.max!)} SF`
    : null;
  return { towns, size: beyond };
}

/** The reports on file with their typed coverage (0184): every upload a report's coverage was kept for, not taken off. */
export async function reportsWithCoverage(businessId: number): Promise<Report[]> {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  return (await d.execute(sql`SELECT id, "reportDate", "coverageTowns" AS towns, "coverageTypes" AS types, "coverageSfMin" AS "sfMin", "coverageSfMax" AS "sfMax" FROM "businessDocuments"
    WHERE "businessId" = ${businessId} AND "coverageFrom" IS NOT NULL AND "removedAt" IS NULL ORDER BY "reportDate", id`)) as unknown as Report[];
}
