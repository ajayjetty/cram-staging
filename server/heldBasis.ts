/**
 * EVERY HELD ITEM RE-CHECKS WHAT IT WAS DRAFTED FROM (the owner, 10-24: "extend the same check to every held item: emails, LOIs, tour
 * confirmations, anything sent to a contact whose email changed"). Shared code: it names no trade.
 *
 * What a held step depends on is read from its own saved arguments, by their typed ids: the contact it goes to (contactId, toContactId,
 * a follow-up's customerId, a draft's recipients by their contact ids), the appointment it is about (appointmentId). Whether one of
 * them changed since it was held is read from the record of changes (every store write keeps its line with before and after), the
 * facts that matter for each: a contact's email, number, removal or no-email word; an appointment's time or status. His trade adds its
 * own (a brokerage: a letter's terms changed since it was filled, heldStepStands). No word is read for its meaning.
 *
 * Stale: the item is withdrawn (heldSteps.ts withdrawIfStale marks it), and the reason says what changed and how to redo it.
 */
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { recordChanges } from "../drizzle/schema";
import { getDb } from "./db";

/** The facts of a record whose change makes an item drafted from it stale, by its change kind (the store's own fact names). */
const MATTERS: Record<string, string[]> = {
  customer: ["email", "phone", "removedAt", "optInEmail", "optInSms"],
  appointment_facts: ["startsAt", "status"],
};

const ids = (...vs: unknown[]): number[] => Array.from(new Set(vs.flat().map((v) => Number(String(v ?? "").replace(/^#/, ""))).filter((n) => Number.isInteger(n) && n > 0))); // parse-only: our own #id form

/** The records a held step was drafted from, by change kind and #id, read from its saved arguments (and a task's payload). */
export async function dependsOn(businessId: number, step: { tool: string; args: Record<string, unknown> } | null, payload: Record<string, unknown> | null): Promise<Array<{ kind: string; id: number }>> {
  const a = step?.args ?? {};
  const contacts = ids(a.contactId, a.toContactId, payload?.customerId);
  // A draft's recipients, by their contact ids (an email or outreach held as act send).
  if (step?.tool === "act" && a.draft_id != null) {
    const { recipientContactIds } = await import("./drafts");
    contacts.push(...ids(await recipientContactIds(businessId, Number(a.draft_id))));
  }
  return [...Array.from(new Set(contacts)).map((id) => ({ kind: "customer", id })), ...ids(a.appointmentId).map((id) => ({ kind: "appointment_facts", id }))];
}

const when = (v: unknown) => { const d = new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };

/** Why a change makes the item stale, in his words, with how to redo it. */
function reasonOf(kind: string, field: string, name: string, after: unknown): string {
  if (kind === "customer") {
    if (field === "email") return after ? `Not sent: ${name}'s email changed to ${after} since this was drafted. Say send it to ${after} to redo it.` : `Not sent: ${name}'s email was taken off since this was drafted.`;
    if (field === "phone") return after ? `Not sent: ${name}'s number changed to ${after} since this was drafted. Say send it to the new number to redo it.` : `Not sent: ${name}'s number was taken off since this was drafted.`;
    if (field === "removedAt") return `Not sent: ${name} was taken off your list since this was drafted.`;
    return `Not sent: ${name} asked for no more messages since this was drafted.`;
  }
  if (kind === "appointment_facts" && field === "startsAt") return `Not sent: the time of ${name}'s appointment changed to ${when(after)} since this was drafted. Say confirm the new time to redo it.`;
  return `Not sent: ${name}'s appointment changed since this was drafted (${field === "status" ? `now ${after}` : field}).`;
}

/** The first change that matters to any of these records written after `since`: why the item is stale, or null. */
export async function changedSince(businessId: number, deps: Array<{ kind: string; id: number }>, since: Date): Promise<string | null> {
  if (!deps.length) return null;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  for (const kind of Array.from(new Set(deps.map((d) => d.kind)))) {
    const recs = deps.filter((d) => d.kind === kind).map((d) => d.id);
    const rows = await db.select({ patch: recordChanges.patch, before: recordChanges.before, after: recordChanges.after, at: recordChanges.createdAt }).from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, kind), inArray(recordChanges.recordId, recs), gt(recordChanges.createdAt, since), eq(recordChanges.status, "applied")))
      .orderBy(recordChanges.id);
    for (const r of rows) {
      const patch = (r.patch ?? {}) as Record<string, unknown>;
      const field = (MATTERS[kind] ?? []).find((f) => Object.prototype.hasOwnProperty.call(patch, f));
      if (!field) continue;
      const before = (r.before ?? {}) as Record<string, unknown>, after = (r.after ?? {}) as Record<string, unknown>;
      if (JSON.stringify(before[field] ?? null) === JSON.stringify(patch[field] ?? null)) continue;
      const name = String(after.name ?? before.name ?? after.customerName ?? before.customerName ?? "this person");
      return reasonOf(kind, field, name, patch[field]);
    }
  }
  return null;
}
export const STALE_MATTERS = MATTERS;
void sql;
