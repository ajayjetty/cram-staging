/**
 * WHAT MOVED BETWEEN THE PARTIES, ON ITS STORES (G3.5 R3, 10-17; entities/exchange.ts is its contract).
 *
 * One record per deal (exchangeRecords) keyed to the task that carries it on his list, each thing that moved a row of
 * exchangeItems in its order (its item number). Every fact is a typed column; nothing is read from or written to the
 * task's JSON. Every write goes through the stores, the record's version the guard (a write made on what was read before
 * another is refused, `stale`, nothing written). A read that fails throws: it is never "nothing moved".
 */
import { RefusedWrite, type Written } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { inOneTransaction } from "../../tenant";
import type { ExchangeOwedBy, ExchangeSide } from "./entities/exchange";
import { nullsStated } from "../../entities/stated";

/** One item as the exchange's readers take it; `rowId` is its row (bookkeeping), `n` its item number. */
export type ItemRow = {
  rowId?: number;
  n: number;
  who: string; role: string; contactId: number | null;
  sent?: string; owes?: string; by?: ExchangeOwedBy;
  on: string; dueOn?: string;
  /** When it was written and when it came back (epoch ms): the order within one day. */
  at?: number; backAt?: number;
  backOn?: string; back?: string;
  forSide?: ExchangeSide | string;
  discussed?: string;
};
export type ExchangeRecord = { recordId: number; version: number; taskId: number; dealId: number; dealTitle: string; items: ItemRow[] };

const stores = async () => {
  const s = await import("./entities");
  return { exchange: s.EXCHANGE_STORE, item: s.EXCHANGE_ITEM_STORE };
};
const posOf = (p: Projection) => Number(/* rule4-ok: a sort key only, never said or stored */ p.bookkeeping.position ?? 0);
const ms = (v: unknown): number | undefined => (typeof v === "string" && v ? new Date(v).getTime() : undefined);
const iso = (v: number | undefined): string | null => (typeof v === "number" && Number.isFinite(v) ? new Date(v).toISOString() : null);

async function found(p: Promise<Projection[] | { refused: string }>): Promise<Projection[]> {
  const r = await p;
  if (!Array.isArray(r)) throw new Error(r.refused);
  return r;
}

/**
 * One item from its row, its role its party's on the deal (BUILD-1031 rule 5, the desk's ruling 10-30: a person's role on a deal has one
 * home, deal_party.role; the item's own role column keeps what was written and is read by nothing). With no party on the deal, the role is
 * not on file: empty, never the column's copy. Pure.
 */
function itemOf(p: Projection, partyRole: (contactId: number | null, written: string) => string): ItemRow {
  const f = p.facts;
  const contactId = f.contactId == null ? null : Number(f.contactId);
  const out: ItemRow = { rowId: p.id, n: posOf(p), who: String(f.who ?? ""), role: partyRole(contactId, String(f.role ?? "")), contactId, on: String(f.on ?? "") };
  if (f.sent) out.sent = String(f.sent);
  if (f.owes) out.owes = String(f.owes);
  if (f.owedBy) out.by = f.owedBy as ExchangeOwedBy;
  if (f.dueOn) out.dueOn = String(f.dueOn);
  const at = ms(f.writtenAt), back = ms(f.backAt);
  if (at != null) out.at = at;
  if (back != null) out.backAt = back;
  if (f.backOn) out.backOn = String(f.backOn);
  if (f.back) out.back = String(f.back);
  if (f.forSide) out.forSide = String(f.forSide);
  if (f.discussed) out.discussed = String(f.discussed);
  return out;
}

/** Every record of the business (only those matching the contract's `filter`), each with its items in order. Throws when unread. */
export async function exchangeRecords(businessId: number, filter: Record<string, unknown> = {}): Promise<ExchangeRecord[]> {
  const s = await stores();
  const recs = await found(s.exchange.find(businessId, filter));
  if (!recs.length) return [];
  const items = (await found(s.item.find(businessId, { exchangeId: recs.map((r) => r.id) }))).filter((p) => p.facts.removedAt == null);
  const of = new Map<number, Projection[]>();
  for (const p of items) of.set(Number(p.facts.exchangeId), [...(of.get(Number(p.facts.exchangeId)) ?? []), p]);
  // The parties of these deals, read once: an item's role is its person's role on its deal.
  const { DEAL_PARTY_STORE } = await import("./entities");
  const parties = (await found(DEAL_PARTY_STORE.find(businessId, { dealId: Array.from(new Set(recs.map((r) => Number(r.facts.dealId)))) }))).filter((p) => p.facts.removedAt == null);
  const roleOn = (dealId: number) => (contactId: number | null, written: string): string => {
    const mine = contactId == null ? [] : parties.filter((p) => Number(p.facts.dealId) === dealId && Number(p.facts.contactId) === contactId).map((p) => String(p.facts.role ?? ""));
    // Several roles on the deal: the one written with the item when it is one of them, else the first.
    return mine.length ? (mine.indexOf(written) >= 0 ? written : mine[0]) : "";
  };
  return recs.map((r) => ({
    recordId: r.id, version: Number(/* rule4-ok: the record's own version for its write check, never said */ r.bookkeeping.version ?? 0), taskId: Number(r.facts.taskId), dealId: Number(r.facts.dealId), dealTitle: String(r.facts.dealTitle ?? ""),
    items: (of.get(r.id) ?? []).sort((a, b) => posOf(a) - posOf(b) || a.id - b.id).map((p) => itemOf(p, roleOn(Number(r.facts.dealId)))),
  }));
}

const must = (w: Written): Extract<Written, { ok: true }> => {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w;
};

/** An item's facts as its store takes them (none is null, so a value taken off is cleared). Pure. */
const itemFacts = (i: ItemRow) => ({
  who: i.who, role: i.role, contactId: i.contactId ?? null, sent: i.sent ?? null, owes: i.owes ?? null, owedBy: i.owes ? i.by ?? null : null,
  on: i.on, dueOn: i.owes ? i.dueOn ?? null : null, writtenAt: iso(i.at), backOn: i.backOn ?? null, backAt: iso(i.backAt), back: i.back ?? null,
  forSide: i.forSide ?? null, discussed: i.discussed ?? null,
});
const given = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

async function writeItems(businessId: number, recordId: number, was: ItemRow[], now: ItemRow[], ctx: { op: string; said?: string }): Promise<void> {
  const s = await stores();
  const before = new Map(was.filter((i) => i.rowId != null).map((i) => [i.rowId!, i] as const));
  for (const i of now) {
    if (i.rowId != null && before.has(i.rowId)) {
      const old = itemFacts(before.get(i.rowId)!) as Record<string, unknown>, next = itemFacts(i) as Record<string, unknown>;
      // The role column keeps what was written with the item and is never written again: the role is read from the party (rule 5).
      const moved = Object.fromEntries(Object.entries(next).filter(([k, v]) => k !== "role" && old[k] !== v));
      if (Object.keys(moved).length) must(await s.item.update(businessId, i.rowId, moved, { domain: true, op: ctx.op, said: ctx.said, clear: nullsStated(moved) }));
      continue;
    }
    const made = must(await s.item.create(businessId, given({ exchangeId: recordId, ...itemFacts(i) }), { op: ctx.op, said: ctx.said, columns: { position: i.n } }));
    i.rowId = made.id;
  }
}

/** A new record and its items, with its task made by `makeTask` in the same transaction: all or none. */
export async function insertExchange(businessId: number, makeTask: () => Promise<number>, x: { dealId: number; dealTitle: string; items: ItemRow[] }, ctx: { op: string; said?: string }): Promise<{ taskId: number; recordId: number }> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const taskId = await makeTask();
    const rec = must(await s.exchange.create(businessId, { taskId, dealId: x.dealId, dealTitle: x.dealTitle }, { op: ctx.op, said: ctx.said }));
    await writeItems(businessId, rec.id, [], x.items, ctx);
    return { taskId, recordId: rec.id };
  });
}

/**
 * The record written back, only if it is still at the version read: the deal's title when it changed, each item that
 * moved, each item added. `stale`: another write came first, nothing was written. Inside the caller's transaction.
 */
export async function saveExchangeRows(businessId: number, was: ExchangeRecord, next: { dealTitle: string; items: ItemRow[] }, ctx: { op: string; said?: string }): Promise<{ ok: true } | { ok: false; stale: true }> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const head = await s.exchange.update(businessId, was.recordId, next.dealTitle !== was.dealTitle ? { dealTitle: next.dealTitle } : {}, { domain: true, expectVersion: was.version, op: ctx.op, said: ctx.said });
    if (!head.ok) {
      if (head.stale) return { ok: false as const, stale: true as const };
      throw new RefusedWrite(head.refused);
    }
    await writeItems(businessId, was.recordId, was.items, next.items, ctx);
    return { ok: true as const };
  });
}
