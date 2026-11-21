/**
 * HIS OPENING HOURS WRITTEN (0045). The one writer of businessHours: the week the chat changed (businessOps.ts op hours and
 * op closure), the Settings week and Google's lines at onboarding all come here as lines, are typed into rows once
 * (hoursRows.ts, parse-only: the stored hours format), and are written in one transaction: the rows on file are marked
 * (removedAt), the new ones added after them, and one line on the business's record of changes keeps the week as it was,
 * so "undo" puts it back (the domain undo below). Nothing is deleted (rule 5).
 *
 * A line that names a day and whose hours do not read is never stored: the write is refused with it, in his words.
 */
import { and, eq, isNull, max } from "drizzle-orm";
import { businessHours } from "../drizzle/schema";
import { getDb } from "./db";
import { inOneTransaction, currentTransaction } from "./tenant";
import { hoursLines, hoursRowsOf, type HoursRow } from "./hoursRows";
import { BUSINESS, BUSINESS_HOURS, BUSINESS_STORE } from "./entities/horizontal/business";
import { registerDomainUndo, RefusedWrite, rowsOf } from "./entities/store";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const COLUMNS = {
  weekday: businessHours.weekday, opensMinute: businessHours.opensMinute, closesMinute: businessHours.closesMinute,
  closedAllDay: businessHours.closedAllDay, closedOn: businessHours.closedOn, closedUntil: businessHours.closedUntil, note: businessHours.note,
};

/** His hours rows on file, in order, read in the write's own transaction (saveHours compares before it writes). */
export async function hoursRowsOn(businessId: number, tx: Db): Promise<HoursRow[]> {
  return tx.select(COLUMNS).from(businessHours).where(and(eq(businessHours.businessId, businessId), isNull(businessHours.removedAt))).orderBy(businessHours.position);
}

/** His hours as the lines every reader quotes, read through their contract; [] when none are on file. A read that fails throws. */
export async function hoursOf(businessId: number): Promise<string[]> {
  const rows = await rowsOf<typeof businessHours.$inferSelect>(BUSINESS_HOURS, businessId);
  return hoursLines(rows.sort((a, b) => a.position - b.position));
}

/**
 * THE WEEK WRITTEN: `lines` as his hours from now on (the whole list: day lines, closures, his words). The lines that do not
 * read are refused before anything is written. `op` and `said` go on the business's line on the record of changes. Returns
 * the lines now on file.
 */
export async function saveHours(businessId: number, lines: readonly unknown[], ctx: { op?: string; said?: string } = {}): Promise<string[]> {
  const { rows, unread } = hoursRowsOf(lines);
  if (unread.length) throw new RefusedWrite(`The hours were not changed: ${unread.map((l) => `"${l}"`).join(", ")} ${unread.length === 1 ? "names a day but its hours could not be read" : "name a day but their hours could not be read"}. Write each like "Monday: 9:00 AM – 5:00 PM", or "Closed".`);
  return inOneTransaction(businessId, async () => {
    const tx = currentTransaction() as Db;
    const before = await hoursRowsOn(businessId, tx);
    const was = hoursLines(before);
    const next = hoursLines(rows);
    if (JSON.stringify(was) === JSON.stringify(next)) return was;
    await tx.update(businessHours).set({ removedAt: new Date() }).where(and(eq(businessHours.businessId, businessId), isNull(businessHours.removedAt)));
    const [{ top }] = await tx.select({ top: max(businessHours.position) }).from(businessHours).where(eq(businessHours.businessId, businessId));
    const start = (top ?? -1) + 1;
    if (rows.length) await tx.insert(businessHours).values(rows.map((r, i) => ({ ...r, businessId, position: start + i })));
    // One line on the business's record of changes, keeping the week as it was for its undo.
    const w = await BUSINESS_STORE.update(businessId, businessId, {}, {
      domain: true, op: ctx.op ?? "hours", ...(ctx.said ? { said: ctx.said } : {}),
      columns: { updatedAt: new Date() }, undoState: { hours: was, hoursAfter: next },
    });
    if (!w.ok) throw new RefusedWrite(w.refused);
    return next;
  });
}

/**
 * A CHANGE OF HIS HOURS PUT BACK (undo_edit, answer_changes): the week as it was before it, written as the line's undo. A line
 * logged before 0045 kept the week in its own `before.hours`; it is put back the same way.
 */
registerDomainUndo(BUSINESS.changeKind, ["hours", "closure"], async (businessId, change) => {
  const kept = (change.before.$undo as { hours?: unknown } | undefined)?.hours ?? change.before.hours;
  if (!Array.isArray(kept)) return { said: "That change of the hours has nothing kept to put back. Nothing was changed.", undone: false };
  const now = await saveHours(businessId, kept, { op: "hours" });
  return { said: `Put back. **Your opening hours** read as they did before: ${now.join("; ") || "none on file"}.`, undone: true };
});
