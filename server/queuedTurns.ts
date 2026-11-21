/**
 * MESSAGES SENT WHILE A REPLY IS BEING WRITTEN, KEPT ON THE SERVER, ANSWERED IN ORDER (the owner, 10-15:
 * "we should be able to send multiple messages, in a queue").
 *
 * A message sent while a turn ran was kept only in the browser's memory and went when that reply landed.
 * A reload, a second tab, an app reload or leaving the chat lost it, and his "yes" sent mid-turn was lost
 * that way. Now it is kept at once, as a row in `jobs` (kind "queued_turn", status "queued"), with
 * everything the turn needs: who sent it, the conversation, his words, his zone and what was open as he
 * typed. The row's id is its place in line.
 *
 * HOW ONE RUNS. As his own chat turn, through the same handler `dashboard.chat` runs (the runner is set
 * at start-up, as the caught-turn recovery's is), under the id made for it when it was kept, so the
 * screen follows its steps and words like any turn. One at a time per conversation:
 *   - when a turn in that conversation ends (the chat handler calls `chatTurnAround`), the next one goes;
 *   - when it is kept and nothing is running there, it goes at once;
 *   - the scheduler's tick starts any still waiting with nothing running there (a restart in between).
 * A row is marked done or failed, never deleted. A failed one is said in the conversation in a plain
 * line, with his words, so he can send it again.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { jobs } from "../drizzle/schema";
import { getDb, getUserById, insertChatMessage, insertFeedItem } from "./db";
import { backgroundWriteFailed } from "./notRead";
import { DEAD_AFTER_S, TURN_KIND } from "./turnRecovery";
import { storable } from "./jobs";
import { outsideScope, withBusinessScope } from "./tenant";
import { withThread } from "./_core/threadScope";
import { PLACE } from "./_core/place";

export const QUEUED_KIND = "queued_turn";

/** This process, on a row it is running. */
const BOOT = randomUUID();

/** What a waiting message is answered with: what the composer sends with any message. */
export type QueuedInput = {
  message: string;
  timezone?: string;
  runId: string;
  threadId: number;
  open?: { type: string; id?: number; slug?: string; label: string; byReply?: boolean };
  /** WAITING FOR A REPORT'S READING (2.7, the desk's 1eg-f): the read jobs, by #id, this message waits for; it runs when they have ended. */
  after?: { jobIds: number[] };
  /** THE SAME MESSAGE, CONTINUED (2.7, 1eg-a): his message already in the chat, answered again once the reading ended; `done` is each write
   *  its first part made, by tool and its typed arguments, so nothing is done twice. */
  continued?: { done: Array<{ tool: string; args: unknown }> };
};

/**
 * A REPORT'S READING STILL RUNNING THIS LONG AFTER IT STARTED IS STUCK (2.7, 1eg-a): about seven times a usual reading (2 minutes). A message
 * waiting on it is then not answered on missing data: it is closed and said. The owner's number to change (WAITING.md).
 */
export const READING_STUCK_AFTER_MS = 15 * 60_000;

type FullUser = NonNullable<Awaited<ReturnType<typeof getUserById>>>;
type Runner = (user: Omit<FullUser, "passwordHash">, input: QueuedInput) => Promise<unknown>;
let runner: Runner | null = null;
/** The chat handler, set at start-up. Without it nothing waiting is started from this process. */
export function setQueuedTurnRunner(r: Runner): void { runner = r; }

/**
 * A context with nothing in it, taken when this module loads: a waiting message starts from the end of
 * another turn, and must not carry that turn's conversation, account wall or collected cards.
 */
const clean = AsyncLocalStorage.snapshot();

const keyOf = (businessId: number, thread: number): string => `${businessId}:${thread}`;
/** Turns in a conversation running in this process right now. */
const busyHere = new Map<string, number>();
const up = (k: string) => busyHere.set(k, (busyHere.get(k) ?? 0) + 1);
const down = (k: string) => { const n = (busyHere.get(k) ?? 1) - 1; if (n > 0) busyHere.set(k, n); else busyHere.delete(k); };
/** A conversation whose next message is being looked for: never two lookers at once. */
const looking = new Set<string>();
/** Conversations a message was kept in while a look was under way: looked at once more when it ends. */
const lookAgain = new Set<string>();

/**
 * Around every chat turn (the `dashboard.chat` handler). `began` is called once the turn knows its
 * conversation; when the turn ends, however it ends, the next message waiting there goes.
 */
export async function chatTurnAround<T>(fn: (began: (businessId: number, thread: number) => void) => Promise<T>): Promise<T> {
  let at: { businessId: number; thread: number } | null = null;
  try {
    return await fn((businessId, thread) => {
      if (at) return;
      at = { businessId, thread };
      up(keyOf(businessId, thread));
    });
  } finally {
    const was = at as { businessId: number; thread: number } | null;
    if (was) {
      down(keyOf(was.businessId, was.thread));
      startNext(was.businessId, was.thread);
    }
  }
}

/** Keep a message sent while a turn runs. Returns the id its turn will run under. */
export async function queueTurn(businessId: number, userId: number, input: Omit<QueuedInput, "runId">): Promise<{ runId: string }> {
  const db = await getDb();
  if (!db) throw new Error("The message could not be kept right now. Send it again in a moment.");
  const runId = randomUUID();
  const kept: QueuedInput = storable({ ...input, runId });
  await db.insert(jobs).values({
    businessId, kind: QUEUED_KIND, label: input.after ? "A message waiting for a report to be read" : "A message waiting its turn", status: "queued",
    threadId: input.threadId,
    result: storable({ userId, place: PLACE, input: kept, ...(input.after ? { after: input.after } : {}) }),
  } as never);
  console.log(`[Queue] biz=${businessId} thread=${input.threadId} message kept run=${runId}`);
  // Nothing running there any more (the reply landed while this was on its way): it goes now.
  startNext(businessId, input.threadId);
  return { runId };
}

/**
 * The conversation a running turn is in, by the id its screen made (a first message of a new chat does
 * not know its number yet). Asked for up to `waitMs`, since the turn learns it a moment after it starts.
 * Null when it is not known by then.
 */
export async function threadOfTurn(businessId: number, runId: string, waitMs = 15_000): Promise<number | null> {
  const until = Date.now() + waitMs;
  for (;;) {
    const db = await getDb();
    if (db) {
      const [row] = await db.select({ thread: jobs.threadId }).from(jobs)
        .where(and(eq(jobs.businessId, businessId), eq(jobs.kind, TURN_KIND), sql`${jobs.result}->>'runId' = ${runId}`))
        .orderBy(sql`${jobs.id} desc`).limit(1);
      if (row?.thread != null) return row.thread;
    }
    if (Date.now() >= until) return null;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** The messages waiting in a conversation, in order, and the one of them running now. */
export async function queuedIn(businessId: number, thread: number): Promise<Array<{ runId: string; text: string; sentAt: Date; running: boolean; startedAt: Date | null }>> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({
    status: jobs.status, createdAt: jobs.createdAt, startedAt: jobs.startedAt,
    runId: sql<string>`${jobs.result}->'input'->>'runId'`, text: sql<string>`${jobs.result}->'input'->>'message'`,
  }).from(jobs).where(and(
    eq(jobs.businessId, businessId), eq(jobs.kind, QUEUED_KIND), inArray(jobs.status, ["queued", "running"]),
    eq(jobs.threadId, thread),
  )).orderBy(asc(jobs.id));
  return rows.map((r) => ({ runId: r.runId, text: r.text, sentAt: r.createdAt as Date, running: r.status === "running", startedAt: (r.startedAt as Date | null) ?? null }));
}

/**
 * THE TURN BEING ANSWERED IN THIS CONVERSATION, FOR A SCREEN OPENED AGAIN (the test lane's retest, 10-15: after a reload
 * during a reply the page showed neither the question nor its answer). The live turn's row (turnRecovery.ts), its id, his
 * words and when it began; with the messages waiting behind it, so the screen shows it running and reads the conversation
 * again when it ends. [] when none.
 */
export async function turnRunningIn(businessId: number, thread: number): Promise<Array<{ runId: string; text: string; sentAt: Date; running: boolean; startedAt: Date | null }>> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({
    createdAt: jobs.createdAt, startedAt: jobs.startedAt,
    runId: sql<string>`${jobs.result}->>'runId'`, text: sql<string>`${jobs.result}->'input'->>'message'`,
  }).from(jobs).where(and(
    eq(jobs.businessId, businessId), eq(jobs.kind, TURN_KIND), eq(jobs.status, "running"),
    sql`extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0) <= ${DEAD_AFTER_S}`,
    sql`(${jobs.threadId} = ${thread} or ${jobs.result}->'input'->>'threadId' = ${String(thread)})`,
  )).orderBy(asc(jobs.id));
  return rows.filter((r) => !!r.runId).map((r) => ({ runId: r.runId, text: r.text ?? "", sentAt: r.createdAt as Date, running: true, startedAt: (r.startedAt as Date | null) ?? null }));
}

/** Is a turn running in this conversation, here or on another server? */
async function threadBusy(businessId: number, thread: number): Promise<boolean> {
  if ((busyHere.get(keyOf(businessId, thread)) ?? 0) > 0) return true;
  const db = await getDb();
  if (!db) return true;
  const [row] = await db.select({ id: jobs.id }).from(jobs).where(and(
    eq(jobs.businessId, businessId), eq(jobs.status, "running"),
    sql`(
      (${jobs.kind} = ${TURN_KIND}
        and extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0) <= ${DEAD_AFTER_S}
        and (${jobs.threadId} = ${thread} or ${jobs.result}->'input'->>'threadId' = ${String(thread)}))
      or (${jobs.kind} = ${QUEUED_KIND} and ${jobs.threadId} = ${thread})
    )`,
  )).limit(1);
  return !!row;
}

/** Look for the next message waiting in a conversation and start it, from a clean context. Never throws. */
function startNext(businessId: number, thread: number): void {
  clean(() => { void runNext(businessId, thread).catch((e) => console.error(`[Queue] biz=${businessId} thread=${thread} could not start the next message:`, (e as Error)?.message)); });
}

async function runNext(businessId: number, thread: number): Promise<void> {
  if (!runner) return;
  const k = keyOf(businessId, thread);
  // A look already under way may have read the queue before this message was in it: it looks once more when it ends
  // (the overnight read, 10-18: a message kept in that moment waited for the minute's sweep).
  if (looking.has(k)) { lookAgain.add(k); return; }
  looking.add(k);
  try {
    await withBusinessScope(businessId, async () => {
      if (await threadBusy(businessId, thread)) return;
      const db = await getDb();
      if (!db) return;
      // A message waiting for a report's reading that failed or is stuck is closed and said first (2.7, 1eg-a): never answered on missing data.
      await closeWaitsThatCannotRun(businessId, thread);
      const [next] = await db.select({ id: jobs.id }).from(jobs).where(and(
        eq(jobs.businessId, businessId), eq(jobs.kind, QUEUED_KIND), eq(jobs.status, "queued"),
        eq(jobs.threadId, thread), sql`coalesce(${jobs.result}->>'place', '') = ${PLACE}`,
        // One still waiting for a reading is not next; a later message goes on (2.7, 1eg-a).
        sql`not exists (select 1 from "jobs" w where w."id" in (select (x)::int from jsonb_array_elements_text(coalesce(${jobs.result}->'after'->'jobIds', '[]'::jsonb)) x) and w."status" in ('queued', 'running', 'held'))`,
      )).orderBy(asc(jobs.id)).limit(1);
      if (!next) return;
      // Claimed in one statement, so two servers cannot both take it.
      const [row] = await db.update(jobs)
        .set({ status: "running", startedAt: sql`now()`, result: sql`${jobs.result} || jsonb_build_object('boot', ${BOOT}::text)` } as never)
        .where(and(eq(jobs.id, next.id), eq(jobs.status, "queued")))
        .returning({ id: jobs.id, result: jobs.result });
      if (!row) return;
      // Busy here from this moment, before anyone else looks.
      up(k);
      const r = row.result as { userId?: number; input?: QueuedInput } | null;
      console.log(`[Queue] biz=${businessId} thread=${thread} answering waiting message #${row.id} run=${r?.input?.runId}`);
      clean(() => { void answer(businessId, thread, row.id, r); });
    });
  } finally {
    looking.delete(k);
    if (lookAgain.delete(k)) startNext(businessId, thread);
  }
}

/**
 * A MESSAGE WAITING FOR A REPORT'S READING THAT CANNOT RUN (2.7, 1eg-a): a reading that failed, or one running past READING_STUCK_AFTER_MS.
 * Its row is marked failed (never deleted, rule 5), his conversation says why with his words, from code, and a stuck one tells our team.
 */
async function closeWaitsThatCannotRun(businessId: number, thread: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const waiting = await db.select({ id: jobs.id, result: jobs.result }).from(jobs).where(and(
    eq(jobs.businessId, businessId), eq(jobs.kind, QUEUED_KIND), eq(jobs.status, "queued"),
    sql`(${jobs.result}->>'thread')::int = ${thread}`, sql`coalesce(${jobs.result}->>'place', '') = ${PLACE}`, sql`${jobs.result}->'after' is not null`,
  ));
  for (const w of waiting) {
    const r = w.result as { after?: { jobIds?: number[] }; input?: QueuedInput } | null;
    const ids = (r?.after?.jobIds ?? []).filter((n) => Number.isInteger(n));
    if (!ids.length) continue;
    const reads = await db.select({ id: jobs.id, status: jobs.status, startedAt: jobs.startedAt }).from(jobs).where(and(eq(jobs.businessId, businessId), inArray(jobs.id, ids)));
    const failed = reads.some((x) => x.status === "failed") || reads.length < ids.length;
    const stuck = !failed && reads.some((x) => x.status === "running" && x.startedAt != null && Date.now() - new Date(x.startedAt).getTime() > READING_STUCK_AFTER_MS);
    if (!failed && !stuck) continue;
    const words = (r?.input?.message ?? "").replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
    const why = failed ? "report_not_read" : "report_reading_stuck";
    const [closed] = await db.update(jobs).set({ status: "failed", finishedAt: sql`now()`, error: why } as never)
      .where(and(eq(jobs.id, w.id), eq(jobs.status, "queued"))).returning({ id: jobs.id });
    if (!closed) continue;
    console.error(`[Queue] biz=${businessId} thread=${thread} waiting message #${w.id} not answered: ${why} (reads ${ids.join(", ")})`);
    const line = failed
      ? `Your report could not be read, so this was not done: "${words}". Send it again once the report is read.`
      : `Your report's reading is taking much longer than it should, so this was not done yet: "${words}".`;
    await withBusinessScope(businessId, () => withThread(thread, async () => {
      await insertFeedItem({ businessId, feedType: "assistant_message", agentType: "system", content: line, metadata: { kind: "waiting_message_not_run", why } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      await insertChatMessage({ businessId, role: "assistant", content: line } as never).catch((e) => backgroundWriteFailed("the not-done line in his conversation", e));
    })).catch((e) => backgroundWriteFailed("the not-done note", e));
    if (stuck) {
      await (await import("./sendDoor")).sendOwnMail({ kind: "team" }, { subject: `[Stuck] a report's reading for business #${businessId}`, text: `A report's reading (job ${ids.join(", ")}) has run past ${READING_STUCK_AFTER_MS / 60_000} minutes, so a message waiting on it was not answered: "${words}".` })
        .catch((e) => backgroundWriteFailed("the stuck-reading note to our team", e));
    }
  }
}

/** Answer one waiting message as his own turn; mark its row; say a failure in the conversation; then the next. */
async function answer(businessId: number, thread: number, id: number, r: { userId?: number; input?: QueuedInput } | null): Promise<void> {
  const k = keyOf(businessId, thread);
  let failed: string | null = null;
  const words = r?.input?.message ?? "";
  try {
    const user = r?.userId ? await getUserById(r.userId) : null;
    if (!user || !r?.input || !runner) failed = "who sent it could not be found";
    else {
      // The same shape a signed-in request carries: never the password hash.
      const { passwordHash: _hash, ...sessionUser } = user;
      await runner(sessionUser, r.input);
    }
  } catch (e) {
    failed = (e as Error)?.message || "the turn ended in an error";
  } finally {
    down(k);
  }
  const db = await getDb().catch((e) => backgroundWriteFailed(`marking waiting message #${id}'s row`, e));
  await outsideScope(async () => {
    if (db) await db.update(jobs).set({ status: failed ? "failed" : "done", finishedAt: sql`now()`, error: failed } as never).where(eq(jobs.id, id)).catch((e) => backgroundWriteFailed("marking the waiting message's row", e));
  });
  if (failed) {
    console.error(`[Queue] biz=${businessId} waiting message #${id} could not be answered: ${failed}`);
    const line = `Your message could not be answered: "${words.replace(/\s+/g, " ").trim()}". Please send it again.`; // parse-only: whitespace and line breaks
    await withBusinessScope(businessId, () => withThread(thread, async () => {
      await insertFeedItem({ businessId, feedType: "assistant_message", agentType: "system", content: line, metadata: { kind: "queued_message_failed" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      await insertChatMessage({ businessId, role: "assistant", content: line } as never).catch((e) => backgroundWriteFailed("the could-not-answer line in his conversation", e));
    })).catch((e) => backgroundWriteFailed("the could-not-answer note", e));
  }
  startNext(businessId, thread);
}

/**
 * The scheduler's tick: start any message still waiting where nothing runs (a restart in between), and
 * put back in line a message whose server stopped before its turn ever started.
 */
export async function runWaitingQueuedTurns(): Promise<number> {
  if (!runner) return 0;
  return outsideScope(async () => {
    const db = await getDb();
    if (!db) return 0;
    // Running on a server that is gone, with no turn of its own ever written: back in line, once more.
    // One whose turn was written is that turn's: it is ended with it (its own recovery answers it or tells).
    const orphans = await db.select({ id: jobs.id, businessId: jobs.businessId, runId: sql<string>`${jobs.result}->'input'->>'runId'` }).from(jobs).where(and(
      eq(jobs.kind, QUEUED_KIND), eq(jobs.status, "running"),
      sql`coalesce(${jobs.result}->>'boot', '') <> ${BOOT}`, sql`coalesce(${jobs.result}->>'place', '') = ${PLACE}`,
      sql`${jobs.startedAt} < now() - make_interval(secs => ${DEAD_AFTER_S * 2})`,
    ));
    for (const o of orphans) {
      const [turn] = await db.select({ status: jobs.status }).from(jobs)
        .where(and(eq(jobs.businessId, o.businessId), eq(jobs.kind, TURN_KIND), sql`${jobs.result}->>'runId' = ${o.runId}`)).orderBy(sql`${jobs.id} desc`).limit(1);
      if (!turn) {
        await db.update(jobs).set({ status: "queued", startedAt: null } as never).where(and(eq(jobs.id, o.id), eq(jobs.status, "running")));
        console.log(`[Queue] waiting message #${o.id} biz=${o.businessId}: its server stopped before it started; back in line`);
      } else if (turn.status !== "running") {
        await db.update(jobs).set({ status: turn.status === "failed" ? "failed" : "done", finishedAt: sql`now()` } as never).where(and(eq(jobs.id, o.id), eq(jobs.status, "running")));
      }
    }
    const waiting = await db.selectDistinct({ businessId: jobs.businessId, thread: jobs.threadId }).from(jobs).where(and(
      eq(jobs.kind, QUEUED_KIND), eq(jobs.status, "queued"), sql`coalesce(${jobs.result}->>'place', '') = ${PLACE}`,
    ));
    for (const w of waiting) startNext(w.businessId, w.thread ?? 0);
    return waiting.length;
  });
}
