/**
 * THE TASK AND REMINDER IDENTITY RULE, THE ONE FUNCTION (RC1, the owner 10-23): a task or a reminder is its owner (who it is assigned
 * to; none is his own), its subject record (the deal, contact, tenancy, building, client search, or what it waits on, each by #id) and
 * its due time (the moment, or the day with no time). ONLY AN EXACT REPEAT IS A DUPLICATE: the same owner, the same records, the same
 * due time to the minute, the same kind (a reminder or a task), and the same words of what it is (its title, its case and spacing
 * aside, compared whole; no word of it is read for its meaning). Anything that differs is another task. Asked by the path that files
 * his own tasks and reminders (taskOps.ts add); a kept record's task (a lead's, a closing's) is its record's, by that record's rule.
 */
import { namedExactly } from "./resolver";
import { and, eq, isNull, sql } from "drizzle-orm";
import { tasks } from "../drizzle/schema";
import { getDb } from "./db";

/** What a task is told apart by. */
export type TaskKey = {
  title: string; reminder: boolean; assignedTo?: number | null;
  dealId?: number | null; contactId?: number | null; tenancyId?: number | null; propertyId?: number | null; searchId?: number | null;
  waitsOnKind?: string | null; waitsOnId?: number | null;
  dueAt?: Date | string | null; dueDay?: string | null;
};

const minuteOf = (v: Date | string | null | undefined): number | null => (v == null ? null : Math.floor(new Date(v).getTime() / 60000));
const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

/** Whether two tasks are one by the rule: an exact repeat. Pure. */
export function sameTask(a: TaskKey, b: TaskKey): boolean {
  // The title whole and exactly as stored (resolver.ts namedExactly, item 2.8): no case or spacing is read.
  return namedExactly([a], (t) => t.title, String(b.title ?? "")).length > 0 && a.reminder === b.reminder && same(a.assignedTo, b.assignedTo)
    && same(a.dealId, b.dealId) && same(a.contactId, b.contactId) && same(a.tenancyId, b.tenancyId) && same(a.propertyId, b.propertyId)
    && same(a.searchId, b.searchId) && same(a.waitsOnKind, b.waitsOnKind) && same(a.waitsOnId, b.waitsOnId)
    && same(a.dueDay, b.dueDay) && minuteOf(a.dueAt) === minuteOf(b.dueAt);
}

/**
 * HIS OPEN TASK THAT THE ONE GIVEN REPEATS EXACTLY, by the rule: read by its title (the open tasks of that title only, never the
 * account's whole list), then compared on every part. None when none is. A read that fails throws.
 */
export async function openRepeatOf(businessId: number, key: TaskKey): Promise<{ id: number; title: string } | null> {
  const db = await getDb();
  if (!db) throw new Error("the tasks could not be read");
  const rows = await db.select({
    id: tasks.id, title: tasks.title, reminder: tasks.reminder, assignedTo: tasks.assignedTo, dealId: tasks.dealId, contactId: tasks.contactId,
    tenancyId: tasks.tenancyId, propertyId: tasks.propertyId, searchId: tasks.searchId, waitsOnKind: tasks.waitsOnKind, waitsOnId: tasks.waitsOnId,
    dueAt: tasks.dueAt, dueDay: tasks.dueDay,
  }).from(tasks).where(and(eq(tasks.businessId, businessId), isNull(tasks.removedAt), isNull(tasks.mergedIntoId), isNull(tasks.recordKind),
    sql`${tasks.status}::text <> 'done'`, eq(tasks.title, String(key.title ?? ""))));
  const hit = rows.find((r) => sameTask(r as TaskKey, key));
  return hit ? { id: hit.id, title: hit.title } : null;
}
