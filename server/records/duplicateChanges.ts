/**
 * LINES THE OLD DEAL LOG WROTE BESIDE A STORE'S OWN (retire-legacy, 10-17; the owner's change #240).
 *
 * Until the legacy deal log was retired for listings, a building correction on a listing wrote its change through the listing's
 * store (one line, kind listing_facts) and then the old diff logger wrote the same change again as a "deal" line (#240:
 * set_size, sizeSf 6800, 0.15 s after #239's spaceSf 6800). Two lines for one change: an undo of either would put the
 * size back twice, and the history read it twice.
 *
 * A duplicate is found by typed facts only: a "deal" line whose every field matches a store line of the same record (the
 * listing itself, or the deal's building) with the same value after, within two seconds. It is never deleted (rule 5): it
 * is marked status "duplicate" with "duplicate of #<the store's line>", so the history and undo pass over it and the
 * store's line stays the one record of the change.
 */
import { and, eq, gte } from "drizzle-orm";
import { inList } from "../inList";
import { deals, recordChanges } from "../../drizzle/schema";
import { getDb } from "../db";
import { DUPLICATE } from "../entities/store";

/** The fields of an old "deal" line, and where the same fact is kept by a store. */
const SAME_FACT: Record<string, Array<{ kind: "listing_facts" | "building_facts"; field: string }>> = {
  sizeSf: [{ kind: "listing_facts", field: "spaceSf" }, { kind: "building_facts", field: "buildingSf" }],
  title: [{ kind: "listing_facts", field: "title" }],
  stage: [{ kind: "listing_facts", field: "stage" }],
  kind: [{ kind: "listing_facts", field: "kind" }],
  address: [{ kind: "building_facts", field: "address" }],
  city: [{ kind: "building_facts", field: "city" }],
};

export type ChangeLine = { id: number; businessId: number; kind: string; recordId: number; op: string; patch: unknown; after: unknown; status: string; createdAt: Date | string };
export type Duplicate = { id: number; businessId: number; recordId: number; op: string; patch: Record<string, unknown>; of: number };

/** A stored value as one thing to compare: a figure as its number, anything else as its text. Pure. */
const valueOf = (v: unknown): string => {
  if (v == null) return "";
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v.split(",").join(""))) ? Number(v.split(",").join("")) : NaN;
  return Number.isNaN(n) ? String(v) : String(n);
};

/**
 * The old lines that copy a store's line, from lines already read. `propertyOf`: each deal's building id. Pure.
 */
export function duplicatesAmong(lines: ChangeLine[], propertyOf: Map<number, number | null>, withinMs = 2000): Duplicate[] {
  const store = lines.filter((l) => (l.kind === "listing_facts" || l.kind === "building_facts") && l.status === "applied");
  const out: Duplicate[] = [];
  for (const l of lines) {
    if (l.kind !== "deal" || l.status !== "applied") continue;
    const patch = (l.patch ?? {}) as Record<string, unknown>;
    const fields = Object.keys(patch);
    if (!fields.length) continue;
    const at = new Date(l.createdAt).getTime();
    let of: number | null = null;
    const every = fields.every((f) => (SAME_FACT[f] ?? []).some((where) => {
      const recordId = where.kind === "listing_facts" ? l.recordId : propertyOf.get(l.recordId) ?? null;
      if (recordId == null) return false;
      const hit = store.find((s) => s.businessId === l.businessId && s.kind === where.kind && s.recordId === recordId
        && Math.abs(new Date(s.createdAt).getTime() - at) <= withinMs
        && Object.prototype.hasOwnProperty.call((s.after ?? {}) as object, where.field)
        && valueOf(((s.after ?? {}) as Record<string, unknown>)[where.field]) === valueOf(patch[f]));
      if (hit && (of == null || hit.id < of)) of = hit.id;
      return !!hit;
    }));
    if (every && of != null) out.push({ id: l.id, businessId: l.businessId, recordId: l.recordId, op: l.op, patch, of });
  }
  return out;
}

/** The duplicates on the record of changes since a moment, every business or one. Read only; a read that fails throws. */
export async function findDuplicateChanges(opts: { since: Date; businessId?: number }): Promise<Duplicate[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const lines = await db.select({
    id: recordChanges.id, businessId: recordChanges.businessId, kind: recordChanges.kind, recordId: recordChanges.recordId, op: recordChanges.op,
    patch: recordChanges.patch, after: recordChanges.after, status: recordChanges.status, createdAt: recordChanges.createdAt,
  }).from(recordChanges).where(and(gte(recordChanges.createdAt, opts.since), ...(opts.businessId != null ? [eq(recordChanges.businessId, opts.businessId)] : [])))
    .orderBy(recordChanges.id) as ChangeLine[];
  const dealIds = Array.from(new Set(lines.filter((l) => l.kind === "deal").map((l) => l.recordId)));
  const propertyOf = new Map<number, number | null>();
  if (dealIds.length) {
    for (const d of await db.select({ id: deals.id, propertyId: deals.propertyId }).from(deals).where(inList(deals.id, dealIds))) propertyOf.set(d.id, d.propertyId);
  }
  return duplicatesAmong(lines, propertyOf);
}

/**
 * Each duplicate of ONE business marked, never deleted: status "duplicate", reason "duplicate of #<id>". Only lines still
 * applied are marked (a line undone or marked before is left as it is). Returns the ids marked.
 */
export async function markDuplicateChanges(businessId: number, dups: Duplicate[]): Promise<number[]> {
  // By the record of changes' one writer (entities/store.ts markChangeLine), only while the line still stands applied.
  const { markChangeLine } = await import("../entities/store");
  const marked: number[] = [];
  for (const d of dups.filter((x) => x.businessId === businessId)) {
    if (await markChangeLine(businessId, d.id, { status: DUPLICATE, reason: `duplicate of #${d.of}` }, "applied")) marked.push(d.id);
  }
  return marked;
}
