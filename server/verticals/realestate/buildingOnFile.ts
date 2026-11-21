/**
 * WHAT IS ON FILE FOR A BUILDING HE MANAGES, FOR ITS PANEL (the pictures of 10-10: the panel showed each tenant and
 * the rent, and nothing of the $3,800 one of them owed, the open emergency repair, the notice written to a tenant,
 * the tenant moving out, or who owns the building, all of which were on file).
 *
 * Read from the stored records only, as they stand: a tenant's own typed facts (tenancyBook.ts: what is owed, what
 * was promised, what they were told, their notice to leave), the repairs logged against the building, and the
 * owner on the building's own record. A thing not on file is not in the answer: nothing is worked out, nothing
 * is guessed. Nothing is written.
 *
 * A READ THAT FAILS IS NEVER ANSWERED AS "NOTHING ON FILE" (the test lane and the desk, 10-10: a failed read of the
 * tasks or of the unit turns was swallowed here, so the panel would have shown no repair, no notice days and a
 * message that has gone as still waiting for his yes, with nothing saying a read failed). Each part that could not
 * be read is handed back as not read (`null`), and the panel says so in that part's place. This feeds a screen; no tool's answer and nothing Claude is told reads it.
 */
import { daySaid, moneySaid } from "../../entities/display";
import { customers } from "../../../drizzle/schema";
import { getTasksByBusiness } from "../../db";
import { rowOf } from "../../entities/store";
import { heldRowsOf } from "./heldSendStore";
import { promiseState } from "./entities/tenancyShared";
import type { TenancyFacts } from "./tenancyFacts";
import { tenancyFacts } from "./tenancyFacts";
import type { Tenancy } from "./tenancyStore";
import { listRepairRequests, type RepairRecord } from "./tenantOps";
import { moveIns } from "./entities/tenancyReads";

/** A unit turn's own days, by the turn's id: where a notice to leave keeps its dates (entities/moveIn.ts). */
export type TurnDays = ReadonlyMap<number, { noticeOn?: string; moveOutOn?: string }>;

export type TenantOnFile = {
  tenancyId: number;
  /** What they are behind, and the day that figure is as of. */
  owes?: { amount: number; asOf: string; /** Said by the money and date types' formatters (display.ts): "$1,200 as of Oct 13, 2026". */ said: string };
  /** A promise to pay that is still open today: made, not kept or broken, its day not yet past. `null`: there is one whose message could not be read as sent or not. */
  promised?: { amount: number; by: string; /** "$600 by Oct 20, 2026", by the types' formatters. */ said: string } | null;
  /** The last reminder, notice or plan written to them: the day, and whether it has gone or still waits for his yes (`sent: null`: that could not be read). */
  told?: { kind: "reminder" | "notice" | "plan"; on: string; sent: boolean | null };
  /** They have given notice: the day it came and the day they are out, each only where it is recorded (on the tenant, else on the unit turn opened for it). `daysNotRead`: the turn that keeps the days could not be read. */
  leaving?: { noticeOn?: string; moveOutOn?: string; daysNotRead?: true };
};

export type RepairOnFile = { taskId: number; issue: string; unit: string | null; emergency: boolean; state: "open" | "with a vendor" | "vendor message waiting for your yes" };

/** `repairs: null` and `ownerNotRead`: that part could not be read just now; never the same as none on file. */
export type BuildingOnFile = { owner: string | null; ownerNotRead?: true; tenants: TenantOnFile[]; repairs: RepairOnFile[] | null };

/** One tenant's line of facts for the panel, from their stored facts alone. Empty when nothing of these is on file. Pure. */
/**
 * `sentHeld`: the held messages that have gone, or `null` when that could not be read. `turns`: the unit turns' days,
 * or `null` when they could not be read. With either not read, what depends on it is handed back as not read.
 */
export function tenantOnFile(tenancyId: number, f: TenancyFacts, today: string, sentHeld: ReadonlySet<number> | null = new Set(), turns: TurnDays | null = new Map()): TenantOnFile {
  const out: TenantOnFile = { tenancyId };
  if (f.balance && f.balance.amount > 0) out.owes = { amount: f.balance.amount, asOf: f.balance.asOf, said: `${moneySaid(f.balance.amount)} as of ${daySaid(f.balance.asOf)}` };
  // A promise that is an instalment of a plan not yet sent is no promise of theirs (tenancyBook.ts): left out.
  // Whether a plan's message has gone is on its own record: with that not read, the promise is not said either way.
  const live = (f.promises ?? []).filter((p) => p.kept === undefined && promiseState(p, today) === "open").sort((a, b) => a.by.localeCompare(b.by));
  const open = live.find((p) => p.heldTaskId == null || sentHeld?.has(p.heldTaskId));
  if (open) out.promised = { amount: open.amount, by: open.by, said: `${moneySaid(open.amount)} by ${daySaid(open.by)}` };
  else if (!sentHeld && live.some((p) => p.heldTaskId != null)) out.promised = null;
  const last = (f.told ?? [])[(f.told ?? []).length - 1];
  // rule4-ok: a told entry with no held message went out at once, so sent is its own recorded fact
  if (last) out.told = { kind: last.kind, on: String(last.at).slice(0, 10), sent: last.heldTaskId == null ? true : sentHeld ? sentHeld.has(last.heldTaskId) : null };
  if (f.moveOut) {
    // The notice is on the tenant; its days are there too, or on the unit turn opened for it. A day on neither is not said.
    const turn = f.moveOut.turnTaskId != null ? turns?.get(f.moveOut.turnTaskId) : undefined;
    const noticeOn = f.moveOut.noticeOn ?? turn?.noticeOn;
    const moveOutOn = f.moveOut.moveOutOn ?? turn?.moveOutOn;
    const daysNotRead = !turns && f.moveOut.turnTaskId != null && (!noticeOn || !moveOutOn);
    out.leaving = { ...(noticeOn ? { noticeOn } : {}), ...(moveOutOn ? { moveOutOn } : {}), ...(daysNotRead ? { daysNotRead: true as const } : {}) };
  }
  return out;
}

/** The repairs still open on one building, an emergency first. A repair that is done is not listed. Pure. */
export function repairsOnFile(all: RepairRecord[], propertyId: number): RepairOnFile[] {
  return all.filter((r) => r.propertyId === propertyId && r.status !== "done")
    .map((r) => ({ taskId: r.taskId, issue: r.issue, unit: r.unit, emergency: r.urgency === "emergency", state: r.heldDispatch ? "vendor message waiting for your yes" as const : r.status === "dispatched" ? "with a vendor" as const : "open" as const }))
    .sort((a, b) => Number(b.emergency) - Number(a.emergency) || a.taskId - b.taskId);
}

export async function buildingOnFile(
  businessId: number,
  property: { id: number; ownerContactId?: number | null },
  tenants: Tenancy[],
  today: string,
): Promise<BuildingOnFile> {
  const warn = (what: string) => (e: unknown) => { console.warn(`[building on file] biz=${businessId} building=${property.id}: ${what} could not be read: ${(e as Error)?.message ?? String(e)}`); return null; };
  // A message held for his yes has gone only when its own row says so (heldSendStore.ts): until then the tenant has
  // been told nothing. Not read: what went is not known, and said as not read.
  const sentRows = await heldRowsOf(businessId, { status: ["sent"] }).catch(warn("the messages sent"));
  const sent = sentRows ? new Set<number>(sentRows.map((r) => r.taskId)) : null;
  const repairs = await listRepairRequests(businessId).catch(warn("the repairs"));
  const turnRows = await moveIns(businessId).catch(warn("the unit turns"));
  const turns: Map<number, { noticeOn?: string; moveOutOn?: string }> | null = turnRows
    ? new Map(turnRows.map((m) => [m.taskId, { ...(m.noticeOn ? { noticeOn: m.noticeOn } : {}), ...(m.moveOutOn ? { moveOutOn: m.moveOutOn } : {}) }]))
    : null;
  let owner: string | null = null;
  let ownerNotRead = false;
  if (property.ownerContactId) {
    try {
      // The owner through the contact's contract (the chat's read).
      const { CONTACT } = await import("../../entities/horizontal/contact");
      const row = await rowOf<typeof customers.$inferSelect>(CONTACT, businessId, property.ownerContactId);
      owner = row?.name?.trim() || null;
    } catch (e) { warn("the owner")(e); ownerNotRead = true; }
  }
  // A tenant's facts not read: the panel is not drawn on none (the read throws to the caller).
  const facts = await tenancyFacts(businessId, tenants);
  return {
    owner, ...(ownerNotRead ? { ownerNotRead: true as const } : {}),
    tenants: tenants.map((t) => tenantOnFile(t.id, facts.get(t.id) ?? {}, today, sent, turns)).filter((t) => t.owes || t.promised !== undefined || t.told || t.leaving),
    repairs: repairs ? repairsOnFile(repairs, property.id) : null,
  };
}
