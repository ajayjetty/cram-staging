/**
 * A LEASE AS READ, KEPT AS TYPED ROWS (step 6, 10-19; contracts entities/leaseRecord.ts).
 *
 * lease_terms works on one LeaseRecord value (leaseTerms.ts): the lease's terms, the day it was read, the amendments read
 * into it and the unsigned ones kept beside it as proposed. It was one JSON value on the tenancy (tenancies.terms) and on a
 * client's follow-up (followUpRecords.lease); now it is one leaseRecords row and a leaseRecordTerms row per term, every part
 * typed. This module is the one reader and writer: `leaseRecordsOf` assembles the value from the rows, `writeLeaseRecord`
 * writes it back as rows in the transaction of the tenancy's or the follow-up's own write. Nothing is deleted: a term the
 * value no longer has is marked removedAt.
 */
import { isNull } from "drizzle-orm";
import { rowsOf } from "../../entities/store";
import { nullsStated } from "../../entities/stated";
import { leaseRecords, leaseRecordTerms } from "../../../drizzle/schema";
import type { LeaseTerms, Quoted, RentFigures } from "./leaseTerms";
import type { LeaseTermKind } from "./entities/leaseRecord";

/** The lease as read, as lease_terms works on it. */
export type LeaseRecord = { terms: LeaseTerms; readOn: string; amendments?: number[]; proposed?: Array<{ terms: LeaseTerms; on: string }> };
/** Whose lease it is: a tenancy's, or a client's follow-up's. */
export type LeaseOwner = "tenancy" | "followUp";


type TermRow = typeof leaseRecordTerms.$inferSelect;
type TermValues = Omit<typeof leaseRecordTerms.$inferInsert, "id" | "businessId" | "leaseRecordId" | "position" | "createdAt" | "removedAt">;
/** Any term as stored: a Quoted with whichever parts its kind has. */
type AnyTerm = Quoted & { on?: string; from?: string; fromOn?: string; replaces?: string[]; replacedBy?: string; figures?: RentFigures;
  kind?: string; noticeDays?: number; noticeBy?: string; cap?: string; renewBy?: string; item?: string; who?: string; sf?: number };

const SINGLES = ["start", "end", "nnn", "deposit", "insurance", "premises", "dated"] as const;
const LISTS = [["rentSteps", "rentStep"], ["options", "option"], ["repairs", "repair"]] as const;

/** One term's typed columns from its value. Pure. */
function termValues(term: LeaseTermKind, x: AnyTerm, set: { setNo: number; proposedOn: string | null; replacedOn: string | null }): TermValues {
  return {
    setNo: set.setNo, proposedOn: set.proposedOn, term, replacedOn: set.replacedOn,
    value: x.value, quote: x.quote, page: x.page ?? null, source: x.source ?? null, origin: x.origin ?? null,
    scanned: x.scanned ?? null, signed: x.signed ?? null, readOn: x.readOn ?? null, verified: x.verified ?? null,
    onDay: x.on ?? null, stepFrom: x.from ?? null, stepFromOn: x.fromOn ?? null, stepReplaces: x.replaces ?? null, stepReplacedBy: x.replacedBy ?? null,
    rentAmount: x.figures?.amount ?? null, rentPer: x.figures?.per ?? null, rentYearlyRisePct: x.figures?.yearlyRisePct ?? null,
    optionKind: x.kind ?? null, noticeDays: x.noticeDays ?? null, noticeBy: x.noticeBy ?? null, nnnCap: x.cap ?? null, renewBy: x.renewBy ?? null,
    repairItem: x.item ?? null, repairWho: x.who ?? null, premisesSf: x.sf ?? null,
  };
}

/** A term's value from its row: the parts its row has, none made up. Pure. */
function termOf(r: TermRow): AnyTerm {
  const has = <K extends string, V>(k: K, v: V | null): { [P in K]?: V } => (v == null ? {} : { [k]: v } as { [P in K]: V });
  return {
    value: r.value, quote: r.quote, ...has("page", r.page), ...has("source", r.source as Quoted["source"] | null), ...has("origin", r.origin as Quoted["origin"] | null),
    ...(r.scanned ? { scanned: true as const } : {}), ...(r.signed ? { signed: true as const } : {}), ...has("readOn", r.readOn), ...has("verified", r.verified),
    ...has("on", r.onDay), ...has("from", r.stepFrom), ...has("fromOn", r.stepFromOn), ...has("replaces", r.stepReplaces), ...has("replacedBy", r.stepReplacedBy),
    ...(r.rentAmount != null && r.rentPer ? { figures: { amount: r.rentAmount, per: r.rentPer as RentFigures["per"], ...has("yearlyRisePct", r.rentYearlyRisePct) } } : {}),
    ...has("kind", r.optionKind), ...has("noticeDays", r.noticeDays), ...has("noticeBy", r.noticeBy), ...has("cap", r.nnnCap), ...has("renewBy", r.renewBy),
    ...has("item", r.repairItem), ...has("who", r.repairWho), ...has("sf", r.premisesSf),
  };
}

/** The rows of one set of terms (the lease's, or a proposal's), in order: its terms, then what it keeps as replaced. Pure. */
function setRows(t: LeaseTerms, setNo: number, proposedOn: string | null): TermValues[] {
  const out: TermValues[] = [];
  const set = { setNo, proposedOn, replacedOn: null };
  for (const k of SINGLES) if (t[k]) out.push(termValues(k, t[k] as AnyTerm, set));
  for (const [key, kind] of LISTS) for (const x of (t[key] ?? []) as AnyTerm[]) out.push(termValues(kind, x, set));
  for (const r of t.replaced ?? []) out.push(termValues(r.term, r.was as AnyTerm, { setNo, proposedOn, replacedOn: r.on }));
  return out;
}

/** A set's terms from its rows, in order. Pure. */
function setOf(rows: TermRow[]): LeaseTerms {
  const t: LeaseTerms = {};
  const bag = t as Record<string, unknown>;
  for (const r of rows) {
    const x = termOf(r);
    if (r.replacedOn != null) { (t.replaced ??= []).push({ term: r.term as NonNullable<LeaseTerms["replaced"]>[number]["term"], was: x, on: r.replacedOn }); continue; }
    const list = LISTS.find(([, kind]) => kind === r.term);
    if (list) { ((bag[list[0]] ??= []) as unknown[]).push(x); continue; }
    bag[r.term] = x;
  }
  return t;
}

/**
 * THE LEASES AS READ, BY THEIR OWNER'S ID: each assembled from its rows (the terms in force a later write still has).
 * Owners with none are not in the map. A read that fails throws.
 */
export async function leaseRecordsOf(businessId: number, owner: LeaseOwner, ids: number[]): Promise<Map<number, LeaseRecord>> {
  const out = new Map<number, LeaseRecord>();
  if (!ids.length) return out;
  // Through the lease read's contract and its terms' (the chat's read), by the owner's typed id; one taken back (removedAt,
  // a fact the contracts do not search) left out, as kept. The terms by lease, in their order.
  const { LEASE_READ, LEASE_READ_TERM } = await import("./entities/leaseRecord");
  const recs = await rowsOf<typeof leaseRecords.$inferSelect>(LEASE_READ, businessId, owner === "tenancy" ? { tenancyId: ids } : { followUpId: ids }, { where: [isNull(leaseRecords.removedAt)] });
  if (!recs.length) return out;
  const rows = (await rowsOf<TermRow>(LEASE_READ_TERM, businessId, { leaseReadId: recs.map((r) => r.id) }, { where: [isNull(leaseRecordTerms.removedAt)] }))
    .sort((a, b) => a.leaseRecordId - b.leaseRecordId || a.position - b.position);
  for (const rec of recs) {
    const mine = rows.filter((r) => r.leaseRecordId === rec.id);
    const sets = Array.from(new Set(mine.map((r) => r.setNo))).sort((a, b) => a - b);
    const proposed = sets.filter((n) => n > 0).map((n) => {
      const of = mine.filter((r) => r.setNo === n);
      return { terms: setOf(of), on: of[0].proposedOn ?? "" };
    });
    const ownerId = owner === "tenancy" ? rec.tenancyId : rec.followUpId;
    out.set(Number(ownerId), {
      terms: setOf(mine.filter((r) => r.setNo === 0)), readOn: rec.readOn,
      ...(rec.amendmentIds ? { amendments: [...rec.amendmentIds] } : {}),
      ...(proposed.length ? { proposed } : {}),
    });
  }
  return out;
}

/** One owner's lease as read; null when none is kept. */
export async function leaseRecordOf(businessId: number, owner: LeaseOwner, id: number): Promise<LeaseRecord | null> {
  return (await leaseRecordsOf(businessId, owner, [id])).get(id) ?? null;
}

/**
 * THE LEASE AS READ, WRITTEN AS ITS ROWS (in the transaction of the owner's own write, which the caller opens): its row made
 * or brought up to date, each term at its place, a term the value no longer has marked taken off, never deleted (rule 5).
 * Null: the owner keeps no lease as read; every term on file is marked taken off.
 */
export async function writeLeaseRecord(businessId: number, owner: LeaseOwner, ownerId: number, rec: LeaseRecord | null): Promise<void> {
  // The lease as read and its terms, each through its own store (2.10 B, property): every write checked and logged.
  const { madeRow, storeOf, wrote } = await import("../../entities/store");
  const { syncChildRows } = await import("../../entities/childSync");
  const { LEASE_READ, LEASE_READ_TERM } = await import("./entities/leaseRecord");
  const heads = storeOf(LEASE_READ), terms = storeOf(LEASE_READ_TERM);
  const found = await heads.find(businessId, owner === "tenancy" ? { tenancyId: [ownerId] } : { followUpId: [ownerId] }, { withRemoved: true });
  if (!Array.isArray(found)) throw new Error(`the lease as read could not be read: ${found.refused}`);
  const had = found.sort((a, b) => a.id - b.id)[0];
  const taken = (p: { bookkeeping: Record<string, unknown> }) => p.bookkeeping.removedAt != null;
  if (!rec) {
    if (!had) return;
    if (!taken(had)) wrote(await heads.remove(businessId, had.id));
    await syncChildRows(terms, businessId, "leaseReadId", had.id, [], {}, "a lease's terms");
    return;
  }
  const head = { readOn: rec.readOn, amendmentIds: rec.amendments ? [...rec.amendments] : null };
  let id: number;
  if (had) {
    if (taken(had)) wrote(await heads.restore(businessId, had.id));
    wrote(await heads.write(businessId, had.id, head, { clear: nullsStated(head) }));
    id = had.id;
  } else id = madeRow<{ id: number }>(heads, await heads.add(businessId, { ...(owner === "tenancy" ? { tenancyId: ownerId } : { followUpId: ownerId }), ...head })).id;
  // EACH TERM AT ITS PLACE, NEVER WRITTEN OVER UNSEEN (rule 2, the owner's lifecycle rule 10-20; rule 5): each written over where it
  // differs (the term as it was kept on its line of the record of changes), a new one added after the last place used, one the lease as
  // read no longer has marked taken off (entities/childSync.ts).
  const rows = [...setRows(rec.terms, 0, null), ...(rec.proposed ?? []).flatMap((p, i) => setRows(p.terms, i + 1, p.on))];
  await syncChildRows(terms, businessId, "leaseReadId", id, rows, {}, "a lease's terms");
}
