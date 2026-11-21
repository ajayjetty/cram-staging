/**
 * A TENANT'S FACTS, AS TYPED VALUES (g11-tenancy, 10-17). What a tenant owes, the charges it is made of, the promises,
 * what they were told, payments and write-offs, the late charge he stated, a bed, a guarantor, certification days, a
 * notice, the deal that put them on file, a lease that fell through, and where a renewal stands. Single values are
 * columns on the tenancy; lists are rows of their own (tenancyCharges, tenancyPromises, tenancyPayments,
 * tenancyMessages, tenancyRenewals). They were one JSON value in `notes`, and a value that did not parse read as none;
 * nothing reads `notes` for them now (it stays as it was, rule 5).
 *
 * The tools work on one TenancyFacts value, read by `tenancyFacts` and written back by `saveTenancy`. A row read has its
 * `id`; a row with none is new. Nothing is deleted: a charge no longer owed is marked cleared, one corrected is marked
 * corrected, a plan's instalment replaced is marked not current, a renewal settled is marked closed.
 */
import type { tenancyCharges, tenancyMessages, tenancyPayments, tenancyPromises, tenancyRenewals } from "../../../drizzle/schema";
import { dayIn } from "./leaseDay";
import { nullsStated } from "../../entities/stated";
import { zoneOf } from "./zone";
import type { Tenancy } from "./tenancyStore";
import { periodForm } from "../../entities/datePrecision";

export type ChargeKind = "rent" | "nnn" | "other";
/** One charge: its kind, amount and due day, as he said them (the realtor's #3541). `id`: its row, once kept. */
export type ChargeLine = { id?: number; kind: ChargeKind; amount: number; due?: string };
export type RenewalStatus = "offered" | "countered" | "signed" | "leaving";

export type TenancyFacts = {
  /** `lines`: what the balance is made of, each typed as he said it: its kind, amount and due day. */
  balance?: { amount: number; asOf: string; since?: string; lines?: ChargeLine[] };
  /** A charge that a later one corrected (Claude's typed `corrects`), kept as history: never deleted. */
  correctedCharges?: Array<ChargeLine & { correctedOn: string; by: number }>;
  /** A LATE CHARGE HE STATED (the realtor's #3541), not read from a lease: the percent, the day after which it applies, whether it covers NNN only when he said so. */
  lateCharge?: { percent: number; afterDay: number; onNnn?: boolean; saidOn: string };
  /**
   * `kept` true or false is what the owner said, or a payment that covered it; with neither, its day decides. One with
   * `heldTaskId` is an instalment of a plan he drafted: until that message is sent the tenant has promised nothing.
   */
  promises?: Array<{ id?: number; amount: number; by: string; saidOn: string; kept?: boolean; heldTaskId?: number }>;
  told?: Array<{ id?: number; at: string; kind: "reminder" | "notice" | "plan"; legalWeight?: boolean; heldTaskId?: number }>;
  /** What a kind of building keeps on a tenant (New feature 54), each as the owner said it. */
  bed?: string;
  guarantor?: { name: string; contact?: string };
  /** The day the household's income was certified, and the day recertification is due. Never worked out. */
  certifiedOn?: string;
  recertifyBy?: string;
  /** The tenant has given notice (New feature 73). One from an AppFolio unit status has `from: "appfolio"` and no turn until one is opened. */
  moveOut?: { noticeOn?: string; moveOutOn?: string; /** How exact the move-out was said (2.11a); none is a day. */ moveOutOnPrecision?: string; turnTaskId?: number; from?: "appfolio" };
  /**
   * Put on file by the signing of a listing's deal (Flow 2, 10-06): the deal and the day. The terms agreed on it are typed on
   * its round (dealTerms), the one place they live; the tenancy keeps the agreed rent as the round states it (D11).
   */
  signedOnDeal?: { dealId: number; on: string };
  /** The lease never started: it fell through before its first day, and the tenancy was closed that day (Bug 233). */
  fellThrough?: { on: string };
  /** Payments recorded (g11): the amount and the day. */
  paid?: Array<{ id?: number; amount: number; on: string }>;
  /** What a tenant who has moved out still owed and he wrote off (New feature 73): the amount and the day, kept as history. */
  writtenOff?: Array<{ id?: number; amount: number; at: string }>;
  /** Renewals that were signed and written onto the lease: the lease's own end is what counts after that. */
  pastRenewals?: Array<{ id?: number; at: string; newEndOn?: string; newRentMonthly?: number }>;
  /** Where the renewal being settled stands; `history` its earlier steps, oldest first. */
  renewal?: { id?: number; status: RenewalStatus; at: string; newEndOn?: string; newRentMonthly?: number; note?: string; history?: Array<{ status: string; at: string; newRentMonthly?: number }> };
};

type ChargeRow = typeof tenancyCharges.$inferSelect;
type PromiseRow = typeof tenancyPromises.$inferSelect;
type PaymentRow = typeof tenancyPayments.$inferSelect;
type MessageRow = typeof tenancyMessages.$inferSelect;
type RenewalRow = typeof tenancyRenewals.$inferSelect;
/** A tenancy's list rows, as read. */
export type FactRows = { charges: ChargeRow[]; promises: PromiseRow[]; payments: PaymentRow[]; messages: MessageRow[]; renewals: RenewalRow[] };

/**
 * THE TENANCY'S SINGLE FACTS AS ITS TOOLS HOLD THEM, ONE TABLE FOR THE READER AND THE WRITER (rule 1: the reader factsOf and
 * the writer factColumns were two hand maps of the same twenty columns). Each part of TenancyFacts is the tenancy contract's
 * own fields (entities/tenancy.ts), by name: a group is on the tenancy when the fields it `needs` hold a value (or its
 * `flag` is true), and taking it off writes each of its fields as none. A field named here that is no field of the
 * contract fails the server at start (checkedParts, below), so the table never drifts from the contract.
 */
const PARTS = {
  balance: { fields: { amount: "balanceAmount", asOf: "balanceAsOf", since: "balanceSince" }, needs: ["amount", "asOf"] },
  lateCharge: { fields: { percent: "lateChargePercent", afterDay: "lateChargeAfterDay", onNnn: "lateChargeOnNnn", saidOn: "lateChargeSaidOn" }, needs: ["percent", "afterDay"] },
  guarantor: { fields: { name: "guarantorName", contact: "guarantorContact" }, needs: ["name"] },
  moveOut: { fields: { noticeOn: "noticeOn", moveOutOn: "moveOutOn", moveOutOnPrecision: "moveOutOnPrecision", turnTaskId: "moveOutTurnTaskId", from: "noticeFrom" }, needs: [], flag: "noticeGiven" },
  signedOnDeal: { fields: { dealId: "signedDealId", on: "signedOn" }, needs: ["dealId"] },
  fellThrough: { fields: { on: "fellThroughOn" }, needs: ["on"] },
} as const;
/** The single values of TenancyFacts that are one field each, by the same name. */
const SINGLES = ["bed", "certifiedOn", "recertifyBy"] as const;
type PartName = keyof typeof PARTS;
/** The columns a tenancy's facts are built from: every field the table names. */
type FactColumns = Record<string, unknown>;
/** The table's fields, checked against the tenancy's contract when it is first used. */
let checked = false;
async function checkedParts(): Promise<void> {
  if (checked) return;
  const { TENANCY } = await import("./entities/tenancy");
  const names = [...Object.values(PARTS).flatMap((g) => [...Object.values(g.fields), ...("flag" in g ? [g.flag] : [])]), ...SINGLES];
  const missing = names.filter((n) => !(TENANCY as unknown as { fields: Record<string, unknown> }).fields[n]);
  if (missing.length) throw new Error(`tenancyFacts: ${missing.join(", ")} is no field of the tenancy's contract`);
  checked = true;
}
const has = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && v === "");

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : String(d));
const byId = <T extends { id: number }>(a: T, b: T) => a.id - b.id;

/** One tenancy's facts, from its columns and its list rows (already its own, oldest first). Pure. */
export function factsOf(t: FactColumns, rows: FactRows): TenancyFacts {
  const f: TenancyFacts = {};
  const line = (c: ChargeRow): ChargeLine => ({ id: c.id, kind: c.kind as ChargeKind, amount: Number(c.amount), ...(c.dueOn ? { due: c.dueOn } : {}) });
  // EACH GROUP OF SINGLE FACTS FROM THE ONE TABLE (PARTS): on the tenancy when its needed fields hold a value (or its flag).
  const g = f as Record<string, unknown>;
  for (const [name, part] of Object.entries(PARTS) as Array<[PartName, (typeof PARTS)[PartName]]>) {
    const on = "flag" in part ? t[part.flag] === true : (part.needs as readonly string[]).every((k) => has(t[(part.fields as Record<string, string>)[k]]));
    if (!on) continue;
    const v: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(part.fields as Record<string, string>)) if (has(t[col])) v[k] = t[col];
    g[name] = v;
  }
  for (const k of SINGLES) if (has(t[k])) g[k] = t[k];
  if (f.balance) {
    const lines = rows.charges.filter((c) => c.status === "open").map(line);
    if (lines.length) f.balance.lines = lines;
    f.balance.amount = Number(f.balance.amount);
  }
  if (f.lateCharge) { f.lateCharge.percent = Number(f.lateCharge.percent); f.lateCharge.saidOn = f.lateCharge.saidOn ?? ""; }
  if (f.signedOnDeal) f.signedOnDeal.on = f.signedOnDeal.on ?? "";
  if (f.moveOut && f.moveOut.from !== "appfolio") delete f.moveOut.from;
  const corrected = rows.charges.filter((c) => c.status === "corrected");
  if (corrected.length) f.correctedCharges = corrected.map((c) => ({ ...line(c), correctedOn: c.correctedOn ?? "", by: Number(c.correctedBy) }));
  const promises = rows.promises.filter((p) => p.current);
  if (promises.length) f.promises = promises.map((p) => ({ id: p.id, amount: Number(p.amount), by: periodForm(String(p.byOn), (p as { byOnPrecision?: string | null }).byOnPrecision), saidOn: p.saidOn, ...(p.kept != null ? { kept: p.kept } : {}), ...(p.heldTaskId != null ? { heldTaskId: p.heldTaskId } : {}) }));
  if (rows.messages.length) f.told = rows.messages.map((m) => ({ id: m.id, at: iso(m.at), kind: m.kind as "reminder" | "notice" | "plan", ...(m.legalWeight ? { legalWeight: true } : {}), ...(m.heldTaskId != null ? { heldTaskId: m.heldTaskId } : {}) }));
  const paid = rows.payments.filter((p) => p.kind === "paid");
  if (paid.length) f.paid = paid.map((p) => ({ id: p.id, amount: Number(p.amount), on: p.paidOn }));
  const off = rows.payments.filter((p) => p.kind === "written_off");
  if (off.length) f.writtenOff = off.map((p) => ({ id: p.id, amount: Number(p.amount), at: p.paidOn }));
  const past = rows.renewals.filter((r) => r.onLease);
  if (past.length) f.pastRenewals = past.map((r) => ({ id: r.id, at: iso(r.at), ...(r.newEndOn ? { newEndOn: r.newEndOn } : {}), ...(r.newRentMonthly != null ? { newRentMonthly: Number(r.newRentMonthly) } : {}) }));
  const open = rows.renewals.filter((r) => r.open && !r.onLease);
  const now = open[open.length - 1];
  if (now) {
    f.renewal = {
      id: now.id, status: now.status as RenewalStatus, at: iso(now.at),
      ...(now.newEndOn ? { newEndOn: now.newEndOn } : {}),
      ...(now.newRentMonthly != null ? { newRentMonthly: Number(now.newRentMonthly) } : {}), ...(now.note ? { note: now.note } : {}),
      history: open.map((r) => ({ status: r.status, at: iso(r.at), ...(r.newRentMonthly != null ? { newRentMonthly: Number(r.newRentMonthly) } : {}) })),
    };
  }
  return f;
}

/** Each tenancy's facts, by its id: the columns on the rows given, and their list rows read through each list's store (its
 *  typed projection), one read each. A read that fails throws. */
export async function tenancyFacts(businessId: number, rows: Tenancy[]): Promise<Map<number, TenancyFacts>> {
  await checkedParts();
  const out = new Map<number, TenancyFacts>();
  if (!rows.length) return out;
  const S = await import("./entities");
  const ids = rows.map((r) => r.id);
  /** One list's rows of these tenancies, as typed by its contract. */
  const listOf = async <T>(store: { find: (b: number, f: Record<string, unknown>) => Promise<Array<{ id: number; facts: Record<string, unknown> }> | { refused: string }> }): Promise<T[]> => {
    const found = await store.find(businessId, { tenancyId: ids });
    if (!Array.isArray(found)) throw new Error(found.refused);
    return found.map((p) => ({ id: p.id, ...p.facts }) as unknown as T);
  };
  // One after another: the pool is small and a turn already holds part of it.
  const charges = await listOf<ChargeRow>(S.TENANCY_CHARGE_STORE);
  const promises = await listOf<PromiseRow>(S.TENANCY_PROMISE_STORE);
  const payments = await listOf<PaymentRow>(S.TENANCY_PAYMENT_STORE);
  const messages = await listOf<MessageRow>(S.TENANCY_MESSAGE_STORE);
  const renewals = await listOf<RenewalRow>(S.TENANCY_RENEWAL_STORE);
  for (const t of rows) {
    const mine = <T extends { tenancyId: number; id: number }>(xs: T[]) => xs.filter((x) => x.tenancyId === t.id).sort(byId);
    out.set(t.id, factsOf(t, { charges: mine(charges), promises: mine(promises), payments: mine(payments), messages: mine(messages), renewals: mine(renewals) }));
  }
  return out;
}

/** One tenancy's facts. A read that fails throws. */
export async function factsOfTenancy(t: Tenancy): Promise<TenancyFacts> {
  return (await tenancyFacts(t.businessId, [t])).get(t.id) ?? {};
}

/** The single facts as their columns. Pure. */
export function factColumns(f: TenancyFacts): FactColumns {
  // From the one table (PARTS): each group's fields from its parts (a part none, or the group not on the tenancy, is none),
  // its flag true while the group is on it; the singles by their own names.
  const out: FactColumns = {};
  const g = f as Record<string, unknown>;
  for (const [name, part] of Object.entries(PARTS) as Array<[PartName, (typeof PARTS)[PartName]]>) {
    const v = (g[name] ?? null) as Record<string, unknown> | null;
    for (const [k, col] of Object.entries(part.fields as Record<string, string>)) out[col] = v && has(v[k]) ? v[k] : null;
    if ("flag" in part) out[part.flag] = !!v;
  }
  for (const k of SINGLES) out[k] = has(g[k]) ? g[k] : null;
  return out;
}

/** What a write may change on the lease beside the facts. */
export type LeasePatch = { leaseEndOn?: string; rentMonthly?: number; /** "past" once the keys are back, "current" if that is undone (New feature 73). */ status?: "current" | "past" };

/** A form's values without the ones not given (a create takes no null for "none"). Pure. */
const given = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

/**
 * ONE TENANCY'S FACTS WRITTEN BACK, with the lease's end, rent or status when given; `facts` null writes only those.
 *
 * THROUGH THE STORES (entity contracts, G3.2): the tenancy's columns by its store, each list's rows by theirs, in ONE
 * transaction (the change set the call is in, or one of its own), every row that moved with its line on the record of
 * changes. WRITTEN ONLY IF NOTHING ELSE WROTE THE TENANCY SINCE `t` WAS READ: its version (factsVersion) is the store's
 * guard (StoreCtx.expectVersion), checked under the row's lock before anything is written. False when someone else wrote
 * first: nothing is saved and the caller reads again. A refusal of the contracts throws RefusedWrite: nothing is kept.
 *
 * Nothing is deleted: a charge no longer owed is marked cleared, one corrected is marked corrected, a plan's instalment
 * replaced is marked not current, a renewal no longer standing has its steps closed.
 */
export async function saveTenancy(t: Pick<Tenancy, "id" | "businessId" | "factsVersion">, facts: TenancyFacts | null, patch: LeasePatch = {}, ctx: { said?: string; op?: string } = {}): Promise<boolean> {
  const S = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const biz = t.businessId;
  const today = dayIn(await zoneOf(biz));
  const op = ctx.op ?? "facts";
  const said = ctx.said;
  /** A store's answer: written, or refused (the whole write rolls back). */
  const sure = <W extends { ok: boolean; refused?: string }>(w: W): W => { if (!w.ok) throw new RefusedWrite(String(w.refused)); return w; };
  /** One list's rows of this tenancy, as typed. */
  const rowsOf = async (store: { find: (b: number, f: Record<string, unknown>) => Promise<Array<{ id: number; facts: Record<string, unknown> }> | { refused: string }> }, filter: Record<string, unknown>) => {
    const found = await store.find(biz, { tenancyId: [t.id], ...filter });
    if (!Array.isArray(found)) throw new Error(found.refused);
    return found;
  };
  return inOneTransaction(biz, async () => {
    // THE TENANCY'S WHOLE STATE, STATED (rule 2, the owner's lifecycle rule 10-20): `facts` is the tenancy's facts as every
    // caller reads them first (tenancyFacts: tenancyBook.ts saveFacts, tenancyOps.ts saveOrRefuse) and its door changes, so a
    // part it no longer holds is one the door took off (a balance paid off) and is named to be taken off; the store writes
    // only the columns that moved. `facts` null writes the lease's end, rent or status only, and takes nothing off.
    const cols = facts ? factColumns(facts) : {};
    const w = await S.TENANCY_STORE.write(biz, t.id, { ...cols, ...patch }, { domain: true, expectVersion: t.factsVersion, op, said, clear: nullsStated(cols) });
    if (!w.ok && w.stale) return false;
    sure(w);
    if (!facts) return true;
    const own = { tenancyId: t.id };

    // CHARGES: a line on file stays; one corrected is marked so; one no longer owed is marked cleared; a new one is added.
    const openNow = await rowsOf(S.TENANCY_CHARGE_STORE, { status: ["open"] });
    const lines = facts.balance?.lines ?? [];
    const keptIds = new Set(lines.map((l) => l.id).filter((id): id is number => id != null));
    const corrected = new Map((facts.correctedCharges ?? []).filter((c) => c.id != null).map((c) => [c.id!, c]));
    for (const row of openNow) {
      if (keptIds.has(row.id)) continue;
      const c = corrected.get(row.id);
      sure(await S.TENANCY_CHARGE_STORE.update(biz, row.id, c ? { status: "corrected", correctedOn: c.correctedOn, correctedBy: c.by } : { status: "cleared", closedOn: today }, { domain: true, op: c ? "correct" : "clear", said }));
    }
    for (const l of lines.filter((x) => x.id == null)) sure(await S.TENANCY_CHARGE_STORE.create(biz, given({ ...own, kind: l.kind, amount: l.amount, dueOn: l.due, status: "open" }), { op, said }));
    // A charge added and corrected in the same call: kept as corrected.
    for (const c of (facts.correctedCharges ?? []).filter((x) => x.id == null)) sure(await S.TENANCY_CHARGE_STORE.create(biz, given({ ...own, kind: c.kind, amount: c.amount, dueOn: c.due, status: "corrected", correctedOn: c.correctedOn, correctedBy: c.by }), { op, said }));

    // PROMISES: one on file has its kept and held message written; one no longer in the list (a plan drafted again) is marked not current.
    const promisesNow = await rowsOf(S.TENANCY_PROMISE_STORE, { current: true });
    const byId = new Map((facts.promises ?? []).filter((p) => p.id != null).map((p) => [p.id!, p]));
    for (const row of promisesNow) {
      const p = byId.get(row.id);
      // Only the parts the promise states (rule 2): a part it does not hold leaves the one on file.
      const parts = p ? given({ kept: p.kept, heldTaskId: p.heldTaskId }) : { current: false };
      if (!Object.keys(parts).length) continue;
      sure(await S.TENANCY_PROMISE_STORE.update(biz, row.id, parts, p ? { op, said } : { domain: true, op: "replace", said }));
    }
    for (const p of (facts.promises ?? []).filter((x) => x.id == null)) sure(await S.TENANCY_PROMISE_STORE.create(biz, given({ ...own, amount: p.amount, byOn: p.by, saidOn: p.saidOn, kept: p.kept, heldTaskId: p.heldTaskId }), { op, said }));

    // WHAT THEY WERE TOLD, PAYMENTS AND WRITE-OFFS: added, never changed.
    for (const m of (facts.told ?? []).filter((x) => x.id == null)) sure(await S.TENANCY_MESSAGE_STORE.create(biz, given({ ...own, kind: m.kind, at: m.at, legalWeight: m.legalWeight, heldTaskId: m.heldTaskId }), { op, said }));
    for (const p of (facts.paid ?? []).filter((x) => x.id == null)) sure(await S.TENANCY_PAYMENT_STORE.create(biz, { ...own, kind: "paid", amount: p.amount, paidOn: p.on }, { op, said }));
    for (const p of (facts.writtenOff ?? []).filter((x) => x.id == null)) sure(await S.TENANCY_PAYMENT_STORE.create(biz, { ...own, kind: "written_off", amount: p.amount, paidOn: p.at }, { op, said }));

    // RENEWALS: a step with no row is added; a renewal no longer standing (signed onto the lease, or settled) has its steps closed.
    if (!facts.renewal) {
      for (const row of await rowsOf(S.TENANCY_RENEWAL_STORE, { open: true })) sure(await S.TENANCY_RENEWAL_STORE.update(biz, row.id, { open: false }, { domain: true, op: "settle", said }));
    }
    for (const p of (facts.pastRenewals ?? []).filter((x) => x.id == null)) {
      sure(await S.TENANCY_RENEWAL_STORE.create(biz, given({ ...own, status: "signed", at: p.at, newEndOn: p.newEndOn, newRentMonthly: p.newRentMonthly, open: false, onLease: true }), { op, said }));
    }
    const r = facts.renewal;
    if (r && r.id == null) {
      sure(await S.TENANCY_RENEWAL_STORE.create(biz, given({ ...own, status: r.status, at: r.at, newEndOn: r.newEndOn, newRentMonthly: r.newRentMonthly, note: r.note, open: true, onLease: false }), { op, said }));
    }
    return true;
  });
}
