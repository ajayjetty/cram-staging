/**
 * "Score these against what they need", the step that was missing.
 *
 * The requirement reader existed. The scoring engine existed. The market export was
 * uploaded, classified and indexed. And there was no tool connecting them, so the owner
 * asked the one question this whole lane exists to answer and the model, forced to pick
 * from tools that all did something else, picked something else. A hole is worse than a
 * bug: a bug errors, a hole answers confidently about customer reviews.
 *
 * The flow: the owner's requirement sentence is remembered when they say it; the most
 * recent uploaded market export is parsed into options; the shared scoring engine ranks
 * them. Everything in the reply says where it came from, and the buildings that FAILED a
 * must-have are shown at the bottom rather than silently dropped, because "why isn't
 * 2900 Harrison on this list" is the first question a client asks.
 */
import { listingIdsOf } from "./listingForms";
import { buildingKeyOf, optionOfListing, type ListingFields } from "./listingsTable";
import { suiteIdentity as identityOf } from "./identity";
import { isDoubtfulRent, rentMiddle } from "./doubtfulRent";
import { listArg } from "../../listArg";
import { kindOf as spaceKindOf } from "./propertyKinds";
import { moveInOf, settleMoveIn, withMoveIn } from "./moveIn";
import { periodEnd } from "../../entities/datePrecision";
import { columnMapsOf, sameHeading, type ColumnMap } from "./columnMaps";
import { changeSearchRecord, findSearchRecords, getSearchRecord } from "./entities/searchParts";
import { SEARCH_STORE, requirementOfFacts, readingOfFacts, LISTING, type RequirementFacts } from "./entities";
import type { Projection } from "../../entities/defineEntity";
import type { Written } from "../../entities/store";
import { exportHeads, marketReadings, type MarketRow } from "./marketStore";
import { scoreOptions } from "../../research/scoring";
import { LEAST_OF, type ComparableOption, type Criterion } from "../../../shared/capabilities";
import { tenantPaysCosts, type BasisMeanings } from "./basisMeaning";
import { isIsoDay } from "../../entities/facts";
import { CUSTOM_READS, EXTRA_READS, MARKET_LISTING, readsOfTieField } from "./entities/marketListing";
import { kindOf } from "../../fileNames";
import { sayPlaceRule, type PlaceRule, requirementRows, type ReadCriterion, SUMMABLE, type ReadRequirement, type FieldTie, tieValue } from "./requirement";
import { nameOfSearch, type StoredSearch, withClient } from "./clientSearch";
import { listingPoints, pointsByLabel } from "./listingCoords";
import { isBetween, isKnownTown, miles, onSide, placeKey, regionTowns, townForZip, townInAddress, townPoint, zipInAddress, zipPoint, type Point, type Side } from "./places";
import { needsNote } from "./typedArgs";
import { propertyKey } from "./exportInventory";
import { sayUnit } from "./units";
import { notDone } from "../../_core/notDone";


/** How many of the ranked options are written out. The rest are in the survey. */
const SHOWN = 5;

// ── Remembering the requirementS ────────────────────────────────────────────────
//
// The first version held this in a Map, and lost it on every restart. The second kept each
// client as a notes row whose body carried lines of our own criteria, parsed back on
// every read and tied to the client by its label. Now each client's needs are a row of the
// searches table (10-16): Claude's typed says, each need's class, his words as words, the
// client's contact and the deal by id. A search is chosen by its id, never by its label.

/** Milliseconds from whatever the driver hands back for a timestamp column. */
const stamp = (v: unknown): number => {
  const t = v instanceof Date ? v.getTime() : v ? new Date(String(v)).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
};

/**
 * A WRITE OF A CLIENT'S SEARCH THE STORE REFUSED (G3.11, 10-17): thrown by the doors below, never swallowed (G8: the old
 * remember returned no id and said nothing). Its message is the refusal in his words; the tools say it.
 */
export class SearchRefused extends Error {
  constructor(readonly words: string) { super(words); this.name = "SearchRefused"; }
}

/** A search's requirement as its columns hold it; a search not read through its store is our fault, said. */
export function typedOf(s: { id: number; typed?: RequirementFacts }): RequirementFacts {
  if (!s.typed) throw new Error(`client search #${s.id} was not read through its store`);
  return s.typed;
}

/** A stored search's reading, from its typed columns (G3.11): what every reader of a search says and scores by. Pure. */
export const readingOfSearch = (s: { id: number; typed?: RequirementFacts }) => readingOfFacts(typedOf(s));

/** A store write's result, or the refusal thrown. */
function written(w: Written): Extract<Written, { ok: true }> {
  if (!w.ok) throw new SearchRefused(w.refused);
  return w;
}

/**
 * Every client search open right now, MOST RECENTLY TOUCHED FIRST.
 *
 * rows[0] is the current focus, what a bare "score the options" means, and touching is
 * writing to it or switching to it, so the focus follows the conversation without the
 * owner ever naming a search they only just described.
 */
export async function listSearches(businessId: number): Promise<StoredSearch[]> {
  return readSearches(businessId, "active");
}

/** The same as listSearches, which is strict now too (G8, 10-17): kept for its callers. */
export async function listSearchesStrict(businessId: number): Promise<StoredSearch[]> {
  return readSearches(businessId, "active");
}

/**
 * The searches the owner SET DOWN, "scratch that" archives rather than deletes, and a
 * client put down at nine is a client picked up again at noon. (A limit of twelve open
 * clients used to archive the oldest by itself; nothing does that now: Bug 267.)
 *
 * Kept out of listSearches on purpose: an archived search is not on the book, so it never
 * takes a bare "score the options" and never appears in "my clients". It is reachable
 * only by its id.
 */
export async function listArchivedSearches(businessId: number): Promise<StoredSearch[]> {
  return readSearches(businessId, "archived");
}

/**
 * A search as the app holds it, from its store's projection read with its rows (searchParts.ts withParts, 0046): the says,
 * the classes and his words as the reader reads them, the requirement as it stands typed (`typed`), and the client and the
 * deal by id. Pure.
 */
export function searchOfProjection(p: Projection): StoredSearch {
  const f = p.facts;
  // A value kept in a shape the reader does not read is our fault: said, never read as no needs.
  const odd = Object.keys(p.untyped);
  if (odd.length) throw new Error(`client search #${p.id} keeps ${odd.join(", ")} in a shape the app does not read`);
  return {
    id: p.id, label: p.label,
    criteria: (f.criteria as StoredSearch["criteria"]) ?? [],
    needs: (f.needs as StoredSearch["needs"]) ?? {},
    said: String(f.said ?? ""),
    // His words, one per say (D18).
    ...(Array.isArray(f.saidSays) ? { says: (f.saidSays as unknown[]).map(String) } : {}),
    touchedAt: stamp(p.bookkeeping.updatedAt) || stamp(p.bookkeeping.createdAt) || p.id,
    clientContactId: (f.clientContactId as number | null) ?? null, dealId: (f.dealId as number | null) ?? null,
    // Who has it and who described the client: the search's bookkeeping, read with it (the team's view).
    assignedTo: (p.bookkeeping.assignedTo as number | null) ?? null, createdBy: (p.bookkeeping.createdBy as number | null) ?? null,
    // The requirement as it stands, from its typed columns: what scoring reads.
    typed: requirementOfFacts(f),
  };
}

const newestFirst = (a: StoredSearch, b: StoredSearch) => b.touchedAt - a.touchedAt || b.id - a.id;

/** The searches matching the search form's filters, read in SQL by the store; a refused filter is said. */
export async function findSearches(businessId: number, filter: Record<string, unknown>): Promise<StoredSearch[] | { refused: string }> {
  // A FAILED READ IS THROWN, ALWAYS (G8, 10-17): it is never "none on file", for a caller that writes or one that answers.
  const found = await findSearchRecords(businessId, filter);
  if (!Array.isArray(found)) return found;
  return found.map(searchOfProjection).sort(newestFirst);
}

export async function readSearches(businessId: number, want: "active" | "archived"): Promise<StoredSearch[]> {
  const found = await findSearches(businessId, { status: [want] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found;
}

/** A search by its id, open or archived: one row asked for. */
export async function searchById(businessId: number, id: number): Promise<(StoredSearch & { archived: boolean }) | null> {
  const p = await getSearchRecord(businessId, id);
  return p ? { ...searchOfProjection(p), archived: p.facts.status === "archived" } : null;
}

/** Make this search the current focus, without changing a word of it: its time only, no fact, no change line. */
export async function focusOnSearch(businessId: number, id: number): Promise<void> {
  written(await SEARCH_STORE.update(businessId, id, {}, { columns: { updatedAt: new Date() } }));
}

/**
 * Give a search the client's name, once the owner has said it.
 *
 * A search filed before the client was named carries a stand-in label, the town, the
 * trade, its own criteria. The name Claude types for it is the name the record answers to
 * from then on.
 */
export async function renameSearch(businessId: number, search: StoredSearch, label: string): Promise<void> {
  const r = withClient(search, label);
  written(await changeSearchRecord(businessId, search.id, { label: label.slice(0, 200) }, { criteria: r.criteria, needs: search.needs, said: search.said }, { op: "rename" }));
  search.label = label;
  search.criteria = r.criteria;
}


export type PickedRequirement =
  | { found: "one"; search: StoredSearch; named: boolean; others: StoredSearch[] }
  | { found: "several"; candidates: StoredSearch[]; question: string }
  | { found: "none" };

/**
 * WHICH search a tool is about: Claude's choice, by the searchId it passed (10-16: never by a name
 * or a label). His sentence is never handed here (the owner's rule, 10-05). Anything less is a
 * question: the searches the typed name could mean are shown with their ids, never taken, on a
 * read as on a write (the audit, 10-05). A read with one search on file and no client named reads it.
 */
export async function pickRequirement(
  businessId: number,
  typedClient: string,
  /**
   * WHOSE SEARCH A WRITE ACTS ON IS CLAUDE'S CHOICE, BY ID (Improvement 33, group 2). With
   * `searchId`, that search (an archived one too: the caller restores it). A write with no id
   * takes nothing: the words said narrow the searches SHOWN, with their ids, and the newest
   * search is never taken because it is newest (Bug 113: a bare "yes" scored the retail
   * client). A read may still take the one the words name, or the one in hand.
   */
  opts: { searchId?: unknown; use?: "write" | "read"; /** The client Claude typed: narrows the searches shown, never picks one. */ client?: string } = {},
): Promise<PickedRequirement> {
  const rows = await listSearches(businessId);
  if (saidSearchId(opts.searchId)) {
    const id = readSearchId(opts.searchId);
    const hit = rows.find((r) => r.id === id) ?? (id == null ? null : await searchById(businessId, id));
    // parse-only: our own "#n" id form, echoed back
    if (!hit) return { found: "several", candidates: rows, question: `There is no client search #${String(opts.searchId).replace(/^#/, "").trim()}. Nothing was changed.\n${searchChoices(rows)}` };
    return { found: "one", search: hit, named: true, others: rows.filter((r) => r.id !== hit.id) };
  }
  if (!rows.length) return { found: "none" };
  // THE WORDS NARROW WHO IS SHOWN, NEVER WHO IS TAKEN (the audit, 10-05; 10-16): a read with no client
  // named took the newest search, a word shared with a search's name took that search, and an exact
  // full name took the one search under it. Now only the id decides; a read with one search on file
  // and nobody named reads that one, the only one there is, and is not marked as named.
  if (opts.use !== "write" && !String(typedClient ?? "").trim() && !opts.client?.trim() && rows.length === 1) {
    return { found: "one", search: rows[0], named: false, others: [] };
  }
  // A NAME NARROWS NOTHING (item 2.8): every search is shown with its #id, and resolve_entity finds the one he named.
  return { found: "several", candidates: rows, question: searchChoices(rows) };
}

/** "#1400", "1400" or 1400 → 1400; anything else → null. */
export function readSearchId(v: unknown): number | null {
  if (v == null) return null;
  // parse-only: our own "#n" id form
  const t = String(v).trim().replace(/^#/, "");
  // parse-only: digits of an id
  return /^\d+$/.test(t) ? Number(t) : null;
}
export const saidSearchId = (v: unknown): boolean => v != null && String(v).trim() !== "";

/** The client searches to choose from, with their ids, and nothing changed (Improvement 33). */
export function searchChoices(rows: StoredSearch[], lead?: string): string {
  if (!rows.length) return `No client's needs are on file.${needsNote()}`;
  // The field and the value to send, by name (Bug 129): told only to "pass their id", Claude
  // sent the name again.
  const how = rows.length === 1 ? `call again with searchId: ${rows[0].id}` : "call again with searchId set to the right one's id from this list";
  return [
    (lead ?? (rows.length === 1
      ? "Is it this client? I have not changed anything; pass their id."
      : "Which client is it? I have not changed anything; pass their id.")).replace("pass their id", how),
    // Every one, each with its id (rule 1: nothing cut; it showed the first 8 and counted the rest).
    ...rows.map((r) => `- #${r.id} ${nameOfSearch(r)}: ${searchLine(r)}`),
  ].join("\n");
}

// ── "What am I working on" ──────────────────────────────────────────────────────

/** One search as a line: what they need, how much, and where. */
function searchLine(r: StoredSearch): string {
  const rows = requirementRows(readingOfSearch(r));
  const at = (label: string) => rows.find(r => r.label === label);
  const parts = [
    at("size")?.value,
    at("rent per square foot")?.value ?? at("monthly budget")?.value,
    at("location")?.value,
  ].filter((p): p is string => !!p && !!p.trim());
  if (parts.length) return parts.join(" · ");
  // A search that so far holds only a feature ("dock doors") is not "nothing said".
  // dash-ok: compared against, never printed
  const rest = rows.slice(0, 3).map(r => `${r.label}${r.value && r.value !== "—" ? ` ${r.value}` : ""}`);
  return rest.length ? rest.join(" · ") : "nothing scoreable said yet";
}

/**
 * The number in a cell, tolerating how listings actually write them: "$1.85 /SF/YR",
 * "9,800 SF", "24'". An EMPTY cell stays null: null scores neutral and gets flagged as
 * assumed, which is the honest reading of a listing that did not state its clear
 * height. Zero would be a lie.
 *
 * A RANGE ("8,000-12,000") reads as the end that keeps the option in play, the top of
 * an availability band, the bottom of an asking band, because ruling a building out on
 * the end of a range the listing itself offers is how a workable option disappears
 * without anyone seeing it go. Both figures are the listing's own; neither is invented.
 */
function cellNumber(attr: string, cell: string): number | null {
  const nums = cellNumbers(cell);
  if (!nums.length) return null;
  if (nums.length === 1) return nums[0];
  return attr === "rentPerSf" ? Math.min(...nums) : Math.max(...nums);
}

/** Every figure in a cell, as written (digits only; a percent or a date gives none). */
function cellNumbers(cell: string): number[] {
  // A percent is a share of something, never a size or a rate: "5.2%" in a numeric
  // column reads as null, not as a $5.20 rent. A date is not a figure either, "6/1/2026"
  // (or the ISO "2026-06-01" a spreadsheet date cell extracts to) under a size heading
  // used to score as a 2,026-square-foot space. Both stay null: null is flagged and
  // checked; a plausible wrong number is believed.
  // parse-only: a percent sign in a spreadsheet cell
  if (/%/.test(cell)) return [];
  // parse-only: date formats in a spreadsheet cell
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(cell) || /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(cell)) return [];
  // parse-only: the figures in a spreadsheet cell
  return (cell.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    // parse-only: thousands separators
    .map(s => Number(s.replace(/,/g, "")))
    .filter(n => Number.isFinite(n));
}

export type ParsedExport = {
  options: ComparableOption[];
  /** Columns we could not place. Named, so the owner knows what the scoring ignored. */
  unmapped: string[];
  /** Why nothing could be read, when the file itself tells us. For the reply, not a throw. */
  problem?: string;
  /**
   * Whether the rate columns are quoted monthly or yearly, when the file says. A CoStar
   * lease export quotes $/SF/MONTH; an older comp sheet quotes $/SF/YR. Comparing a
   * monthly requirement against a yearly column without saying so is a 12x lie.
   */
  rentUnit?: "month" | "year";
  /**
   * How many rows of the table are listings (each with an address). More than `options` when a
   * building is listed more than once: those rows are on the option's `otherListings`, never dropped
   * (Bug 130).
   */
  rows?: number;
  /** How many lines sit under the heading row in the sheet read; `rows` of these were listings. */
  rowsInFile?: number;
  /**
   * Sheets after the first, named and deliberately NOT read. Two tables cannot share
   * one header map: reading sheet B's rows under sheet A's columns filed suite numbers
   * as square footage, and sheet B's own header row scored as a listing called "Tenant".
   */
  ignoredSheets?: string[];
  /** The file quoted its rates per YEAR and they were put per month (Bug 342): said wherever its rates are shown. */
  perYearConverted?: boolean;
  /** Claude named it a sale export (ColumnMap.sale): sale listings, no rents to score for a lease. */
  sale?: true;
  /** Each sheet's heading row and what separates its cells, by the sheet's place in the file (null: a sheet not read). A listing's `_sheet` points here. */
  sheets?: Array<{ headings: string[]; delimiter: string } | null>;
};


/** The export's headings are there and no listing is under them. */
export const NO_LISTINGS = "it has its column headings and no listings under them, so the search behind it found nothing";

/** A file whose columns Claude has not named yet: it is not read as listings until it is. */
export const NOT_NAMED = "its columns have not been named yet: open it and name which heading is which (change_record kind upload op name, columns), and it is read by them";

// ── Resolving a parsed export against the requirement ───────────────────────────
//
// The scoring engine compares one number per attribute. A real CoStar export carries
// BANDS (Min/Max Avail Size SF, Rent/SF/month Min/Max), a Services column, contact
// text, and no city column at all. This step turns each band into the one value that
// keeps the option in play, the value inside the option's OWN range closest to what
// the client asked for, written as a string that names the band, so every exclusion
// and every "strongest on" note says which end of the range it used. Both ends are the
// listing's own figures; nothing here invents one.

const asNum = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  // parse-only: the number in a figure
  const m = String(v).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};
const fmtSf = (n: number) => Math.round(n).toLocaleString("en-US");
const fmtRate = (n: number) => `$${n.toFixed(2)}`;
const fmtMoney = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** A listing's one size, when it states one figure (its band's two ends the same, or the building's size). Pure. */
function oneSizeOf(a: Record<string, unknown>): number | null {
  const lo = asNum(a.sizeSfMin), hi = asNum(a.sizeSfMax);
  if (lo != null && hi != null) return lo === hi ? lo : asNum(a.buildingSf);
  return lo ?? hi ?? (typeof a.sizeSf === "number" ? a.sizeSf : null) ?? asNum(a.buildingSf);
}
/** "$3,546,000 ($266/SF)": the asking price, and its price per SF when the size is one figure. Pure. */
export function priceWithPerSf(price: number, a: Record<string, unknown>): string {
  const sf = oneSizeOf(a);
  return `${fmtMoney(price)}${sf != null && sf > 0 ? ` (${fmtMoney(price / sf)}/SF)` : ""}`;
}

export type Resolved = {
  /**
   * option label → a basis that differs from the requirement's, never folded into the numbers. Only
   * from the basis Claude named for the row's word (ColumnMap.meanings, `_basis`) against the
   * requirement's typed structure: no code compares the words (break 39, 10-05: every ranked row
   * said "Triple Net vs NNN: check they are the same basis", and they are).
   */
  structureNotes: Map<string, string>;
  /** option label → its lease structure word, as the sheet writes it, where no basis was named for it. */
  structureUnnamed: Map<string, string>;
  /**
   * options with NO services cell at all while the requirement named a structure. Not the
   * same as TBD: file 10 has asking rents and no services column, and "15 listings say TBD
   * or Negotiable" became "the sheet lists no rent terms" in the reply (Bug 37, Case 4).
   */
  structureMissing: number;
  /**
   * What those same options carry in their lease TYPE column, each value with how many (the test lane's Flow 1, 10-14:
   * "4 listings state an asking rent but not whether it is NNN or gross" on an export whose Lease Type column said NNN on
   * every row, named as the type, not the basis). Said beside the count, never read as the basis.
   */
  structureMissingTypes: Map<string, number>;
  /** why the monthly budget could not be computed for ANY option, when it could not. */
  budgetProblem?: string;
  /** options with no stated rate, so no implied monthly cost. */
  budgetUncomputed: number;
  /**
   * An ALL-IN budget against a rent on an NNN basis (the realtor's three reports, 10-06: the $23,000
   * all-in cap was checked against base rent times size on NNN rows). The option labels whose NNN
   * charges are not stated: their all-in cost is unknown, never the base rent, and they neither fit
   * nor fail the budget. A stated charge (the row's opexPerSf) is added to the base instead.
   */
  allInUnknown: Set<string>;
  /** options in one of the requirement's towns. */
  locationMatched: number;
  /**
   * Where each option stands against the asked places: "in" is in one of them, "out" is in
   * a different town, "unknown" has no town we could read, or is in a town that might be
   * inside an area or "between" range we cannot place, so it is not ranked down for it.
   */
  place: Map<string, "in" | "out" | "unknown">;
  /** The town each out-of-area option is in, for saying so. */
  outOfAreaTown: Map<string, string>;
  /** option label → its town, however it was read (city column, ZIP, address). */
  town: Map<string, string>;
  /** How many options had their town read from a ZIP code. */
  placedByZip: number;
  /** The asked names that are towns, and the ones that are not (an area, a nickname). */
  askedTowns: string[];
  notTowns: string[];
  /** The area as the owner said it, for the reply: "the East Bay", "between San Mateo and Redwood City". */
  areaSaid?: string;
  /** "Between A and B": the two ends, when both are towns (Bug 62). */
  betweenPair?: [string, string];
  /**
   * How each option's own size band sits against the asked size: 1 the bands overlap,
   * 0.5 only bigger than asked, 0 too small. The engine's "higher is better" would
   * otherwise put a 150,000 SF building first for a client who asked for 6-10,000 -
   * bigger is not better, FITTING is better, and this orders the kept list by fit.
   */
  sizeFit: Map<string, number>;
};

/** How a listing's own size band sits against the asked size: 1 overlaps, 0.5 only bigger, 0 too small. */
function sizeFitOf(a: Record<string, unknown>, low: number, high: number): number | null {
  const x = asNum(a.sizeSfMin) ?? asNum(a.sizeSf);
  const y = asNum(a.sizeSfMax) ?? asNum(a.sizeSf);
  if (x == null || y == null) return null;
  const lo = Math.min(x, y), hi = Math.max(x, y);
  return lo <= high && hi >= low ? 1 : hi < low ? 0 : 0.5;
}

/**
 * A BUILDING LISTED MORE THAN ONCE (Bug 130): the listing whose own size fits the ask is the
 * one scored. The first row used to stand whatever it said, so a building with a 2,000 SF
 * space and a 12,000 SF space was "too small" for a client who needs 10,000. The listing
 * chosen carries only what its own row states (its size, rent, structure, broker); the town and
 * ZIP are the building's. The others stay on `otherListings`, and the count rides along so the ranking
 * can say it is one of several. A tie keeps the row already standing.
 */
function listingThatFits(o: ComparableOption, low: number | null, high: number | null, rentCap: number | null = null,
  /**
   * How a listing's own use stands against the client's (useFitOf): the use comes first. A building with
   * a flex suite and an industrial suite was "ruled out: its use is Flex" for an industrial client,
   * because the flex suite's size fitted a little better and only it was looked at (the bridge, 10-07,
   * 3582-3588 Alden Rd). Each space is judged by its own use, size and rent.
   */
  useOf: (a: Record<string, unknown>) => number = () => 0): void {
  if (!o.otherListings?.length) return;
  // Size first. Then, among listings whose size fits equally, one whose asking rent is within
  // the cap: a building with 10,000 SF at $3.50 and 12,000 SF at $1.90 was judged on the first,
  // ruled out on rent, and the second, which fits everything, was never ranked (found by
  // review, 10-01). A tie on both keeps the row already standing.
  const sizeOf = (a: Record<string, unknown>) => (low == null ? 0 : sizeFitOf(a, low, high ?? low) ?? -1);
  const rentOf = (a: Record<string, unknown>) => {
    if (rentCap == null) return 0;
    const r = asNum(a.rentPerSfMin) ?? asNum(a.rentPerSf);
    return r == null ? 0.5 : r <= rentCap ? 1 : 0;
  };
  let best = -1;
  let bestUse = useOf(o.attributes);
  let bestFit = sizeOf(o.attributes);
  let bestRent = rentOf(o.attributes);
  o.otherListings.forEach((x, i) => {
    const use = useOf(x), fit = sizeOf(x), rent = rentOf(x);
    if (use > bestUse || (use === bestUse && (fit > bestFit || (fit === bestFit && rent > bestRent)))) { best = i; bestUse = use; bestFit = fit; bestRent = rent; }
  });
  if (best < 0) return;
  standOn(o, best);
}

/** A row that names its own space (a suite, a floor's space): the rows at its address are spaces of a building. Pure. */
const namesSpace = (x: Record<string, unknown>): boolean => typeof x.space === "string" && !!x.space.trim();

/** The building's listing at `index` of its others becomes the one the option stands on; the one that stood joins the others. */
function standOn(o: ComparableOption, index: number): void {
  const others = o.otherListings ?? [];
  const first = o.attributes;
  const chosen = others[index];
  if (!chosen) return;
  const total = 1 + others.length;
  o.otherListings = [...others.slice(0, index), ...others.slice(index + 1), first];
  o.attributes = { ...chosen, city: chosen.city ?? first.city ?? null, postcode: chosen.postcode ?? first.postcode ?? null, listingsHere: total, ...(first.spacesHere ? { spacesHere: 1 } : {}) };
  if (o.attributes.sizeSf == null) o.attributes.sizeSf = o.attributes.sizeSfMax ?? o.attributes.sizeSfMin ?? null;
  if (o.attributes.rentPerSf == null) o.attributes.rentPerSf = o.attributes.rentPerSfMin ?? o.attributes.rentPerSfMax ?? null;
}

export function resolveOptions(
  options: ComparableOption[],
  criteria: ReadCriterion[],
  rentUnit: "month" | "year" | undefined,
  /** False to leave each building's listing as already chosen (the audit, need by need). */
  pick: boolean,
  /** How a listing's own use stands against the client's use (useFitOf), when the search has one: it leads the pick of a building's listing. */
  useOf: ((a: Record<string, unknown>) => number) | undefined,
  /** What each of his bases means (basisMeaning.ts basisMeaningsOf): an all-in cost reads it, never the basis's word. */
  meanings: BasisMeanings,
  /** Today on the business's own calendar, as a UTC midnight (moveIn.ts daysFromNow with its zone): a "within days" need counts from it. */
  today: Date,
): Resolved {
  const sizeReq = criteria.find(c => c.attribute === "sizeSf");
  const rentReq = criteria.find(c => c.attribute === "rentPerSf");
  const budgetReq = criteria.find(c => c.attribute === "monthlyBudget");
  const locReq = criteria.find(c => c.attribute === "location");
  const priceReq = criteria.find(c => c.attribute === "salePrice");
  const featReqs = criteria.filter(c => c.attribute.startsWith("feature:"));
  const reqLow = asNum(sizeReq?.required);
  const reqHigh = asNum(sizeReq?.upTo);
  // The structure the rent, or else the budget, was said against: Claude's typed choice (structureOf).
  const reqStructure = rentReq?.structure ?? budgetReq?.structure ?? null;

  const out: Resolved = {
    structureNotes: new Map(), structureUnnamed: new Map(), structureMissing: 0, structureMissingTypes: new Map(), budgetUncomputed: 0, allInUnknown: new Set(), locationMatched: 0, sizeFit: new Map(),
    place: new Map(), outOfAreaTown: new Map(), town: new Map(), placedByZip: 0, askedTowns: [], notTowns: [],
  };

  // Where each option is, read before scoring so the asked names can be checked against
  // the state the export is in: "Hayward" is a California town, "the East Bay" is not a
  // town anywhere, and matching a town against an area calls every listing out of it.
  const states = new Map<string, number>();
  for (const o of options) {
    const a = o.attributes;
    const cityCell = typeof a.city === "string" ? a.city.trim() : "";
    // A TOWN TYPED WITH ITS STATE AND ZIP ("Hayward, CA 94545") IS THAT TOWN (the owner's live ranking, 10-07:
    // such rows were ruled out as "not Hayward"). parse-only, the address format this file already reads: a
    // ZIP after a comma (zipInAddress) marks the cell as town, state and ZIP, and the town is the part before
    // the first comma; the ZIP is kept for placing it.
    const zipInCity = zipInAddress(cityCell);
    const cityCol = zipInCity ? cityCell.split(",")[0].trim() : cityCell;
    // A ZIP in the address only counts after the street: "12341 San Mateo Rd" is a
    // street number, "…, CA 94010" is a ZIP.
    const byZip = townForZip(a.postcode) ?? townForZip(zipInCity) ?? townForZip(zipInAddress(o.label));
    if (byZip) states.set(byZip.state, (states.get(byZip.state) ?? 0) + 1);
    const town = cityCol || byZip?.city || townInAddress(o.label);
    if (town) out.town.set(o.label, town);
    if (!cityCol && byZip) out.placedByZip++;
  }
  const exportState = Array.from(states.entries()).sort((x, y) => y[1] - x[1])[0]?.[0];
  // A town the EXPORT itself names in its City column is a town, whatever the postal
  // table says. USPS files Foster City under San Mateo's ZIP, so the table has no Foster
  // City, and a broker in San Mateo County was told it was not known as a town.
  // parse-only: case, periods, apostrophes and spacing only; no word ("downtown", "the") is read off a place (rule 14, 10-16)
  const key = (s: string) => s.toLowerCase().replace(/[.']/g, "").replace(/\s+/g, " ").trim();
  const exportTowns = new Set(Array.from(out.town.values()).map(key));
  if (locReq?.cities?.length) {
    const said: string[] = [];
    for (const c of locReq.cities) {
      // A region with one settled meaning is its towns (Bug 61): "the East Bay".
      const region = regionTowns(c);
      if (region) { out.askedTowns.push(...region); said.push(c); continue; }
      // With no ZIP to say which state the export is in, every name is tried as a town.
      if (!exportState || isKnownTown(c, exportState) || exportTowns.has(key(c))) { out.askedTowns.push(c); said.push(c); }
      else out.notTowns.push(c);
    }
    if (locReq.between && out.askedTowns.length === 2 && !out.notTowns.length) {
      out.betweenPair = [out.askedTowns[0], out.askedTowns[1]];
      out.areaSaid = `between ${out.askedTowns[0]} and ${out.askedTowns[1]}`;
    } else if (said.length) {
      out.areaSaid = said.length <= 1 ? said[0] : `${said.slice(0, -1).join(", ")} or ${said[said.length - 1]}`;
    }
  }
  // A monthly budget against a yearly (or unstated) rate unit is not arithmetic, it is
  // a guess off by up to 12x. Named instead of computed.
  if (budgetReq && rentUnit === "year") {
    out.budgetProblem = "the export quotes its rates per YEAR, and I will not silently turn those into a monthly cost";
  } else if (budgetReq && rentUnit === undefined) {
    out.budgetProblem = "the export does not say whether its rates are monthly or yearly, so I could not compute a monthly cost from them";
  }
  const rateSuffix = rentUnit === "month" ? "/SF/mo" : rentUnit === "year" ? "/SF/yr" : "/SF";
  // A rent that is a cap (not a figure to rank around): which of a building's listings is scored.
  const rentCap = rentReq && rentReq.direction === "lower" && !(rentReq as { around?: boolean }).around ? asNum(rentReq.required) ?? null : null;

  for (const o of options) {
    if (pick && (reqLow != null || rentCap != null || useOf)) listingThatFits(o, reqLow ?? null, reqHigh ?? reqLow ?? null, rentCap, useOf);
    const a = o.attributes;

    // SIZE: an option qualifies if the requirement's range OVERLAPS its own. The one
    // scored value is the point inside the option's band closest to the ask, so the
    // floor and cap checks see exactly whether the bands overlap, and the string
    // names which end was used.
    let sMin = asNum(a.sizeSfMin);
    let sMax = asNum(a.sizeSfMax) ?? sMin;
    // A real export occasionally writes its band backwards. Both figures are still the
    // listing's own; only the order is corrected.
    if (sMin != null && sMax != null && sMin > sMax) { const t = sMin; sMin = sMax; sMax = t; }
    let effLow: number | null = null, effHigh: number | null = null;
    if (sMin != null && sMax != null) {
      const clamp = (t: number) => Math.min(Math.max(t, sMin as number), sMax as number);
      const eff = clamp(reqLow ?? sMax);
      effLow = eff;
      effHigh = clamp(reqHigh ?? reqLow ?? sMax);
      a.sizeSf = sMin === sMax ? `${fmtSf(eff)} SF` : `${fmtSf(eff)} (of ${fmtSf(sMin)}-${fmtSf(sMax)} SF available)`;
    } else {
      // No band columns, the fixture-CSV shape with one plain size figure. That figure
      // IS the deliverable size; without this the budget arithmetic below never ran for
      // a single-column export and its listings were miscounted as stating no rate.
      const s = asNum(a.sizeSf);
      if (s != null) { effLow = s; effHigh = s; }
    }
    if (reqLow != null) {
      const lo = sMin ?? asNum(a.sizeSf);
      const hi = sMax ?? asNum(a.sizeSf);
      if (lo != null && hi != null) {
        const rh = reqHigh ?? reqLow;
        out.sizeFit.set(o.label, lo <= rh && hi >= reqLow ? 1 : hi < reqLow ? 0 : 0.5);
      }
    }

    // RENT: the band's low end is what keeps an option in play under a cap; the band
    // itself rides along, displayed in the unit the file quoted.
    const rMin = asNum(a.rentPerSfMin) ?? asNum(a.rentPerSf);
    const rMax = asNum(a.rentPerSfMax) ?? rMin;
    if (rMin != null && (a.rentPerSfMin != null || a.rentPerSfMax != null)) {
      a.rentPerSf = rMax != null && rMax !== rMin
        ? `${fmtRate(rMin)}${rateSuffix} (asking ${fmtRate(rMin)}-${fmtRate(rMax)}${rateSuffix})`
        : `${fmtRate(rMin)}${rateSuffix}`;
    }

    // A PURCHASE PRICE (the A1 bridge run, 10-06): the listing's asking price stays a number, so the
    // scorer ranks a lower price as stronger (as text every row read "Strongest on price"); the price
    // with its price per SF is written where the row is shown (rowFacts).
    if (priceReq) {
      const p = asNum(a.salePrice);
      a.salePrice = p;
    }

    // LEASE STRUCTURE: an Industrial Gross asking rate against an NNN cap is a different fact, not a
    // bigger number. A difference is NAMED, per option, only from the basis Claude named for the
    // row's word against the requirement's typed structure (break 39). A word with no basis named is
    // shown as written (rowFacts) for Claude to judge, and kept so the audit can say so.
    const services = typeof a.leaseStructure === "string" ? a.leaseStructure : "";
    const basis = typeof a._basis === "string" ? a._basis : "";
    if (reqStructure && services) {
      if (basis && basis !== reqStructure) {
        out.structureNotes.set(o.label, `asking is quoted ${services}, ${basis === services ? "a" : `${basis}, a`} different basis from the ${reqStructure} the requirement is on, so the rates do not compare`);
      } else if (!basis) {
        out.structureUnnamed.set(o.label, services);
      }
    } else if (reqStructure && !services && rMin != null) {
      out.structureMissing++;
      const type = typeof a.leaseType === "string" ? a.leaseType.trim() : "";
      if (type) out.structureMissingTypes.set(type, (out.structureMissingTypes.get(type) ?? 0) + 1);
    }

    // MONTHLY BUDGET: rate × size = implied monthly cost, both ends of both bands,
    // arithmetic shown. Only when the file's rates are monthly; only from its figures.
    if (budgetReq && !out.budgetProblem) {
      // An all-in budget (Claude's typed budgetAllIn) against a rent quoted NNN: the row's own basis
      // as Claude read it, never the requirement's (the realtor's case, 10-06: Industrial Gross rows with
      // no basis on the row took the requirement's NNN). Base rent is not all-in.
      // WHAT THE TENANT PAYS BESIDE THE RENT IS THE BASIS'S STORED MEANING (item 10, 10-21; basisMeaning.ts), never its word: costs
      // on top (NNN, Absolute Net when so stated) add the operating costs; a basis whose meaning is not known says so and is not
      // counted as within an all-in budget.
      const pays = basis ? tenantPaysCosts(meanings.get(basis)) : "no";
      const nnn = !!budgetReq.allIn && pays === "yes";
      const notKnown = !!budgetReq.allIn && pays === "unknown";
      if (notKnown && !out.structureNotes.has(o.label)) out.structureNotes.set(o.label, `${basis}: basis not known, expenses unconfirmed`);
      const opex = nnn ? asNum(a.opexPerSf) : null;
      if (rMin != null && effLow != null && ((nnn && opex == null) || notKnown)) {
        // Its NNN charges are not stated: the all-in cost is unknown, so it neither fits nor fails. Its base rent a month is
        // a stated part of that cost (LEAST_OF): the scorer counts a base already within the budget as half stated.
        a.monthlyBudget = null;
        a[`${LEAST_OF}monthlyBudget`] = Math.round(rMin * effLow * 100) / 100;
        out.allInUnknown.add(o.label);
      } else if (rMin != null && effLow != null) {
        const add = opex ?? 0;
        const costLow = (rMin + add) * effLow;
        const costHigh = ((rMax ?? rMin) + add) * (effHigh ?? effLow);
        const rateBit = rMax != null && rMax !== rMin ? `${fmtRate(rMin)}-${fmtRate(rMax)}${rateSuffix}` : `${fmtRate(rMin)}${rateSuffix}`;
        const sizeBit = effHigh != null && effHigh !== effLow ? `${fmtSf(effLow)}-${fmtSf(effHigh)} SF` : `${fmtSf(effLow)} SF`;
        const costBit = Math.round(costHigh) !== Math.round(costLow) ? `${fmtMoney(costLow)}-${fmtMoney(costHigh)}` : fmtMoney(costLow);
        a.monthlyBudget = opex != null
          ? `${costBit} a month all-in implied ((${rateBit} base + ${fmtRate(opex)}${rateSuffix} ${basis} charges) × ${sizeBit})`
          : `${costBit} a month implied (${rateBit} × ${sizeBit})`;
      } else {
        out.budgetUncomputed++;
      }
    }

    // GEOGRAPHY: the option's town (read above) against the asked towns. The street name
    // is never searched: "757 W San Carlos St" is in San Jose, whatever it is called.
    if (locReq?.cities?.length) {
      const town = out.town.get(o.label);
      // Between two towns: the towns on the way count as in, the rest are out (Bug 62).
      const pair = out.betweenPair;
      const inCorridor = pair && town ? isBetween(town, pair[0], pair[1], exportState ?? "CA") : null;
      const found = !!town && (out.askedTowns.some(c => placeKey(c) === placeKey(town)) || inCorridor === true);
      if (found) {
        a.location = String(locReq.required ?? "");
        out.locationMatched++;
        out.place.set(o.label, "in");
      } else if (town && !out.notTowns.length && (!locReq.between || inCorridor === false)) {
        out.place.set(o.label, "out");
        out.outOfAreaTown.set(o.label, town);
      } else {
        // No town, or a town that may sit inside an area or a "between" range we cannot
        // draw: not ranked down for it.
        out.place.set(o.label, "unknown");
      }
    }

    // NAMED FEATURES: only a column Claude named that COUNTS the feature ("Grade Doors: 2") states
    // it: a count above zero is the feature, a zero is stated and absent. Anything else in the
    // column is left unjudged (the row keeps it as written). No word in the row claims a feature,
    // unless Claude said what the word means (ColumnMap.meanings: "yes" or "no", kept as `_meant:`).
    // A NEED COUNTED FROM THE COUNTS HIS LISTINGS HOLD (requirement.ts SUMMABLE; the realtor, 10-09: "a minimum of
    // two loading doors" over a report that prints docks and drive-ins apart). Claude said which stored counts the
    // need means; here they are added and the sum is compared with the need's figure (one, when it said none).
    // Enough from the counts that are stated meets it; every count stated and still short is stated as short;
    // anything else is not known from his listings and stays to confirm. Read before any cell below is rewritten.
    const summed = new Map<string, string | null>();
    for (const f of featReqs as Array<typeof featReqs[number] & { sumOf?: string[]; sumAtLeast?: number }>) {
      if (!f.sumOf?.length) continue;
      let stated = 0, total = 0;
      const parts: string[] = [];
      for (const name of f.sumOf) {
        const attr = SUMMABLE[name];
        const raw = attr ? a[attr] : undefined;
        const meant = attr ? a[`_meant:${attr}`] : undefined;
        const n = meant === "no" ? 0 : typeof raw === "number" ? raw : raw == null || raw === "" ? null : cellNumber(attr, String(raw));
        if (n != null) { stated++; total += n; parts.push(`${name} ${n}`); }
        // Has it, the count not given (Claude's meaning for the cell): at least one.
        else if (meant === "yes") total += 1;
      }
      const bar = f.sumAtLeast ?? 1;
      summed.set(f.attribute, total >= bar ? f.label : stated === f.sumOf.length ? `only ${total} (${parts.join(", ")})` : null);
    }
    for (const f of featReqs) {
      // TIED TO A FIELD OF HIS LISTINGS (FieldTie): read from that field's own typed value, by the test Claude chose.
      if (f.tie) { a[f.attribute] = tiedValueOf(f as ReadCriterion & { tie: FieldTie }, a, today); continue; }
      if (summed.has(f.attribute)) { a[f.attribute] = summed.get(f.attribute) ?? null; continue; }
      const counted = a[f.attribute];
      if (counted === undefined || counted === null || String(counted) === f.label) continue;
      const meant = a[`_meant:${f.attribute}`];
      const n = typeof counted === "number" ? counted : meant === "yes" ? 1 : meant === "no" ? 0 : cellNumber(f.attribute, String(counted));
      a[f.attribute] = n == null ? null : n > 0 ? f.label : `none (${String(counted).trim()})`;
    }
  }
  return out;
}

/**
 * HELD THROUGH THE NEED'S DAY, AT THE PRECISION EACH SIDE WAS SAID (0211; FIX3, F3, the owner 10-31): a direct lease holds it; a sublease's
 * end is the month the file names (marketListing.ts subleaseEndsOn, that month's first day), so it is compared by month. The need is a
 * period (a day, a month, a quarter...: datePrecision.ts), its first and last month: an end in a month before the period's first misses it
 * at any precision (Dec 2028 against February 2029); an end in its last month or later holds it through the whole period; an end inside
 * it before then (and the same month for a need said as a day) is unknown, its day not on file: to check with the broker. The lease kind
 * not stated, or a sublease's end not stated, is not on file. Pure.
 */
export function leaseThroughOf(t: FieldTie, kind: unknown, end: unknown): { state: "met" | "missed" | "within" | "not_on_file"; end?: string } {
  if (kind === "direct") return { state: "met" };
  const e = typeof end === "string" ? end.slice(0, 10) : end instanceof Date ? end.toISOString().slice(0, 10) : null;
  if (kind !== "sublease" || !e || !isIsoDay(e) || !t.day) return { state: "not_on_file" };
  // rule4-ok: a tied need's day kept with no precision is a day, by its declaration (a need kept before 0215 was a day)
  const endMonth = e.slice(0, 7), firstMonth = t.day.slice(0, 7), lastMonth = periodEnd(t.day, t.dayPrecision ?? "day").slice(0, 7);
  if (endMonth < firstMonth) return { state: "missed", end: e };
  // rule4-ok: a tied need's day kept with no precision is a day, by its declaration (a need kept before 0215 was a day)
  if (endMonth > lastMonth || (endMonth === lastMonth && (t.dayPrecision ?? "day") !== "day")) return { state: "met", end: e };
  return { state: "within", end: e };
}

/**
 * A NEED TIED TO A FIELD, ON ONE LISTING (requirement.ts FieldTie; the restaurant ranking, 10-20): the field's typed value
 * (a listing column's reading, or a field on file as withListingFields put it), checked by the need's test. Not stated is
 * null (the scorer's not stated). A match or a present is the need's own label when met, else the value as stored (said
 * back as what it is); at_least and at_most are the field's figure; within_days is how many days from today the field's
 * day is (none for one already passed). No word of a value is read for a meaning: a value is compared whole, as typed.
 */
export function tiedValueOf(f: ReadCriterion & { tie: FieldTie }, a: Record<string, number | string | null>, today: Date): number | string | null {
  const t = f.tie;
  // LEASE THROUGH A DAY (0211, the owner's FIX2 rule 1): held through the day by a direct lease, or by a sublease whose end is on or after it;
  // a sublease ending before it is said with its end; the lease kind not stated, or a sublease's end not stated, is not stated.
  if (t.test === "lease_through") {
    const held = leaseThroughOf(t, a.leaseKind, a[readsOfTieField(t.field)]);
    return held.state === "met" ? f.label : held.state === "missed" ? `sublease through ${held.end}` : null;
  }
  const v = a[readsOfTieField(f.tie.field)];
  if (v === null || v === undefined || String(v).trim() === "") return null;
  if (t.test === "at_least" || t.test === "at_most") return typeof v === "number" && Number.isFinite(v) ? v : null;
  if (t.test === "within_days") {
    const day = typeof v === "string" && isIsoDay(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
    return Number.isFinite(day) ? Math.max(0, Math.ceil((day - today.getTime()) / 86_400_000)) : null;
  }
  if (t.test === "present") return v === 0 || v === "false" ? `none (${String(v)})` : f.label;
  // match: the value as typed against the field's value as stored, whole (a yes or no is stored "true" or "false").
  const want = tieValue(t);
  const met = typeof want === "number" ? typeof v === "number" && v === want
    : typeof want === "boolean" ? String(v) === String(want)
    : String(v).trim().toLowerCase() === String(want ?? "").trim().toLowerCase(); // parse-only: a whole stored value compared with the value Claude typed, case aside
  return met ? f.label : String(v);
}

/**
 * HIS LISTINGS' OWN FIELDS A TIED NEED READS (customFields.ts), put on each option and each further listing of its building
 * as `custom:<key>` (marketListing.ts readsOfTieField), by the listing's #id: only when a need of the requirement is tied
 * to a field on file. A figure or a money value is its number, a yes or no "true" or "false", a day or words as stored.
 * Throws when they cannot be read (a tied need is never scored on values that were not read).
 */
export async function withListingFields(businessId: number, options: ComparableOption[], criteria: Criterion[]): Promise<void> {
  const reads = (criteria as ReadCriterion[]).filter((c) => c.tie).map((c) => readsOfTieField(c.tie!.field));
  // parse-only: our own read names (custom:<key>, extra:<key>)
  const keys = new Set(reads.filter((r) => r.startsWith(CUSTOM_READS)).map((r) => r.slice(CUSTOM_READS.length)));
  // parse-only: see above
  const extraKeys = Array.from(new Set(reads.filter((r) => r.startsWith(EXTRA_READS)).map((r) => r.slice(EXTRA_READS.length))));
  if (!keys.size && !extraKeys.length) return;
  const rows = options.flatMap((o) => [o.attributes, ...(o.otherListings ?? [])]);
  const ids = Array.from(new Set(rows.map((a) => Number(a.listingId)).filter((n) => Number.isInteger(n) && n > 0)));
  if (!ids.length) return;
  if (extraKeys.length) await withOtherFacts(businessId, rows, ids, extraKeys);
  if (!keys.size) return;
  const { customOf } = await import("../../entities/customFields");
  const values = await customOf(businessId, MARKET_LISTING.name, ids);
  for (const a of rows) {
    const own = values.get(Number(a.listingId));
    for (const k of Array.from(keys)) {
      const r = own?.[k];
      const v = r?.value;
      a[`${CUSTOM_READS}${k}`] = v == null ? null : typeof v === "object" ? v.value : typeof v === "boolean" ? String(v) : v;
    }
  }
}

/**
 * THE OTHER FACTS A TIED NEED READS (extras, #93): each key on the listing's own extras, else on its building's, where the upload
 * and chat keep it (otherFacts.ts), put on each option as `extra:<key>`: a figure its number, a yes or no "true" or "false",
 * words as stored, none as null. Read by the listings' ids and their buildings' ids only. Throws when they cannot be read.
 */
async function withOtherFacts(businessId: number, rows: Array<Record<string, number | string | null>>, ids: number[], keys: string[]): Promise<void> {
  const db = await (await import("../../db")).getDb();
  if (!db) throw new Error("Database not available");
  const { and, eq } = await import("drizzle-orm");
  const { listings, properties } = await import("../../../drizzle/schema");
  const { inList } = await import("../../inList");
  const ls = await db.select({ id: listings.id, propertyId: listings.propertyId, extras: listings.extras }).from(listings)
    .where(and(eq(listings.businessId, businessId), inList(listings.id, ids)));
  const pIds = Array.from(new Set(ls.map((l) => l.propertyId).filter((n): n is number => typeof n === "number")));
  const ps = pIds.length ? await db.select({ id: properties.id, extras: properties.extras }).from(properties)
    .where(and(eq(properties.businessId, businessId), inList(properties.id, pIds))) : [];
  type X = Record<string, { value?: unknown } | undefined> | null;
  const building = new Map(ps.map((p) => [p.id, p.extras as X] as const));
  const byId = new Map(ls.map((l) => [l.id, { own: l.extras as X, of: l.propertyId != null ? building.get(l.propertyId) ?? null : null }] as const));
  const said = (v: unknown): number | string | null => (v == null ? null : typeof v === "number" ? v : typeof v === "boolean" ? String(v) : typeof v === "string" ? v : null);
  for (const a of rows) {
    const on = byId.get(Number(a.listingId));
    for (const k of keys) {
      const own = on?.own?.[k]?.value;
      a[`${EXTRA_READS}${k}`] = said(own ?? on?.of?.[k]?.value ?? null);
    }
  }
}

/**
 * The kept options in the order they are shown: size fit first, then place, then score.
 *
 * Fit before score: an option whose own availability band overlaps the asked size
 * outranks one that is merely enormous, whatever "higher is better" thinks of it.
 *
 * Then where it is: a location the client named is a preference, and a preference adds
 * nothing to the engine's score, so an in-area option had no advantage at all. Milpitas
 * ranked above a San Jose space that fit exactly, for a client who asked for San Jose.
 * In area first, unplaceable next, out of area last. Nothing is removed for it.
 */
export function orderKept<T extends { option: ComparableOption; score: number; excludedBy?: string; unstated?: number }>(
  ranked: T[],
  resolved: Pick<Resolved, "sizeFit" | "place">,
): T[] {
  const fit = (r: T) => resolved.sizeFit.get(r.option.label) ?? 0.5;
  const PLACE_RANK = { in: 2, unknown: 1, out: 0 } as const;
  const where = (r: T) => PLACE_RANK[resolved.place.get(r.option.label) ?? "unknown"];
  // Then the must-haves it does not state (scoring.ts `unstated`): one that states and meets a must (a monthly cost within
  // the budget) comes before one that does not state it, whatever else either scores (the restaurant ranking, 10-20).
  const unstated = (r: T) => r.unstated ?? 0;
  return ranked.filter(r => !r.excludedBy)
    .sort((a, b) => fit(b) - fit(a) || where(b) - where(a) || unstated(a) - unstated(b) || b.score - a.score || a.option.label.localeCompare(b.option.label));
}


/**
 * A MUST-HAVE TOWN RULES OUT A PLACE CLEARLY ELSEWHERE (Bug 34).
 *
 * The towns were only ever a ranking: "Nothing is removed for it". So a client who said
 * Santa Clara or Sunnyvale, marked "has to have it", heard "Top 5 of 12 that fit" and got
 * a survey of 12 where 11 were in San Jose, Fremont and Hayward. When the towns are a
 * must-have, a place the export puts in another town is ruled out, with the reason said.
 * A place that cannot be placed stays in (it is not known to be elsewhere), and towns
 * said as a preference keep ranking as before. Shared by scoring and the survey, so the
 * two can never disagree about what fits.
 */
export function ruleOutOfArea<T extends { option: ComparableOption; excludedBy?: string }>(
  ranked: T[],
  resolved: Pick<Resolved, "place" | "outOfAreaTown" | "askedTowns" | "areaSaid">,
  locReq: { mustHave?: boolean } | undefined,
): void {
  if (!locReq?.mustHave || !resolved.askedTowns.length) return;
  const asked = resolved.areaSaid ?? resolved.askedTowns.join(" or ");
  for (const r of ranked) {
    if (r.excludedBy || resolved.place.get(r.option.label) !== "out") continue;
    r.excludedBy = `location is ${resolved.outOfAreaTown.get(r.option.label) ?? "elsewhere"}, not ${asked}`;
  }
}

/**
 * WHAT THE CLIENT DOES NOT WANT IS RULED OUT WHERE THE EXPORT CAN TELL (Improvement 34).
 *
 * A pattern once stripped a trailing "not X" off the sentence so a garbled town was not read
 * as a place, and the "not" was then lost. Claude passes it as `exclusions`, kept on the
 * search's line: a listing the export places in an excluded town (or a region's towns) is
 * set aside with the reason said. Anything else excluded ("second floor") is read back to
 * the owner and checked by hand; nothing here guesses it out of a listing.
 */
export function ruleOutExcluded<T extends { option: ComparableOption; excludedBy?: string }>(
  ranked: T[],
  resolved: Pick<Resolved, "town">,
  exclusions: string[] | undefined,
): void {
  if (!exclusions?.length) return;
  // parse-only: case, periods, apostrophes and spacing only; no word ("downtown", "the") is read off a place (rule 14, 10-16)
  const key = (s: string) => s.toLowerCase().replace(/[.']/g, "").replace(/\s+/g, " ").trim();
  const towns = new Set(exclusions.flatMap((x) => regionTowns(x) ?? [x]).map(key));
  for (const r of ranked) {
    if (r.excludedBy) continue;
    const town = resolved.town.get(r.option.label);
    if (town && towns.has(key(town))) r.excludedBy = `location is ${town}, which they do not want`;
  }
}

/** What the place rules did, for the reply: each rule with the towns it ruled out, and what could not be placed. */
export type AreaOutcome = { said: string[]; unplaced: string[] };

/**
 * PLACE RULES, WORKED OUT FROM COORDINATES (Improvement 47, Bug 119; the owner 09-30: "is there
 * a way using longitudes?"). Claude picks the rule ("not south of San Carlos", "within 5 miles
 * of San Mateo"); this does the geography, the same way every time.
 *
 * A side rule keeps a town whole: a listing is ruled out when its TOWN's point lies on that
 * side of the named place, so all of San Carlos stays and all of Redwood City goes. A distance
 * rule is measured from the listing's own point: its coordinates when it has them, else its
 * ZIP's point, else its town's. Positions come from the postal table until a listing has
 * coordinates of its own. A listing with no town and no point cannot be placed: it is left in
 * and named, never guessed out.
 */
export function ruleOutByArea<T extends { option: ComparableOption; excludedBy?: string }>(
  ranked: T[],
  resolved: Pick<Resolved, "town">,
  rules: PlaceRule[] | undefined,
  coords?: Map<string, Point>,
): AreaOutcome {
  const out: AreaOutcome = { said: [], unplaced: [] };
  if (!rules?.length) return out;
  const stateOf = (o: ComparableOption) => townForZip(o.attributes.postcode)?.state ?? townForZip(zipInAddress(o.label))?.state ?? "CA";
  const state = ranked.length ? stateOf(ranked[0].option) : "CA";
  const unplaced = new Set<string>();
  for (const rule of rules) {
    // A rule about an ADDRESS carries the address's own point (addressPoint.ts); a town's is the postal table's.
    const ref = rule.at ?? townPoint(rule.of, state);
    const name = sayPlaceRule(rule);
    if (!ref) { out.said.push(`I could not place ${rule.of} on the map, so "${name}" was not applied. Say it with its street number and town ("1400 Harlan St, San Mateo"), or name the towns it rules out and I will rule them out.`); continue; }
    // From an address, a listing is judged by ITS OWN point. Its town's middle can be a mile or
    // more from the listing, which is no way to say "south of this building" or "within a mile":
    // a listing in reach of the address with no point of its own is left in and named.
    const fine = !!rule.at;
    const NEAR_MILES = 3;
    const towns = new Map<string, number>();
    for (const r of ranked) {
      const o = r.option;
      const town = resolved.town.get(o.label);
      const own = coords?.get(o.label) ?? zipPoint(o.attributes.postcode) ?? zipPoint(zipInAddress(o.label));
      const ofTown = town ? townPoint(town, stateOf(o)) : null;
      const exact = coords?.get(o.label);
      if (fine && !exact) {
        const rough = own ?? ofTown;
        const far = rough ? miles(rough, ref) : null;
        // Far enough that the town's own position settles it; otherwise it cannot be judged.
        // rule4-ok: a place rule with no distance said is the place itself: his rule's own words, not a record value
        if (far == null || far <= NEAR_MILES + (rule.rule === "within" ? rule.miles ?? 0 : 0)) { unplaced.add(o.label); continue; }
      }
      if (rule.rule === "within") {
        const p = own ?? ofTown;
        if (!p) { unplaced.add(o.label); continue; }
        const d = miles(p, ref);
        // rule4-ok: a place rule with no distance said is the place itself: his rule's own words, not a record value
        if (d > (rule.miles ?? 0)) {
          if (!r.excludedBy) r.excludedBy = `location is ${town ?? "outside the area"}, ${d.toFixed(1)} miles from ${rule.of}, and ${name} was asked`;
          towns.set(town ?? "no town stated", (towns.get(town ?? "no town stated") ?? 0) + 1);
        }
        continue;
      }
      const side = rule.rule.slice(4, -3) as Side;
      // The named town itself is never on a side of itself.
      if (town && placeKey(town) === placeKey(rule.of)) continue;
      // By the town for a rule about a town; by the listing's own point for a rule about an address.
      const p = fine ? own ?? ofTown : ofTown ?? own;
      if (!p) { unplaced.add(o.label); continue; }
      if (onSide(p, ref, side)) {
        if (!r.excludedBy) r.excludedBy = `location is ${town ?? "a place"} ${side} of ${rule.of}, which they do not want`;
        towns.set(town ?? "no town stated", (towns.get(town ?? "no town stated") ?? 0) + 1);
      }
    }
    const named = Array.from(towns.entries()).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} (${n})`);
    out.said.push(named.length
      ? `By the map, "${name}" rules out ${named.join(", ")}.`
      : `By the map, "${name}" rules out none of these listings.`);
  }
  out.unplaced = Array.from(unplaced);
  if (out.unplaced.length) out.said.push(`${out.unplaced.length} listing${out.unplaced.length === 1 ? "" : "s"} could not be placed on the map closely enough for this (no town or ZIP stated, or no point of its own yet near an address) and ${out.unplaced.length === 1 ? "was" : "were"} left in: ${out.unplaced.join("; ")}.`);
  return out;
}

/**
 * A RENT THAT CANNOT BE RIGHT (Improvement 26).
 *
 * Exports carry rents like $0.17 a foot a month for industrial in San Carlos and $0.63 for
 * office in Palo Alto (a yearly figure, or a typo), and they ranked FIRST as the best price and
 * led surveys with no word. A rent under three tenths of the file's middle rent is doubted:
 * the listing is not ranked on rent or monthly cost, it keeps its figure where it is shown,
 * and the reply names it. Needs five priced listings to know what the middle is.
 */
export function doubtfulRents(options: ComparableOption[]): Map<string, { rent: number; middle: number }> {
  const rentOf = (o: ComparableOption) => asNum(o.attributes.rentPerSfMin) ?? asNum(o.attributes.rentPerSf);
  const out = new Map<string, { rent: number; middle: number }>();
  // The one rule (doubtfulRent.ts), the same one query_records and the snapshot read.
  const middle = rentMiddle(options.map(rentOf));
  if (middle == null) return out;
  for (const o of options) {
    const r = rentOf(o);
    if (r != null && isDoubtfulRent(r, middle)) out.set(o.label, { rent: r, middle });
  }
  return out;
}

/** Why a listing with a doubtful rent is out: said once, by doubtfulLine, never in the ruled-out list (item 76). */
export const DOUBTFUL_OUT = "its rent is far below the rest of the file, probably a misread";
export const isDoubtfulOut = (why: string | undefined): boolean => why === DOUBTFUL_OUT;

/**
 * The doubtful rents he KEEPS (item 76): the listings Claude passed in keepRent, by listing id or
 * address exactly as listed. Kept, a rent is his to stand by: it is ranked on its figure and goes on
 * a survey. Returns the doubtful map without them. Pure.
 */
export function withoutKept<T>(doubtful: Map<string, T>, options: ComparableOption[], keep: unknown): Map<string, T> {
  const ids = listingIdsOf(keep);
  if (!ids.length || !doubtful.size) return doubtful;
  const out = new Map(doubtful);
  for (const o of options) {
    if (ids.some((k) => k === o.attributes.listingId || sameHeading(k, o.label))) out.delete(o.label);
  }
  return out;
}

/**
 * A RANGE IS TAKEN OVER THE ROWS STILL IN PLAY (the desk, 10-06: "best of these" on price went to a
 * row a must-have had ruled out, and every fit was measured against it). The ranking is run once to
 * learn which rows every rule rules out (none of those rules reads a score), then again with each
 * criterion's range over the rows left, the fits and the close ones. The rows ruled out are the same
 * rows, with the same reasons, both times.
 */
function inPlayRanked<T>(rank: (inPlay?: ReadonlySet<string>) => T, rowsOf: (t: T) => Array<{ option: ComparableOption; excludedBy?: string }>): T {
  const first = rowsOf(rank());
  return rank(new Set(first.filter((r) => !r.excludedBy).map((r) => r.option.label)));
}

/**
 * Scores the options with doubtful rents left out, and hands back the real listings. A listing whose
 * rent is doubtful is ruled out (item 76, the test lane 10-05: the "best 5" survey carried the $0.35
 * row the ranking itself flagged, and its cover note read "$0.35 to $1.98 /SF/MO NNN"), unless he
 * keeps it (withoutKept). The audit checks it need by need instead (`ruleOut` false).
 */
function scoreWithoutDoubtful(options: ComparableOption[], criteria: Criterion[], doubtful: Map<string, unknown>, ruleOut = true, /** The rows still in play after every rule (inPlayRanked): only they set the ranges. */ inPlay?: ReadonlySet<string>) {
  // The move-in date (Improvement 27): scored as whether each space is free by it, and a
  // late one ruled out in words when the date is a must-have. Shared by the ranking and
  // the survey, so the two never disagree about a date.
  const mi = moveInOf(criteria as Array<Criterion & { by?: string }>);
  const moved = withMoveIn(options, criteria as Array<Criterion & { by?: string }>);
  const blank = { rentPerSf: null, rentPerSfMin: null, rentPerSfMax: null, monthlyBudget: null };
  // A price that can stretch rules out only past the stretch; between the cap and it is close (settlePrice).
  // The price is scored on its range alone, so a lower price under the cap is the stronger one (the
  // test lane, 10-06: under a must-have cap every row met it and read "strongest on price" alike);
  // the cap and the stretch are applied by settlePrice.
  const engine = moved.criteria.map((c) => (c.attribute === "salePrice" ? { ...c, required: undefined, mustHave: false } : c));
  const result = scoreOptions(
    moved.options.map((o) => (doubtful.has(o.label) ? { ...o, attributes: { ...o.attributes, ...blank } } : o)),
    engine,
    { inPlay },
  );
  const real = new Map(options.map((o) => [o.label, o]));
  for (const r of result.ranked) r.option = real.get(r.option.label) ?? r.option;
  settlePrice(result.ranked, criteria);
  { const kept = result.ranked.filter((r) => !r.excludedBy), out = result.ranked.filter((r) => r.excludedBy); result.ranked.splice(0, result.ranked.length, ...kept, ...out); }
  // The price is scored as a number; its note is said as money (the strengths line read "price (3150000)").
  for (const r of result.ranked) {
    const p = asNum(r.option.attributes.salePrice);
    if (p == null) continue;
    for (const c of r.contributions) if (c.criterion === "price" && c.note?.startsWith(String(p))) c.note = fmtMoney(p) + c.note.slice(String(p).length);
  }
  if (mi) settleMoveIn(result.ranked, mi);
  settleStatedCounts(result.ranked, criteria);
  if (ruleOut && doubtful.size) {
    for (const r of result.ranked) if (!r.excludedBy && doubtful.has(r.option.label)) r.excludedBy = DOUBTFUL_OUT;
    const kept = result.ranked.filter((r) => !r.excludedBy);
    const out = result.ranked.filter((r) => r.excludedBy);
    result.ranked.splice(0, result.ranked.length, ...kept, ...out);
  }
  return result;
}

/**
 * A BUYER'S PRICE CAP, SAID AS ONE (the A1 bridge run, 10-06: a $3,546,000 listing ranked second against
 * a $3.2M cap). A listing over the cap and within the stretch Claude passed is kept, close and not a fit
 * (`overPriceCap` says why); one ruled out on price says its price and the cap. Mutates the rows.
 */
export function settlePrice<R extends { option: ComparableOption; excludedBy?: string }>(ranked: R[], criteria: Criterion[]): void {
  const c = criteria.find((x) => x.attribute === "salePrice") as ReadCriterion | undefined;
  const cap = c && typeof c.required === "number" ? c.required : null;
  if (!c || cap == null) return;
  for (const r of ranked) {
    const p = asNum(r.option.attributes.salePrice);
    if (p == null) {
      // A must-have price the listing does not give: unverified, so close and never a fit (as the scorer marks a must it cannot read).
      if (c.mustHave && !r.excludedBy) {
        const u = ((r as R & { unverified?: string[] }).unverified ??= []);
        // parse-only: a label in our own list of unverified labels
        if (!u.includes(c.label)) u.push(c.label);
        // And below every listing that states its price and meets the cap (scoring.ts unstated), as any must not stated.
        const x = r as R & { unstated?: number };
        x.unstated = (x.unstated ?? 0) + 1;
      }
      continue;
    }
    if (r.excludedBy || p <= cap) continue;
    if (c.mustHave && p > (c.stretchTo ?? cap)) {
      r.excludedBy = `its asking price, ${fmtMoney(p)}, is over the ${fmtMoney(cap)} cap${c.stretchTo != null ? ` and the stretch to ${fmtMoney(c.stretchTo)}` : ""}`;
    } else if (c.mustHave) {
      (r as R & { overPriceCap?: string }).overPriceCap = `its asking price, ${fmtMoney(p)}, is over the ${fmtMoney(cap)} cap, within the stretch to ${fmtMoney(c.stretchTo ?? p)}`;
    }
  }
}

/**
 * THE USES THAT FIT, AS CLAUDE NAMED THEM (item 78, the test lane 10-05: a client who needs office got
 * four flex listings ranked above the one office space, because a file mixing uses was ranked whole).
 * `uses` are Space Use values exactly as his rows write them, chosen by Claude for the client's need;
 * a row whose own Space Use is written otherwise is ruled out, with it. A row that states none stays.
 * Equality only (case and spacing aside): no word decides what a use means. Mutates.
 */
export function ruleOutUses<T extends { option: ComparableOption; excludedBy?: string }>(
  ranked: T[], uses: unknown,
  /** The client's own use on the search, when it has one: the reason then names it ("its use is Distribution, not flex or R&D"). */
  clientUses?: readonly string[],
): void {
  const want = listArg(uses).map((u) => u.trim()).filter(Boolean);
  if (!want.length) return;
  const theirs = (clientUses ?? []).map((u) => u.trim()).filter(Boolean);
  for (const r of ranked) {
    if (r.excludedBy) continue;
    const own = ownUse(r.option);
    if (own && !want.some((u) => sameHeading(u, own))) r.excludedBy = theirs.length ? `its use is ${own}, not ${eitherOf(theirs)}` : `space use is ${own}, not ${eitherOf(want)}`;
  }
}

/** "a", "a or b", "a, b or c". Pure. */
const eitherOf = (xs: readonly string[]): string => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
/** A row's own Space Use, as its file writes it ("" when it states none). Pure. */
const ownUse = (o: ComparableOption): string => (typeof o.attributes.spaceUse === "string" ? o.attributes.spaceUse.trim() : "");

/**
 * HOW ONE LISTING'S OWN USE STANDS AGAINST THE CLIENT'S, as one number: 1 it fits, 0 it is another use,
 * 0.5 it states none or is not yet matched. The same verdicts ruleOutUses and holdToClientUse give a
 * row (Claude's `uses` exactly as written, else the client's uses and Claude's kinds, else the
 * stored-kind table when it can decide), so the listing of a building that is looked at is one the
 * rules would keep, when it has one. With no use on the search every listing is 1. Pure.
 */
export function useFitOf(own: string, clientUses: readonly string[] | undefined, kinds: readonly string[] | undefined, uses: unknown): number {
  const named = listArg(uses).map((u) => u.trim()).filter(Boolean);
  const theirs = Array.from(new Set((clientUses ?? []).map((u) => u.trim()).filter(Boolean)));
  if (!named.length && !theirs.length) return 1;
  if (!own) return 0.5;
  if (named.length) return named.some((u) => sameHeading(u, own)) ? 1 : 0;
  const typed = (kinds ?? []).map((k) => k.trim()).filter(Boolean);
  if ([...theirs, ...typed].some((u) => sameHeading(u, own))) return 1;
  const accepted = new Set([...typed, ...theirs].map((k) => spaceKindOf(k).kind).filter((k): k is NonNullable<typeof k> => !!k));
  const decidable = typed.length ? typed.every((k) => !!spaceKindOf(k).kind) : theirs.every((u) => !!spaceKindOf(u).kind);
  const k = spaceKindOf(own).kind;
  if (k && accepted.has(k)) return 1;
  return k && decidable ? 0 : 0.5;
}

/** What a row that states no use misses, against a client's use (a must): it is close, never a fit. */
export const USE_UNSTATED = "its use";

/**
 * THE CLIENT'S USE IS A MUST (the test lane, 10-07: a client who must have flex or R&D got one fit,
 * a listing its own file calls distribution; an office client got flex before that). The use on the
 * search is what the space must be used for, so every row is held to it:
 *   its Space Use is one of the client's uses, or one of Claude's typed kinds (equality)  stays
 *   its Space Use is a kind on the stored-kind table (kindOf, exact lookup) that the client's
 *     uses or Claude's kinds come to                                                    stays
 *   that kind is another one, and Claude's kinds (or else the client's uses) are all on
 *     the table, so the table decides                                                   ruled out, "its use is X, not Y"
 *   it states no use                                                                    close, "its listing does not give its use"
 *   anything else: a use the table does not know, against a use it cannot decide        close, never a fit, and named
 *     for Claude to classify (the values that fit, as written)
 * With Claude's `uses` passed, ruleOutUses has already ruled out every stated value outside them, so
 * only a row with no use is left to mark. No word is read for a meaning. Mutates; returns the file
 * values Claude has still to classify, each with how many rows write it.
 */
export function holdToClientUse<T extends { option: ComparableOption; excludedBy?: string }>(
  ranked: T[], clientUses: readonly string[] | undefined, kinds: readonly string[] | undefined, uses: unknown,
): Map<string, number> {
  const unclassified = new Map<string, number>();
  const theirs = Array.from(new Set((clientUses ?? []).map((u) => u.trim()).filter(Boolean)));
  if (!theirs.length) return unclassified;
  const named = listArg(uses).map((u) => u.trim()).filter(Boolean);
  const typed = (kinds ?? []).map((k) => k.trim()).filter(Boolean);
  const accepted = new Set([...typed, ...theirs].map((k) => spaceKindOf(k).kind).filter((k): k is NonNullable<typeof k> => !!k));
  // Claude's kinds are its mapping of the use onto the table; with none, the client's own uses must all be on it.
  const decidable = typed.length ? typed.every((k) => !!spaceKindOf(k).kind) : theirs.every((u) => !!spaceKindOf(u).kind);
  for (const r of ranked) {
    if (r.excludedBy) continue;
    const own = ownUse(r.option);
    const row = r as T & { useMiss?: string };
    if (!own) { row.useMiss = USE_UNSTATED; continue; }
    if (named.length) continue;
    if ([...theirs, ...typed].some((u) => sameHeading(u, own))) continue;
    const k = spaceKindOf(own).kind;
    if (k && accepted.has(k)) continue;
    if (k && decidable) { r.excludedBy = `its use is ${own}, not ${eitherOf(theirs)}`; continue; }
    row.useMiss = `its use, ${own}, is not yet matched to ${eitherOf(theirs)}`;
    unclassified.set(own, (unclassified.get(own) ?? 0) + 1);
  }
  return unclassified;
}


/**
 * ONE VERDICT PER ROW FOR A COUNTED MUST (dock doors, parking, clear height), from what the cell
 * says as Claude gave its meaning (ColumnMap.meanings). Item 3, 10-05: a must-have dock with no
 * figure let a row whose dock cell is "none" (Claude: 0) through as a pass, the audit said it
 * "meets" with 0, and the row named "yes" was "still to confirm" though the file says it has one.
 *   0 under a must                     ruled out (the file states none)
 *   "yes" (has it, count unsaid)       meets a must of one or with no figure; above one, to confirm
 *   not stated (no figure, no meaning) to confirm, never ruled out (scoreOptions already says so)
 * The ranked list, the ruled-out list and the "to confirm" list all read this one verdict.
 */
export function settleStatedCounts<R extends { option: ComparableOption; excludedBy?: string; unverified?: string[]; contributions?: Array<{ criterion: string; note?: string }> }>(
  ranked: R[], criteria: Criterion[],
): R[] {
  const musts = criteria.filter((c) => c.mustHave && c.direction === "higher" && !c.attribute.startsWith("feature:"));
  if (!musts.length) return ranked;
  for (const r of ranked) {
    for (const c of musts) {
      const raw = r.option.attributes[c.attribute];
      const bar = asNum(c.required);
      if (typeof raw === "number" && raw <= 0 && (bar == null || bar > 0)) {
        if (!r.excludedBy) r.excludedBy = `${c.label}: none in the export, and ${c.label} ${bar != null ? `(at least ${bar}) ` : ""}is a must`;
        if (r.unverified) r.unverified = r.unverified.filter((l) => l !== c.label);
        continue;
      }
      if (r.option.attributes[`_meant:${c.attribute}`] === "yes" && (bar == null || bar <= 1)) {
        if (r.unverified) r.unverified = r.unverified.filter((l) => l !== c.label);
        for (const x of r.contributions ?? []) if (x.criterion === c.label) x.note = `has ${c.label}, the count not given`;
      }
    }
    if (r.unverified && !r.unverified.length) delete r.unverified;
  }
  const kept = ranked.filter((r) => !r.excludedBy);
  const out = ranked.filter((r) => r.excludedBy);
  ranked.splice(0, ranked.length, ...kept, ...out);
  return ranked;
}

/** The line the owner reads about doubted rents: which, and why. */
export function doubtfulLine(doubtful: Map<string, { rent: number; middle: number }>, suffix = ""): string | null {
  if (!doubtful.size) return null;
  const all = Array.from(doubtful.entries());
  const named = all.map(([label, d]) => `${label} at ${fmtRate(d.rent)}${suffix}`).join("; ");
  const middle = fmtRate(all[0][1].middle);
  return `${all.length} listing${all.length === 1 ? " quotes" : "s quote"} a rent far below the rest of the file ` +
    `(${named}; the middle of the file is ${middle}${suffix}), probably a yearly figure or a typo, ` +
    `so ${all.length === 1 ? "it is" : "they are"} left out of the ranking and any survey. Say to keep ${all.length === 1 ? "it" : "one"} and it is ranked on its rent.`;
}

/**
 * THE POINTS THE PLACE RULES JUDGE BY, for every caller that applies them. The ranking read each
 * listing's own point; the survey, the client page and the audit did not, so a rule about an
 * address left in every listing within three miles there, a distance was measured from the
 * ZIP's middle, and listings the ranking had ruled out came back on the survey (found by
 * review, 10-01). Read only when the search has a place rule. A failed read is thrown: a rule is never left unapplied in silence.
 */
export async function pointsForRules(businessId: number, options: ComparableOption[], area: PlaceRule[] | undefined): Promise<Map<string, Point> | undefined> {
  if (!area?.length) return undefined;
  return pointsByLabel(options, await listingPoints(businessId));
}

/**
 * The requirement's shortlist, as ONE computation shared by scoring and the survey.
 *
 * Live break this exists for: "make the survey" built a 478-property "shortlist" from
 * the whole export while "score the options" had just ruled out 382 of them, two
 * answers about the same client from two different sums. The survey must carry what
 * scoring kept, in scoring's order, or the two tools contradict each other.
 * Returns null when no requirement (or none that parses): the caller decides what an
 * unfiltered survey should do.
 */
export function shortlistAgainstRequirement(
  options: ComparableOption[],
  rentUnit: "year" | "month" | undefined,
  /** The client's needs as read (from the typed columns, or a document's own copy). */
  reading: ReadRequirement | null,
  /** Each listing's own point, for the place rules: the same points the ranking judged by (pointsForRules). */
  coords: Map<string, Point> | undefined,
  /** The doubtful rents he keeps (keepRent: listing ids or addresses), item 76. */
  keep: unknown,
  /** What each of his bases means (basisMeaning.ts basisMeaningsOf). */
  meanings: BasisMeanings,
  /** Today on the business's own calendar (resolveOptions). */
  today: Date,
): { kept: ComparableOption[]; excluded: number; doubted: Array<{ label: string; rent: number }>; unconfirmed: Array<{ label: string; musts: string[] }> } | null {
  if (!reading) return null;
  const req = reading;
  if (!req.criteria.length) return null;
  const criteria = req.criteria as ReadCriterion[];
  // The rents are doubted AFTER each building's listing is chosen (resolveOptions): the listing
  // chosen can be another row than the first, and a typo-low rent on it must still be doubted.
  const resolved = resolveOptions(options, criteria, rentUnit, true, undefined, meanings, today);
  const doubtful = withoutKept(doubtfulRents(options), options, keep);
  const result = inPlayRanked((inPlay) => {
    const result = scoreWithoutDoubtful(options, req.criteria as Criterion[], doubtful, true, inPlay);
    for (const r of result.ranked) {
      const rr = r as { excludedBy?: string };
      // Same rule as scoring: a structure difference (gross vs NNN) is a named fact,
      // never an arithmetic exclusion.
      if (rr.excludedBy?.startsWith("rent per square foot") && resolved.structureNotes.has(r.option.label)) {
        // A late move-in still rules it out (Improvement 27).
        rr.excludedBy = (r as { moveInLate?: string }).moveInLate;
      }
    }
    ruleOutOfArea(result.ranked as Array<{ option: ComparableOption; excludedBy?: string }>, resolved, criteria.find(c => c.attribute === "location"));
    ruleOutExcluded(result.ranked as Array<{ option: ComparableOption; excludedBy?: string }>, resolved, req.exclusions);
    ruleOutByArea(result.ranked as Array<{ option: ComparableOption; excludedBy?: string }>, resolved, req.area, coords);
    return result;
  }, (x) => x.ranked);
  const keptRows = orderKept(result.ranked, resolved);
  const kept = keptRows.map(r => r.option);
  // The kept ones whose listing does not state a must-have (scoring's "unverified"): a ranking lists what to check on
  // them; a survey, which a client reads, does not carry them (the desk's A, 10-12).
  const unconfirmed = keptRows.filter((r) => (r as { unverified?: string[] }).unverified?.length).map((r) => ({ label: r.option.label, musts: (r as { unverified?: string[] }).unverified! }));
  const excluded = result.ranked.filter(r => (r as { excludedBy?: string }).excludedBy).length;
  // Ruled out for a doubtful rent alone, said apart from the rest (item 76).
  const doubted = result.ranked.filter((r) => isDoubtfulOut((r as { excludedBy?: string }).excludedBy)).map((r) => ({ label: r.option.label, rent: doubtful.get(r.option.label)!.rent }));
  return { kept, excluded, doubted, unconfirmed };
}

/**
 * A ranked row's facts as the export states them: size, asking rent or "no rent listed", the
 * lease structure, when it is free (Bug 110: he asked for the asking rent on every option; eight
 * of ten rows had none, and nothing said so). Never a figure the file does not carry.
 */
/** A space as a line names it: its own words when they carry one ("Suite 1942", "Unit 4B"), else "space P 1st 1942". Format only. Pure. */
export function spaceSaid(space: string): string {
  const t = space.trim();
  return sayUnit(t) === t ? t : `space ${t}`;
}

export function rowFacts(a: Record<string, unknown>, rentUnit: "year" | "month" | undefined, /** A purchase search (a price on it): the asking price, or "no price listed", in place of the rent. */ purchase = false): string {
  const unitSfx = rentUnit === "year" ? "/SF/yr" : rentUnit === "month" ? "/SF/mo" : "/SF";
  const money = (n: number) => `$${n.toFixed(2)}`;
  const parts: string[] = [];
  // WHICH SPACE (Bug 400, the bridge's full Flow 1, 10-07: the listing row held its suite and the line said
  // only "one of 3 listings at this address"): the space as its row names it, first.
  if (typeof a.space === "string" && a.space.trim()) parts.push(spaceSaid(a.space));
  const smin = asNum(a.sizeSfMin) ?? asNum(a.sizeSf);
  const smax = asNum(a.sizeSfMax) ?? smin;
  if (smin != null) parts.push(smax != null && smax !== smin ? `${smin.toLocaleString("en-US")} to ${smax.toLocaleString("en-US")} SF` : `${smin.toLocaleString("en-US")} SF`);
  const rmin = asNum(a.rentPerSfMin) ?? (typeof a.rentPerSf === "number" ? a.rentPerSf : null);
  const rmax = asNum(a.rentPerSfMax) ?? rmin;
  // A sale listing's asking price (the A1 bridge run, 10-06: "no rent listed" on every row of a for-sale sheet).
  const price = asNum(a.salePrice);
  if (price != null) parts.push(`${priceWithPerSf(price, a)} asking`);
  else if (purchase) parts.push("no price listed");
  // The broker's asking rate, filled where the export had none, is said as the broker's (the test lane, 10-14).
  // parse-only: a typed field key in a typed list
  const brokers = Array.isArray(a.brokerSaid) && a.brokerSaid.includes("rentPerSf") ? " per the listing broker" : "";
  if (rmin != null) parts.push(rmax != null && rmax !== rmin ? `${money(rmin)} to ${money(rmax)}${unitSfx}` : `${money(rmin)}${unitSfx}${brokers}`);
  else if (price == null && !purchase) parts.push("no rent listed");
  // The lease structure as printed, and the basis Claude typed for it when the printed words are not it ("Triple Net (NNN)").
  const printed = typeof a.leaseStructure === "string" ? a.leaseStructure.trim() : "";
  const basis = typeof a._basis === "string" ? a._basis.trim() : "";
  if (printed) parts.push(basis && !sameHeading(basis, printed) ? `${printed} (${basis})` : printed);
  else if (basis) parts.push(basis);
  // When it is free, in the export's own words (Improvement 27).
  if (typeof a.availability === "string" && a.availability) parts.push(`free ${a.availability}`);
  // The lease type and the term, as the file writes them (Improvement 101): no word turns a cell into "sublet".
  const leaseType = typeof a.leaseType === "string" && a.leaseType.trim() ? a.leaseType.trim() : "";
  if (typeof a.leaseTerm === "string" && a.leaseTerm) parts.push(`${leaseType ? `${leaseType}, ` : ""}term ${a.leaseTerm}`);
  else if (leaseType) parts.push(leaseType);
  // A building listed more than once (Bug 130): these are one listing's facts, and there are others.
  const here = asNum(a.listingsHere);
  // ROWS THAT NAME THEIR OWN SPACE ARE SPACES, NOT LISTINGS (the owner's ranking of a report, 10-09: "one of 2 listings
  // at this address" on a building with one listing and two spaces). By what the rows are; no word is read.
  if (here != null && here > 1) parts.push(`one of ${here} ${a.spacesHere ? "spaces" : "listings"} at this address`);
  return parts.join(" · ");
}





// ── The tool itself ─────────────────────────────────────────────────────────────

/**
 * EVERY MARKET EXPORT ON FILE, AS ITS TYPED ROWS (G3.14b, 10-17): each upload Claude named a market export, newest first,
 * with when it arrived, its content hash, the columns Claude named for it, and its readings as the reading's store types
 * them. No file's text is read here: the import read it once (listingsTable.ts). "Has anything new come up since last
 * week" compares the newest with the one before it (marketWork.ts).
 */
type OnFile = { id: number; fileName?: string | null; createdAt?: Date | string | null; contentHash?: string | null; kind?: string | null; charCount?: number | null };
export type MarketExport = { id: number; fileName: string; createdAt: Date | string | null; contentHash: string | null; readings: MarketRow[]; columns: ColumnMap | null };

/** The market exports among these documents, in their order, each with its readings and its columns. Pure. */
export function marketExportsFrom(docs: OnFile[], readings: MarketRow[], maps: Map<number, ColumnMap>): MarketExport[] {
  const byDoc = new Map<number, MarketRow[]>();
  // A reading he stated in chat is no export's.
  for (const r of readings) if (r.documentId != null) byDoc.set(r.documentId, [...(byDoc.get(r.documentId) ?? []), r]);
  return docs.filter((d) => kindOf(d) === "market_export" && ((d.charCount == null || Number(d.charCount) > 0) || byDoc.has(d.id)))
    // rule4-ok: the words of a line when its name is not on file, said as such; not a record's value
    .map((d) => ({ id: d.id, fileName: d.fileName ?? "the export", createdAt: d.createdAt ?? null, contentHash: d.contentHash ?? null, readings: byDoc.get(d.id) ?? [], columns: maps.get(d.id) ?? null }));
}

/** Every market export on file. A failed read is thrown, never an empty list (G8, 10-17): the same as marketExportsStrict. */
export async function marketExports(businessId: number, opts: ExportsRead = {}): Promise<MarketExport[]> {
  return marketExportsStrict(businessId, opts);
}

/**
 * WHAT OF THE EXPORTS A CALLER READS (fix 4, the owner's go 10-21: every reading of the account was read with every cell for each
 * of these): `names`, the exports of these file names only; `cells: false`, each reading's typed facts without the file's cells
 * (for a caller that reads no cell: its options, its counts, its listings).
 */
export type ExportsRead = { names?: string[]; cells?: boolean };

/**
 * THE STRICT READERS (Bug 164): for a tool that TELLS THE OWNER what is on file. They throw where
 * marketExports and latestExport answer "none", so a failed read is said as a fault of ours
 * (couldNotReadExports) and never as "I do not have a market export".
 */
export async function marketExportsStrict(businessId: number, opts: ExportsRead = {}): Promise<MarketExport[]> {
  // ONLY THE EXPORTS' OWN READINGS (fix 4): marketExportsFrom keeps each export with the readings of its own upload alone, so the
  // exports (by name, when named) are found first and only their readings are read; a reading of any other upload was read for nothing.
  const [heads, maps] = await Promise.all([exportHeads(businessId), columnMapsOf(businessId)]);
  // parse-only: a file name in a typed list of file names. rule4-ok: the words of a line when its name is not on file, said as such
  const docs = (heads as OnFile[]).filter((d) => kindOf(d) === "market_export" && (!opts.names || opts.names.includes(d.fileName ?? "the export")));
  const readings = docs.length ? await marketReadings(businessId, docs.map((d) => d.id), opts.cells === false ? { cells: false } : {}) : [];
  return marketExportsFrom(docs, readings, maps);
}

/**
 * A FILE'S OWN TOWN COLUMN ONLY (G3.14b): a reading keeps the town worked out from its ZIP as its town; an export read as
 * itself states a town only when it has a town column, as its own reading always did (the ZIP says the rest). Mutates.
 */
function withFileTowns<O extends ComparableOption>(options: O[], hasTownColumn: boolean): O[] {
  if (hasTownColumn) return options;
  for (const o of options) { delete o.attributes.city; for (const l of o.otherListings ?? []) delete (l as Record<string, unknown>).city; }
  return options;
}

const parsedCache = new WeakMap<MarketExport, ParsedExport>();
/**
 * AN EXPORT'S LISTINGS, FROM ITS TYPED ROWS (G3.14b): each building one option, its further listings (another space, the
 * same building listed again) on `otherListings`, rents per SF per month whatever the file quoted, every listing's own id.
 * A file whose columns were never named has none (NOT_NAMED); one named with no listing under its headings, NO_LISTINGS.
 * Never reads the file's text. Pure.
 */
export function parsedOf(e: MarketExport): ParsedExport {
  const had = parsedCache.get(e);
  if (had) return had;
  // Each reading under its listing's own #id, the one query_records gives and every listing tool takes.
  const rows = e.readings;
  const named = new Set(Object.values(e.columns ?? {}).filter((v): v is string => typeof v === "string").map((h) => h.trim().toLowerCase()));
  const headings = Array.from(new Set(rows.flatMap((r) => (r.fields.row ?? []).map(([h]) => h))));
  const out: ParsedExport = !rows.length
    ? { options: [], unmapped: [], problem: e.columns?.address ? NO_LISTINGS : NOT_NAMED }
    : {
      options: withFileTowns(buildingsOfRows(rows.map((r) => ({ id: String(r.listingId), fileName: r.fileName ?? e.fileName, fields: r.fields, propertyKey: r.propertyKey }))), !!e.columns?.town),
      unmapped: headings.filter((h) => h && !named.has(h.trim().toLowerCase())),
      rows: rows.length,
      rentUnit: "month",
      ...(rows.some((r) => r.fields.rentUnit === "year") ? { perYearConverted: true } : {}),
      ...(e.columns?.sale ? { sale: true as const } : {}),
    };
  parsedCache.set(e, out);
  return out;
}

/** Said by a tool whose read of his exports failed: what was not done because of it. */
export const couldNotReadExports = (so: string): string =>
  notDone(`I could not read your exports just now, so ${so}. That is a fault on our side, not a fact about your files. Try again in a moment.`);

/** Said when the records could not be read: our fault, never a claim about his files, and nothing written. */
export const COULD_NOT_READ = "I could not read your records just now, so nothing was scored and nothing was changed. That is a fault on our side, not a fact about your files. Try again in a moment.";

/**
 * The day an export speaks for: "30 Days" in its Occupancy column counts from when it was
 * pulled, which is when it came in, not from today (Improvement 27).
 */
export function exportAsOf(exp: { createdAt?: Date | string | null } | null | undefined): Date {
  const t = exp?.createdAt ? new Date(exp.createdAt).getTime() : NaN;
  return Number.isFinite(t) ? new Date(t) : new Date();
}










/**
 * THE TOWN A LISTING HAS ON FILE, WHICHEVER ROW HOLDS IT (the test lane, 10-07: "1470 Marrowfield St"
 * was ranked with no town). A building or listing read from several rows took the first row's facts
 * only, so when that row's report left the city blank and another row of the same place gave it, the
 * town was dropped. The kept row takes the town (and ZIP) another row of the same place states, when
 * it states none itself; a town it states is never replaced. Mutates `kept`.
 */
export function fillPlace(kept: Record<string, unknown>, other: Record<string, unknown>): void {
  const blank = (v: unknown) => v == null || String(v).trim() === "";
  if (blank(kept.city) && !blank(other.city)) kept.city = other.city;
  if (blank(kept.postcode) && !blank(other.postcode)) kept.postcode = other.postcode;
}


/**
 * HIS LISTING ROWS AS BUILDINGS TO RANK (the realtor's run, 10-05). Every row query_records counts
 * is read; a building in several rows (two suites, or the same space in several files) is one option
 * carrying each other row as its own listing, so the ranking stands it on the listing that fits
 * (listingThatFits) and every map keyed by label holds one building. Pure.
 */
export function buildingsOfRows(rows: Array<{ id: string; fileName: string; fields: ListingFields; propertyKey?: string }>): Array<ComparableOption & { file: string; also: string[] }> {
  const byKey = new Map<string, ComparableOption & { file: string; also: string[] }>();
  for (const r of rows) {
    const o = optionOfListing(r);
    // Two spaces at one address are two listings (spaceKey) and one building to rank.
    // Its building by the one identity rule (identity.ts), from its fields: a key kept before RC1 spells its building another way.
    const key = buildingKeyOf(identityOf(r.fields as Record<string, unknown>)) || propertyKey(o);
    const had = byKey.get(key);
    if (!had) { byKey.set(key, { ...o, also: [] }); continue; }
    fillPlace(had.attributes, o.attributes);
    (had.otherListings ??= []).push({ ...o.attributes });
    had.attributes.listingsHere = 1 + had.otherListings.length;
    if (namesSpace(had.attributes) || had.otherListings.some(namesSpace)) had.attributes.spacesHere = 1;
    // parse-only: a file name in our own list
    if (r.fileName !== had.file && !had.also.includes(r.fileName)) had.also.push(r.fileName);
  }
  return Array.from(byKey.values());
}

/**
 * ONE ROW PER LISTING AMONG THE ONES CLAUDE CHOSE (Flow 1, 10-06: 6099 Pemberton Way was ranked first
 * and second, the same space read from two reports). A row whose stored listing key (listingRows.ts: address,
 * ZIP and what its row states of its space) is that of a row kept from ANOTHER file is that listing again: it is not ranked twice, and the kept row says where else it
 * is listed. Two spaces at one address stay two rows, and two rows of one file are the file's own and
 * both stay. Returns the rows kept, in the order passed, and how many listings are in more than one file. Pure.
 */
export function oneRowPerListing<T extends ComparableOption & { file: string; listingKey?: string }>(listings: T[]): { kept: Array<T & { also: string[] }>; shared: number } {
  const byKey = new Map<string, T & { also: string[] }>();
  const kept: Array<T & { also: string[] }> = [];
  let shared = 0;
  for (const o of listings) {
    const key = o.listingKey ?? o.id;
    const had = byKey.get(key);
    if (had && had.file !== o.file) {
      fillPlace(had.attributes, o.attributes);
      // parse-only: a file name in our own list
      if (!had.also.includes(o.file)) { had.also.push(o.file); if (had.also.length === 1) shared++; }
      continue;
    }
    const row = { ...o, also: [] as string[] };
    if (!had) byKey.set(key, row);
    kept.push(row);
  }
  return { kept, shared };
}

/**
 * The same rule over any list whose items may each stand for a listing (a survey's rows, a stored
 * survey's properties): an item whose listing (optionOf) is a listing kept from ANOTHER file is left
 * out; an item with no listing (null) is kept as it is. Order kept. Pure.
 */
export function oneOfEachListing<T>(items: T[], optionOf: (t: T) => (ComparableOption & { file: string; listingKey?: string }) | null | undefined): T[] {
  const fileOf = new Map<string, string>();
  return items.filter((t) => {
    const o = optionOf(t);
    if (!o) return true;
    const key = o.listingKey ?? o.id;
    const had = fileOf.get(key);
    if (had == null) { fileOf.set(key, o.file); return true; }
    return had === o.file;
  });
}

/** The reports the Market Report Reader is still reading, each with the listings kept so far ([] when none, or when it cannot say). */
async function stillReading(businessId: number): Promise<Array<{ fileName: string; kept: number }>> {
  try {
    const m = (await import("./marketReportReader")) as unknown as { readsInProgress?: (id: number) => unknown };
    const out = await m.readsInProgress?.(businessId);
    return Array.isArray(out) ? out.filter((r) => r && typeof r.fileName === "string").map((r) => ({ fileName: String(r.fileName), kept: Number(r.kept) || 0 })) : [];
  } catch { return []; }
}






