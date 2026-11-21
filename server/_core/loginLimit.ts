/**
 * A LIMIT ON WRONG PASSWORDS (Improvement 41; hardened after review, 10-01).
 *
 * /api/auth/login took any number of guesses. Tries are now counted three ways, in fifteen
 * minutes: ten for one email FROM ONE ADDRESS, thirty from one address across emails, and a
 * hundred for one email from everywhere. Past a limit the answer is "try again in N minutes"
 * and the password is not checked at all.
 *
 * WHY THE PAIR. Counting ten per email alone let a stranger lock anyone out of their own
 * account with ten wrong passwords, for as long as they kept it up. Ten per email-and-address
 * stops the guesser at their address and leaves the real person, at theirs, able to sign in.
 * The hundred is the ceiling for a guesser who spreads over many addresses.
 *
 * A try is counted BEFORE the password is checked, in the same breath as the gate, so tries
 * sent together are each counted (they used to all pass the gate first). A right password
 * takes its own try back.
 *
 * Kept in memory: there is one server. The map is bounded: a key with nothing recent is
 * removed, and when it is full a new key is not stored (an email is also cut off at 320
 * characters before it gets here, so a key is never large).
 */
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const MAX_PER_PAIR = 10;
export const MAX_PER_ADDRESS = 30;
export const MAX_PER_EMAIL = 100;
/** The longest an email address can be. Anything longer is not one, and is never stored. */
export const EMAIL_MAX = 320;
const MAX_KEYS = 20_000;

const fails = new Map<string, number[]>();

const recent = (key: string, now: number): number[] => (fails.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
const counted = (email: string, address: string): Array<[string, number, "email" | "address"]> => [
  [`p:${email}|${address}`, MAX_PER_PAIR, "email"],
  [`a:${address}`, MAX_PER_ADDRESS, "address"],
  [`e:${email}`, MAX_PER_EMAIL, "email"],
];

export { addressOf } from "./rateLimit";

export type LoginGate = { blocked: false } | { blocked: true; minutes: number; by: "email" | "address" };

export function loginGate(email: string, address: string, now = Date.now()): LoginGate {
  for (const [key, max, by] of counted(email, address)) {
    const at = recent(key, now);
    if (at.length >= max) {
      // Free again when the oldest counted try leaves the window.
      const minutes = Math.max(1, Math.ceil((at[at.length - max] + LOGIN_WINDOW_MS - now) / 60_000));
      return { blocked: true, minutes, by };
    }
  }
  return { blocked: false };
}

/**
 * Counts one try, before its password is checked. True when this try is the one that reached
 * a limit. With the map full, keys with nothing recent go first; if it is still full, a NEW
 * key is not stored (the map does not grow), and a key already there still counts.
 */
export function countLoginTry(email: string, address: string, now = Date.now()): boolean {
  if (fails.size >= MAX_KEYS) fails.forEach((at, k) => { if (!at.some((t) => now - t < LOGIN_WINDOW_MS)) fails.delete(k); });
  let tripped = false;
  for (const [key, max] of counted(email, address)) {
    if (!fails.has(key) && fails.size >= MAX_KEYS) continue;
    const at = [...recent(key, now), now];
    fails.set(key, at);
    if (at.length === max) tripped = true;
  }
  return tripped;
}

/**
 * A right password: this email from this address starts over, and the try counted for this
 * request is taken back from the address's and the email's own counts. A stranger's wrong
 * tries for the same email from elsewhere stay counted.
 */
export function noteLoginSuccess(email: string, address = ""): void {
  fails.delete(`p:${email}|${address}`);
  for (const key of [`a:${address}`, `e:${email}`]) {
    const at = fails.get(key);
    if (!at) continue;
    at.pop();
    if (at.length) fails.set(key, at); else fails.delete(key);
  }
}

/** "sa***@example.com": enough for our team to know which account, without the whole address. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  return (domain ? `${name.slice(0, 2)}***@${domain}` : `${email.slice(0, 2)}***`).slice(0, 80);
}
