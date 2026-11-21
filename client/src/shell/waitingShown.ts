/**
 * WHICH OF HIS WAITING MESSAGES THE THREAD SHOWS (L71, the owner's live test 10-22: a message sent while the first answer was being
 * written was kept by the server and went from the screen until that answer came, because the server had begun answering it while this
 * screen was still on the first turn: a waiting message being answered was shown by nobody). Every one still waiting is shown, marked
 * waiting; the one being answered is shown too, marked next, until this screen follows it as its own turn or its saved copy is on screen
 * (a message of his saved after the turn on screen began, beside that turn's own). Pure.
 */
export type Waiting = { runId: string; text: string; running?: boolean };
export function waitingShown(waiting: Waiting[], o: { followingRunId: string | null; ownRunIds: ReadonlySet<string>; userRowsSinceTurn: number }): Array<Waiting & { label: string }> {
  return waiting.flatMap((w) => {
    if (!w.running) return [{ ...w, label: "Waiting: goes after this reply" }];
    if (w.runId === o.followingRunId || o.ownRunIds.has(w.runId) || o.userRowsSinceTurn > 1) return [];
    return [{ ...w, label: "Next: answered right after this reply" }];
  });
}
