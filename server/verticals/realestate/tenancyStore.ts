/**
 * The tenancy rows, read and written. Its own small file so the reading above it (tenancyBook.ts:
 * late rent, lease renewals) can be checked without a database.
 */
import { dayIn, leaseState } from "./leaseDay";
import { zoneOf } from "./zone";
import { leaseRecordsOf, type LeaseRecord } from "./leaseRecordStore";

export type Tenancy = {
  id: number; businessId: number; propertyId: number; customerId: number | null; tenantName: string; unit: string | null;
  status: string; notes: string | null;
  /** The typed values (g5-rent): dollars a month, and the lease's days as YYYY-MM-DD. What every count and date reads. */
  rentMonthly: number | null; leaseStartOn: string | null; leaseEndOn: string | null;
  /** The typed facts (g11-tenancy): one value each, as the tools pass them. The lists are read by tenancyFacts.ts. */
  balanceAmount: number | null; balanceAsOf: string | null; balanceSince: string | null;
  lateChargePercent: number | null; lateChargeAfterDay: number | null; lateChargeOnNnn: boolean | null; lateChargeSaidOn: string | null;
  bed: string | null; guarantorName: string | null; guarantorContact: string | null; certifiedOn: string | null; recertifyBy: string | null;
  noticeGiven: boolean; noticeOn: string | null; moveOutOn: string | null; moveOutOnPrecision: string | null; moveOutTurnTaskId: number | null; noticeFrom: string | null;
  signedDealId: number | null; signedOn: string | null; fellThroughOn: string | null;
  /** The rent a square foot as said or agreed (D11): figure, unit, basis. */ rentRateValue: number | null; rentRateUnit: string | null; rentRateBasis: string | null;
  /** Raised by every write of the facts (tenancyFacts.ts saveTenancy): the guard against two writes at once. */
  factsVersion: number;
  /**
   * Where it came from, the import's own key, the lease as read (its own typed rows, leaseRecordStore.ts; step 6) and its
   * file, and when it was put on file.
   */
  source: string | null; externalRef: string | null; terms: LeaseRecord | null; leaseDocumentId: number | null; createdAt: Date; updatedAt: Date;
  /** The upload whose import made it (G3.14b), by its id; null for one made any other way. */
  importedFromDocumentId: number | null;
};

/**
 * THE TENANCIES, READ THROUGH THE TENANCY'S STORE (G3.2; brief item 5): each row as its contract types it (a value that is
 * not of its fact's type reads as unknown, never as a value), with its bookkeeping (version, when it was made), under the
 * column names every reader already uses. `filter` is the contract's own search (status, propertyId, tenantContactId...).
 * A read that fails throws: it is never "no tenants".
 */
export async function tenancyRows(businessId: number, filter: Record<string, unknown> = {}, opts: { where?: import("drizzle-orm").SQL[] } = {}): Promise<Tenancy[]> {
  const { TENANCY, TENANCY_STORE } = await import("./entities");
  const found = await TENANCY_STORE.find(businessId, filter, opts);
  if (!Array.isArray(found)) throw new Error(found.refused);
  const leases = await leaseRecordsOf(businessId, "tenancy", found.map((p) => p.id));
  return found.map((p) => tenancyView(TENANCY, p, leases.get(p.id) ?? null)).sort((a, b) => a.id - b.id);
}

/**
 * A tenancy's typed facts under their column names, with its bookkeeping, and its lease as read from its own rows (the old
 * JSON column on the row is no longer read: it is left out). Pure.
 */
export function tenancyView(c: import("../../entities/defineEntity").EntityContract, p: import("../../entities/defineEntity").Projection, lease: LeaseRecord | null): Tenancy {
  const { terms: _old, ...bookkeeping } = p.bookkeeping;
  const out: Record<string, unknown> = { ...bookkeeping, id: p.id };
  // A money fact (the rent a square foot) is one fact of three columns: each column its own part of it.
  for (const d of Object.values(c.fields)) out[d.key] = d.part ? ((p.facts[d.fact] as Record<string, unknown> | null)?.[d.part] ?? null) : p.facts[d.fact] ?? null;
  out.terms = lease;
  return out as unknown as Tenancy;
}

/** Every tenancy that is not over: in place, or with a lease still to start. One read. */
async function liveTenancies(businessId: number): Promise<{ rows: Tenancy[]; today: string }> {
  const rows = await tenancyRows(businessId, { status: ["current", "future"] });
  return { rows, today: dayIn(await zoneOf(businessId)) };
}

/**
 * The tenants in place now, across the business's buildings: by DATE (Bug 175; leaseDay.ts). A
 * lease that starts after today is not in place, whatever its row says, and one whose start day
 * has come is, without anyone having touched it. Every list of "current tenants" reads this:
 * late rent, renewals, the rent roll, the building's summary, the tenants named in a turn.
 */
export async function currentTenancies(businessId: number): Promise<Tenancy[]> {
  const { rows, today } = await liveTenancies(businessId);
  return rows.filter((t) => leaseState(t, today) === "current");
}

/** Both, in one read: who is in place, and whose lease is still to start. */
export async function standingTenancies(businessId: number): Promise<{ current: Tenancy[]; future: Tenancy[] }> {
  const { rows, today } = await liveTenancies(businessId);
  return { current: rows.filter((t) => leaseState(t, today) === "current"), future: rows.filter((t) => leaseState(t, today) === "future") };
}

/** The tenants whose lease has not started yet: on file, not in place, named as "starts <date>". */
export async function futureTenancies(businessId: number): Promise<Tenancy[]> {
  const { rows, today } = await liveTenancies(businessId);
  return rows.filter((t) => leaseState(t, today) === "future");
}

/**
 * One tenancy by its id, WHATEVER its status: a tenant who has moved out is "past" and is in no
 * list of current tenants, and a unit turn still has to read what they owe (New feature 73).
 */
export async function tenancyById(businessId: number, id: number): Promise<Tenancy | null> {
  const { TENANCY, TENANCY_STORE } = await import("./entities");
  const p = await TENANCY_STORE.get(businessId, id);
  return p ? tenancyView(TENANCY, p, (await leaseRecordsOf(businessId, "tenancy", [id])).get(id) ?? null) : null;
}

/** The tenants who have moved out, in one read (New feature 73: who still owes after leaving). */
export async function pastTenancies(businessId: number): Promise<Tenancy[]> {
  return tenancyRows(businessId, { status: ["past"] });
}

