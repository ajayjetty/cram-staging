/**
 * WORK LET GO IN THE BACKGROUND IS SHOWN UNDER THE TURN THAT ASKED FOR IT (L37, 10-22: a packet filled in the background said
 * "ready" under the next message he sent, not under the one that asked for it). A finished job's message carries the feed row
 * of his message that started it (metadata.answersFeedId, a typed id written by the server). Given the conversation oldest
 * first, each such message that landed after a later message of his is placed at the end of its own turn: after that turn's
 * replies, before his next message. One whose message is not among the rows read stays where it is. The phone holds a copy
 * of this function (src/features/chat/feedPlace.ts). Pure.
 */
export type Placeable = { id: number; user: boolean; metadata?: unknown };

const answersOf = (r: Placeable): number | null => {
  const v = (r.metadata as { answersFeedId?: unknown } | null | undefined)?.answersFeedId;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
};

export function placeUnderItsTurn<T extends Placeable>(rows: T[]): T[] {
  const out = [...rows];
  for (const r of rows) {
    const asked = answersOf(r);
    if (asked == null || r.user) continue;
    const from = out.indexOf(r);
    const at = out.findIndex((x) => x.id === asked && x.user);
    if (at < 0 || at > from) continue;
    // His next message after the one that asked: the turn ends before it.
    const next = out.findIndex((x, i) => i > at && x.user);
    if (next < 0 || next > from) continue;
    out.splice(from, 1);
    out.splice(next, 0, r);
  }
  return out;
}
