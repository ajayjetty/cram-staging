/**
 * THE ONE DOOR FOR HIS SAVED AUDIENCES (G3.14c, 10-18). Every write of an audience (customerSegments) goes through
 * SEGMENT_STORE (entities/horizontal/segment.ts), here: saved, its rules or name changed, taken away. Nothing is deleted
 * (rule 5): one he takes away is marked removed and every read below leaves it out. Reads are the store's, scoped to his
 * business, handed back as the row every reader already reads (store.ts columnsOf).
 *
 * A write that is refused THROWS (G8): with no audience, or its old rule, a campaign would go to the wrong people.
 *
 * Shared code: it names no trade. Nothing here reads his words.
 */
import type { CustomerSegment } from "../drizzle/schema";
import { SEGMENT, SEGMENT_RULES, SEGMENT_STORE } from "./entities/horizontal/segment";
import { columnsOf, type StoreCtx, type Written } from "./entities/store";
import type { SegmentCriteria } from "./segments";
import { nullsStated } from "./entities/stated";

/** A saved audience as every reader reads it: its row, with its rules assembled from their own columns (`criteria`). */
export type Audience = Omit<CustomerSegment, "oldCriteria"> & { criteria: SegmentCriteria };

/** The rules of a row, from their typed columns: a rule with no value is none. Pure. */
export function criteriaOf(row: Pick<CustomerSegment, (typeof SEGMENT_RULES)[number]>): SegmentCriteria {
  const out: Record<string, unknown> = {};
  for (const k of SEGMENT_RULES) if (row[k] != null) out[k] = row[k];
  return out as SegmentCriteria;
}

/** The row as a reader reads it. Pure. */
function audienceOf(row: CustomerSegment): Audience {
  const { oldCriteria: _old, ...rest } = row;
  return { ...rest, criteria: criteriaOf(row) };
}

/** The rules as the contract's facts: each rule given; a change sets every rule (one not given is taken off). Pure. */
function ruleFacts(c: SegmentCriteria, whole: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of SEGMENT_RULES) {
    const v = (c as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = v;
    else if (whole) out[k] = null;
  }
  return out;
}

function wrote(w: Written): number {
  if (!w.ok) throw new Error(`The audience was not saved: ${w.refused}`);
  return w.id;
}

/** His saved audiences, newest first; one he took away is none. */
export async function audienceRows(businessId: number): Promise<Audience[]> {
  return ((await SEGMENT_STORE.rows(businessId)) as CustomerSegment[]).map(audienceOf);
}

/** One saved audience of his business by its #id; undefined when it is not on file (another business's, or taken away). */
export async function audienceById(businessId: number, id: number): Promise<Audience | undefined> {
  const p = await SEGMENT_STORE.get(businessId, id);
  return p ? audienceOf(columnsOf(SEGMENT as never, p) as CustomerSegment) : undefined;
}

/** A new audience by its name and rules (each rule its own column): its #id. Refused, it throws. */
export async function saveAudience(businessId: number, a: { name: string; criteria: SegmentCriteria; /** What the crew made it for (customerSegments.madeFor). */ madeFor?: string }, ctx: StoreCtx = {}): Promise<number> {
  return wrote(await SEGMENT_STORE.create(businessId, { name: a.name, ...ruleFacts(a.criteria, false) }, { ...ctx, ...(a.madeFor ? { columns: { ...(ctx.columns ?? {}), madeFor: a.madeFor } } : {}) }));
}

/** Its name or its rules changed (new rules replace the old ones whole); only what moved is written and logged. Refused, it throws. */
export async function changeAudience(businessId: number, id: number, patch: { name?: string; criteria?: SegmentCriteria }, ctx: StoreCtx = {}): Promise<number> {
  const facts = { ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.criteria !== undefined ? ruleFacts(patch.criteria, true) : {}) };
  return wrote(await SEGMENT_STORE.update(businessId, id, facts, { ...ctx, clear: nullsStated(facts) }));
}

/** Taken away by him: marked removed, with its line on the record of changes. Never deleted. */
export function removeAudience(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return SEGMENT_STORE.remove(businessId, id, ctx);
}
