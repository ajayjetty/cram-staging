/**
 * A REQUEST THAT PAUSED FOR AN ASK IS CARRIED WHOLE INTO THE CALL THAT ANSWERS IT (FIX4 C, the owner's yes 11-01: "when a fill pauses to
 * ask a question and is called again, every part of the original request (e.g. 'and email it to Daniel') is carried into the second call
 * by code, never dropped"; the core recheck's run 3: the ask's "call again with exactly" arguments left out sendTo).
 *
 * A call is kept here, as it was made, when it was answered with an ask and its request was not done: a slow capability's askFirst
 * (backgroundWork.ts startOrAsk), or a capability that says its request is still open (noteRequestOpen: a send asked with a document
 * none was made for). The next call of the same tool in this conversation is the same request continued when every record #id both carry
 * at the same place is the same (a whole number, typed; no word is read); then every part of the kept call it leaves out is put back by
 * code (a part it carries is its own, whole). Either way that next call takes the kept one: it is answered once and never carried again.
 *
 * Kept per conversation (conversationState.ts), so an ask answered in the next turn, or after a restart, is still carried. Shared code: it
 * names no tool and no trade.
 */
import { convKey, persistConversationState, registerConversationState } from "./conversationState";

const KEY = "askedCall";

/** One kept call: the tool, its arguments as made, when it was asked, and when the next call took it (kept, marked; never cleared). */
type Asked = { tool: string; args: Record<string, unknown>; at: number; takenAt?: number };
const kept = new Map<string, Asked>();

registerConversationState({
  key: KEY,
  load: (businessId, thread, value) => {
    const v = value as Partial<Asked> | null;
    const k = convKey(businessId, thread);
    if (v && typeof v.tool === "string" && v.args && typeof v.args === "object" && typeof v.at === "number") kept.set(k, v as Asked);
    else kept.delete(k);
  },
  forget: (businessId, thread) => {
    for (const k of Array.from(kept.keys())) {
      if (k.startsWith(`${businessId}:`) && (thread === -1 || k === convKey(businessId, thread))) kept.delete(k);
    }
  },
});

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Every whole number a call carries, by its place (a.b.c): the records it names by #id. Pure. */
function idsByPlace(v: unknown, at = "", out = new Map<string, number>()): Map<string, number> {
  if (plain(v)) for (const [k, x] of Object.entries(v)) idsByPlace(x, at ? `${at}.${k}` : k, out);
  else if (typeof v === "number" && Number.isInteger(v)) out.set(at, v);
  return out;
}

/** The same request continued: every whole number both calls carry at the same place is the same. Pure. */
export function sameRequest(first: Record<string, unknown>, next: Record<string, unknown>): boolean {
  const a = idsByPlace(first), b = idsByPlace(next);
  return Array.from(a.entries()).every(([at, n]) => !b.has(at) || b.get(at) === n);
}

/** The next call with every part of the first it leaves out put back (a part it carries is its own, whole); and the places put back. Pure. */
export function carryParts(first: Record<string, unknown>, next: Record<string, unknown>, at = ""): { args: Record<string, unknown>; carried: string[] } {
  const args: Record<string, unknown> = { ...next };
  const carried: string[] = [];
  for (const [k, v] of Object.entries(first)) {
    const place = at ? `${at}.${k}` : k;
    if (!(k in next) || next[k] === undefined) { args[k] = v; carried.push(place); continue; }
    if (plain(v) && plain(next[k])) {
      const inner = carryParts(v, next[k] as Record<string, unknown>, place);
      args[k] = inner.args;
      carried.push(...inner.carried);
    }
  }
  return { args, carried };
}

/**
 * THE KEPT CALL'S DECLARED REQUEST PARTS PUT BACK INTO THE NEXT CALL, AND ONLY THEM (the plan 11-02, step 3): when it continues the same request,
 * each top-level part the tool declares a part of his request (Capability.carries: the send asked with the work) that the next call leaves out.
 * A line, a blank, a figure or a term the kept call held, refused or not, is never put back (chat 175: call 9's expiry line, refused, came back
 * on calls 10, 13 and 15). Pure.
 */
export function carryDeclared(first: Record<string, unknown>, next: Record<string, unknown>, carries: readonly string[]): { args: Record<string, unknown>; carried: string[] } {
  if (!carries.length || !sameRequest(first, next)) return { args: next, carried: [] };
  return carryParts(Object.fromEntries(Object.entries(first).filter(([k]) => carries.indexOf(k) >= 0)), next);
}

/** This call answered with an ask, its request not done: kept for the call that answers it (one per conversation, the newest). */
export function keepAsked(businessId: number, tool: string, args: Record<string, unknown>): void {
  const a: Asked = { tool, args, at: Date.now() };
  kept.set(convKey(businessId), a);
  persistConversationState(businessId, KEY, a);
}

/**
 * A call of `tool` now: when it continues the kept request, every part of it the call leaves out, put back; the kept call is taken by
 * this call either way (marked, kept). `carried`: the places put back, for the log.
 */
export function carriedInto(businessId: number, tool: string, args: Record<string, unknown>,
  /** The tool's declared request parts (Capability.carries): only these top-level parts are carried; none, nothing is (the plan 11-02, step 3). */
  carries: readonly string[]): { args: Record<string, unknown>; carried: string[] } {
  const k = convKey(businessId);
  const a = kept.get(k);
  if (!a || a.takenAt != null || a.tool !== tool) return { args, carried: [] };
  const taken: Asked = { ...a, takenAt: Date.now() };
  kept.set(k, taken);
  persistConversationState(businessId, KEY, taken);
  return carryDeclared(a.args, args, carries);
}
