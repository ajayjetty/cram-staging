/**
 * What a conversation remembers between turns, and how to forget it.
 *
 * A few things a follow-up depends on are not records: the list the owner is looking at,
 * the filter behind it, the book written last. They lived only in this process's memory,
 * so a restart forgot them ("the second one" answered "I don't have a list in front of
 * me" a minute after printing one), and a second server instance held a different copy.
 *
 * Now each is ALSO kept in the `conversationState` table, one row per conversation and
 * key. The holders keep their in-memory copy, so every reader stays synchronous and
 * unchanged; a write goes to memory and, in the background, to the table; and the start of
 * each chat turn loads the table back into memory (`hydrateConversation`). Expiry is the
 * holder's own rule and is unchanged: a list is still only answerable for a working
 * session, persisted or not.
 *
 * KEYED BY CONVERSATION, not by business. Today every business has one conversation,
 * thread 0 (`chatMessages.threadId` null). When threads ship, a turn runs inside
 * `withThread(id, …)` and everything here scopes to it without another change: "that one"
 * in one thread never points at a list printed in another.
 *
 * Shared code: it names no trade. A module registers what it keeps.
 */
import { backgroundWriteFailed } from "./notRead";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "./db";
import { conversationState } from "../drizzle/schema";
import { currentThread } from "./_core/threadScope";

// ── Which conversation a turn belongs to (server/_core/threadScope.ts) ──────────

export { withThread, currentThread } from "./_core/threadScope";

/** The in-memory key for a business's current conversation. */
export function convKey(businessId: number, thread: number = currentThread()): string {
  return `${businessId}:${thread}`;
}

// ── Who keeps what ───────────────────────────────────────────────────────────────

type Holder = {
  /** The key its row is stored under. One row per conversation per key. */
  key: string;
  /** Put a stored value (or null: nothing stored) back into memory for this conversation. */
  load: (businessId: number, thread: number, value: unknown) => void;
  /** Drop it from memory for this conversation; thread -1 means every conversation. */
  forget: (businessId: number, thread: number) => void;
};
const holders: Holder[] = [];

/** A module that keeps conversational state registers it here. */
export function registerConversationState(holder: Holder): void {
  if (!holders.some((h) => h.key === holder.key)) holders.push(holder);
}

/**
 * Save one key for the current conversation, in the background. Null deletes it. A
 * failed write is logged and never fails the turn: the memory copy still answers for
 * this process, which is what happened before the table existed.
 */
export function persistConversationState(businessId: number, key: string, value: unknown | null, thread: number = currentThread()): void {
  void (async () => {
    const db = await getDb();
    if (!db) return;
    const where = and(eq(conversationState.businessId, businessId), eq(conversationState.thread, thread), eq(conversationState.key, key));
    if (value === null || value === undefined) {
      await db.delete(conversationState).where(where);
      return;
    }
    await db.insert(conversationState)
      .values({ businessId, thread, key, value: value as never, updatedAt: new Date() } as never)
      .onConflictDoUpdate({
        target: [conversationState.businessId, conversationState.thread, conversationState.key],
        set: { value: value as never, updatedAt: new Date() } as never,
      });
  })().catch((e: unknown) => console.warn(`[conversationState] ${key} not saved: ${(e as Error)?.message ?? e}`));
}

/**
 * Load a conversation's stored state into every holder's memory. Called at the start of a
 * chat turn, so a restart or a different server instance picks up where the last turn left
 * off. A read that fails is THROWN (G8): the caller says what was on screen could not be read, never "nothing held".
 */
export async function hydrateConversation(businessId: number, thread: number = currentThread()): Promise<void> {
  if (!holders.length) return;
  const db = await getDb();
  if (!db) return;
  const rows = await db.select({ key: conversationState.key, value: conversationState.value })
    .from(conversationState)
    .where(and(eq(conversationState.businessId, businessId), eq(conversationState.thread, thread)));
  const byKey = new Map(rows.map((r) => [r.key, r.value] as const));
  for (const h of holders) {
    try { h.load(businessId, thread, byKey.get(h.key) ?? null); } catch { /* one holder failing must not keep the rest */ }
  }
}

/**
 * Copy some of one conversation's stored state to another of the same business (New feature
 * 44: a new chat that carries what was on screen). Only the keys named; the rows are copied as
 * stored and loaded into memory at the new conversation's first turn.
 */
export async function copyConversationState(businessId: number, from: number, to: number, keys: string[]): Promise<number> {
  const db = await getDb();
  if (!db || !keys.length || from === to) return 0;
  const rows = await db.select({ key: conversationState.key, value: conversationState.value })
    .from(conversationState)
    .where(and(eq(conversationState.businessId, businessId), eq(conversationState.thread, from), inArray(conversationState.key, keys)));
  for (const r of rows) {
    await db.insert(conversationState)
      .values({ businessId, thread: to, key: r.key, value: r.value } as never)
      .onConflictDoUpdate({
        target: [conversationState.businessId, conversationState.thread, conversationState.key],
        set: { value: r.value, updatedAt: new Date() } as never,
      })
      .catch((e) => backgroundWriteFailed("copying what the conversation holds to the new thread", e));
  }
  return rows.length;
}

// ── Forgetting ───────────────────────────────────────────────────────────────────

