/**
 * Which chat turn is running, by its run id: a fact kept in it says the turn it came from (server/facts.ts).
 *
 * Its own file, with no imports, like threadScope.ts: the store reads it and the chat sets it, and neither imports the
 * other. Outside a chat turn (a job, a screen's button) there is none, and none is written.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const scope = new AsyncLocalStorage<{ turnId: string }>();

/** Put the rest of the CURRENT request into a turn, as enterThread does for its conversation. */
export function enterTurn(turnId: string): void {
  scope.enterWith({ turnId });
}

/**
 * Run `fn` as one turn, by its run id: an unattended turn (the autopilot, a schedule, a file named in the background; G3.14a),
 * so its model calls' aiUsage rows carry the same turn id as its trace row.
 */
export function withTurn<T>(turnId: string, fn: () => Promise<T>): Promise<T> {
  return scope.run({ turnId }, fn);
}

/** The chat turn the current request is in, by its run id; null outside a chat turn (a job, a screen's button). */
export function currentTurnId(): string | null {
  return scope.getStore()?.turnId ?? null;
}
