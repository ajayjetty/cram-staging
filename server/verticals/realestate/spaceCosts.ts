/**
 * WHAT EACH SPACE COSTS A MONTH, SIDE BY SIDE, WORKED OUT IN CODE (Stable 1.0 item 6, the owner's order 10-29: "cheapest option including
 * the extras" was answered with base rent alone: size times rent, no opex, no basis, no direct or sublease, and a missing opex not said).
 * For each listing: its size, rent and basis, its operating costs, the monthly total with the working, its term, free rent, and direct or
 * sublease, each from its typed fields; the cheapest named among the totals that hold every cost on file. Code computes; Claude explains.
 *
 * The total by the basis the listing quotes (its typed leaseBasis, READ_BASES):
 *   NNN                       size x (rent + operating costs a SF a month); with no operating costs on file, no total: the base rent is said
 *                             as base rent only, never as a total.
 *   Full Service, Gross       the rent is all-in: size x rent.
 *   any other basis, or none  what is on top is not all on file: no total, said why.
 * Nothing is filled in: a figure not on file is said as not on file (rule 3). Pure.
 */
import { LEASE_BASIS_OF_READ, type LeaseBasis, type ReadBasis } from "./entities/vocabularies";

/** The listing's typed fields this reads (listingSearch.ts listingsOfIds rows' fields). */
export type CostFields = {
  address?: unknown; space?: unknown; sfMin?: unknown; sfMax?: unknown; rentMonthMin?: unknown; rentMonthMax?: unknown;
  leaseBasis?: unknown; opexMonth?: unknown; leaseTerm?: unknown; leaseType?: unknown; offMarketAs?: unknown; offMarketOn?: unknown;
};
export type CostRow = {
  listingId: number; name: string;
  sf: { low: number; high: number } | null; rent: { low: number; high: number } | null; basis: LeaseBasis | null; opex: number | null;
  /** The base rent a month (size x rent), always worked out when both are on file; a total only when the basis says it is all of it. */
  base: { low: number; high: number } | null;
  /** The monthly total with every cost on file, to the cent; null when a cost is not on file (flag says which). */
  monthly: { low: number; high: number } | null;
  /** The working, as he would write it: "2,800 x (3.50 + 0.90)". */
  calc: string | null;
  flag: string | null;
  term: string | null; structure: string | null; freeRent: string | null; gone: string | null;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const words = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const cents = (n: number) => Math.round(n * 100) / 100;
const sfSaid = (n: number) => n.toLocaleString("en-US");
const rate = (n: number) => n.toFixed(2);
export const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The bases whose rent is all of it (no operating costs on top). */
const ALL_IN: readonly LeaseBasis[] = ["full_service", "gross"];
/** A basis as he reads it. */
const BASIS_SAID: Record<LeaseBasis, string> = { nnn: "NNN", gross: "gross", modified_gross: "modified gross", full_service: "full service", industrial_gross: "industrial gross", single_net: "single net", double_net: "double net", plus_utilities: "plus utilities", plus_electric: "plus electric" };

/** One listing's costs, from its typed fields. Pure. */
export function costRowOf(id: number, f: CostFields): CostRow {
  const sfLo = num(f.sfMin) ?? num(f.sfMax), sfHi = num(f.sfMax) ?? num(f.sfMin);
  const rLo = num(f.rentMonthMin) ?? num(f.rentMonthMax), rHi = num(f.rentMonthMax) ?? num(f.rentMonthMin);
  const read = words(f.leaseBasis);
  const basis = read && Object.prototype.hasOwnProperty.call(LEASE_BASIS_OF_READ, read) ? LEASE_BASIS_OF_READ[read as ReadBasis] : null;
  const opex = num(f.opexMonth);
  const gone = f.offMarketAs ? `${f.offMarketAs === "leased" ? "leased" : "no longer available"}${f.offMarketOn ? ` ${String(f.offMarketOn).slice(0, 10)}` : ""}` : null;
  const name = `${String(f.address ?? `listing #${id}`)}${f.space ? `, ${String(f.space)}` : ""}`;
  const row: CostRow = { listingId: id, name, sf: sfLo != null && sfHi != null ? { low: sfLo, high: sfHi } : null, rent: rLo != null && rHi != null ? { low: rLo, high: rHi } : null,
    basis, opex, base: null, monthly: null, calc: null, flag: null, term: words(f.leaseTerm), structure: words(f.leaseType), freeRent: null, gone };
  const missing = [row.sf ? "" : "size", row.rent ? "" : "rent"].filter(Boolean);
  if (missing.length) { row.flag = `${missing.join(" and ")} not on file, nothing worked out`; return row; }
  const sf = row.sf!, r = row.rent!;
  row.base = { low: cents(sf.low * r.low), high: cents(sf.high * r.high) };
  const one = (s: { low: number; high: number }, x: (n: number) => string) => (s.low === s.high ? x(s.low) : `${x(s.low)} to ${x(s.high)}`);
  if (basis === "nnn") {
    if (opex == null) { row.flag = "operating costs not on file"; row.calc = `${one(sf, sfSaid)} x ${one(r, rate)}`; return row; }
    row.monthly = { low: cents(sf.low * (r.low + opex)), high: cents(sf.high * (r.high + opex)) };
    row.calc = `${one(sf, sfSaid)} x (${one(r, rate)} + ${rate(opex)})`;
    return row;
  }
  if (basis && ALL_IN.indexOf(basis) >= 0) { row.monthly = row.base; row.calc = `${one(sf, sfSaid)} x ${one(r, rate)} (${BASIS_SAID[basis]}, all-in)`; return row; }
  row.flag = basis ? `${BASIS_SAID[basis]} lease, what is on top of the rent is not all on file` : "lease basis not on file";
  row.calc = `${one(sf, sfSaid)} x ${one(r, rate)}`;
  return row;
}

/** The rows with a total, cheapest first by the low end (then the listing's #id); the others after, as they came. Pure. */
export function cheapestFirst(rows: CostRow[]): { ranked: CostRow[]; open: CostRow[] } {
  const ranked = rows.filter((r) => r.monthly && !r.gone).sort((a, b) => a.monthly!.low - b.monthly!.low || a.listingId - b.listingId);
  const inRank = new Set(ranked.map((r) => r.listingId));
  return { ranked, open: rows.filter((r) => !inRank.has(r.listingId)) };
}

/** The comparison as lines for Claude to explain: each option with its working, the ones with no total said why, and the cheapest named. Pure. */
export function costLines(rows: CostRow[]): string[] {
  const { ranked, open } = cheapestFirst(rows);
  const span = (s: { low: number; high: number }) => (s.low === s.high ? usd(s.low) : `${usd(s.low)} to ${usd(s.high)}`);
  const facts = (r: CostRow) => [
    r.basis ? BASIS_SAID[r.basis] : null,
    r.opex != null ? `operating costs ${usd(r.opex)}/SF/mo` : null,
    r.term ? `term ${r.term}` : "term not on file",
    r.freeRent ? `free rent ${r.freeRent}` : "free rent not on file",
    r.structure ?? "direct or sublease not on file",
    r.gone,
  ].filter(Boolean).join(", ");
  // A MONTH AND A YEAR, BY CODE (fix round 4, item 5): every total and base rent is said per month and per year (12 months), and a
  // total with operating costs on file is said as all-in.
  const year = (x: { low: number; high: number }) => span({ low: x.low * 12, high: x.high * 12 });
  const lines = ["Each option a month and a year, worked out here from the size, rent, basis and operating costs on file (not kept on the listing):"];
  for (const r of ranked) lines.push(`- ${r.name} (#${r.listingId}): ${span(r.monthly!)} a month${r.opex != null ? " all-in" : ""}, ${year(r.monthly!)} a year = ${r.calc}; ${facts(r)}.`);
  for (const r of open) lines.push(`- ${r.name} (#${r.listingId}): no total, ${r.flag ?? r.gone}${r.base ? `; base rent ${span(r.base)} a month, ${year(r.base)} a year, not a total` : ""}${r.calc ? ` (${r.calc})` : ""}; ${facts(r)}.`);
  if (ranked.length) lines.push(`Cheapest with every cost on file: ${ranked[0].name} at ${span(ranked[0].monthly!)} a month${ranked[0].structure ? ` (${ranked[0].structure})` : ""}${ranked[1] ? `; next ${ranked[1].name} at ${span(ranked[1].monthly!)}${ranked[1].structure ? ` (${ranked[1].structure})` : ""}` : ""}.${open.length ? ` Not compared, a cost not on file: ${open.map((r) => r.name).join(", ")}.` : ""}`);
  else lines.push("No option has every cost on file, so none is named cheapest.");
  return lines;
}
