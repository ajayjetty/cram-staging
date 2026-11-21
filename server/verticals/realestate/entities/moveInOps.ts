/**
 * WHAT MAY BE DONE TO A MOVE-IN OR A UNIT TURN, DECLARED ON ITS DESCRIPTION (tenancies rebuilt on the descriptions, 10-18).
 * A move-in is a tenant on file coming into their unit, with the checklist for that kind of building; a unit turn is the
 * unit between one tenant and the next (a move-out when someone is leaving: the tenancy's op give_notice opens it). Each op
 * runs on the record found by its #id (none for one that opens a record); every write goes through the move-in's stores
 * (moveInStore.ts: the record, its checklist and its deposit's deductions, under the record's version, with its task on his
 * list), the tenancy's (a tenant past once the keys are back) and, for a unit listed, the vacancy's. One change set per call.
 *
 * An item is named by the name the checklist shows; a name that is not on it is said, never guessed. A repair is made by
 * the repair's own door and linked here by its #id. Nothing is sent and no money moves.
 */
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { properties } from "../../../../drizzle/schema";
import { getDb, insertFeedItem } from "../../../db";
import { agentTypeFor } from "../../../../shared/workOwners";
import { backgroundWriteFailed } from "../../../notRead";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import type { EntityContract } from "../../../entities/defineEntity";
import { completeTask, reopenTask, writeTask } from "../../../taskStore";
import { forClaude } from "../../../whichOne";
import { namePossessive } from "../../../../shared/possessive";
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";
import { dayIn, leaseState } from "../leaseDay";
import { zoneOf } from "../zone";
import { kindOf } from "../propertyKinds";
import { sayUnit, unitKey } from "../units";
import { saveTenancy } from "../tenancyFacts";
import { standingTenancies, tenancyById, tenancyRows } from "../tenancyStore";
import { createMoveIn, saveMoveIn, type Deposit, type KeptMoveIn, type MoveIn } from "../moveInStore";
import { insertRepairTask, repairTaskRows } from "../repairStore";
import { namedExactly } from "../../../resolver";
import { MOVE_IN_STORE, PROPERTY_STORE } from "./index";
import { MOVE_IN } from "./moveIn";
import { copyOfMove, linkedRepairs, moveInById, moveIns, owedLine, repairsSeen } from "./tenancyReads";
import { periodForm, periodOnPatch } from "../../../entities/datePrecision";
import { ACCOUNTING, Cap, KEYS_BACK, LISTED, checklistFor, depositLines, itemOf, leftOf, nameOfMove, noReturnByWithoutDeposit, placeOf, refuse, sayChecklist, sayDay, turnSummary, usd } from "./tenancyShared";
import { inputId } from "../../../records/inputId";

const M = MOVE_IN as unknown as EntityContract;
const DAY = MOVE_IN.schemaOf("moveInOn");
const NAMES = z.array(z.string().trim().min(1).max(120)).min(1);
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });
const today = async (businessId: number) => dayIn(await zoneOf(businessId));
const key = (s: string) => s.trim().toLowerCase();

async function buildingOf(businessId: number, id: number): Promise<{ id: number; address: string; propertyType: string | null } | null> {
  const p = await PROPERTY_STORE.get(businessId, id);
  return p ? { id: p.id, address: String(p.facts.address ?? ""), propertyType: (p.untyped.propertyType as string | undefined) ?? (p.facts.propertyType as string | null) ?? null } : null;
}
/** The record as the doors hand it out, read now. */
async function rowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const p = await MOVE_IN_STORE.get(businessId, id);
  return p ? rowOfProjection(M, p) : fallback;
}
async function made(businessId: number, m: KeptMoveIn, said: string): Promise<Applied> {
  const after = await rowNow(businessId, m.recordId, { id: m.recordId, label: m.propertyLabel, fields: {} });
  return { before: EMPTY(after.label), after, changed: [{ field: "moveInOn", after: String(after.fields.moveInOn ?? "") }], said };
}

/**
 * ONE TURN OR MOVE-IN OPENED AT A TIME PER BUILDING (Bug 172; was moveOut.ts's in-process queue, which held only within one
 * server): the building's own row is locked (SELECT ... FOR UPDATE) to the end of the change set the op runs in; change_record
 * runs every op inside one transaction (records/change.ts applyNow, entities/store.ts inChangeSet). Two notices or turns for one
 * unit at the very same moment are taken one after the other by the database: the second waits, then reads the turn the first
 * opened and joins it, never opens a second. Called before the open turns are read.
 */
export async function oneAtATime(businessId: number, propertyId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.select({ id: properties.id }).from(properties).where(and(eq(properties.businessId, businessId), eq(properties.id, propertyId))).for("update").limit(1);
}

// ── A move-in ────────────────────────────────────────────────────────────────────

const OPEN_FORM = {
  tenancyId: z.number().int().positive().describe("The tenant's #id (their tenancy): a tenant on file moving in. Someone new moving in: tenancy op add with moveIn, in one call."),
  add: NAMES.optional().describe("His own checklist items, in his words."),
  drop: NAMES.optional().describe("Standard items that do not apply, by their names."),
};

async function openMoveIn(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { kept, lines } = await openMoveInFor(businessId, inputId(patch.tenancyId, "tenancyId"), patch as MoveInAsked, ctx);
  return made(businessId, kept, lines.join("\n"));
}

/** What a move-in opens with: its day and his own checklist items. */
export type MoveInAsked = { moveInOn?: string; add?: string[]; drop?: string[] };
/** The same move-in form's parts, for an op that opens one beside its own write (a new tenant moving in: tenancy op add). */
export const MOVE_IN_ASKED = {
  moveInOn: DAY.optional().describe("The move-in day, YYYY-MM-DD."),
  add: NAMES.optional().describe("His own checklist items, in his words."),
  drop: NAMES.optional().describe("Standard items that do not apply, by their names."),
};

/**
 * THE MOVE-IN OF A TENANT ON FILE, OPENED (op open; and tenancy op add for a new tenant moving in, in the same change set): the
 * checklist for the building's kind, its task on his list; one open per tenancy. Its record and its words.
 */
export async function openMoveInFor(businessId: number, tenancyId: number, patch: MoveInAsked, ctx: ApplyCtx): Promise<{ kept: KeptMoveIn; lines: string[] }> {
  const t = await tenancyById(businessId, tenancyId) ?? refuse(`There is no tenant #${String(tenancyId)}. No move-in was started.`);
  if (t.status === "past") refuse(`${t.tenantName} is not a current tenant${t.fellThroughOn ? " (their lease fell through)" : ""}, so no move-in was started.`);
  const b = await buildingOf(businessId, t.propertyId) ?? refuse(`${namePossessive(t.tenantName)} building is no longer on file. No move-in was started.`);
  await oneAtATime(businessId, b.id);
  const all = await moveIns(businessId);
  const open = all.find((m) => !m.closed && !m.turn && m.tenancyId === t.id);
  if (open) refuse(`A move-in for ${t.tenantName} at ${b.address} is already open (move-in #${open.recordId}); nothing new was started. What is left: ${leftOf(open).map((i) => i.name).join("; ") || "nothing"}.\n\n${forClaude(`op update on move-in #${open.recordId} sets its day (moveInOn) and marks its items.`)}`);
  const moveInOn = typeof patch.moveInOn === "string" ? patch.moveInOn : undefined;
  const m: MoveIn = { tenant: t.tenantName, tenancyId: t.id, ...(t.unit?.trim() ? { unit: t.unit.trim() } : {}), propertyId: b.id, propertyLabel: b.address, ...(moveInOn ? { moveInOn } : {}), items: checklistFor(b.propertyType, (patch.add ?? []) as string[], (patch.drop ?? []) as string[]) };
  const kept = await createMoveIn(businessId, {
    title: `Move-in: ${t.tenantName} at ${b.address}`,
    description: `The move-in checklist for ${t.tenantName}${m.unit ? `, ${sayUnit(m.unit)}` : ""}. Each item is marked as it is done; this closes when the last one is.`,
    tenancyId: t.id,
  }, m, { op: "open", said: ctx.reason });
  // WHAT IS ON FILE (rule 5): the move-in read back after the write.
  const back = (await moveInById(businessId, kept.recordId)) ?? refuse(`The move-in for ${t.tenantName} could not be read back after it was saved, so it is not said as open.`);
  // Who else is in that unit is said (recorded, never blocked); who of them already has a turn open is not offered again.
  const day = await today(businessId);
  const others = unitKey(m.unit) ? (await tenancyRows(businessId, { propertyId: [b.id] })).filter((x) => x.id !== t.id && x.status !== "past" && unitKey(x.unit) === unitKey(m.unit)) : [];
  const leaving = new Set(all.filter((x) => !x.closed && x.turn && x.propertyId === b.id && unitKey(x.unit) === unitKey(m.unit)).map((x) => x.tenancyId));
  const lines = [
    `The move-in for **${back.tenant}** at **${back.propertyLabel}**${back.unit ? `, ${sayUnit(back.unit)}` : ""} is open${back.moveInOn ? ` for ${sayDay(back.moveInOn)}` : ""} (move-in #${back.recordId}).`,
    ...(others.length ? [`${others.map((x) => `${x.tenantName}${leaving.has(x.id) ? " (moving out, turn open)" : ""}`).join(" and ")} ${others.length === 1 ? "is" : "are"} also a tenant in ${sayUnit(m.unit!)}.`] : []),
    `The checklist (${back.items.length} items; it stays on Today until the last one is done):`,
    ...sayChecklist(back),
    ...(!t.leaseStartOn ? [`No lease start is on file for ${t.tenantName} as a day, so whether they are in place yet cannot be read.`] : leaseState(t, day) === "future" ? [`Their lease starts ${leaseDaySaid(t.leaseStartOn)}.`] : []),
    ...(!back.moveInOn ? ["No move-in day is on file."] : []),
    "The welcome packet is yours to choose: say which of your documents go in it and they are made into one PDF. E-signature is not connected yet, so the packet goes out as a PDF.",
  ];
  return { kept, lines };
}

// ── A unit turn with nobody leaving ──────────────────────────────────────────────

const TURN_FORM = {
  propertyId: z.number().int().positive().describe("The building's #id."),
  add: NAMES.optional().describe("His own checklist items, in his words."),
  drop: NAMES.optional().describe("Standard items that do not apply, by their names."),
};

async function openTurn(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = await buildingOf(businessId, inputId(patch.propertyId, "propertyId")) ?? refuse(`There is no building #${String(patch.propertyId)} on file. Nothing was started.`);
  const unit = typeof patch.unit === "string" ? patch.unit.trim() : "";
  const k = kindOf(b.propertyType);
  if (!unit && k.family !== "single_family") refuse(`Which unit at ${b.address} is turning? Nothing was started.`);
  await oneAtATime(businessId, b.id);
  const open = (await moveIns(businessId)).find((m) => !m.closed && m.turn && m.propertyId === b.id && unitKey(m.unit) === unitKey(unit));
  if (open) refuse(`A turn for ${unit ? sayUnit(unit) : "the home"} at ${b.address} is already open (move-in #${open.recordId}); nothing new was started. What is left: ${leftOf(open).map((i) => i.name).join("; ") || "nothing"}.`);
  const readyBy = typeof patch.moveInOn === "string" ? patch.moveInOn : undefined;
  const m: MoveIn = { tenant: "", turn: true, ...(unit ? { unit } : {}), propertyId: b.id, propertyLabel: b.address, ...(readyBy ? { moveInOn: readyBy } : {}), items: checklistFor(b.propertyType, (patch.add ?? []) as string[], (patch.drop ?? []) as string[], true) };
  const kept = await createMoveIn(businessId, {
    title: `Unit turn: ${unit ? sayUnit(unit) : "the home"} at ${b.address}`,
    description: `The turn checklist for ${unit ? sayUnit(unit) : "the home"}. Each item is marked as it is done; this closes when the last one is.`,
  }, m, { op: "open", said: ctx.reason });
  return made(businessId, kept, [
    `The turn of ${unit ? `**${sayUnit(unit)}**` : "**the home**"} at **${b.address}** is open${readyBy ? `, to be ready by ${sayDay(readyBy)}` : ""} (move-in #${kept.recordId}).${k.kind ? ` The building is ${k.label}.` : " The building has no kind on file, so this is the commercial checklist; say what kind it is and the next one follows it."}`,
    `The checklist (${m.items.length} items; it stays on Today until the last one is done):`,
    ...sayChecklist(m),
  ].join("\n"));
}

// ── The checklist, the days, the repairs and the deposit ─────────────────────────

const UPDATE_FORM = {
  done: NAMES.optional().describe("Items done, by the names the checklist shows."),
  undone: NAMES.optional().describe("Items back to do, by their names."),
  add: NAMES.optional().describe("New items, in his words."),
  drop: NAMES.optional().describe("Items that do not apply, by their names."),
  note: z.string().trim().min(1).optional().describe("His note, VERBATIM: it goes on the item named as done."),
  moveInOn: DAY.optional().describe("The move-in day, or on a turn the day the unit must be ready by, YYYY-MM-DD."),
  noticeOn: DAY.optional().describe("On a move-out: the day the notice came, YYYY-MM-DD."),
  moveOutOn: DAY.optional().describe("On a move-out: the day they are out, YYYY-MM-DD."),
  repair: NAMES.optional().describe("On a turn: items that need a repair, by the names the checklist shows: each opens a repair at this building and unit (or is linked to the one open for the same problem there)."),
  repairs: z.array(z.object({ item: z.string().trim().min(1).max(120).describe("The item, by the name the checklist shows."), repairId: z.number().int().positive().describe("The repair's #id, made by the repair's own door.") }).strict()).min(1).optional()
    .describe("On a turn: items that became repairs already on file, each linked to its repair by #id."),
  nextTenant: z.boolean().optional().describe("true when he says the next tenant is confirmed (with the listing item done: no vacancy is opened)."),
  deposit: z.object({
    held: z.number().min(0).optional().describe("The deposit held, in dollars, a number (0 when none was held)."),
    none: z.boolean().optional().describe("true when he says no deposit was held."),
    deductions: z.array(z.object({ amount: z.number().min(0).describe("The dollars kept, a number."), why: z.string().trim().min(1).max(120).describe("His reason, VERBATIM.") }).strict()).min(1).optional(),
    remove: NAMES.optional().describe("Reasons he no longer keeps anything for, as listed."),
    returnBy: DAY.optional().describe("The day it must go back by, as he gives it (a rule such as within 21 days is asked, never worked out)."),
    returned: z.number().min(0).optional().describe("What has gone back so far, in dollars."),
  }).strict().optional().describe("On a turn: the deposit accounting, each part only as he says it."),
};

/** A tenant made past or current again, under the tenancy's version; another write since refuses the call. */
async function setStatus(businessId: number, tenancyId: number, want: "past" | "current", ctx: ApplyCtx): Promise<string> {
  const t = await tenancyById(businessId, tenancyId);
  if (!t) return "The tenant on this turn is no longer on file, so nobody was moved on or off the current list.";
  if (t.status === want) return want === "past" ? `${t.tenantName} is already a past tenant.` : `${t.tenantName} is still a current tenant.`;
  if (!(await saveTenancy(t, null, { status: want }, { said: ctx.reason, op: want === "past" ? "moved_out" : "back_in" }))) refuse(`${namePossessive(t.tenantName)} record was changed by something else at the same moment, so nothing was recorded. Say it again.`);
  if (want === "current") return `${t.tenantName} is a current tenant again.`;
  return `${t.tenantName} is now a past tenant: off the list of current tenants.${t.balanceAmount && t.balanceAsOf ? ` They still owe ${usd(t.balanceAmount)} (as of ${sayDay(t.balanceAsOf)}); it stays on their record (tenant #${t.id}) until it is paid or written off.` : ""}`;
}

/**
 * WHAT MOVED ON A MOVE-IN OR TURN BETWEEN TWO READS (rule 5): each item done or back to do, noted, added or dropped, and its
 * days, as read after the save. Pure.
 */
function movedOnMove(was: KeptMoveIn, now: KeptMoveIn): string[] {
  const out: string[] = [];
  const before = new Map(was.items.map((i) => [i.name, i] as const));
  for (const i of now.items) {
    const b = before.get(i.name);
    if (!b) { out.push(`added: ${i.name}`); continue; }
    if (i.done !== b.done) out.push(i.done ? `done: ${i.name}${i.doneOn ? ` (${sayDay(i.doneOn)})` : ""}` : `back to do: ${i.name}`);
    if (i.note !== b.note && i.note) out.push(`${i.name}: noted ${i.note}`);
    if (i.repairId !== b.repairId && i.repairId != null) out.push(`${i.name}: repair #${i.repairId}`);
  }
  const names = new Set(now.items.map((i) => i.name));
  for (const b of was.items) if (!names.has(b.name)) out.push(`dropped: ${b.name}`);
  // Each as he said it (2.11a): a month is said as the month (its period's form), a day as a day.
  for (const [k, p, label] of [["moveInOn", "moveInOnPrecision", now.turn ? "ready by" : "move-in"], ["noticeOn", "noticeOnPrecision", "notice came"], ["moveOutOn", "moveOutOnPrecision", "moving out"]] as const) {
    if (now[k] !== was[k] || now[p] !== was[p]) out.push(now[k] ? `${label} ${sayDay(periodForm(now[k]!, now[p]))}` : `${label}: no day`);
  }
  // The deposit, read back, is said in its own lines below (depositLines).
  return out;
}

async function updateMove(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const read = (row ? await moveInById(businessId, row.id) : null) ?? refuse("That move-in is not on file. Nothing was changed.");
  if (read.fellThrough) refuse(`${Cap(nameOfMove(read))} was closed when the lease fell through (${sayDay(read.fellThrough)}). Nothing was changed. If the lease is on again, a new move-in starts.`);
  // A MOVE-OUT'S WORDS NEVER TICK A MOVE-IN: a deposit or a repair is a turn's.
  if (!read.turn && (patch.deposit != null || patch.repairs != null || patch.repair != null || patch.noticeOn != null || patch.moveOutOn != null)) {
    const turnOpen = (await moveIns(businessId)).find((x) => !x.closed && x.turn && x.propertyId === read.propertyId && ((read.tenancyId != null && x.tenancyId === read.tenancyId) || (!!x.unit && !!read.unit && unitKey(x.unit) === unitKey(read.unit))));
    refuse(`That is a move-out's: a deposit, its days and what the walkthrough found go on a unit turn, and this is ${nameOfMove(read)} at ${read.propertyLabel}. ${turnOpen ? `Their unit's turn is open (move-in #${turnOpen.recordId}).` : `No move-out is open for ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ read.tenant || "that unit"}.`} Nothing was changed.`);
  }
  const m = copyOfMove(read);
  const day = await today(businessId);
  const did: string[] = [];
  const unknown: string[] = [];
  const notes: string[] = [];
  const find = (name: string) => m.items.find((i) => key(i.name) === key(name));
  const note = typeof patch.note === "string" ? patch.note : "";
  let noted = false;
  for (const name of (patch.done ?? []) as string[]) {
    const it = find(name);
    if (!it) { unknown.push(name); continue; }
    if (!it.done) { it.done = true; it.doneOn = day; if (note) { it.note = note; noted = true; } did.push(`done: ${it.name}`); }
    else if (note && it.note !== note) { it.note = note; noted = true; did.push(`note on ${it.name}: ${note}`); }
  }
  for (const name of (patch.undone ?? []) as string[]) {
    const it = find(name);
    if (!it) { unknown.push(name); continue; }
    if (it.done) { it.done = false; delete it.doneOn; did.push(`back to do: ${it.name}`); }
  }
  for (const name of (patch.add ?? []) as string[]) {
    if (find(name)) continue;
    m.items.push({ name, done: false }); did.push(`added: ${name}`);
  }
  for (const name of (patch.drop ?? []) as string[]) {
    const it = find(name);
    if (!it) { unknown.push(name); continue; }
    m.items = m.items.filter((i) => i !== it);
    did.push(`dropped: ${it.name}`);
    // Dropping a turn's deposit accounting is his word that there is none to account for (with no figure on file).
    if (m.turn && itemOf({ items: [it] }, ACCOUNTING)) {
      if (m.deposit?.held == null && !m.deposit?.none) {
        m.deposit = { ...(m.deposit ?? {}), none: true }; did.push("no deposit held");
        const gone = noReturnByWithoutDeposit(m.deposit);
        if (gone) did.push(`no return-by day, as there is no deposit (it was ${sayDay(gone)})`);
      } else if (m.deposit?.held != null) notes.push(`A deposit of ${usd(m.deposit.held)} is still on file for this turn.`);
    }
  }
  // The days, each as he gave it: a month, a season or a year said is its first day with that precision (periodOnPatch, 2.11a; the form
  // takes the fact's period), kept with it. It was dropped here before, as no day, and nothing was refused.
  for (const [f, p, what] of [["moveInOn", "moveInOnPrecision", m.turn ? "ready by" : "move-in day"], ["noticeOn", "noticeOnPrecision", "notice"], ["moveOutOn", "moveOutOnPrecision", "out"]] as const) {
    periodOnPatch(patch, f, p);
    const v = patch[f];
    const precision = typeof patch[p] === "string" ? (patch[p] as string) : undefined;
    if (typeof v !== "string" || (v === m[f] && precision === m[p])) continue;
    if (f === "noticeOn" && v > day) { notes.push(`The notice day, ${sayDay(periodForm(v, precision))}, is after today, so it was left out.`); continue; }
    const was = m[f], wasP = m[p];
    m[f] = v;
    if (precision && precision !== "day") m[p] = precision; else delete m[p];
    did.push(`${what} ${sayDay(periodForm(v, precision))}${was ? ` (it was ${sayDay(periodForm(was, wasP))})` : ""}`);
  }
  if (m.turn) {
    // AN ITEM BECOMES A REPAIR (was the old turn update's repair from an item): one repair at this building and unit,
    // nobody's, through the repair's own store and its contract's create (repairStore.ts insertRepairTask: its task on his list
    // and its row, both or neither, in this change set); the one already open for the same problem there is linked instead.
    for (const name of (patch.repair ?? []) as string[]) {
      const it = find(name);
      if (!it) { notes.push(`"${name}" is not on the checklist, so no repair was opened for it.`); continue; }
      if (it.repairId != null) { notes.push(`"${it.name}" is already repair #${it.repairId}.`); continue; }
      const r = await repairFromItem(businessId, m, it);
      it.repairId = r.repairId;
      did.push(`repair #${r.repairId} ${r.fresh ? "opened" : "already open, now linked"} for: ${it.name}`);
    }
    // Items linked to the repairs they became, by the repair's #id.
    const links = (patch.repairs ?? []) as Array<{ item: string; repairId: number }>;
    if (links.length) {
      const repairs = new Map((await repairsSeen(businessId)).map((x) => [x.r.taskId, x] as const));
      for (const l of links) {
        const it = find(l.item);
        if (!it) { unknown.push(l.item); continue; }
        if (!repairs.has(l.repairId)) refuse(`There is no repair #${l.repairId}. Nothing was changed.`);
        if (it.repairId === l.repairId) { notes.push(`"${it.name}" is already repair #${l.repairId}.`); continue; }
        it.repairId = l.repairId; did.push(`${it.name}: repair #${l.repairId}`);
      }
    }
    // An item whose repair has since been closed is done, unless he says it is not.
    const linked = await linkedRepairs(businessId, m);
    const backToDo = new Set(((patch.undone ?? []) as string[]).map(key));
    for (const it of m.items) {
      if (backToDo.has(key(it.name))) continue;
      if (!it.done && it.repairId != null && linked.get(it.repairId)?.r.status === "done") { it.done = true; it.doneOn = day; did.push(`done: ${it.name} (repair #${it.repairId} is closed)`); }
    }
    // WHOSE LEASE THE "NEXT TENANT CONFIRMED" WAS FOR: the one lease waiting for the unit when it is ticked.
    const listed = itemOf(m, LISTED);
    if (listed?.done && patch.nextTenant === true && !m.nextFor) {
      const { current, future } = await standingTenancies(businessId);
      const inUnit = (x: { id: number; propertyId: number; unit: string | null }) => x.id !== m.tenancyId && x.propertyId === m.propertyId && !!unitKey(m.unit) && unitKey(x.unit) === unitKey(m.unit);
      const waiting = future.filter(inUnit);
      const next = waiting.length ? waiting : current.filter((x) => inUnit(x) && !!m.tenancyId && key(x.tenantName) !== key(m.tenant ?? ""));
      if (next.length === 1) { m.nextFor = { tenancyId: next[0].id, tenant: next[0].tenantName }; did.push(`the next tenant confirmed: ${next[0].tenantName}`); }
    }
    if (m.nextFor && listed && !listed.done) delete m.nextFor;
    const d = patch.deposit as { held?: number; none?: boolean; deductions?: Array<{ amount: number; why: string }>; remove?: string[]; returnBy?: string; returned?: number } | undefined;
    if (d) depositChanges(m, d, did, notes);
  }
  if (!did.length) {
    refuse([`Nothing was changed on ${nameOfMove(m)}.${unknown.length ? ` Not on its checklist: ${unknown.join("; ")}.` : ""}${note && !noted ? ` The note "${note}" goes on the item named as done.` : ""}${notes.length ? ` ${notes.join(" ")}` : ""} The items, by name:`, ...sayChecklist(m)].join("\n"));
  }
  const written = await saveMoveIn(businessId, read, m, { op: "update", said: ctx.reason }) ?? refuse(`${Cap(nameOfMove(m))} was changed by something else at the same moment, so nothing was recorded. Say it again.`);
  // WHAT IS ON FILE NOW (rule 5): the move-in read back after the save; everything said below is of this, never of what was sent.
  const saved = (await moveInById(businessId, written.recordId)) ?? refuse(`${Cap(nameOfMove(m))} could not be read back after it was saved, so it is not said as changed.`);
  // The last item done closes it on his list; an item back to do opens it again (the task's own doors).
  const allDone = saved.items.length > 0 && saved.items.every((i) => i.done);
  if (allDone && !read.closed) await completeTask(businessId, saved.taskId, "owner", { trade: true, said: ctx.reason });
  else if (!allDone && read.closed) await reopenTask(businessId, saved.taskId);
  const after: string[] = [];
  if (saved.turn) {
    // What follows from a turn's checklist: the tenant past once the keys are back (current again when they are not); a
    // turn closed with its tenant still current makes them past; the unit listed opens its vacancy unless the next tenant is confirmed.
    const named = (list: unknown, names: string[]) => ((list ?? []) as string[]).some((n) => names.includes(key(n))); // parse-only: item names against our own fixed checklist names, whole
    const keys = itemOf(saved, KEYS_BACK);
    if (saved.tenancyId) {
      if (keys && !keys.done && named(patch.undone, KEYS_BACK)) after.push(await setStatus(businessId, saved.tenancyId, "current", ctx));
      else if (keys?.done && named(patch.done, KEYS_BACK)) after.push(await setStatus(businessId, saved.tenancyId, "past", ctx));
      else if (allDone && !keys) after.push(`Every item on the turn is done, so they are out. ${await setStatus(businessId, saved.tenancyId, "past", ctx)}`);
      await writeTask(businessId, saved.taskId, { description: turnSummary(saved) }, { op: "describe" });
    }
    const listed = itemOf(saved, LISTED);
    if (listed?.done && named(patch.done, LISTED)) {
      if (patch.nextTenant === true) after.push(saved.nextFor ? `No vacancy was opened: the next tenant, ${saved.nextFor.tenant}, is confirmed.` : "No vacancy was opened: the next tenant is confirmed.");
      else {
        // The vacancy is the leasing door's own record (leasing.ts openVacancy): found for the unit, or opened.
        const v = await (await import("../leasingRules")).openVacancy(businessId, { id: saved.propertyId, address: saved.propertyLabel }, saved.unit ?? "");
        if (!v) refuse(`The vacancy for ${placeOf(saved)} could not be opened just now, so nothing was recorded. Say it again.`);
        after.push(v!.fresh ? `${Cap(v!.label)} is on your vacancies list (vacancy #${v!.taskId}) with nobody on it yet.`
          : v!.wholeBuilding ? `A vacancy is already open for ${v!.label} with no suite on it (vacancy #${v!.taskId}), so a second one was not opened beside it.`
          : `A vacancy for ${v!.label} is already open (vacancy #${v!.taskId}); nothing new was opened.`);
      }
    }
    if (patch.deposit) {
      const linked = await linkedRepairs(businessId, saved);
      const costs = saved.items.filter((i) => i.repairId != null && linked.get(i.repairId)?.f.cost?.amount).map((i) => `repair #${i.repairId} (${i.name}) cost ${usd(Number(linked.get(i.repairId!)!.f.cost!.amount))} on its record`);
      after.push(...depositLines(saved.deposit), ...(costs.length ? [`For reference, not deducted by itself: ${costs.join("; ")}.`] : []));
      const t = saved.tenancyId ? await tenancyById(businessId, saved.tenancyId) : null;
      if (owedLine(t)) after.push(owedLine(t));
      after.push("No money moves from here: this is the record of the accounting.");
    }
  }
  const still = leftOf(saved);
  const lines = [
    `${Cap(nameOfMove(saved))} at ${saved.propertyLabel}, on file now: ${movedOnMove(read, saved).join("; ") || "nothing new"}.`,
    ...(unknown.length ? [`Not on its checklist, so not changed: ${unknown.join("; ")}.`] : []),
    ...(note && !noted ? [`The note "${note}" is not on any item: a note goes on the item named as done.`] : []),
    ...notes,
    allDone ? `Every item is done. ${saved.turn ? "The turn" : "The move-in"} is closed.` : `Left (${still.length}): ${still.map((i) => i.name).join("; ")}.`,
    ...after,
  ];
  const now = await rowNow(businessId, saved.recordId, row!);
  return { before: row!, after: now, changed: [{ field: "items", after: `${still.length} left` }], said: lines.join("\n") };
}

/**
 * A REPAIR FROM A TURN'S ITEM (the old unit repair's rule, written on the repair's contract): the repair open at this building
 * and unit for the same problem (its issue the item's name, punctuation and case aside; nobody's; not texted in) is that one;
 * else a new one through the repair's store (insertRepairTask: the contract's create, with its task), found on a unit's turn,
 * routine, with the item's note as how it was told. The feed line is said as the old one did.
 */
async function repairFromItem(businessId: number, m: MoveIn, it: { name: string; note?: string }): Promise<{ repairId: number; fresh: boolean }> {
  const issue = it.name.trim().slice(0, 80);
  const twin = (await repairTaskRows(businessId)).find(({ task, row }) => task.status !== "done" && row.propertyId === m.propertyId && unitKey(row.unit) === unitKey(m.unit) && namedExactly([row], (r) => r.issue, issue).length > 0 && row.tenancyId == null && !row.fromPhone);
  if (twin) return { repairId: twin.task.id, fresh: false };
  const details = it.note ? `${it.name} (${it.note})` : it.name;
  const repairId = await insertRepairTask(businessId, { title: `Repair request: ${issue} at ${m.propertyLabel}`.slice(0, 512), description: "", priority: null, instructions: null }, {
    propertyId: m.propertyId, propertyLabel: m.propertyLabel, unit: m.unit ?? null, tenancyId: null, tenantName: null, fromPhone: null,
    via: "turn", reportedWhen: null, trade: null, urgency: "routine", issue, tenantWords: details,
  });
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `🔧 Repair at ${m.propertyLabel}${m.unit ? `, ${sayUnit(m.unit)}` : ""}, logged from what you said: "${details}"`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: repairId },
  } as never).catch((e) => backgroundWriteFailed("repair logged feed line", e));
  return { repairId, fresh: true };
}

/** The deposit as he said it, each part only as said; a figure on file is never replaced in silence. Changes `m`. */
function depositChanges(m: MoveIn, d: { held?: number; none?: boolean; deductions?: Array<{ amount: number; why: string }>; remove?: string[]; returnBy?: string; returned?: number }, did: string[], notes: string[]): void {
  const dep: Deposit = { ...(m.deposit ?? {}), deductions: [...(m.deposit?.deductions ?? [])] };
  const wasNone = !!m.deposit?.none;
  const whose = m.tenant ? `${namePossessive(m.tenant)} deposit` : "The deposit on this turn";
  const differs = (was: number | undefined, now: number) => was != null && Math.abs(was - now) >= 0.005;
  if (d.none === true || d.held === 0) {
    if (!dep.none) {
      const was = dep.held;
      dep.none = true; delete dep.held;
      did.push("no deposit held");
      if (was != null) notes.push(`${whose} held was ${usd(was)} on file until now; it is now no deposit, as you said.`);
    }
  } else if (typeof d.held === "number" && d.held !== dep.held) {
    const was = dep.held;
    if (dep.none) delete dep.none;
    dep.held = d.held;
    if (differs(was, d.held)) { did.push(`deposit held changed from ${usd(was!)} to ${usd(d.held)}`); notes.push(`${whose} held was ${usd(was!)} on file until now; it is ${usd(d.held)} as you said.`); }
    else did.push(`deposit held ${usd(d.held)}`);
  }
  for (const line of d.deductions ?? []) {
    const at = dep.deductions!.findIndex((x) => key(x.why) === key(line.why));
    if (at >= 0 && dep.deductions![at].amount === line.amount) continue;
    const before = m.deposit?.deductions?.find((x) => key(x.why) === key(line.why))?.amount;
    if (at >= 0) dep.deductions![at] = { ...dep.deductions![at], amount: line.amount };
    else dep.deductions!.push({ amount: line.amount, why: line.why });
    did.push(`kept ${usd(line.amount)} for ${line.why}${differs(before, line.amount) ? ` (it was ${usd(before!)})` : ""}`);
  }
  for (const why of d.remove ?? []) {
    const at = dep.deductions!.findIndex((x) => key(x.why) === key(why));
    if (at < 0) { notes.push(`No deduction "${why}" is on this deposit.`); continue; }
    const [gone] = dep.deductions!.splice(at, 1);
    did.push(`no longer kept: ${usd(gone.amount)} for ${gone.why}`);
  }
  if (d.returnBy && d.returnBy !== dep.returnBy) { const was = dep.returnBy; dep.returnBy = d.returnBy; did.push(`deposit due back by ${sayDay(d.returnBy)}${was ? ` (it was ${sayDay(was)})` : ""}`); }
  if (typeof d.returned === "number" && d.returned !== dep.returned) { const was = dep.returned; dep.returned = d.returned; did.push(`${usd(d.returned)} returned${differs(was, d.returned) ? ` (it was ${usd(was!)})` : ""}`); }
  if (!dep.deductions!.length) delete dep.deductions;
  // A deposit given after "no deposit", with a return-by day set aside then: said and asked, never put back on its own.
  if (typeof d.held === "number" && d.held > 0 && dep.returnByBefore && !dep.returnBy && !d.returnBy) notes.push(`A return-by day of ${sayDay(dep.returnByBefore)} was set aside when you said there was no deposit. Should it be put back?`);
  const gone = d.returnBy ? null : noReturnByWithoutDeposit(dep);
  if (gone) did.push(`no return-by day, as there is no deposit (it was ${sayDay(gone)})`);
  if (Object.keys(dep).length) m.deposit = dep;
  // No deposit, no accounting to send: the item comes off; a figure given later puts it back.
  const acct = itemOf(m, ACCOUNTING);
  if (m.deposit?.none && acct && !acct.done) { m.items = m.items.filter((i) => i !== acct); did.push(`dropped: ${acct.name} (no deposit, so there is none to send)`); }
  else if (m.deposit?.held != null && !m.deposit.none && !acct && wasNone) { m.items.push({ name: ACCOUNTING[0], done: false }); did.push(`added: ${ACCOUNTING[0]}`); }
}

// ── The move-in's door ops ───────────────────────────────────────────────────────

export const MOVE_IN_OPS: Record<string, OpSpec> = {
  open: {
    effect: "internal", creates: true, fields: ["tenancyId", "moveInOn"], form: OPEN_FORM,
    describe: "open the move-in of a tenant on file (tenancyId), with the checklist for that kind of building",
    example: { say: "Sam Lee's lease is signed, he moves in November 1 (tenant #44)", patch: { tenancyId: 44, moveInOn: "2026-11-01" } },
    run: openMoveIn,
  },
  turn: {
    effect: "internal", creates: true, fields: ["propertyId", "unit", "moveInOn"], form: TURN_FORM,
    describe: "open a unit turn with nobody leaving (a tenant leaving is the tenancy's op give_notice): the unit, and the day it must be ready by",
    example: { say: "turn unit 4B at 1400 Harrison (#12), ready by December 1", patch: { propertyId: 12, unit: "4B", moveInOn: "2026-12-01" } },
    run: openTurn,
  },
  update: {
    effect: "internal", form: UPDATE_FORM,
    describe: "mark checklist items done or back to do, add or drop items, set its days; on a turn: open a repair from an item (repair) or link one on file (repairs), the next tenant confirmed, the deposit accounting",
    example: { say: "the walkthrough at 4B is done, scuffed walls; deposit was 2,600, keeping 400 for paint", patch: { done: ["move-out walkthrough done, with photos"], note: "scuffed walls", deposit: { held: 2600, deductions: [{ amount: 400, why: "paint" }] } } },
    run: updateMove,
  },
};

