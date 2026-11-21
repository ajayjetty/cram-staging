/**
 * Getting a message answered across a restart (Bug 30). The screen's half.
 *
 * Every push to main restarts the live app. A message sent in that minute used to be
 * lost: the request died with the old server and the screen's dots spun for ever. The
 * server now writes every turn down when it starts, under an id the screen made for it
 * (server/turnRecovery.ts). So instead of guessing, the screen ASKS where its message
 * stands whenever the connection breaks or the reply is slow:
 *
 *   running   the server has it: keep waiting, and say why if the connection broke
 *   finished  the reply is in the conversation: stop waiting and show it
 *   unknown   it never arrived: the only case where the message is sent again, so a
 *             message the server already has is never run twice
 *
 * Pure: sending, asking and the clock are handed in, so the same steps run on the web and
 * on the phone (a copy lives in CramMobile/src/turnDelivery.ts) and are tested
 * without a network.
 */

export type TurnState = "running" | "finished" | "unknown";

export type DeliveryDeps = {
  /** Send the message. Resolves with the reply; rejects on any failure. */
  send: (signal: AbortSignal) => Promise<unknown>;
  /** Where the message stands on the server. Rejects when the server cannot be reached. */
  status: () => Promise<TurnState>;
  /** True when the failure came from our own server (a refusal, a real error); false for a
   *  broken connection or a proxy's error page, which is what a restart looks like. */
  fromServer: (e: unknown) => boolean;
  /** The line the screen shows while it waits on a restart; null clears it. */
  onNote: (note: string | null) => void;
  /**
   * OUR OWN CHECK THAT THE APP IS RESTARTING, asked only when where the message stands cannot be read: true when
   * the app's address answers and the app behind it does not (a new version loading). False when nothing answers
   * at all, which is his connection and not a restart (the owner's screen, 10-10: with the connection down the
   * line read "The app is restarting", which was not so). Left out, a server that cannot be reached reads as
   * restarting, as before (the phone's copy of this file).
   */
  restarting?: () => Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/** replied: the reply came back. refused: our server said no. finished: the reply is in
 *  the conversation, read it from there. gave-up: nothing for ten minutes. */
export type Delivery = { outcome: "replied"; reply: unknown } | { outcome: "refused"; error: unknown } | { outcome: "finished" } | { outcome: "gave-up" };

export const RESTART_NOTE = "The app is restarting. I will answer this as soon as it is back.";
/** Nothing answers at all: his connection, not a restart. The screen goes on trying by itself, so it is not told to him as lost. */
export const NOT_SENT_NOTE = "This could not be sent: the app cannot be reached just now. It will be sent as soon as it can be.";
/** The connection broke but the server is up and still on it: a long turn, not a restart (Bug 17). */
export const SLOW_NOTE = "Still working on this. The answer will appear here when it is done.";
export const GAVE_UP_NOTE = "The app is not answering right now. Your message is back in the box; send it again in a minute.";

/** A reply slower than this: start asking where it stands. Most turns take under 25s. */
export const ASK_AFTER_MS = 30_000;
export const ASK_EVERY_MS = 5_000;
export const GIVE_UP_MS = 10 * 60_000;
export const MAX_SENDS = 3;

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function deliverTurn(d: DeliveryDeps): Promise<Delivery> {
  const sleep = d.sleep ?? realSleep;
  const now = d.now ?? (() => Date.now());
  const giveUpAt = now() + GIVE_UP_MS;

  /** Where it stands; null when the server cannot be reached. */
  const ask = () => d.status().catch(() => null);

  for (let sends = 1; ; sends++) {
    const ac = new AbortController();
    const reply = d.send(ac.signal).then(
      (r) => ({ kind: "replied" as const, reply: r }),
      (e) => (d.fromServer(e) ? { kind: "refused" as const, error: e } : { kind: "lost" as const }),
    );
    // While the reply is on its way: after a while, ask. A reply that was written but never
    // came back (the connection died on the way) ends the wait; so does a request the
    // server has still not heard of, twice in a row.
    const watch = (async () => {
      await sleep(ASK_AFTER_MS);
      let unheard = 0;
      while (!ac.signal.aborted) {
        const state = await ask();
        if (ac.signal.aborted) break;
        if (state === "finished") return { kind: "finished" as const };
        unheard = state === "unknown" ? unheard + 1 : 0;
        if (unheard >= 2) return { kind: "unheard" as const };
        if (now() >= giveUpAt) return { kind: "late" as const };
        await sleep(ASK_EVERY_MS);
      }
      return { kind: "stopped" as const };
    })();
    const first = await Promise.race([reply, watch]);
    ac.abort();

    if (first.kind === "replied") { d.onNote(null); return { outcome: "replied", reply: first.reply }; }
    if (first.kind === "refused") { d.onNote(null); return { outcome: "refused", error: first.error }; }
    if (first.kind === "finished") { d.onNote(null); return { outcome: "finished" }; }
    if (first.kind === "late") { d.onNote(null); return { outcome: "gave-up" }; }
    if (first.kind === "unheard") {
      if (sends < MAX_SENDS) continue;
      d.onNote(null);
      return { outcome: "gave-up" };
    }

    // The connection broke. Ask until the server knows the message and has answered it,
    // or says it never had it, and say which it is while waiting: a server that cannot be
    // reached is restarting; one that is still on it is only slow (Bug 17: a long turn
    // used to read as "server error").
    let unheard = 0;
    let resend = false;
    while (now() < giveUpAt) {
      await sleep(ASK_EVERY_MS);
      const state = await ask();
      if (state === "finished") { d.onNote(null); return { outcome: "finished" }; }
      if (state === null) d.onNote(!d.restarting || (await d.restarting().catch(() => false)) ? RESTART_NOTE : NOT_SENT_NOTE);
      else if (state === "running") d.onNote(SLOW_NOTE);
      unheard = state === "unknown" ? unheard + 1 : 0;
      if (unheard >= 2) { resend = true; break; }
    }
    if (resend && sends < MAX_SENDS) continue;
    d.onNote(null);
    return { outcome: "gave-up" };
  }
}

/** An id for one message, made on the screen so it can be asked about later. */
export function newRunId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
