/**
 * THE ONE DOOR FOR HIS OFFERS (G3.14c, 10-18). Every write of an offer goes through OFFER_STORE
 * (entities/horizontal/offer.ts), here: made, changed, expired, withdrawn. Nothing is deleted (rule 5): an offer he takes
 * away is marked withdrawn and every read below leaves it out. Every read is the store's, handed back as the row the
 * screens and the readers already read (store.ts columnsOf): web and phone keep their shape (rule 10).
 *
 * Shared code: it names no trade. Nothing here reads his words.
 */
import { and, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { offers, type Offer } from "../drizzle/schema";
import { getDb } from "./db";
import { OFFER, OFFER_STORE } from "./entities/horizontal/offer";
import { columnsOf, type StoreCtx, type Written } from "./entities/store";
import { withBusinessScope } from "./tenant";
import { nullsStated } from "./entities/stated";

/** His offers, newest first; a withdrawn offer is none. */
export async function offerRows(businessId: number): Promise<Offer[]> {
  return (await OFFER_STORE.rows(businessId)) as Offer[];
}

/**
 * Offers that are LIVE right now: active, and within any start and end. What his marketing, his pages, the receptionist
 * and the website assistant quote.
 */
export async function liveOffers(businessId: number, now = Date.now()): Promise<Offer[]> {
  return (await offerRows(businessId)).filter((o) =>
    o.status === "active"
    && (!o.startsAt || new Date(o.startsAt).getTime() <= now)
    && (!o.endsAt || new Date(o.endsAt).getTime() >= now));
}

/** A new offer, from typed facts. `by`: him on the screen ("owner") or the crew ("ai"), kept as the row's bookkeeping. */
export function makeOffer(businessId: number, facts: Record<string, unknown>, by: "owner" | "ai", ctx: StoreCtx = {}): Promise<Written> {
  return OFFER_STORE.create(businessId, facts, { ...ctx, op: ctx.op ?? "create", columns: { createdBy: by } });
}

/** A change to an offer, by its columns (a Date for a day and time); only what moved is written and logged. */
export function changeOffer(businessId: number, id: number, values: Record<string, unknown>, ctx: StoreCtx = {}): Promise<Written> {
  return OFFER_STORE.write(businessId, id, values, { ...ctx, clear: nullsStated(values) });
}

/** Taken away by him: marked withdrawn, with its line on the record of changes; out of every read. Never deleted. */
export function withdrawOffer(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return OFFER_STORE.remove(businessId, id, ctx);
}

/**
 * EVERY LIVE OFFER WHOSE END HAS PASSED, MARKED EXPIRED (the scheduler, every business): through each offer's store, its
 * line on the record of changes, op "expire". The offers it expired are handed back so each owner is told. Only a
 * still-active offer past its end is moved: run again, it moves nothing.
 */
export async function expireDueOffers(now = new Date()): Promise<Offer[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const due = await db.select({ id: offers.id, businessId: offers.businessId }).from(offers)
    .where(and(eq(offers.status, "active"), isNotNull(offers.endsAt), lte(offers.endsAt, now), isNull(offers.withdrawnAt)));
  const out: Offer[] = [];
  for (const d of due) {
    const w = await withBusinessScope(d.businessId, () => OFFER_STORE.update(d.businessId, d.id, { status: "expired" }, { op: "expire" }));
    if (w.ok && w.changed.length) out.push(columnsOf(OFFER as never, w.after) as Offer);
    else if (!w.ok) console.error(`[offers] biz=${d.businessId}: offer #${d.id} could not be marked ended: ${w.refused}`);
  }
  return out;
}
