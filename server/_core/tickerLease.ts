/**
 * ONE TICKER AMONG SEVERAL SERVERS (Improvement 38, step 2).
 *
 * The timed jobs run in every server process: a 60-second tick, guarded by a flag in that
 * process's memory. Two servers are two tickers, and a job that does its work before it
 * stamps it done (the morning briefing) would run twice.
 *
 * With MANY_SERVERS=1 a tick first takes a LEASE, kept in the database: one row that names its
 * holder and when the lease runs out. Only the holder ticks. It renews the lease while a tick
 * runs and gives it up when it stops, so the next server takes over at once on a deploy, and
 * within the lease's length if the holder dies.
 *
 * Not a Postgres advisory lock: that belongs to a connection, and a pooler hands connections
 * out per statement. A row with an expiry needs nothing held between statements.
 *
 * The row lives in `jobs` (kind "ticker", business 0, status "lease"), which every reader of
 * jobs skips: they read by business, and the reaper reads status "running". No migration.
 * One lease per ENVIRONMENT (the host's environment name), so a test server that shares a
 * database never becomes production's ticker, nor the reverse. That case is what
 * SCHEDULER_DISABLED=1 is for; this is for servers of the same deployment.
 *
 * Unset (today): nothing here runs and every server ticks, as before.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { PLACE } from "./place";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export type LeaseDeps = {
  db: () => Promise<Db | null>;
  /** This process. */
  me: string;
  /** The deployment the lease is for. */
  place: string;
  /** How long a lease lasts when it is not renewed. */
  ttlSeconds: number;
};

const rowsOf = (out: unknown): Array<Record<string, unknown>> => (Array.isArray(out) ? out : ((out as { rows?: unknown[] } | null)?.rows ?? [])) as Array<Record<string, unknown>>;

/** Where a claim ended: this process holds the lease, another one does, or it could not be told. */
export type Held = "held" | "other" | "unknown";

export function makeTickerLease(deps: LeaseDeps) {
  const kind = "ticker";
  const label = `ticker:${deps.place}`.slice(0, 240);
  /** This process's own clock, at which the lease it last confirmed stops being trusted. */
  let trustedUntil = 0;
  /** Told to stop: it asks for nothing more. */
  let stopping = false;
  let asking: Promise<Held> | null = null;
  const clock = () => performance.now();
  /** Fifteen seconds before the lease's own end: the two clocks need not agree to the second. */
  const marginMs = Math.min(15_000, (deps.ttlSeconds * 1000) / 4);

  /** The one row for this deployment: the oldest of its kind, so two made at once are still one lease. */
  const theRow = sql`(select min("id") from "jobs" where "kind" = ${kind} and "businessId" = 0 and "label" = ${label})`;

  async function claim(): Promise<Held> {
    const db = await deps.db();
    if (!db) return "unknown";
    const take = () => db.execute(sql`
      update "jobs"
      set "result" = jsonb_build_object('holder', ${deps.me}::text, 'until', extract(epoch from now())::bigint + ${deps.ttlSeconds}::bigint), "startedAt" = now()
      where "id" = ${theRow}
        and ("result"->>'holder' = ${deps.me} or coalesce(("result"->>'until')::bigint, 0) < extract(epoch from now())::bigint)
      returning "id"`);
    if (rowsOf(await take()).length) return "held";
    const exists = rowsOf(await db.execute(sql`select 1 as one from "jobs" where "kind" = ${kind} and "businessId" = 0 and "label" = ${label} limit 1`));
    if (exists.length) return "other";
    // No row yet for this deployment: make it (held by nobody), then try once more.
    await db.execute(sql`
      insert into "jobs" ("businessId", "kind", "label", "status", "result")
      values (0, ${kind}, ${label}, 'lease', jsonb_build_object('holder', '', 'until', 0))`);
    if (!rowsOf(await take()).length) return "other";
    // Two servers may each have made a row in that same moment and each claimed its own. The
    // oldest row is the lease: this one holds it only if that row names it.
    const [oldest] = rowsOf(await db.execute(sql`select "result"->>'holder' as "holder" from "jobs" where "id" = ${theRow}`));
    return oldest?.holder === deps.me ? "held" : "other";
  }

  /**
   * Take the lease, or renew it. True when this process holds it afterwards. False when
   * another holds it, or when the database could not be asked: a server that cannot tell does
   * not START a tick (the jobs need the database anyway).
   */
  async function hold(): Promise<boolean> {
    if (stopping) return false;
    const asked = clock();
    asking = (async (): Promise<Held> => {
      try { return await claim(); }
      catch (e) {
        console.error("[Ticker] could not ask for the lease:", (e as Error)?.message);
        return "unknown";
      }
    })();
    const out = await asking;
    asking = null;
    // Trusted from when it was ASKED, not from when the answer came back.
    if (out === "held" && !stopping) trustedUntil = asked + deps.ttlSeconds * 1000 - marginMs;
    // Another server has it: whatever this one thought it held is over, now.
    if (out === "other") trustedUntil = 0;
    // "unknown" changes nothing: the lease last confirmed still runs to its own end.
    return out === "held";
  }

  /**
   * Does this process still hold a lease it can trust? Asked before each job of a tick, with no
   * trip to the database: true until the lease it last confirmed is about to run out, false
   * the moment a renewal found another holder. A server that stalled past its lease, or whose
   * renewals kept failing, stops here and does not run on beside the new holder.
   */
  function stillHeld(): boolean {
    return !stopping && clock() < trustedUntil;
  }

  /**
   * Give the lease up, if it is this process's. The next server to ask takes it at once. A
   * renewal already on its way is waited for first, so it cannot take the lease back after.
   */
  async function release(): Promise<void> {
    stopping = true;
    trustedUntil = 0;
    try {
      if (asking) await asking.catch(() => "unknown");
      const db = await deps.db();
      if (!db) return;
      await db.execute(sql`
        update "jobs" set "result" = jsonb_build_object('holder', '', 'until', 0)
        where "id" = ${theRow} and "result"->>'holder' = ${deps.me}`);
    } catch { /* it runs out by itself */ }
  }

  return { hold, release, stillHeld };
}

/** A lease lasts three minutes unrenewed: a server that dies is replaced within that. */
export const LEASE_SECONDS = 180;
/** While a tick runs, the lease is renewed this often, so a long tick keeps it. */
export const RENEW_MS = 45_000;

const lease = makeTickerLease({
  db: () => getDb(),
  me: randomUUID(),
  place: PLACE,
  ttlSeconds: LEASE_SECONDS,
});

export const manyServers = (): boolean => process.env.MANY_SERVERS === "1";

/** May this server tick now? Always yes with one server; with several, only the lease's holder. */
export async function mayTick(): Promise<boolean> {
  return manyServers() ? lease.hold() : true;
}

/**
 * Is this server still the one that may run the timed jobs? Asked before each job of a tick.
 * Always yes with one server.
 */
export function stillTicker(): boolean {
  return manyServers() ? lease.stillHeld() : true;
}

/** Keep the lease while a tick runs. Returns what stops the renewing. A no-op with one server. */
export function keepLease(): () => void {
  if (!manyServers()) return () => {};
  const t = setInterval(() => { void lease.hold(); }, RENEW_MS);
  t.unref?.();
  return () => clearInterval(t);
}

/** This server stops ticking (a deploy): the lease is handed on. A no-op with one server. */
export async function giveUpTicker(): Promise<void> {
  if (manyServers()) await lease.release();
}
