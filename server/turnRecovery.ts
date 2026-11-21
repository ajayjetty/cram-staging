/**
 * A message caught in a restart is answered when the app is back (Bug 30).
 *
 * Every push to main restarts the live app. On 09-26 the owner's answer to a letter
 * arrived during one: the old server was stopped mid-turn, nothing had been written, and
 * the screen's dots spun for ever. No reply, no record, no way to tell it had happened.
 *
 * Three parts, and this file is the server's two:
 *
 *   1. EVERY TURN IS WRITTEN DOWN WHEN IT STARTS. One `jobs` row (kind "turn") carrying
 *      the message as it was sent, under the id the screen made for it (runId). While the
 *      turn runs, its process touches the row every few seconds ("beat"). When the reply
 *      is written the row is marked done. The screen asks `turnState` where its message
 *      stands, so it never has to guess.
 *
 *   2. A TURN WHOSE PROCESS DIED IS PICKED UP. A deploy gives the old process time to
 *      finish what it is doing (railway.json drainingSeconds; `untilIdle` below), so most
 *      turns simply finish. One that outlives that, or a crash, leaves a row still marked
 *      running that nobody is touching. The next process finds it and either answers it
 *      again or, when that is not safe, says so in the conversation. Never silence.
 *
 * WHEN IT IS SAFE TO ANSWER AGAIN. On the model path the owner's message is written the
 * moment anything that can change a record starts (`startTurn` in the chat handler runs
 * before every writing tool), and a turn that only read writes it with the reply. So a
 * caught turn whose message is NOT in the conversation changed nothing, and running it
 * again cannot do anything twice. One whose message IS there may have: it is not run
 * again, and the owner is told, in plain words, to say it again if it is not done. A goal
 * step, a Start, a batch draft is never run again either. Nor is a turn already caught
 * once: a message that takes the server down would otherwise take it down on every boot.
 *
 * The rows live in `jobs` because that table exists for exactly this ("a restart loses
 * every running job; a row that says running is recoverable"). Every reader of `jobs`
 * that lists work for the owner leaves kind "turn" out.
 */
import { randomUUID } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { inList } from "./inList";
import { chatMessages, jobs } from "../drizzle/schema";
import { getBusinessByUserId, getDb, getUserById, insertChatMessage, insertFeedItem, newestThreadId } from "./db";
import { withThread } from "./_core/threadScope";
import { outsideScope, timedJob } from "./tenant";
import { resumable, type LedgerEntry } from "./turnSteps";
import { storable } from "./jobs";
import { backgroundWriteFailed, optionalRead } from "./notRead";
import { PLACE } from "./_core/place";

export const TURN_KIND = "turn";

/** This process. A row carrying another process's id, gone quiet, belongs to a dead one. */
const BOOT = randomUUID();

const BEAT_MS = 15_000;
/** Three missed beats: its process is gone. */
export const DEAD_AFTER_S = 45;
/** Older than this, the owner has long moved on: say so rather than answer out of nowhere. */
const TOO_OLD_S = 30 * 60;
const LOOK_EVERY_MS = 30_000;

/** Rows this process is answering right now. */
const live = new Set<number>();
/** Turns running with no row, because the row could not be written. They still count as busy. */
let unrecorded = 0;
/** A caught turn being answered again: its runId, and the row it keeps. */
const adopted = new Map<string, number>();
/** Of those, the ones resumed from their saved steps (Improvement 122): their message is already in the conversation. */
const resuming = new Set<string>();
/** Is this turn one resumed after a restart? Its owner message is not written a second time. */
export function isResumedTurn(runId: string | undefined | null): boolean {
  return !!runId && resuming.has(runId);
}
/**
 * The row of each turn this process is running, by its account and the id its screen made
 * together (`liveKey` in server/turnLive.ts; Improvement 38). Never by the id alone: an id is
 * made by a screen, and two accounts sending the same one are two turns.
 */
const rows = new Map<string, number>();
const rowKey = (businessId: number, runId: string): string => `${businessId}:${runId}`;

/** The row of a turn THIS process is running, by its key. Undefined: another process's turn, or none. */
export function turnRowOf(key: string): number | undefined {
  return rows.get(key);
}

/**
 * The conversation a turn THIS process is running turned out to be in, kept on its row: a message sent
 * while it runs waits behind it, on whichever server asks (queuedTurns.ts). Never throws.
 */
export async function noteTurnThread(businessId: number, runId: string | undefined, thread: number): Promise<void> {
  const id = runId ? rows.get(rowKey(businessId, runId)) : undefined;
  if (!id) return;
  const db = await getDb().catch((e) => backgroundWriteFailed("the turn's conversation note", e));
  if (!db) return;
  await db.update(jobs).set({ threadId: thread } as never)
    .where(and(eq(jobs.id, id), eq(jobs.status, "running"))).catch((e) => backgroundWriteFailed("the turn's conversation note", e));
}

export type TurnInput = {
  message: string;
  runId?: string;
  threadId?: number | "new";
  mission?: unknown;
  missionMove?: number;
  missionId?: number;
  quiet?: boolean;
  [k: string]: unknown;
};

/** Turns (recorded or not) this process is in the middle of. */
export function turnsInFlight(): number {
  return live.size + unrecorded;
}

/** Touch every row this process is answering: "still alive". */
export async function beatLiveTurns(): Promise<void> {
  if (!live.size) return;
  // OUTSIDE ANY ACCOUNT'S SCOPE (the review, 10-01). The timer is armed inside the first turn
  // after start-up and beats every account's running turn from then on: with the account wall
  // on it would have touched only that first account's rows, and at the next deploy every other
  // account's running turn would have looked dead and been answered twice.
  await outsideScope(async () => {
    const db = await getDb();
    if (!db) return;
    await db.update(jobs)
      .set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || jsonb_build_object('beat', extract(epoch from now())::bigint)` } as never)
      .where(inList(jobs.id, Array.from(live)));
  });
}

let beatTimer: ReturnType<typeof setInterval> | null = null;
function keepBeating(): void {
  if (beatTimer) return;
  beatTimer = setInterval(() => { void beatLiveTurns().catch((e) => backgroundWriteFailed("the live turns' heartbeat", e)); }, BEAT_MS);
  beatTimer.unref?.();
}

/**
 * Run one chat turn with its row: written before, marked after.
 *
 * Bookkeeping never blocks a reply: a row that cannot be written means the turn runs
 * unrecorded, exactly as every turn did before this file existed.
 */
export async function watchTurn<T>(userId: number, input: TurnInput, answer: () => Promise<T>): Promise<T> {
  // A FILE OR A PICTURE SENT WITH NO WORDS IS A TURN TOO, AND IS WRITTEN DOWN (the realtor, 10-09: his purchase
  // offer form, sent on its own, took 37 seconds. Only a message with words was written down, so when his screen
  // asked at 30 and 35 seconds where its message stood it was told "unknown" twice, which is the one case where
  // the screen sends the message again. The form was answered twice, and the second answer said nothing had been
  // drafted, 13 seconds after the offer was). Only a message that says nothing and brings nothing is not a turn.
  const brought = (v: unknown) => Array.isArray(v) && v.length > 0;
  if (!input.message?.trim() && !brought(input.attachmentIds) && !brought(input.photoIds)) return answer();
  const runId = input.runId?.trim() || randomUUID();
  // ONE ANSWER PER REQUEST (L36, the 10-22 live Flow 5: the owner's message with upload #461 arrived twice under one run id, the
  // web's retry of a request that got no answer, and two loops ran at once: one asked a question, the other made the packet). A
  // second request with the same run id while that turn runs here waits for the running turn's answer and returns it; no second
  // loop starts. Taken before anything is awaited, so two that arrive together are one.
  const flight = `${userId}:${runId}`;
  const running = inFlight.get(flight);
  if (running) {
    console.log(`[Turns] user=${userId} run=${runId} sent again while it runs: the same answer is waited for, nothing runs twice`);
    return running as Promise<T>;
  }
  const mine = watchTurnOnce(userId, input, runId, answer);
  inFlight.set(flight, mine);
  try { return await mine; } finally { if (inFlight.get(flight) === mine) inFlight.delete(flight); }
}

/** The turns answering in this process, by the account's user and the run id the screen made: one answer each (L36). */
const inFlight = new Map<string, Promise<unknown>>();

async function watchTurnOnce<T>(userId: number, input: TurnInput, runId: string, answer: () => Promise<T>): Promise<T> {
  let id = adopted.get(runId) ?? 0;
  /** The account this turn belongs to, for the key its live state is kept under. */
  let businessId = 0;
  if (id) businessId = (await getBusinessByUserId(userId).catch((e) => optionalRead("the account a resumed turn belongs to", e)))?.id ?? 0;
  if (!id) {
    try {
      const biz = await getBusinessByUserId(userId);
      const db = await getDb();
      businessId = biz?.id ?? 0;
      if (biz && db) {
        // "new" is not kept: answered again, it would open a second conversation. The
        // newest one is where the first attempt opened it.
        const kept = { ...input, runId, threadId: typeof input.threadId === "number" ? input.threadId : undefined };
        // `ledger`: each tool step is saved on this row as it finishes (Improvement 122, turnSteps.ts).
        // AS THE DATABASE WILL TAKE IT (Bug 455): a NUL character or half of a character pair in his words (text
        // pasted from a PDF or a "Unicode text" file carries them) made the whole row fail to write, so the turn
        // ran with no row and the screen, told "unknown", sent the message again. Cleaned as a job's row is
        // (jobs.ts storable); what is answered is still his message as sent.
        const record = storable({ runId, userId, boot: BOOT, place: PLACE, input: kept, ledger: [] });
        const [row] = await db.insert(jobs).values({
          businessId: biz.id, kind: TURN_KIND, label: "Answering a message", status: "running",
          startedAt: sql`now()`,
          result: sql`${JSON.stringify(record)}::jsonb || jsonb_build_object('beat', extract(epoch from now())::bigint)`,
        } as never).returning({ id: jobs.id });
        id = row?.id ?? 0;
      }
    } catch (e) {
      console.error("[Turns] could not record the turn:", (e as Error)?.message);
    }
  }
  const key = businessId ? rowKey(businessId, runId) : "";
  if (id) { live.add(id); if (key) rows.set(key, id); keepBeating(); } else unrecorded++;
  let failed = false;
  try {
    return await answer();
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    if (id) {
      live.delete(id);
      await finish(id, failed ? "failed" : "done", failed ? "The turn ended in an error." : null);
      // Only if it is still this turn's: a second message under the same id has its own row.
      if (key && rows.get(key) === id) rows.delete(key);
    } else unrecorded--;
  }
}

async function finish(id: number, status: "done" | "failed", error: string | null): Promise<void> {
  const db = await getDb().catch((e) => backgroundWriteFailed("marking a turn finished", e));
  if (!db) return;
  // The answer so far (kept on the row only with more than one server) is not left on a
  // finished row: a turn that ended in an error never reached the write that removes it.
  await db.update(jobs).set({ status, finishedAt: sql`now()`, error, result: sql`${jobs.result} - 'draft'` } as never).where(eq(jobs.id, id)).catch((e) => backgroundWriteFailed("marking a turn finished", e));
}

export type TurnState = "running" | "finished" | "unknown";

/** Where one message stands, by the id its screen sent with it. */
export async function turnState(businessId: number, runId: string): Promise<TurnState> {
  const db = await getDb();
  if (!db) return "unknown";
  const [row] = await db.select({ status: jobs.status }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.kind, TURN_KIND), sql`${jobs.result}->>'runId' = ${runId}`))
    .orderBy(sql`${jobs.id} desc`).limit(1);
  if (!row) return "unknown";
  return row.status === "running" ? "running" : "finished";
}

/** Only a message the owner typed is answered again; anything that runs a plan is not. */
function answerable(input: TurnInput): boolean {
  return !input.mission && input.missionMove === undefined && input.missionId === undefined && !input.quiet;
}

/** An assistant message that is a reply, not the note an upload leaves in the conversation (its metadata says `upload`). */
const NOT_AN_UPLOAD_NOTE = sql`coalesce(${chatMessages.metadata}->>'upload', '') <> 'true'`;

type FullUser = NonNullable<Awaited<ReturnType<typeof getUserById>>>;
type Runner = (user: Omit<FullUser, "passwordHash">, input: TurnInput) => Promise<unknown>;

type Caught = {
  id: number;
  businessId: number;
  result: { runId?: string; userId?: number; boot?: string; caught?: boolean; input?: TurnInput } | null;
  quiet: string | number;
  age: string | number;
};

/**
 * What to do with one caught turn. Exported for the tests; the database questions are
 * asked by the caller and passed in.
 */
export function decide(c: {
  input: TurnInput | undefined;
  ageS: number;
  caughtBefore: boolean;
  laterTurn: boolean;
  ownerMessageWritten: boolean;
  repliedAfter: boolean;
  /** The turn's saved steps (Improvement 122); null when the turn was recorded before they were kept. */
  ledger?: LedgerEntry[] | null;
}): "answer" | "resume" | "tell" | "leave" {
  if (!c.input?.message?.trim()) return "leave";
  if (c.ownerMessageWritten && c.repliedAfter) return "leave";
  if (c.ageS > TOO_OLD_S || c.caughtBefore || c.laterTurn || !answerable(c.input)) return "tell";
  // Something may have run: answered again only when every write it started is saved as finished,
  // and then each one is replayed, not run (turnSteps.ts). Otherwise the owner is told.
  if (c.ownerMessageWritten) return c.ledger && resumable(c.ledger) ? "resume" : "tell";
  return "answer";
}

let looking = false;

/** Find turns whose process died, and answer or report each one. */
export async function recoverCaughtTurns(run: Runner): Promise<number> {
  if (looking) return 0;
  looking = true;
  let handled = 0;
  try {
    const db = await getDb();
    if (!db) return 0;
    const rows = (await db.select({
      id: jobs.id, businessId: jobs.businessId, result: jobs.result,
      quiet: sql<string>`extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0)`,
      age: sql<string>`extract(epoch from (now() - ${jobs.startedAt}))::bigint`,
    }).from(jobs).where(and(
      eq(jobs.kind, TURN_KIND), eq(jobs.status, "running"),
      sql`coalesce(${jobs.result}->>'boot', '') <> ${BOOT}`,
      sql`coalesce(${jobs.result}->>'place', '') = ${PLACE}`,
    ))) as Caught[];

    for (const r of rows) {
      if (Number(r.quiet) < DEAD_AFTER_S) continue; // its process is still answering it (a deploy finishing up)
      // Claimed in one statement, so two new processes cannot both take it.
      const claimed = await db.update(jobs)
        // The dead process's live state goes with it (the review, 10-01): a Stop pressed on
        // the turn that died, its steps, its draft and its "done" must not reach the turn that
        // answers it again, which would be stopped at its second tool by a press it never had.
        .set({ result: sql`(${jobs.result} - 'stop' - 'liveDone' - 'steps' - 'draft') || jsonb_build_object('boot', ${BOOT}::text, 'caught', true, 'beat', extract(epoch from now())::bigint)` } as never)
        .where(and(eq(jobs.id, r.id), eq(jobs.status, "running"), sql`${jobs.result}->>'boot' = ${r.result?.boot ?? ""}`))
        .returning({ id: jobs.id });
      if (!claimed.length) continue;
      handled++;

      const input = r.result?.input;
      const message = input?.message ?? "";
      const [said] = message
        ? await db.select({ id: chatMessages.id }).from(chatMessages).where(and(
            eq(chatMessages.businessId, r.businessId), eq(chatMessages.role, "user"),
            sql`starts_with(${chatMessages.content}, ${message})`,
            sql`${chatMessages.createdAt} >= (select "startedAt" from jobs where id = ${r.id}) - interval '5 seconds'`,
          )).orderBy(chatMessages.id).limit(1)
        : [];
      // A line an upload wrote (files added, files not added) is not the reply to this message
      // (Bug 285): with files being added while a restart cut the turn, it was taken for the
      // answer and the message was left unanswered.
      const [reply] = said
        ? await db.select({ id: chatMessages.id }).from(chatMessages)
            .where(and(eq(chatMessages.businessId, r.businessId), eq(chatMessages.role, "assistant"), gt(chatMessages.id, said.id), NOT_AN_UPLOAD_NOTE)).limit(1)
        : [];
      const [later] = await db.select({ id: jobs.id }).from(jobs)
        .where(and(eq(jobs.businessId, r.businessId), eq(jobs.kind, TURN_KIND), gt(jobs.id, r.id))).limit(1);

      const kept = (r.result as { ledger?: unknown } | null)?.ledger;
      const verdict = decide({
        input, ageS: Number(r.age), caughtBefore: r.result?.caught === true,
        laterTurn: !!later, ownerMessageWritten: !!said, repliedAfter: !!reply,
        ledger: Array.isArray(kept) ? (kept as LedgerEntry[]) : null,
      });
      console.log(`[Turns] caught turn #${r.id} biz=${r.businessId} (quiet ${r.quiet}s): ${verdict}`);

      if (verdict === "leave") { await finish(r.id, "done", null); continue; }

      const again = verdict === "answer" || verdict === "resume";
      const user = again && r.result?.userId ? await getUserById(r.result.userId) : null;
      if (again && user && input) {
        const runId = r.result?.runId ?? randomUUID();
        adopted.set(runId, r.id);
        // The same shape a signed-in request carries: never the password hash.
        const { passwordHash: _hash, ...sessionUser } = user;
        try {
          // A resumed turn's message is already in the conversation: it is not written twice.
          if (verdict === "resume") resuming.add(runId);
          await run(sessionUser, { ...input, runId });
        } catch (e) {
          console.error(`[Turns] caught turn #${r.id} failed when answered again:`, (e as Error)?.message);
        } finally {
          adopted.delete(runId);
          resuming.delete(runId);
        }
        continue;
      }

      // NOTHING IS WRITTEN INTO HIS CHAT (the owner, 10-05): that his message was cut by a restart is
      // kept as a fact Claude mentions when it is relevant (appFacts.ts), with what he asked.
      void input;
      // parse-only: collapses whitespace
      await (await import("./appFacts")).noteFact(r.businessId, "restart", `His message "${message.replace(/\s+/g, " ").trim()}" was cut by an app restart before it was answered; part of it may already be done, and it was not started again.`);
      await finish(r.id, "failed", "Caught in a restart; kept as a fact for Claude.");
    }
  } catch (e) {
    console.error("[Turns] looking for caught turns failed:", (e as Error)?.message);
  } finally {
    looking = false;
  }
  return handled;
}

let lookTimer: ReturnType<typeof setInterval> | null = null;
let firstLook: ReturnType<typeof setTimeout> | null = null;

/** Start looking for caught turns. Off wherever the scheduler is off (a laptop on the shared database). */
export function startTurnRecovery(run: Runner): void {
  if (process.env.SCHEDULER_DISABLED === "1") return;
  firstLook = setTimeout(() => { void timedJob(() => recoverCaughtTurns(run)); }, 20_000);
  lookTimer = setInterval(() => { void timedJob(() => recoverCaughtTurns(run)); }, LOOK_EVERY_MS);
  firstLook.unref?.();
  lookTimer.unref?.();
}

export function stopTurnRecovery(): void {
  if (firstLook) clearTimeout(firstLook);
  if (lookTimer) clearInterval(lookTimer);
  firstLook = lookTimer = null;
}

/** Resolves when `busy()` reaches zero or the deadline passes, whichever is first. */
export async function untilIdle(busy: () => number, deadlineMs: number): Promise<boolean> {
  while (busy() > 0) {
    if (Date.now() >= deadlineMs) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
  return true;
}
