/**
 * WHICH BUSINESS A QUERY IS WORKING FOR (Improvement 36, built with Improvement 43 in mind).
 *
 * Every table has a policy that compares its rows against `current_business_id()`, and the
 * policies bind a role that cannot bypass them (`cram_app`, migration 0003). Something has
 * to say, for each query, "this is business 12, and I am that role". Where that is said is the
 * whole of the safety.
 *
 * It is said INSIDE EACH QUERY'S OWN TRANSACTION:
 *
 *     BEGIN
 *     SET LOCAL ROLE cram_app; SET LOCAL app.business_id = '12'
 *     <the query>
 *     COMMIT
 *
 * LOCAL means "for this transaction only": Postgres itself forgets both at COMMIT or ROLLBACK.
 * So there is nothing to clear, nothing that can stay on a pooled connection for the next
 * request to inherit, and no connection held for the length of a turn. It also survives a
 * transaction pooler, where two statements outside a transaction may land on two different
 * connections (Improvement 43, Bug 28). The earlier design set the business on a connection
 * reserved for the whole request; a turn is a minute long and the pool is five.
 *
 * The app keeps its own login. Code that is not inside a scope (the scheduler, our staff pages,
 * sign-in, a webhook working out whose call it is) runs exactly as it does today. Code inside
 * a scope cannot read or write another account's rows whatever its WHERE clause says.
 *
 * Nested work is covered by AsyncLocalStorage: inside a scope, getDb() and getSql() hand back
 * the scoped handle, so the existing call sites need no edit and cannot reach around it.
 * Work that must cross accounts on purpose (a partner's public details, who on our team to
 * notify) says so with `outsideScope`.
 *
 * Three settings (TENANT_RLS):
 *   off           nothing here runs. Every call is a plain passthrough. Only for debugging on your own machine.
 *   audit         nothing is enforced and every answer is what it is today. Each scoped read is
 *                 also asked through the wall, and each write is first rehearsed through the
 *                 wall in a transaction that is rolled back; a difference or a refusal is
 *                 logged. Run this first: the log is the list of what `on` would change. Its
 *                 only trace is that a rehearsed insert uses up an id, so ids skip while it is on.
 *   on / unset    enforced. This is the default: a server with no setting has the wall up.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { TENANT_ROLE } from "./tenantPolicies";

// The same handle getDb() returns, so a scoped handle is a drop-in for an unscoped one and no
// caller can tell the difference. Written in terms of drizzle rather than getDb because getDb
// consults this module, and the two types would chase each other.
type Db = ReturnType<typeof drizzle>;

export type Scope = {
  businessId: number;
  db: Db;
  /** The scoped client, raw, for the queries drizzle cannot express (the search index). */
  sql: unknown;
  /** Set when `db` is one transaction a piece of work joined (inOneTransaction), not a handle of its own. */
  inTx?: boolean;
};

/** `null` is "deliberately outside any scope" (outsideScope), which is not the same as none. */
const storage = new AsyncLocalStorage<Scope | null>();

/** The scope we are inside, if any. getDb() and getSql() consult this first. */
export function currentScope(): Scope | undefined {
  return storage.getStore() ?? undefined;
}

type TenantMode = "off" | "audit" | "on";

export function tenantMode(): TenantMode {
  const v = (process.env.TENANT_RLS ?? "").trim().toLowerCase();
  // ON UNLESS SOMEONE TURNS IT OFF: an unset or unknown value is "on". Only the exact word "off" (or "audit") changes that.
  return v === "off" ? "off" : v === "audit" ? "audit" : "on";
}

/**
 * WHAT A QUERY SEES WHEN NOBODY SAID WHOSE IT IS (TENANT_UNSCOPED).
 *
 * A query is in one of three states: inside an account's scope, declared to cross accounts on
 * purpose (outsideScope), or neither. "Neither" is a forgotten scope.
 *   nothing   a forgotten scope runs as the restricted role with no account, so it reads no
 *             rows and its writes are refused by the database.
 *   log       it runs as the app, as before, and each caller is written down once.
 *   all       it runs as the app. The behaviour before this setting existed.
 */
type UnscopedMode = "all" | "log" | "nothing";

export function unscopedMode(): UnscopedMode {
  const v = (process.env.TENANT_UNSCOPED ?? "").trim().toLowerCase();
  // NOTHING UNLESS SOMEONE SAYS OTHERWISE: an unset or unknown value is "nothing".
  return v === "all" ? "all" : v === "log" ? "log" : "nothing";
}

/** True inside an account's scope or inside outsideScope. False is a forgotten scope. */
export function scopeDeclared(): boolean {
  return storage.getStore() !== undefined;
}

const seenUndeclared = new Set<string>();

/** Write down, once per caller, a query that ran with no scope and no declaration. */
export function noteUndeclared(): void {
  const frames = (new Error().stack ?? "").split("\n").slice(2)
    .map((l) => l.trim().replace(/^at /, "")) // parse-only: a stack trace line of this program, cut to its file and line
    .filter((l) => !l.includes("node_modules") && !l.includes("node:") && !/server\/(db|tenant)\.ts/.test(l)) // parse-only: a stack trace line of this program, cut to its file and line
    .slice(0, 3).map((l) => l.replace(process.cwd() + "/", "").replace(/^.*\((.*)\)$/, "$1")); // parse-only: a stack trace line of this program, cut to its file and line
  const key = frames.join(" < ");
  if (!key || seenUndeclared.has(key)) return;
  seenUndeclared.add(key);
  const file = process.env.TENANT_UNSCOPED_LOG;
  if (file) appendFileSync(file, key + "\n");
  else console.warn(`[Tenant] a query ran with no account scope and no outsideScope: ${key}`);
}

/**
 * A business id we would accept as a scope. Rejecting the bad ones here rather than letting
 * them reach the database matters: `app.business_id` is a text setting cast to an integer by
 * the policy function, and a value that fails to cast raises inside every policy on every
 * table, which reads as a database outage rather than a bad argument.
 */
function usableBusinessId(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id > 0;
}

// ── The scoped client ────────────────────────────────────────────────────────────

/** A query the driver has built and not yet sent. */
type Pending = PromiseLike<unknown> & {
  values?: () => Pending;
  catch?: (bad: (e: unknown) => unknown) => Promise<unknown>;
  finally?: (done: () => void) => Promise<unknown>;
};
/** What we use of a postgres.js client, or of the transaction it hands to `begin`. */
type Tx = ((strings: TemplateStringsArray, ...values: unknown[]) => Pending) & {
  unsafe: (query: string, args?: unknown[]) => Pending;
};
type Work<T> = (tx: Tx) => T | Promise<T>;
export type Client = Tx & {
  /** `begin(fn)`, or `begin(options, fn)` with the driver's own options text. */
  begin: <T>(a: Work<T> | string, b?: Work<T>) => Promise<unknown>;
  options?: unknown;
};

/**
 * The scope, as two settings Postgres forgets at the end of the transaction.
 *
 * It carries no parameters, on purpose (the review, 10-01): a statement with parameters makes
 * the driver ask the database to describe it first and hold the work back until it has
 * answered, so "one trip" was three. Written out, it goes in the same trip as the work. The
 * role is our own constant and the id is checked to be a positive whole number before it
 * reaches here; nothing else is ever put in this text. SET LOCAL takes no snapshot, so a
 * transaction that sets its own isolation level can still do so after it.
 */
const readOnly = new AsyncLocalStorage<true>();
/** Work whose every scoped query runs in a read-only transaction: the database itself refuses a write (turnIntent.ts). */
export function readOnlyWork<T>(fn: () => Promise<T>): Promise<T> {
  return readOnly.run(true, fn);
}

/**
 * What a read itself leaves, none of it a record of his: the conversation's feed, the running turn's state, and which rows a list
 * showed (so "the second one" can be resolved). Only a single statement that writes one of these goes unlocked.
 */
const TURN_BOOKKEEPING: ReadonlySet<string> = new Set(["chatMessages", "dashboardFeed", "jobs", "shownListRows"]);
function isTurnBookkeeping(query: string): boolean {
  const table = query.match(/^\s*(?:insert\s+into|update|delete\s+from)\s+"?(\w+)"?/i)?.[1]; // parse-only: the target table of SQL our own code wrote
  return !!table && TURN_BOOKKEEPING.has(table);
}

function scopeSql(businessId: number | null, query?: string): string {
  const lock = readOnly.getStore() && !(query && isTurnBookkeeping(query)) ? "; SET LOCAL transaction_read_only = on" : "";
  return `${scopeOf(businessId)}${lock}`;
}

function scopeOf(businessId: number | null): string {
  // No account at all: the restricted role alone. Every policy compares against an account that is not there.
  if (businessId === null) return `SET LOCAL ROLE ${TENANT_ROLE}`;
  if (!usableBusinessId(businessId)) throw new Error(`Refusing to scope the database to ${JSON.stringify(businessId)}`);
  return `SET LOCAL ROLE ${TENANT_ROLE}; SET LOCAL app.business_id = '${businessId}'`;
}

/**
 * One piece of work in its own scoped transaction. The scope and the work are issued together,
 * so they ride one trip to the database between BEGIN and COMMIT. If the scope itself fails
 * (the role is missing), that is the error reported, not the "transaction is aborted" the work
 * then gets.
 */
function inScopedTx<T>(real: Client, businessId: number | null, work: (tx: Tx) => PromiseLike<T>, query?: string): Promise<T> {
  return real.begin(async (tx) => {
    // The driver sends a query when it is first awaited, so the scope is awaited HERE, before
    // the work is even built: whatever the work does, the scope reaches the database first.
    // (Found by a test: a rehearsed write was awaited inside the work and went out ahead of it.)
    const scope = new Promise<unknown>((ok, bad) => { tx.unsafe(scopeSql(businessId, query)).then(ok, bad); });
    const result = work(tx);
    const [s, r] = await Promise.allSettled([scope, result]);
    if (s.status === "rejected") throw s.reason;
    if (r.status === "rejected") throw r.reason;
    return r.value;
  }) as Promise<T>;
}

const isTemplate = (v: unknown): v is TemplateStringsArray => Array.isArray(v) && Array.isArray((v as { raw?: unknown }).raw);

/** What a statement is, by its first word. This reads SQL the code wrote, nobody's words. */
function statementKind(query: string): "read" | "write" | "other" {
  const head = query.trimStart().slice(0, 12).toLowerCase();
  if (head.startsWith("select") || head.startsWith("with")) return "read";
  if (head.startsWith("insert") || head.startsWith("update") || head.startsWith("delete")) return "write";
  return "other";
}
export const isRead = (query: string): boolean => statementKind(query) === "read";

type AuditNote = (line: { businessId: number | null; query: string; today: number; walled: number | null; error?: string }) => void;

/** The same line once an hour at most: an audit that repeats itself buries what it found. */
const said = new Map<string, number>();
const logAudit: AuditNote = (l) => {
  const q = l.query.replace(/\s+/g, " ").slice(0, 300); // parse-only: whitespace tidy
  const key = `${l.error ? "refuse" : "change"}:${q}`;
  const now = Date.now();
  if (now - (said.get(key) ?? 0) < 3_600_000) return;
  if (said.size > 2_000) said.clear();
  said.set(key, now);
  const what = statementKind(l.query) === "write" ? "write" : "read";
  console.warn(l.error
    ? `[Tenant audit] biz=${l.businessId} the wall would refuse this ${what} (${l.error}): ${q}`
    : `[Tenant audit] biz=${l.businessId} the wall would change this ${what}: ${l.today} rows today, ${l.walled} through the wall: ${q}`);
};

/** Thrown inside a rehearsal to roll it back, carrying how many rows it touched. */
class Rehearsed { constructor(readonly rows: number) {} }

/** Rows a result holds or a statement touched: the driver's own count, or the list's length. */
const rowsOf = (v: unknown): number => {
  const n = (v as { count?: unknown } | null)?.count;
  return typeof n === "number" ? n : Array.isArray(v) ? v.length : 0;
};

/**
 * A client that looks like the real one to drizzle and to the raw callers, and sends every
 * query through its own scoped transaction.
 *
 * drizzle uses three things: `unsafe(query, params)` (awaited, or `.values()` then awaited),
 * `begin(fn)` for a transaction, and `options`. The raw callers use the template tag, with
 * fragments inside it. Nothing is sent until a query is awaited, as with the real client.
 *
 * `audit`: the query runs on the real client and its answer is returned unchanged; a read is
 * then also run through the wall and a different row count is noted.
 */
export function scopedClient(real: Client, businessId: number | null, opts: { audit?: boolean; note?: AuditNote } = {}): Client {
  if (businessId !== null && !usableBusinessId(businessId)) throw new Error(`Refusing to scope the database to ${JSON.stringify(businessId)}`);
  const note = opts.note ?? logAudit;

  const why = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200);

  /**
   * AUDIT. The answer returned is always today's. A read is also asked through the wall,
   * after, off to the side. A write is first rehearsed through the wall in a transaction that
   * is rolled back, so it is never applied twice. Anything else runs as it does today.
   */
  const audited = async (query: string, today: () => PromiseLike<unknown>, walled: (tx: Tx) => PromiseLike<unknown>): Promise<unknown> => {
    const kind = statementKind(query);
    if (kind === "other") return today();
    if (kind === "read") {
      const now = await today();
      // The second asking is rolled back as a rehearsed write is: a statement that begins as a
      // read and changes something (a WITH that inserts) must not be applied twice (the review).
      void inScopedTx(real, businessId, async (tx) => { throw new Rehearsed(rowsOf(await walled(tx))); }).catch((e) => {
        if (e instanceof Rehearsed) { if (e.rows !== rowsOf(now)) note({ businessId, query, today: rowsOf(now), walled: e.rows }); }
        else note({ businessId, query, today: rowsOf(now), walled: null, error: why(e) });
      });
      return now;
    }
    let rehearsed: number | null = null;
    let refusal: string | null = null;
    await inScopedTx(real, businessId, async (tx) => { throw new Rehearsed(rowsOf(await walled(tx))); })
      .catch((e) => { if (e instanceof Rehearsed) rehearsed = e.rows; else refusal = why(e); });
    const now = await today();
    if (refusal) note({ businessId, query, today: rowsOf(now), walled: null, error: refusal });
    else if (rehearsed !== rowsOf(now)) note({ businessId, query, today: rowsOf(now), walled: rehearsed });
    return now;
  };

  const unsafe = (query: string, args?: unknown[]): Pending => {
    let asValues = false;
    let started: Promise<unknown> | null = null;
    const send = (c: Tx): PromiseLike<unknown> => {
      const q = c.unsafe(query, args);
      return asValues && q.values ? q.values() : q;
    };
    const run = (): Promise<unknown> => {
      if (started) return started;
      started = opts.audit ? audited(query, () => send(real), send) : inScopedTx(real, businessId, send, query);
      return started;
    };
    const pending: Pending = {
      values() { asValues = true; return pending; },
      then: (ok, bad) => run().then(ok, bad),
      catch: (bad) => run().catch(bad),
      finally: (done) => run().finally(done),
    };
    return pending;
  };

  const tag = (first: unknown, ...rest: unknown[]): unknown => {
    // Not a template: a helper (an identifier, a list of values). The real client builds it.
    if (!isTemplate(first)) return (real as unknown as (...a: unknown[]) => unknown)(first, ...rest);
    // The real, unsent query: it must stay one, so it can be used as a fragment of another.
    const q = real(first, ...rest) as unknown as Record<string, unknown> & { strings?: readonly string[] };
    let started: Promise<unknown> | null = null;
    const text = first.join("?");
    const run = (): Promise<unknown> => {
      if (started) return started;
      const send = (c: Tx) => c(first, ...rest);
      started = opts.audit ? audited(text, () => send(real), send) : inScopedTx(real, businessId, send, text);
      return started;
    };
    // Awaiting it must never send it on the unscoped pool: every way of starting it is ours.
    q.then = (ok: never, bad: never) => run().then(ok, bad);
    q.catch = (bad: never) => run().catch(bad);
    q.finally = (done: never) => run().finally(done);
    q.execute = () => { void run(); return q; };
    // The driver's other ways of running a query start it on the real pool, outside the wall
    // (the review: forEach handed a scoped caller every account's rows). Nothing uses them
    // today; anything that tries is told, loudly, instead of being let through.
    for (const way of ["forEach", "cursor", "describe", "stream", "values", "raw", "simple", "readable", "writable"] as const) {
      q[way] = () => { throw new Error(`${way}() is not available on a query inside an account's scope (server/tenant.ts). Await the query, or step outside with outsideScope.`); };
    }
    return q;
  };

  const begin = <T>(a: Work<T> | string, b?: Work<T>): Promise<unknown> => {
    const options = typeof a === "string" ? a : null;
    const fn = (typeof a === "function" ? a : b) as Work<T>;
    const scoped: Work<T> = opts.audit
      // A transaction is one unit of work: in audit mode it runs once, as it does today.
      ? fn
      : async (tx) => { await tx.unsafe(scopeSql(businessId)); return fn(tx); };
    return options ? real.begin(options, scoped) : real.begin(scoped);
  };

  // What may be reached on the scoped handle, and nothing else: the two ways a query runs, and
  // the driver's helpers that only BUILD a value. Everything else on the real client (reserve,
  // file, listen, end, subscribe...) would act outside the wall, so it is refused by name.
  const HELPERS = new Set(["options", "json", "array", "typed", "types", "parameters"]);
  return new Proxy(tag as unknown as Client, {
    get(_t, prop) {
      if (prop === "unsafe") return unsafe;
      if (prop === "begin") return begin;
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (HELPERS.has(prop)) {
        const v = (real as unknown as Record<PropertyKey, unknown>)[prop];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(real) : v;
      }
      return () => { throw new Error(`${String(prop)}() is not available inside an account's scope (server/tenant.ts). Step outside with outsideScope if it is meant.`); };
    },
  });
}

// ── Entering and leaving a scope ─────────────────────────────────────────────────

/**
 * Run `fn` with every query inside it scoped to one business. The client is passed in so the
 * sequencing can be tested without a database; `withBusinessScope` is the one callers use.
 */
async function runInScope<T>(
  client: Client,
  businessId: number,
  fn: (db: Db) => Promise<T>,
  opts: { audit?: boolean; note?: AuditNote } = {},
): Promise<T> {
  const sql = scopedClient(client, businessId, opts);
  const db = drizzle(sql as never) as unknown as Db;
  return storage.run({ businessId, db, sql }, () => fn(db));
}

/**
 * The public entry. A plain passthrough while the wall is off, so the call is wired in
 * everywhere now and switched on later. Already inside the same business's scope, it joins it.
 */
export async function withBusinessScope<T>(
  businessId: number,
  fn: (db: Db | null) => Promise<T>,
): Promise<T> {
  const mode = tenantMode();
  // Off: a plain call, as the comment above says. The database is not even looked up: every
  // caller reaches it through getDb() itself, and a timed job or webhook wrapped in a scope must
  // cost nothing with the wall off (Improvement 116).
  if (mode === "off") return fn(null);
  const { getDb, getSql } = await import("./db");
  const inside = currentScope();
  if (inside?.businessId === businessId) return fn(inside.db);
  // One account's work never quietly becomes another's (the review): changing account from
  // inside a scope has to be said, by stepping outside first.
  if (inside) throw new Error(`Already working for business ${inside.businessId}; refusing to switch to ${businessId} inside its scope. Use outsideScope first if this is meant.`);
  // The real client, whatever scope we are in: a scope is never built on top of another.
  const client = (await storage.run(null, () => getSql())) as unknown as Client | null;
  if (!client) return fn(await getDb());
  // TENANT_RLS_DEBUG=1: one line per scope, to see that requests are being scoped at all.
  if (process.env.TENANT_RLS_DEBUG === "1") console.log(`[Tenant] biz=${businessId} scoped (${mode})`);
  return runInScope(client, businessId, fn, { audit: mode === "audit" });
}

/**
 * A webhook's work, once it knows whose it is (Improvement 116). Twilio, Resend and the inbound
 * mail first work out which business a call, text or email is for: that lookup crosses accounts
 * on purpose and runs outside any scope. What follows is that business's, and runs in its scope.
 * When no business matched (an unknown number), there is no account to scope to: it runs as the
 * app, as it always has.
 */
export function withBusinessScopeIf<T>(businessId: number | null | undefined, fn: () => Promise<T>): Promise<T> {
  return usableBusinessId(businessId) ? withBusinessScope(businessId, () => fn()) : fn();
}

/** Said once at start-up when the wall is not off, so the log shows which setting is live. */
export function announceTenantMode(): void {
  const mode = tenantMode();
  if (mode === "on") console.log("[Tenant] the wall is ON: every signed-in request is scoped to its own business in the database.");
  else if (mode === "audit") console.log("[Tenant] the wall is in AUDIT: nothing is enforced; what it would change is logged as [Tenant audit].");
}

/**
 * Work that crosses accounts ON PURPOSE: who on our team to notify, a partner's public name,
 * a count across every account. Inside it, getDb() is the app's own login, as it is today.
 * Each use is a decision, so each has a comment saying why. A passthrough while the wall is off.
 */
export function outsideScope<T>(fn: () => Promise<T>): Promise<T> {
  if (storage.getStore() === null) return fn();
  return storage.run(null, fn);
}

/**
 * A timed job: it looks across every account for work that is due, on purpose. Said once, where
 * the timer fires, so a job is never mistaken for a forgotten scope (TENANT_UNSCOPED). Work it
 * then does for one account should still enter that account's scope.
 */
export function timedJob<T>(fn: () => Promise<T>): Promise<T> {
  return outsideScope(fn);
}

// ── One transaction for several writes ───────────────────────────────────────────

/** What runs once the transaction a piece of work is in has committed (afterCommit). */
const committing = new AsyncLocalStorage<Array<() => void>>();

/** The transaction the current work is inside (inOneTransaction), or undefined. */
export function currentTransaction(): Db | undefined {
  const s = storage.getStore();
  return s?.inTx ? s.db : undefined;
}

/**
 * SEVERAL WRITES AS ONE (entity contracts, the listing slice, 10-17): `fn` runs inside one database transaction, and
 * every getDb() and getSql() inside it, however deep, is that transaction, so a failure anywhere in it leaves none of
 * its rows. Inside a scope already in a transaction it joins that one. The business it is for stays the scope's.
 *
 * A statement that failed inside, its error caught by the work that sent it, leaves the transaction aborted, and
 * Postgres answers COMMIT on it with a rollback that nothing reports. So the transaction is read once before it
 * commits: aborted, that read throws, and the work is said as not done, never as done.
 *
 * What must happen only once the rows are really there (an id handed to whoever asked what was opened, a note of
 * the deal just written) is given to afterCommit, and runs after the commit; on a rollback it never runs.
 */
export async function inOneTransaction<T>(businessId: number, fn: () => Promise<T>): Promise<T> {
  const inside = storage.getStore();
  if (inside?.inTx) return fn();
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { sql: sqlTag } = await import("drizzle-orm");
  const hooks: Array<() => void> = [];
  const out = await db.transaction(async (tx) => {
    // The raw client of this transaction, for the few readers that use it (drizzle's postgres-js transaction keeps it on its session).
    const raw = (tx as unknown as { session: { client: unknown } }).session.client;
    const result = await storage.run({ businessId, db: tx as unknown as Db, sql: raw, inTx: true }, () => committing.run(hooks, fn));
    await tx.execute(sqlTag`select 1`);
    return result;
  });
  for (const h of hooks) h();
  return out;
}

/**
 * A READ BEHIND THE WALL, WHATEVER TENANT_RLS SAYS (listing search, 10-18): `fn` runs in one read-only transaction of its
 * own that has first become the restricted role for this business (the same two settings scopeSql writes), so the
 * database itself returns this business's rows and no other's, as every table's policy says (migrations 0003, 0014,
 * 0016). The role and the rules are on the live database whatever the setting (0016 applied 10-01); the setting decides
 * only whether every OTHER query goes through them. Never inside a write's transaction: becoming the role there would hold
 * for the rest of that write.
 */
export async function readInWall<T>(businessId: number, fn: (db: Db) => Promise<T>): Promise<T> {
  if (!usableBusinessId(businessId)) throw new Error(`Refusing to scope the database to ${JSON.stringify(businessId)}`);
  if (currentTransaction()) throw new Error("readInWall: a walled read runs in a transaction of its own, never inside a write's");
  return outsideScope(async () => {
    const { getDb } = await import("./db");
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const { sql: sqlTag } = await import("drizzle-orm");
    return db.transaction(async (tx) => {
      await tx.execute(sqlTag.raw("SET TRANSACTION READ ONLY"));
      await tx.execute(sqlTag.raw(`SET LOCAL ROLE ${TENANT_ROLE}`));
      await tx.execute(sqlTag.raw(`SET LOCAL app.business_id = '${businessId}'`));
      return fn(tx as unknown as Db);
    });
  });
}

/**
 * WORK THAT RUNS BEHIND A TRANSACTION, NEVER IN IT (a job a change started; 10-19: the report read and the sheet import
 * started by the upload op name inside its change set kept that transaction's handle after it committed, every write went
 * to a finished transaction's connection, and one never came back). `fn` runs with queries of its own, in this business's
 * scope as any job's, and an afterCommit inside it runs at once. Outside a transaction it just runs.
 */
export function outsideTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const s = storage.getStore();
  if (!s?.inTx) return fn();
  return committing.exit(() => storage.run(null, () => withBusinessScopeIf(s.businessId, fn)));
}

/** Runs `fn` once the transaction the current work is in has committed; outside one, now. */
export function afterCommit(fn: () => void): void {
  const q = committing.getStore();
  if (q) q.push(fn);
  else fn();
}
