/**
 * A REPAIR, ON ITS STORE (G3.3, 10-17; entities/repair.ts is its contract).
 *
 * Each repair is a task on his list (its title, its readable log, its status) and one row in `repairs` keyed to that task,
 * holding every fact of the repair in its own typed column: the building, the unit, the tenant, how it came in, the trade,
 * the urgency, the issue and the words it was told in, and then the vendor, the day, the quote and who approved it, the
 * cost, the invoice and photos, a budget, the day it must be done by, and what the vendor did on their page. A repair is
 * FOUND by its row, never by its task's title, and nothing here is read back from text or from JSON on the task.
 *
 * Every write goes through REPAIR_STORE: checked against the contract, scoped to the business, one transaction with its
 * line on the record of changes, and the repair's version as the guard between the three parties who write it (the manager
 * in chat, the vendor from their page, the building's owner from theirs). A read that fails throws: it is never "none".
 */
import { and, eq, isNull, ne } from "drizzle-orm";
import { inList } from "../../inList";
import { repairFiles, repairs, repairVendorEvents, tasks } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { currentTransaction, inOneTransaction } from "../../tenant";
import { RefusedWrite, rowsOf, type Written } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { byTask, heldRowsOf, type HeldRow } from "./heldSendStore";
import type { RepairTrade, RepairVia, VendorEventKind } from "./entities/vocabularies";
import { nullsStated } from "../../entities/stated";

export type { RepairVia } from "./entities/vocabularies";
export { REPAIR_VIAS } from "./entities/vocabularies";

/** One thing the vendor did on their page. */
export type VendorEvent = { at: string; what: VendorEventKind; note?: string | null };

/**
 * A REPAIR'S ROW, TYPED: every fact of the contract by its name, with the row's own bookkeeping (its id, its version, the
 * vendor page's address and lists, when each message to the tenant was drafted, when it was made).
 */
export type RepairRow = {
  id: number; version: number; createdAt: Date | null;
  taskId: number; propertyId: number | null; propertyLabel: string; unit: string | null;
  tenancyId: number | null; tenantName: string | null; fromPhone: string | null;
  via: RepairVia; reportedWhen: string | null; trade: RepairTrade | null; urgency: "emergency" | "routine";
  issue: string; details: string | null; correctedIssue: string | null;
  vendorId: number | null; vendorName: string | null; scheduledFor: string | null;
  quote: number | null; quoteApproved: boolean | null; quoteAt: string | null; quoteApprovedAt: string | null;
  quoteOwnerId: number | null; quoteOwnerName: string | null; quoteOwnerLimit: number | null;
  quoteOwnerStatus: "waiting" | "approved" | "declined" | null; quoteOwnerAt: string | null; quoteOwnerBy: "page" | "manager" | null; quoteOwnerNote: string | null;
  cost: number | null; costAt: string | null; paid: boolean | null; paidOn: string | null; paidAt: string | null; nnn: boolean | null;
  invoiceFileId: number | null; photoFileIds: number[] | null;
  budget: number | null; budgetAt: string | null; ownerApproval: "approved" | "declined" | null; ownerApprovalAt: string | null; finishBy: string | null;
  vendorEvents: VendorEvent[] | null;
  // Kept by the repair's own doors (keptByDoors), never passed. The photos, the vendor page's files and hidden files and the vendor's events are rows of their
  // own (repairFiles, repairVendorEvents; step 6), read with the row (listsOf).
  vendorSlug: string | null; vendorPageAt: string | null; vendorPageForId: number | null; vendorPageFileIds: number[] | null; vendorPageHiddenFileIds: number[] | null;
  toldReceivedAt: string | null; toldScheduledAt: string | null; toldScheduledFor: string | null; toldDoneAt: string | null;
};

/**
 * WHAT HAS BEEN SAID OF A REPAIR, IN THE SHAPE ITS READERS AND RULES TAKE (who has it, the day, the quote and the owner's
 * answer on it, the cost, the photos, the budget, the vendor's page, what the tenant was told). Made from the row's typed
 * columns (factsOf) and written back to them (saveRepair); never kept as JSON.
 */
export type RepairFacts = {
  vendorId?: number;
  vendorName?: string;
  /** The day it is scheduled for, "YYYY-MM-DD". */
  scheduledFor?: string;
  quote?: {
    amount: number; approved: boolean; at: string; approvedAt?: string;
    /** The building's owner, when the quote is over the OWNER's own limit (New feature 56): their answer, and how it came. */
    owner?: { contactId: number; name: string; /** Null: no limit on file for the owner (Rule 4). */ limit: number | null; status: "waiting" | "approved" | "declined"; at?: string; by?: "page" | "manager"; note?: string | null };
  };
  cost?: { /** Null: the cost is not on file, though its day, invoice or payment is (Rule 4). */ amount: number | null; at: string; paid?: boolean; paidOn?: string; /** The moment it was recorded as paid: a quote recorded AFTER it still waits (Bug 220). */ paidAt?: string; nnn?: boolean; invoiceFileId?: number };
  /** Photos, by the id of the file as it was sent into the chat. */
  photos?: number[];
  /** What was approved with no quote (#3549): the budget as said; the owner's answer on the repair itself; the day it must be done by. */
  budget?: { amount: number; at: string };
  ownerApproval?: { status: "approved" | "declined"; at: string };
  finishBy?: string;
  /** When each of the tenant's three messages was drafted (held): received, scheduled, done. */
  told?: { received?: string; scheduled?: string; done?: string; /** The day the "scheduled" message was drafted FOR. */ scheduledFor?: string };
  /** The vendor's own page for this job (New feature 51): its private address, and what the vendor did there. */
  vendorPage?: {
    slug: string; at: string; events?: VendorEvent[];
    /** The vendor this link was made for; a different vendor gets a new link. */
    forVendor?: number;
    /** The files added through this link; and the ones an earlier vendor added, which this page does not show. */
    files?: number[]; hidden?: number[];
  };
};

/** The values a new repair is written with. */
export type NewRepair = {
  propertyId: number; propertyLabel: string; unit: string | null;
  tenancyId: number | null; tenantName: string | null; fromPhone: string | null;
  /** Each none when not said (D8). */ via: RepairVia | null; reportedWhen: string | null; trade: string | null;
  urgency: "emergency" | "routine" | null; issue: string; tenantWords: string | null;
};

/** A task row as the repair readers need it. */
export type RepairTaskRow = {
  id: number; businessId: number; title: string; description: string | null; status: string;
  instructions: string | null; createdAt: Date | null; updatedAt: Date | null;
};

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
async function dbOrThrow(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}
/** The transaction the work is in, else the database. */
const here = async (): Promise<Db> => (currentTransaction() as Db | undefined) ?? dbOrThrow();

const store = async () => (await import("./entities")).REPAIR_STORE;

const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : typeof v === "string" && v ? v : null);
/** A repair's lists, from their own rows (step 6): its photos, the vendor page's files and hidden files, the vendor's events. */
export type RepairLists = { photo: number[]; vendor_page: number[]; vendor_page_hidden: number[]; events: VendorEvent[] };
const NO_LISTS: RepairLists = { photo: [], vendor_page: [], vendor_page_hidden: [], events: [] };

/** Each repair's lists, by its row id, in order, what a later write took off left out. A read that fails throws. */
async function listsOf(businessId: number, repairIds: number[]): Promise<Map<number, RepairLists>> {
  const out = new Map<number, RepairLists>();
  if (!repairIds.length) return out;
  const one = (id: number) => { let l = out.get(id); if (!l) { l = { photo: [], vendor_page: [], vendor_page_hidden: [], events: [] }; out.set(id, l); } return l; };
  // Through the file's and the vendor event's contracts (inside the work's transaction when it is in one: getDb is it),
  // by the repair's typed id; one a later write took off (removedAt, no search of theirs) left out. In their order.
  const { REPAIR_FILE, REPAIR_VENDOR_EVENT } = await import("./entities/repair");
  const files = (await rowsOf<typeof repairFiles.$inferSelect>(REPAIR_FILE, businessId, { repairId: repairIds }, { where: [isNull(repairFiles.removedAt)] }))
    .sort((a, b) => a.repairId - b.repairId || a.position - b.position);
  for (const f of files) one(f.repairId)[f.role as keyof Omit<RepairLists, "events">].push(f.fileId);
  const events = (await rowsOf<typeof repairVendorEvents.$inferSelect>(REPAIR_VENDOR_EVENT, businessId, { repairId: repairIds }, { where: [isNull(repairVendorEvents.removedAt)] }))
    .sort((a, b) => a.repairId - b.repairId || a.position - b.position);
  for (const e of events) one(e.repairId).events.push({ at: e.at.toISOString(), what: e.what as VendorEventKind, ...(e.note != null ? { note: e.note } : {}) });
  return out;
}

/**
 * A REPAIR'S LISTS WRITTEN AS THEIR OWN ROWS (step 6), in the transaction of the repair's write: each item at its place
 * (upserted); an item a list no longer has is marked taken off, never deleted (rule 5).
 */
async function writeLists(businessId: number, repairId: number, lists: RepairLists): Promise<void> {
  // THROUGH THE LISTS' OWN STORES (rule 1, S33: no direct SQL write of a record table): each item checked by its contract and
  // written with its line on the record of changes, under the repair's change, so its undo puts the lists back too. An item
  // at its place takes the file or event given there; one a list no longer has is marked taken off, never deleted (rule 5).
  const { REPAIR_FILE_STORE, REPAIR_VENDOR_EVENT_STORE } = await import("./entities/repair");
  const sure = (w: Written): void => { if (!w.ok) throw new RefusedWrite(w.refused); };
  const onFile = async (s: typeof REPAIR_FILE_STORE) => {
    const found = await s.find(businessId, { repairId: [repairId] });
    if (!Array.isArray(found)) throw new RefusedWrite(found.refused);
    return found;
  };
  const now = new Date().toISOString();
  const files = await onFile(REPAIR_FILE_STORE);
  for (const role of ["photo", "vendor_page", "vendor_page_hidden"] as const) {
    const list = lists[role];
    const mine = files.filter((f) => f.facts.role === role);
    for (let i = 0; i < list.length; i++) {
      const at = mine.find((f) => Number(f.facts.position) === i); // party-pick-ok: a blank by its place, no party
      if (!at) sure(await REPAIR_FILE_STORE.create(businessId, { repairId, role, position: i, fileId: list[i] }, { op: "repair_list" }));
      else if (at.facts.fileId !== list[i] || at.facts.removedAt != null) sure(await REPAIR_FILE_STORE.update(businessId, at.id, { fileId: list[i], removedAt: null }, { op: "repair_list", clear: ["removedAt"] }));
    }
    for (const f of mine) if (Number(f.facts.position) >= list.length && f.facts.removedAt == null) sure(await REPAIR_FILE_STORE.update(businessId, f.id, { removedAt: now }, { op: "repair_list" }));
  }
  const events = await onFile(REPAIR_VENDOR_EVENT_STORE);
  for (let i = 0; i < lists.events.length; i++) {
    const e = lists.events[i];
    const set: Record<string, unknown> = { at: new Date(e.at).toISOString(), what: e.what, note: e.note ?? null, removedAt: null };
    const at = events.find((x) => Number(x.facts.position) === i);
    const same = at && at.facts.removedAt == null && at.facts.what === e.what && (at.facts.note ?? null) === (e.note ?? null) && new Date(String(at.facts.at)).getTime() === new Date(e.at).getTime();
    if (!at) sure(await REPAIR_VENDOR_EVENT_STORE.create(businessId, { repairId, position: i, at: set.at, what: e.what, ...(e.note != null ? { note: e.note } : {}) }, { op: "repair_list" }));
    else if (!same) sure(await REPAIR_VENDOR_EVENT_STORE.update(businessId, at.id, set, { op: "repair_list", clear: nullsStated(set) }));
  }
  for (const x of events) if (Number(x.facts.position) >= lists.events.length && x.facts.removedAt == null) sure(await REPAIR_VENDOR_EVENT_STORE.update(businessId, x.id, { removedAt: now }, { op: "repair_list" }));
}

/** A repair's row from its store's typed read and its lists' rows: the facts, then the row's own bookkeeping. Pure. */
export function rowOf(p: Projection, lists: RepairLists = NO_LISTS): RepairRow {
  const b = p.bookkeeping;
  // The vendor's page and what the tenant was told are facts its doors keep (keptByDoors), read as facts.
  const f = p.facts;
  const orNone = <T,>(l: T[]): T[] | null => (l.length ? [...l] : null);
  return {
    ...(p.facts as unknown as RepairRow),
    photoFileIds: orNone(lists.photo), vendorEvents: orNone(lists.events),
    id: p.id, version: Number(b.version ?? 0), createdAt: b.createdAt instanceof Date ? b.createdAt : b.createdAt ? new Date(String(b.createdAt)) : null, // rule4-ok: a record's own version counter, bookkeeping not a value
    vendorSlug: (f.vendorSlug as string | null) ?? null, vendorPageAt: iso(f.vendorPageAt), vendorPageForId: (f.vendorPageForId as number | null) ?? null,
    vendorPageFileIds: orNone(lists.vendor_page), vendorPageHiddenFileIds: orNone(lists.vendor_page_hidden),
    toldReceivedAt: iso(f.toldReceivedAt), toldScheduledAt: iso(f.toldScheduledAt), toldScheduledFor: (f.toldScheduledFor as string | null) ?? null, toldDoneAt: iso(f.toldDoneAt),
  };
}

/** An object without its empty keys. Pure. */
function given<T extends Record<string, unknown>>(o: T): { [K in keyof T]?: Exclude<T[K], null> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as { [K in keyof T]?: Exclude<T[K], null> };
}

/** What has been said of a repair, from its row's typed columns. Pure. */
export function factsOf(r: RepairRow): RepairFacts {
  const f: RepairFacts = {};
  if (r.vendorId != null) f.vendorId = r.vendorId;
  if (r.vendorName) f.vendorName = r.vendorName;
  if (r.scheduledFor) f.scheduledFor = r.scheduledFor;
  if (r.quote != null) {
    f.quote = { amount: r.quote, approved: r.quoteApproved === true, at: r.quoteAt ?? "", ...(r.quoteApprovedAt ? { approvedAt: r.quoteApprovedAt } : {}) };
    if (r.quoteOwnerId != null && r.quoteOwnerStatus) {
      f.quote.owner = {
        contactId: r.quoteOwnerId, name: r.quoteOwnerName ?? "", limit: r.quoteOwnerLimit ?? null, status: r.quoteOwnerStatus,
        ...given({ at: r.quoteOwnerAt, by: r.quoteOwnerBy, note: r.quoteOwnerNote }),
      };
    }
  }
  if (r.cost != null || r.costAt != null || r.invoiceFileId != null || r.paid != null || r.nnn != null) {
    f.cost = { amount: r.cost ?? null, at: r.costAt ?? "", ...given({ paid: r.paid, paidOn: r.paidOn, paidAt: r.paidAt, nnn: r.nnn, invoiceFileId: r.invoiceFileId }) };
  }
  if (r.photoFileIds?.length) f.photos = [...r.photoFileIds];
  if (r.budget != null) f.budget = { amount: r.budget, at: r.budgetAt ?? "" };
  if (r.ownerApproval) f.ownerApproval = { status: r.ownerApproval, at: r.ownerApprovalAt ?? "" };
  if (r.finishBy) f.finishBy = r.finishBy;
  const told = given({ received: r.toldReceivedAt, scheduled: r.toldScheduledAt, done: r.toldDoneAt, scheduledFor: r.toldScheduledFor });
  if (Object.keys(told).length) f.told = told as RepairFacts["told"];
  if (r.vendorSlug) {
    f.vendorPage = { slug: r.vendorSlug, at: r.vendorPageAt ?? "", events: r.vendorEvents ?? [], ...given({ forVendor: r.vendorPageForId, files: r.vendorPageFileIds, hidden: r.vendorPageHiddenFileIds }) };
  }
  return f;
}

const orNull = (v: string | undefined | null): string | null => (v ? v : null);
const asDate = (v: string | undefined | null): Date | null => (v ? new Date(v) : null);

/**
 * WHAT A REPAIR'S FACTS ARE, AS ITS STORE TAKES THEM (the inverse of factsOf): each fact by its contract field, and the
 * row's bookkeeping by its column, and its lists as their own rows take them (step 6). A fact that is not there is null, so
 * a write of the facts read, changed in one place, changes only that place (the store writes and logs only the fields that
 * moved). Pure.
 */
export function fieldsOf(f: RepairFacts): { facts: Record<string, unknown>; columns: Record<string, unknown>; lists: RepairLists } {
  const q = f.quote, o = q?.owner, c = f.cost, p = f.vendorPage;
  const facts: Record<string, unknown> = {
    vendorId: f.vendorId ?? null, vendorName: orNull(f.vendorName), scheduledFor: orNull(f.scheduledFor),
    quote: q ? q.amount : null, quoteApproved: q ? q.approved === true : null, quoteAt: orNull(q?.at), quoteApprovedAt: orNull(q?.approvedAt),
    quoteOwnerId: o ? o.contactId : null, quoteOwnerName: orNull(o?.name), quoteOwnerLimit: o ? o.limit : null, quoteOwnerStatus: o ? o.status : null,
    quoteOwnerAt: orNull(o?.at), quoteOwnerBy: o?.by ?? null, quoteOwnerNote: orNull(o?.note),
    cost: c && c.amount != null && c.amount > 0 ? c.amount : null, costAt: orNull(c?.at), paid: c?.paid ?? null, paidOn: orNull(c?.paidOn), paidAt: orNull(c?.paidAt), nnn: c?.nnn ?? null,
    invoiceFileId: c?.invoiceFileId ?? null,
    budget: f.budget ? f.budget.amount : null, budgetAt: orNull(f.budget?.at),
    ownerApproval: f.ownerApproval?.status ?? null, ownerApprovalAt: orNull(f.ownerApproval?.at), finishBy: orNull(f.finishBy),
  };
  const columns: Record<string, unknown> = {
    vendorSlug: p?.slug ?? null, vendorPageAt: asDate(p?.at), vendorPageForId: p?.forVendor ?? null,
    toldReceivedAt: asDate(f.told?.received), toldScheduledAt: asDate(f.told?.scheduled), toldScheduledFor: f.told?.scheduledFor ?? null, toldDoneAt: asDate(f.told?.done),
  };
  const lists: RepairLists = {
    photo: [...(f.photos ?? [])], vendor_page: [...(p?.files ?? [])], vendor_page_hidden: [...(p?.hidden ?? [])],
    events: (p?.events ?? []).map((e) => ({ at: e.at, what: e.what, ...(e.note != null ? { note: e.note } : {}) })),
  };
  return { facts, columns, lists };
}

/**
 * THE REPAIR'S FACTS WRITTEN BACK, AS ONE CHANGE (G3.3): the facts read (factsOf), changed, written through the store as
 * the repair's own door (domain: the quote's yes, the owner's answer and the vendor's events are written here and nowhere
 * else), only if the repair is still at the version read; `stale` when another party wrote it first, and nothing is
 * written. `also`: facts of the repair itself given beside them (a corrected issue, the urgency, the trade).
 */
export async function saveRepair(businessId: number, row: RepairRow, next: RepairFacts, opts: { op: string; said?: string; also?: Record<string, unknown> }): Promise<Written> {
  const { facts, columns, lists } = fieldsOf(next);
  const s = await store();
  // The row and its lists' rows in one transaction: the lists only when the row's write was made on the version read.
  return inOneTransaction(businessId, async () => {
    const w = await s.update(businessId, row.id, { ...facts, ...(opts.also ?? {}) }, { clear: nullsStated({ ...facts, ...(opts.also ?? {}) }), domain: true, expectVersion: row.version, op: opts.op, said: opts.said, columns });
    if (w.ok) await writeLists(businessId, row.id, lists);
    return w;
  });
}

/**
 * The task on his list and the repair's row, written together through the store: both or neither. The task's id is the
 * one the insert returned, never found again by its title. Returns that id; a refusal of the contract is thrown
 * (RefusedWrite), and nothing is written.
 */
export async function insertRepairTask(businessId: number, task: { title: string; description: string; priority: string | null; instructions?: null }, repair: NewRepair): Promise<number> {
  const { RefusedWrite } = await import("../../entities/store");
  const { createTask } = await import("../../taskStore");
  const s = await store();
  return inOneTransaction(businessId, async () => {
    const made = await createTask(businessId, {
      title: task.title, description: task.description, status: "pending", priority: task.priority as never,
    });
    const taskId = made.id;
    const w = await s.create(businessId, given({
      taskId, propertyId: repair.propertyId, propertyLabel: repair.propertyLabel, unit: repair.unit || null,
      tenancyId: repair.tenancyId, tenantName: repair.tenantName || null, fromPhone: repair.fromPhone || null,
      via: repair.via, reportedWhen: repair.reportedWhen || null, trade: repair.trade || null,
      urgency: repair.urgency, issue: repair.issue, details: repair.tenantWords || null,
    }), { op: "logged" });
    if (!w.ok) throw new RefusedWrite(w.refused);
    return taskId;
  });
}

/** Tasks by their ids, of this business, merged ones left out (a task merged into another is on no list). */
async function tasksOf(businessId: number, taskIds: number[]): Promise<Map<number, RepairTaskRow>> {
  if (!taskIds.length) return new Map();
  const { TASK } = await import("../../entities/horizontal/task");
  const rows = await rowsOf<RepairTaskRow>(TASK, businessId, {}, { where: [inList(tasks.id, taskIds), ne(tasks.status, "merged" as never)] });
  return new Map(rows.map((t) => [t.id, t] as const));
}

/** A search the contract refused, in his words (a filter of the wrong type). */
export class RefusedSearch extends Error {
  constructor(readonly words: string) { super(words); this.name = "RefusedSearch"; }
}

/** The repairs matching typed filters of the contract's search (none: every repair), as rows. Throws when they cannot be read or a filter is refused. */
export async function repairRows(businessId: number, filter: Record<string, unknown> = {}, opts: { orMissing?: boolean } = {}): Promise<RepairRow[]> {
  const found = await (await store()).find(businessId, filter, opts);
  if (!Array.isArray(found)) throw new RefusedSearch(found.refused);
  const lists = await listsOf(businessId, found.map((p) => p.id));
  return found.map((p) => rowOf(p, lists.get(p.id)));
}

/**
 * Every repair of the business with its task, newest first (by its task); only those matching `filter`, the contract's own
 * search, when one is given. A task merged into another is on no list. Throws when it cannot be read: a failed read is
 * not "no repairs".
 */
export async function repairTaskRows(businessId: number, filter: Record<string, unknown> = {}, opts: { orMissing?: boolean } = {}): Promise<Array<{ task: RepairTaskRow; row: RepairRow; /** The messages held on it (heldSendStore.ts), oldest first. */ held: HeldRow[] }>> {
  const rows = await repairRows(businessId, filter, opts);
  const byId = await tasksOf(businessId, rows.map((r) => r.taskId));
  const both = rows.filter((r) => byId.has(r.taskId)).map((row) => ({ task: byId.get(row.taskId)!, row }));
  both.sort((a, b) => new Date(b.task.createdAt ?? 0).getTime() - new Date(a.task.createdAt ?? 0).getTime() || b.task.id - a.task.id); // rule4-ok: sort key, newest repair first
  const held = byTask(await heldRowsOf(businessId, { taskIds: both.map((r) => r.task.id) }));
  return both.map((r) => ({ ...r, held: held.get(r.task.id) ?? [] }));
}

/** The repair rows of the business, by their task's id. Throws when they cannot be read. */
export async function repairRowsFor(businessId: number): Promise<Map<number, RepairRow>> {
  return new Map((await repairRows(businessId)).map((r) => [r.taskId, r] as const));
}

/** One repair and its task, by the task's id; null when no repair of this business has that id. */
export async function repairTaskRow(businessId: number, taskId: number): Promise<{ task: RepairTaskRow; row: RepairRow; held: HeldRow[] } | null> {
  const [row] = await repairRows(businessId, { taskId: [taskId] });
  if (!row) return null;
  const task = (await tasksOf(businessId, [taskId])).get(taskId);
  if (!task) return null;
  return { task, row, held: await heldRowsOf(businessId, { taskIds: [taskId] }) };
}

/**
 * THE ONE JOB A VENDOR'S LINK IS FOR (vendorJob.ts): the repair whose page has this address, of whichever business. The
 * public page has no session, so the address is the key: the row is found by it here (the one read of `repairs` outside
 * the store), then read through the store in its own business. Null when no repair carries it.
 */
export async function repairBySlug(slug: string): Promise<{ businessId: number; task: RepairTaskRow; row: RepairRow; held: HeldRow[] } | null> {
  const [hit] = await (await dbOrThrow()).select({ businessId: repairs.businessId, taskId: repairs.taskId }).from(repairs).where(eq(repairs.vendorSlug, slug)).limit(1);
  if (!hit) return null;
  const one = await repairTaskRow(hit.businessId, hit.taskId);
  return one ? { businessId: hit.businessId, ...one } : null;
}

const TASK_STATUS: Record<"open" | "dispatched" | "done", string> = { open: "pending", dispatched: "in_progress", done: "done" };

/**
 * WHERE A REPAIR STANDS ON HIS LIST, THROUGH ITS STORE (G3.3): the repair's status is its task's (open, dispatched, done
 * are pending, in_progress, done), written here with the change logged on the repair (op "status", the task's status
 * before kept to put back), in one transaction, only on this business's own repair. False: not a repair of this business,
 * nothing changed.
 */
export async function setRepairStatus(businessId: number, taskId: number, status: "open" | "dispatched" | "done"): Promise<boolean> {
  const { RefusedWrite } = await import("../../entities/store");
  const s = await store();
  return inOneTransaction(businessId, async () => {
    const [row] = await repairRows(businessId, { taskId: [taskId] });
    if (!row) return false;
    const db = await here();
    const [task] = await db.select({ status: tasks.status }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.businessId, businessId))).for("update").limit(1);
    if (!task) return false;
    const to = TASK_STATUS[status];
    if (task.status === to) return true;
    const { completeTask, reopenTask, setTaskStatus } = await import("../../taskStore");
    if (to === "done") await completeTask(businessId, taskId, "crew", { trade: true });
    else if (task.status === "done") await reopenTask(businessId, taskId, to);
    else await setTaskStatus(businessId, taskId, to as "pending" | "in_progress");
    const w = await s.update(businessId, row.id, {}, { domain: true, expectVersion: row.version, op: "status", undoState: { taskStatus: { from: task.status, to } } });
    if (!w.ok) throw new RefusedWrite(w.refused);
    return true;
  });
}

/** A repair's task put back to a status (the undo of a status change; entities/index.ts). False: no such task of this business. */
export async function putTaskStatusBack(businessId: number, taskId: number, status: string): Promise<boolean> {
  const { completeTask, reopenTask, setTaskStatus, taskById } = await import("../../taskStore");
  return inOneTransaction(businessId, async () => {
    const task = await taskById(businessId, taskId);
    if (!task) return false;
    if (task.status === status) return true;
    if (status === "done") return (await completeTask(businessId, taskId, "crew", { trade: true })) != null;
    if (task.status === "done") return reopenTask(businessId, taskId, status);
    if (status !== "pending" && status !== "in_progress" && status !== "escalated") return false;
    return setTaskStatus(businessId, taskId, status);
  });
}

/**
 * THE REPAIRS A SEARCH BY THEIR FACTS FINDS (G3.3; search from types): every filter is the repair contract's own, made from
 * its facts' types (defineEntity.ts), run in ONE SQL query on this business's repairs (store.ts searchWhere). A repair
 * with none of a fact it was filtered by is kept by the query ("or none") and named here under what it lacks, never
 * dropped unseen; it is not in `taskIds`. A filter the contract does not have, or a value of the wrong type, is refused
 * in his words (RefusedSearch). A read that fails throws.
 */
export async function repairSearch(businessId: number, filter: Record<string, unknown>): Promise<{ taskIds: Set<number>; none: Map<string, RepairRow[]> }> {
  const { REPAIR } = await import("./entities");
  const { noneOf, searchWhere, searchedFacts } = await import("../../entities/store");
  const where = searchWhere(REPAIR, filter, { orMissing: true });
  if ("refused" in where) throw new RefusedSearch(where.refused);
  const found = await (await store()).find(businessId, filter, { orMissing: true });
  if (!Array.isArray(found)) throw new RefusedSearch(found.refused);
  const searched = searchedFacts(REPAIR, filter, where.given);
  const taskIds = new Set<number>();
  const none = new Map<string, RepairRow[]>();
  const lists = await listsOf(businessId, found.map((p) => p.id));
  for (const p of found) {
    const row = rowOf(p, lists.get(p.id));
    const lacks = searched.map((s) => ({ s, n: noneOf(s, p.facts) })).find((x) => x.n);
    if (!lacks) { taskIds.add(row.taskId); continue; }
    const t = lacks.s.target;
    const what = t.day ? `no ${t.short ?? t.label} date on file` : `no ${t.label} on file`;
    none.set(what, [...(none.get(what) ?? []), row]);
  }
  return { taskIds, none };
}
