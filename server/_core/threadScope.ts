/**
 * Which conversation the current turn belongs to.
 *
 * Its own file, with no imports, because the database helpers need it (a message is
 * written into its conversation, and history is read from it) and the conversation
 * module needs the database: either importing the other would be a cycle.
 *
 * Thread 0 is the one conversation every account has today, stored as a null threadId.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/** known: the scope was opened with a chat's own number (0 included), not with none (1ei-a). */
const scope = new AsyncLocalStorage<{ thread: number; known: boolean }>();

/** Run a turn inside one conversation. Outside any, it is thread 0. */
export function withThread<T>(thread: number | null | undefined, fn: () => Promise<T>): Promise<T> {
  return scope.run({ thread: thread ?? 0, known: thread != null }, fn);
}

/**
 * Put the rest of the CURRENT request into a conversation. For a handler whose body is
 * already wrapped in another scope (the chat mutation): everything that runs after this
 * line in the same request, awaited or started from it, sees this thread.
 */
export function enterThread(thread: number | null | undefined): void {
  scope.enterWith({ thread: thread ?? 0, known: thread != null });
}

export function currentThread(): number {
  return scope.getStore()?.thread ?? 0;
}

/**
 * THE CHAT THIS RUNS IN, BY ITS OWN NUMBER (1ei-a): 0 for the first chat, as any other chat's number; null when no chat is open (a
 * screen, or work whose chat is not known). For a column that keeps the chat as its number (searchSays.threadId from 1ei-a), where a
 * stored none already means "not known" (0112: made before the column, or outside a chat) and so cannot also mean the first chat.
 */
export function chatNumber(): number | null {
  const s = scope.getStore();
  return s?.known ? s.thread : null;
}

/** The value stored in a threadId column: null for thread 0. */
export function threadColumn(thread: number = currentThread()): number | null {
  return thread === 0 ? null : thread;
}
