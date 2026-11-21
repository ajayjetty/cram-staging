/**
 * EVERY EXPORT ON FILE, AS ONE INVENTORY (New feature 37, the owner 09-29).
 *
 * The realtor uploaded six exports at once (Retail, Office, Medical, Industrial, Flex,
 * Coworking) and asked what he had, how many listings each held, which fields each carried,
 * whether they could be searched together, and which properties were in several of them. He
 * was told the search read one file at a time and that there was no list of his reports.
 *
 * This file answers from the record, never from memory: the exports on file at that moment,
 * each with its upload time, kind, count and fields; the same property found in several
 * files; the listings of several files pooled as one; and the few things in them a broker
 * would miss. All of it is read from the files' own cells. Nothing is scored here and no
 * model is asked anything.
 */
import type { ParsedExport } from "./scoreWork";
import { exportUseOf, exportUsesOf } from "./understand";
import type { ShownZone } from "../../zone";

export type ExportFile = { id: number; fileName: string; createdAt: Date | string | null; contentHash?: string | null };
type Parsed = ParsedExport;
type Attrs = Record<string, number | string | null>;
export type Listing = { id: string; label: string; attributes: Attrs; file: string; also: string[]; otherListings?: Attrs[] };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const when = (at: Date | string | null | undefined, zone: ShownZone): string => {
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...zone })
    : "an earlier day";
};

/**
 * The key a property is known by in every file: its address with the suite, and its ZIP.
 * Two exports write the same space the same way ("2310-2390 El Paseo Real, Suite 110",
 * 94306); a doubled "Suite Suite" or "Ste" does not make it another space.
 */
export function propertyKey(o: { label: string; attributes: Attrs }): string {
  // parse-only: one address written with Ste or Suite, as a key
  const addr = o.label.toLowerCase().replace(/\bste\b\.?/g, "suite").replace(/\bsuite(\s+suite)+\b/g, "suite");
  // parse-only: address key characters
  return `${addr.replace(/[^a-z0-9]+/g, " ").trim()}|${text(o.attributes.postcode)}`;
}

/** A listing's address as a key, without the ZIP: the same row found again from what was shown. */
// parse-only: one address written with Ste or Suite, as a key
export const labelKey = (label: string) => (label ?? "").toLowerCase().replace(/\bste\b\.?/g, "suite").replace(/\bsuite(\s+suite)+\b/g, "suite").replace(/[^a-z0-9]+/g, " ").trim();


/** The fields an export carries, in a broker's words, in the order a broker reads them. */
const FIELDS: Array<[string, string]> = [
  ["spaceUse", "space use"], ["sizeSf", "size"], ["rentPerSf", "asking rent"], ["leaseStructure", "services (NNN, gross)"],
  ["leaseType", "lease type (direct or sublet)"], ["leaseTerm", "term"], ["city", "city"], ["postcode", "ZIP"], ["availability", "when it is free"],
  ["floor", "floor"], ["clearHeightFt", "clear height"], ["dockDoors", "dock doors"], ["feature:grade-door", "grade doors"],
  ["parkingSpaces", "parking"], ["buildingSf", "building size"], ["yearBuilt", "year built"], ["timeOnMarket", "time on market"],
  ["leasingCompany", "leasing company"], ["contact", "leasing contact"], ["contactPhone", "contact phone"],
];
const filled = (a: Attrs, attr: string) => {
  const keys = attr === "sizeSf" ? ["sizeSf", "sizeSfMin", "sizeSfMax"] : attr === "rentPerSf" ? ["rentPerSf", "rentPerSfMin", "rentPerSfMax"] : [attr];
  return keys.some((k) => a[k] != null && String(a[k]).trim() !== "");
};
export function fieldsOf(options: Array<{ attributes: Attrs }>): string[] {
  return FIELDS.filter(([attr]) => options.some((o) => filled(o.attributes, attr))).map(([, words]) => words);
}

export type InventoryFile = {
  fileName: string; uploadedAt: string; kind: string | null; listings: number;
  /** Every Space Use its rows state, with its count, most first (audit category E: a mixed file said with its numbers). */
  uses?: Array<{ use: string; rows: number }>;
  fields: string[]; notRead: string[]; rentUnit: "year" | "month" | undefined; problem?: string;
};
export type Inventory = { files: InventoryFile[]; shared: Array<{ label: string; files: string[] }>; total: number };

/** Every export on file, newest first, and the properties found in more than one. */
export function inventoryOf<F extends ExportFile>(files: F[], parse: (f: F) => Parsed, /** The zone its upload times are shown in. */ zone: ShownZone): Inventory {
  const where = new Map<string, { label: string; files: string[] }>();
  const out: InventoryFile[] = [];
  for (const f of files) {
    const p = parse(f);
    const opts = p.options as Array<{ label: string; attributes: Attrs; otherListings?: Attrs[] }>;
    out.push({
      fileName: f.fileName, uploadedAt: when(f.createdAt, zone), kind: exportUseOf(f.fileName, opts)?.use ?? null, uses: exportUsesOf(opts),
      // Every listing row counts: a building listed twice in the file is two (Bug 130).
      listings: opts.reduce((n, o) => n + 1 + (o.otherListings?.length ?? 0), 0), fields: fieldsOf(opts), notRead: p.unmapped ?? [], rentUnit: p.rentUnit,
      ...(p.problem && !opts.length ? { problem: p.problem } : {}),
    });
    for (const o of opts) {
      const k = propertyKey(o);
      const seen = where.get(k) ?? { label: o.label, files: [] };
      // parse-only: file names
      if (!seen.files.includes(f.fileName)) seen.files.push(f.fileName);
      where.set(k, seen);
    }
  }
  const shared = Array.from(where.values()).filter((w) => w.files.length > 1);
  return { files: out, shared, total: out.reduce((n, f) => n + f.listings, 0) };
}

/**
 * THE EXPORTS ON FILE NOW: the newest copy of each file name. An export sent again under the
 * same name replaces the earlier one (the upload says so: "the new one is the one I will use"),
 * but the earlier document stays on file for "what changed since last week". Ranking every
 * export of a kind used to pool BOTH copies: a listing gone from the new one was ranked as
 * available, every listing still in it counted twice, and its facts were the old copy's
 * (found by review, 10-01).
 *
 * TWO DIFFERENT PULLS CAN SHARE A NAME (a listing service names a file by its kind and count:
 * two 500-listing office pulls are both "Office-500locations.xlsx"). So an earlier same-named
 * file is a copy only when at least half of its listings are in the newer one; with fewer it
 * is another export and stays. `keysOf` gives a file's property keys; without it, the name
 * alone decides. `all` is newest first, as marketExports gives it. Pure.
 */
export function splitExports<T extends { fileName: string }>(all: T[], keysOf?: (e: T) => Set<string>): { current: T[]; setAside: Array<{ file: T; gone: number }> } {
  const current: T[] = [];
  const setAside: Array<{ file: T; gone: number }> = [];
  const nameOf = (e: T) => (e.fileName ?? "").trim().toLowerCase();
  for (const e of all) {
    const newer = current.filter((c) => nameOf(c) === nameOf(e));
    if (!newer.length) { current.push(e); continue; }
    if (!keysOf) { setAside.push({ file: e, gone: 0 }); continue; }
    const mine = keysOf(e);
    const theirs = new Set<string>();
    for (const c of newer) keysOf(c).forEach((k) => theirs.add(k));
    let shared = 0;
    mine.forEach((k) => { if (theirs.has(k)) shared++; });
    if (mine.size > 0 && shared * 2 < mine.size) current.push(e);
    else setAside.push({ file: e, gone: mine.size - shared });
  }
  return { current, setAside };
}
export const currentExports = <T extends { fileName: string }>(all: T[], keysOf?: (e: T) => Set<string>): T[] => splitExports(all, keysOf).current;


const rentOf = (a: Attrs) => num(a.rentPerSf) ?? num(a.rentPerSfMin);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const names = (xs: Array<{ label: string }>) => xs.map((x) => x.label).join("; ");


const asText = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));



