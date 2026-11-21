/**
 * WHAT A CALL DID NOT DO, TYPED (bug lane A3, 10-28; the realtor's turns of 10-27 and 10-28).
 *
 * Its own file, with no imports, like toolCallScope.ts. A tool that answers but leaves part of what was asked undone (a view
 * whose part could not be read, a write that kept some facts and not others, a file whose pages are pictures, a read turned
 * back for a field it has no place for, a call that threw) says so in its answer, and marks it here where its code knows it:
 * `notDone(sentence)` returns the sentence unchanged and marks the running call. The chat loop runs each call inside
 * `withNotDone` and reads the mark, so the answer check (oneLayer.ts failuresNotInResults) counts a failure Claude reports on
 * that call as one its result says. The mark is set by the code that knows; no word of an answer is read (rule 4). Outside a
 * chat call (a screen, a job, a test) nothing is marked and the sentence is returned as it is.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const scope = new AsyncLocalStorage<{ parts: string[]; refused: boolean }>();

/** Runs `fn` as one call, and gives back what it marked as not done (none: []), and whether its door refused the whole call. */
export async function withNotDone<T>(fn: () => Promise<T>): Promise<{ value: T; notDone: string[]; refused: boolean }> {
  const marks = { parts: [] as string[], refused: false };
  const value = await scope.run(marks, fn);
  return { value, notDone: marks.parts, refused: marks.refused };
}

/**
 * THE WHOLE CALL REFUSED BY ITS DOOR, TYPED (DECISIONS 1em 4): nothing was read or done (a read turned back for its form, its kind,
 * its inputs). Marked as not done, and as refused, so the chat loop takes the call as not run (notRunCalls, by its id) and its job stays
 * on the router's queue. A part left undone of a call that did run is notDone's. Returns the sentence unchanged.
 */
export function refusedCall(said: string): string {
  const s = scope.getStore();
  if (s) { s.parts.push(said); s.refused = true; }
  return said;
}

/** Marks the running call as having left this undone, and returns the sentence that says so, unchanged. */
export function notDone(said: string): string {
  scope.getStore()?.parts.push(said);
  return said;
}
