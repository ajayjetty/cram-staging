/**
 * THE MODEL KEY'S CREDIT, AND EACH ACCOUNT'S MONTHLY SPEND (Bug 124 part 2, Cost 10).
 *
 * 09-30 18:14: the key's limit ran out, every account went silent for anything that needs the
 * model, nothing had warned us, and the reply's "we have been told" told nobody. Three things
 * here, and no model call in any of them:
 *
 *   1. THE KEY'S CREDIT, read from the provider on a timer and shown in /staff. Low and empty
 *      are sent to our team: an email to support and a push to our own phones.
 *   2. AN OUTAGE TELLS US, the same two ways, so "we have been told" is true.
 *   3. EACH BUSINESS'S MODEL SPEND THIS PERIOD, from our own usage rows, against a cap
 *      ($49 unless MODEL_CAP_USD says otherwise). The period is a calendar month in Pacific
 *      time, or a calendar day when MODEL_CAP_PERIOD=day (the owner, 10-16: "limit per day
 *      spend to $20 and stop at that"). At 80% we are told. At the cap the account's turn says
 *      so plainly and runs nothing, and we are told; our team lifts it from /staff for that
 *      period. MODEL_CAP_MODE=alert only tells us and never stops an account.
 *
 * Nothing here needs a migration: a warning that went out and a cap that was lifted are rows
 * in the activity log. The cap is the same for every account; a lift is ours, per account.
 */
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { inList } from "./inList";
import { activityLogs, aiUsage } from "../drizzle/schema";
import { getAllUsers, getDb, insertActivityLog } from "./db";
import { sendPushToUsers } from "./push";
import { backgroundWriteFailed, optionalRead } from "./notRead";
import { TEAM_ZONE, wallClockToUtc } from "./timezone";
import { outsideScope } from "./tenant";
import { tellsLive } from "./live";
import { currentUsage } from "./_core/usageScope";

/** Our team's month: a calendar month in Pacific time, as the cost views count days. */
const TEAM_TZ = TEAM_ZONE;
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── Telling our team ─────────────────────────────────────────────────────────────

const told = new Map<string, number>();
const TOLD = "team_told";
/** After a telling that reached nobody (no email accepted, no phone took the push), try again this soon. */
const RETRY_MS = 10 * 60_000;

/** This module's own alarms: only from production (live.ts says why). */
const tellLive = (kind: string, title: string, body: string, everyMs: number, opts: TellOpts = {}): Promise<boolean> =>
  tellsLive() ? tellTeam(kind, title, body, everyMs, opts) : Promise.resolve(false);

/** `email` false: no email; `emailBody`: the email's words when they say more than the phone may (the push keeps `body`). */
type TellOpts = { email?: boolean; emailBody?: string };

/**
 * Tell our team once per `everyMs` for one `kind`: an email to support and a push to the
 * phones of our own people (each superadmin login's own phones). The activity log holds what went,
 * so a restart does not send it again. Never throws.
 */
export async function tellTeam(kind: string, title: string, body: string, everyMs: number, opts: TellOpts = {}): Promise<boolean> {
  // Our own log rows (no business) and our own people's phones: outside any account's wall.
  return outsideScope(() => tellTeamNow(kind, title, body, everyMs, opts));
}

async function tellTeamNow(kind: string, title: string, body: string, everyMs: number, opts: TellOpts = {}): Promise<boolean> {
  try {
    const now = Date.now();
    const before = told.get(kind) ?? 0;
    if (now - before < everyMs) return false;
    // Marked at once, before anything is awaited: six of the same error arriving together used
    // to all pass this check and all tell (found by review, 10-01).
    told.set(kind, now);
    // What the log remembers across a restart. A read that fails (the database is down) does
    // not stop the telling: the email needs no database, and an alarm about an outage must go.
    const last = await (async () => {
      const db = await getDb();
      if (!db) return null;
      const [row] = await db.select({ at: activityLogs.createdAt }).from(activityLogs)
        .where(and(isNull(activityLogs.businessId), eq(activityLogs.action, TOLD), eq(activityLogs.actorName, kind.slice(0, 255))))
        .orderBy(desc(activityLogs.createdAt)).limit(1);
      return row ?? null;
    })().catch((e) => optionalRead("when the team was last told (the alarm goes anyway)", e));
    if (last && now - new Date(last.at).getTime() < everyMs) { told.set(kind, new Date(last.at).getTime()); return false; }
    console.error(`[Team] ${title}: ${body}`);
    // The push and the email go together, neither waiting on the other.
    const push = (async (): Promise<number> => {
      // THE PHONES OF EACH SUPERADMIN LOGIN, BY THE LOGIN (10-26: the push went only through an account the superadmin login
      // holds; the one superadmin login holds none, so no phone was ever asked, and every alarm logged "nobody was reached").
      const users = ((await getAllUsers().catch((e) => optionalRead("the staff list for a team push", e))) ?? []) as Array<{ id: number; isSuperAdmin?: boolean | null }>;
      const staff = users.filter((x) => x.isSuperAdmin === true).map((x) => x.id);
      return Number(await sendPushToUsers(staff, { title, body: body.slice(0, 180), data: { tab: "chat" } }).catch((e) => backgroundWriteFailed("a team push", e))) || 0;
    })();
    const phones = push.then((n) => n > 0).catch((e) => optionalRead("the team push", e) ?? false);
    const mailed = opts.email !== false
      ? import("./sendDoor").then((d) => d.sendOwnMail({ kind: "team" }, { subject: `[Cram] ${title}`, text: opts.emailBody ?? body })).then((r) => (r as { success?: boolean } | undefined)?.success !== false).catch((e) => optionalRead("the team email", e) ?? false)
      : Promise.resolve(false);
    // "Told" is only what reached someone. An email the sender refused and a push no phone took
    // used to be written down as told and held for the whole window (a month, for the 80%
    // warning), while "We have been told" was said to the owner (found by review, 10-01).
    // Written as soon as EITHER has gone, not after both: a crash allows four seconds, and a
    // slow email must not leave the alarm unrecorded for the next start to send again.
    const reached = (p: Promise<boolean>) => p.then((ok) => (ok ? true : Promise.reject(new Error("not reached"))));
    const someone = await Promise.any([reached(phones), reached(mailed)]).catch((e) => optionalRead("a phone or the email for the team alarm", e) ?? false);
    if (!someone) {
      console.error(`[Team] nobody was reached for "${kind}": no phone took the push and no email went. Trying again in ten minutes.`);
      told.set(kind, now - everyMs + Math.min(RETRY_MS, everyMs));
      return false;
    }
    await insertActivityLog({ businessId: null, actorType: "ai", actorId: 0, actorName: kind.slice(0, 255), action: TOLD, details: `${title}\n${body}` } as never).catch((e) => backgroundWriteFailed("the activity log line (TOLD)", e));
    await Promise.all([phones, mailed]);
    return true;
  } catch (e) {
    console.error("[Team] could not tell the team:", (e as Error)?.message);
    return false;
  }
}

// ── The key's credit ─────────────────────────────────────────────────────────────

export type Credit =
  | { readable: true; provider: string; keyLimit: number | null; keyUsed: number | null; keyLeft: number | null; accountLeft: number | null; readAt: number }
  | { readable: false; why: string; readAt: number };

/** Below this many dollars left, we are warned (MODEL_CREDIT_LOW_USD, default 10). */
export const lowUsd = (): number => { const n = Number(process.env.MODEL_CREDIT_LOW_USD); return Number.isFinite(n) && n > 0 ? n : 10; };
/** At or below this, the key is as good as empty: one turn costs more. */
const EMPTY_USD = 0.5;


/**
 * The model key's balance. Every model call goes to Claude's own service (10-05), which gives no
 * balance to read, so this says so and never guesses; each account's spend is read from its own
 * usage rows instead. The key itself is never logged or returned.
 */
export async function readCredit(_fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Credit> {
  if (!(process.env.ANTHROPIC_API_KEY ?? "").trim()) return { readable: false, why: "no Claude key is set (ANTHROPIC_API_KEY)", readAt: now };
  return { readable: false, why: "every model call goes to Claude's own service, which gives no balance to read; watch each account's spend below", readAt: now };
}

/** What is left to spend: the smaller of the key's own limit and the whole account's balance. */
export function creditLeft(c: Credit): number | null {
  if (!c.readable) return null;
  const xs = [c.keyLeft, c.accountLeft].filter((x): x is number => x != null);
  return xs.length ? Math.min(...xs) : null;
}

export function creditLevel(c: Credit, low = lowUsd()): "ok" | "low" | "empty" | "unknown" {
  const left = creditLeft(c);
  if (left == null) return "unknown";
  return left <= EMPTY_USD ? "empty" : left < low ? "low" : "ok";
}

let lastCredit: Credit | null = null;
const READ_EVERY_MS = 10 * 60_000;

/** The timer's check: read the balance and keep it for /staff. Claude's service gives none to read (10-05). */
export async function checkCredit(fetchFn: typeof fetch = fetch): Promise<Credit> {
  const c = await readCredit(fetchFn);
  lastCredit = c;
  return c;
}

/** The balance for /staff: the timer's last reading, read again when it is more than ten minutes old. */
export async function creditNow(): Promise<Credit> {
  if (lastCredit && Date.now() - lastCredit.readAt < READ_EVERY_MS) return lastCredit;
  return checkCredit();
}

let lastTick = 0;
/** From the scheduler's minute tick: the balance every ten minutes. Never throws. */
export async function creditTick(now = Date.now()): Promise<void> {
  if (now - lastTick < READ_EVERY_MS) return;
  lastTick = now;
  await checkCredit().catch((e) => console.error("[Credit] check failed:", (e as Error)?.message));
}

/** A turn the model could not answer: our phones are told (the outage email already goes, chatRouter.ts). */
export async function tellTeamOfOutage(businessId: number, bizName: string, why: string): Promise<void> {
  await tellLive(`outage:${businessId}`, `The model failed for ${bizName}`, `A turn for ${bizName} (account ${businessId}) could not reach the model, and the owner was told we know. Reason: ${why.slice(0, 400)}`, 60 * 60_000, { email: false });
  // A refusal for want of credit is every account's outage: read the balance now, not in ten minutes.
  void checkCredit().catch((e) => optionalRead("the model credit balance", e));
}

/**
 * A turn that ended unfinished for OUR reason (a tool asked for an id, a call was refused): not
 * an outage, and never said as one. It used to go out as "the model failed ... could not reach
 * the model", which was untrue, and it used up that account's one outage alarm for the hour
 * (found by review, 10-01). The phones get the account and where to read the turn; Claude's
 * note about what the owner asked stays in the email and the log, off the lock screen.
 */
export async function tellTeamOfOwnTrouble(businessId: number, bizName: string, note: string): Promise<void> {
  // ONE TELLING, THE EMAIL AND THE PUSH TOGETHER (10-26: the email went from chatRouter on its own and this push was told
  // "email: false", so a telling whose email had gone was logged as reaching nobody). Claude's note is in the email only.
  const said = `A turn for ${bizName} (account ${businessId}) ended unfinished for our own reason: a tool asked for an id or refused a call. The model answered; this is ours to fix.`;
  await tellLive(`unfinished:${businessId}`, `A turn for ${bizName} ended unfinished`, `${said} Read the turn in /staff.`, 60 * 60_000,
    { emailBody: `${said}\n\nClaude's note: ${note}\n\nRead the turns with: pnpm chat:trace ${businessId}` });
}

// ── Each business's spend this month, and the cap ────────────────────────────────

/** The cap on one business's model spend in one period, in dollars (MODEL_CAP_USD, default 49). */
export const capUsd = (): number => { const n = Number(process.env.MODEL_CAP_USD); return Number.isFinite(n) && n > 0 ? n : 49; };
/** MODEL_CAP_MODE=alert: we are told at 80% and at the cap, and no account is stopped. */
export const stops = (): boolean => (process.env.MODEL_CAP_MODE ?? "").trim().toLowerCase() !== "alert";
/** The period the cap counts over: "day" (a Pacific calendar day) or "month" (the default). */
export type CapPeriod = "day" | "month";
export const capPeriod = (): CapPeriod => ((process.env.MODEL_CAP_PERIOD ?? "").trim().toLowerCase() === "day" ? "day" : "month");
/**
 * Whose spend the cap counts: "account" (each business on its own, the default) or "platform"
 * (every account's model spend together, rows with no business too; the owner, 10-16: "$20
 * total, meaning the tester, the realtor and me combined, can use 20 bucks a day").
 */
export type CapScope = "account" | "platform";
export const capScope = (): CapScope => ((process.env.MODEL_CAP_SCOPE ?? "").trim().toLowerCase() === "platform" ? "platform" : "account");
const WARN_AT = 0.8;
const LIFTED = "model_cap_lifted";
const PLATFORM_LIFTED = "model_cap_lifted_platform";

/** The calendar month now, in Pacific time: its key ("2026-10") and its first instant. */
export function monthOf(now: Date = new Date()): { key: string; start: Date } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TEAM_TZ, year: "numeric", month: "2-digit" }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  return { key: `${y}-${String(m).padStart(2, "0")}`, start: wallClockToUtc(y, m, 1, 0, 0, TEAM_TZ) };
}

/** The calendar day now, in Pacific time: its key ("2026-10-16") and its first instant (midnight). */
export function dayOf(now: Date = new Date()): { key: string; start: Date } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TEAM_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  return { key: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, start: wallClockToUtc(y, m, d, 0, 0, TEAM_TZ) };
}

/** The period the cap counts now: a day or a month, by MODEL_CAP_PERIOD. */
export function periodOf(now: Date = new Date(), period: CapPeriod = capPeriod()): { period: CapPeriod; key: string; start: Date } {
  return { period, ...(period === "day" ? dayOf(now) : monthOf(now)) };
}

/** `month` is the period's key ("2026-10" or "2026-10-16"); the name is kept for the screens that read it. */
export type CapState = { spentUsd: number; capUsd: number; lifted: boolean; pct: number; over: boolean; warn: boolean; month: string; period: CapPeriod };

/** Where a spend stands against a cap. Pure. */
export function capStateOf(spentUsd: number, cap: number, lifted: boolean, month: string, period: CapPeriod = "month"): CapState {
  const pct = cap > 0 ? spentUsd / cap : 0;
  return { spentUsd, capUsd: cap, lifted, pct, over: pct >= 1, warn: pct >= WARN_AT && pct < 1, month, period };
}

/**
 * The cap our team set for these businesses this period, when one was lifted: the newest per
 * business. A month's lift is written {month, capUsd} (as before 10-16), a day's {day, capUsd}.
 */
async function liftsFor(businessIds: number[], month: { period: CapPeriod; key: string; start: Date }): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const db = await getDb();
  if (!db || !businessIds.length) return out;
  const rows = await db.select({ businessId: activityLogs.businessId, details: activityLogs.details })
    .from(activityLogs)
    .where(and(inList(activityLogs.businessId, businessIds), eq(activityLogs.action, LIFTED), gte(activityLogs.createdAt, month.start)))
    .orderBy(desc(activityLogs.createdAt));
  for (const r of rows) {
    if (r.businessId == null || out.has(r.businessId)) continue;
    if (r.details == null) continue; // Rule 4: a row with no details on file is not a lift
    try {
      const d = JSON.parse(r.details) as { month?: string; day?: string; capUsd?: number };
      // A lift only ever raises: a figure under the standing cap (typed by mistake, or the
      // standing cap raised since) leaves the standing cap, never a lower one.
      if (d[month.period] === month.key && typeof d.capUsd === "number" && d.capUsd > capUsd()) out.set(r.businessId, d.capUsd);
    } catch { /* a row we did not write this way: not a lift */ }
  }
  return out;
}

/** Each business's spend this period (every usage row of the business: turns and jobs) against its cap, in one grouped read. */
export async function capsFor(businessIds: number[], now: Date = new Date()): Promise<Map<number, CapState>> {
  const out = new Map<number, CapState>();
  const db = await getDb();
  if (!db || !businessIds.length) return out;
  const month = periodOf(now);
  const [spent, lifts] = await Promise.all([
    db.select({ businessId: aiUsage.businessId, micros: sql<string>`coalesce(sum(${aiUsage.costMicros}), 0)` })
      .from(aiUsage).where(and(inList(aiUsage.businessId, businessIds), gte(aiUsage.createdAt, month.start))).groupBy(aiUsage.businessId),
    liftsFor(businessIds, month),
  ]);
  const byBiz = new Map(spent.map((r) => [r.businessId as number, Number(r.micros) / 1e6]));
  for (const id of businessIds) out.set(id, capStateOf(byBiz.get(id) ?? 0, lifts.get(id) ?? capUsd(), lifts.has(id), month.key, month.period));
  return out;
}

const capCache = new Map<number, { at: number; state: CapState }>();
const CAP_CACHE_MS = 60_000;

/** One business's standing, read at most once a minute: every turn asks. */
export async function capState(businessId: number, now = Date.now()): Promise<CapState | null> {
  const hit = capCache.get(businessId);
  if (hit && now - hit.at < CAP_CACHE_MS) return hit.state;
  const state = (await capsFor([businessId], new Date(now))).get(businessId) ?? null;
  if (state) capCache.set(businessId, { at: now, state });
  return state;
}

/** Said to the owner at the cap. Plain, and true: we are told in the same breath. */
export const OVER_CAP_REPLY =
  "This account has reached this month's limit for the assistant, so I have not done anything. We have been told and will be in touch. Everything already on your account is still here.";
/** Said at a day's cap (the owner's own words, 10-16): no figures, no how. */
export const OVER_DAY_CAP_REPLY = "Today's budget is used up; it comes back tomorrow at midnight.";
/** Said at the whole platform's monthly cap. */
export const OVER_PLATFORM_MONTH_REPLY = "This month's budget is used up; it comes back on the first of next month.";

// ── The whole platform's spend this period (MODEL_CAP_SCOPE=platform) ─────────────

/** Every account's model spend this period together, against the cap or today's lift. Our own rows: outside any account's wall. */
export async function platformCapFor(now: Date = new Date()): Promise<CapState | null> {
  return outsideScope(async () => {
    const db = await getDb();
    if (!db) return null;
    const p = periodOf(now);
    const [[spent], lifts] = await Promise.all([
      db.select({ micros: sql<string>`coalesce(sum(${aiUsage.costMicros}), 0)` }).from(aiUsage).where(gte(aiUsage.createdAt, p.start)),
      db.select({ details: activityLogs.details }).from(activityLogs)
        .where(and(isNull(activityLogs.businessId), eq(activityLogs.action, PLATFORM_LIFTED), gte(activityLogs.createdAt, p.start)))
        .orderBy(desc(activityLogs.createdAt)).limit(1),
    ]);
    let lift: number | null = null;
    try {
      // Rule 4: no lift row, or one with no details on file, is not a lift.
      const details = lifts[0]?.details;
      const d = (details != null ? JSON.parse(details) : {}) as { month?: string; day?: string; capUsd?: number };
      if (d[p.period] === p.key && typeof d.capUsd === "number" && d.capUsd > capUsd()) lift = d.capUsd;
    } catch { /* not a lift */ }
    return capStateOf(Number(spent?.micros ?? 0) / 1e6, lift ?? capUsd(), lift != null, p.key, p.period);
  });
}

let platformCache: { at: number; state: CapState } | null = null;

/** The platform's standing, read at most once a minute: every turn and every job asks. */
export async function platformState(now = Date.now()): Promise<CapState | null> {
  if (platformCache && now - platformCache.at < CAP_CACHE_MS) return platformCache.state;
  const state = await platformCapFor(new Date(now));
  if (state) platformCache = { at: now, state };
  return state;
}

/** Our team told at 80% and at the cap, once per period key. */
function tellPlatform(s: CapState): void {
  const day = s.period === "day";
  const line = `All accounts together have spent ${usd(s.spentUsd)} of the ${usd(s.capUsd)} ${day ? "daily" : "monthly"} model limit for ${s.month} (Pacific).`;
  if (s.over) void tellLive(`capall:${s.month}`, `The platform reached its ${day ? "daily" : "monthly"} model limit`, `${line} ${stops() ? `Every account's chat and the crew's own work are stopped until ${day ? "midnight Pacific" : "the month ends"} or the limit is lifted in /staff.` : "Nothing was stopped (alert only)."}`, 24 * 60 * 60_000);
  else if (s.warn) void tellLive(`capall80:${s.month}`, `The platform is at ${Math.round(s.pct * 100)}% of its ${day ? "daily" : "monthly"} model limit`, line, (day ? 1 : 31) * 24 * 60 * 60_000);
}

/** What a stop at the platform cap says. */
const platformReply = (s: CapState): string => (s.period === "day" ? OVER_DAY_CAP_REPLY : OVER_PLATFORM_MONTH_REPLY);

/** A model call refused because the platform's budget for this period is used up. Its message is the plain sentence. */
export class BudgetUsedUpError extends Error {
  readonly budgetUsedUp = true;
  constructor(message: string) { super(message); this.name = "BudgetUsedUpError"; }
}

/**
 * Is the platform's budget used up for this period, and does that stop work? Only with
 * MODEL_CAP_SCOPE=platform and the mode not alert. A read that fails stops nobody.
 */
export async function budgetUsedUp(): Promise<CapState | null> {
  if (capScope() !== "platform") return null;
  const s = await platformState().catch((e) => optionalRead("the platform's model spend (a cap never stops work on a failed read)", e));
  if (!s) return null;
  tellPlatform(s);
  return s.over && stops() ? s : null;
}

/**
 * THE DOOR EVERY MODEL CALL PASSES (claudeClient.invokeClaude, imageGeneration): with
 * MODEL_CAP_SCOPE=platform, a call is refused with the plain sentence once the platform's budget
 * is used up. An owner's chat turn that began under the budget finishes (turnAllowed stops the
 * next one), so a turn is never cut halfway through its tools.
 */
export async function budgetDoor(): Promise<void> {
  if (capScope() !== "platform") return;
  if (currentUsage().feature === "chat") return;
  const s = await budgetUsedUp();
  if (s) throw new BudgetUsedUpError(platformReply(s));
}

/**
 * Before a turn spends anything: is this business at its cap? At 80% we are told, once a period.
 * At the cap we are told, once a period (once a day at most), and the turn is stopped (unless the mode is alert only).
 * A read that fails stops nobody.
 */
export async function turnAllowed(biz: { id: number; name: string }): Promise<{ allowed: true } | { allowed: false; reply: string }> {
  // The whole platform's cap, when that is the scope: it alone decides (an account's own cap
  // would stop one account that a platform lift had let go on).
  if (capScope() === "platform") {
    const p = await budgetUsedUp();
    if (p) { console.log(`[Cap] biz=${biz.id} stopped: the platform's model budget for ${p.month} is used up`); return { allowed: false, reply: platformReply(p) }; }
    return { allowed: true };
  }
  const s = await capState(biz.id).catch((e) => optionalRead(`account ${biz.id}'s model spend (a cap never stops work on a failed read)`, e));
  if (!s) return { allowed: true };
  const day = s.period === "day";
  const line = `${biz.name} (account ${biz.id}) has spent ${usd(s.spentUsd)} of its ${usd(s.capUsd)} ${day ? "daily" : "monthly"} model limit for ${s.month} (Pacific).`;
  // Keyed by the period's key, so each day (or month) tells afresh.
  if (s.over) {
    void tellLive(`cap:${biz.id}:${s.month}`, `${biz.name} reached its ${day ? "daily" : "monthly"} model limit`, `${line} ${stops() ? `Its chat is stopped until ${day ? "midnight Pacific" : "the month ends"} or the cap is lifted in /staff. Work the crew starts on its own (goal steps, follow-ups) is not stopped and still spends.` : "Nothing was stopped (alert only)."}`, 24 * 60 * 60_000);
    return stops() ? { allowed: false, reply: day ? OVER_DAY_CAP_REPLY : OVER_CAP_REPLY } : { allowed: true };
  }
  if (s.warn) void tellLive(`cap80:${biz.id}:${s.month}`, `${biz.name} is at ${Math.round(s.pct * 100)}% of its ${day ? "daily" : "monthly"} model limit`, line, (day ? 1 : 31) * 24 * 60 * 60_000);
  return { allowed: true };
}

/** A lift at or under what is already spent, or under the standing cap. */
export class LiftTooLow extends Error {
  constructor(public floorUsd: number, public spentUsd: number, who = "this account") {
    super(`Type a figure above ${usd(floorUsd)}: ${who} has spent ${usd(spentUsd)} ${capPeriod() === "day" ? "today" : "this month"} and the standing limit is ${usd(capUsd())}.`);
    this.name = "LiftTooLow";
  }
}

/** Our team raises one business's cap for this period (today, or this month). Logged under the person who did it. */
export async function liftCap(businessId: number, newCapUsd: number, by: { id: number; name?: string | null }, now: Date = new Date()): Promise<CapState | null> {
  const month = periodOf(now);
  // A lift that leaves the account stopped is no lift: refused, with the figure to beat. It
  // used to be saved, and /staff said "may spend $55.00 this month" of an account that had
  // spent $60 and stayed stopped (found by review, 10-01).
  const before = (await capsFor([businessId], now)).get(businessId) ?? null;
  const floor = Math.max(capUsd(), before?.spentUsd ?? 0);
  if (!(newCapUsd > floor)) throw new LiftTooLow(floor, before?.spentUsd ?? 0);
  await insertActivityLog({
    businessId, actorType: "human", actorId: by.id, actorName: (by.name ?? "").slice(0, 255) || null, action: LIFTED,
    details: JSON.stringify({ [month.period]: month.key, capUsd: newCapUsd }),
  } as never);
  capCache.delete(businessId);
  return (await capsFor([businessId], now)).get(businessId) ?? null;
}

/** Our team raises the whole platform's cap for this period (today, or this month). Logged under the person who did it. */
export async function liftPlatformCap(newCapUsd: number, by: { id: number; name?: string | null }, now: Date = new Date()): Promise<CapState | null> {
  const p = periodOf(now);
  const before = await platformCapFor(now);
  const floor = Math.max(capUsd(), before?.spentUsd ?? 0);
  if (!(newCapUsd > floor)) throw new LiftTooLow(floor, before?.spentUsd ?? 0, "all accounts together");
  await outsideScope(() => insertActivityLog({
    businessId: null, actorType: "human", actorId: by.id, actorName: (by.name ?? "").slice(0, 255) || null, action: PLATFORM_LIFTED,
    details: JSON.stringify({ [p.period]: p.key, capUsd: newCapUsd }),
  } as never));
  platformCache = null;
  return platformCapFor(now);
}
