/**
 * COMPARABLES: WHAT SPACE ACTUALLY LEASED OR SOLD FOR, AND WHEN (Improvement 58).
 *
 * Pricing a listing uses signed leases and closed sales, which come as a different export from the
 * availability lists. A comps export is read into its own table (migration 0021): address, town,
 * size, the starting rent per SF per year or the price, the day it was signed or closed, the term
 * and the lease type, and every column as the file has it. A comps file is read in by the comp's own op
 * (entities/compOps.ts, change_record kind comp op import); this file is the comps' reader: an opinion of value, a
 * market snapshot and the renewals list cite them with their dates (compsNear).
 */

export type CompKind = "lease" | "sale";

const say = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One comp in a line, with its date and its file. Pure. */
export function compLine(c: { kind: string; address: string; town: string | null; sizeSf: number | null; rentYear: number | null; price: number | null; pricePerSf: number | null; dealDate: string | null; leaseType: string | null; fileName: string }): string {
  const place = `${c.address}${c.town ? `, ${c.town}` : ""}`;
  const size = c.sizeSf ? `${say(c.sizeSf)} SF ` : "";
  const what = c.kind === "lease"
    ? `${size}${c.rentYear != null ? `at $${say(c.rentYear)}/SF/yr` : "at a rent the file does not give"}${c.leaseType ? ` ${c.leaseType}` : ""}, signed ${c.dealDate ? sayDay(c.dealDate) : "on a day the file does not give"}`
    : `${size}${c.price != null ? `for $${say(c.price)}` : ""}${c.pricePerSf != null ? `${c.price != null ? ", " : ""}$${say(c.pricePerSf)}/SF` : ""}, closed ${c.dealDate ? sayDay(c.dealDate) : "on a day the file does not give"}`;
  return `${place}: ${what} (${c.fileName})`;
}

/** A comp as its store types it, under the names every reader uses (the day it was signed or closed as `dealDate`). */
export type CompRow = { id: number; kind: string; address: string; town: string | null; sizeSf: number | null; rentYear: number | null; price: number | null; pricePerSf: number | null; dealDate: string | null; term: string | null; leaseType: string | null; fileName: string; documentId: number; rowNo: number };

/** Every comp of the business through the comp's store, of a kind or all; with `withRemoved`, the ones taken off too. */
async function compsOnFile(businessId: number, kind?: CompKind, withRemoved = false): Promise<Array<CompRow & { removed: boolean }>> {
  const { COMP_STORE } = await import("./entities");
  const found = await COMP_STORE.find(businessId, kind ? { kind: [kind] } : {}, { withRemoved });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.map((p) => {
    const f = p.facts as Record<string, unknown>;
    return {
      id: p.id, kind: String(f.kind ?? ""), address: String(f.address ?? ""), town: (f.town as string) ?? null, sizeSf: (f.sizeSf as number) ?? null, rentYear: (f.rentYear as number) ?? null,
      price: (f.price as number) ?? null, pricePerSf: (f.pricePerSf as number) ?? null, dealDate: (f.dealOn as string) ?? null, term: (f.term as string) ?? null,
      leaseType: (f.leaseType as string) ?? null, fileName: String(f.fileName ?? ""), documentId: Number(f.documentId), rowNo: Number(f.rowNo), removed: p.bookkeeping.removedAt != null,
    };
  });
}

/** The comps of a kind in a town (or anywhere when no town), newest first, through the comp's store. Empty when none. */
export async function compsNear(businessId: number, q: { kind: CompKind; town?: string | null; limit?: number }) {
  // A comp a later read of its file no longer has is marked taken off (removedAt, G3.14b): it is in no list.
  const rows = (await compsOnFile(businessId, q.kind)).sort((a, b) => b.id - a.id)
    // Newest by its own day first; a comp the file gives no day for comes after every dated one.
    .sort((a, b) => (b.dealDate ?? "").localeCompare(a.dealDate ?? ""));
  const town = (q.town ?? "").trim().toLowerCase();
  const here = town ? rows.filter((r) => (r.town ?? "").trim().toLowerCase() === town) : rows;
  return q.limit != null ? here.slice(0, q.limit) : here;
}

/**
 * Closed sales in the town of an address ("880 Wimble Ave, Redwood City, CA": a part of it that is a
 * comp's town), as the opinion of value takes comps, each with its sale day. Empty when none.
 */
export async function saleCompsForAddress(businessId: number, address: string, limit = 6): Promise<Array<{ address: string; saleDate: string | null; salePrice: number | null; buildingSf: number | null }>> {
  const parts = address.split(",").map((p) => p.trim().toLowerCase()).filter(Boolean).slice(1);
  if (!parts.length) return [];
  const all = await compsNear(businessId, { kind: "sale" });
  return all.filter((c) => c.town && parts.includes(c.town.trim().toLowerCase()) && (c.price != null || (c.pricePerSf != null && c.sizeSf))) // parse-only: an address's comma parts against the stored town column, whole
    .slice(0, limit)
    .map((c) => ({ address: `${c.address}, ${c.town}`, saleDate: c.dealDate, salePrice: c.price ?? (c.pricePerSf != null && c.sizeSf ? Math.round(c.pricePerSf * c.sizeSf) : null), buildingSf: c.sizeSf }));
}
