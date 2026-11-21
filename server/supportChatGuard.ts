/**
 * THE WEBSITE VISITOR CHAT IS OPENED BY A KEY, NOT BY ITS NUMBER (Bug 155).
 *
 * The chat bubble on the public pages needs no login. Its sessions are numbered 1, 2, 3, and
 * the number alone used to open one: anyone could walk the numbers and read every visitor's
 * messages, write into another visitor's chat, or have its transcript mailed to our team as
 * often as they liked. Each call also ran a model call with no limit, counted nowhere.
 *
 * Here, with no migration:
 *   1. A KEY PER SESSION, signed by the server (an HMAC of the session's number under the
 *      server's own secret, with a purpose prefix so it is good for nothing else). Starting a
 *      chat returns it; reading, writing and asking for a person need it. A session opened
 *      before this has no key in any browser, so only our team reads it (the staff procedures).
 *   2. LIMITS by the caller's address and by the session itself.
 *   3. A LIMIT ON MODEL SPEND: every call is counted under the feature "visitor_chat", and past
 *      the day's limit the visitor is offered a person and no model call is made.
 *
 * Plan: Next Phase - Planning Phase/PLAN-bug-155-visitor-chat-open-to-anyone.md
 */
import { createHmac, timingSafeEqual } from "crypto";
import { and, gte, like, sql } from "drizzle-orm";
import { aiUsage } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { makeLimiter } from "./_core/rateLimit";
import { TEAM_ZONE, wallClockToUtc } from "./timezone";

/** The feature every visitor-chat model call is counted under (the usage rows, and /staff). */
export const VISITOR_CHAT_FEATURE = "visitor_chat";

// ── The key ──────────────────────────────────────────────────────────────────────

const digest = (sessionId: number) => createHmac("sha256", ENV.jwtSecret).update(`visitor-chat-session:${sessionId}`).digest();
/**
 * The server's own secret, or no key at all: with JWT_SECRET unset in production the secret
 * would be a string printed in this repository and anyone could work a key out; an empty one is
 * no secret at all. Then no key opens anything (the chat fails closed) until the secret is set.
 */
const secretIsOurs = (): boolean => ENV.jwtSecret.trim().length > 0 && !(process.env.NODE_ENV === "production" && ENV.jwtSecret === "dev-secret-change-in-production");

/** The key of one session: what starting a chat hands back, and nothing else can make. */
export function sessionKey(sessionId: number): string {
  return digest(sessionId).toString("base64url");
}

/** True only for this session's own key. Compared in constant time; anything else is false. */
export function keyOpens(sessionId: unknown, key: unknown): boolean {
  if (!secretIsOurs()) return false;
  if (typeof sessionId !== "number" || !Number.isInteger(sessionId) || sessionId <= 0) return false;
  if (typeof key !== "string" || key.length < 20 || key.length > 100) return false;
  let given: Buffer;
  try { given = Buffer.from(key, "base64url"); } catch { return false; }
  const want = digest(sessionId);
  return given.length === want.length && timingSafeEqual(given, want);
}

// ── The limits ───────────────────────────────────────────────────────────────────

const HOUR = 60 * 60_000;
/** By the caller's address, each hour: chats started, messages sent, people asked for. */
export const startsByAddress = makeLimiter(6, HOUR);
export const messagesByAddress = makeLimiter(60, HOUR);
export const handoffsByAddress = makeLimiter(4, HOUR);
/**
 * FOR EVERYONE TOGETHER, each hour: limits no caller can choose their way around. The address
 * is read from headers, and where an edge passes a caller's own header through, a script can
 * be a new address on every call (rateLimit.ts says so). These hold whatever it sends: so many
 * chats started, so many hand-off emails, so many model replies, across all visitors.
 */
export const startsInAll = makeLimiter(120, HOUR);
export const handoffsInAll = makeLimiter(20, HOUR);
export const modelRepliesInAll = makeLimiter(300, HOUR);
const ALL = "all";
export const mayStart = (address: string): boolean => startsByAddress.allow(address) && startsInAll.allow(ALL);
export const mayHandOff = (address: string): boolean => handoffsByAddress.allow(address) && handoffsInAll.allow(ALL);
/** In one session, in all: what a visitor may write, and how many replies the model gives. */
export const MAX_VISITOR_MESSAGES = 60;
export const MAX_MODEL_REPLIES = 30;
/** What a visitor may type. */
export const MAX_MESSAGE_CHARS = 2000;
export const MAX_NAME_CHARS = 80;
export const MAX_EMAIL_CHARS = 254;

/** Said in place of a model reply once a limit is reached. Fixed words; offers a person. */
export const NO_MORE_REPLIES =
  "I can't answer more here just now. Press \"Talk to a human\" below and our team will write back to you by email.";
/** Said when an address has sent too much in the hour. */
export const TOO_MANY = "That is a lot of messages in a short time. Please wait a little and try again, or press \"Talk to a human\".";
/** Said when one chat has reached its length: waiting does not lift it, a new chat does. */
export const CHAT_FULL = "This chat has reached its length. Press \"Talk to a human\", or reload the page to start a new one.";
/** Said when the chat cannot be opened: closed by our team, or opened by a page loaded before the key existed. */
export const CHAT_GONE = "This chat is no longer open. Reload the page to start a new one.";

// ── The day's model spend ────────────────────────────────────────────────────────

/** The most the visitor chat may spend on model calls in one Pacific day (VISITOR_CHAT_DAILY_USD, default 2). */
export const visitorChatDailyUsd = (): number => { const n = Number(process.env.VISITOR_CHAT_DAILY_USD); return Number.isFinite(n) && n > 0 ? n : 2; };

/** The first instant of today in Pacific time. */
export function pacificDayStart(now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TEAM_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return wallClockToUtc(get("year"), get("month"), get("day"), 0, 0, TEAM_ZONE);
}

let spendKept: { at: number; usd: number } | null = null;
const SPEND_KEEP_MS = 60_000;

/** What the visitor chat has spent on model calls today, from our own usage rows. Null when it cannot be read. */
export async function visitorChatSpentToday(now = Date.now()): Promise<number | null> {
  if (spendKept && now - spendKept.at < SPEND_KEEP_MS) return spendKept.usd;
  try {
    const db = await getDb();
    if (!db) return null;
    const [row] = await db.select({ micros: sql<string>`coalesce(sum(${aiUsage.costMicros}), 0)` }).from(aiUsage)
      .where(and(like(aiUsage.feature, `${VISITOR_CHAT_FEATURE}%`), gte(aiUsage.createdAt, pacificDayStart(new Date(now)))));
    const usd = Number(row?.micros ?? 0) / 1e6;
    if (!Number.isFinite(usd)) return null;
    spendKept = { at: now, usd };
    return usd;
  } catch {
    return null;
  }
}

/**
 * May the model answer this visitor now? Not past the day's spend, and not past this session's
 * own replies. A read of the usage rows that fails stops nobody: the limits by address and by
 * session still hold, and so does the hourly count of replies for everyone together.
 */
export async function modelMayAnswer(repliesSoFar: number): Promise<boolean> {
  if (repliesSoFar >= MAX_MODEL_REPLIES) return false;
  const spent = await visitorChatSpentToday();
  if (spent != null && spent >= visitorChatDailyUsd()) return false;
  // Counted last, and for everyone together: the day's spend is read a minute late from rows
  // written a few seconds late, and can fail to be read at all. This count needs neither.
  return modelRepliesInAll.allow(ALL);
}

// ── What goes in the hand-off email ──────────────────────────────────────────────

/** Text made safe to sit inside markup: a visitor's words are never live in our inbox. */
export const escapeMarkup = (s: string): string =>
  // parse-only: HTML/JSON escaping
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A visitor's name as it may sit in a subject line: one line, no control characters, short. */
export const nameForSubject = (s: string | null | undefined): string => {
  // parse-only: whitespace / typography
  const t = Array.from(String(s ?? "")).map((ch) => (ch >= " " && ch !== "\u007f" ? ch : " ")).join("").replace(/\s+/g, " ").trim().slice(0, 60);
  return t || "Anonymous";
};

/** The hand-off email's body as markup: every line escaped, line breaks kept. */
export const transcriptAsMarkup = (text: string): string =>
  // parse-only: HTML/JSON escaping
  `<div style="font-family:sans-serif;max-width:600px;margin:0 auto">${escapeMarkup(text).replace(/\n/g, "<br>")}</div>`;
