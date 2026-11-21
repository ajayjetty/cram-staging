/**
 * THE MESSAGE IN FLIGHT, kept above the conversation (the owner, 09-30).
 *
 * Everything about a message being answered lived inside the conversation's own state: the
 * busy flag, the turn's id for the steps and the live words, the echo of what was sent, the
 * queue. Opening Today or Library while a reply was being written took the conversation off
 * the page, and all of it with it. The server kept going and saved the reply, but coming back
 * showed an idle screen with no echo, no steps and no words until the next poll brought the
 * finished reply in, and the owner, seeing nothing, sends it again: a second paid turn.
 *
 * So it lives here, in one module-level store the conversation reads with
 * useSyncExternalStore. The send carries on when the conversation is gone, writes here, and a
 * conversation opened again reads where it stands: the echo, the working line with its
 * seconds, the live words (its stream is opened again from the turn's id), and a failed send's
 * Try again. Messages sent while a reply is written are not kept here: they are kept on the
 * server the moment they are sent (dashboard.queueMessage, server/queuedTurns.ts). Nothing in it is saved across a page reload; the server's own
 * record of the turn (shared/turnDelivery.ts) covers that.
 */
import { useSyncExternalStore } from "react";

export type Thread = number | "new" | null;

export type InFlight = {
  busy: boolean;
  /**
   * The turn being answered: its id (steps, live words, Stop) and when it was sent; the newest
   * row on screen when it went (its saved copies are the rows after it); and whether the
   * answer is in (and its words), with the conversation being read again to show it.
   */
  working: { runId: string; since: number; afterId?: number; done?: boolean; answer?: string } | null;
  /** The owner's message, shown the instant it is sent, and the conversation it belongs to. */
  pending: string | null;
  pendingThread: Thread;
  /** What the screen says while it waits (a slow turn, a reconnect). */
  note: string | null;
  /** What it says after (the app did not answer, the turn failed). */
  notice: string | null;
  /** A send that did not get a reply, to try again with one press. */
  failed: { text: string; thread: Thread } | null;
};

const EMPTY: InFlight = {
  busy: false, working: null, pending: null, pendingThread: null, note: null, notice: null, failed: null,
};

let state: InFlight = EMPTY;
const listeners = new Set<() => void>();

type Update<T> = T | ((prev: T) => T);
const resolve = <T,>(u: Update<T>, prev: T): T => (typeof u === "function" ? (u as (p: T) => T)(prev) : u);

export const inflight = {
  get: (): InFlight => state,
  /** One field, the way useState's setter takes a value or an updater. */
  set<K extends keyof InFlight>(key: K, u: Update<InFlight[K]>): void {
    const next = resolve(u, state[key]);
    if (Object.is(next, state[key])) return;
    state = { ...state, [key]: next };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
  /** Tests only: back to nothing in flight. */
  reset(): void { state = EMPTY; listeners.forEach((l) => l()); },
};

/** The store, read by a component; it re-renders when any field changes. */
export function useInFlight(): InFlight {
  return useSyncExternalStore(inflight.subscribe, inflight.get, inflight.get);
}

/** A setter for one field, shaped like useState's. */
export const setterFor = <K extends keyof InFlight>(key: K) => (u: Update<InFlight[K]>) => inflight.set(key, u);

/**
 * Whether the conversation should follow the newest content down, from the last scroll.
 *
 * It used to be "within 120px of the end", measured on every scroll event, including events
 * nobody made: our own smooth scroll on its way down, and the browser shifting the page when
 * the reply's card drew and the right-hand panel opened and narrowed the column (measured
 * 09-30: 200px up in one step). Each read "not at the end" and switched following off, so the
 * reply landed below the fold and stayed there (the owner: "after a new response comes, it
 * just stays up").
 *
 * So only the owner's own scroll can stop following: a scroll that comes right after their
 * wheel, touch, keys or a press on the scrollbar (`byOwner`), moving up. Anything the page does
 * by itself keeps following as it was; reaching the end always starts it again.
 */
export function stillFollowing(
  was: boolean, prevTop: number, el: { scrollTop: number; scrollHeight: number; clientHeight: number }, byOwner = true,
): boolean {
  const nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  if (nearEnd) return true;
  if (!byOwner) return was;
  return was && el.scrollTop >= prevTop - 2;
}

/** A scroll this soon after the owner's own wheel, touch, keys or scrollbar press is theirs. */
export const OWNER_SCROLL_MS = 600;

/** How far below the top of the view a lifted message sits. */
export const PIN_GAP = 24;

/**
 * The room under the conversation that lets the message just sent sit at the top of the view
 * (10-01, the ChatGPT way). All in the scroll box's coordinates: where the message starts,
 * where the spacer starts (the end of the real conversation), the padding after it, and the
 * height shown. It shrinks as the reply grows and is gone once the reply fills the view.
 */
export function pinSpacer(m: { ownerTop: number; spacerTop: number; padEnd: number; clientHeight: number }): number {
  return Math.max(0, Math.round(m.ownerTop - PIN_GAP + m.clientHeight - m.spacerTop - m.padEnd));
}
