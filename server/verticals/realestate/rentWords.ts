/**
 * A RENT, SHOWN ONE WAY (Bug 173).
 *
 * A lease's rent is kept as he typed it or as the rent roll had it, and it was shown that way:
 * on one answer one tenant's rent read "4,500" and the next "$3,100.00". What is STORED is not
 * touched, here or anywhere: this is how it is shown.
 *
 * Only the figure is put one way ("$4,500", "$3,100", "$2,345.50"); the words he said with it
 * stay as they are ("$4,500 NNN", "$4,500/mo", "$2.10/sf"). A rent whose first part is not a
 * figure ("market", "see lease") is shown as it is. A format reader, with no database in it.
 */
import { LEASE_BASIS_WORDS } from "./entities/vocabularies";

/**
 * "$4,500.00", "4500", "2.10": the number, or null when it is not a plain figure a rent is
 * written as. Commas only where thousands go ("1,5" and "4,5000" are not figures we can read);
 * at most two decimals, so nothing he typed is rounded away ("$1.875/sf" stays as typed). Pure.
 */
function figureOf(part: string): number | null {
  const bare = part.startsWith("$") ? part.slice(1) : part;
  const [whole, cents, ...more] = bare.split(".");
  if (more.length || !whole || (cents !== undefined && (cents.length < 1 || cents.length > 2))) return null;
  const groups = whole.split(",");
  const digits = (g: string) => g.length > 0 && Array.from(g).every((ch) => ch >= "0" && ch <= "9");
  if (!groups.every(digits) || (cents !== undefined && !digits(cents))) return null;
  if (groups.length > 1 && (groups[0].length > 3 || groups.slice(1).some((g) => g.length !== 3))) return null;
  const n = Number(`${groups.join("")}${cents !== undefined ? `.${cents}` : ""}`);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The words that go with a rent figure: how it is quoted, never another number or a condition. */
const RENT_WORDS = new Set([
  "nnn", "nn", "gross", "net", "mg", "fs", "ig", "modified", "full", "service", "triple", "industrial",
  "a", "per", "month", "monthly", "mo", "year", "yearly", "yr", "annual", "annually", "sf", "psf", "foot",
  "plus", "utilities", "cam", "electric", "janitorial", "taxes", "and",
]);

/** A rent a month, the typed figure, as it is shown ("$4,500/mo"); "" for none. Pure. */
export function rentMonthlyShown(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return "";
  const v = Number(n);
  const cents = Math.round(v * 100) % 100 !== 0;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}/mo`;
}

/** A rent a square foot as it is shown, figure first ("$2.55/SF/mo NNN"); "" for none. Pure. */
export function rentRateShown(value: number | null | undefined, unit: string | null | undefined, basis?: string | null): string {
  if (value == null || !Number.isFinite(Number(value))) return "";
  const per = unit === "usd_per_sf_year" ? "/SF/yr" : unit === "usd_per_sf_month" ? "/SF/mo" : "";
  if (!per) return "";
  const words = basis ? (LEASE_BASIS_WORDS as Record<string, string>)[basis] ?? "" : "";
  return `$${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}${per}${words ? ` ${words}` : ""}`;
}

/** A tenancy's rent as it is shown: its monthly figure when one was said, else its rent a square foot; "" for none. Pure. */
export function tenancyRentShown(t: { rentMonthly?: number | null; rentRateValue?: number | null; rentRateUnit?: string | null; rentRateBasis?: string | null }): string {
  return rentMonthlyShown(t.rentMonthly) || rentRateShown(t.rentRateValue, t.rentRateUnit, t.rentRateBasis);
}


