/**
 * WHO MADE A CHANGE, AS ONE TYPED VALUE (tracker 21-25, DECISIONS 1ck 3): owner, claude or crew, on every change line of every kind,
 * written by the one writer (server/entities/store.ts). Read from the scopes the request already runs in; no word is read:
 *  - crew: no person signed in (a schedule, the crew's own work);
 *  - claude: a call Claude made (its tool call, by the model's call id: a screen request's id starts "route-", _core/trpc.ts), or work
 *    inside a chat turn or a job the turn started (turnPayload.ts inTurn);
 *  - owner: a person of the account signed in, on a screen.
 * Old change lines have none, and say none (rule 18): never "you".
 */
import { loginColumn } from "./loginScope";
import { currentToolCallId } from "./toolCallScope";
import { inTurn } from "./turnPayload";

export const ACTORS = ["owner", "claude", "crew"] as const;
export type Actor = (typeof ACTORS)[number];

/** The actor of the change being written now. Pure but for the scopes. */
export function actorColumn(): Actor {
  if (loginColumn() == null) return "crew";
  const call = currentToolCallId();
  if ((call && !call.startsWith("route-")) || inTurn()) return "claude";
  return "owner";
}
