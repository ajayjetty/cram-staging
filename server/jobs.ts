/**
 * Work that outlasts a chat turn.
 *
 * Reading a forty page memorandum, pulling comparable sales, importing an export: fifteen
 * to forty five seconds each. A turn that waits either times out or leaves the owner
 * staring at a frozen box, and both read as broken software rather than as slow work.
 *
 * So the turn acknowledges immediately and the work runs behind it. Three rules:
 *
 *   SAY IT STARTED, IN THEIR WORDS. "Reading 405 Kestrow" is a sentence about their
 *   building. "Job queued" is a sentence about our architecture.
 *
 *   A FAILURE IS REPORTED, NEVER SILENT. Background work that dies quietly is worse than
 *   work that never started, because the owner waits for something nobody is doing.
 *
 *   ONE ROW PER JOB. In memory, a restart loses every running job with no trace. A row
 *   that says "running" and stopped moving is recoverable, and visible, which matters
 *   more.
 *
 * WORK A RESTART CUT IS STARTED AGAIN BY ITSELF, ONCE (Improvement 87, second half). The live
 * app restarted about twenty times on 10-01, and each one ended whatever document was being
 * made: the row was marked "the server restarted while this was running" up to fifteen minutes
 * later, and he had to ask again. Now a job can say HOW TO START IT AGAIN (a registered name
 * and plain arguments, kept on its own row), its process touches the row every few seconds,
 * and the next process finds a row nobody is touching and runs it again. Once: a job cut a
 * second time is told, as before. A job with no way to start again, or one too old to matter,
 * is told at once instead of fifteen minutes later. It is the same shape as a chat turn caught
 * in a restart (server/turnRecovery.ts), and it lives on the same column of the same table.
 */
import { createHash, randomUUID } from "node:crypto";
import { currentThread, threadColumn, withThread } from "./_core/threadScope";
import { withUsage } from "./_core/usageScope";
import { outsideToolCall } from "./_core/toolCallScope";
import { and, desc, eq, inArray, ne, notInArray, sql, SQL } from "drizzle-orm";
import { inList } from "./inList";
import { jobs } from "../drizzle/schema";
import { getDb, insertFeedItem } from "./db";
import { sendPush } from "./push";
import { outsideScope, outsideTransaction, timedJob, withBusinessScope } from "./tenant";
import { logDone, plainLine } from "./today";
import { agentTypeFor } from "../shared/workOwners";
import { backgroundWriteFailed, optionalRead } from "./notRead";
import { PLACE } from "./_core/place";

export type JobKind = "intake" | "enrichment" | "import" | "index" | "document";

export type JobHandle = {
  id: number; label: string;
  /** True when this run is the second one: the first was cut by a restart. The work says so in what it delivers. */
  again?: boolean;
  /** What marks two rows as the same piece of work (jobKey): kept on the row after it ends. */
  key?: string;
};

/** How a job is started again: the name its work is registered under and plain arguments (they are stored as JSON). The conversation
 *  it was asked in is the row's own typed column (jobs.threadId, tracker 21-25 T5), never part of this. */
export type Resume = { name: string; args: Record<string, unknown> };

/**
 * A value as the database will take it: Postgres refuses a NUL character inside JSON, and half
 * of a character pair. A file saved as "Unicode text" carries NULs, and with one in the record
 * the whole row failed to write, silently (the read, 10-02). Strings are cleaned, nothing else.
 */
export function storable<T>(value: T): T {
  const clean = (t: string): string => {
    // parse-only: lone UTF-16 surrogates
    const whole = (t as string & { toWellFormed?: () => string }).toWellFormed?.() ?? t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
    return whole.split("\u0000").join("");
  };
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "string" ? clean(v) : v))) as T;
}
/**
 * What makes two jobs THE SAME WORK: how it is started again, to the letter (the name, every
 * argument, the conversation). Not its label: every survey is "building the availability
 * survey" and every paste "Reading what you sent", so by label a survey for one client ended
 * the cut survey for another without a word (the second read, 10-02). Kept on the row after
 * the job ends, when what it would be started again from is taken off.
 */
export function jobKey(resume: Resume, /** The conversation, for work that is the same work only in the same chat (a chat's job, a batch's watch); else 0. */ chat = 0): string {
  // THE SAME BYTES AS EVERY KEY WRITTEN BEFORE (tracker 21-25 T5, rule 18): the conversation it hashed was the resume's own, passed only
  // by work keyed by its chat (routers.ts a chat's job, reportBatch.ts a batch's watch); every other key hashed 0, and the readers'
  // lookups by name and arguments (marketReportReader.ts, reportBatch.ts) still find the same rows.
  return createHash("sha256").update(JSON.stringify([resume.name, resume.args, chat])).digest("hex").slice(0, 32);
}
type Again = (businessId: number, args: Record<string, unknown>, job: JobHandle) => Promise<JobOutcome>;
const AGAIN = new Map<string, Again>();
/** Register the work behind a name, once, where that work lives. The first registration stands. */
export function startAgainWith(name: string, work: Again): void {
  if (!AGAIN.has(name)) AGAIN.set(name, work);
}

/** This process. A row carrying another process's id, gone quiet, belongs to a dead one. */
const BOOT = randomUUID();
const BEAT_MS = 15_000;
/** Three missed beats: its process is gone. */
export const JOB_DEAD_AFTER_S = 45;
/** A reason written as a clause, as a sentence: a capital first, a full stop last. Pure. */
export const asSentence = (m: string): string => {
  const t = m.trim();
  if (!t) return t;
  const head = t.charAt(0).toUpperCase() + t.slice(1);
  // parse-only: ending punctuation
  return /[.!?…]$/.test(head) ? head : `${head}.`;
};

/** Older than this, he has long moved on: it is told, not started again out of nowhere. */
export const JOB_TOO_OLD_S = 30 * 60;
const LOOK_EVERY_MS = 30_000;
/** Said in front of what a job started again delivers. */
/**
 * A job's failure on his feed: the direct error, and nothing of ours beside it (the owner, 10-05;
 * audit category C, 10-06: the old line ended on a promise to pick it up that code made). Pure.
 */
export function jobFailedLine(label: string, why: string): string {
  return `⚠️ "${label}" failed. The error: ${asSentence(why.trim() || "no message came with it")}`;
}

export const STARTED_AGAIN = "The app restarted while I was working on this, so I started it again.";

/** Rows this process is working on right now. */
const liveRows = new Set<number>();

/** Touch every row this process is working on: "still alive". */
export async function beatLiveJobs(): Promise<void> {
  if (!liveRows.size) return;
  // Outside any account's scope: the timer is armed inside the first job's request and beats
  // every account's running job from then on (the same reason as a turn's beat).
  await outsideScope(async () => {
    const db = await getDb();
    if (!db) return;
    // Only a row that is still THIS process's: one another process has claimed is no longer beaten from here.
    await db.update(jobs)
      .set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || jsonb_build_object('beat', extract(epoch from now())::bigint)` } as never)
      .where(and(inList(jobs.id, Array.from(liveRows)), eq(jobs.status, "running"), sql`coalesce(${jobs.result}->>'boot', ${BOOT}) = ${BOOT}`));
  });
}
let beatTimer: ReturnType<typeof setInterval> | null = null;
function keepBeating(): void {
  if (beatTimer) return;
  beatTimer = setInterval(() => { void beatLiveJobs().catch((e) => backgroundWriteFailed("the heartbeat on running work", e)); }, BEAT_MS);
  beatTimer.unref?.();
}

export type JobOutcome = {
  /** One line for the feed, in the owner's language. */
  message: string;
  /** Where the result lives, if it produced something to open. */
  link?: string;
  cta?: string;
  /** Anything the caller wants recorded on the row. */
  result?: Record<string, unknown>;
  /** Worth a notification on the phone, or not. Most things are not. */
  notify?: boolean;
};

async function setStatus(id: number, patch: Record<string, unknown>): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(jobs).set(patch as never).where(eq(jobs.id, id)).catch((e) => backgroundWriteFailed("the status of a work row", e));
}
/**
 * A running job says what it is doing NOW (the Market Report Reader, 10-05: seven reads queued one
 * behind another all said "Reading the listings in ..." while six of them waited). A job that
 * waited and now starts takes its working label, and its clock starts with the work, so the time
 * it waited counts toward neither its elapsed seconds nor the two hours after which it is stuck.
 * Only while it is still running. Never throws.
 */
export async function relabelRunningJob(id: number, label: string, opts: { startClock?: boolean; /** Waiting its turn behind other work, not working yet (see decideCut). */ waiting?: boolean } = {}): Promise<void> {
  if (!id) return;
  const db = await getDb();
  if (!db) return;
  await db.update(jobs).set({
    label: storable(label).slice(0, 240), ...(opts.startClock ? { startedAt: new Date() } : {}),
    ...(opts.waiting !== undefined ? { result: sql`coalesce(${jobs.result}, '{}'::jsonb) || jsonb_build_object('waiting', ${opts.waiting}::boolean)` } : {}),
  } as never)
    .where(and(eq(jobs.id, id), eq(jobs.status, "running"))).catch((e) => backgroundWriteFailed("the label of a running work row", e));
}

/**
 * The outcome of a job THIS process ran, written only while the row is still RUNNING and still
 * its own. "mine": this process ended the row, and what the job made is its to deliver. "not
 * mine": another process claimed the row or already ended it, and nothing is delivered from
 * here (the second read: a finished row has no process on it, so a slow old process wrote
 * over the new one's result, flipped a done row to failed, and both delivered). "failed": the
 * write itself failed; the caller says what it has, since work that ends in silence is worse.
 */
async function finishOwn(id: number, patch: Record<string, unknown>, /** A job ended as stuck after two hours that then finishes is still this process's to deliver (Bug 304). */ late = false): Promise<"mine" | "late" | "not mine" | "failed"> {
  const db = await getDb();
  if (!db) return "failed";
  const mine = and(eq(jobs.id, id), eq(jobs.status, "running"), sql`${jobs.result}->>'boot' = ${BOOT}`);
  const stuck = and(eq(jobs.id, id), eq(jobs.status, "failed"), sql`${jobs.result}->>'boot' = ${BOOT}`, sql`${jobs.result}->>'stuck' = 'true'`);
  try {
    // THE CONVERSATION STAYS ON THE ROW WHEN IT ENDS (the owner's panel, 10-21): it is the row's own column (jobs.threadId), which a
    // result written at the end never touches (tracker 21-25 T5).
    const kept = patch;
    if ((await db.update(jobs).set(kept as never).where(mine).returning({ id: jobs.id })).length) return "mine";
    if (late && (await db.update(jobs).set({ ...kept, error: null } as never).where(stuck).returning({ id: jobs.id })).length) return "late";
    return "not mine";
  } catch (e) {
    // What the work handed back could not be stored: the row is ended without it, so it is never left "running" with a way to start it again after it has delivered.
    console.error(`[jobs] could not record the outcome of #${id}:`, (e as Error)?.message);
    try {
      const { result: _dropped, ...rest } = patch;
      return (await db.update(jobs).set({ ...rest, result: null } as never).where(mine).returning({ id: jobs.id })).length ? "mine" : "not mine";
    } catch { return "failed"; }
  }
}

/**
 * Start work and return immediately.
 *
 * The promise resolves as soon as the job is RECORDED, not when the work finishes. That
 * is the entire point: the caller writes its acknowledgement and returns, and the owner
 * gets their chat window back.
 *
 * Nothing here throws into the caller. A job that cannot even be recorded still runs,
 * because losing the work is worse than losing the bookkeeping.
 */
export async function runInBackground(
  businessId: number,
  kind: JobKind,
  label: string,
  work: (job: JobHandle) => Promise<JobOutcome>,
  /** How to start it again if a restart cuts it. Without it, a cut job is told and not run. */
  resume?: Resume,
  /**
   * waiting: it waits its turn behind other work before it starts (relabelRunningJob says when it starts). send: a send asked with the
   * document it makes (0217), kept on its row from the start, typed, waiting until the job holds it (sendAfterOf, keepSendOutcome).
   */
  opts: { waiting?: boolean; send?: { toContactId: number; note?: string | null }; /** The conversation that asked for the work (tracker 21-25 T5): given by a caller with no conversation in scope (an upload names the chat open on his screen); else the one in scope. */ thread?: number;
    /** The same work only in the same chat (a chat's own job, a batch's watch): its key holds the chat (jobKey). */ keyedByChat?: boolean;
    /** What a document job makes its document for (2.7 G1): the deal or client search by #id, and its tool; a send asked later is kept on it. */
    target?: DocumentTarget } = {},
): Promise<JobHandle> {
  // THE CHAT THAT ASKED FOR IT, KEPT TYPED ON ITS ROW WHEN IT IS MADE (L117: a file read started in one chat listed in the next one
  // opened): its work runs in that chat, so every change it writes is that chat's, whatever is open when it ends.
  const thread = opts.thread ?? currentThread();
  // A label from a file's name can carry a NUL (Bug 304): the row was refused, twice, and the job ran unrecorded.
  label = storable(label);
  const db = await getDb();
  let id = 0;
  if (db) {
    const send = opts.send ? { sendToContactId: opts.send.toContactId, sendNote: opts.send.note?.trim() ? storable(opts.send.note) : null, sendStatus: "waiting" } : {};
    const target = opts.target ? { dealId: opts.target.dealId ?? null, searchId: opts.target.searchId ?? null, documentJob: opts.target.documentJob.slice(0, 40) } : {};
    // Which process runs it and its first beat are on the row from the start, with how to start it again.
    const write = async (record: Record<string, unknown>) => {
      const [row] = await db.insert(jobs).values({
        ...send, ...target,
        businessId, kind, label: label.slice(0, 240), status: "running", startedAt: new Date(), threadId: thread,
        result: sql`${JSON.stringify(record)}::jsonb || jsonb_build_object('beat', extract(epoch from now())::bigint)`,
      } as never).returning();
      return row?.id ?? 0;
    };
    // The conversation it was asked in is on the row (threadId) whether or not it can be started again: a job that is told, not run, is told THERE.
    const where = { boot: BOOT, place: PLACE, ...(opts.waiting ? { waiting: true } : {}) };
    try {
      id = await write({ ...where, ...(resume ? { resume: storable(resume), key: jobKey(resume, opts.keyedByChat ? thread : 0) } : {}) });
    } catch (e) {
      // A ROW IS ALWAYS WRITTEN. What it would be started again from could not be kept: the job
      // runs with a row that says who runs it and nothing more, as every job did before this.
      console.error(`[jobs] could not keep how to start "${label}" again:`, (e as Error)?.message);
      // When even that cannot be written the job runs with no row (id stays 0), and our log says so.
      id = (await write(where).catch((e) => backgroundWriteFailed(`the job row for "${label}"`, e))) ?? id;
    }
  }
  const handle: JobHandle = { id, label, ...(resume ? { key: jobKey(resume, opts.keyedByChat ? thread : 0) } : {}) };
  void withThread(thread, async () => { runRow(businessId, kind, handle, work); });
  return handle;
}

/** What a document job makes its document for (2.7 G1): the deal or client search by #id, and the tool it runs. */
export type DocumentTarget = { dealId?: number; searchId?: number; documentJob: string };

/** A whole #id, or none. Pure. */
const idOf = (v: unknown): number | undefined => { const n = Array.isArray(v) ? Number(v[0]) : Number(v); return Number.isInteger(n) && n > 0 ? n : undefined; };

/**
 * WHAT A DOCUMENT TOOL'S CALL MAKES ITS DOCUMENT FOR (2.7 G1), FROM ITS TYPED INPUT: the deal (dealId, or dealIds' one) and the client search
 * (searchId, or searchIds' one), at the top of the input or under the one document it names (fill_document); a survey changed (surveyId) is its
 * own survey's search and deal, read from its row. By typed keys and ids only; no word read. Null when it names neither.
 */
export async function documentTargetOf(businessId: number, documentJob: string, input: Record<string, unknown>): Promise<DocumentTarget | null> {
  const doc = typeof input.document === "string" && input[input.document] && typeof input[input.document] === "object" ? input[input.document] as Record<string, unknown> : {};
  let dealId = idOf(input.dealId ?? input.dealIds ?? doc.dealId ?? doc.dealIds);
  let searchId = idOf(input.searchId ?? input.searchIds ?? doc.searchId ?? doc.searchIds);
  const surveyId = idOf(input.surveyId);
  if (surveyId != null && dealId == null && searchId == null) {
    const { getDeliverablesByBusinessId } = await import("./db");
    const d = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; dealId?: number | null; searchId?: number | null }>).find((x) => x.id === surveyId);
    dealId = d?.dealId ?? undefined; searchId = d?.searchId ?? undefined;
  }
  return dealId != null || searchId != null ? { ...(dealId != null ? { dealId } : {}), ...(searchId != null ? { searchId } : {}), documentJob } : null;
}

/**
 * A SEND ASKED WHILE A DOCUMENT JOB FOR ITS DEAL OR SEARCH RUNS (2.7 G1): kept on that job's row (the newest running one of the jobs named,
 * keeping no send yet),
 * held when the job files its document (routers.ts capabilityJob). Returns the job's #id, or null when none runs. A failed read throws.
 */
export async function keepSendOnRunningJob(businessId: number, target: { dealId?: number; searchId?: number }, jobsOf: readonly string[], send: { toContactId: number; note?: string | null }): Promise<number | null> {
  if ((target.dealId == null && target.searchId == null) || !jobsOf.length) return null;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { desc, isNull } = await import("drizzle-orm");
  const on = target.dealId != null ? eq(jobs.dealId, target.dealId) : eq(jobs.searchId, target.searchId!);
  const [row] = await db.select({ id: jobs.id }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.status, "running"), on, inArray(jobs.documentJob, [...jobsOf]), isNull(jobs.sendStatus))).orderBy(desc(jobs.id)).limit(1);
  if (!row) return null;
  await db.update(jobs).set({ sendToContactId: send.toContactId, sendNote: send.note?.trim() ? storable(send.note) : null, sendStatus: "waiting" } as never)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.id, row.id)));
  return row.id;
}

/**
 * The send a job's row keeps (0217) while it still waits, read back typed by the job's #id; null when it keeps none or it was already held
 * (a run started again after a restart holds nothing twice). A failed read throws: never "no send".
 */
export async function sendAfterOf(businessId: number, jobId: number): Promise<{ toContactId: number; note: string | null } | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ to: jobs.sendToContactId, note: jobs.sendNote }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.id, jobId), eq(jobs.sendStatus, "waiting"))).limit(1);
  return row?.to != null ? { toContactId: row.to, note: row.note } : null;
}

/** Where a job's send stands (0217), written on its row typed: the document it carried and the waiting item his yes runs. */
export async function keepSendOutcome(businessId: number, jobId: number, o: { status: "held" | "not_held" | "refused" | "no_document"; documentId?: number; heldStepId?: number; heldTaskId?: number }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(jobs).set({ sendStatus: o.status, sendDocumentId: o.documentId ?? null, sendHeldStepId: o.heldStepId ?? null, sendHeldTaskId: o.heldTaskId ?? null } as never)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.id, jobId)));
}

/** The id of the same work (by its key) asked after row `id`, running or done; 0 when none. Optional by design: when it cannot be read, this one delivers too (he may see it twice, never none). */
async function askedAgainSince(businessId: number, kind: string, id: number, key: string): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db.select({ id: jobs.id }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.kind, kind as never), sql`${jobs.id} > ${id}`, inArray(jobs.status, ["running", "done"]), sql`${jobs.result}->>'key' = ${key}`))
    .limit(1).catch((e) => optionalRead("whether the same work was asked again", e)) ?? [];
  return row?.id ?? 0;
}

/** The work of one job row, detached: its outcome written to the row, the feed and the phone. */
function runRow(businessId: number, kind: string, handle: JobHandle, work: (job: JobHandle) => Promise<JobOutcome>): void {
  const { id, label } = handle;
  // Deliberately not awaited. The caller returns while this runs.
  void (async () => {
    running++;
    if (id) { liveRows.add(id); keepBeating(); }
    try {
      // Background work is no tool call (toolCallScope.ts): its writes are its own, never the chat call's that started it,
      // and never in the change set or the transaction of the change that started it (that one commits without it).
      const { outsideChangeSet } = await import("./entities/store");
      let out = await withUsage({ businessId, feature: String(kind) }, () => outsideToolCall(() => outsideChangeSet(() => outsideTransaction(() => work(handle)))));
      // STARTED AGAIN BY THE RECOVERY, AND HE ASKED AGAIN MEANWHILE (Bug 304): both ran and both
      // delivered. The later ask is the one that counts, as at recovery: this one ends without a word.
      if (id && handle.again && handle.key) {
        const later = await askedAgainSince(businessId, kind, id, handle.key);
        if (later) {
          await finishOwn(id, { status: "done", finishedAt: new Date(), result: { askedAgain: later, key: handle.key } });
          console.log(`[jobs] #${id} "${label}" was asked again (#${later}) while it ran again; that one delivers`);
          return;
        }
      }
      if (id) {
        // The row is ended FIRST, and only the process that ended it delivers.
        const ended = await finishOwn(id, { status: "done", finishedAt: new Date(), result: storable({ ...(out.result ?? {}), ...(handle.key ? { key: handle.key } : {}) }) }, true);
        if (ended === "not mine") { console.log(`[jobs] #${id} "${label}" was taken or ended by another process; nothing is delivered from here`); return; }
        // A turn that deleted something he told: its job's result carried the words (turnErase.ts), taken out now it is written.
        { const runId = String((out.result as { runId?: unknown } | undefined)?.runId ?? ""); const te = await import("./turnErase"); if (te.scrubPending(runId)) await te.scrubTurnLogs(runId, true); }
        if (ended === "late") out = { ...out, message: `It finished after all: ${out.message}` };
      }
      await logDone(businessId, { what: plainLine(out.message) || label, who: "crew", kind: String(kind), ...(id ? { refType: "job", refId: id } : {}), link: out.link ?? null });
      // When the work already posted its full result INTO the thread (the module-intent
      // path does, with its own crew_answer message), a second task_update feed item is
      // the same answer twice, the survey said "ready" once in full and once as a bare
      // first line. Skip it; the job row is still recorded above for the open-work strip.
      const deliveredToChat = (out.result as { deliveredToChat?: boolean } | undefined)?.deliveredToChat === true;
      if (!deliveredToChat) {
        await insertFeedItem({
          businessId, feedType: "task_update", agentType: agentTypeFor("intake"),
          content: handle.again ? `${STARTED_AGAIN} ${out.message}` : out.message,
          metadata: { ...(out.link ? { link: out.link, cta: out.cta ?? "Open it" } : {}), jobId: id },
        } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      }
      if (out.notify) {
        // The tap lands in the THREAD, where the result message (with its link) is.
        // Without a destination the app just resumed wherever it last was, live, that
        // was the camera, and the owner never found the survey the tap promised.
        // Typed for the 10-22 phone (kind work_done, the conversation it is in by id); `tab` kept so the earlier phone still routes it.
        const thread = threadColumn(currentThread());
        void sendPush(businessId, { title: "That's done", body: out.message.slice(0, 140), kind: "work_done", data: { tab: "chat", ...(thread != null ? { threadId: thread } : {}) } }).catch((e) => backgroundWriteFailed("the phone notification", e));
      }
    } catch (e: unknown) {
      const message = storable((e as { message?: string })?.message ?? "Something went wrong.");
      console.error(`[jobs] ${kind} failed:`, message);
      // What it was working from (a document's text, his sentence) is not left on a row that failed.
      if (id && (await finishOwn(id, { status: "failed", finishedAt: new Date(), error: message, result: sql`${jobs.result} - 'resume'` })) === "not mine") return;
      // Said out loud. Work that dies quietly is worse than work that never started,
      // because the owner waits for something nobody is doing any more.
      await insertFeedItem({
        businessId, feedType: "task_update", agentType: agentTypeFor("intake"),
        // The direct error, as a sentence of its own (Bug 304), and no promise of ours beside it (audit category C, 10-06).
        content: jobFailedLine(label, message),
        metadata: { jobId: id },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    } finally {
      running--;
      if (id) liveRows.delete(id);
    }
  })();
}

/**
 * STOP, FOR WORK IN THE BACKGROUND (Bug 403, a tester, 10-07: he pressed Stop and the letter's job ran on
 * and posted). A job is marked to stop on its own row (any server sees it) and in this process. Work that
 * goes step by step asks before each step (jobStopAsked) and ends there, saying so; work that is one step
 * finishes it, and the reply that stopped the turn says that it will.
 *   which.since        every job of the account still running that began at or after this (the turn's own start)
 *   which.documentIds  the reads of the files sent with that turn (they begin at the upload, just before it)
 * Returns the jobs it marked, each with the name of its work (resume.name) for the caller to say truly.
 */
const stopAsked = new Set<number>();
export async function stopJobsOf(businessId: number, which: { since?: Date; documentIds?: number[] }): Promise<Array<{ id: number; label: string; name: string }>> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ id: jobs.id, label: jobs.label, createdAt: jobs.createdAt, name: sql<string | null>`${jobs.result}->'resume'->>'name'`, doc: sql<string | null>`${jobs.result}->'resume'->'args'->>'documentId'` })
    .from(jobs).where(and(eq(jobs.businessId, businessId), inArray(jobs.status, ["running", "queued"]), notInArray(jobs.kind, ["turn", "queued_turn"])));
  // parse-only: document ids
  const mine = rows.filter((r) => (which.since && new Date(r.createdAt as never).getTime() >= which.since.getTime()) || (r.doc != null && (which.documentIds ?? []).includes(Number(r.doc))));
  if (!mine.length) return [];
  for (const r of mine) stopAsked.add(r.id);
  await db.update(jobs).set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || '{"stop": true}'::jsonb` } as never)
    .where(and(eq(jobs.businessId, businessId), inList(jobs.id, mine.map((r) => r.id)))).catch((e) => console.warn("[jobs] a stop could not be written on its row:", (e as Error)?.message));
  console.log(`[jobs] biz=${businessId} stop asked of ${mine.length} job(s): ${mine.map((r) => `#${r.id} ${r.name ?? "?"}`).join(", ")}`);
  return mine.map((r) => ({ id: r.id, label: r.label, name: r.name ?? "" }));
}
/** Has this job been asked to stop: in this process, else on its row (a Stop pressed on another server). Never throws. */
export async function jobStopAsked(id: number | undefined): Promise<boolean> {
  if (!id) return false;
  if (stopAsked.has(id)) return true;
  const db = await getDb();
  if (!db) return false;
  // Polled at each step: unread this time, the work goes on and the next step asks again.
  const [row] = (await db.select({ stop: sql<string | null>`${jobs.result}->>'stop'` }).from(jobs).where(eq(jobs.id, id)).limit(1).catch((e) => optionalRead(`whether job #${id} was asked to stop`, e))) ?? [];
  if (row?.stop === "true") { stopAsked.add(id); return true; }
  return false;
}
/** The names of work that ends at its next step when asked to stop (each such work says so of itself). */
const endsWhenStopped = new Set<string>();
export function endsAtItsNextStep(name: string): void { endsWhenStopped.add(name); }
/**
 * What a stopped turn says of the background jobs it marked: the ones that end at their next step, and the
 * ones that had already started and finish (one step, not safe to cut part way). Facts only. Pure but for the registry.
 */
export function stoppedJobsLine(marked: Array<{ label: string; name: string }>): string {
  const ending = marked.filter((j) => endsWhenStopped.has(j.name)), finishing = marked.filter((j) => j.name && !endsWhenStopped.has(j.name) && j.name !== "report_batch");
  return [
    // What was stored is said by the work's own message when it ends, never guessed here (Bug 446; the test lane,
    // 10-09: this line said "What it has saved so far stays." and the read's own message "Nothing from it was stored.").
    ...(ending.length ? [`Also stopping: ${ending.map((j) => j.label).join("; ")}.`] : []),
    ...(finishing.length ? [`Already under way and finishing (it cannot be stopped part way): ${finishing.map((j) => j.label).join("; ")}.`] : []),
  ].join("\n\n");
}

/**
 * Background work this process is in the middle of. A deploy stops the old process; it
 * waits for these to finish first (server/_core/index.ts, Bug 30).
 */
let running = 0;
export function backgroundJobsRunning(): number {
  return running;
}

/**
 * Chat turns are recorded here too (server/turnRecovery.ts), so a restart can pick one up.
 * They are not work the owner asked to see: every list of jobs leaves them out.
 */
// A message waiting its turn (queuedTurns.ts) is a chat turn too, not work in the background.
const notATurn = notInArray(jobs.kind, ["turn", "queued_turn"]);

/**
 * A job as a list shows it. NOT its `result`: while it runs that holds what it would be started
 * again from (his sentence, a document's text), which no list needs and which was pulled to the
 * server every fifteen seconds (the read, 10-02). `alive`: its process touched it in the last
 * 45 seconds, so it is running however long ago it started.
 */
const LISTED = {
  id: jobs.id, businessId: jobs.businessId, kind: jobs.kind, label: jobs.label, status: jobs.status, error: jobs.error,
  startedAt: jobs.startedAt, finishedAt: jobs.finishedAt, createdAt: jobs.createdAt,
  alive: sql<boolean>`${jobs.status} = 'running' and extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0) <= ${JOB_DEAD_AFTER_S}`,
};

/** Newest first; every one unless a caller asks for fewer. */
export async function recentJobs(businessId: number, limit?: number) {
  const db = await getDb();
  if (!db) return [];
  const q = db.select(LISTED).from(jobs).where(and(eq(jobs.businessId, businessId), notATurn)).orderBy(desc(jobs.createdAt));
  return limit ? q.limit(limit) : q;
}

/**
 * A job still marked running long after anyone could be watching.
 *
 * This is what makes the row worth having: after a restart the work is gone but the row
 * is not, and somebody has to notice. Called by the scheduler.
 */
export const STALE_AFTER_MS = 15 * 60_000;
/** Still "running" after this long, it is stuck, whoever is touching it. */
export const STUCK_AFTER_S = 2 * 60 * 60;

export async function reapStaleJobs(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  // The age is measured on the DATABASE clock, in SQL. The live columns are plain
  // `timestamp` (no zone), so the driver hands back a bare "06:56:11" that a process in
  // any zone but UTC parses as its own local time: on a laptop in India a job that
  // started ten seconds ago looked five and a half hours old, and the owner got
  // "stopped before it finished" next to a draft that had just landed. Railway runs in
  // UTC, which is the only reason it never showed there.
  // A ROW SOMEBODY IS STILL TOUCHING IS NOT STALE, however long it has run: a job alive past
  // fifteen minutes was told "stopped before it finished" beside the work it then delivered.
  // And a row of THIS place that carries its process is the recovery's to deal with
  // (recoverCutJobs, below): started again, or told at once. What is left for this sweep is
  // what it always had: a row with no process on it, old and untouched.
  // And one thing more: a job still being touched after TWO HOURS is not working, it is stuck
  // (an await that never returns is beaten for ever). It is ended and he is told.
  const running = await db.select({ id: jobs.id, businessId: jobs.businessId, label: jobs.label, stuck: sql<boolean>`${jobs.startedAt} < now() - make_interval(secs => ${STUCK_AFTER_S})` }).from(jobs)
    .where(and(
      eq(jobs.status, "running"),
      notATurn,
      sql`(
        (${jobs.startedAt} < now() - make_interval(secs => ${STALE_AFTER_MS / 1000})
          and extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0) > ${JOB_DEAD_AFTER_S}
          and not (${jobs.result} ? 'boot' and coalesce(${jobs.result}->>'place', '') = ${PLACE}
            and (${jobs.startedAt} > now() - make_interval(secs => ${JOB_TOO_OLD_S * 2}) or coalesce(${jobs.result}->>'waiting', '') = 'true')))
        or (${jobs.startedAt} < now() - make_interval(secs => ${STUCK_AFTER_S}) and coalesce(${jobs.result}->>'waiting', '') <> 'true')
      )`,
    ))
    // The sweep runs again on its timer: unread this time, nothing is ended and nothing is said.
    .catch((e) => optionalRead("the running jobs for the stale sweep", e)) ?? [];
  const stale = running;
  for (const j of stale) {
    // What it was working from is not left on the row (it was, for every row this sweep ended).
    // Ended only while it is still running: the recovery may have told this row a moment ago, and he is told once.
    // A stuck one is marked so: if its own process still finishes it, what it made is delivered (Bug 304).
    const stuck = j.stuck === true || String(j.stuck) === "true";
    const ended = await db.update(jobs).set({
      status: "failed", finishedAt: new Date(),
      error: stuck ? "It ran for more than two hours without finishing." : "The server restarted while this was running.",
      result: stuck ? sql`(coalesce(${jobs.result}, '{}'::jsonb) - 'resume') || '{"stuck": true}'::jsonb` : sql`coalesce(${jobs.result}, '{}'::jsonb) - 'resume'`,
    } as never).where(and(eq(jobs.id, j.id), eq(jobs.status, "running"))).returning({ id: jobs.id }).catch((e) => backgroundWriteFailed(`ending stale job #${j.id}`, e));
    if (!ended?.length) continue;
    await insertFeedItem({
      businessId: j.businessId, feedType: "task_update", agentType: agentTypeFor("intake"),
      content: jobFailedLine(j.label, stuck ? "it ran for more than two hours without finishing" : "the server restarted while this was running"),
      metadata: { jobId: j.id },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  return stale.length;
}

// ── Work a restart cut ───────────────────────────────────────────────────────────

/**
 * What to do with one job whose process died. Pure, for the tests.
 *  - "again": it says how to start it again, that work is registered here, it was not started
 *    again before, and it is not too old.
 *  - "tell": everything else. He is told now, in the words he always was.
 */
export function decideCut(c: { resume: Resume | undefined; registered: boolean; againBefore: boolean; ageS: number; /** He asked for the same work again since: that one is the one that runs. */ askedAgain?: boolean;
  /**
   * It was still waiting its turn when its process died (the owner, 10-05: a waiting read is never
   * stopped on age). It had not begun, so its age says nothing about whether he has moved on, and a
   * restart cut no work of it: it goes back in line, however long it waited, and was not "started again".
   */
  waiting?: boolean }): "again" | "tell" | "leave" {
  if (c.askedAgain) return "leave";
  if (c.waiting) return c.resume && c.registered ? "again" : "tell";
  return c.resume && c.registered && !c.againBefore && c.ageS <= JOB_TOO_OLD_S ? "again" : "tell";
}

type Cut = {
  id: number; businessId: number; kind: string; label: string;
  result: { boot?: string; again?: boolean; resume?: Resume; key?: string; waiting?: boolean } | null;
  threadId: number | null;
  quiet: string | number; age: string | number;
};

let looking = false;

/** Find jobs whose process died, and start each again or tell him. Returns how many it dealt with. */
export async function recoverCutJobs(): Promise<number> {
  if (looking) return 0;
  looking = true;
  let handled = 0;
  try {
    const db = await getDb();
    if (!db) return 0;
    const rows = (await db.select({
      id: jobs.id, businessId: jobs.businessId, kind: jobs.kind, label: jobs.label, result: jobs.result, threadId: jobs.threadId,
      quiet: sql<string>`extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0)`,
      age: sql<string>`extract(epoch from (now() - ${jobs.startedAt}))::bigint`,
    }).from(jobs).where(and(
      eq(jobs.status, "running"), notATurn,
      sql`coalesce(${jobs.result}->>'boot', '') not in ('', ${BOOT})`,
      sql`coalesce(${jobs.result}->>'place', '') = ${PLACE}`,
    ))) as Cut[];

    for (const r of rows) {
      if (Number(r.quiet) < JOB_DEAD_AFTER_S) continue; // its process is still on it (a deploy finishing up)
      // Claimed in one statement, so two new processes cannot both take it.
      const claimed = await db.update(jobs)
        .set({ result: sql`${jobs.result} || jsonb_build_object('boot', ${BOOT}::text, 'again', true, 'beat', extract(epoch from now())::bigint)` } as never)
        // Still its dead process's, and still quiet AT THIS MOMENT: a process that was only slow and has beaten since keeps its row.
        .where(and(eq(jobs.id, r.id), eq(jobs.status, "running"), sql`${jobs.result}->>'boot' = ${r.result?.boot ?? ""}`,
          sql`extract(epoch from now())::bigint - coalesce((${jobs.result}->>'beat')::bigint, 0) >= ${JOB_DEAD_AFTER_S}`))
        .returning({ id: jobs.id });
      if (!claimed.length) continue;
      handled++;

      const resume = r.result?.resume;
      const work = resume ? AGAIN.get(resume.name) : undefined;
      // ITS CHAT, TYPED (tracker 21-25 T5): jobs.threadId is written when the job is made (0 is a chat too) and 0231 backfills older
      // rows. A row with none is "no chat": its work runs outside any chat, never as chat 0, and no chat's panel lists it.
      const inChat = <T,>(fn: () => Promise<T>): Promise<T> => (r.threadId == null ? fn() : withThread(r.threadId, fn));
      // He did not wait: THE SAME WORK asked again after this one started, running or done, is
      // the one that counts (a message caught in a restart has the same rule). The same work is
      // the same name, arguments and conversation (jobKey), never the same label. A read that
      // fails is "not asked again": the row is claimed, and must not be left with nobody on it.
      const key = r.result?.key ?? (resume ? jobKey(resume) : "");
      const later = key ? (await db.select({ id: jobs.id }).from(jobs)
        .where(and(eq(jobs.businessId, r.businessId), eq(jobs.kind, r.kind), sql`${jobs.id} > ${r.id}`, inArray(jobs.status, ["running", "done"]), sql`${jobs.result}->>'key' = ${key}`))
        .limit(1).catch((e) => optionalRead("whether a cut job was asked again", e)))?.[0] : undefined;
      const verdict = decideCut({ resume, registered: !!work, againBefore: r.result?.again === true, ageS: Number(r.age), askedAgain: !!later, waiting: r.result?.waiting === true });
      console.log(`[jobs] cut job #${r.id} biz=${r.businessId} "${r.label}" (quiet ${r.quiet}s): ${verdict}`);

      if (verdict === "leave") {
        // The work he asked for is the later row's: this one is closed, not shown as a failure waiting for him.
        await setStatus(r.id, { status: "done", finishedAt: new Date(), result: { askedAgain: later!.id, key } });
        continue;
      }
      if (verdict === "again" && resume && work) {
        // Inside its own account's scope and its own conversation, as the request that started it was.
        const handle: JobHandle = { id: r.id, label: r.label, again: true, key };
        await withBusinessScope(r.businessId, () => inChat(async () => { runRow(r.businessId, r.kind, handle, (job) => work(r.businessId, resume.args, job)); }));
        continue;
      }
      await setStatus(r.id, { status: "failed", finishedAt: new Date(), error: "The server restarted while this was running.", result: sql`${jobs.result} - 'resume'` });
      // In the conversation it was asked in, whether or not it could be started again.
      await inChat(() => insertFeedItem({
        businessId: r.businessId, feedType: "task_update", agentType: agentTypeFor("intake"),
        content: jobFailedLine(r.label, "the server restarted while this was running"),
        metadata: { jobId: r.id },
      } as never)).catch((e) => backgroundWriteFailed("the note that work stopped at a restart", e));
    }
  } catch (e) {
    console.error("[jobs] looking for cut jobs failed:", (e as Error)?.message);
  } finally {
    looking = false;
  }
  return handled;
}

let lookTimer: ReturnType<typeof setInterval> | null = null;
let firstLook: ReturnType<typeof setTimeout> | null = null;

/** Start looking for cut jobs. Off wherever the scheduler is off (a laptop on the shared database). */
export function startJobRecovery(): void {
  if (process.env.SCHEDULER_DISABLED === "1") return;
  firstLook = setTimeout(() => { void timedJob(recoverCutJobs); }, 25_000);
  lookTimer = setInterval(() => { void timedJob(recoverCutJobs); }, LOOK_EVERY_MS);
  firstLook.unref?.();
  lookTimer.unref?.();
}

export function stopJobRecovery(): void {
  if (firstLook) clearTimeout(firstLook);
  if (lookTimer) clearInterval(lookTimer);
  firstLook = lookTimer = null;
}
