/**
 * TAKING ON A LISTING: WHAT TO COLLECT FROM THE OWNER, AND WHAT IS MISSING (New feature 68;
 * the plan is Next Phase - Planning Phase/PLAN-new-feature-68-listing-intake.md).
 *
 * When a listing deal opens, a list of what the building's owner must hand over opens with it:
 * every listing's items, then what a lease or a sale adds (propertyKinds.ts, listingItems). It
 * is a task of its own ("Listing intake: 1400 Harrison"), so it sits on Today until every item
 * is in. The list and its items are rows of their own (G3.5 R5: entities/intake.ts, `intakeRecords` and `intakeItems`),
 * written through their stores with the list's version as the guard, in one transaction with the list's task; the task's
 * JSON is no longer read or written.
 *
 *   start      opening a listing opens it (index.ts), once per deal; files already filed
 *              under the building are counted at once
 *   arrived    a file filed under the building (change_record kind upload op file) marks the item the file is, by the
 *              kind Claude named it; change_record kind intake op update marks an item with or without a file, adds,
 *              drops (entities/intakeDoor.ts)
 *   missing    query_records kind intake view items lists what is in and what is not
 *   ask        ask_listing_owner (a capability, step 4): one email to the building's owner naming exactly the items
 *              still missing, HELD for his yes as every outside email is (heldSteps.ts). Code
 *              writes the list; the model may write the words before it
 *
 * Claude fills typed fields; an item is named as the list shows it, and a name that is not on
 * the list is said, never guessed. Nothing is sent from here.
 */
import { resultLine } from "../../sendResult";
import { isPurchaseKind } from "../../../shared/dealWords";
import { and, eq, isNull } from "drizzle-orm";
import { businessDocuments } from "../../../drizzle/schema";
import { getCustomerById, getDb } from "../../db";
import { completeTask, createTask, reopenTask, tasksByIds } from "../../taskStore";
import { inOneTransaction } from "../../tenant";
import { RefusedWrite } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { kindOf as fileKindOf } from "../../fileNames";
import { saveHeldStep } from "../../heldSteps";
import { getDeal, getProperty, listDeals, partiesWithNames } from "./deals";
import { BUILDING_FACTS_ITEM, kindOf, listingItems } from "./propertyKinds";
import { retryNote } from "./typedArgs";
import { workedOnDeal } from "./lastList";
import { LISTING_ROLES, suiteKey } from "./listingDeals";
import { nullsStated } from "../../entities/stated";
import { safeZone } from "../../timezone";
import { dealOpen } from "./entities/deal";

type Biz = { id: number; name: string; timezone?: string | null };

export const INTAKE_TITLE_PREFIX = "Listing intake: ";
export const LISTING_KINDS = new Set(["listing_lease", "listing_sale"]);

/** One item; `id` is its row's (none until it is saved). */
export type IntakeItem = { id?: number; name: string; have: boolean; on?: string; docId?: number; fileName?: string; note?: string };
export type Intake = {
  dealId: number; propertyId: number | null; label: string; sale: boolean; items: IntakeItem[];
  /** Closed because a deal on the listing was signed (Flow 2, 10-06): which deal, the day, and how the space went. Taken off when that signing falls through. */
  closedBy?: { dealId: number; on: string; how: "leased" | "sold" };
};
/** A list as read: its row's id and version (the guard for the list and its items), its task's id, and whether that task is done. */
export type IntakeRow = Intake & { id: number; version: number; taskId: number; closed: boolean };
type Row = IntakeRow;

const key = (s: string) => s.trim().toLowerCase();
export const missing = (i: Intake) => i.items.filter((x) => !x.have);
const todayIn = (biz: Biz) => new Date().toLocaleDateString("en-CA", { timeZone: safeZone(biz.timezone) });
const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/** The starting list for a listing, from the kind of building, whether it is a sale, and whether the firm manages the
 *  building (its typed properties.managed: then the owner-only items are left out). Pure. */
export function intakeItemsFor(propertyType: string | null | undefined, sale: boolean, managed = false): IntakeItem[] {
  return listingItems(kindOf(propertyType).family, sale, { managed }).map((name) => ({ name, have: false }));
}

/**
 * WHAT THE BUILDING'S OWN ROW ALREADY HOLDS OF ITS FACTS (Flow 2, 10-06: the intake said the
 * building facts were all missing while the size and the kind were on the building). `have`:
 * the parts on the row, as they read; `need`: the parts still to get from the owner. Parking and
 * zoning have no place on the row, so they are always still to get. Pure.
 */
export type BuildingFacts = { have: string[]; need: string[] };
export function buildingFactsOnFile(p: { buildingSf?: number | null; yearBuilt?: number | null; propertyType?: string | null } | null | undefined): BuildingFacts {
  const have: string[] = [];
  const need: string[] = [];
  if (p?.buildingSf) have.push(`size ${p.buildingSf.toLocaleString("en-US")} SF`); else need.push("size");
  if (p?.yearBuilt) have.push(`built ${p.yearBuilt}`); else need.push("year built");
  const kind = kindOf(p?.propertyType).label;
  if (kind) have.push(kind);
  need.push("parking", "zoning");
  return { have, need };
}

/** An item's name as he reads it: the building facts still missing say what is on file and what is still to get. Pure. */
const itemName = (x: IntakeItem, facts?: BuildingFacts): string =>
  !x.have && facts?.have.length && key(x.name) === key(BUILDING_FACTS_ITEM) ? `${x.name} (on file: ${facts.have.join(", ")}; still to get: ${facts.need.join(", ")})` : x.name;

/** An intake as the owner reads it, item by item. `facts`: what the building's row holds (buildingFactsOnFile). Pure. */
export function sayIntake(i: Intake, facts?: BuildingFacts): string[] {
  return i.items.map((x) => `- ${x.have ? `in${x.on ? ` ${sayDay(x.on)}` : ""}` : "missing"}: ${itemName(x, facts)}${x.fileName ? ` (${x.fileName})` : ""}${x.note ? ` (${x.note})` : ""}`);
}

/** One line for Today and the deal page: "4 of 11 in. Missing: ...". Pure. */
export function intakeLine(i: Intake, facts?: BuildingFacts): string {
  const out = missing(i);
  const have = i.items.length - out.length;
  // A LIST THE SIGNING CLOSED SAYS SO (the test lane's Flow 2, 10-15: the leased listing's panel read "1 of 9 ...
  // Missing:" for a list the signing had closed, as the chat said). By its stored closedBy; nothing is "missing" now.
  if (i.closedBy) {
    return `Closed ${sayDay(i.closedBy.on)}: the space is ${i.closedBy.how}. ${have} of ${i.items.length} came in from the owner${out.length ? `; never in: ${out.map((x) => itemName(x, facts)).join("; ")}` : ""}.`;
  }
  return out.length
    ? `${have} of ${i.items.length} in from the owner. Missing: ${out.map((x) => itemName(x, facts)).join("; ")}.`
    : `Everything is in from the owner (${i.items.length} of ${i.items.length}).`;
}

/** The building facts of a list's building, read from its row; undefined when it has no building. A failed read throws (G8). */
export async function factsOf(biz: Biz, i: Pick<Intake, "propertyId">): Promise<BuildingFacts | undefined> {
  if (!i.propertyId) return undefined;
  const p = await getProperty(biz.id, i.propertyId) as { buildingSf?: number | null; yearBuilt?: number | null; propertyType?: string | null } | null;
  return p ? buildingFactsOnFile(p) : undefined;
}

/**
 * Which item a file answers, or null: by the kind Claude named the file (upload op name), for the
 * kinds that are on these lists. His label for the file is not read for an item's name (the
 * removal pass, 10-05). Only items still missing. Pure.
 */
export function itemForFile(items: IntakeItem[], fileKind: string | null): IntakeItem | null {
  const open = items.filter((x) => !x.have);
  const wanted: Record<string, string[]> = {
    rent_roll: ["rent roll"],
    operating_statement: ["operating expenses", "income and expenses (two to three years)"],
    lease: ["leases in place"],
  };
  for (const name of wanted[fileKind ?? ""] ?? []) {
    const hit = open.find((x) => key(x.name) === name);
    if (hit) return hit;
  }
  return null;
}

/** The stores, read when first used (entities/index.ts imports the deal code these lists also use). */
const stores = async () => { const m = await import("./entities"); return { list: m.INTAKE_STORE, item: m.INTAKE_ITEM_STORE }; };

const found = (f: Projection[] | { refused: string }): Projection[] => {
  if (!Array.isArray(f)) throw new Error(f.refused);
  return f;
};

/** A list's row and its items' rows, as the list. Pure. */
function intakeOf(p: Projection, items: Projection[], closed: boolean): Row {
  const f = p.facts;
  return {
    // rule4-ok: the record's own version for its write check: one never written has none; not a record's value
    id: p.id, version: Number(p.bookkeeping.version ?? 0), taskId: Number(f.taskId), closed,
    dealId: Number(f.dealId), propertyId: f.propertyId == null ? null : Number(f.propertyId), label: String(f.label ?? ""), sale: f.sale === true,
    items: items.map((x) => ({
      id: x.id, name: String(x.facts.name ?? ""), have: x.facts.have === true,
      ...(x.facts.haveOn ? { on: String(x.facts.haveOn) } : {}),
      ...(x.facts.documentId != null ? { docId: Number(x.facts.documentId) } : {}),
      ...(x.facts.fileName ? { fileName: String(x.facts.fileName) } : {}),
      ...(x.facts.note ? { note: String(x.facts.note) } : {}),
    })),
    ...(f.closedByDealId != null && f.closedOn && f.closedHow ? { closedBy: { dealId: Number(f.closedByDealId), on: String(f.closedOn), how: f.closedHow as "leased" | "sold" } } : {}),
  };
}

/**
 * The lists on file matching the contract's own search (none: every list), newest first, each with its items in their
 * places (dropped ones left out) and whether its task is done. A list whose task was removed is on no list. A failed read
 * throws, for every caller (G8): never "none".
 */
export async function intakes(businessId: number, filter: Record<string, unknown> = {}): Promise<Row[]> {
  const s = await stores();
  const lists = found(await s.list.find(businessId, filter));
  if (!lists.length) return [];
  const items = found(await s.item.find(businessId, { intakeId: lists.map((p) => p.id) }))
    .filter((x) => !x.facts.removedAt)
    .sort((a, b) => Number(a.facts.position) - Number(b.facts.position) || a.id - b.id);
  const tasks = new Map((await tasksByIds(businessId, lists.map((p) => Number(p.facts.taskId)))).map((t) => [t.id, t] as const));
  return lists.flatMap((p) => {
    const t = tasks.get(Number(p.facts.taskId));
    if (!t || t.removedAt) return [];
    return [intakeOf(p, items.filter((x) => Number(x.facts.intakeId) === p.id), t.status === "done")];
  });
}

/** The intake of one deal, open or closed. */
export async function intakeOfDeal(businessId: number, dealId: number): Promise<Row | null> {
  return (await intakes(businessId, { dealId: [dealId] }))[0] ?? null;
}

/** Every list by its task's id, for Today's rows (read once for them). A failed read throws. */
export async function intakesByTask(businessId: number): Promise<Map<number, Row>> {
  return new Map((await intakes(businessId)).map((r) => [r.taskId, r] as const));
}

/** An item's facts as its row keeps them (its place is kept from when it was put on the list); none kept is null. Pure. */
const itemFacts = (x: IntakeItem) => ({
  have: x.have, haveOn: x.on ?? null, documentId: x.docId ?? null, fileName: x.fileName ?? null, note: x.note ?? null,
});
const given = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

/**
 * THE LIST WRITTEN BACK, AS ONE CHANGE (G3.5 R5): only if it is still at the version read (false, nothing written, when
 * another write came first); the closing signing's facts on the list; each item that moved written through its store
 * (one line each, naming what moved; none for an item as it was), a new item made, a dropped one marked (never deleted);
 * and its task done when every item is in or a signing closed it, open again when not, all in one transaction.
 */
export async function saveIntake(biz: Biz, r: Row, said?: string): Promise<boolean> {
  const s = await stores();
  return inOneTransaction(biz.id, async () => {
    const closing = r.closedBy
      ? { closedByDealId: r.closedBy.dealId, closedOn: r.closedBy.on, closedHow: r.closedBy.how }
      : { closedByDealId: null, closedOn: null, closedHow: null };
    const w = await s.list.update(biz.id, r.id, closing, { clear: nullsStated(closing), domain: true, expectVersion: r.version, op: "intake", said });
    if (!w.ok) { if (w.stale) return false; throw new RefusedWrite(w.refused); }
    const all = found(await s.item.find(biz.id, { intakeId: [r.id] }));
    const stored = all.filter((x) => !x.facts.removedAt);
    // A new item goes after every item the list ever had: no other item's place moves.
    let place = all.reduce((m, x) => Math.max(m, Number(x.facts.position)), -1) + 1;
    const kept = new Set<number>();
    for (const x of r.items) {
      const out = x.id != null
        ? await s.item.update(biz.id, x.id, itemFacts(x), { domain: true, op: "item", said, clear: nullsStated(itemFacts(x)) })
        : await s.item.create(biz.id, { intakeId: r.id, name: x.name, position: place++, ...given(itemFacts(x)) }, { op: "item", said });
      if (!out.ok) throw new RefusedWrite(out.refused);
      kept.add(out.id);
    }
    for (const x of stored.filter((y) => !kept.has(y.id))) {
      const out = await s.item.update(biz.id, x.id, { removedAt: new Date().toISOString() }, { domain: true, op: "drop", said });
      if (!out.ok) throw new RefusedWrite(out.refused);
    }
    const allIn = r.items.length > 0 && r.items.every((x) => x.have);
    // A list closed by a signing stays closed while that signing stands.
    const shut = allIn || !!r.closedBy;
    if (shut && !r.closed) await completeTask(biz.id, r.taskId, "owner", { trade: true });
    if (!shut && r.closed) await reopenTask(biz.id, r.taskId);
    return true;
  });
}

type DocRow = { id: number; fileName: string; label: string | null; extractedText: string; propertyId: number | null; kind?: string | null };

async function docsUnder(businessId: number, propertyId: number): Promise<DocRow[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, label: businessDocuments.label, extractedText: businessDocuments.extractedText, propertyId: businessDocuments.propertyId, kind: businessDocuments.kind })
    .from(businessDocuments).where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), eq(businessDocuments.propertyId, propertyId)));
}

const kindOfDoc = (d: DocRow): string | null => {
  // The name Claude gave the file (upload op name).
  return fileKindOf(d as { kind?: string | null });
};

/** Mark what these files answer. Returns the lines that say what was marked. Mutates `r`. */
function markFiles(r: Intake, docs: DocRow[], today: string): string[] {
  const out: string[] = [];
  for (const d of docs) {
    if (r.items.some((x) => x.docId === d.id)) continue;
    const item = itemForFile(r.items, kindOfDoc(d));
    if (!item) continue;
    item.have = true; item.on = today; item.docId = d.id; item.fileName = d.fileName;
    out.push(`${item.name}, from ${d.fileName}`);
  }
  return out;
}

/**
 * A LIST IS NAMED BY ITS OWN LISTING (the desk, 10-10, from the test lane's run: with two suites of one building
 * listed, both lists were titled with the first suite, because the name was the BUILDING'S address and the
 * building's row carries the suite it was first written with). The building's address with THIS deal's own suite
 * column after the street.
 * The building's address as it is when the deal names no suite; the deal's name when there is no building.
 * The name is kept in the list and used in its title and every sentence about it. Pure.
 */
export function intakeLabel(buildingAddress: string | null | undefined, deal: { title: string; suite: string | null }): string {
  const address = String(buildingAddress ?? "").trim();
  if (!address) return deal.title;
  // The deal's own suite column (g12); neither its name nor the address is read for one.
  const own = deal.suite?.trim() ?? "";
  if (!own) return address;
  const comma = address.indexOf(",");
  return comma < 0 ? `${address} ${own}` : `${address.slice(0, comma)} ${own}${address.slice(comma)}`;
}

/**
 * A listing deal opened: its intake, once. Files already under the building count at once.
 * Returns the lines for the reply, or [] when the deal is not a listing or already has one.
 */
export async function openIntakeForDeal(biz: Biz, dealId: number, opts: { asked?: boolean } = {}): Promise<string[]> {
  const deal = await getDeal(biz.id, dealId);
  // Opened by itself only for a listing deal. A deal Claude passed by its id (asked) is opened
  // whatever its stored kind (audit category B, 10-06): the kind is said to Claude, not refused.
  if (!deal || (!opts.asked && !LISTING_KINDS.has(deal.kind))) return [];
  // A COMPANY'S OWN DEAL ON A LISTING IS NOT THE LISTING (the realtor's account, 10-12, #3515: three companies' deals on
  // one listing each opened a list of what to collect from the owner, so the listing had four). What is collected from
  // the owner belongs to the listing's own deal; a deal with the other side on it (a tenant or a buyer, by its stored
  // party) opens none by itself. A read of its people that fails is thrown, so the caller says the list did not start.
  if (!opts.asked) {
    const other = LISTING_ROLES[deal.kind]?.other;
    if (other && (await partiesWithNames(biz.id, dealId)).some((p) => p.role === other)) return [];
  }
  if (await intakeOfDeal(biz.id, dealId)) return [];
  const property = deal.propertyId ? await getProperty(biz.id, deal.propertyId) : null;
  const sale = isPurchaseKind(deal.kind);
  // parse-only: a typed deal-kind key shown with spaces
  const notListing = LISTING_KINDS.has(deal.kind) ? [] : [`\n${resultLine({ notAListing: { dealId: deal.id, kind: deal.kind } }, [{ job: "change_a_record", kind: "deal", ids: { targetId: deal.id }, args: { op: "set_kind", kind: "listing_lease" } }, { job: "change_a_record", kind: "deal", ids: { targetId: deal.id }, args: { op: "set_kind", kind: "listing_sale" } }])}`];
  const label = intakeLabel(property?.address, deal);
  const intake: Intake = { dealId, propertyId: property?.id ?? null, label, sale, items: intakeItemsFor(property?.propertyType, sale, property?.managed === true) };
  const managed = property?.managed === true;
  const counted = property ? markFiles(intake, await docsUnder(biz.id, property.id), todayIn(biz)) : [];
  // THE LIST'S TASK, ITS ROW AND ITS ITEMS MADE TOGETHER (G3.5 R5): both or neither, each checked by its contract first.
  const s = await stores();
  const made = await inOneTransaction(biz.id, async () => {
    const task = await createTask(biz.id, {
      title: `${INTAKE_TITLE_PREFIX}${label}`,
      description: `${managed ? "What to collect" : "What to collect from the owner"} for the listing at ${label}. Each item is marked as it comes in; this closes when the last one is.`,
      status: "pending", recordKind: "intake", dealId, dealTitle: deal.title, ...(intake.propertyId ? { propertyId: intake.propertyId } : {}),
    });
    const list = await s.list.create(biz.id, given({ taskId: task.id, dealId, propertyId: intake.propertyId, label, sale }), { op: "open" });
    if (!list.ok) throw new RefusedWrite(list.refused);
    for (let i = 0; i < intake.items.length; i++) {
      const x = intake.items[i];
      const w = await s.item.create(biz.id, { intakeId: list.id, name: x.name, position: i, ...given(itemFacts(x)) }, { op: "open" });
      if (!w.ok) throw new RefusedWrite(w.refused);
    }
    return list.id;
  });
  const facts = property ? buildingFactsOnFile(property as never) : undefined;
  return [
    managed
      ? `You manage this building, so the owner's listing agreement and proof of ownership are left off. What to collect for this listing: ${intake.items.map((x) => itemName(x, facts)).join("; ")}.`
      : `What to collect from the owner for this listing: ${intake.items.map((x) => itemName(x, facts)).join("; ")}.`,
    ...(counted.length ? [`Already filed under the building, so counted as in: ${counted.join("; ")}.`] : []),
    "",
    resultLine({ intake: { intakeId: made } }, [{ job: "change_a_record", kind: "intake", ids: { targetId: made }, args: { op: "update" } }, { job: "ask_listing_owner", ids: { intakeId: made } }]),
    ...notListing,
  ];
}

/**
 * A file filed under a building: the item it answers on that building's open intake, marked.
 * Returns the line for the reply, or "" when there is no open intake or nothing matched.
 */
/** What a filing marked on a listing's list, typed: the list, its deal and the items ticked. */
export type IntakeTicked = { intakeId: number; dealId: number; items: string[] };
export async function markFiledDocument(biz: Biz, docId: number): Promise<{ line: string; ticked: IntakeTicked | null }> {
  const marks: { ticked: IntakeTicked | null } = { ticked: null };
  const line = await markFiled(biz, docId, (t) => { marks.ticked = t; });
  return { line, ticked: marks.ticked };
}

async function markFiled(biz: Biz, docId: number, tick: (t: IntakeTicked) => void): Promise<string> {
  const db = await getDb();
  if (!db) return "";
  const [d] = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, label: businessDocuments.label, extractedText: businessDocuments.extractedText, propertyId: businessDocuments.propertyId, kind: businessDocuments.kind })
    .from(businessDocuments).where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, biz.id), eq(businessDocuments.id, docId))).limit(1);
  if (!d?.propertyId) return "";
  const lists = (await intakes(biz.id, { propertyId: [d.propertyId] })).filter((x) => !x.closed);
  const r = lists[0];
  if (!r) return "";
  /**
   * A FILE IS TICKED ON A LISTING'S LIST BY ITSELF ONLY WHEN THE BUILDING HAS ONE OPEN LIST AND NO OTHER DEAL IN PLAY
   * (the desk's decision, 10-10, the owner's to reverse). The file was ticked on the FIRST open list on its
   * building, whatever deal it was for: with two listings on one building it could tick the wrong one, and a file
   * of another client's deal there (a tenant's or a buyer's) ticked the listing's list when it was the same kind
   * of paper as a missing item. Otherwise nothing is ticked: he is told which list it would tick, the deal and
   * its client, and asked. Behind the conversation, where nobody can be asked, nothing is ticked and the item
   * stays missing (markNamedDocument below keeps only a line that marked).
   */
  const { isListing } = await import("./listingDeals");
  const { dealClientName } = await import("./activeClient");
  // Both read strictly: a failed read throws, and no file is ticked on a list it may not be for.
  const own = await getDeal(biz.id, r.dealId);
  const others = (await listDeals(biz.id)).filter((x) => x.propertyId === d.propertyId && x.id !== r.dealId && dealOpen(x)
    // The companies' own deals on the same listing are that listing's, not another client's.
    && !(own && isListing(x.kind) && suiteKey(x.suite) === suiteKey(own.suite)));
  if (lists.length > 1 || others.length) {
    const named = await Promise.all(lists.map(async (x) => { const c = await dealClientName(biz.id, x.dealId).catch((e: unknown) => { console.error(`[intake] biz=${biz.id} deal #${x.dealId}: its client could not be read: ${(e as Error)?.message}`); return null; }); return `the listing's list for ${x.label}${c === null ? " (its client could not be read just now)" : c ? ` (client ${c})` : ""}`; }));
    const why = lists.length > 1 ? "more than one listing at that building has a list open" : `another deal is in play at that building (${others.map((x) => x.title).join("; ")})`;
    return `\n${d.fileName} was not marked on any listing's list: ${why}, so which it is for has to be certain first. It would be marked on ${named.join(", or on ")}. Is it for ${lists.length > 1 ? "one of those" : "that listing"}?`
      + `\n${resultLine({ notMarked: { uploadId: docId }, ask: { which: "intake", lists: lists.map((x) => ({ intakeId: x.id, listing: x.label })) } }, [{ job: "change_a_record", kind: "intake", args: { op: "update", uploadId: docId } }])}`;
  }
  // A FILE NOT NAMED YET IS NOT "NOT MARKED" (Flow 2 bridge, 10-06): its name is given by a turn (upload op name), which
  // marks it on this list then (markNamedDocument). No background naming runs (10-19), so there is nothing to wait for.
  if (!d.kind) {
    return `\n${d.fileName} has no name yet, so it was not marked on the listing's list for ${r.label}.\n${resultLine({ notMarked: { uploadId: docId, why: "unnamed" } }, [{ job: "change_a_record", kind: "upload", ids: { targetId: docId }, args: { op: "name" } }, { job: "change_a_record", kind: "intake", ids: { targetId: r.id }, args: { op: "update", uploadId: docId } }])}`;
  }
  const marked = markFiles(r, [d], todayIn(biz));
  const facts = await factsOf(biz, r);
  if (!marked.length) return `\nThe listing at ${r.label} is still missing: ${missing(r).map((x) => itemName(x, facts)).join("; ")}. This file was not marked as any of them.\n${resultLine({ notMarked: { uploadId: docId } }, [{ job: "change_a_record", kind: "intake", ids: { targetId: r.id }, args: { op: "update", uploadId: docId } }])}`;
  if (!(await saveIntake(biz, r))) return `\nThe listing's list was changed by something else at the same moment, so the file was not marked on it.${retryNote()}`;
  // THE LISTING WHOSE LIST THE FILE TICKED IS A DEAL THIS CALL WORKED ON (the test lane's Flow 2, 10-15: the rent roll
  // filed under the building ticked the listing's own list, and the next turn's offers on that listing were turned
  // back as "the last turn was not about" it). By the list's own typed deal id; no word read.
  workedOnDeal(biz.id, r.dealId);
  tick({ intakeId: r.taskId, dealId: r.dealId, items: marked });
  return `\nMarked as in for the listing at ${r.label}: ${marked.join("; ")}. ${intakeLine(r, facts)}`;
}

/** A file just named (upload op name): marked on its building's open list when it is filed under one and is one of the items. "" when nothing was marked. Never throws. */
export async function markNamedDocument(biz: Biz, docId: number): Promise<string> {
  try {
    // Kept only when the list was ticked: by the typed fact of the marking, never the words of its line.
    const { line, ticked } = await markFiledDocument(biz, docId);
    return ticked ? line : "";
  } catch (e) {
    console.error(`[listing intake] #${docId} named: not marked:`, (e as Error)?.message);
    return "";
  }
}

/**
 * WHO THE REQUEST COULD GO TO, LISTED (step 6, the owner's order 10-21): the building's owner and the listing's landlord or
 * seller, each with their contact #id. Which one it goes to is Claude's (toContactId); none is taken here.
 */
async function ownerChoices(biz: Biz, r: Intake): Promise<Array<{ id: number; name: string; email: string | null; as: string }>> {
  const out: Array<{ id: number; name: string; email: string | null; as: string }> = [];
  const property = r.propertyId ? await getProperty(biz.id, r.propertyId) : null;
  const ownerId = (property as { ownerContactId?: number | null } | null)?.ownerContactId ?? null;
  if (ownerId) {
    const c = await getCustomerById(ownerId);
    if (c && c.businessId === biz.id) out.push({ id: c.id, name: c.name ?? "the owner", email: c.email ?? null, as: "the building's owner" });
  }
  const deal = await getDeal(biz.id, r.dealId);
  const role = isPurchaseKind(deal?.kind) ? "seller" : "landlord";
  for (const p of await partiesWithNames(biz.id, r.dealId)) {
    if (p.role === role && p.name && !out.some((o) => o.id === p.contactId)) out.push({ id: p.contactId, name: p.name, email: p.email ?? null, as: `the listing's ${role}` });
  }
  return out;
}

/**
 * One email to the building's owner naming exactly the items still missing. Code writes the
 * list; the model's words, when it sent any and they hold no figure of their own, open it.
 * Held for his yes: it goes only when he says yes or taps Approve, through email_person.
 */
export async function askOwner(biz: Biz, r: Intake, message: string, said: string, toContactId?: unknown): Promise<string> {
  const out = missing(r);
  if (!out.length) return `Everything on the list for ${r.label} is in, so there is nothing to ask the owner for. No email was drafted.`;
  const choices = await ownerChoices(biz, r);
  const wantId = Number(String(toContactId ?? "").replace(/^#/, "").trim()); // parse-only: our own #id form
  if (!Number.isInteger(wantId) || wantId <= 0) {
    if (!choices.length) return `Who owns ${r.label}, and what is their email? There is no owner on the building or the listing yet, so no email was drafted.`;
    return [`Who should it go to? No email was drafted yet; pass toContactId:`, ...choices.map((c) => `- #${c.id} ${c.name}, ${c.as}${c.email ? `, ${c.email}` : ", no email on file"}`)].join("\n");
  }
  const picked = choices.find((c) => c.id === wantId) ?? await (async () => {
    const c = await getCustomerById(wantId);
    return c && c.businessId === biz.id ? { id: c.id, name: c.name ?? "them", email: c.email ?? null, as: "" } : null;
  })();
  if (!picked) return `There is no contact #${wantId} of yours, so no email was drafted.`;
  const owner = { name: picked.name, email: picked.email };
  if (!owner.email) return `There is no email on file for ${owner.name}, so no email was drafted. Say their email and ask again.`;
  const first = owner.name.trim().split(/\s+/)[0] || owner.name;
  const opening = message.trim() || `To get ${r.label} listed, I still need a few things from you.`;
  // The building facts the building's row already holds are not asked for again.
  const facts = await factsOf(biz, r);
  const asked = (x: IntakeItem) => (facts?.have.length && key(x.name) === key(BUILDING_FACTS_ITEM) ? `building facts: ${facts.need.join(", ")}` : x.name);
  const body = [
    `Hi ${first},`,
    "",
    opening,
    "",
    ...out.map((x) => `- ${asked(x)}`),
    "",
    "You can reply to this email with them attached.",
    "",
    "Thank you,",
    biz.name,
  ].join("\n");
  const subject = `What I still need for ${r.label}`;
  const held = await saveHeldStep(biz.id, {
    tool: "email_person",
    args: { to: owner.email, toName: owner.name, subject, body },
    said: said || `Ask the owner of ${r.label} for what is missing.`,
    why: `The email to ${owner.name} asking for what is still missing for ${r.label}`,
    shown: `To ${owner.name} <${owner.email}>\nSubject: ${subject}\n\n${body}`,
  });
  if (held == null) return "I could not hold the email for your yes just now, so nothing was drafted. Ask again in a moment.";
  return [
    `Held for your yes, not sent: an email to ${owner.name} (${owner.email}) asking for the ${out.length} item${out.length === 1 ? "" : "s"} still missing for ${r.label}.`,
    `Subject: ${subject}`,
    "",
    body,
    "",
    "Say yes to send it, or tap Approve under Waiting for you.",
  ].join("\n");
}
