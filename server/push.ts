/**
 * Push notifications, the one thing that makes the phone worth having open.
 *
 * Expo's push service takes the token the device reports and does the Apple/Google
 * half itself, so there are no certificates here and nothing to rotate. What there IS
 * to get right is restraint and honesty:
 *
 *  - A notification is only worth sending when something needs the owner or something
 *    finished FOR them. Anything else trains people to swipe the app away, and an app
 *    that has been swiped away twice is never opened again.
 *  - A token the service rejects as unregistered is DELETED. Retrying a dead token for
 *    ever is how a sender ends up reporting deliveries nobody received.
 *  - Nothing here ever throws into a caller. A failed notification must not fail the
 *    document that was being made when it fired.
 */
import { titleWithoutEmDashes, withoutEmDashes } from "../shared/noDashes";
import { deletePushToken, getPushTokensForBusiness, getPushTokensForUsers } from "./db";
import { optionalRead, backgroundWriteFailed } from "./notRead";
import { heldBack, prefsOf, type NotifyKind } from "./notifyPrefs";

const EXPO_URL = "https://exp.host/--/api/v2/push/send";

/** Expo's own limit is 100 messages per request. */
const BATCH = 100;

export type PushMessage = {
  title: string;
  body: string;
  /** Where the app should land when it is tapped, e.g. { tab: "files" }. */
  data?: Record<string, unknown>;
  /**
   * WHICH OF HIS FOUR KINDS IT IS (notifyPrefs.ts), typed by the sender: put in the data as `kind` for the phone to open the
   * right screen, and checked against his choices before it is sent (a kind he turned off is not sent). None: a notification of
   * no kind of his, sent unless it is his quiet hours.
   */
  kind?: NotifyKind;
};

/** Expo tokens look exactly like this; anything else is a client bug, not a device. */
export function isExpoPushToken(token: string): boolean {
  // parse-only: the Expo push token format
  return /^Expo(nent)?PushToken\[[^\]]+\]$/.test((token ?? "").trim());
}

export function chunk<T>(items: T[], size = BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Which tokens the service told us are dead. Expo answers per-message, in order, so a
 * ticket's position is what identifies its token, and "DeviceNotRegistered" is the
 * only error that means the token itself is finished. A transient failure must NOT
 * delete a token, or one bad minute silently unsubscribes a real phone.
 */
export function deadTokensFrom(tokens: string[], body: unknown): string[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const dead: string[] = [];
  data.forEach((ticket: unknown, i: number) => {
    const t = ticket as { status?: string; details?: { error?: string } };
    if (t?.status === "error" && t?.details?.error === "DeviceNotRegistered" && tokens[i]) {
      dead.push(tokens[i]);
    }
  });
  return dead;
}

type TokenRow = { token: string; userId?: number | null; platform?: string | null; lastSeenAt?: unknown };

/** A token this long without checking in, beside a fresher one for the same person and platform, is a superseded install. */
const SUPERSEDED_AFTER_MS = 3 * 86_400_000;

/**
 * ONE DEVICE, ONE NOTIFICATION.
 *
 * "Three push notifications for one draft": one job sent one push, and the business had
 * two tokens for the same person on the same iPhone, one last seen eight days earlier
 * (two installs of the app, both still registered, both still accepted by Expo). Where
 * one person has several tokens on one platform, a token that has not checked in for
 * three days while a newer one has is skipped. A phone and an iPad that are both in use
 * both check in, so both still ring. Skipped, never deleted: Expo alone says a token is dead.
 */
export function liveTokens(rows: TokenRow[], nowMs = Date.now()): string[] {
  const seen = (r: TokenRow) => {
    const t = r.lastSeenAt ? new Date(r.lastSeenAt as string | Date).getTime() : 0;
    return Number.isFinite(t) ? t : 0;
  };
  const newest = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.userId ?? "?"}:${r.platform ?? "?"}`; // rule4-ok: a grouping key only, never shown or stored
    newest.set(key, Math.max(newest.get(key) ?? 0, seen(r)));
  }
  return rows
    .filter((r) => {
      const fresh = newest.get(`${r.userId ?? "?"}:${r.platform ?? "?"}`) ?? 0; // rule4-ok: a grouping key only, never shown or stored
      return !(fresh - seen(r) > SUPERSEDED_AFTER_MS && nowMs - seen(r) > SUPERSEDED_AFTER_MS);
    })
    .map((r) => r.token)
    .filter(isExpoPushToken);
}

/**
 * The same words to the same business inside this window go once. Two code paths
 * finishing the same piece of work must not ring the phone twice for it.
 */
const REPEAT_WINDOW_MS = 90_000;
const lastSent = new Map<string, number>();
export function isRepeat(businessId: number, msg: PushMessage, nowMs = Date.now()): boolean {
  const key = `${businessId}|${msg.title}|${msg.body}`;
  const at = lastSent.get(key);
  lastSent.set(key, nowMs);
  if (lastSent.size > 500) {
    for (const [k, t] of Array.from(lastSent.entries())) if (nowMs - t > REPEAT_WINDOW_MS) lastSent.delete(k);
  }
  return at != null && nowMs - at < REPEAT_WINDOW_MS;
}

/** Returns how many messages the service accepted. Never throws. */
export async function sendPush(businessId: number, msg: PushMessage): Promise<number> {
  return (await sendPushTold(businessId, msg)).accepted;
}

/**
 * THE SAME SEND, SAYING HOW MANY PHONES HIS OWN CHOICES KEPT IT FROM (heldBack): a kind he turned off, or his quiet hours
 * (notifyPrefs.ts). A reminder kept from his phone by his choice is not emailed instead (scheduler.ts). Never throws.
 */
export async function sendPushTold(businessId: number, msg: PushMessage): Promise<{ accepted: number; heldBack: number }> {
  // No em dash on a lock screen, whoever wrote the line (the sweep of 10-01).
  msg = { ...msg, title: titleWithoutEmDashes(msg.title ?? ""), body: withoutEmDashes(msg.body ?? "") };
  if (isRepeat(businessId, msg)) {
    console.log(`[push] biz=${businessId} same message inside ${REPEAT_WINDOW_MS / 1000}s, sent once: "${msg.title}"`);
    return { accepted: 0, heldBack: 0 };
  }
  let rows: TokenRow[];
  let prefs: Awaited<ReturnType<typeof prefsOf>>;
  try {
    rows = await getPushTokensForBusiness(businessId) as TokenRow[];
    prefs = await prefsOf(rows.map((r) => Number(r.userId)));
  } catch (e: unknown) {
    console.error("[push] could not read tokens or his notification choices:", (e as { message?: string })?.message);
    return { accepted: 0, heldBack: 0 };
  }
  // His choices, per login: a phone of a login whose choices hold this one back now is not sent to.
  const now = new Date();
  const kept = rows.filter((r) => heldBack(prefs.get(Number(r.userId)), msg.kind, now) == null);
  const held = liveTokens(rows).length - liveTokens(kept).length;
  if (held) console.log(`[push] biz=${businessId} ${held} phone(s) not sent "${msg.title}" by his choices (${msg.kind ?? "no kind"})`);
  const data = { ...(msg.data ?? {}), ...(msg.kind ? { kind: msg.kind } : {}) };
  return { accepted: await pushToTokens(liveTokens(kept), { ...msg, data }), heldBack: held };
}

/** What a held item is, for the phone's "waiting" notification: a step held for his yes (aiTasks), or messages held on a task. */
export type HeldKind = "step" | "send";
/**
 * ONE "WAITING FOR YOUR YES" A MINUTE (the redesign's restraint): a background read that holds several things rings once; the tap
 * opens Today's list, where every one of them is.
 */
const WAITING_WINDOW_MS = 60_000;
const lastWaiting = new Map<number, number>();

/**
 * SOMETHING WAITS FOR HIS YES, ON HIS PHONE (the owner's phone redesign, 10-22): typed (kind waiting; heldId, and `held` saying
 * which table the id is in), checked against his choices. Sent only when it was held outside his own chat turn (`outsideHisTurn`):
 * inside one, the answer on his screen already says it waits. Returns how many phones took it. Never throws.
 */
export async function pushWaiting(businessId: number, item: { held: HeldKind; heldId: number; what: string; outsideHisTurn: boolean }, nowMs = Date.now()): Promise<number> {
  if (!item.outsideHisTurn) return 0;
  const at = lastWaiting.get(businessId);
  if (at != null && nowMs - at < WAITING_WINDOW_MS) return 0;
  lastWaiting.set(businessId, nowMs);
  return sendPush(businessId, {
    title: "Waiting for your yes", body: item.what.slice(0, 140), kind: "waiting",
    // `tab` and `section` kept so the earlier phone still opens Today's waiting list.
    data: { tab: "today", section: "waiting", heldId: item.heldId, held: item.held },
  }).catch((e) => { backgroundWriteFailed("the waiting notification", e); return 0; });
}

/**
 * The same message to these LOGINS' own phones, whatever business each is signed in to: our
 * team's phones when a customer writes to Support (New feature 59). The same restraint as
 * sendPush: the same words to the same people inside the window go once. Never throws.
 */
export async function sendPushToUsers(userIds: number[], msg: PushMessage): Promise<number> {
  const ids = Array.from(new Set(userIds)).sort((a, b) => a - b);
  if (!ids.length) return 0;
  // No em dash on a lock screen, whoever wrote the line (as sendPush).
  msg = { ...msg, title: titleWithoutEmDashes(msg.title ?? ""), body: withoutEmDashes(msg.body ?? "") };
  // Keyed apart from any business's own messages (a business id is never negative).
  if (isRepeat(-1, { ...msg, title: `${ids.join(",")}|${msg.title}` })) return 0;
  let tokens: string[];
  try {
    tokens = liveTokens(await getPushTokensForUsers(ids) as TokenRow[]);
  } catch (e: unknown) {
    console.error("[push] could not read tokens:", (e as { message?: string })?.message);
    return 0;
  }
  return pushToTokens(tokens, msg);
}

async function pushToTokens(tokens: string[], msg: PushMessage): Promise<number> {
  if (!tokens.length) return 0;

  let accepted = 0;
  for (const group of chunk(tokens)) {
    try {
      const res = await fetch(EXPO_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(group.map((to) => ({
          to,
          title: msg.title,
          body: msg.body,
          data: msg.data ?? {},
          sound: "default",
        }))),
      });
      const json = (await res.json().catch((e) => optionalRead("the push service's answer", e))) ?? null;
      const dead = deadTokensFrom(group, json);
      for (const t of dead) await deletePushToken(t).catch((e) => backgroundWriteFailed("removing a dead push token", e));
      accepted += group.length - dead.length;
    } catch (e: unknown) {
      console.error("[push] send failed:", (e as { message?: string })?.message);
    }
  }
  return accepted;
}
