/**
 * A RUNNING TURN'S LIVE STATE, ON THE TURN'S OWN ROW (Improvement 38, step 1).
 *
 * What was wrong: what a turn is doing (its steps), the answer as it is written, and whether
 * the owner pressed Stop lived in one Map in one process. A second server asked about a turn
 * the first was running knew nothing: no steps, no words, and its Stop button did nothing.
 *
 * Every turn already has a row (`jobs`, kind "turn", server/turnRecovery.ts). The live state
 * goes on that row, each part under its own key of `result`, so two writers never overwrite
 * each other (`a || b` on a row is applied to the row as it is when the statement runs):
 *
 *   steps     what the turn has done and is doing     written by the server running the turn
 *   liveDone  the turn has its answer                 written by the server running the turn
 *   stop      the owner pressed Stop                  written by the server the button reached
 *   draft     the answer so far                       only with MANY_SERVERS=1; removed at the end
 *
 * THE SERVER RUNNING THE TURN keeps its copy in memory, as before, and answers from it: no
 * database read. It sends each change of steps to the row without waiting, one statement at a
 * time for a turn, the newest state winning. Every write comes back with the row's `stop`.
 * A turn that uses no tool writes nothing.
 *
 * ANY OTHER SERVER reads the row, at most twice a second for a turn.
 *
 * MANY_SERVERS=1 is for the day a second server exists. It does the two things that cost
 * something and that only a second server needs: before each tool starts, the write is waited
 * for, so a Stop pressed on the other server stops the very next tool; and the draft is
 * written to the row, so the other server can show the answer as it is written.
 *
 * A turn with no row (it could not be written; a goal step with no message) is in memory
 * only, as every turn was.
 *
 * EVERYTHING IS KEYED BY THE ACCOUNT AND THE SCREEN'S ID TOGETHER (`liveKey`), never by the id
 * alone: an id is made by a screen, and one account sending another's id must find nothing of
 * the other's and change nothing of it (the review, 10-01).
 */
import { and, eq, sql } from "drizzle-orm";
import { jobs } from "../drizzle/schema";
import { getDb } from "./db";
import { turnRowOf } from "./turnRecovery";

export type LiveStep = { label: string; status: "running" | "done" | "failed"; detail?: string; link?: string };
export type LiveView = { steps: LiveStep[]; done: boolean; stopping: boolean; draft: string };

type Entry = {
  steps: LiveStep[];
  done: boolean;
  at: number;
  biz: number;
  stop?: boolean;
  draft?: string;
  /** Made by a Stop that arrived for a turn this server is not (or not yet) running. */
  parked?: boolean;
  /** The turn's row, once known. Kept here: the row's id is forgotten when the turn returns. */
  row?: number;
  /** What the row was last sent, so an unchanged state is not sent again. */
  sent?: string;
  writing?: Promise<void> | null;
  again?: boolean;
  draftTimer?: ReturnType<typeof setTimeout> | null;
};

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/** One turn's key: its account and the id its screen made. */
export const liveKey = (biz: number, runId: string): string => `${biz}:${runId}`;

export type LiveDeps = {
  /** The row of a turn THIS server is running, by its key. */
  rowOf: (key: string) => number | undefined;
  db: () => Promise<Db | null>;
  /** MANY_SERVERS=1. */
  many: () => boolean;
  /** The draft goes to the row at most this often. */
  draftEveryMs: number;
  /** Another server's turn is read from the row at most this often. */
  rowEveryMs: number;
  /** An id no row answers to is looked for at most this often. */
  missingEveryMs: number;
  /** With more than one server, a tool waits at most this long for the row's answer on Stop. */
  stopWaitMs: number;
};

/** Text Postgres will take as jsonb: a half of a character pair (an emoji cut in two) is replaced. */
const wellFormed = (s: string): string => (s as string & { toWellFormed?: () => string }).toWellFormed?.() ?? s;

/** Memory is kept this long after a turn's last change: the screen has long stopped asking. */
const KEEP_MS = 3 * 60 * 1000;

export const STOPPED_BEFORE = "Stopped before it started.";

const view = (e: Entry): LiveView => ({ steps: e.steps, done: e.done, stopping: !!e.stop, draft: e.draft ?? "" });

/** A step as the row holds it, or nothing: the row is ours, but it is still read with care. */
function stepOf(raw: unknown): LiveStep | null {
  const s = raw as Partial<LiveStep> | null;
  if (!s || typeof s.label !== "string") return null;
  const status = s.status === "done" || s.status === "failed" ? s.status : "running";
  return {
    label: s.label, status,
    ...(typeof s.detail === "string" ? { detail: s.detail } : {}),
    ...(typeof s.link === "string" ? { link: s.link } : {}),
  };
}

export function makeTurnLive(deps: LiveDeps) {
  const turns = new Map<string, Entry>();
  const seen = new Map<string, { at: number; view: LiveView | null }>();
  let lastWarned = 0;
  /** At most one line a minute: a mirror that is down must not fill the log, nor go silent for good. */
  function warn(what: string, err: unknown): void {
    const now = Date.now();
    if (now - lastWarned < 60_000) return;
    lastWarned = now;
    console.error(`[TurnLive] ${what}:`, (err as Error)?.message ?? err);
  }

  function prune(): void {
    const cutoff = Date.now() - KEEP_MS;
    // A turn still running here is kept however quiet it has been: one long tool is not a
    // finished turn, and dropping it lost its remaining steps and a Stop already pressed.
    turns.forEach((v, k) => { if (v.at < cutoff && !v.writing && deps.rowOf(k) === undefined) turns.delete(k); });
    seen.forEach((v, k) => { if (v.at < cutoff) seen.delete(k); });
  }

  /** One statement: this server's part of the state, merged into the row. */
  async function writeRow(key: string, e: Entry): Promise<void> {
    e.row ??= deps.rowOf(key);
    if (!e.row) return;
    const part: Record<string, unknown> = { steps: e.steps, liveDone: e.done };
    if (deps.many() && !e.done) part.draft = e.draft ?? "";
    const patch = wellFormed(JSON.stringify(part));
    if (patch === e.sent) return;
    const db = await deps.db();
    if (!db) return;
    const merged = sql`coalesce(${jobs.result}, '{}'::jsonb) || ${patch}::jsonb`;
    const out = await db.update(jobs)
      // The finished answer is in the conversation: the draft is not kept beside it.
      .set({ result: e.done ? sql`(${merged}) - 'draft'` : merged } as never)
      .where(and(eq(jobs.id, e.row), eq(jobs.businessId, e.biz)))
      .returning({ stop: sql<string | null>`${jobs.result}->>'stop'` });
    e.sent = patch;
    if (out[0]?.stop === "true") e.stop = true;
  }

  /**
   * Send the state to the row. One write at a time for a turn: a change that arrives while one
   * is on its way is sent when it lands, as the newest state. Resolves when the state as of
   * this call is on the row. Never throws: the row is a copy, and the turn does not wait on it.
   */
  function push(key: string, e: Entry): Promise<void> {
    if (e.writing) { e.again = true; return e.writing; }
    e.writing = (async () => {
      try {
        // A write that fails must not take the newer state waiting behind it down with it
        // (the review, 10-01): the next round is still sent. Three failures in a row and this
        // call gives up; the next change tries again.
        let failures = 0;
        do {
          e.again = false;
          try { await writeRow(key, e); failures = 0; }
          catch (err) { failures++; warn("could not write a turn's live state", err); }
        } while (e.again && failures < 3);
      } finally {
        e.writing = null;
      }
    })();
    return e.writing;
  }

  /** A turn begins. A Stop that arrived before its first step is kept. */
  function start(key: string | undefined, biz: number): void {
    if (!key) return;
    const e = turns.get(key);
    if (e) { e.parked = false; e.row ??= deps.rowOf(key); return; }
    prune();
    turns.set(key, { steps: [], done: false, at: Date.now(), biz, row: deps.rowOf(key) });
  }

  /**
   * A step, running. Its place in the list, or -1 when there is no turn to put it on.
   * ONE LINE PER STEP (Flow 1 bridge, 10-05: "planning tour" was shown three times): a line already
   * shown this turn with the same label, and not running now, is that step again; it is updated
   * in place, not added. Labels are compared whole, as typed by code.
   */
  function add(key: string | undefined, label: string): number {
    if (!key) return -1;
    const e = turns.get(key);
    if (!e) return -1;
    const again = e.steps.findIndex((s) => s.label === label && s.status !== "running");
    if (again >= 0) e.steps[again] = { label, status: "running" };
    else e.steps.push({ label, status: "running" });
    e.at = Date.now();
    void push(key, e);
    return again >= 0 ? again : e.steps.length - 1;
  }

  /**
   * A tool is about to start: record it, unless the owner has pressed Stop. With more than one
   * server the row is asked first (the write is waited for and brings back `stop`), so a Stop
   * pressed on the other server is seen before this tool runs, not after.
   */
  async function stepStart(key: string | undefined, label: string): Promise<number | "stopped"> {
    if (!key) return -1;
    const e = turns.get(key);
    if (!e) return -1;
    if (e.stop) return "stopped";
    const idx = add(key, label);
    if (!deps.many()) return idx;
    // Waited for, but not for ever: a database that is slow must not hold every tool back.
    // Past the wait the tool starts, as it would with one server.
    await Promise.race([push(key, e), new Promise<void>((r) => { const t = setTimeout(r, deps.stopWaitMs); t.unref?.(); })]);
    if (!e.stop) return idx;
    // Other tools of the same step hold their own places in the list: it is marked, not removed.
    e.steps[idx] = { label, status: "failed", detail: STOPPED_BEFORE };
    void push(key, e);
    return "stopped";
  }

  function mark(key: string | undefined, idx: number, status: "done" | "failed", detail?: string, link?: string): void {
    if (!key || idx < 0) return;
    const e = turns.get(key);
    const s = e?.steps[idx];
    if (!e || !s) return;
    s.status = status;
    if (detail) s.detail = wellFormed(detail);
    if (link) s.link = link;
    e.at = Date.now();
    void push(key, e);
  }

  /** Word by word (Improvement 3): the answer so far. On the row only with more than one server. */
  function draft(key: string | undefined, text: string): void {
    if (!key) return;
    const e = turns.get(key);
    if (!e) return;
    e.draft = text;
    e.at = Date.now();
    if (!deps.many() || e.draftTimer || e.done) return;
    e.draftTimer = setTimeout(() => { e.draftTimer = null; if (!e.done) void push(key, e); }, deps.draftEveryMs);
    e.draftTimer.unref?.();
  }

  function done(key: string | undefined): Promise<void> {
    if (!key) return Promise.resolve();
    const e = turns.get(key);
    if (!e) return Promise.resolve();
    e.done = true;
    e.at = Date.now();
    if (e.draftTimer) { clearTimeout(e.draftTimer); e.draftTimer = null; }
    // A turn that used no tool and put nothing on its row has nothing to add: the row is
    // marked finished a moment later (server/turnRecovery.ts), which another server reads as done.
    if (!e.sent && !e.writing && e.steps.length === 0) return Promise.resolve();
    return push(key, e);
  }

  /** Has the owner pressed Stop, as far as this server knows. */
  function stopped(key: string | undefined): boolean {
    return !!(key && turns.get(key)?.stop);
  }

  /**
   * The Stop button. In memory, for a turn this server is running; on the row, for a turn
   * another one is. Only ever the account's own turn: the key and the row are both by account,
   * so another account's id finds nothing to stop.
   */
  async function stop(runId: string, biz: number): Promise<"ok"> {
    const key = liveKey(biz, runId);
    const e = turns.get(key);
    if (e) { e.stop = true; e.at = Date.now(); }
    else { prune(); turns.set(key, { steps: [], done: false, at: Date.now(), biz, stop: true, parked: true }); }
    seen.delete(key);
    try {
      const db = await deps.db();
      // By the account as well as the id: one account's button never reaches another's turn.
      if (db) await db.update(jobs)
        .set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || '{"stop": true}'::jsonb` } as never)
        .where(and(eq(jobs.businessId, biz), sql`${jobs.kind} = 'turn'`, eq(jobs.status, "running"), sql`${jobs.result}->>'runId' = ${runId}`));
    } catch (err) {
      warn("could not write Stop to the turn's row", err);
    }
    return "ok";
  }

  /** Another server's turn, from its row. */
  async function fromRow(runId: string, biz: number): Promise<LiveView | null> {
    const key = liveKey(biz, runId);
    const now = Date.now();
    // Kept small here too: ids come from screens, and a screen can make as many as it likes.
    if (seen.size > 2000) { const cutoff = now - 10_000; seen.forEach((v, k) => { if (v.at < cutoff) seen.delete(k); }); }
    const had = seen.get(key);
    if (had && now - had.at < (had.view ? deps.rowEveryMs : deps.missingEveryMs)) return had.view;
    // Marked as asked before the answer is back, so a second asker does not ask too.
    seen.set(key, { at: now, view: had?.view ?? null });
    let found: LiveView | null = null;
    try {
      const db = await deps.db();
      if (!db) return had?.view ?? null;
      const [row] = await db.select({
        status: jobs.status,
        steps: sql<unknown>`${jobs.result}->'steps'`,
        draft: sql<string | null>`${jobs.result}->>'draft'`,
        stop: sql<string | null>`${jobs.result}->>'stop'`,
        liveDone: sql<string | null>`${jobs.result}->>'liveDone'`,
      }).from(jobs)
        .where(and(eq(jobs.businessId, biz), sql`${jobs.kind} = 'turn'`, sql`${jobs.result}->>'runId' = ${runId}`))
        .orderBy(sql`${jobs.id} desc`).limit(1);
      if (row) {
        const steps = (Array.isArray(row.steps) ? row.steps : []).map(stepOf).filter((s): s is LiveStep => !!s);
        found = { steps, done: row.status !== "running" || row.liveDone === "true", stopping: row.stop === "true", draft: row.draft ?? "" };
      }
    } catch (err) {
      warn("could not read a turn's live state", err);
      return had?.view ?? null;
    }
    seen.set(key, { at: Date.now(), view: found });
    return found;
  }

  /**
   * What a turn is doing, for the business it belongs to and nobody else. From memory when
   * this server is running it; from its row when another is. Null: nothing to show.
   */
  async function read(runId: string, biz: number | undefined): Promise<LiveView | null> {
    if (biz === undefined) return null;
    const key = liveKey(biz, runId);
    const e = turns.get(key);
    const runsHere = deps.rowOf(key) !== undefined;
    if (e && (!e.parked || runsHere)) return view(e);
    if (runsHere) return null; // running here and not yet at its first step
    return fromRow(runId, biz);
  }

  return { start, add, stepStart, mark, draft, done, stop, stopped, read };
}

export const manyServers = (): boolean => process.env.MANY_SERVERS === "1";

const live = makeTurnLive({
  rowOf: turnRowOf,
  db: () => getDb(),
  many: manyServers,
  draftEveryMs: 700,
  rowEveryMs: 500,
  missingEveryMs: 2000,
  stopWaitMs: 1500,
});

export const liveStart = live.start;
export const liveAdd = live.add;
export const liveStepStart = live.stepStart;
export const liveMark = live.mark;
export const liveDraft = live.draft;
export const liveDone = live.done;
export const liveStop = live.stop;
/** Has the owner pressed Stop on this turn, as far as this server knows (the chat loop asks while a model call is in flight). */
export const liveStopped = live.stopped;
export const liveRead = live.read;
