/**
 * THE UPLOADS OPENED IN THIS TURN (t5a, 10-05): the uploads' grouping (kind upload view groups) accepted a grouping of files nobody
 * had opened in that turn, though its description asks for them to be read first. The turn keeps
 * the ids of the uploads opened in it (read_file on one, open_files, the files sent with his
 * message), and a tool that judges what is inside files reads them here. Outside a chat turn
 * (a test, the MCP door) there is no turn, and nothing is known: null.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const opened = new AsyncLocalStorage<Set<number>>();

/** Runs a turn with its own, empty, set of opened uploads. */
export function withTurnFiles<T>(fn: () => Promise<T>): Promise<T> {
  return opened.run(new Set<number>(), fn);
}

/** An upload was opened in this turn. Nothing outside a turn. */
export function noteFileOpened(id: number): void {
  opened.getStore()?.add(id);
}

/** The uploads opened in this turn, or null outside one. */
export function filesOpenedThisTurn(): ReadonlySet<number> | null {
  return opened.getStore() ?? null;
}
