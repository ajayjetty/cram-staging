/**
 * What happened in the brokerage book since a moment: deals opened, deals closed or lost,
 * rounds logged on either side, and the buildings' side (Flow 3, row 8: "what changed this
 * week" left out the new tenant, the emergency repair, the late rent and the lead's steps):
 * tenants added, repairs logged, rent owed and promises recorded, and each lead's steps. The
 * trade's half of "what did I get done this week" (server/whatsChanged.ts reads the horizontal
 * half). Every figure is counted from the rows read here; nothing is composed.
 */
import { stageLabel } from "../../../shared/dealStage";
import { isWonStage } from "../../../shared/dealStage";
import { and, eq, gte, lte, ne } from "drizzle-orm";
import { dealTerms } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { listDeals, listProperties } from "./deals";
import { zoneOf } from "./zone";
import { sayUnit } from "./units";

/** Every name, each once with how many times it came up. */
function named(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  const once = Array.from(counts.entries()).map(([n, c]) => (c > 1 ? `${n} (${c})` : n));
  return once.join(", ");
}

export async function realEstateRecent(businessId: number, sinceMs: number, untilMs = Number.POSITIVE_INFINITY): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const all = await listDeals(businessId);
  const titleOf = new Map(all.map((d) => [d.id, d.title] as const));
  const ms = (v: unknown) => (v ? new Date(v as string | Date).getTime() : 0);

  // In the window: from its start, and to its end when it is a past period (the test lane's H2 23, 10-13).
  const inside = (t: number) => t >= sinceMs && t <= untilMs;
  const opened = all.filter((d) => inside(ms(d.openedAt))).map((d) => d.title);
  const closed = all.filter((d) => isWonStage(d.stage) && inside(ms(d.closedAt))).map((d) => d.title);
  const lost = all.filter((d) => d.stage === "lost" && inside(ms(d.closedAt))).map((d) => d.title);

  const rounds = await db.select({ dealId: dealTerms.dealId, authoredBy: dealTerms.authoredBy, status: dealTerms.status, note: dealTerms.note })
    .from(dealTerms)
    .where(and(eq(dealTerms.businessId, businessId), ne(dealTerms.status, "withdrawn"), gte(dealTerms.createdAt, new Date(sinceMs)), ...(Number.isFinite(untilMs) ? [lte(dealTerms.createdAt, new Date(untilMs))] : [])));
  // THE LISTING'S ASKING IS NO ROUND OF EITHER SIDE (L40, the engineer's Flow 6 check: a listing's asking kept as a round read
  // "a counter came in from the other side"): known by its own mark, the one the open wrote on it (dealTerms isAskingRow, and the
  // market listing's asking an open wrote on a tenant or buyer rep deal before #110).
  const { isAskingRow } = await import("./dealTerms");
  const live = rounds.filter((r) => titleOf.has(r.dealId) && !isAskingRow(r) && !isMarketAskingRow(r));
  const ours = live.filter((r) => r.authoredBy !== "them");
  const theirs = live.filter((r) => r.authoredBy === "them");
  const dealsIn = (rs: typeof live) => Array.from(new Set(rs.map((r) => titleOf.get(r.dealId)!)));
  // Terms agreed in the window (the owner's #3724: his week said nothing of what was agreed), and each stage a deal moved to.
  const agreed = live.filter((r) => r.status === "accepted");
  // EACH DEAL'S ONE STAGE NOW, FOR THOSE THAT MOVED IN THE WINDOW (L29): by the one label map, never a step of its working list.
  const stageMoves = all.flatMap((d) => {
    const hist = ((d as { stageTrack?: { history?: Array<{ at?: string; stage?: string }> } | null }).stageTrack?.history ?? []);
    return hist.some((h) => h.at && inside(ms(h.at))) ? [`${d.title} at ${stageLabel(d.kind, d.stage).toLowerCase()}`] : [];
  });

  const lines: string[] = [];
  if (closed.length) lines.push(`Closed ${closed.length === 1 ? "1 deal" : `${closed.length} deals`}: ${named(closed)}.`);
  if (opened.length) lines.push(`Opened ${opened.length === 1 ? "1 deal" : `${opened.length} deals`}: ${named(opened)}.`);
  if (ours.length) lines.push(`Logged ${ours.length === 1 ? "1 round" : `${ours.length} rounds`} of your terms, on ${named(dealsIn(ours))}.`);
  if (theirs.length) lines.push(`${theirs.length === 1 ? "1 round of terms" : `${theirs.length} rounds of terms`} came in from the other side (an offer or a counter), on ${named(dealsIn(theirs))}.`);
  if (agreed.length) lines.push(`Agreed terms on ${named(dealsIn(agreed))}.`);
  if (stageMoves.length) lines.push(`Moved ${stageMoves.length === 1 ? "1 deal's stage" : `${stageMoves.length} deals' stages`}: ${named(stageMoves)}.`);
  if (lost.length) lines.push(`Lost ${lost.length === 1 ? "1 deal" : `${lost.length} deals`}: ${named(lost)}.`);
  // THE CLOSINGS IN PLAY (L40: the week said "no closing steps are open" beside a 7-step closing on file): each closing not ended,
  // with its steps done of all and the next one to do, counted in SQL from its steps (dropped steps left out).
  lines.push(...(await closingsOpen(businessId).catch((e: unknown) => {
    console.warn(`[recent] closings read failed for business ${businessId}: ${e instanceof Error ? e.message : "unknown"}`);
    return ["The closings could not be read just now, so they are not in this."];
  })));
  lines.push(...(await buildingsRecent(businessId, sinceMs, untilMs).catch((e: unknown) => {
    // Said, not swallowed: an empty half reads as a quiet week.
    console.warn(`[recent] buildings read failed for business ${businessId}: ${e instanceof Error ? e.message : "unknown"}`);
    return ["The tenants, repairs, rent and leads could not be read just now, so they are not in this."];
  })));
  return lines;
}

/** A round an open wrote with a listing on the market's asking (before #110), by its own note's mark. Pure. */
// parse-only: our own note's mark on a stored row
const isMarketAskingRow = (r: { note?: string | null }): boolean => String(r.note ?? "").startsWith("The listing's asking, from ");

/** Each closing not ended, with its steps done of all and the next one, from its rows; [] when none is open. */
async function closingsOpen(businessId: number): Promise<string[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { closingRecords, closingSteps } = await import("../../../drizzle/schema");
  const { isNull, sql } = await import("drizzle-orm");
  const rows = await db.select({
    title: closingRecords.dealTitle,
    steps: sql<number>`count(${closingSteps.id})::int`,
    done: sql<number>`(count(${closingSteps.id}) filter (where ${closingSteps.done}))::int`,
    next: sql<string | null>`(array_agg(${closingSteps.name} order by ${closingSteps.position}) filter (where not ${closingSteps.done}))[1]`,
  }).from(closingRecords)
    .leftJoin(closingSteps, and(eq(closingSteps.closingId, closingRecords.id), eq(closingSteps.businessId, closingRecords.businessId), isNull(closingSteps.removedAt)))
    .where(and(eq(closingRecords.businessId, businessId), isNull(closingRecords.endedOn)))
    .groupBy(closingRecords.id, closingRecords.dealTitle);
  if (!rows.length) return [];
  return [`Closings in play: ${rows.map((r) => `${r.title}, ${r.done} of ${r.steps} steps done${r.next ? `, next: ${r.next}` : ""}`).join("; ")}.`];
}

import { moneySaid as usd } from "../../entities/display";
import { asPeriod, periodSaid } from "../../entities/datePrecision";
const sayDay = (iso: string) => { const p = asPeriod(String(iso ?? "").trim()); return p && p.precision !== "day" ? periodSaid(p.day, p.precision) : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }); };

/** The rows each line of the buildings' side is counted from. */
export type BuildingsRows = {
  /** `balance` and `promises`: their typed facts (tenancyFacts.ts). */
  tenancies: Array<{ tenantName: string; unit: string | null; propertyId: number; balance?: { amount: number; asOf: string }; promises?: Array<{ amount: number; by: string; saidOn: string; heldTaskId?: number }>; createdAtMs: number }>;
  repairs: Array<{ issue: string; propertyLabel: string; urgency: "emergency" | "routine" | null; createdAtMs: number | null }>;
  leads: Array<{ name: string; steps: Array<{ step: string; on: string }>; notes: Array<{ on: string }> }>;
  buildings: Array<{ id: number; address: string }>;
};

/**
 * The buildings' side since a moment, from the rows. A day kept on a record (a balance's as-of
 * day, a promise's day said, a lead's step) is a day in the business's zone, set against
 * `sinceDay`, the window's first day there. Pure.
 */
export function buildingsLines(rows: BuildingsRows, sinceMs: number, sinceDay: string, untilMs = Number.POSITIVE_INFINITY, untilDay = "9999-12-31"): string[] {
  const inMs = (t: number) => t >= sinceMs && t <= untilMs;
  const inDay = (d: string) => d >= sinceDay && d <= untilDay;
  const where = (t: { unit: string | null; propertyId: number }) =>
    `${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ rows.buildings.find((b) => b.id === t.propertyId)?.address ?? "a building"}${t.unit ? `, ${sayUnit(t.unit)}` : ""}`;
  const lines: string[] = [];

  const added = rows.tenancies.filter((t) => inMs(t.createdAtMs));
  if (added.length) lines.push(`Added ${added.length === 1 ? "1 tenant" : `${added.length} tenants`}: ${named(added.map((t) => `${t.tenantName} at ${where(t)}`))}.`);

  const logged = rows.repairs.filter((r) => r.createdAtMs != null && inMs(r.createdAtMs));
  if (logged.length) {
    const urgent = logged.filter((r) => r.urgency === "emergency").length;
    lines.push(`Logged ${logged.length === 1 ? "1 repair" : `${logged.length} repairs`}${urgent ? ` (${urgent === logged.length ? (urgent === 1 ? "an emergency" : "all emergencies") : `${urgent} of them ${urgent === 1 ? "an emergency" : "emergencies"}`})` : ""}: ${named(logged.map((r) => `${r.issue} at ${r.propertyLabel}`))}.`);
  }

  const owed: string[] = [];
  const promised: string[] = [];
  for (const t of rows.tenancies) {
    const f = t;
    if (f.balance && f.balance.amount > 0 && inDay(f.balance.asOf)) owed.push(`${t.tenantName} at ${where(t)}, ${usd(f.balance.amount)}`);
    // A held plan's instalments are not a promise made until it is sent.
    for (const p of f.promises ?? []) if (p.heldTaskId == null && inDay(p.saidOn)) promised.push(`${t.tenantName} ${usd(p.amount)} by ${sayDay(p.by)}`);
  }
  if (owed.length) lines.push(`Recorded rent owed for ${owed.length === 1 ? "1 tenant" : `${owed.length} tenants`}: ${named(owed)}.`);
  if (promised.length) lines.push(`Recorded ${promised.length === 1 ? "1 promise to pay" : `${promised.length} promises to pay`}: ${named(promised)}.`);

  // A lead's steps past its opening: the opening is a deal opened, said above.
  const STEP: Record<string, string> = { first_call: "first call", meeting: "meeting", proposal: "proposal", signed: "signed", lost: "lost" };
  const moved = rows.leads
    .map((l) => ({ name: l.name, steps: l.steps.filter((s) => s.step !== "new" && inDay(s.on)).map((s) => STEP[s.step] ?? s.step), notes: l.notes.filter((n) => inDay(n.on)).length }))
    .filter((l) => l.steps.length || l.notes);
  if (moved.length) {
    lines.push(`Moved ${moved.length === 1 ? "1 lead" : `${moved.length} leads`}: ${moved.map((l) => `${l.name} (${[...l.steps, ...(l.notes ? [`${l.notes} note${l.notes === 1 ? "" : "s"}`] : [])].join(", ")})`).join("; ")}.`);
  }
  return lines;
}


async function buildingsRecent(businessId: number, sinceMs: number, untilMs = Number.POSITIVE_INFINITY): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const tz = await zoneOf(businessId);
  const sinceDay = new Date(sinceMs).toLocaleDateString("en-CA", { timeZone: tz });
  const untilDay = Number.isFinite(untilMs) ? new Date(untilMs).toLocaleDateString("en-CA", { timeZone: tz }) : "9999-12-31";
  const rows = await (await import("./tenancyStore")).tenancyRows(businessId);
  const facts = await (await import("./tenancyFacts")).tenancyFacts(businessId, rows as never);
  const { listRepairRequests } = await import("./tenantOps");
  const { leadsOf, leadName } = await import("./leadRules");
  const repairs = await listRepairRequests(businessId);
  const leads = await leadsOf(businessId);
  const buildings = (await listProperties(businessId)) as Array<{ id: number; address: string }>;
  return buildingsLines({
    tenancies: rows.map((t) => ({ tenantName: t.tenantName, unit: t.unit, propertyId: t.propertyId, balance: facts.get(t.id)?.balance, promises: facts.get(t.id)?.promises, createdAtMs: new Date(t.createdAt as unknown as string).getTime() || 0 })),
    repairs: repairs.map((r) => ({ issue: r.issue, propertyLabel: r.propertyLabel, urgency: r.urgency, createdAtMs: r.createdAt ? new Date(r.createdAt).getTime() : null })),
    leads: leads.map((l) => ({ name: leadName(l), steps: l.steps, notes: l.notes })),
    buildings,
  }, sinceMs, sinceDay, untilMs, untilDay);
}
