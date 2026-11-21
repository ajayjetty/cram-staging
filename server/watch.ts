/**
 * KNOWING WHEN IT IS BROKEN (Improvement 41, the code half).
 *
 * Four things, none of which existed: a health path an outside uptime check can read, a crash
 * that tells our team before the process stops, a server error in a request that tells our
 * team, and a failed deploy that tells our team. The telling is server/modelCredit.ts's
 * tellTeam (a push to our own people's phones, an email to support, once per window, kept in
 * the activity log so a restart does not repeat it).
 */
import { outsideScope } from "./tenant";
import type { Express, Request, Response } from "express";
import { createHash, timingSafeEqual } from "crypto";
import { getSql } from "./db";
import { tellTeam } from "./modelCredit";
import { tellsLive } from "./live";
import { backgroundWriteFailed, optionalRead } from "./notRead";

// Telling is for PRODUCTION only; the rule and its reason are in live.ts.
export { tellsLive };
const tell = (kind: string, title: string, body: string, everyMs: number, opts: { email?: boolean } = {}): Promise<boolean> =>
  tellsLive() ? tellTeam(kind, title, body, everyMs, opts) : Promise.resolve(false);

const MIN = 60_000;
const bootedAt = Date.now();

// ── The health path ──────────────────────────────────────────────────────────────

export type Health = { ok: boolean; db: boolean; upSec: number; commit: string | null;
  /** Whether this instance makes PDFs: the boot check's result (deliverables/pdf.ts checkPdfRenderer), kept; null until it has run. */ pdf: boolean | null;
  /** Which engine turns a Word letter into a PDF here (deliverables/docxPdf.ts docxPdfEngine): its name, or null for none. */ wordEngine: "gotenberg" | "soffice" | null };

/** The PDF renderer's boot check, kept for the health path (the release's live smoke: one read of /api/health). */
let pdfReady: boolean | null = null;
export function notePdfRenderer(ok: boolean): void { pdfReady = ok; }

const DB_WAIT_MS = 3_000;
/** One answer serves every asker for ten seconds: a pinger must not use up the connections. */
const KEEP_MS = 10_000;
let kept: { at: number; db: boolean } | null = null;
let checking: Promise<boolean> | null = null;

async function pingDb(): Promise<boolean> {
  // Asks the database nothing about any account: it only checks that it answers.
  const sql = await outsideScope(() => getSql());
  if (!sql) return false;
  await sql`select 1`;
  return true;
}

/** True when the database answers inside `waitMs`; false on an error or on silence. */
export function answersInTime(ping: () => Promise<boolean>, waitMs = DB_WAIT_MS): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const t = setTimeout(() => resolve(false), waitMs);
    t.unref?.();
    ping().then((v) => resolve(v === true), () => resolve(false)).finally(() => clearTimeout(t));
  });
}

export async function healthNow(ping: () => Promise<boolean> = pingDb, now = Date.now(), waitMs = DB_WAIT_MS): Promise<Health> {
  if (!kept || now - kept.at >= KEEP_MS) {
    checking ??= answersInTime(ping, waitMs).finally(() => { checking = null; });
    kept = { at: now, db: await checking };
  }
  return {
    ok: kept.db, db: kept.db,
    upSec: Math.max(0, Math.round((now - bootedAt) / 1000)),
    commit: (process.env.RAILWAY_GIT_COMMIT_SHA ?? "").slice(0, 7) || null,
    // Two values only, never a path, an address or a key (the desk 11-02).
    pdf: pdfReady,
    wordEngine: (await import("./deliverables/docxPdf")).docxPdfEngine(),
  };
}

// ── A crash, and a server error in a request ─────────────────────────────────────

/**
 * An error's message with the query's VALUES cut off. A failed query's message is the SQL
 * followed by "params:" and what was in it, which is the customer's data; the SQL is enough
 * to find the fault.
 */
export function safeMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "an error with no message";
  const cut = raw.indexOf("params:");
  // parse-only: collapses whitespace in an error message
  return (cut >= 0 ? raw.slice(0, cut) : raw).replace(/\s+/g, " ").trim().slice(0, 300) || "an error with no message";
}

const whereOf = (err: unknown): string => {
  const line = err instanceof Error ? (err.stack ?? "").split("\n").map((l) => l.trim()).find((l) => l.startsWith("at ")) : undefined;
  return line ? line.slice(0, 160) : "";
};

export function crashReport(err: unknown, origin: string): { title: string; body: string } {
  const what = origin === "unhandledRejection" ? "a promise nobody caught" : "an exception nobody caught";
  const where = whereOf(err);
  return {
    title: "The server crashed and is restarting",
    body: `${what}: ${safeMessage(err)}${where ? ` (${where})` : ""}. Railway starts it again; a message in flight is picked up by the next start.`,
  };
}

const CRASH_WAIT_MS = 4_000;

/**
 * The process still stops on an exception nobody caught, as it does today (exit code 1, and
 * Railway starts it again). What is new: our team is told first, with four seconds allowed.
 * A promise nobody caught arrives here too: Node raises it as an uncaught exception.
 */
export function watchForCrashes(exit: (code: number) => void = (c) => process.exit(c)): void {
  let leaving = false;
  process.on("uncaughtException", (err, origin) => {
    console.error(`[Crash] ${origin}:`, err);
    // A second one while we are already leaving is only logged: exiting at once here cut the
    // telling of the first short. The four-second timer below still ends the process.
    if (leaving) return;
    leaving = true;
    const r = crashReport(err, origin);
    const done = new Promise<void>((resolve) => { const t = setTimeout(resolve, CRASH_WAIT_MS); t.unref?.(); });
    void Promise.race([tell("crash", r.title, r.body, 10 * MIN).catch((e) => backgroundWriteFailed("telling the team of a crash", e)), done]).finally(() => exit(1));
  });
}

const ERRORS_AN_HOUR = 6;
let errorTells: number[] = [];

/** True when an error may still be told this hour: six an hour in all, whatever the procedure. Counts nothing. */
export function mayTellError(now = Date.now()): boolean {
  errorTells = errorTells.filter((t) => now - t < 60 * MIN);
  return errorTells.length < ERRORS_AN_HOUR;
}
/** One of the hour's six is used: called only when an alarm really went. */
export function errorWasTold(now = Date.now()): void { errorTells.push(now); }

const classOf = (err: unknown): string => (err instanceof Error ? err.constructor?.name || "Error" : typeof err);

/**
 * A server error inside a request (tRPC's onError). Only a real fault: a refusal the code
 * raised on purpose (bad input, not signed in, not found) is not one. A push, no email, once
 * an hour per procedure.
 */
export function reportRequestError(path: string | undefined, error: { code?: string; message?: string; cause?: unknown }): boolean {
  if (error.code !== "INTERNAL_SERVER_ERROR") return false;
  const name = (path ?? "an unnamed procedure").slice(0, 80);
  // The message stays in the server's own log. An error's words can carry what a provider
  // answered, a file's name or the start of a value that would not parse; the alarm on a lock
  // screen names the procedure and the kind of error, and nothing a customer wrote.
  console.error(`[Error] ${name}: ${safeMessage(error.cause ?? error.message ?? "")}`);
  if (!tellsLive() || !mayTellError()) return false;
  // One of the hour's six is used only when the alarm really goes: the same procedure failing
  // again inside its own hour is dropped by tellTeam and must not use up the rest.
  void tell(`error:${name}`, "A request failed on the server", `${name} failed (${classOf(error.cause ?? error)}). The message is in the server log.`, 60 * MIN, { email: false })
    .then((sent) => { if (sent) errorWasTold(); }).catch((e) => backgroundWriteFailed(`telling the team that ${name} failed`, e));
  return true;
}

// ── A failed deploy ──────────────────────────────────────────────────────────────

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" ? (v as Loose) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The statuses Railway gives a deploy that did not come up. A machine's field, not prose. */
const BAD = ["failed", "crashed"];

export type DeployNews = { bad: boolean; status: string; id: string; title: string; body: string };

/**
 * Railway's webhook, read. Two shapes are in use: `{ type: "DEPLOY", status: "FAILED",
 * deployment: { id, meta: { commitMessage } } }` and `{ type: "Deployment.failed",
 * details: { status, commitMessage }, resource: { deployment: { id } } }`. Anything that is
 * not a deploy that failed or crashed is read as no news.
 */
export function deployNews(payload: unknown): DeployNews {
  const p = obj(payload);
  const details = obj(p.details);
  const deployment = obj(p.deployment);
  const meta = obj(deployment.meta);
  const type = str(p.type);
  // parse-only: a dotted event type code
  const fromType = type.includes(".") ? type.split(".").pop() ?? "" : "";
  const status = (str(p.status) || str(details.status) || fromType).toLowerCase();
  // Only production's deploys are news: the webhook is the project's, and a failed deploy of
  // another environment must not read as "the version before it is still running" here.
  const env = (str(obj(p.environment).name) || str(obj(obj(p.resource).environment).name) || str(details.environment)).trim().toLowerCase();
  // parse-only: an HTTP status in a list
  const bad = BAD.includes(status) && (!env || env === "production");
  const id = str(deployment.id) || str(obj(obj(p.resource).deployment).id) || str(details.id) || "";
  const commit = (str(meta.commitMessage) || str(details.commitMessage)).split("\n")[0].slice(0, 120);
  const what = commit ? `"${commit}"` : "the latest push";
  return {
    bad, status, id,
    title: status === "crashed" ? "The running version crashed" : "A deploy failed",
    body: status === "crashed"
      ? `Railway says the version built from ${what} crashed. It restarts it; if it keeps crashing, roll back to the last good tag in DEPLOYS.md.`
      : `Railway says the deploy of ${what} failed. The version before it is still running. Nothing new is live until a push builds.`,
  };
}

/** The key in the address is the only thing that lets a caller in; compared in constant time. */
export function hookKeyOk(given: string, want: string | undefined = process.env.DEPLOY_HOOK_KEY): boolean {
  const w = (want ?? "").trim();
  if (w.length < 16) return false;
  // Compared as digests: the same length whatever was sent, so nothing about the key's length
  // is learned and a key with odd characters cannot make the compare throw.
  const d = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(d(String(given ?? "")), d(w));
}

// ── The routes ───────────────────────────────────────────────────────────────────

export function registerWatchRoutes(app: Express): void {
  app.get("/api/health/live", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, upSec: Math.round((Date.now() - bootedAt) / 1000) });
  });
  app.get("/api/health", async (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const h = await healthNow().catch((e) => optionalRead("the health check (answered as not ok)", e) ?? ({ ok: false, db: false, upSec: 0, commit: null, pdf: null, wordEngine: null }) as Health);
    res.status(h.ok ? 200 : 503).json(h);
  });
  // Off (404) until DEPLOY_HOOK_KEY is set; a wrong key reads the same as no such path.
  app.post("/api/hooks/deploy/:key", (req: Request, res: Response) => {
    try {
      if (!hookKeyOk(String(req.params.key ?? ""))) return res.status(404).end();
      const news = deployNews(req.body);
      // What arrived, in the log: the first real call shows which of the two shapes Railway sends.
      console.log(`[Deploy hook] status=${news.status || "none read"} bad=${news.bad}`);
      if (news.bad) void tell(`deploy:${news.id || news.status}`, news.title, news.body, 24 * 60 * MIN).catch((e) => backgroundWriteFailed("telling the team of a failed deploy", e));
      return res.json({ ok: true });
    } catch {
      // Whatever went wrong, a caller learns nothing: the same answer as no such path.
      return res.status(404).end();
    }
  });
}
