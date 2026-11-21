/**
 * Which tool call is running, by the id the model gave it (entity program phase 1, 10-17).
 *
 * Its own file, with no imports, like turnScope.ts: the chat loop sets it around each call it runs, and a store reads it
 * as the key every change of that one call shares (server/entities/store.ts inChangeSet): a call the loop sends again
 * with the same id finds its changes already made and writes nothing twice. Outside a chat call (a screen, a job, a
 * test) there is none.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const scope = new AsyncLocalStorage<{ callId: string }>();

/** Runs `fn` as the tool call `callId`. An empty id is no call. */
export function withToolCall<T>(callId: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  const id = String(callId ?? "").trim();
  return id ? scope.run({ callId: id }, fn) : fn();
}

/**
 * Runs `fn` as no tool call (a job a call started runs behind it, as itself: the overnight read, 10-18: a file's import
 * started by the upload op name carried the call, so every row's write looked the call up again). Pure but for the scope.
 */
export function outsideToolCall<T>(fn: () => T): T {
  return scope.exit(fn);
}

export function currentToolCallId(): string | null {
  return scope.getStore()?.callId ?? null;
}

/**
 * The running call itself (one object per run of withToolCall): what a store remembers per run, so the first write of a run
 * is checked against the call's earlier runs and the run's own later writes are not (entities/store.ts notRepeated).
 */
export function currentToolCall(): { callId: string } | null {
  return scope.getStore() ?? null;
}
