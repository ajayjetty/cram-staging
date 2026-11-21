/**
 * THE CLIENT PAGE (Bugs 104, 105 and 106): one client's options as a web page the broker
 * can send, the thing he makes in Gamma today.
 *
 * What went wrong before: "create a client-facing landing page for Jordan" reached the
 * generic landing page (the old landing page maker), which takes a title and nothing else. A model
 * wrote marketing copy from the business profile: none of the five properties, and his
 * office town, a freeway, "40+ years" and "various lease structures" that no record said.
 * And it was public in the same turn.
 *
 * So this page is drawn in CODE from the records and nothing else: the client's stored
 * requirement, the properties the survey chose, each read from its row in the market export.
 * No model writes a word of it, so there is nothing to invent. What a row does not state is
 * said to be unstated, next to the requirement it matters to. A map is drawn only from
 * addresses a geocoder placed; the rest are named as not on the map.
 *
 * This file is pure: the shapes, the reading of a row, and the HTML. clientPageWork.ts does
 * the reading from storage, the geocoding and the filing.
 */
import type { ComparableOption } from "../../../shared/capabilities";
import type { CheckCounts, PageFigures } from "./documentFigures";
import { APPROX_TOLERANCE, USE_KINDS_READ, type ReadCriterion } from "./requirement";
import { fits } from "../../research/scoring";
import { fitsMoveIn } from "./moveIn";
import { columnValuesOf } from "./entities/marketListing";
import { goneOfMark } from "./listingsTable";

export type ClientPageProperty = {
  address: string;
  town: string | null;
  state: string | null;
  zip: string | null;
  spaceUse: string | null;
  sfMin: number | null;
  /** THE SPACE THAT FITS (tracker 21-25 T2, TRACE item 11b): the largest contiguous size the listing states, what matching judges the
   *  client's size against; null when it states none. Said as the size, with the building's band beside it. */
  contigSf?: number | null;
  sfMax: number | null;
  rentMin: number | null;
  rentMax: number | null;
  leaseStructure: string | null;
  availability: string | null;
  /** Direct or sublet, and the term, as the export writes them (Improvement 101). Absent on a page saved before. */
  leaseType?: string | null;
  leaseTerm?: string | null;
  /**
   * The listing this property is, by its own id (query_records' market_listing #ids), the export it was read
   * from, and its floor or suite as the file writes it. A refresh from a newer export finds the
   * same listing by these, never by the building alone. Absent on a page saved before.
   */
  listingId?: string | null;
  sourceFile?: string | null;
  floor?: string | null;
  clearHeightFt: number | null;
  dockDoors: number | null;
  gradeDoors: string | null;
  yearBuilt: number | null;
  parking: number | null;
  buildingSf: number | null;
  leasingCompany: string | null;
  contact: string | null;
  contactPhone: string | null;
  lat: number | null;
  lon: number | null;
  /**
   * Each requirement: this property's stated value (null when the listing does not say), and
   * whether it meets it. A verdict is given only when the figure is stated and comparable
   * like for like; otherwise it is null and the value speaks for itself.
   */
  checks: Array<{ label: string; value: string | null; verdict?: Verdict }>;
  /** Missing from a newer export of its kind (New feature 38): the words the page shows. */
  gone?: string | null;
  /** What the listing broker last confirmed, and when (New feature 64): the line the page shows. Absent until an answer is recorded. */
  confirmed?: { at: string; line: string; /** The broker said it is no longer available: `gone` is his word, and a newer export does not undo it. */ gone?: boolean; /** The broker answered (a rate) without saying whether it is available: the line is shown grey, not as confirmed (Bug 325). */ unsaid?: boolean } | null;
};

export type ClientPageSections = {
  client: string;
  presentedBy: string;
  /** The requirement as read back to the owner (requirementRows), must-haves marked. */
  requirement: Array<{ label: string; value: string; mustHave: boolean }>;
  properties: ClientPageProperty[];
  rentUnit: "month" | "year" | null;
  /** When the market data was exported, ISO day. */
  asOf: string | null;
  /** How many of the properties are on the map. */
  placed: number;
  /** Held until the owner publishes it (Bug 106); read by the held banner and the release. */
  confidentiality: { needsOwner: boolean; said: string; releasedBy?: number; releasedAt?: string };
  /** When the export it was built from (or last brought up to date from) came in, full time. */
  sourceAt?: string;
  /** What newer exports changed on it (New feature 38), newest last. */
  updates?: Array<{ at: string; file: string; lines: string[] }>;
  /** The client's reactions from the page (New feature 39), in order; the latest per property counts. */
  reactions?: Reaction[];
};

export type Reaction = { i: number; address: string; reaction: "like" | "pass"; note: string | null; name: string | null; at: string };

/** The latest reaction to each property, by its index. */
export function latestReactions(s: Pick<ClientPageSections, "reactions">): Map<number, Reaction> {
  const out = new Map<number, Reaction>();
  for (const r of s.reactions ?? []) out.set(r.i, r);
  return out;
}

export const HELD_REASON = "A client page is shown to you before it goes live.";

export type Verdict = "meets" | "misses" | null;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * One export row as the page's property. Only what the row states; nothing filled in. Every column's value is the
 * listing contract's (columnValuesOf: each fact by its own name and type); the rent stays as the file quotes it, in the
 * page's unit. `parking` is the name pages have been saved under for the contract's parkingSpaces, and stays so they read.
 */
export function propertyFrom(
  o: ComparableOption,
  place: { town?: string | null; state?: string | null; zip?: string | null },
): Omit<ClientPageProperty, "checks" | "lat" | "lon"> {
  const a = o.attributes;
  const v = columnValuesOf(a);
  const sf = num(a.sizeSf);
  const rent = num(a.rentPerSfMin) ?? num(a.rentPerSf);
  const word = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : null);
  const figure = (k: string) => (typeof v[k] === "number" ? (v[k] as number) : null);
  return {
    address: o.label,
    town: place.town ?? word("town"),
    state: place.state ?? null,
    zip: place.zip ?? word("zip"),
    spaceUse: word("spaceUse"),
    sfMin: num(a.sizeSfMin) ?? sf,
    sfMax: num(a.sizeSfMax) ?? sf,
    contigSf: num(a.maxContigSf),
    rentMin: rent,
    rentMax: num(a.rentPerSfMax) ?? rent,
    leaseStructure: word("leaseStructure"),
    availability: word("availability"),
    leaseType: word("leaseType"),
    leaseTerm: word("leaseTerm"),
    clearHeightFt: figure("clearHeightFt"),
    dockDoors: figure("dockDoors"),
    gradeDoors: word("gradeDoors"),
    yearBuilt: figure("yearBuilt"),
    parking: figure("parkingSpaces"),
    buildingSf: figure("buildingSf"),
    leasingCompany: word("leasingCompany"),
    contact: word("contact"),
    contactPhone: word("contactPhone"),
    // The listing's own identity, when the option carries it (optionOfListing; a survey row read from its file).
    ...(str(a.listingId) ? { listingId: str(a.listingId) } : {}),
    ...(str((o as { file?: unknown }).file) ? { sourceFile: str((o as { file?: unknown }).file) } : {}),
    ...(word("floor") ? { floor: word("floor") } : {}),
    // A space marked no longer available is said so on the page, marked as his (10-23; listingsTable.ts goneOfMark).
    ...(goneOfMark(a._offMarketAs, a._offMarketOn) ?? {}),
  };
}

const commas = (n: number) => n.toLocaleString("en-US");

export function sfText(p: Pick<ClientPageProperty, "sfMin" | "sfMax" | "contigSf">): string | null {
  // The space that fits first, the building's band beside it (TRACE item 11b: "925 to 6,725 SF" where 3,300 SF fit).
  if (p.contigSf != null) { const band = sfText({ sfMin: p.sfMin, sfMax: p.sfMax }); return band && band !== `${commas(p.contigSf)} SF` ? `${commas(p.contigSf)} SF (of ${band})` : `${commas(p.contigSf)} SF`; }
  if (p.sfMin == null && p.sfMax == null) return null;
  // EMPTY MEANS UNKNOWN (build-1031 Rule 4): an end not on file is never the other end; it is said as one end only.
  if (p.sfMin == null) return `up to ${commas(p.sfMax!)} SF`;
  if (p.sfMax == null) return `from ${commas(p.sfMin)} SF`;
  return p.sfMin === p.sfMax ? `${commas(p.sfMin)} SF` : `${commas(p.sfMin)} to ${commas(p.sfMax)} SF`;
}

export function rentText(p: Pick<ClientPageProperty, "rentMin" | "rentMax">, unit: "month" | "year" | null): string | null {
  if (p.rentMin == null) return null;
  const per = unit === "year" ? "/SF/yr" : unit === "month" ? "/SF/mo" : "/SF";
  const money = (n: number) => `$${n.toFixed(2)}`;
  return p.rentMax != null && p.rentMax !== p.rentMin ? `${money(p.rentMin)} to ${money(p.rentMax)}${per}` : `${money(p.rentMin)}${per}`;
}

/**
 * This property's value for one requirement, in words, or null when the listing does not
 * state it. Values only: whether it is enough is the broker's call in front of the client,
 * and a tick drawn here would be a second scoring that could disagree with the first.
 */
export function valueFor(
  c: Pick<ReadCriterion, "attribute" | "label">,
  p: Omit<ClientPageProperty, "checks" | "lat" | "lon">,
  a: Record<string, number | string | null>,
  unit: "month" | "year" | null,
): string | null {
  switch (c.attribute) {
    case "sizeSf": return sfText(p);
    case "rentPerSf":
    case "monthlyBudget": {
      const r = rentText(p, unit);
      return r ? `${r}${p.leaseStructure ? `, ${p.leaseStructure}` : ""}` : null;
    }
    case "location": return p.town ?? null;
    case USE_KINDS_READ: return p.spaceUse ?? null;
    case "availableBy": return p.availability;
    case "dockDoors": return p.dockDoors == null ? null : `${p.dockDoors} dock door${p.dockDoors === 1 ? "" : "s"}`;
    case "clearHeightFt": return p.clearHeightFt == null ? null : `${p.clearHeightFt} ft clear`;
    case "parkingSpaces": return p.parking == null ? null : `${commas(p.parking)} spaces`;
    case "yearBuilt": return p.yearBuilt == null ? null : `built ${p.yearBuilt}`;
    default: {
      const v = a[c.attribute];
      if (v == null || v === "") return null;
      return typeof v === "number" ? commas(v) : String(v);
    }
  }
}

/** A structure as written, case and spacing aside: two different writings are never folded into one by a word rule. */
// parse-only: whitespace and case of a typed lease structure
const structureKey = (s: string | null | undefined): string => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Whether this property meets one requirement. Meets or misses only when the export states
 * the figure and it can be compared like for like: a rent quoted on a different structure, or
 * in what looks like a different period, is not judged, and neither is an area that is not a
 * list of towns. The survey already ruled out what misses a must-have on the figures it had;
 * this says it per property, where the client can see it.
 */
/** The top of a cap's band: the cap, given by the band said (0.05 is 5%), to the cent. Pure. */
export const bandTop = (cap: number, tolerance: number | undefined): number => Math.round(cap * (1 + (typeof tolerance === "number" ? tolerance : 0)) * 100) / 100;

/**
 * A SPACE'S SIZE AGAINST A SIZE NEED, BY ITS LARGEST CONTIGUOUS SPACE (m-1030 M4, the owner's order 10-30: a building's 925 to 6,725 SF
 * range met a 2,500 to 3,500 SF need whatever its largest contiguous space was, and a 13,717 SF space that cannot be divided met it by
 * its range). What it offers runs from its smallest space to its largest contiguous one (maxContigSf, typed at import), or a single
 * space's own size; an end not on file is unknown and never taken from another field (build-1031 Rule 4); the need runs from its least to its most, each given by the need's tolerance
 * (an "about" with none said gives by APPROX_TOLERANCE, as before). The two overlap: meets; they do not: misses; no size on file, or a
 * need with no figure: not judged. `low` and `high` are what it offers, `least` and `most` the need's band, for the reason said.
 * Figures only; no word is read. Pure.
 */
export function sizeAgainstNeed(
  c: Pick<ReadCriterion, "required" | "atLeast" | "upTo" | "direction" | "tolerance" | "approx">,
  s: { sfMin: number | null | undefined; sfMax: number | null | undefined; maxContigSf: number | null | undefined },
): { verdict: Verdict; low: number | null; high: number | null; least: number | null; most: number | null } {
  const req = typeof c.required === "number" ? c.required : null;
  const lo0 = c.atLeast ?? (c.upTo != null ? req : c.direction === "higher" ? req : null);
  const hi0 = c.upTo ?? (c.atLeast != null ? req : c.direction === "lower" ? req : null);
  const t = typeof c.tolerance === "number" ? c.tolerance : c.approx ? APPROX_TOLERANCE : 0;
  const least = lo0 == null ? null : lo0 * (1 - t);
  const most = hi0 == null ? null : hi0 * (1 + t);
  // EMPTY MEANS UNKNOWN (build-1031 Rule 4): no field fills another. Its largest contiguous space is the one on file, or the one size
  // of a single space (both ends stated and equal: the space itself); its smallest space is its stated smallest. An end not on file is
  // unknown: the need meets only on what is stated, misses only on what is stated, and is unknown otherwise.
  const single = s.sfMin != null && s.sfMax != null && s.sfMin === s.sfMax;
  const high = s.maxContigSf ?? (single ? s.sfMax! : null);
  const low = s.sfMin ?? null;
  if (least == null && most == null) return { verdict: null, low, high, least, most };
  if ((least != null && high != null && high < least) || (most != null && low != null && low > most)) return { verdict: "misses", low, high, least, most };
  if ((least == null || (high != null && high >= least)) && (most == null || (low != null && low <= most))) return { verdict: "meets", low, high, least, most };
  return { verdict: null, low, high, least, most };
}

/**
 * AN ASKING RENT AGAINST A RENT CAP, ON THE FIGURES (m-1030 M4): met when its lowest asking rent is at or under the cap's band's top
 * (bandTop: the cap given by the band said). Both are per SF a month, typed. Whether the two are quoted on the same structure is the
 * caller's to say: verdictFor does not judge across structures; the match names a different structure as a fact beside it. Pure.
 */
export function rentAgainstCap(c: Pick<ReadCriterion, "required" | "upTo" | "direction" | "tolerance">, rentMin: number | null | undefined, rentMax: number | null | undefined): { verdict: Verdict; cap: number | null; top: number | null } {
  const req = typeof c.required === "number" ? c.required : null;
  const cap = c.direction === "lower" ? (c.upTo ?? req) : null;
  if (cap == null) return { verdict: null, cap: null, top: null };
  const top = bandTop(cap, c.tolerance);
  // A cap said with a band ("$3.40 give or take 5%") is met up to the band's top (Stable 1.0 item 2: $3.50 against $3.40 at 5%).
  // EMPTY MEANS UNKNOWN (build-1031 Rule 4): its lowest asking rent is the one on file; with none, only a top rent at or under the cap
  // meets (every rent it asks is at most that), and otherwise it is unknown, never the top taken as the lowest.
  if (rentMin != null) return { verdict: rentMin <= top ? "meets" : "misses", cap, top };
  return { verdict: rentMax != null && rentMax <= top ? "meets" : null, cap, top };
}

export function verdictFor(
  c: ReadCriterion,
  p: Omit<ClientPageProperty, "checks" | "lat" | "lon">,
  a: Record<string, number | string | null>,
): Verdict {
  const req = typeof c.required === "number" ? c.required : null;
  switch (c.attribute) {
    case "sizeSf": return sizeAgainstNeed(c, { sfMin: p.sfMin, sfMax: p.sfMax, maxContigSf: num(a.maxContigSf) }).verdict;
    case "rentPerSf": {
      const cap = c.direction === "lower" ? (c.upTo ?? req) : null;
      if (cap == null || p.rentMin == null) return null;
      // Monthly against yearly is a twelvefold error: not judged when the scales differ.
      if ((cap < 10) !== (p.rentMin < 10)) return null;
      if (c.structure && (!p.leaseStructure || structureKey(c.structure) !== structureKey(p.leaseStructure))) return null;
      return rentAgainstCap(c, p.rentMin, p.rentMax).verdict;
    }
    case USE_KINDS_READ: {
      // The kinds of space their use is, against the listing's typed kinds (the engine's `_useKinds`): none on the listing is not stated.
      const have = a[USE_KINDS_READ];
      if (!(c.allOf?.length || c.anyOf?.length) || have == null || have === "") return null;
      return fits(have, c) ? "meets" : "misses";
    }
    case "location": {
      const towns = (c.cities ?? []).map((x) => x.toLowerCase());
      if (!towns.length || c.between || !p.town) return null;
      // parse-only: typed towns against the listing's typed town
      return towns.includes(p.town.toLowerCase()) ? "meets" : "misses";
    }
    case "availableBy": {
      if (typeof c.by !== "string") return null;
      const f = fitsMoveIn(a.availableBy, c.by);
      return f === 1 ? "meets" : f === 0 ? "misses" : null;
    }
    default: {
      const v = a[c.attribute];
      // A need tied to a field (requirement.ts FieldTie), as the ranking resolved it: met is its own label; a figure against its bar.
      if (c.tie && c.direction === "match") return v == null || v === "" ? null : v === c.label ? "meets" : "misses";
      if (c.attribute.startsWith("feature:") && !c.tie) return v != null && v !== "" && v !== 0 && String(v).toLowerCase() !== "no" ? "meets" : null;
      if (typeof v !== "number" || req == null) return null;
      if (c.direction === "higher") return v >= req ? "meets" : "misses";
      if (c.direction === "lower") return v <= req ? "meets" : "misses";
      return null;
    }
  }
}

// ── The page ─────────────────────────────────────────────────────────────────────

export function esc(s: unknown): string {
  // parse-only: HTML escaping
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const NOT_STATED = `<span class="tbd">Not stated, to verify</span>`;

/** "4 of 5 met, 1 to verify": a place's checks as Postgres counted them from the page's stored checks (documentFigures.ts). Pure. */
export function fitSummary(c: CheckCounts | undefined): string {
  if (!c || !c.total) return "";
  const { met, missed, unstated } = c;
  return [
    `<span class="okt">${met} of ${c.total} met</span>`,
    missed ? `<span class="not">${missed} missed</span>` : "",
    unstated ? `<span class="tbd">${unstated} to verify</span>` : "",
  ].filter(Boolean).join(" ");
}
const cell = (v: string | null) => (v ? esc(v) : NOT_STATED);

function isHex(c: unknown): c is string {
  // parse-only: a hex colour
  return typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c.trim());
}

function day(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function renderClientPage(
  s: ClientPageSections,
  brand: { businessName: string; accent?: string | null; logoUrl?: string | null; phone?: string | null; email?: string | null },
  /** `react`: the published page's own slug, so the client can answer each property (New feature 39). Absent on the broker's preview.
   *  `figures`: the page's count, ranges and towns, worked out by Postgres from its stored rows (documentFigures.ts; L43+). */
  opts: { react?: string; figures: PageFigures; /** His photos of each place, by its listing #id (spacePhotos.ts placedPhotos; tracker 21-25 T1). */ photosByListing?: Map<number, string[]> },
): string {
  const said = latestReactions(s);
  const accent = isHex(brand.accent) ? brand.accent.trim() : "#1f4e79";
  const props = s.properties;
  // The header's figures from the page's rows as stored, by Postgres: both ends of every row's rent (Bug 123: the lows alone
  // headed a page "$1.90 to $3.25" over rows asking up to $16.00), every row's SF, its towns in the order the page lists them.
  const f = opts.figures;
  const unit = s.rentUnit;
  const stats = [
    `<div class="stat"><b>${f.properties}</b><span>propert${f.properties === 1 ? "y" : "ies"}</span></div>`,
    f.sfMin != null && f.sfMax != null ? `<div class="stat"><b>${commas(f.sfMin)} to ${commas(f.sfMax)}</b><span>SF available</span></div>` : "",
    f.rentMin != null && f.rentMax != null ? `<div class="stat"><b>${rentText({ rentMin: f.rentMin, rentMax: f.rentMax }, unit)}</b><span>asking rent</span></div>` : "",
    f.towns.length ? `<div class="stat"><b>${esc(f.towns.join(", "))}</b><span>${f.towns.length === 1 ? "town" : "towns"}</span></div>` : "",
  ].join("");

  const requirement = s.requirement.length ? `
  <section class="card req">
    <h2>What ${esc(s.client)} needs</h2>
    <ul>${s.requirement.map((r) => `<li><span class="rl">${esc(r.label.charAt(0).toUpperCase() + r.label.slice(1))}</span>${r.value ? ` <span class="rv">${esc(r.value)}</span>` : ""} <span class="badge ${r.mustHave ? "must" : "pref"}">${r.mustHave ? "Must have" : "Preference"}</span></li>`).join("")}</ul>
  </section>` : "";

  const placed = props.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => p.lat != null && p.lon != null);
  const unplaced = props.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => p.lat == null || p.lon == null);
  const pins = placed.map(({ p, n }) => ({
    n, lat: p.lat, lon: p.lon, a: p.address, t: p.town ?? "", r: rentText(p, unit) ?? "", sf: sfText(p) ?? "",
  }));
  const map = placed.length ? `
  <section class="card">
    <h2>On the map</h2>
    <div id="map" role="img" aria-label="Map of the properties"></div>
    <p class="fine">Pins placed from each address by the US Census Bureau geocoder.${unplaced.length ? ` Not on the map, because the address could not be placed: ${unplaced.map(({ p, n }) => `${n}. ${esc(p.address)}`).join("; ")}.` : ""}</p>
  </section>` : "";

  const table = `
  <section class="card">
    <h2>Side by side</h2>
    <div class="scroll"><table>
      <thead><tr><th>#</th><th>Property</th><th>Available</th><th>Asking rent</th><th>Lease structure</th><th>Availability</th><th>Against the requirement</th><th>Listing broker</th></tr></thead>
      <tbody>${props.map((p, i) => `<tr>
        <td class="n">${i + 1}</td>
        <td><a href="#p${i + 1}">${esc(p.address)}</a>${p.town ? `<div class="sub">${esc(p.town)}</div>` : ""}${p.gone ? `<div class="gonet">${p.confirmed?.gone ? "No longer available" : "May have leased"}</div>` : ""}</td>
        <td>${cell(sfText(p))}</td>
        <td>${cell(rentText(p, unit))}</td>
        <td>${cell(p.leaseStructure)}</td>
        <td>${cell(p.availability)}</td>
        <td>${fitSummary(f.checks.get(i))}</td>
        <td>${[p.leasingCompany, p.contact].some(Boolean) ? `${esc(p.leasingCompany ?? "")}${p.contact ? `<div class="sub">${esc(p.contact)}${p.contactPhone ? `, ${esc(p.contactPhone)}` : ""}</div>` : ""}` : NOT_STATED}</td>
      </tr>`).join("")}</tbody>
    </table></div>
  </section>`;

  const fact = (label: string, v: string | null) => `<div class="fact"><span>${esc(label)}</span><b>${cell(v)}</b></div>`;
  // Shown only once an answer is on file for a property on this page (New feature 64): a page
  // nobody has recorded an answer for is exactly as it was.
  const anyConfirmed = props.some((p) => !!p.confirmed);
  const cards = props.map((p, i) => `
  <article class="card prop" id="p${i + 1}">
    <div class="head"><span class="pin">${i + 1}</span><div><h3>${esc(p.address)}</h3>${[p.town, p.state, p.zip].filter(Boolean).length ? `<div class="sub">${esc([p.town, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "))}</div>` : ""}${p.spaceUse ? `<div class="use">${esc(p.spaceUse)}</div>` : ""}</div></div>
    ${p.gone ? `<p class="gone">${esc(p.gone)}</p>` : ""}
    ${(opts.photosByListing?.get(Number(p.listingId)) ?? []).length ? `<div class="pph">${opts.photosByListing!.get(Number(p.listingId))!.map((u) => `<img src="${esc(u)}" alt="${esc(p.address)}" />`).join("")}</div>` : ""}
    ${p.confirmed?.gone ? "" : p.confirmed ? `<p class="conf${p.confirmed.unsaid ? " wait" : ""}">${esc(p.confirmed.line)}</p>` : anyConfirmed ? `<p class="conf wait">Not yet confirmed with the listing broker.</p>` : ""}
    <div class="facts">
      ${fact("Available", sfText(p))}
      ${fact("Asking rent", rentText(p, unit))}
      ${fact("Lease structure", p.leaseStructure)}
      ${fact("Availability", p.availability)}
      ${p.leaseType ? fact("Lease type", p.leaseType) : ""}
      ${p.leaseTerm ? fact("Term", p.leaseTerm) : ""}
      ${p.clearHeightFt != null ? fact("Clear height", `${p.clearHeightFt} ft`) : ""}
      ${p.dockDoors != null ? fact("Dock doors", String(p.dockDoors)) : ""}
      ${p.gradeDoors ? fact("Grade-level doors", p.gradeDoors) : ""}
      ${p.buildingSf != null ? fact("Building size", `${commas(p.buildingSf)} SF`) : ""}
      ${p.yearBuilt != null ? fact("Year built", String(p.yearBuilt)) : ""}
      ${p.parking != null ? fact("Parking", `${commas(p.parking)} spaces`) : ""}
    </div>
    ${p.checks.length ? `<h4>Against the requirement</h4><ul class="checks">${p.checks.map((c) => `<li><span>${esc(c.label.charAt(0).toUpperCase() + c.label.slice(1))}</span><em>${c.value ? `<b>${esc(c.value)}</b>` : NOT_STATED}${c.verdict === "meets" ? ` <i class="ok">Meets</i>` : c.verdict === "misses" ? ` <i class="no">Misses</i>` : ""}</em></li>`).join("")}</ul>` : ""}
    <div class="broker">${[p.leasingCompany, p.contact].some(Boolean) ? `Listed by ${esc([p.leasingCompany, p.contact].filter(Boolean).join(", "))}${p.contactPhone ? ` · ${esc(p.contactPhone)}` : ""}` : "Listing broker not stated"}</div>
    ${said.get(i) ? `<p class="said">${said.get(i)!.name ? esc(said.get(i)!.name) : "The client"}: <b>${said.get(i)!.reaction === "like" ? "Likes it" : "Not for us"}</b>${said.get(i)!.note ? ` · "${esc(said.get(i)!.note)}"` : ""}</p>` : ""}
    ${opts.react ? `<form class="react" data-i="${i}" onsubmit="return false"><textarea maxlength="500" placeholder="A note for your broker (optional)"></textarea><div><button type="button" data-r="like">I like it</button><button type="button" data-r="pass" class="pass">Not for us</button></div><p class="ok" hidden>Thank you. Your broker has it.</p></form>` : ""}
  </article>`).join("");

  const asOf = day(s.asOf);
  const contact = [brand.phone, brand.email].filter(Boolean).map((x) => esc(x)).join(" · ");
  const title = `Space options for ${s.client}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | ${esc(brand.businessName)}</title>
<meta name="robots" content="noindex,nofollow">
${placed.length ? `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="">` : ""}
<style>
:root{--a:${accent};--ink:#1b1f24;--dim:#5b6470;--line:#e3e7ec;--bg:#f5f7fa}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
header{background:var(--a);color:#fff;padding:18px 20px}header .in,main{max-width:1060px;margin:0 auto}
header .brand{display:flex;align-items:center;gap:12px;font-weight:600;opacity:.95}header img{max-height:36px;max-width:160px;background:#fff;border-radius:6px;padding:3px}
.hero{padding:26px 0 6px}.hero .for{text-transform:uppercase;letter-spacing:.08em;font-size:12px;opacity:.8}.hero h1{margin:4px 0 0;font-size:30px;line-height:1.2}
.stats{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}.stat{background:rgba(255,255,255,.14);border-radius:10px;padding:8px 12px}.stat b{display:block;font-size:16px}.stat span{font-size:12px;opacity:.85}
main{padding:18px 16px 40px}.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin:16px 0}
h2{font-size:18px;margin:0 0 12px}h3{margin:0;font-size:17px}h4{margin:14px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:var(--dim)}
.req ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}.req li{display:flex;flex-wrap:wrap;gap:6px;align-items:baseline}.rl{font-weight:600}.rv{color:var(--ink)}
.badge{font-size:11px;border-radius:999px;padding:1px 8px;border:1px solid var(--line)}.badge.must{background:var(--a);color:#fff;border-color:var(--a)}.badge.pref{color:var(--dim)}
#map{height:380px;border-radius:10px;border:1px solid var(--line)}.fine{font-size:12.5px;color:var(--dim);margin:8px 0 0}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:880px;font-size:14px}th{text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--dim);border-bottom:2px solid var(--line);padding:8px}
td{border-bottom:1px solid var(--line);padding:9px 8px;vertical-align:top}td.n{font-weight:700;color:var(--a)}td a{color:var(--ink);font-weight:600;text-decoration:none}.sub{font-size:12.5px;color:var(--dim)}
.tbd{display:inline-block;font-size:11.5px;font-weight:500;color:#8a5a00;background:#fff4dc;border:1px solid #f0d69a;border-radius:6px;padding:0 6px}
.props{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:16px}.prop{margin:0}.prop .head{display:flex;gap:12px;align-items:flex-start}
.pin{flex:none;width:30px;height:30px;border-radius:50%;background:var(--a);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}.use{font-size:12.5px;color:var(--a);font-weight:600;margin-top:2px}
.pph{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}.pph img{width:100%;height:150px;object-fit:cover;border-radius:8px}.facts{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;margin-top:14px}.fact>span{display:block;font-size:11.5px;color:var(--dim);text-transform:uppercase;letter-spacing:.04em}.fact b{font-weight:600}
.checks{list-style:none;margin:0;padding:0;display:grid;gap:5px;font-size:14px}.checks li{display:flex;justify-content:space-between;gap:10px}.checks li>span{color:var(--dim)}.checks em{font-style:normal;text-align:right}
i.ok,i.no{font-style:normal;font-size:11px;font-weight:600;border-radius:6px;padding:0 6px;margin-left:4px;white-space:nowrap}i.ok{color:#1d6b35;background:#e3f4e8}i.no{color:#a12a2a;background:#fbe6e6}
.okt{font-size:12.5px;color:#1d6b35;font-weight:600;white-space:nowrap}.not{display:inline-block;font-size:11.5px;color:#a12a2a;background:#fbe6e6;border-radius:6px;padding:0 6px;margin-left:4px}
.conf{margin:10px 0 0;font-size:13px;color:#0b5132;background:#e9f7ef;border:1px solid #b7e1c7;border-radius:8px;padding:6px 10px}.conf.wait{color:#555;background:#f4f4f4;border-color:#ddd}.gone{margin:10px 0 0;font-size:13px;color:#8a3b00;background:#fff1e6;border:1px solid #f3c9a6;border-radius:8px;padding:6px 10px}.gonet{display:inline-block;margin-top:3px;font-size:11.5px;color:#8a3b00;background:#fff1e6;border-radius:6px;padding:0 6px}
.said{margin:10px 0 0;font-size:13.5px}.react{margin-top:12px;border-top:1px solid var(--line);padding-top:10px}.react textarea{width:100%;min-height:52px;border:1px solid var(--line);border-radius:8px;padding:6px 8px;font:inherit;font-size:13.5px}
.react div{display:flex;gap:8px;margin-top:6px}.react button{flex:1;border:0;border-radius:8px;padding:8px;font:inherit;font-weight:600;background:var(--a);color:#fff;cursor:pointer}.react button.pass{background:#e9edf2;color:var(--ink)}.react .ok{margin:6px 0 0;font-size:13px;color:#1d6b35}
@media print{.react{display:none}}
.broker{margin-top:14px;padding-top:10px;border-top:1px solid var(--line);font-size:13px;color:var(--dim)}
footer{max-width:1060px;margin:0 auto;padding:0 16px 40px;font-size:13px;color:var(--dim)}footer b{color:var(--ink)}
.leaflet-div-icon.num{background:var(--a);color:#fff;border:2px solid #fff;border-radius:50%;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)}
@media (max-width:600px){.hero h1{font-size:24px}.facts{grid-template-columns:1fr}.pph{grid-template-columns:1fr 1fr}}
@media print{header{-webkit-print-color-adjust:exact;print-color-adjust:exact}#map{display:none}.card{break-inside:avoid}}
</style></head>
<body>
<header><div class="in">
  <div class="brand">${/* parse-only: URL scheme */ brand.logoUrl && /^https:\/\//.test(brand.logoUrl) ? `<img src="${esc(brand.logoUrl)}" alt="">` : ""}<span>${esc(brand.businessName)}</span></div>
  <div class="hero"><div class="for">Prepared for ${esc(s.client)}</div><h1>${esc(title)}</h1><div class="stats">${stats}</div></div>
</div></header>
<main>
  ${requirement}
  ${map}
  ${table}
  <h2 style="margin:26px 0 0">Each property</h2>
  <div class="props">${cards}</div>
</main>
<footer>
  <p>Presented by <b>${esc(brand.businessName)}</b>${contact ? ` · ${contact}` : ""}</p>
  <p>Figures are from the listing brokers' market data${asOf ? ` as of ${esc(asOf)}` : ""}${s.updates?.length ? `, brought up to date from the newest export` : ""}. Anything marked "Not stated, to verify" is not in that data and should be confirmed with the listing broker.</p>
</footer>
${opts.react ? `<script>(function(){document.querySelectorAll("form.react").forEach(function(f){f.querySelectorAll("button").forEach(function(b){b.addEventListener("click",function(){
var body={i:Number(f.getAttribute("data-i")),reaction:b.getAttribute("data-r"),note:f.querySelector("textarea").value};
f.querySelectorAll("button").forEach(function(x){x.disabled=true});
fetch("/d/${esc(opts.react)}/react",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(function(r){
var ok=f.querySelector(".ok");ok.hidden=false;ok.textContent=r.ok?"Thank you. Your broker has it.":"That did not go through. Please try again.";if(!r.ok)f.querySelectorAll("button").forEach(function(x){x.disabled=false});});});});});})();</script>` : ""}
${placed.length ? `<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<script>(function(){if(!window.L)return;var pins=${/* parse-only: escapes < inside a script */ JSON.stringify(pins).replace(/</g, "\\u003c")};
var m=L.map("map",{scrollWheelZoom:false});L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"}).addTo(m);
var b=[];/* parse-only: HTML escaping */pins.forEach(function(p){var e=function(t){return String(t).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
L.marker([p.lat,p.lon],{icon:L.divIcon({className:"leaflet-div-icon num",html:String(p.n),iconSize:[26,26]})}).addTo(m).bindPopup("<b>"+p.n+". "+e(p.a)+"</b>"+(p.t?"<br>"+e(p.t):"")+(p.sf?"<br>"+e(p.sf):"")+(p.r?"<br>"+e(p.r):""));b.push([p.lat,p.lon]);});
var el=document.getElementById("map"),w=0;var fit=function(){m.invalidateSize();var s=m.getSize();if(!s.x||!s.y||s.x===w)return;w=s.x;
if(b.length===1)m.setView(b[0],14);else m.fitBounds(b,{padding:[30,30],maxZoom:15});};
fit();window.addEventListener("load",fit);if(window.ResizeObserver)new ResizeObserver(fit).observe(el);else setTimeout(fit,500);})();</script>` : ""}
</body></html>`;
}
