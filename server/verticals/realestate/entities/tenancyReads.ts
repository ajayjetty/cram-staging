/**
 * WHAT IS ON FILE FOR THE BUILDINGS HE MANAGES, READ (tenancies rebuilt on the descriptions, 10-18). The readers the tenancy,
 * move-in and building views share with Today, the owners' private page and the lender packet: every move-in and unit turn
 * with its checklist; the repairs a turn's items became; who moved out still owing; each managed building with its
 * tenants, their facts, its repairs, its move-ins, its vacancies and its owner statements, counted into one line. Every read
 * goes through the contracts' stores (and their composers: moveInStore, tenancyStore, tenancyFacts, repairStore,
 * leasingStore); a read that fails throws, never "none".
 */
import { periodForm } from "../../../entities/datePrecision";
import { and, eq } from "drizzle-orm";
import { businessDocuments, deliverables } from "../../../../drizzle/schema";
import { getDb } from "../../../db";
import { rowsOf } from "../../../entities/store";
import { UPLOAD } from "../../../entities/horizontal/upload";
import { forClaude } from "../../../whichOne";
import { kindOf } from "../propertyKinds";
import { tenancyRentShown } from "../rentWords";
import { statementKey } from "../statementKey";
import { sayUnit, unitKey } from "../units";
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";
import { moveInsOf, type KeptMoveIn, type MoveIn } from "../moveInStore";
import { currentTenancies, futureTenancies, pastTenancies, tenancyRows, type Tenancy } from "../tenancyStore";
import { tenancyFacts, type TenancyFacts } from "../tenancyFacts";
import { factsOf as repairFactsOf, repairTaskRows, type RepairFacts } from "../repairStore";
import { readVacancies } from "../leasingStore";
import { PROPERTY_STORE } from "./index";
import { ACCOUNTING, KEYS_BACK, daysBetween, endingStands, itemOf, leftOf, nameOfMove, placeOf, plural, sayDay, sayDayShort, turningBit, usd, whoOfMove } from "./tenancyShared";

// ── Move-ins and unit turns ──────────────────────────────────────────────────────

/** Every move-in and unit turn on file, newest first, with its checklist and deposit and its task's status. Throws when unread. */
export async function moveIns(businessId: number): Promise<KeptMoveIn[]> {
  return (await moveInsOf(businessId)).map(({ facts: _f, ...m }) => m);
}

/** One move-in or turn by its record's #id; null when it is not on file (or its task is off his list). */
export async function moveInById(businessId: number, recordId: number): Promise<KeptMoveIn | null> {
  return (await moveIns(businessId)).find((m) => m.recordId === recordId) ?? null;
}

/** A kept move-in to change: its lists copied, so what is changed is not what was read (the store writes the difference). Pure. */
export function copyOfMove(m: KeptMoveIn): KeptMoveIn {
  return { ...m, items: m.items.map((i) => ({ ...i })), ...(m.deposit ? { deposit: { ...m.deposit, ...(m.deposit.deductions ? { deductions: m.deposit.deductions.map((d) => ({ ...d })) } : {}) } } : {}),
    ...(m.nextFor ? { nextFor: { ...m.nextFor } } : {}) };
}

/** A repair as the readers here take it: its task's #id and status, what it is, how urgent, when it came, its facts. */
export type RepairSeen = { taskId: number; status: "open" | "dispatched" | "done"; issue: string; urgency: "emergency" | "routine"; createdAt: Date | null; propertyId: number | null };
const REPAIR_STATUS: Record<string, RepairSeen["status"]> = { pending: "open", in_progress: "dispatched", done: "done", escalated: "open" };

/** Every repair of the business with its facts, newest first, through the repair's store. Throws when unread. */
export async function repairsSeen(businessId: number): Promise<Array<{ r: RepairSeen; f: RepairFacts }>> {
  return (await repairTaskRows(businessId)).map(({ task, row }) => ({
    r: { taskId: task.id, status: REPAIR_STATUS[task.status] ?? "open", issue: row.issue, urgency: row.urgency === "emergency" ? "emergency" : "routine", createdAt: task.createdAt ?? null, propertyId: row.propertyId ?? null },
    f: repairFactsOf(row),
  }));
}

export type Linked = Map<number, { r: RepairSeen; f: RepairFacts }>;
/** The repairs a turn's items became, each as it is now. Throws when unread. */
export async function linkedRepairs(businessId: number, m: MoveIn): Promise<Linked> {
  const ids = new Set(m.items.map((i) => i.repairId).filter((x): x is number => typeof x === "number"));
  const out: Linked = new Map();
  if (!ids.size) return out;
  for (const x of await repairsSeen(businessId)) if (ids.has(x.r.taskId)) out.set(x.r.taskId, x);
  return out;
}
/** The open repairs linked to a turn, counted (for its next step). */
export const openRepairsCount = (m: MoveIn, linked: Linked) => m.items.filter((i) => i.repairId != null && linked.has(i.repairId) && linked.get(i.repairId)!.r.status !== "done").length;
export async function openRepairsOf(businessId: number, m: MoveIn): Promise<number> {
  return openRepairsCount(m, await linkedRepairs(businessId, m));
}

/** A repair's state in a few words, read from its own record now. Pure. */
export function repairState(r: RepairSeen, f: RepairFacts): string {
  return [
    r.status,
    f.vendorName ? `${f.vendorName} has it` : "",
    f.quote ? `quoted ${usd(f.quote.amount)}, ${f.quote.approved ? "approved" : "not approved"}` : "",
    f.cost?.amount ? `cost ${usd(f.cost.amount)}, ${f.cost.paid ? "paid" : "not paid"}` : "",
  ].filter(Boolean).join(", ");
}

/** The checklist with each linked repair's state beside its item; a closed repair shows its item as done. Pure. */
export function checklistWithRepairs(m: MoveIn, linked: Linked): string[] {
  return m.items.map((i) => {
    const rep = i.repairId != null ? linked.get(i.repairId) : undefined;
    const done = i.done || rep?.r.status === "done";
    const tail = i.repairId != null ? `: repair #${i.repairId}${rep ? `, ${repairState(rep.r, rep.f)}` : " (not found on the repair list)"}` : "";
    return `- ${done ? "done" : "to do"}: ${i.name}${i.note ? ` (${i.note})` : ""}${tail}`;
  });
}

/** What a tenant who is leaving still owes, as a sentence, or "". It is not taken from a deposit by itself. Pure. */
export function owedLine(t: Pick<Tenancy, "id" | "tenantName" | "balanceAmount" | "balanceAsOf"> | null): string {
  if (!t) return "";
  return t.balanceAmount && t.balanceAsOf ? `${t.tenantName} (tenant #${t.id}) owes ${usd(t.balanceAmount)} on their record (as of ${sayDay(t.balanceAsOf)}). It is not taken from the deposit by itself.` : "";
}

/** Tenants who have moved out of this business's buildings and still owe. Throws when unread (never $0 owed). */
export async function leftOwing(businessId: number): Promise<Array<{ propertyId: number; name: string; unit: string | null; amount: number; fell?: boolean }>> {
  const out: Array<{ propertyId: number; name: string; unit: string | null; amount: number; fell?: boolean }> = [];
  for (const t of await pastTenancies(businessId)) {
    const amount = t.balanceAmount;
    if (amount != null && amount > 0) out.push({ propertyId: t.propertyId, name: t.tenantName, unit: t.unit, amount, ...(t.fellThroughOn ? { fell: true } : {}) });
  }
  return out;
}

// ── Today: what to chase on move-ins and turns ───────────────────────────────────

type Gap = { key: string; priority: "overdue"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string; pressTool?: string } };

/** Move-ins and turns whose day has passed with items still open. Null when none. */
export async function lateMoveInsGap(businessId: number, today: string): Promise<Gap | null> {
  const late = (await moveIns(businessId)).filter((m) => !m.closed && !!m.moveInOn && m.moveInOn < today && leftOf(m).length > 0);
  if (!late.length) return null;
  const one = late.length === 1;
  const what = late.every((m) => !m.turn) ? `move-in${one ? " has" : "s have"} items open past the move-in day`
    : late.every((m) => m.turn) ? `unit turn${one ? " has" : "s have"} items open past the ready-by day`
    : "move-ins and unit turns have items open past their day";
  const names = late.map((m) => `${whoOfMove(m)} at ${m.propertyLabel} (${leftOf(m).length} left)`);
  return {
    key: "move-in-items-open", priority: "overdue", count: late.length, names, said: `${late.length} ${what}: ${names.join("; ")}.`,
    next: { tool: "query_records", say: forClaude(`change_record {"kind":"moveIn","targetId":${late[0].recordId},"op":"update","patch":{"done":["<item>"]}} marks each item as it is done.`), press: `What is left on ${nameOfMove(late[0])}?`, label: "What is left" },
  };
}

/** A move-out day passed with the keys not back; a deposit's return-by day passed with the accounting not sent. Pure. */
export function moveOutGapsFrom(turns: KeptMoveIn[], today: string): Gap[] {
  const open = turns.filter((m) => m.turn && !m.closed);
  const out: Gap[] = [];
  const keysLate = open.filter((m) => !!m.moveOutOn && m.moveOutOn < today && itemOf(m, KEYS_BACK) && !itemOf(m, KEYS_BACK)!.done);
  if (keysLate.length) {
    const names = keysLate.map((m) => `${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ m.tenant || "the tenant"}, ${placeOf(m)} (out ${sayDay(periodForm(m.moveOutOn!, m.moveOutOnPrecision))})`);
    out.push({
      key: "move-out-keys-not-back", priority: "overdue", count: keysLate.length, names,
      said: `${keysLate.length} move-out day${keysLate.length === 1 ? " has" : "s have"} passed with the keys not marked back: ${names.join("; ")}.`,
      next: { tool: "query_records", say: forClaude(`change_record {"kind":"moveIn","targetId":${keysLate[0].recordId},"op":"update","patch":{"done":["${itemOf(keysLate[0], KEYS_BACK)!.name}"]}} marks the keys back once he has them.`), press: `What is left on the turn of ${placeOf(keysLate[0])}?`, label: "What is left" },
    });
  }
  const acctLate = open.filter((m) => !!m.deposit?.returnBy && m.deposit.returnBy < today && !!itemOf(m, ACCOUNTING) && !itemOf(m, ACCOUNTING)!.done);
  if (acctLate.length) {
    const names = acctLate.map((m) => `${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ m.tenant || "the tenant"}, ${placeOf(m)} (due back by ${sayDay(m.deposit!.returnBy!)})`);
    out.push({
      key: "deposit-accounting-late", priority: "overdue", count: acctLate.length, names,
      said: `${acctLate.length} deposit accounting${acctLate.length === 1 ? " is" : "s are"} past the return-by day and not marked sent: ${names.join("; ")}.`,
      next: { tool: "query_records", say: forClaude(`change_record {"kind":"moveIn","targetId":${acctLate[0].recordId},"op":"update","patch":{"done":["${itemOf(acctLate[0], ACCOUNTING)!.name}"]}} marks the deposit accounting sent once it has gone.`), press: `What is left on the turn of ${placeOf(acctLate[0])}?`, label: "What is left" },
    });
  }
  return out;
}
export async function moveOutGaps(businessId: number, today: string): Promise<Gap[]> {
  return moveOutGapsFrom(await moveIns(businessId), today);
}

// ── The buildings he manages, counted ────────────────────────────────────────────

type Building = { id: number; address: string; city?: string | null; propertyType?: string | null; unitCount?: number | null; managed?: boolean | null; ownerContactId?: number | null; buildingSf?: number | null };
/** An owner statement's figures as the readers count them (`status`, `period`, `madeAt` for the lender packet's stricter read). */
type Statement = { address: string; propertyId: number; year: number; grossIncome: number; totalOut: number; netToOwner: number; status?: string; period?: string; madeAt?: number };

export type BuildingFacts = {
  building: Building;
  tenancies: Array<{ t: Tenancy; f: TenancyFacts }>;
  repairs: Array<{ r: RepairSeen; f: RepairFacts }>;
  moveIns: Array<MoveIn & { closed: boolean }>;
  statements: Statement[];
  /** Statements made for this building that wait on his yes: not counted, said as waiting. */
  statementsHeld?: number;
  /** Leases on file that have not started yet: not in place, not in the rent roll, named apart. */
  starting?: Array<{ name: string; unit: string | null; start: string | null; end?: string | null; rent: string | null }>;
  /** Tenants who have moved out and still owe: named until the balance is cleared on their record. */
  leftOwing?: Array<{ name: string; unit: string | null; amount: number; fell?: boolean }>;
  /** His open vacancies on the building, each with the prospects still in play on it. */
  vacancies?: Array<{ unit: string; prospects: Array<{ name: string; company?: string; stage: string }> }>;
};

export type BuildingSummary = {
  address: string; tenants: number; units: number | null; rentRoll: number; rentsStated: number; owed: number; behind: number;
  ending: number; repairsOpen: number; line: string;
  /** Units with a tenant in them (two tenants in one unit are one unit), never more than the building has. */
  occupied: number;
};

/** One building, counted from its rows: what is true of it today, as facts. `quoteWaits` is the repairs' own rule. Pure. */
export function summarise(x: BuildingFacts, today: string, nowMs: number, tz: string, quoteWaits: (f: RepairFacts) => boolean = () => false): BuildingSummary {
  const tenants = x.tenancies.length;
  const units = x.building.unitCount && x.building.unitCount > 0 ? x.building.unitCount : null;
  const named = new Set(x.tenancies.map(({ t }) => unitKey(t.unit)).filter(Boolean));
  const inUnits = named.size + x.tenancies.filter(({ t }) => !unitKey(t.unit)).length;
  const occupied = units ? Math.min(inUnits, units) : inUnits;
  // The rent roll is the typed monthly figures, the one place a rent lives (0084); a lease with none is named.
  const rents = x.tenancies.map(({ t }) => (t.rentMonthly != null ? Number(t.rentMonthly) : null)).filter((n): n is number => n != null);
  const unreadRents = x.tenancies.filter(({ t }) => t.rentMonthly == null).map(({ t }) => t.tenantName);
  const unreadEnds = x.tenancies.filter(({ t }) => !t.leaseEndOn).map(({ t }) => t.tenantName);
  const rentRoll = rents.reduce((s, n) => s + n, 0);
  const behindRows = x.tenancies.filter(({ f }) => f.balance?.amount != null && f.balance.amount > 0);
  const owed = behindRows.reduce((s, { f }) => s + f.balance!.amount, 0);
  const ends = x.tenancies.map(({ t, f }) => ({ t, f, end: t.leaseEndOn })).filter((e) => e.end && daysBetween(today, e.end) <= 180).sort((a, b) => a.end!.localeCompare(b.end!));
  const open = x.repairs.filter(({ r }) => r.status !== "done");
  const age = (r: RepairSeen) => (r.createdAt ? Math.floor((nowMs - new Date(r.createdAt).getTime()) / 86_400_000) : 0);
  const urgent = open.filter(({ r }) => r.urgency === "emergency").length;
  const old = open.filter(({ r }) => age(r) >= 7).length;
  const waiting = open.filter(({ f }) => quoteWaits(f)).length;
  // The year is the business's own.
  const year = Number(today.slice(0, 4));
  const yearOf = (iso: string) => Number(new Date(iso).toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 4));
  const cost = x.repairs.filter(({ f }) => f.cost?.amount && yearOf(f.cost.at) === year).reduce((s, { f }) => s + Number(f.cost!.amount), 0);
  const openMoves = x.moveIns.filter((m) => !m.closed);
  const movingIn = openMoves.filter((m) => !m.turn);
  const lateMoves = movingIn.filter((m) => m.moveInOn && m.moveInOn < today && m.items.some((i) => !i.done)).length;
  const of = (y: number) => x.statements.filter((s) => s.year === y);
  const sum = (rows: Statement[], k: "grossIncome" | "totalOut" | "netToOwner") => rows.reduce((s, r) => s + r[k], 0);
  const thisYear = of(year), lastYear = of(year - 1);
  const bits = [
    `${plural(tenants, "tenant")} in place${units ? `, ${occupied} of ${plural(units, "unit")} occupied (${Math.round((occupied / units) * 100)}%)` : ", unit count not on file so no occupancy"}`,
    tenants ? `rent roll ${usd(rentRoll)} a month from the ${rents.length} of ${tenants} leases with a monthly rent on file${unreadRents.length ? ` (no monthly rent on file: ${unreadRents.join("; ")})` : ""}` : "",
    x.starting?.length ? `${plural(x.starting.length, "lease")} not started yet, so not counted above (${x.starting.map((s) => `${s.name}${s.unit ? `, ${sayUnit(s.unit)}` : ""}${s.start ? `, starts ${leaseDaySaid(s.start)}` : ""}${s.end ? `, to ${leaseDaySaid(s.end)}` : ""}${s.rent ? `, rent ${s.rent}` : ""}`).join("; ")})` : "",
    unreadEnds.length ? `no lease end day on file, so not counted: ${unreadEnds.join("; ")}` : "",
    owed > 0 ? `${usd(owed)} owed by ${plural(behindRows.length, "tenant")} (${behindRows.map(({ t, f }) => `${t.tenantName} ${usd(f.balance!.amount)}${f.balance!.since ? `, ${daysBetween(f.balance!.since, today)} days` : ""}`).join("; ")})` : tenants ? "nobody on file as behind" : "",
    ends.length ? `${plural(ends.length, "lease")} ending within 180 days or already past its end (${ends.map((e) => `${e.t.tenantName} ${daysBetween(today, e.end!) < 0 ? `ended ${sayDayShort(e.end!)}, the tenant still on file` : `${sayDayShort(e.end!)}, ${daysBetween(today, e.end!)} days`}, ${endingStands(e.f, sayDayShort)}`).join("; ")})` : tenants ? "no lease ending within 180 days" : "",
    open.length ? `${plural(open.length, "repair")} open${urgent ? `, ${urgent} urgent` : ""}${old ? `, ${old} open a week or more` : ""}${waiting ? `, ${waiting} waiting for your yes on a quote` : ""}` : "no repair open",
    cost > 0 ? `repairs cost ${usd(cost)} in ${year}` : "",
    movingIn.length ? `${plural(movingIn.length, "move-in")} open${lateMoves ? `, ${lateMoves} past its day with items left` : ""}` : "",
    turningBit(openMoves),
    x.vacancies?.length
      ? `${plural(x.vacancies.length, "vacancy", "vacancies")} open (${x.vacancies.map((v) => `${v.unit ? sayUnit(v.unit) : "the building"}: ${v.prospects.length ? `${plural(v.prospects.length, "prospect")}, ${v.prospects.map((p) => `${p.name}${p.company && p.company !== p.name ? ` (${p.company})` : ""}, ${p.stage}`).join("; ")}` : "no prospect yet"}`).join("; ")})`
      : "",
    x.leftOwing?.some((o) => !o.fell) ? `moved out and still owing: ${x.leftOwing.filter((o) => !o.fell).map((o) => `${o.name}${o.unit ? ` (${o.unit})` : ""} ${usd(o.amount)}`).join("; ")}` : "",
    x.leftOwing?.some((o) => o.fell) ? `lease fell through, money still recorded as owed: ${x.leftOwing.filter((o) => o.fell).map((o) => `${o.name}${o.unit ? ` (${o.unit})` : ""} ${usd(o.amount)}`).join("; ")}` : "",
    // A year with no ready statement has no income figure: no statement is never an income of zero.
    thisYear.length || lastYear.length
      ? `from your owner statements: ${thisYear.length
        ? `${year} income ${usd(sum(thisYear, "grossIncome"))}, out ${usd(sum(thisYear, "totalOut"))}, net ${usd(sum(thisYear, "netToOwner"))} (${plural(thisYear.length, "statement")})`
        : `no ready statement for ${year}, so no ${year} income figure`}; ${lastYear.length
        ? `${year - 1} income ${usd(sum(lastYear, "grossIncome"))}, net ${usd(sum(lastYear, "netToOwner"))} (${plural(lastYear.length, "statement")})`
        : `no ready statement for ${year - 1}`}`
      : x.statementsHeld ? `${plural(x.statementsHeld, "owner statement")} waiting for your yes, so no income figure yet` : "no owner statement on file, so no income figure",
    (thisYear.length || lastYear.length) && x.statementsHeld ? `${plural(x.statementsHeld, "more statement")} waiting for your yes, not counted` : "",
  ].filter(Boolean);
  return {
    address: x.building.address, tenants, units, occupied, rentRoll, rentsStated: rents.length, owed, behind: behindRows.length, ending: ends.length, repairsOpen: open.length,
    line: `- ${x.building.address}${x.building.city ? `, ${x.building.city}` : ""}${x.building.propertyType ? ` (${kindOf(x.building.propertyType).label})` : ""}: ${bits.join("; ")}.`,
  };
}

/** The portfolio as Claude is handed it: the totals, then each building's facts. Pure. */
export function describePortfolio(all: BuildingFacts[], today: string, nowMs: number, tz: string, quoteWaits?: (f: RepairFacts) => boolean): string {
  if (!all.length) return "No building is on file as one you manage. Say which buildings you manage and the portfolio fills in from there.";
  const rows = all.map((x) => summarise(x, today, nowMs, tz, quoteWaits));
  const total = (k: "tenants" | "rentRoll" | "owed" | "behind" | "ending" | "repairsOpen" | "rentsStated" | "occupied") => rows.reduce((s, r) => s + r[k], 0);
  const units = rows.every((r) => r.units != null) ? rows.reduce((s, r) => s + (r.units ?? 0), 0) : null;
  return [
    `THE PORTFOLIO, ${plural(rows.length, "building")}, counted from the records today. Name which building needs him this week and why, from these facts; state no figure that is not here.`,
    `In all: ${plural(total("tenants"), "tenant")} in place${units ? `, ${total("occupied")} of ${plural(units, "unit")} occupied (${Math.round((total("occupied") / units) * 100)}%)` : ""}; rent roll ${usd(total("rentRoll"))} a month from the ${total("rentsStated")} of ${total("tenants")} leases with a monthly rent on file; ${usd(total("owed"))} owed by ${plural(total("behind"), "tenant")}; ${plural(total("ending"), "lease")} ending within 180 days or already past its end; ${plural(total("repairsOpen"), "repair")} open.`,
    "",
    ...rows.map((r) => r.line),
  ].join("\n");
}

/** The repairs' own rule for a quote still waiting on a yes (his or the building owner's), from the repair's own door. */
export async function quoteWaitsRule(): Promise<(f: RepairFacts) => boolean> {
  const { quoteWaits } = await import("../repairRules");
  return (f) => quoteWaits(f.quote, f.cost);
}

/** An owner statement as the figures that count read it: its own typed row's building, month and figures (deliverableStatements). */
type StatementRow = { status: unknown; createdAt: unknown; propertyId: number | null; address: string | null; periodLabel: string | null; grossIncome: number | null; totalOut: number | null; netToOwner: number | null };

/**
 * The statements whose figures count: READY, one per building and period (the newest), tied to a building by its id. A
 * statement still waiting on his yes, one made twice, or one tied to no building counts for nothing here. Pure.
 */
export function statementsToCount(rows: StatementRow[]): Statement[] {
  const newest = new Map<string, { at: number; s: Statement }>();
  for (const r of rows) {
    if (r.status !== "ready" || r.propertyId == null) continue;
    const f = r;
    const i = r;
    if (typeof f.grossIncome !== "number" || typeof f.totalOut !== "number" || typeof f.netToOwner !== "number") continue;
    const at = new Date(r.createdAt as never).getTime();
    // parse-only: the statement's own period label, our own format, for its year
    const y = /\b(20\d{2})\b/.exec(String(i.periodLabel ?? ""))?.[1];
    const s: Statement = {
      address: String(i.address ?? ""), propertyId: r.propertyId, year: y ? Number(y) : new Date(r.createdAt as never).getUTCFullYear(), grossIncome: f.grossIncome, totalOut: f.totalOut, netToOwner: f.netToOwner,
      status: "ready", period: String(i.periodLabel ?? "").trim(), madeAt: Number.isFinite(at) ? at : 0,
    };
    const key = statementKey(`#${r.propertyId}`, i.periodLabel) ?? `row:${newest.size}:${at}`;
    const had = newest.get(key);
    if (!had || (Number.isFinite(at) && at > had.at)) newest.set(key, { at: Number.isFinite(at) ? at : 0, s });
  }
  return Array.from(newest.values()).map((x) => x.s);
}

/** The owner statements on file: those that count, the buildings of those waiting on his yes, and how many are tied to none. */
export async function statementsOf(businessId: number): Promise<{ counted: Statement[]; waiting: number[]; untied: number }> {
  const db = await getDb();
  if (!db) throw new Error("the owner statements could not be read: no database");
  // Each statement's own values through its store (2.10 B, documents), beside its document's row.
  const docs = await db.select({ id: deliverables.id, status: deliverables.status, createdAt: deliverables.createdAt, propertyId: deliverables.propertyId })
    .from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.kind, "property_report")));
  const ofDoc = await (await import("./documentParts")).statementsBy(businessId, docs.map((d) => d.id));
  const rows = docs.map(({ id, ...d }) => { const s = ofDoc.get(id); return { ...d, address: s?.address ?? null, periodLabel: s?.periodLabel ?? null, grossIncome: s?.grossIncome ?? null, totalOut: s?.totalOut ?? null, netToOwner: s?.netToOwner ?? null }; });
  return {
    counted: statementsToCount(rows),
    waiting: rows.filter((r) => r.status === "needs_owner" && r.propertyId != null).map((r) => r.propertyId as number),
    untied: rows.filter((r) => (r.status === "ready" || r.status === "needs_owner") && r.propertyId == null).length,
  };
}

/** The statements tied to no building, said under the portfolio: "" when none. Pure. */
export const untiedLine = (n: number): string => n
  ? `\n${plural(n, "owner statement")} on file ${n === 1 ? "is" : "are"} not tied to a building, so ${n === 1 ? "it is" : "they are"} not counted for any building above.`
  : "";

/** What a reader says when the records could not be read: never a count of nothing. */
export const COULD_NOT_READ = "I could not read the records just now, so I have no figures to give. Nothing is wrong with them; ask again in a moment.";

/**
 * THE FILES NAMED AS A LEASE AND NOT YET READ INTO ANY TENANCY (Bug 402; was leaseTerms.ts unreadLeaseFilesNote's read): every
 * lease file of the business not removed, less those a tenancy's lease or amendments were read from, by #id. Throws when
 * unread: a failure is never "none waiting".
 */
export async function unreadLeaseFiles(businessId: number): Promise<Array<{ id: number; fileName: string }>> {
  // The lease files through the upload's contract (none taken off); the kind is a column the contract does not search.
  const files = (await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, {}, { where: [eq(businessDocuments.kind, "lease")] })).map((f) => ({ id: f.id, fileName: f.fileName }));
  if (!files.length) return [];
  const read = new Set<number>((await tenancyRows(businessId)).flatMap((r) => [r.leaseDocumentId, ...((((r.terms ?? null) as { amendments?: number[] } | null)?.amendments) ?? [])]).filter((n): n is number => typeof n === "number"));
  return files.filter((f) => !read.has(f.id));
}

/** Every building of the business, through the building's store, as the readers take it. Throws when unread. */
export async function buildingsOf(businessId: number): Promise<Building[]> {
  const found = await PROPERTY_STORE.find(businessId);
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.map((p) => ({
    id: p.id, address: String(p.facts.address ?? ""), city: (p.facts.city as string | null) ?? null, propertyType: (p.untyped.propertyType as string | undefined) ?? (p.facts.propertyType as string | null) ?? null,
    unitCount: (p.facts.unitCount as number | null) ?? null, managed: p.bookkeeping.managed === true, ownerContactId: (p.facts.ownerContactId as number | null) ?? null, buildingSf: (p.facts.buildingSf as number | null) ?? null,
  }));
}

/**
 * Each building he manages (marked so, and only those), with its rows: its tenants in place and their facts, its repairs,
 * its move-ins, its leases still to start, who moved out still owing, its open vacancies and its owner statements. One
 * gathering, for the portfolio, the owners, their page and the lender packet. Throws when unread.
 */
export async function buildingFacts(businessId: number): Promise<BuildingFacts[]> {
  const buildings = await buildingsOf(businessId);
  // One after another: the pool is small and a turn already holds part of it.
  const tenancies = await currentTenancies(businessId);
  const factsBy = await tenancyFacts(businessId, tenancies);
  const starting = await futureTenancies(businessId);
  const repairs = await repairsSeen(businessId);
  const moves = await moveIns(businessId);
  const statements = await statementsOf(businessId);
  const owing = await leftOwing(businessId);
  const open = (await readVacancies(businessId)).filter((l) => !l.closed);
  return buildings.filter((b) => b.managed === true).map((b) => ({
    building: b,
    tenancies: tenancies.filter((t) => t.propertyId === b.id).map((t) => ({ t, f: factsBy.get(t.id) ?? {} })),
    repairs: repairs.filter((x) => x.r.propertyId === b.id),
    moveIns: moves.filter((m) => m.propertyId === b.id),
    starting: starting.filter((t) => t.propertyId === b.id).map((t) => ({ name: t.tenantName, unit: t.unit, start: t.leaseStartOn, end: t.leaseEndOn, rent: tenancyRentShown(t) || null })),
    leftOwing: owing.filter((o) => o.propertyId === b.id).map(({ name, unit, amount, fell }) => ({ name, unit, amount, ...(fell ? { fell } : {}) })),
    vacancies: open.filter((l) => l.propertyId === b.id).map((l) => ({
      unit: l.unit, prospects: l.prospects.filter((p) => p.stage !== "signed" && p.stage !== "lost").map((p) => ({ name: p.name, ...(p.company ? { company: p.company } : {}), stage: p.stage })),
    })),
    statements: statements.counted.filter((s) => s.propertyId === b.id),
    statementsHeld: statements.waiting.filter((id) => id === b.id).length,
  }));
}
