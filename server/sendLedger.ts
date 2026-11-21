import { safeZone } from "./timezone";
/**
 * Send once, whatever happens upstream.
 *
 * The send path had no idempotency of any kind, verified by looking, not assumed. A
 * tool-calling loop that retries, a job that retries, a request that times out and is
 * tried again: each one would have put a second copy of the same message in front of a
 * real customer. The failure is silent to us and obvious to them, which is the worst
 * combination a product can have.
 *
 * The rule: CLAIM BEFORE SENDING. A unique index on the key does the enforcing, so two
 * racing callers cannot both win, one inserts, the other collides and stands down. The
 * guarantee lives in the database rather than in a process, because a process forgets on
 * restart and knows nothing about a second instance.
 *
 * What counts as "the same send" is deliberately narrow: same business, same channel,
 * same recipient, same body. A genuinely different message to the same person goes
 * through, and the same message deliberately sent again tomorrow is a different send only
 * if something about it changed, which is the right default for a product whose whole
 * promise is that it does not spam anybody.
 */
import { backgroundWriteFailed } from "./notRead";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "./db";
import { sentMessages } from "../drizzle/schema";
import { loginColumn } from "./_core/loginScope";

export type Channel = "sms" | "email";

/**
 * The status of a send the provider answered and refused (Bug 166). Its own word, not "failed":
 * rows marked "failed" before this rule include tries that never heard back, and those must
 * stay held. The column is a short string, so a new value needs no migration.
 */
export const REFUSED = "refused";

/**
 * A LOOP IS STOPPED HERE (Improvement 65). With a refused send free to be tried again (Bug 166), a
 * caller on a timer that never marks its try would reach the provider every tick for a message
 * that is refused every time. So a message refused this many times is not tried again; the
 * count is kept on the row itself ("refusals:N" where the provider's id would be: a refused
 * send has none), so there is no migration. An owner's own second and third try still go at once.
 */
export const MAX_REFUSALS = 10;
/** How many times this row's message has been refused, as SQL: 0 when none was counted (a row refused before the count was kept starts from 0). */
const refusalsSql = sql`coalesce(substring(${sentMessages.providerId} from '^refusals:([0-9]+)$')::int, 0)`;

/** The same count, read from a row in hand. Pure. */
export function refusalsOf(providerId: string | null | undefined): number {
  const m = /^refusals:([0-9]+)$/.exec(providerId ?? "");
  return m ? Number(m[1]) : 0;
}

/** A try this recent with no outcome is still being sent; older than this, it never heard back. */
export const IN_FLIGHT_MS = 5 * 60_000;

/** What makes two attempts the same send. Stable across processes and restarts. */
export function sendKeyOf(businessId: number, channel: Channel, to: string, body: string): string {
  // parse-only: case and spacing folded for a dedupe hash key
  const norm = (s: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return createHash("sha256")
    .update(`${businessId}|${channel}|${norm(to)}|${norm(body)}`)
    .digest("hex");
}

export type Claim =
  | { ok: true; id: number; key: string }
  /**
   * `went` says what the row that holds the key records: true only when that send reached the
   * provider ("sent"). A row left "failed" or "claimed", or one that could not be read, is not
   * a send that went, and a caller must not say it did. Who may send is unchanged by it.
   */
  | {
      ok: false; reason: "already-sent"; went: boolean;
      /** The holder is a try made in the last few minutes with no outcome yet: another caller is sending this right now. */
      inFlight: boolean;
      /** The provider has refused this same message so often that it is not tried again (MAX_REFUSALS). */
      refusedOut: boolean;
      /** The holder is a row marked "failed" under the old rule: a refusal or a timeout, which of the two is not known. */
      failedBefore: boolean;
    }
  | { ok: false; reason: "no-ledger" };

/**
 * Take the right to send this exact message, or find that somebody already has.
 *
 * `no-ledger` is NOT a licence to send. Without a database there is no way to know whether
 * this already went out, and the honest response to "I cannot tell" on an irreversible
 * action is to not do it. The caller decides, but the name says what happened.
 */
export async function claimSend(
  businessId: number,
  channel: Channel,
  to: string,
  body: string,
): Promise<Claim> {
  const key = sendKeyOf(businessId, channel, to, body);
  const db = await getDb();
  if (!db) return { ok: false, reason: "no-ledger" };
  // THE CLAIM IS ONE INSERT THAT DOES NOTHING WHEN THE KEY IS HELD. The unique index is still
  // what decides; a held key comes back as "no row inserted" rather than as an error. Two
  // things follow: an insert that really fails (a refused connection, a full pool) is known
  // for what it is, "I cannot tell", and never mistaken for a duplicate; and no statement on
  // the connection has to follow a failed one.
  let claimed: { id: number } | undefined;
  try {
    [claimed] = await db.insert(sentMessages).values({
      businessId,
      sendKey: key,
      channel,
      // Coarse on purpose: enough to answer "did the 4pm text go out", not a second copy
      // of somebody's contact details.
      recipient: to.slice(0, 200),
      status: "claimed",
      // Whose yes sent it (New feature 83); null when the crew sent it on a schedule.
      userId: loginColumn(),
    }).onConflictDoNothing({ target: sentMessages.sendKey }).returning({ id: sentMessages.id });
  } catch {
    // We could not establish whether this is new. Nothing is sent.
    return { ok: false, reason: "no-ledger" };
  }
  if (claimed) return { ok: true, id: claimed.id, key };
  {
    // THE KEY IS HELD.
    //
    // A SEND THE PROVIDER REFUSED MAY BE TRIED AGAIN (Bug 166, the desk's decision 10-01). A
    // refused send kept its key for good: the same words to the same person could never go,
    // and every later try was told "already sent" for a message nobody received. Only a row
    // the provider REFUSED frees its key: status "refused", written only when the provider
    // answered that it did not take the message (settleSend below; sendgrid.ts, twilio.ts).
    // Nothing else does: a row left "claimed" (a try that never heard back) may have gone; a
    // row marked "failed" BEFORE this rule may be a timeout (the old code wrote "failed" for
    // those too), so it stays held as it always was; a row that cannot be read frees nothing.
    // The row is taken back in one statement, so two tries racing for it cannot both win.
    // The count of refusals stays on the row (providerId is left as it is), and a message
    // refused MAX_REFUSALS times is not taken back: that is what stops a loop (Improvement 65).
    const again = await db.update(sentMessages).set({ status: "claimed", createdAt: new Date() })
      .where(and(eq(sentMessages.sendKey, key), eq(sentMessages.status, REFUSED), sql`${refusalsSql} < ${MAX_REFUSALS}`))
      .returning({ id: sentMessages.id }).catch((e: unknown) => {
        console.error(`[sendLedger] the refused key could not be taken back: ${(e as Error)?.message ?? e}`);
        return null;
      });
    // A take-back that failed is "I cannot tell": nothing is sent (G8, 10-17).
    if (again === null) return { ok: false, reason: "no-ledger" };
    if (again[0]) return { ok: true, id: again[0].id, key };
    // Otherwise what the holder of the key records is read back (a read, nothing more):
    // "skipped as a duplicate" must not be told as "already sent" when it did not go.
    const held = await db.select({ status: sentMessages.status, createdAt: sentMessages.createdAt, providerId: sentMessages.providerId }).from(sentMessages).where(eq(sentMessages.sendKey, key)).limit(1)
      .then((rows) => rows[0] ?? null).catch((e: unknown) => {
        console.error(`[sendLedger] the key's row could not be read: ${(e as Error)?.message ?? e}`);
        return undefined;
      });
    // NO ROW IS FOUND, OR IT COULD NOT BE READ: that is "I cannot tell", never "already sent".
    // A reminder's text was dropped and its rung stamped on one database hiccup (Bug 168's
    // reader). Nothing is sent, and the caller is told the ledger could not be checked.
    if (!held) return { ok: false, reason: "no-ledger" };
    const age = held.createdAt ? Date.now() - new Date(held.createdAt).getTime() : Number.POSITIVE_INFINITY;
    const refusals = refusalsOf(held.providerId);
    // Still "refused" and under the cap, yet not taken back above: the write failed. Nothing is
    // known that was not known before, so this is "could not check", not a reason to say more.
    if (held.status === REFUSED && refusals < MAX_REFUSALS) return { ok: false, reason: "no-ledger" };
    return {
      ok: false, reason: "already-sent",
      went: held.status === "sent",
      // By how far apart the two moments are, either way: the row's time is the database's
      // clock (or ours, on a key taken back) and "now" is ours, and a database a little ahead
      // made a try of a second ago read as "never heard back".
      inFlight: held.status === "claimed" && Math.abs(age) < IN_FLIGHT_MS,
      refusedOut: held.status === REFUSED,
      failedBefore: held.status === "failed",
    };
  }
}

/**
 * ONE SEND HELD BY TWO KEYS (Bug 199, the desk's decision 10-01).
 *
 * A text of ours that he approves is claimed under the business's day (Bug 170), so the same
 * words go to one number once that day. A day is not the send: if the first try never heard
 * back, the next day's claim was a new one and his yes sent a second copy of a text that may
 * already have arrived. The send is also claimed under ITSELF (`first`: the held draft's own
 * id), which no later day renews: one yes sends one text, whatever happened to the first try.
 *
 * Claimed in order, `first` then `second`. When the second is held, the first is given back
 * (settled as refused and not counted): this try never reached the provider, so it must not
 * read later as "a try that never heard back". `heldBy` says which key stopped it.
 */
export type ClaimBoth =
  | { ok: true; ids: number[] }
  | { ok: false; claim: Exclude<Claim, { ok: true }>; heldBy: "first" | "second" };

export async function claimBoth(businessId: number, channel: Channel, to: string, first: string | null, second: string): Promise<ClaimBoth> {
  const a = first == null ? null : await claimSend(businessId, channel, to, first);
  if (a && !a.ok) return { ok: false, claim: a, heldBy: "first" };
  // THE GIVE-BACK MUST TAKE (found by review, 10-01). When the second claim is refused by the
  // same hiccup that then fails the give-back, the first key stays "claimed" for a send that
  // never reached the provider, and that draft reads for good as "an earlier try got no
  // answer". Tried twice, and said loudly in the log when it still does not take.
  const giveBack = async () => {
    if (!a?.ok) return;
    const gave = (await settleSend(a.id, { sent: false, countIt: false })) || (await settleSend(a.id, { sent: false, countIt: false }));
    if (!gave) console.error(`[SendLedger] could not give back claim ${a.id} (business ${businessId}): it stays held though nothing was sent. Free it by hand: set its status to "refused".`);
  };
  let b: Claim;
  try { b = await claimSend(businessId, channel, to, second); }
  catch (e) {
    // The second claim could not even be asked: the first is given back before the error goes on.
    await giveBack().catch((e) => backgroundWriteFailed("giving back the first send claim", e));
    throw e;
  }
  if (!b.ok) {
    await giveBack();
    return { ok: false, claim: b, heldBy: "second" };
  }
  return { ok: true, ids: [...(a?.ok ? [a.id] : []), b.id] };
}

/**
 * What the provider said, recorded against the claim. `sent: false` means the provider ANSWERED
 * and refused it (status "refused"): that row's key may be claimed again (Bug 166). A try that never heard back
 * (a timeout, a dropped connection) is NOT settled by its caller: it stays "claimed", because
 * the message may have gone.
 */
export async function settleSend(
  id: number,
  /**
   * `countIt: false` for a refusal that is about US, not about the message (our key refused, too
   * many requests at once): the key is freed to be tried again and the refusal is NOT counted
   * toward MAX_REFUSALS, so ten such answers do not end a message that was never judged.
   */
  outcome: { sent: boolean; providerId?: string; countIt?: boolean },
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  return db.update(sentMessages)
    // A refusal is counted on the row; a send that went carries the provider's own id.
    .set(outcome.sent
      ? { status: "sent", providerId: outcome.providerId ?? null }
      : outcome.countIt === false
        ? { status: REFUSED }
        : { status: REFUSED, providerId: sql`'refusals:' || (${refusalsSql} + 1)::text` })
    .where(eq(sentMessages.id, id))
    // True when the write took. A caller that must know (the give-back of a key, below) reads it.
    .then(() => true)
    .catch((e: unknown) => { console.error(`[sendLedger] send #${id} could not be settled: ${(e as Error)?.message ?? e}`); return false; });
}

/**
 * A CLAIM THAT NEVER SETTLED STAYS HELD. A try that never heard back may have gone, so its key
 * is not freed (Bug 166). There was a `releaseStaleClaims` here that deleted such rows after
 * ten minutes; nothing ever called it, and it did the opposite of that decision. Removed.
 */

/**
 * A TEXT SENT BY A TAP GOES ONCE A DAY (Bug 170, the desk's rule 10-01). "The same words to the
 * same number on the same business day go once, and the second tap is told so; a changed word
 * or the next day sends." This is the occasion such a text is claimed under: the business's own
 * calendar day. Pure. A text the owner writes himself is never given one, so it is never held.
 */
export function dayOccasion(tz?: string | null, now: Date = new Date()): string {
  const day = now.toLocaleDateString("en-CA", { timeZone: safeZone(tz) });
  return `sent by a tap on ${day}`;
}

/**
 * WHAT A SEND SKIPPED ON A HELD KEY TELLS ITS CALLER (Bug 169). It was always "success", so the
 * email and campaign tools said "sent" for a message whose earlier try never heard back, or was
 * refused. Pure. `ok` true only when the message the ledger holds DID go, or is being sent
 * right now by another caller (two taps, two workers: the second stands down and may say sent).
 * Otherwise the caller hears that it was not sent, and why, in words an owner can act on.
 */
export function skippedOutcome(claim: Extract<Claim, { reason: "already-sent" }>, channel: Channel): { ok: boolean; why: string } {
  if (claim.went || claim.inFlight) return { ok: true, why: "already sent" };
  const provider = channel === "sms" ? "text provider" : "mail provider";
  if (claim.refusedOut) {
    return { ok: false, why: `The ${provider} has refused this same message ${MAX_REFUSALS} times, so it was not tried again. Fix what it refuses (the ${channel === "sms" ? "number" : "address or the sending domain"}), or change the wording to send it afresh.` };
  }
  // An older try marked "failed": the provider may have refused it or never answered; which is not on record.
  if (claim.failedBefore) {
    return { ok: false, why: `An earlier try of this same message failed, and whether any of it went is not on record. It was not sent again; change the wording to send it afresh.` };
  }
  return { ok: false, why: `An earlier try of this same message got no answer from the ${provider}, so it may or may not have gone. It was not sent again; change the wording to send it afresh.` };
}
