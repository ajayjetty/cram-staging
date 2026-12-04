/**
 * EACH CONTACT'S HISTORY, AS DATED RECORDS, FOR LEAD SCORING (server/leadScoring.ts): its changes on the record of changes,
 * its tasks, its notes, the messages sent to its address or number, and when it was first put on a deal.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import { customers, dealParties, notes, recordChanges, sentMessages, tasks } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { withOutcome, type LeadHistory } from "../../leadScoring";

export async function leadHistories(businessId: number, now = new Date(), windowDays = 60): Promise<LeadHistory[]> {
  const db = await getDb();
  if (!db) throw new Error("The database is not available just now.");
  const people = await db.select().from(customers).where(and(eq(customers.businessId, businessId), isNull(customers.deletedAt), isNull(customers.mergedIntoId)));
  if (!people.length) return [];
  const ids = people.map((p) => p.id);
  const [changes, todo, kept, sent, parties] = await Promise.all([
    db.select({ recordId: recordChanges.recordId, at: recordChanges.createdAt, after: recordChanges.after }).from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, "customer"), inArray(recordChanges.recordId, ids))),
    db.select({ contactId: tasks.contactId, at: tasks.createdAt }).from(tasks).where(and(eq(tasks.businessId, businessId), inArray(tasks.contactId, ids))),
    db.select({ id: notes.subjectId, at: notes.createdAt }).from(notes).where(and(eq(notes.businessId, businessId), eq(notes.subjectType, "contact"), inArray(notes.subjectId, ids))),
    db.select({ to: sentMessages.recipient, at: sentMessages.createdAt }).from(sentMessages).where(and(eq(sentMessages.businessId, businessId), eq(sentMessages.status, "sent"))),
    db.select({ contactId: dealParties.contactId, at: dealParties.createdAt }).from(dealParties).where(and(eq(dealParties.businessId, businessId), inArray(dealParties.contactId, ids))),
  ]);
  const firstDeal = new Map<number, Date>();
  for (const p of parties) { const was = firstDeal.get(p.contactId); if (!was || p.at < was) firstDeal.set(p.contactId, p.at); }
  // exact-value: a send's recipient against the contact's own address or number as stored
  const sentTo = (c: typeof people[number]) => sent.filter((s) => !!s.to && (s.to === c.email || s.to === c.phone)).map((s) => s.at);
  return withOutcome(people.map((c) => ({
    id: c.id, title: c.name, openedAt: c.createdAt, kind: c.kind, source: c.source, firstDealAt: firstDeal.get(c.id) ?? null,
    edits: changes.filter((x) => x.recordId === c.id).map((x) => ({ at: x.at, fields: Object.keys((x.after ?? {}) as Record<string, unknown>) })),
    tasks: todo.filter((x) => x.contactId === c.id).map((x) => x.at),
    notes: kept.filter((x) => x.id === c.id).map((x) => x.at),
    sends: sentTo(c),
  })), now, windowDays);
}
