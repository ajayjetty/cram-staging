/**
 * THE LIST SHOWN, KEPT WITH THE CONVERSATION (item 2.8, one resolver + context): one row per record of a list printed under an answer,
 * in its printed order, written by turnPayload.ts addTurnPrinted alone and read by server/resolver.ts alone. Never changed or deleted:
 * a new list is new rows. Outside any write's transaction, so a list read inside one is kept whatever that write does.
 */
import { getDb } from "./db";
import { shownListRows } from "../drizzle/schema";
import { currentScope, outsideTransaction } from "./tenant";
import { currentThread } from "./_core/threadScope";

/** Keep one list shown; null when kept, else what was not kept (G8: never taken as kept). */
export async function keepShown(rows: Array<{ kind: string; id: number }>, listNo: number): Promise<string | null> {
  const kind = Array.from(new Set(rows.map((r) => r.kind))).join(" and ");
  const businessId = currentScope()?.businessId;
  if (businessId == null) return `The list of ${kind} just shown was not kept: no account was in scope, so "the second one" next message cannot be read from it.`;
  try {
    const shownAt = new Date();
    const thread = currentThread();
    await outsideTransaction(async () => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");
      await db.insert(shownListRows).values(rows.map((r, i) => ({ businessId, thread, shownAt, listNo, position: i + 1, kind: r.kind, recordId: r.id })));
    });
    return null;
  } catch (e) {
    console.error(`[shownList] biz=${businessId}: the list of ${kind} shown could not be kept: ${(e as Error)?.message ?? e}`);
    return `The list of ${kind} just shown could not be kept, so "the second one" next message cannot be read from it.`;
  }
}

/**
 * A NEW CHAT THAT CARRIES WHAT WAS ON SCREEN (New feature 44): the last list shown in the conversation he came from is shown in the
 * new one too, its rows written again for the new conversation, at their own moment. Returns how many rows were written.
 */
export async function copyShown(businessId: number, from: number, to: number): Promise<number> {
  const { lastShown } = await import("./resolver");
  const list = await lastShown(businessId, from);
  if (!list.length) return 0;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const shownAt = new Date();
  await db.insert(shownListRows).values(list.map((r) => ({ businessId, thread: to, shownAt, listNo: 1, position: r.position, kind: r.kind, recordId: r.recordId })));
  return list.length;
}
