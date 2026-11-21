/**
 * MARKET REPORT READER (10-04, the owner's call: his own uploaded files only, no scraper and no
 * connector to any vendor; never a vendor's name where he reads it).
 *
 * A report he uploads is read ONE way, in ONE call (the owner, 10-20: "let Claude do everything, and we just extract those
 * values and keep them"; 10-22: "the read works the way Claude.ai just did it for him"): in its sandbox Claude extracts every
 * listing into a spreadsheet of its own columns, and names each column's field in our contract (reportSpaces.ts
 * sheetInstruction). Every row goes through the one save under the report's own upload (reportSpaces.ts
 * spacesOfRead, listingsTable.ts writeReportRows), each value checked by the store's own checks, so his listings table,
 * surveys, rankings and snapshots read them like any export's.
 */
import { oldPathCalled } from "./uploadV2/guard";
import { getBusinessDocumentOf, getBusinessDocumentRows, getDb } from "../../db";
import { businessDocuments } from "../../../drizzle/schema";
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { OUT_OF_TURN_TIME, STOPPED_WITH_ERROR } from "../../directError";
import { forClaude } from "../../whichOne";
import { backgroundWriteFailed, couldNotRead, notReadWords, optionalRead } from "../../notRead";
import type { FieldDefInput } from "../../entities/customFields";
import { settleReportRows } from "./reportLayout";
import { COLUMNS_FILE, figuresIn, LABELS_FILE, readingOfSheet, ROWS_FILE, SHEET_FILE, sheetInstruction, spacesOfRead, textInSandbox, type BuildingNamed, type FieldOnFile, type SpacesRead } from "./reportSpaces";
/**
 * READ AT UPLOAD, EVERY TIME (the owner, 10-05, in the bug lane's chat: "I approve the automatic
 * Market Report Reader at upload: when a PDF reads as a market report, start Claude's read of it in
 * the background, every time"). His three city reports landed with 0 listings and nothing read them
 * until he asked. Now a PDF market report starts one read in the background the moment it is named:
 * Claude reads it in its sandbox and hands over every space, and our code stores them (readByClaude). Nothing is written in his chat by code; the job is on the
 * work strip, and the listings are in his table for Claude to answer from.
 *
 * ONE READER (the owner, 10-09: "the backup path needs to be removed"). There is no other way a report is
 * read: no turn reads its pages, whole or a listing at a time. A read that does not land says the report
 * was not read, stores nothing of it (rows an earlier read left stay as they were), and can be sent again.
 */
export const READ_REPORT_JOB = "market_report_reader";
// A read asks before each turn whether it was told to stop, and ends there (jobs.ts stopJobsOf, Bug 403).
void import("../../jobs").then((m) => m.endsAtItsNextStep(READ_REPORT_JOB)).catch((e) => optionalRead("the stop check for report reads", e));
/**
 * WHICH READER READ A REPORT, a mark on its finished row and nothing more. 2 (10-07) and before: read by turns
 * that read its pages. 3 (10-08): read by code Claude wrote for the file. 4 (10-19): read by our fixed script and Claude's layout.
 * 5 (10-20): read by Claude, our script its first step, every space handed over. 6 (10-20): read in stages, our page reading,
 * Claude's layout map applied by code, Claude on the paragraphs only. 7 (10-20): read by Claude's own program in one call.
 * 8 (10-22): read by the upload pipeline (uploadV2/): Claude's parser, typed hand-back, one save.
 *
 * NO REPORT IS EVER READ AGAIN BECAUSE OF THIS NUMBER (the owner's test account, 10-08). For one night a
 * report whose last read carried another number was read again, whole, when he sent it again, and a read
 * that starts fresh clears the earlier rows first: his three exact reports of 10-07 (296 spaces) were cleared
 * at once. A read that went to its end is left alone when the report is sent again, whichever reader made
 * it. Reading a report again is something he asks for, never something a version mark does.
 */
export const REPORT_READER = 8;
/** What a call that stopped said, in its own words. Pure. */
export function lastTurnSaid(out: unknown): string {
  const o = (out ?? {}) as { kind?: string; note?: string };
  return o.kind === "failed" || o.kind === "owner" ? (o.note ?? "").slice(0, 600) || "nothing" : "nothing";
}
/** A call that stopped on an error (a model call that timed out, an outage). Pure. */
export function turnBroke(out: unknown): boolean {
  const o = (out ?? {}) as { kind?: string; note?: string };
  // STOPPED_WITH_ERROR is how a turn whose model call failed answers, OUT_OF_TURN_TIME one its own time cut (server/directError.ts).
  return o.kind === "failed" || (o.kind === "owner" && ((o.note ?? "").startsWith(STOPPED_WITH_ERROR) || (o.note ?? "").startsWith(OUT_OF_TURN_TIME)));
}
/** Under the test runner no report is read at upload, so no upload in a test reaches a model (the local .env holds real keys). */
const readsOn = !process.env.VITEST;
/**
 * WHERE A READ STANDS, while it runs in this process: how many listings the report holds by its own numbering (total),
 * once its listings are put together. Kept on the read's job row too, so readsInProgress can say "48 of 64" from any process.
 */
type Progress = { /** How many listings the report holds in all, by its own numbering. */ total?: number };
const progress = new Map<string, Progress>();
const keyOf2 = (businessId: number, documentId: number) => `${businessId}:${documentId}`;
const asCount = (v: unknown): number | undefined => {
  const n = Number(String(v ?? "").replace(/[,\s]/g, "")); // parse-only: a number's commas and dollar sign
  return Number.isInteger(n) && n > 0 && n < 1_000_000 ? n : undefined;
};

/** What the save passed about the whole report, onto the read's running job row. Never throws. */
export async function noteOnReadRow(businessId: number, documentId: number, patch: { total?: number;
  /** For the panel while it reads: the report's pages, when the read began, and what is stored so far (spaces, and listings by the report's own numbers). */
  pages?: number; since?: number; spacesSoFar?: number; listingsSoFar?: number;
  /** What the read is doing now, in plain words (the panel's step line). */
  step?: string;
  /** A fresh read over rows an earlier read left: how many it keeps in place until it lands; and that they were put back when it did not. */
  keptEarlier?: number; earlierPutBack?: boolean;
  /** Why the read did not land, for us (never said to him). */
  readWhy?: string;
  /** The read's one Claude call, step by step (CallCounts), written as each round ends and kept on a read that did not land. */
  claudeCall?: CallCounts;
  /** Why the read did not land as it ended (the error it ended on, and the database's own reason when it gave one), for us; beside readWhy, never over it (AUDIT-9). */
  failedWhy?: string;
  /** Each space the store refused, with the store's or the database's own reason, kept on the row as soon as the save ends (AUDIT-9). */
  rowsNotStored?: Array<{ listing: string; where?: string; why: string }> }): Promise<void> {
  if (!Object.values(patch).some((v) => v !== undefined)) return;
  const db = await getDb();
  if (!db) return;
  const { jobs } = await import("../../../drizzle/schema");
  const { sql } = await import("drizzle-orm");
  await db.update(jobs).set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` } as never)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.status, "running"), sql`${jobs.result}->'resume'->>'name' = ${READ_REPORT_JOB}`,
      sql`${jobs.result}->'resume'->'args'->>'documentId' = ${String(documentId)}`)).catch((e) => backgroundWriteFailed("a line on the report read's own row", e));
}

/**
 * NEVER WIPE OUT OLD ROWS (the owner, 10-08, after his three exact reads were cleared the moment a re-read
 * began and worse rows took their place). A read that starts fresh over rows an earlier read left does not
 * clear them: they stay in his listings until the new read has landed whole and passed its checks, and are
 * replaced only then, by Claude's own code, which stores once at its end. A fresh read that does not land
 * that way (its code did not finish or failed a check, it was stopped, it ended short) puts the earlier
 * rows back exactly as they were and ends saying so. This is what the earlier read left: its file, its text
 * and its rows.
 */
type EarlierRead = { readings: import("./marketStore").MarketRow[]; columns: import("./columnMaps").ColumnMap | null; rows: number };
async function earlierReadOf(businessId: number, documentId: number): Promise<EarlierRead | null> {
  oldPathCalled("earlierReadOf");
  try {
    const readings = await (await import("./marketStore")).marketReadings(businessId, [documentId]);
    if (!readings.length) return null;
    const columns = (await (await import("./columnMaps")).columnMapsOf(businessId)).get(documentId) ?? null;
    return { readings, columns, rows: readings.length };
  } catch { return null; }
}
/** The report's readings as one comparable value: each one's key and fields, in key order. Pure. */
const readingsKey = (readings: Array<{ propertyKey: string; fields: unknown }>): string =>
  JSON.stringify(readings.map((r) => [r.propertyKey, r.fields]).sort((x, y) => String(x[0]).localeCompare(String(y[0]))));
/** Nothing of a read that did not land stays stored: each reading it wrote under the report is marked taken off. Never throws. */
async function storeNothingOf(businessId: number, doc: { id: number; fileName: string }): Promise<void> {
  oldPathCalled("storeNothingOf");
  try {
    if (!(await (await import("./marketStore")).marketReadings(businessId, [doc.id])).length) return;
    await (await import("./listingsTable")).writeReadingsBack(businessId, doc, [], null);
  } catch (err) {
    console.error(`[market report reader] biz=${businessId} what the read of ${doc.fileName} stored before it failed could not be taken out: ${(err as Error)?.message ?? err}`);
  }
}
/** The earlier read's rows, put back exactly as they were when a fresh read over them did not land. Never throws. */
async function putBackEarlierRead(businessId: number, doc: { id: number; fileName: string }, e: EarlierRead): Promise<void> {
  oldPathCalled("putBackEarlierRead");
  try {
    const now = await (await import("./marketStore")).marketReadings(businessId, [doc.id]);
    if (readingsKey(now) !== readingsKey(e.readings)) await (await import("./listingsTable")).writeReadingsBack(businessId, doc, e.readings, e.columns);
    await noteOnReadRow(businessId, doc.id, { earlierPutBack: true });
    console.log(`[market report reader] biz=${businessId} ${doc.fileName}: the new read did not land, so the ${e.rows} row(s) its earlier read left are kept as they were`);
  } catch (err) {
    console.error(`[market report reader] biz=${businessId} the earlier read's rows of ${doc.fileName} could NOT be put back: ${(err as Error)?.message ?? err}`);
  }
}

/** How many listings from one report are in his listings now (for a read that ended short: what is saved is said from the table, not from a result it never wrote). */
export async function listingsSavedFrom(businessId: number, documentId: number): Promise<number> {
  return (await savedSoFar(businessId, documentId)).n;
}

/**
 * How many listings one report has in his listings: its live readings, each listing once (two rows can make one listing), counted
 * in the database by its own upload in one read (fix 4: its readings were read whole with their cells, twice, to be counted; the
 * second read's count, landedOf, is this one). A failed read throws, as the first of those two did.
 */
async function savedSoFar(businessId: number, documentId: number): Promise<{ n: number }> {
  return { n: (await (await import("./marketStore")).readingCounts(businessId, [documentId])).get(documentId)?.listings ?? 0 };
}

// "N of T" only while N has not passed T: the report's count is of listings and a row is a space, so a
// report with several spaces to a listing saves more rows than it counts (never "108 of 64").
const ofTotal = (n: number, total?: number) => (total && n <= total ? `${n.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}` : `${n.toLocaleString("en-US")}`);
const readingLabel = (fileName: string, sofar?: { n: number; total?: number }) =>
  `Reading the listings in ${fileName}${sofar?.n ? ` (${ofTotal(sofar.n, sofar.total)} so far)` : ""}`;
const waitingLabel = (fileName: string) => `Waiting to read the listings in ${fileName}`;

/** One turn, given up on if it has not come back well after its own time (the queue behind it must move). */
function turnWithin<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p.finally(() => { if (timer) clearTimeout(timer); }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`the turn had not come back after ${Math.round(ms / 1000)}s`)), ms); timer.unref?.(); }),
  ]);
}
/**
 * READS SIDE BY SIDE, A FEW MODEL CALLS AT ONCE (the owner's live test, 10-06: every other report waited in
 * line behind a long one). A report's read makes one call in Claude's sandbox, so a place here is that call in flight. At
 * most READ_CALLS_AT_ONCE run at once in this process, across every report of every account (the owner's
 * limit: reads side by side broke before, 10-04, so it started at four; raised to eight by the owner on 10-22, so five reports sent
 * together read together, while one process still never runs more than eight), and reports share them in turn: a
 * place that comes free goes to the next report in rotation, so a small report is not kept behind a long one.
 */
export const READ_CALLS_AT_ONCE = 8;

/** Places for the reader's turns: at most `cap` taken, handed out in rotation between the reports waiting. */
class Places {
  used = 0;
  peak = 0;
  private queues = new Map<string, Array<() => void>>();
  private order: string[] = [];
  constructor(public cap: number) {}
  /** Whether a report starting now would find a place, ahead of any already waiting. */
  free(): boolean { return this.used < this.cap && !this.order.length; }
  take(owner: string): Promise<void> {
    if (this.free()) { this.held(); return Promise.resolve(); }
    return new Promise<void>((resolve) => {
      const q = this.queues.get(owner) ?? [];
      if (!q.length) this.order.push(owner);
      q.push(resolve);
      this.queues.set(owner, q);
    });
  }
  give(): void {
    this.used = Math.max(0, this.used - 1);
    while (this.used < this.cap && this.order.length) {
      const owner = this.order.shift()!;
      const q = this.queues.get(owner) ?? [];
      const next = q.shift();
      if (q.length) this.order.push(owner); else this.queues.delete(owner);
      if (next) { this.held(); next(); }
    }
  }
  private held(): void { this.used++; this.peak = Math.max(this.peak, this.used); }
}
const places = new Places(READ_CALLS_AT_ONCE);

/**
 * parse-only: a turn that stopped because the provider refused the call for too many at once (HTTP 429,
 * or 529 overloaded), by the status code or the error type the API names in its own error text. Pure.
 */
export function rateLimited(out: unknown): boolean {
  const o = (out ?? {}) as { note?: unknown };
  return /\b(?:429|529)\b|rate_limit_error|overloaded_error/.test(String(o.note ?? "")); // parse-only: an API error code
}
/** Waits on a refusal for too many at once before the same pages are asked again; these waits are not tries. */
export const RATE_WAITS = 6;
let rateWaitMs = 4_000;

/**
 * One call of a read in a place: it waits for a place, runs, and gives the place back. Refused by the
 * provider for too many at once (429 or 529), it gives the place back, waits (doubling, with jitter, so a
 * burst does not come back together) and asks again, RATE_WAITS times.
 * `skip`: checked once it has its place, so a report deleted meanwhile, or a read he stopped, is not asked.
 */
export const SKIPPED = { kind: "skipped" } as const;
export async function turnInPlace(owner: string, what: string, run: () => Promise<unknown>, onPlace?: () => Promise<void>, skip?: () => boolean | Promise<boolean>, pool: Places = places): Promise<unknown> {
  for (let k = 0; ; k++) {
    await pool.take(owner);
    let out: unknown;
    try {
      if (onPlace) await onPlace().catch((e) => backgroundWriteFailed("a report read's line that it is reading now", e));
      if (await skip?.()) return SKIPPED;
      try { out = await run(); } catch (e) { out = { kind: "failed", note: (e as Error)?.message ?? String(e) }; }
    } finally {
      pool.give();
    }
    if (!(turnBroke(out) && rateLimited(out)) || k >= RATE_WAITS) return out;
    const wait = Math.min(60_000, rateWaitMs * 2 ** k) + Math.random() * rateWaitMs;
    console.log(`[market report reader] ${what}: the provider refused it for too many at once; asking again in ${(wait / 1000).toFixed(1)}s (wait ${k + 1} of ${RATE_WAITS})`);
    await new Promise((r) => { const t = setTimeout(r, wait); (t as { unref?: () => void }).unref?.(); });
  }
}
/**
 * A REPORT DELETED WHILE IT IS READ IS NOT READ ON (the owner's live test, 10-06: after his account was
 * reset, a deleted report was read on, call after call, "+0, 0 of 1,218 kept", each a paid model call).
 * Whether the upload is still on file, asked before every turn of a read and every try of one; a light
 * read (its id only). True when it cannot be asked, so a database hiccup does not end a read.
 */
export async function stillThere(businessId: number, documentId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return true;
  try {
    const rows = await db.select({ id: businessDocuments.id }).from(businessDocuments).where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), eq(businessDocuments.id, documentId))).limit(1);
    return rows.length > 0;
  } catch { return true; }
}
/** How a read ends when its report was deleted: failed, in plain words, and never started again (its row keeps no way to). Pure. */
export const deletedLine = (name: string) => `${name} was deleted, so its read stopped there. Nothing more of it is read.`;

/** Read one report now, in its one call, to its end; how many listings it kept. */
export async function readReport(businessId: number, documentId: number, job?: import("../../jobs").JobHandle,
  /** Run when the read's first call has its place (readInLine: a read that waited now says it reads). */
  onFirstPlace?: () => Promise<void>): Promise<import("../../jobs").JobOutcome> {
  const { getBusinessById } = await import("../../db");
  const biz = (await getBusinessById(businessId)) as { id: number; name: string; userId: number; timezone?: string | null } | undefined;
  const doc = (await getBusinessDocumentOf(businessId, documentId)) as { fileName: string; label?: string | null; extractedText?: string | null; mimeType?: string | null; fileSize?: number | null; fileKey?: string | null; createdAt?: Date | string | null } | undefined;
  if (!biz) return { message: "The report was removed before it could be read." };
  if (!doc) throw new Error(deletedLine("The report"));
  const name = doc.label || doc.fileName;
  const inSandbox = (await import("../../sandboxFiles")).safeFileName(doc.fileName);
  const key = keyOf2(businessId, documentId);
  let placed = false;
  const onPlace = async () => { if (placed) return; placed = true; if (onFirstPlace) await onFirstPlace(); };
  // THE UPLOAD PIPELINE IS THE ONE ROUTE (UPLOAD-PLAN, the owner's approval 10-22; uploadV2/job.ts): the pages stored, extract,
  // validate, save in one transaction, the checks after it. A read that does not land stores nothing of the document, and a read
  // again over rows an earlier read left changes none of them until it lands whole (the one transaction). It never falls back to
  // the old read (readByClaude and its parts throw inside this job: uploadV2/guard.ts).
  void inSandbox;
  const p: Progress = {};
  progress.set(key, p);
  // The read's row is written by one write at a time, and every write is done before the read ends (as the read before it did):
  // a write still in flight when the job's own row is ended met it on one connection and held it (the lifecycle suite's C8).
  let rowWrites: Promise<unknown> = Promise.resolve();
  const onRow = (patch: Parameters<typeof noteOnReadRow>[2]) => { rowWrites = rowWrites.then(() => noteOnReadRow(businessId, documentId, patch)).catch((e) => backgroundWriteFailed("a line on the report read's own row", e)); };
  onRow({ since: Date.now() });
  const halt = { stopped: false, gone: false };
  const stop = new AbortController();
  const watchStop = job?.id ? setInterval(() => {
    void import("../../jobs").then((m) => m.jobStopAsked(job.id)).then((asked) => { if (asked && !halt.stopped) { halt.stopped = true; stop.abort(); } }).catch((e) => optionalRead("whether Stop was pressed on a report read (asked again shortly)", e));
  }, STOP_ASKED_EVERY_MS) : undefined;
  (watchStop as { unref?: () => void } | undefined)?.unref?.();
  const skip = async () => {
    if (halt.stopped || (job?.id && await (await import("../../jobs")).jobStopAsked(job.id))) { halt.stopped = true; return true; }
    if (!(await stillThere(businessId, documentId))) { halt.gone = true; return true; }
    return false;
  };
  // Each model call of the read in one of the process's places (READ_CALLS_AT_ONCE), as every read's.
  const inPlace = async <T>(what: string, run: () => Promise<T>): Promise<T> => {
    const out = await turnInPlace(key, `biz=${businessId} doc=${documentId} ${what}`, async () => ({ kept: await run() }), onPlace, skip);
    if (out === SKIPPED) throw new Error(halt.stopped ? `the read was stopped when you pressed Stop` : deletedLine(name));
    if (out && typeof out === "object" && "kept" in out) return (out as { kept: T }).kept;
    throw new Error(`the call did not finish: ${lastTurnSaid(out).slice(0, 300)}`);
  };
  const spend = { usd: 0 };
  const { withUsage } = await import("../../_core/usageScope");
  try {
    const out = await withUsage({ spend }, () => import("./uploadV2/job").then((m) => m.runUploadV2({ businessId, docId: documentId, fileName: doc.fileName, name, text: doc.extractedText ?? "",
      createdAt: doc.createdAt ?? null, jobId: job?.id ?? null, signal: stop.signal, onStep: (said) => onRow({ step: said.slice(0, 140) }), inPlace })));
    readCostNote(businessId, documentId, name, spend.usd, "upload_v2");
    return { message: out.message, result: { ...out.result, reader: REPORT_READER, readBy: "Claude", usd: Math.round(spend.usd * 100) / 100 } };
  } catch (e) {
    const why = (e as Error)?.message ?? String(e);
    console.error(`[market report reader] biz=${businessId} doc=${documentId} the read did not land: ${why}`);
    onRow({ failedWhy: why.slice(0, 2000) });
    if (halt.gone) throw new Error(deletedLine(name));
    throw e;
  } finally {
    if (watchStop) clearInterval(watchStop);
    progress.delete(key);
    await rowWrites;
  }
}

/**
 * THE READ (the owner, 10-20: "let Claude do everything, and we just extract those values and keep them"; restored from
 * af3563060, with the fields on file and his buildings by id it carried on production after it, d8806d886 and 38a98485b):
 *  1. ONE CALL IN CLAUDE'S SANDBOX (runReportRead): Claude extracts every listing into listings.xlsx its own way, a row per
 *     space and a row per property, and names each column's field, unit and basis in columns.json (reportSpaces.ts
 *     sheetInstruction). Each step is said on the panel in Claude's own line.
 *  2. OUR CODE reads the workbook with the spreadsheet reader and takes each row on its own (readingOfFiles, readingOfSheet,
 *     spacesOfRead): a row it cannot take is named, never sinking the rest.
 *  3. ONE WRITE of every row under the report's own upload (listingsTable.ts writeReportRows: the spreadsheet's reader types
 *     each cell, listingsOfFile). ONE BAD CELL NEVER SINKS THE REPORT (the owner, 10-19): every valid value is stored; each cell
 *     that could not be read as a value is kept as written, not understood, and each row the store refused is named: in the
 *     finish, its result (cellsNotRead, rowsNotStored, notTaken), and the log. Only a read that stores no row at all is said as not read.
 * When the call fails, no file comes back, or nothing can be taken, the report is said as not read, and can be sent again.
 */
async function readByClaude(a: {
  biz: { id: number; name: string; userId: number; timezone?: string | null }; documentId: number; name: string; fileName: string; mimeType: string | null;
  /** The file's whole text as the upload read it (page by page for a PDF): given to Claude up front, for the file's layout. */ text: string;
  /** When the report arrived: its readings are dated by it, as any export's. */ createdAt: Date | string | null; inSandbox: string;
  job?: import("../../jobs").JobHandle; p: Progress; onPlace?: () => Promise<void>;
}): Promise<import("../../jobs").JobOutcome> {
  oldPathCalled("readByClaude");
  const { biz, documentId, name, fileName, job, p } = a;
  const businessId = biz.id;
  const key = keyOf2(businessId, documentId);
  const { withUsage } = await import("../../_core/usageScope");
  const { relabelRunningJob } = await import("../../jobs");
  // The read's row is written by one write at a time, so a slower write never puts back an older value.
  let rowWrites: Promise<unknown> = Promise.resolve();
  const onRow = (w: () => Promise<unknown>) => { rowWrites = rowWrites.then(w, w).catch((e) => backgroundWriteFailed("a line on the report read's own row", e)); };
  // For the panel while it reads (the owner, 10-07: "show on the right side"): when it began.
  onRow(() => noteOnReadRow(businessId, documentId, { since: Date.now() }));
  const spend = { usd: 0 };
  const took: Record<string, number> = {};
  let calls = 0;
  let gone = false;
  /** He pressed Stop on the turn this read belongs to (jobs.ts stopJobsOf): nothing more is asked, and the read ends saying so. */
  let halted = false;
  // STOP GIVES UP THE CALL IN FLIGHT (Bug 445): while the call waits or runs, the read's own row is asked whether Stop was
  // pressed; when it was, the call is given up at once.
  const stop = new AbortController();
  const watchStop = job?.id ? setInterval(() => {
    void import("../../jobs").then((m) => m.jobStopAsked(job.id)).then((asked) => { if (asked && !halted) { halted = true; stop.abort(); } }).catch((e) => optionalRead("whether Stop was pressed on a report read (asked again shortly)", e));
  }, STOP_ASKED_EVERY_MS) : undefined;
  (watchStop as { unref?: () => void } | undefined)?.unref?.();
  const step = (said: string) => onRow(() => noteOnReadRow(businessId, documentId, { step: said.slice(0, 140) }));
  const timed = async <T>(stage: string, run: () => Promise<T>): Promise<T> => { const t = Date.now(); try { return await run(); } finally { took[stage] = Date.now() - t; } };
  const notTaken: string[] = [];

  type Read = { none: string } | Extract<SpacesRead, { rows: unknown }>;
  const readIt = async (): Promise<Read | { why: string }> => {
    // The fields his listings already have, given to Claude so a fact one of them holds is kept in it (the owner's test, 10-20).
    const { MARKET_LISTING } = await import("./entities");
    const fieldsNow = async (): Promise<FieldOnFile[]> => (await import("../../entities/customFields")).fieldsOf(businessId, MARKET_LISTING.name);
    const onFile: FieldOnFile[] = await fieldsNow();
    // THE LEASE BASES HIS BUSINESS TOOK ON (item 10), read now and at each check as the fields are.
    const basisNow = async (): Promise<string[]> => (await (await import("../../entities/horizontal/vocabularyWord")).wordsOf(businessId, "lease_basis_said")).map((w) => w.value);
    const format = formatOf(fileName, a.mimeType);
    const basisWords = await basisNow();
    // One call in the sandbox: Claude extracts every listing into a spreadsheet its own way, and names each column's field.
    step("Opening the report's pages");
    const got = await timed("sandbox call", () => turnInPlace(key, `biz=${businessId} doc=${documentId} the report read`, () => {
      calls++;
      return turnWithin(withUsage({ spend }, () => fixedRead!(biz, documentId, sheetInstruction(documentId, name, a.inSandbox, FORMAT_SAID[format], onFile, basisWords, a.text.trim() ? TEXT_MADE[format] : null, format === "pdf"), step, stop.signal,
        counts, onRound, a.text.trim() ? { name: textInSandbox(a.inSandbox), text: a.text } : undefined)), fixedReadMs() + 60_000);
    }, a.onPlace, async () => {
      // A read that gets its place just after Stop asks its row once more before it makes its call (the test lane, 10-09).
      if (halted || (job?.id && await (await import("../../jobs")).jobStopAsked(job.id))) { halted = true; return true; }
      if (!(await stillThere(businessId, documentId))) { gone = true; return true; }
      return false;
    }));
    if (got === SKIPPED) return { why: halted ? "Stop was pressed before the read began, so no call was made" : "the report was deleted" };
    if (turnBroke(got)) return { why: `the read's call did not finish: ${lastTurnSaid(got).slice(0, 300)}` };
    const { files } = got as { files: ReadFile[]; said: string };
    step("Saving what was read");
    // CLAUDE'S SPREADSHEET, READ BY THE SPREADSHEET READER AND MADE THE TWO FILES THE SAVE TAKES (readingOfSheet), then taken as before.
    const reading = await readingOfFiles(files);
    if ("why" in reading) return reading;
    const twoFiles = [{ name: ROWS_FILE, text: reading.rows }, { name: LABELS_FILE, text: reading.labels }];
    const taken = readOfFiles(twoFiles, await fieldsNow());
    if ("why" in taken) return taken;
    readFiles = twoFiles;
    newBases = (await import("./reportSpaces")).newBasesOf(taken.about);
    notTaken.push(...taken.lineNotes);
    // Each label whose values were kept as written, not saved as text (Fix A), named on the read's result.
    if ("rows" in taken.read) notTaken.push(...taken.read.textUnmarked.map((t) => `the label "${t.label}" named a text field ("${t.field}") with no mark that it is text by nature: its values are kept as written on each listing, not saved as text`));
    return taken.read;
  };

  if (!fixedRead) throw new Error(`${name} was not read: ${NOT_READ}.`);
  /** The bases the read declared new, with what each means (item 10): kept as his once the save has landed. */
  let newBases: import("./reportSpaces").NewBasis[] = [];
  /** The two files the save took (made from Claude's spreadsheet and column list), kept with the upload once its save has landed (item 11). */
  let readFiles: Array<{ name: string; text: string }> = [];
  /**
   * EVERY STEP OF THE CALL AS IT STREAMS, ON THE READ'S OWN ROW (the owner, 10-20: "record every step ... so a slow read shows where
   * the time went"; the Test lane's read on 41 closed at 480 s with no round on record): each code run's start, Claude's line for
   * it, its end, its exit code and the start of its error, with the call's tokens so far. Written as each round ends.
   */
  const counts: CallCounts = { rounds: [], outTokens: 0, thinkingChars: 0, textChars: 0, callMs: 0 };
  const onRound = (c: CallCounts) => { onRow(() => noteOnReadRow(businessId, documentId, { claudeCall: c })); };
  const tC = Date.now();
  let out: Read | { why: string };
  try {
    out = await readIt().catch((e: unknown) => ({ why: `the read failed: ${(e as Error)?.message ?? String(e)}` }));
    await rowWrites;
  } finally {
    if (watchStop) clearInterval(watchStop);
    // Only a read that goes on to its write keeps its count for the panel until then.
    if (!out! || !("rows" in out)) progress.delete(key);
  }
  if ("rows" in out) out.notTaken.unshift(...notTaken);
  counts.callMs = counts.callMs || took["sandbox call"] || 0;
  console.log(`[market report reader] biz=${businessId} doc=${documentId} Claude call: ${JSON.stringify(counts)}`);
  const model = (await import("../../_core/models")).modelFor;
  console.log(`[market report reader] biz=${businessId} doc=${documentId} read by Claude, ${calls} model call(s) (${model.reportCodeReader()}), ${Math.round((Date.now() - tC) / 1000)}s ${JSON.stringify(took)}, $${spend.usd.toFixed(2)}: ${"why" in out ? `not read: ${out.why}` : "none" in out ? "no listings in it" : `${out.rows.length} spaces handed over${out.notTaken.length ? `; not taken: ${out.notTaken.join("; ")}` : ""}${out.unsure.length ? `; Claude unsure: ${out.unsure.join("; ")}` : ""}`}`);
  if (gone) throw new Error(deletedLine(name));
  if (halted || (job?.id && await (await import("../../jobs")).jobStopAsked(job.id))) throw new Error(`The read of ${name} was stopped when you pressed Stop.`);
  if ("why" in out) {
    // Why, for us: on the read's row and in the log above. For him: that it was not read, nothing of how.
    await noteOnReadRow(businessId, documentId, { readWhy: out.why.slice(0, 500), claudeCall: counts });
    throw new Error(`${name} was not read: ${NOT_READ}.`);
  }
  // A FILE WITH NO LISTING IN IT IS READ, NOT BROKEN (the test lane, 10-07): the read is done and says so.
  if ("none" in out) {
    return { message: `Finished ${name}: no listing is in it, so nothing was added to your listings.`,
      result: { documentId, listings: 0, noListings: true, reader: REPORT_READER, readBy: "Claude", usd: Math.round(spend.usd * 100) / 100, stagesMs: took, claudeCall: counts, finished: true, deliveredToChat: true } };
  }
  // 5. Every row in one write, under the report's own upload.
  const { rows } = out;
  const numbers = new Set(rows.map((r) => r.listing).filter(Boolean));
  p.total = numbers.size || undefined;
  step(`Saving ${(numbers.size || rows.length).toLocaleString("en-US")} listings (${rows.length.toLocaleString("en-US")} spaces)`);
  const doc = { id: documentId, fileName, createdAt: a.createdAt };
  // THE RUN'S MARK ON THE RECORD OF CHANGES, before it writes: its finish says what the stored rows show after it (rule 5).
  const { changeMark, listingsReadBack } = await import("./listingsReadBack");
  const mark = await changeMark(businessId);
  // THE REPORT SAVED WHOLE OR NOT AT ALL (step 2, the owner's order 10-20): its buildings and every row in ONE transaction; a row
  // the stores refuse, or any fault part way, leaves nothing of it (listingsTable.ts FileNotSaved), every refused row named.
  // The buildings are put on file inside the save's own transaction, in the account's one import line (writeReportRows).
  const { FileNotSaved } = await import("./listingsTable");
  // Each listing's building, by its id: one of his Claude matched, or the one put on file from what the report prints.
  const written = await timed("save", () => saveRead(businessId, doc, out, { time: timed })).catch(async (e: unknown) => {
    if (!(e instanceof FileNotSaved)) throw e;
    // Why, on the read's own row (AUDIT-9), each refused space with the store's words; then the read ends with nothing saved.
    const rowsNotStored = e.rowsRefused.map((r) => ({ listing: r.listing, ...(r.where ? { where: r.where } : {}), why: r.why.split("\n")[0] }));
    await noteOnReadRow(businessId, documentId, { rowsNotStored });
    const { rowsNotSaid } = await import("./listingRows");
    throw new Error(`Nothing of ${name} was saved: it is saved whole or not at all, and ${rowsNotStored.length} of its ${rows.length.toLocaleString("en-US")} spaces could not be stored: ${rowsNotSaid(rowsNotStored)}.`);
  }).finally(() => progress.delete(key));
  if (written.matchedOnFile || written.keptApart.length) console.log(`[market report reader] biz=${businessId} doc=${documentId} ${written.matchedOnFile} space(s) written to his listings on file; ${written.keptApart.length} kept apart: ${written.keptApart.join("; ")}`);
  // WHAT COULD NOT BE KEPT, NAMED, NEVER IN SILENCE: each cell kept as written, not understood; each row the store refused.
  const { notKeptSaid, rowsNotSaid } = await import("./listingRows");
  const notStoredAt = new Set(written.rowsNotWrittenAt);
  const rowsNotStored = written.rowsNotWritten.map((r) => ({ listing: r.listing, ...(r.where ? { where: r.where } : {}), why: r.why.split("\n")[0] }));
  const cellsNotRead = written.cellsNotRead;
  // Each space not stored, with its reason, on the read's own row now: a step after this that fails still leaves why (AUDIT-9).
  if (rowsNotStored.length) await noteOnReadRow(businessId, documentId, { rowsNotStored });
  if (cellsNotRead.length) console.error(`[market report reader] biz=${businessId} doc=${documentId} ${cellsNotRead.length} cell(s) kept as written, not understood: ${cellsNotRead.map((c) => `${c.where ? `${c.where}, ` : ""}${c.listing}: ${c.field} "${c.asWritten}" (${c.why})`).join("; ")}`);
  if (rowsNotStored.length) console.error(`[market report reader] biz=${businessId} doc=${documentId} ${rowsNotStored.length} row(s) not written: ${rowsNotStored.map((r) => `${r.where ? `${r.where}, ` : ""}${r.listing}: ${r.why}`).join("; ")}`);
  if (written.noAddress.length) console.error(`[market report reader] biz=${businessId} doc=${documentId} ${written.noAddress.length} row(s) with no address: ${written.noAddress.join(" || ")}`);
  const storedRows = rows.filter((_, i) => !notStoredAt.has(i));
  if (!storedRows.length) throw new Error(`None of the ${rows.length.toLocaleString("en-US")} spaces of ${name} could be stored: ${rowsNotSaid(rowsNotStored)}.`);
  const have = await savedSoFar(businessId, documentId);
  const storedNumbers = new Set(storedRows.map((r) => r.listing).filter(Boolean));
  onRow(() => noteOnReadRow(businessId, documentId, { spacesSoFar: storedRows.length, listingsSoFar: storedNumbers.size }));
  // Its label only: the clock started when the read began (#78, 10-21: a start set again here at the save made every read
  // last under a second, and the panel said reports usually take about a minute when they took 4 to 6).
  onRow(async () => { if (job?.id) await relabelRunningJob(job.id, readingLabel(fileName, { n: storedNumbers.size || have.n, total: p.total })); });
  await rowWrites;
  console.log(`[market report reader] biz=${businessId} doc=${documentId} saved ${storedNumbers.size} listings, ${storedRows.length} of ${rows.length} spaces, in ${Math.round((Date.now() - tC) / 1000)}s ${JSON.stringify(took)}`);
  readCostNote(businessId, documentId, name, spend.usd, "read by Claude");
  // THE WHOLE READING KEPT WITH THE UPLOAD (item 11, the owner's yes 10-21): every row and value the program printed, its labels and
  // whole meanings map, the program that read it and the hash of the text it read, so a later fix to the save saves it again from
  // these with no model call (resaveFromReading.ts). One that cannot be kept is named on the result and in the log.
  const readingKept = await timed("reading kept", () => (import("./resaveFromReading")).then((m) => m.keepReading(businessId, documentId, readFiles, null, a.text, rows.length)))
    .catch((e: unknown) => { console.error(`[market report reader] biz=${businessId} doc=${documentId} the reading was NOT kept: ${(e as Error)?.message ?? e}`); return null; });
  console.log(`[market report reader] biz=${businessId} doc=${documentId} ${readingKept ?? "the reading was not kept"}`);
  // THE SAME FILE UPLOADED BEFORE (D1, the owner's yes 10-21; sameTextUploads.ts): an earlier upload on file with this very text is
  // read again by this read, so what its readings alone hold is taken off, by marking. One that cannot be written is said.
  const same = await (await import("./sameTextUploads")).samePlan(businessId, documentId);
  let sameSaid = "";
  if (same.readingsOff.length) {
    const earlierNames = same.earlier.map((e) => e.fileName).join(", ");
    try {
      const w = await (await import("./sameTextUploads")).applySame(businessId, same);
      console.log(`[market report reader] biz=${businessId} doc=${documentId} the same text as ${same.earlier.map((e) => `#${e.id}`).join(", ")}: ${w.readings} readings, ${w.listings} listings and ${w.values} values taken off`);
      if (w.listings || w.values) sameSaid = `It is the same file as ${earlierNames}, uploaded earlier; what only that earlier read had is taken off your listings, and each value now as this read gives it: ${[w.listings ? `${w.listings.toLocaleString("en-US")} listing${w.listings === 1 ? "" : "s"} taken off` : "", w.values ? `${w.values.toLocaleString("en-US")} value${w.values === 1 ? "" : "s"} corrected` : ""].filter(Boolean).join(" and ")}.`;
    } catch (e) {
      console.error(`[market report reader] biz=${businessId} doc=${documentId} the same text as ${same.earlier.map((x) => `#${x.id}`).join(", ")}: not taken off: ${(e as Error)?.message ?? e}`);
      sameSaid = `It is the same file as ${earlierNames}, uploaded earlier; what only that earlier read had is still in your listings, because it could not be taken off.`;
    }
  }
  // LISTINGS SAVED AGAINST THE REPORT'S OWN NUMBERING (listingsCounted), and what the read could not take, named.
  const count = listingsCounted(storedRows.map((r) => ({ listing: r.listing })), p.total ?? out.stated.listings);
  const notTakenSaid = out.notTaken.length ? `Not taken from the read, kept as written where the row keeps it: ${out.notTaken.join("; ")}.` : "";
  const unsureSaid = out.unsure.length ? `To check against the report: ${out.unsure.join("; ")}.` : "";
  const notKept = notKeptSaid(cellsNotRead, rowsNotStored, written.noAddress, written.fieldsRefused);
  // New and on file already, counted by the write (T-2, 10-20): a listing on file is never said as added.
  const { newAndOnFileSaid, differsSaid } = await import("./listingsTable");
  // WHAT IS IN HIS LISTINGS FROM IT NOW, READ BACK AFTER THE SAVE (rule 5): its spaces, its listings, and how many are new.
  const rb = await listingsReadBack(businessId, documentId, mark);
  const was = newAndOnFileSaid(rb.made, rb.back, rb.onFile);
  // A space more than one listing on file already is (made before a listing's key left its broker out): written to the one seen last, said.
  const sameListingSaid = written.sameListing?.length ? `Written to the listing seen last, because more than one listing on file is that same space (${written.sameListing.length}): ${written.sameListing.join("; ")}.` : "";
  const said = [was ? `In your listings from it: ${was}.` : "", count ? countSaid(count, storedRows.length) : "", notTakenSaid, unsureSaid, notKept, differsSaid(written.differs), sameListingSaid, sameSaid].filter(Boolean).join(" ");
  const listed = rb.numbered || rb.listings;
  // CHECKS B AND C, ONCE THE SAVE HAS LANDED (the owner's yes, 10-21): the account's values kept as words, and this upload's
  // listings against this read's own reading of the file and its counts, logged for the desk. They stop nothing. Run in turn
  // before the read ends, never beside its last writes (uploadAgainstReading.ts).
  // THE BASES THE READ DECLARED NEW, KEPT AS HIS WITH WHAT EACH MEANS (item 10): the save took each word as a listing's basis.
  if (newBases.length) await (await import("./basisMeaning")).keepBases(businessId, newBases, `declared by the read of ${name}`);
  await (await import("./uploadAgainstReading")).logUploadChecks(businessId, documentId, { spacesRead: rows.length, rowsNotStored: rowsNotStored.length, cellsNotRead,
    ...(out.stated.spaces != null ? { spacesStated: out.stated.spaces } : {}), ...(count?.stated != null ? { listingsStated: count.stated } : {}) });
  return { message: `Finished ${name}: ${listed.toLocaleString("en-US")} listings (${rb.spaces.toLocaleString("en-US")} spaces) from it are in your listings${rowsNotStored.length ? "" : ", from the whole report"}.${said ? ` ${said}` : ""}`, result: { documentId, listings: listed, ...(p.total ? { total: p.total } : {}), calls,
    spaces: rb.spaces, spacesRead: rows.length, listingsMade: rb.made, listingsBack: rb.back, listingsUpdated: rb.onFile, ...(count ? { listingsSaved: count.saved, listingsStated: count.stated, ...(count.differs ? { countDiffers: true, listingsMissing: count.missing } : {}), countSaid: countSaid(count, storedRows.length) } : {}),
    ...(cellsNotRead.length ? { cellsNotRead } : {}), ...(rowsNotStored.length ? { rowsNotStored } : {}), ...(written.noAddress.length ? { rowsWithoutAddress: written.noAddress } : {}), ...(written.fieldsRefused.length ? { fieldsRefused: written.fieldsRefused } : {}), ...(written.differs.length ? { differs: written.differs } : {}), ...(written.matchedOnFile ? { matchedOnFile: written.matchedOnFile } : {}), ...(written.keptApart.length ? { keptApart: written.keptApart } : {}),
    reader: REPORT_READER, readBy: "Claude", readingKept: readingKept != null, ...(out.stated.spaces != null ? { spacesStated: out.stated.spaces } : {}),
    ...(out.notTaken.length ? { notTaken: out.notTaken } : {}), ...(out.unsure.length ? { unsure: out.unsure } : {}),
    // What this read cost and how long each stage took, for us (the row and the log; never said to a customer).
    usd: Math.round(spend.usd * 100) / 100, stagesMs: took, claudeCall: counts,
    finished: true, deliveredToChat: true } };
}

/** A file Claude's call left in its output folder: its name, its text, and its bytes (a workbook is not text). */
export type ReadFile = { name: string; text: string; bytes?: Buffer };

/**
 * CLAUDE'S SPREADSHEET AND COLUMN LIST, AS THE TWO FILES THE SAVE TAKES (the owner's go, 10-22): listings.xlsx read by the one
 * cell reader every upload of a workbook is read by (documents.ts workbookRows), cell by cell, so a cell that holds line breaks
 * (a paragraph) stays one cell (its text form ends a row at each break: the lifecycle suite's G1, 10-22); and columns.json whole;
 * made into rows.jsonl and labels.json by readingOfSheet. The newest of each by its name.
 */
export async function readingOfFiles(files: ReadFile[]): Promise<{ rows: string; labels: string } | { why: string }> {
  oldPathCalled("readingOfFiles");
  const pick = (n: string) => files.filter((f) => f.name === n).pop();
  const listFile = pick(COLUMNS_FILE);
  if (!listFile) return { why: files.length ? `the read left no ${COLUMNS_FILE} (it left ${files.map((f) => f.name).join(", ")})` : "no file came back from the read" };
  let list: unknown;
  try { list = JSON.parse(listFile.text.trim()); } catch { return { why: `${COLUMNS_FILE} is not whole JSON` }; }
  if (!list || typeof list !== "object" || Array.isArray(list)) return { why: `${COLUMNS_FILE} holds no object` };
  if ((list as Record<string, unknown>).report === "none") return readingOfSheet([], list as Record<string, unknown>);
  const book = pick(SHEET_FILE);
  if (!book?.bytes) return { why: `the read left no ${SHEET_FILE}` };
  const { workbookRows } = await import("../../documents");
  const sheets = await workbookRows(book.bytes).catch((e: unknown) => { throw new Error(`${SHEET_FILE} could not be opened: ${(e as Error)?.message ?? e}`); });
  return readingOfSheet(sheets.map((x) => ({ name: x.name, rows: x.rows.map((r) => r.cells) })), list as Record<string, unknown>);
}

/**
 * THE PROGRAM'S TWO FILES AS OUR CODE TAKES THEM, for the save: labels.json whole, each line of rows.jsonl
 * on its own (a line that is not whole JSON is named and holds no row; the rest go on), converted by spacesOfRead. The newest of
 * each by its name. Pure.
 */
export function readOfFiles(files: Array<{ name: string; text: string }>, onFile: FieldOnFile[]): { read: SpacesRead; about: Record<string, unknown>; lineNotes: string[]; lines: Array<Record<string, unknown>> } | { why: string } {
  oldPathCalled("readOfFiles");
  const pick = (n: string) => files.filter((f) => f.name === n).pop();
  const labels = pick(LABELS_FILE);
  if (!labels) return { why: files.length ? `the read left no ${LABELS_FILE}` : "no file came back from the read" };
  let about: unknown;
  try { about = JSON.parse(labels.text.trim()); } catch { return { why: `${LABELS_FILE} is not whole JSON` }; }
  if (!about || typeof about !== "object" || Array.isArray(about)) return { why: `${LABELS_FILE} holds no object` };
  const lineNotes: string[] = [];
  const given: Array<Record<string, unknown>> = [];
  (pick(ROWS_FILE)?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    try { given.push(JSON.parse(line) as Record<string, unknown>); } catch { lineNotes.push(`line ${i + 1} of ${ROWS_FILE} is not whole JSON: ${line.slice(0, 120)}`); given.push(null as never); }
  });
  return { read: spacesOfRead(given, about as Record<string, unknown>, onFile), about: about as Record<string, unknown>, lineNotes, lines: given };
}

/**
 * A READ'S ONE SAVE (step 2's rule, kept in one place, item 11): its buildings put on file and every row written under the report's
 * own upload, in the save's one transaction (writeReportRows); the read's and a save again from the kept reading alike
 * (resaveFromReading.ts, `again`). Throws FileNotSaved when a row is refused: nothing of it is saved.
 */
export async function saveRead(businessId: number, doc: { id: number; fileName: string; createdAt?: Date | string | null }, out: Extract<SpacesRead, { rows: unknown }>,
  opts: { again?: boolean; time?: <T>(stage: string, run: () => Promise<T>) => Promise<T> } = {}) {
  oldPathCalled("saveRead");
  const { writeReportRows } = await import("./listingsTable");
  const time = opts.time ?? (<T>(_s: string, run: () => Promise<T>) => run());
  const buildings = () => time("buildings", () => buildingIdsOf(businessId, out.buildings, out.rows, `import of ${doc.fileName}`, out.notTaken,
    out.buildingColumns.map((c) => c.field as never), out.buildingColumns));
  return writeReportRows(businessId, doc, out.table, out.columns, (listings) => settleReportRows(listings, out.rows), buildings, true, opts.again === true);
}

/** A Word file (.docx). A format, from the name and type. Pure. */
function isWordFile(fileName: string, mimeType: string | null): boolean {
  // parse-only: file name / extension / MIME
  return fileName.toLowerCase().endsWith(".docx") || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}
/** A spreadsheet (Excel or CSV). A format, from the name and type. Pure. */
function isSheet(fileName: string, mimeType: string | null): boolean {
  // parse-only: file name / extension / MIME
  const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase() : "";
  return ["xlsx", "xlsm", "xls", "csv", "tsv"].indexOf(ext) >= 0
    || ["text/csv", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel.sheet.macroEnabled.12"].indexOf(mimeType ?? "") >= 0;
}
/** A PDF. A format, from the name and type. Pure. */
function isPdf(fileName: string, mimeType: string | null): boolean {
  // parse-only: file name / extension / MIME
  return fileName.toLowerCase().endsWith(".pdf") || mimeType === "application/pdf";
}

/**
 * A FILE'S KIND FOR ITS READ (every market export is read by the one reader, the owner's scope 10-20: "No matter what we upload,
 * Claude takes it"), from its name and type only: the instruction says it, and a kept program reads files of its own kind.
 */
type FileFormat = "pdf" | "word" | "sheet" | "picture" | "other";
const FORMAT_SAID: Record<FileFormat, string> = { pdf: "PDF", word: "Word file", sheet: "spreadsheet (Excel or CSV)", picture: "picture of a report page", other: "file" };
/** How the upload made a file's text (documents.ts extractDocumentText), said to Claude beside the text in its sandbox. */
const TEXT_MADE: Record<FileFormat, string> = {
  pdf: "read at upload with pdf.js (the pdf-parse library), each page's text in reading order with blank-line runs closed up, each page followed by a line \"-- N of M --\"; a table's columns are not kept in place",
  sheet: "each sheet under a line \"# Sheet: <its name>\", then one line per row, its cells split by tabs, a blank row kept as an empty line",
  word: "its words in order with its tables' cells, struck words left out, then its tracked changes",
  picture: "the text read from the picture at upload",
  other: "the file's text as the upload read it",
};
/** Which kind a file is. A format, from the name and type. Pure. */
function formatOf(fileName: string, mimeType: string | null): FileFormat {
  return isPdf(fileName, mimeType) ? "pdf" : isWordFile(fileName, mimeType) ? "word" : isSheet(fileName, mimeType) ? "sheet" : isPicture(fileName, mimeType) ? "picture" : "other";
}

/** An image upload: one page. A format, from the name and type. Pure. */
function isPicture(fileName: string, mimeType: string | null): boolean {
  // parse-only: file name / extension / MIME
  const ext = fileName.includes(".") ? fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase() : "";
  return ["png", "jpg", "jpeg", "webp", "gif"].indexOf(ext) >= 0 || (mimeType ?? "").startsWith("image/");
}


/**
 * EACH LISTING'S BUILDING, BY ITS ID (0071): the report's buildings, each once. One of his on file is its id as Claude matched
 * it; a new one is put on file through the building's store from the values the report prints (one building per address and
 * town, the store's own rule: one on file by the same address is that building, and a value of it that differs is not written
 * over, and is named). The building's own facts the report states (its size, its year built, its class: level building) are
 * written on the building, only where it has none (fill: rule 2), each with its page and cells on the record of changes; a
 * fact the building keeps no field for is first declared as a field of his buildings. Each row's building is its ref's id, in
 * the rows' order; a building the store refused is named in `notTaken`, and its listings are tied to no building.
 *
 * WRITTEN FOR ALL OF THEM AT ONCE (fix 3, the owner's go 10-21: 132 buildings were an upsert and a fill each, about 2,000
 * statements one after another, about 9 minutes from the laptop): the same rules and the same rows as one building after
 * another, in a few statements. The new buildings are put on file in one upsertMany, the fields first needed by a building
 * declared in the report's order, and every building's facts written in one fillMany (a building whose row an earlier one of the
 * same call writes too is in the next call, so each row is written in the report's order). A building's put on file writes only
 * the facts it is found by (its name, address, town, state and ZIP) and its fill only its other facts, so every put on file before
 * every fill leaves what one building after another left; a building that is found by the same identity as an earlier one, or
 * whose fill would write one of those facts, starts a new wave, run after the one before. What each building's writes say is
 * said in the report's order, each building's together, as before.
 */
async function buildingIdsOf(businessId: number, named: BuildingNamed[], rows: Array<{ building?: string }>, said: string, notTaken: string[],
  /** The fields the read declared (the layout map's and the paragraphs'), for a building fact the building has no field for yet. */ fieldsDeclared: FieldDefInput[] = [],
  /** The read's own columns of his fields, with the meanings Claude gave their words: a building's value is typed by them (N1). */ columns: import("./listingForms").CustomColumn[] = []): Promise<Array<number | null>> {
  oldPathCalled("buildingIdsOf");
  const { customValueOf } = await import("./listingRows");
  const { figuresIn } = await import("./reportSpaces");
  const idOf = new Map<string, number>();
  const { PROPERTY, PROPERTY_STORE } = await import("./entities");
  const { changeKeyFor, RefusedWrite, defineCustomField } = await import("../../entities/store");
  const facts = PROPERTY.facts as Record<string, unknown>;
  const declared = new Set<string>();
  const whyOf = (e: unknown) => (e instanceof RefusedWrite ? e.words : (e as Error)?.message ?? String(e)).split("\n")[0];
  /** What each building's writes say, by its place in the report: said in that order at the end. */
  const saidOf = named.map(() => [] as string[]);
  /** The facts that find a building (its identity): a new building's put on file writes these, and only these. */
  const baseOf = (b: BuildingNamed) => ("id" in b ? {} : Object.fromEntries(Object.entries({ name: b.name, address: b.address, city: b.city, state: b.state, postalCode: b.postalCode }).filter(([, v]) => v != null)));
  // Of those, the ones a fill may write (a fill never writes the building's `never` facts: its address).
  const fillNever = new Set<string>(((PROPERTY as { upsert?: { never?: readonly string[] } }).upsert?.never ?? []) as string[]);
  const identityKeys = new Set(["name", "address", "city", "state", "postalCode"].filter((k) => !fillNever.has(k)));
  // EACH BUILDING'S OWN FACTS, READ FROM THE REPORT FIRST (no write): its contract's by name, its fields as custom, each with its cells.
  type Own = { own: Record<string, unknown>; custom: Record<string, unknown>; from: string[]; notes: string[] };
  const ownOf = (b: BuildingNamed, id: number | null): Own => {
    const evidence = (k: string) => (b.from?.[k]?.length ? ` (${b.from[k].join(" ")})` : "");
    const own: Record<string, unknown> = {}, custom: Record<string, unknown> = {};
    const from: string[] = [], notes: string[] = [];
    for (const [k, v] of Object.entries(b.facts ?? {})) {
      if (v == null) continue;
      // A field of the read that is the building's own fact (its units) is that fact.
      // A value as printed is typed as the space's would be (N1): his field by its column and Claude's meanings, a figure by its figure.
      const col = columns.find((c) => c.field.key === k.slice(7));
      if (k.startsWith("custom:") && !Object.prototype.hasOwnProperty.call(facts, k.slice(7))) {
        const typed = typeof v === "string" && col ? customValueOf(col, v) : { value: v as never };
        if ("why" in typed) { notes.push(`the building at ${"address" in b ? b.address : `#${id}`}: its ${col!.field.label} "${String(v)}" (${typed.why}); kept as written on its listing row`); continue; }
        custom[k.slice(7)] = typed.value; from.push(`${k.slice(7)}${evidence(k)}`); continue;
      }
      if (k.startsWith("custom:")) { own[k.slice(7)] = v; from.push(`${k.slice(7)}${evidence(k)}`); continue; }
      if (Object.prototype.hasOwnProperty.call(facts, k)) {
        const kind = (facts[k] as { kind?: string }).kind;
        const figure = typeof v === "string" && (kind === "integer" || kind === "number") ? figuresIn(v) : null;
        if (figure && figure.length !== 1) continue;
        own[k] = figure ? (kind === "integer" ? Math.round(figure[0]) : figure[0]) : v;
        from.push(`${k}${evidence(k)}`);
      }
    }
    return { own, custom, from, notes };
  };
  // THE WAVES, IN THE REPORT'S ORDER: a new wave starts at a building found by an identity an earlier building of the wave is
  // found by, and after a building whose fill may write a fact a building is found by (its address it never writes).
  const waves: number[][] = [];
  {
    let wave: number[] = [];
    let seen = new Set<string>();
    named.forEach((b, i) => {
      const identity = "id" in b ? null : PROPERTY_STORE.identityOf(baseOf(b));
      if (identity != null && seen.has(identity)) { waves.push(wave); wave = []; seen = new Set(); }
      wave.push(i);
      if (identity != null) seen.add(identity);
      if (Object.keys(ownOf(b, null).own).some((k) => identityKeys.has(k))) { waves.push(wave); wave = []; seen = new Set(); }
    });
    if (wave.length) waves.push(wave);
  }
  for (const wave of waves) {
    // 1. THE NEW BUILDINGS PUT ON FILE, each under its own change key, in one upsertMany.
    const idAt = new Map<number, number>();
    for (const i of wave) { const b = named[i]; if ("id" in b) idAt.set(i, b.id); }
    const fresh = wave.filter((i) => !("id" in named[i]));
    if (fresh.length) {
      try {
        const put = await PROPERTY_STORE.upsertMany(businessId, fresh.map((i) => ({ input: baseOf(named[i]), said, key: changeKeyFor(null) })), { op: "import" });
        put.forEach((w, n) => {
          const i = fresh[n], b = named[i] as Extract<BuildingNamed, { address: string }>;
          if (!w.ok) { saidOf[i].push(`the building at ${b.address} was not put on file (${w.refused}); its listings are tied to no building`); return; }
          idAt.set(i, w.id);
          for (const x of w.notWrittenOver ?? []) saidOf[i].push(`the building at ${b.address} is ${x.recordLabel} on file: its ${x.label} on file stays, the report's was not written over it`);
        });
      } catch (e) {
        for (const i of fresh) saidOf[i].push(`the building at ${(named[i] as Extract<BuildingNamed, { address: string }>).address} was not put on file (${whyOf(e)}); its listings are tied to no building`);
      }
    }
    // 2. EACH BUILDING'S FACTS, AND THE FIELDS FIRST NEEDED BY IT DECLARED, IN THE REPORT'S ORDER.
    const filling: Array<{ i: number; id: number; input: Record<string, unknown>; said: string }> = [];
    for (const i of wave) {
      const b = named[i];
      const id = idAt.get(i);
      if (id == null) continue;
      idOf.set(b.ref, id);
      const { own, custom, from, notes } = ownOf(b, id);
      saidOf[i].push(...notes);
      if (!Object.keys(own).length && !Object.keys(custom).length) continue;
      try {
        for (const k of Object.keys(custom)) {
          if (declared.has(k)) continue;
          declared.add(k);
          const f = fieldsDeclared.find((x) => x.key === k);
          if (f) { const d = await defineCustomField(businessId, PROPERTY, { ...f, differentFrom: f.differentFrom ?? `the building's own field for the report's ${f.label}, a fact the report prints once for the building (the read named it a field of his listings)` } as never, { said }); if (!d.ok) { saidOf[i].push(`the building's field "${k}" could not be made (${d.refused}); its value is kept on its listings as written`); delete custom[k]; } }
        }
      } catch (e) {
        saidOf[i].push(`the building at ${"address" in b ? b.address : `#${id}`}: its facts were not written (${whyOf(e)})`);
        continue;
      }
      filling.push({ i, id, input: { ...own, ...(Object.keys(custom).length ? { custom } : {}) }, said: `${said}; the building's facts: ${from.join("; ")}`.slice(0, 2000) });
    }
    // 3. EVERY BUILDING'S FACTS WRITTEN IN ONE fillMany, each under its own change key (a row two buildings write: in turn).
    const where = (i: number, id: number) => { const b = named[i]; return "address" in b ? b.address : `#${id}`; };
    for (let left = filling; left.length;) {
      const ids = new Set<number>();
      const round: typeof filling = [], later: typeof filling = [];
      for (const f of left) (ids.has(f.id) ? later : (ids.add(f.id), round)).push(f);
      for (let k = 0; k < round.length; k += 5000) {
        const part = round.slice(k, k + 5000);
        try {
          const w = await PROPERTY_STORE.fillMany(businessId, part.map((f) => ({ id: f.id, input: f.input, said: f.said, key: changeKeyFor(null) })), { op: "import", noteDifferences: true });
          w.forEach((x, n) => {
            const f = part[n];
            if (!x.ok) saidOf[f.i].push(`the building at ${where(f.i, f.id)}: its facts were not written (${x.refused})`);
            else for (const d of x.notWrittenOver ?? []) saidOf[f.i].push(`the building at ${where(f.i, f.id)}: its ${d.label} on file stays, the report's was not written over it`);
          });
        } catch (e) {
          for (const f of part) saidOf[f.i].push(`the building at ${where(f.i, f.id)}: its facts were not written (${whyOf(e)})`);
        }
      }
      left = later;
    }
  }
  for (const s of saidOf) notTaken.push(...s);
  return rows.map((r) => (r.building != null ? idOf.get(r.building) ?? null : null));
}
/**
 * LISTINGS SAVED AGAINST WHAT THE REPORT SAYS OF ITSELF (the desk, 10-07): two numbers compared. The
 * listings saved are the distinct numbers Claude typed on the rows (the report's own numbering); the
 * report's size is the larger of the total a turn passed from its pages and, when every number is a
 * whole number, the highest number saved: a turn's total below a number that is saved is that turn's
 * misreading, never the report's size (the bridge, 10-07: a total of 61 against listings 1 to 64, all
 * saved, was called a mismatch). Null when no row carries a number. `missing`: the numbers not saved,
 * when the numbering is whole numbers. Pure.
 */
export function listingsCounted(rows: Array<Record<string, string>>, total?: number): { saved: number; stated: number; missing: number[]; differs: boolean } | null {
  oldPathCalled("listingsCounted");
  const numbers = Array.from(new Set(rows.map((r) => (r.listing ?? "").trim()).filter(Boolean)));
  if (!numbers.length) return null;
  const whole = numbers.every((n) => /^\d+$/.test(n)); // parse-only: a listing number's form
  const have = new Set(numbers.map(Number));
  // The report's size is its own numbering (the owner's live read, 10-07: a turn passed 127, the page
  // count, as the total, and 49 of 49 listings were called "7 missing"). A turn's total is used only when
  // the numbers are not whole numbers.
  const stated = whole ? Math.max(...Array.from(have)) : total ?? numbers.length;
  const missing = whole && stated < 100_000 ? Array.from({ length: stated }, (_, i) => i + 1).filter((n) => !have.has(n)) : [];
  return { saved: numbers.length, stated, missing, differs: numbers.length !== stated || missing.length > 0 };
}

/** What the count check says, for the read's message and the batch's facts. Pure. */
export function countSaid(c: { saved: number; stated: number; missing: number[]; differs: boolean }, spaces: number): string {
  oldPathCalled("countSaid");
  if (!c.differs) return `${c.saved.toLocaleString("en-US")} of ${c.stated.toLocaleString("en-US")} listings by the report's own numbering, ${spaces.toLocaleString("en-US")} spaces.`;
  const not = c.missing.length ? `; not found: ${c.missing.join(", ")}` : "";
  return `THE COUNT DOES NOT MATCH: the report holds ${c.stated.toLocaleString("en-US")} listings (by its own numbering, or the count it states) and ${c.saved.toLocaleString("en-US")} are saved${not}. ${spaces.toLocaleString("en-US")} spaces are saved.`;
}
/**
 * WHAT ONE REPORT'S READ IS EXPECTED TO STAY UNDER (the owner, 10-07 night, after a first live read at $8.44
 * for three reports; his target was 50 cents). Env REPORT_READ_MAX_USD, default $4.00 since 10-08: the read is
 * back on the big model at about $2.80 a report on his word, and a figure every read passes tells us nothing.
 * NOTHING STOPS AT IT:
 * a read always completes ("you can't build this user experience where you will drop people's files because
 * it exceeds 50 cents"). The read's dollars go on its job row and our log line, and a read that passes this
 * figure is told to us (readCostNote), so the cost is brought down by design, never by cutting a read.
 */
export const reportReadMaxUsd = (): number => { const v = Number(process.env.REPORT_READ_MAX_USD); return Number.isFinite(v) && v > 0 ? v : 4; };
/** A read's cost on our log, and to us when it passed the figure. Never throws, never waits, never touches the read. */
function readCostNote(businessId: number, documentId: number, name: string, usd: number, how: string): void {
  const over = usd > reportReadMaxUsd();
  console.log(`[market report reader] biz=${businessId} doc=${documentId} COST of this read: $${usd.toFixed(2)} (${how})${over ? `, OVER the $${reportReadMaxUsd().toFixed(2)} a read is expected to stay under` : ""}`);
  if (over) void import("../../modelCredit").then((m) => m.tellTeam(`report_read_cost:${businessId}:${documentId}`, `A report read cost $${usd.toFixed(2)}`, `Reading ${name} on account ${businessId} cost $${usd.toFixed(2)} (${how}), over the $${reportReadMaxUsd().toFixed(2)} a read is expected to stay under. The read completed; nothing was stopped.`, 60 * 60_000)).catch((e) => backgroundWriteFailed("the note to the team of a report read's cost", e));
}
/**
 * The read's call's own time: past it the call is closed and the report is said as not read (env REPORT_CODE_READER_MS). Twelve
 * minutes (the owner, 10-21: the longest real read so far took about 10.5 minutes; eight closed it). The panel shows it.
 */
export const fixedReadMs = () => Number(process.env.REPORT_CODE_READER_MS) || 720_000;
/** What the read's call hands back: the files left in the output folder, and Claude's last words. */
export type FixedRead = (biz: { id: number; name: string }, documentId: number, instruction: string, onStep: (said: string) => void, /** Given up when he presses Stop on the read. */ stop?: AbortSignal,
  /** Filled as the call streams (each round, its tokens), so a call closed before its end still says where its time went. */ counts?: CallCounts,
  /** Told each time a round starts and ends, to write it on the read's row as it happens. */ onRound?: (counts: CallCounts) => void,
  /** The file's text as the upload read it, put in the sandbox beside the file under this name. */ fileText?: { name: string; text: string }) => Promise<{ files: ReadFile[]; said: string }>;
/**
 * THE READ'S ONE CLAUDE CALL, STEP BY STEP (the owner, 10-20; the Test lane's read of 10-20 on 41 closed at 480 s with no round on
 * record): each code run's start from the call's start, Claude's own line before it, the characters of code it wrote for it, its
 * end, its exit code and the start of its error; the call's output tokens and thinking so far, and when it ends its input tokens
 * (and how many came from or went to the store). For us, on the read's row, its result and the log; never said to him.
 */
export type CallCounts = { rounds: Array<{ atMs: number; step: string; codeChars: number; endMs?: number; exit?: number; error?: string }>;
  outTokens: number; thinkingChars: number; /** The characters of text Claude wrote around its rounds. */ textChars: number; callMs: number; inTokens?: number; fromStore?: number; toStore?: number };
/** How often a read asks its own row whether Stop was pressed, while its call waits or runs. */
const STOP_ASKED_EVERY_MS = 2_000;
/** The last line Claude wrote before a command: what that step does, in its own words. Pure. */
export const lastLineOf = (said: string): string => said.split("\n").map((l) => l.trim()).filter(Boolean).pop()?.slice(0, 140) ?? "";

/**
 * THE READ'S CALL AS PRODUCTION RUNS IT: the report in Claude's sandbox, ONE call on the big model with code execution alone (no
 * tool that writes his records), streamed so each step reaches the panel; then the files it left in the output folder are
 * downloaded, a workbook as its bytes. Each command is said on the step line in Claude's own words before it runs.
 */
async function runReportRead(biz: { id: number; name: string }, documentId: number, instruction: string, onStep: (said: string) => void, stop?: AbortSignal,
  counts: CallCounts = { rounds: [], outTokens: 0, thinkingChars: 0, textChars: 0, callMs: 0 },
  onRound: (counts: CallCounts) => void = () => {}, fileText?: { name: string; text: string }): Promise<{ files: ReadFile[]; said: string }> {
  oldPathCalled("runReportRead");
  const { openForSandbox, downloadSandboxFile, fileIdsWritten, filesApiUploader } = await import("../../sandboxFiles");
  const opened = await openForSandbox(biz.id, [documentId]);
  const part = opened.parts.find((x) => x.type === "container_upload");
  if (!part) throw new Error(`the report could not be put in Claude's sandbox${opened.notOpened.length ? `: ${opened.notOpened.join("; ")}` : ""}`);
  // THE UPLOAD'S OWN TEXT OF THE FILE, IN THE SANDBOX BESIDE IT (the owner's go, 10-22: claude.ai read his reports from their text
  // and samples of it, and wrote code for each file alone): a file Claude reads as it likes, no longer the whole text in the message.
  const textPart = fileText?.text.trim()
    ? await filesApiUploader().then(async (up) => ({ type: "container_upload", file_id: (await up({ bytes: Buffer.from(fileText.text, "utf8"), name: fileText.name, mimeType: "text/plain" })).id, name: fileText.name }))
    : null;
  const { invokeLLM } = await import("../../_core/llm");
  const { modelFor } = await import("../../_core/models");
  let said = "", sinceRun = "";
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), fixedReadMs());
  (timer as { unref?: () => void }).unref?.();
  if (stop?.aborted) ctl.abort(); else stop?.addEventListener("abort", () => ctl.abort(), { once: true });
  // ONE JOB (the owner's experiment, 10-22): Claude reads the report and hands back what it found, in one call, and the read ends.
  // The self-check that sent it back to fix and count (check_read, 4ef7ff6bc; our code's own check, 6f359ea3d; every figure on
  // every page, 6a8cf9a05) is gone from the read: the counts and checks B and C run in our code after the save (readReport).
  const messages: Array<Record<string, unknown>> = [{ role: "user", content: [
    // One cache mark: each later step reads the instruction from the cache.
    { type: "text", text: instruction, cache_control: { type: "ephemeral" } }, part, ...(textPart ? [textPart] : [])] }];
  const files: ReadFile[] = [];
  // The read is one turn: the stream's own count of tokens out is the read's.
  const outBefore = 0;
  try {
    {
      const out = await invokeLLM({ model: modelFor.reportCodeReader(), purpose: "report.read", codeExecution: true, signal: ctl.signal,
        messages: messages as never,
        onText: (piece) => { said += piece; sinceRun += piece; counts.textChars += piece.length; },
        onCodeRun: () => {
          // Each command is said in Claude's own line for it (it writes one before each), on the panel, the row and the log.
          const step = lastLineOf(sinceRun) || (counts.rounds.length ? "Working through the report's listings" : "Reading every page");
          counts.rounds.push({ atMs: Date.now() - t0, step, codeChars: 0 });
          counts.callMs = Date.now() - t0;
          // On the read's row as it starts, so a long round shows while it runs.
          onRound(counts);
          console.log(`[market report reader] biz=${biz.id} doc=${documentId} round ${counts.rounds.length} at ${Math.round((Date.now() - t0) / 1000)}s: ${step}`);
          onStep(step);
          sinceRun = "";
        },
        // EVERY EVENT OF THE STREAM, MEASURED: the code each round writes, its result, the tokens out and the thinking so far.
        onStreamEvent: (ev) => {
          const e = ev as { type?: string; delta?: { type?: string; partial_json?: string; thinking?: string }; usage?: { output_tokens?: number }; content_block?: { type?: string; content?: { return_code?: number; stderr?: string; error_code?: string } } };
          const round = counts.rounds[counts.rounds.length - 1];
          if (e.type === "content_block_delta" && e.delta?.type === "input_json_delta" && round) round.codeChars += e.delta.partial_json?.length ?? 0;
          else if (e.type === "content_block_delta" && e.delta?.type === "thinking_delta") counts.thinkingChars += e.delta.thinking?.length ?? 0;
          else if (e.type === "message_delta" && typeof e.usage?.output_tokens === "number") counts.outTokens = outBefore + e.usage.output_tokens;
          else if (e.type === "content_block_start" && round && round.endMs == null && e.content_block?.type?.endsWith("_tool_result")) {
            const r = e.content_block.content ?? {};
            round.endMs = Date.now() - t0;
            if (typeof r.return_code === "number") round.exit = r.return_code;
            const err = (r.return_code ? r.stderr : undefined) ?? r.error_code;
            if (err) round.error = String(err).slice(0, 300);
            counts.callMs = Date.now() - t0;
            console.log(`[market report reader] biz=${biz.id} doc=${documentId} round ${counts.rounds.length} ended at ${Math.round(round.endMs / 1000)}s, ${round.codeChars} chars of code, exit ${round.exit ?? "none"}${round.error ? `: ${round.error.slice(0, 120)}` : ""}; ${counts.textChars} chars of text and ${counts.thinkingChars} of thinking so far`);
            onRound(counts);
          }
        } });
      const st = out.callStats;
      if (st) Object.assign(counts, { inTokens: (counts.inTokens ?? 0) + st.inTokens, fromStore: (counts.fromStore ?? 0) + st.fromStore, toStore: (counts.toStore ?? 0) + (st.toStore ?? 0), outTokens: st.outTokens ? outBefore + st.outTokens : counts.outTokens });
      const message = out.choices[0]?.message as { content?: unknown; tool_calls?: Array<{ id: string; function: { name: string } }>; claude?: { content?: unknown } } | undefined;
      // The files this turn's runs wrote, the newest of each name last.
      for (const id of fileIdsWritten(message?.claude?.content)) files.push(await downloadSandboxFile(id));
      return { files, said: typeof message?.content === "string" ? message.content : said };
    }
  } finally { clearTimeout(timer); counts.callMs = Date.now() - t0; onRound(counts); }
}
/** Under the test runner none (no test reaches a model). */
const fixedRead: FixedRead | null = process.env.VITEST ? null : runReportRead;
/** What he is told when a read did not land: plain, with nothing of how the reader works. */
const NOT_READ = "the read did not finish";

/** Reports being read or waiting in this process: naming the same file again (its columns passed on) does not start a second read. */
const reading = new Set<string>();
/**
 * A READ THAT WAITS SAYS IT WAITS (the realtor's seven reports, 10-05: the strip showed all seven as
 * reading while six of them had not begun). Reads no longer wait for each other; their turns wait for a
 * place (READ_CALLS_AT_ONCE). A read that starts when every place is taken, or as many reads are
 * already under way as there are places, is written as waiting, and says it reads once its first turn
 * has a place. A read started again after a restart goes through the same places.
 */
const underWay = new Map<number, number>();
/** A read's start, taken before its row is written so its first label is true: whether it waits for a place. */
function takePlace(businessId: number): boolean {
  const all = Array.from(underWay.values()).reduce((x, y) => x + y, 0);
  underWay.set(businessId, (underWay.get(businessId) ?? 0) + 1);
  return !places.free() || all >= places.cap;
}
function leavePlace(businessId: number): void {
  underWay.set(businessId, Math.max(0, (underWay.get(businessId) ?? 1) - 1));
}
function readInLine(businessId: number, documentId: number, fileName: string, job: import("../../jobs").JobHandle, waits: boolean): Promise<import("../../jobs").JobOutcome> {
  const key = keyOf2(businessId, documentId);
  reading.add(key);
  return (async () => {
    const { relabelRunningJob } = await import("../../jobs");
    // A read started again after a restart may wait here where it read before, or the reverse: its label says which.
    if (job.id && job.again) await relabelRunningJob(job.id, waits ? waitingLabel(fileName) : readingLabel(fileName), { waiting: waits });
    // Reading now: its clock starts, and it is no longer a waiting job (jobs.ts decideCut).
    const onFirstPlace = async () => { if (job.id && waits) await relabelRunningJob(job.id, readingLabel(fileName), { startClock: true, waiting: false }); };
    return readReport(businessId, documentId, job, onFirstPlace);
  })().finally(() => {
    reading.delete(key);
    leavePlace(businessId);
  });
}

/**
 * WHERE THE LAST READ OF A REPORT ENDED, from the newest job row of that read:
 *   none      never read, or its last read did not land and the rows on file are an earlier read's
 *   running   being read, or waiting its turn, in any process
 *   finished  read to its end (`finished` on its row; `turns` is on every finished row an older reader wrote)
 *   cut       it ended short: failed, or stopped
 * A finished read is never read again, whichever reader made it. Pure.
 */
export type ReadState = "none" | "running" | "finished" | "cut";
export function readStateOf(row: { status: string; result: Record<string, unknown> | null } | undefined): ReadState {
  if (!row) return "none";
  if (row.status === "running" || row.status === "queued") return "running";
  const r = row.result ?? {};
  // It did not land and the earlier read's rows were put back: the rows on file are that earlier read's.
  if (row.status !== "done" && r.earlierPutBack === true) return "none";
  if (row.status === "done" && (r.finished === true || typeof r.turns === "number")) return "finished";
  return "cut";
}

/** Where the read of each of these uploads stands (readStateOf), by upload; an upload never read is not in the map. */
export async function readStatesOf(businessId: number, documentIds: number[]): Promise<Map<number, ReadState>> {
  const last = await lastReadRow(businessId, documentIds);
  return new Map(Array.from(last, ([id, row]) => [id, readStateOf(row)] as const));
}

/** The newest row of one report's read (by its key, kept on the row after it ends), not one superseded by a later ask. */
async function lastReadRow(businessId: number, documentIds: number[]): Promise<Map<number, { status: string; result: Record<string, unknown> | null }>> {
  const out = new Map<number, { status: string; result: Record<string, unknown> | null }>();
  const db = await getDb();
  if (!db || !documentIds.length) return out;
  const { jobs } = await import("../../../drizzle/schema");
  const { jobKey } = await import("../../jobs");
  const { sql, inArray, desc } = await import("drizzle-orm");
  const byKey = new Map(documentIds.map((d) => [jobKey({ name: READ_REPORT_JOB, args: { documentId: d } }), d] as const));
  const rows = await db.select({ status: jobs.status, result: jobs.result }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), inList(sql<string>`${jobs.result}->>'key'`, Array.from(byKey.keys())), sql`not (coalesce(${jobs.result}, '{}'::jsonb) ? 'askedAgain')`))
    .orderBy(desc(jobs.id));
  for (const row of rows) {
    const d = byKey.get(String((row.result as { key?: unknown } | null)?.key ?? ""));
    if (d !== undefined && !out.has(d)) out.set(d, { status: String(row.status), result: (row.result ?? null) as Record<string, unknown> | null });
  }
  return out;
}

/**
 * THE READINGS STILL RUNNING OF THESE REPORTS (2.7, the desk's 1eg-f): the job #ids of this business's report reads, running now, whose
 * report is one of `documentIds` (the files sent with this message, typed: dashboard.chat attachmentIds). A job that reads what a reading
 * writes waits for these (capabilities' afterReports). By the job's own typed resume args; a read that fails throws.
 */
export async function runningReadingsOf(businessId: number, documentIds: number[]): Promise<number[]> {
  if (!documentIds.length) return [];
  const db = await getDb();
  if (!db) throw new Error("the report reads could not be read");
  const { jobs } = await import("../../../drizzle/schema");
  const { sql } = await import("drizzle-orm");
  const rows = await db.select({ id: jobs.id }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.status, "running"), sql`${jobs.result}->'resume'->>'name' = ${READ_REPORT_JOB}`,
      inList(sql<string>`${jobs.result}->'resume'->'args'->>'documentId'`, documentIds.map(String))));
  return rows.map((r) => r.id);
}

/**
 * Start the read of one uploaded report in the background, unless it is being read or was read to its end; true
 * when one starts. `again`: he asked for this report to be read again (readReportAgain, change_record op reread_report), so a read that went to
 * its end does not stop a new one. Never throws, never waits for the read.
 */
export async function readReportInBackground(businessId: number, documentId: number, fileName: string, opts: { again?: boolean } = {}): Promise<boolean> {
  if (!readsOn) return false;
  const key = keyOf2(businessId, documentId);
  if (reading.has(key)) return false;
  // A report no longer on file is never read (stillThere).
  if (!(await stillThere(businessId, documentId))) return false;
  reading.add(key);
  let placed = false;
  try {
    // Naming the report again, a second process after a restart, or the same file sent again: one read at a time,
    // and a read that went to the end is not run twice. One that ended short is read fresh, whole (readReport).
    const state = readStateOf((await lastReadRow(businessId, [documentId])).get(documentId));
    if (state === "running" || (state === "finished" && !opts.again)) { console.log(`[market report reader] biz=${businessId} doc=${documentId} ${state === "running" ? "being read" : "read to its end"} already; not started again`); reading.delete(key); return false; }
    const { runInBackground } = await import("../../jobs");
    // THE CHAT IT WAS SENT IN (tracker 21-25 T5, L117): a read started with no chat in scope (overnight, after a restart) lists there.
    const sentIn = await (await import("../../fileImport")).chatOfUpload(businessId, documentId);
    const waits = takePlace(businessId);
    placed = true;
    await runInBackground(businessId, "document", waits ? waitingLabel(fileName) : readingLabel(fileName), (job) => readInLine(businessId, documentId, fileName, job, waits), { name: READ_REPORT_JOB, args: { documentId } }, { waiting: waits, ...(sentIn != null ? { thread: sentIn } : {}) });
    return true;
  } catch (e) {
    reading.delete(key);
    if (placed) leavePlace(businessId);
    console.error("[market report reader] could not start:", (e as Error)?.message);
    return false;
  }
}

/**
 * AN OVERNIGHT READ'S TIME HAS COME (plan item d, readTonight.ts startDueReads): the read started now. True when nothing waits any
 * more (it started, it is being read or was read to its end, or the file is no longer on file); false when it could not start, so it
 * is tried again on the next tick.
 */
export async function startOvernightRead(businessId: number, documentId: number, fileName: string): Promise<boolean> {
  if (!(await stillThere(businessId, documentId))) return true;
  if (await readReportInBackground(businessId, documentId, fileName)) return true;
  const state = readStateOf((await lastReadRow(businessId, [documentId])).get(documentId));
  return state === "running" || state === "finished";
}

/** One of his market reports or exports, any file named market_export: the one reader reads every one (realestate/index.ts onDocument). Pure. */
const isReport = (d: { fileName: string; kind?: string | null }) => d.kind === "market_export";

/**
 * NO LISTING SERVICE IS NAMED TO HIM (the owner's rule; 10-07 night: a reply called his files "the three
 * CoStar reports"; no file name, label or record held the word, Claude knew the layout). Told to Claude
 * wherever it is told about his reports; the rule is Claude's to keep, and no word is looked for in code.
 */
// say-ok: a rule told to Claude about its own wording, inside notes that are for Claude; never shown to him
export const NO_VENDOR_NAME = `Never name a listing service or data vendor in a reply or a document, whatever the files' own text or layout suggests: say "your reports".`;

/**
 * READ THIS REPORT AGAIN (change_record op reread_report on a market listing; the owner, 10-09: a plain ask of his starts a fresh read of a report
 * already read; his sale report was stored before the reader was asked for prices and doors). Claude decides it is
 * that ask and names the report. A fresh, whole read by the one reader, in the background: what the earlier read
 * stored stays in his listings until the new read has landed whole and is replaced only then (earlierReadOf, "never
 * wipe out old rows"); a read that does not land changes nothing and he is told (the batch's one message).
 */
export async function readReportAgain(businessId: number, fileId: number, said?: string): Promise<string> {
  const biz = { id: businessId };
  // A FAILED READ IS NOT "NO REPORT ON FILE" (G8, 10-17): it says so, and no read is started.
  let docs: Array<{ id: number; fileName: string; label?: string | null; kind?: string | null }>;
  try { docs = ((await getBusinessDocumentRows(biz.id)) as typeof docs).filter(isReport); }
  catch (e) {
    console.error(`[market report reader] biz=${biz.id}: the uploads could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your uploaded reports");
  }
  if (!docs.length) return "There is no PDF market report on file to read again. Nothing was started.";
  // The report by the id Claude passed, and only by it: no word of a name it typed picks one (the owner's rule 14).
  const id = fileId;
  const doc = docs.find((d) => d.id === id);
  if (!doc) return `Which report? ${Number.isInteger(id) && id > 0 ? `Upload #${id} is not one of the PDF market reports on file. ` : ""}The PDF market reports on file: ${docs.map((d) => `${JSON.stringify(d.label || d.fileName)} (upload #${d.id})`).join("; ")}. Name the one to read again by its upload #id. Nothing was started.`;
  const name = doc.label || doc.fileName;
  const state = readStateOf((await lastReadRow(biz.id, [doc.id])).get(doc.id));
  if (state === "running" || reading.has(keyOf2(biz.id, doc.id))) return `${name} is being read now. Nothing new was started; the result is posted in this chat when it is done.`;
  const stored = await listingsSavedFrom(biz.id, doc.id);
  if (!(await readReportInBackground(biz.id, doc.id, doc.fileName, { again: true }))) return `The new read of ${name} could not be started. Nothing was changed.`;
  // The one message when it is done, in this conversation, whether it landed or not (reportBatch.ts).
  try { (await import("./reportBatch")).watchSentFiles(biz.id, [doc.id], said, { again: true }); }
  catch (e) { console.error(`[market report reader] biz=${biz.id} doc=${doc.id} the read again is not watched for the Reports panel: ${(e as Error)?.message ?? String(e)}`); }
  return `Reading ${name} again now, whole.${stored ? ` What is in your listings from it now (${stored.toLocaleString("en-US")}) stays there until the new reading is complete, and is replaced only then.` : ""} If the new reading does not finish, nothing changes and you are told. The result is posted in this chat when it is done.`;
}

/**
 * THE SAME REPORT SENT AGAIN, WHEN NO READ OF IT WENT TO ITS END (routers.ts addDocument, the duplicate path): the
 * file is not stored twice, and it is read now, fresh and whole. A report read to its end, or being read, is
 * left alone. Returns what to tell Claude, or null when nothing starts.
 */
export async function readWhenSentAgain(businessId: number, documentId: number): Promise<string | null> {
  const doc = (await getBusinessDocumentOf(businessId, documentId)) as { fileName: string; kind?: string | null } | undefined;
  if (!doc || !isReport(doc)) return null;
  const state = readStateOf((await lastReadRow(businessId, [documentId])).get(documentId));
  if (state !== "cut" && state !== "none") return null;
  const saved = await savedSoFar(businessId, documentId);
  if (!(await readReportInBackground(businessId, documentId, doc.fileName))) return null;
  // Rows are on file from an earlier read: they stay until the new read is in ("never wipe out old rows").
  return saved.n
    ? `No read of it went to its end, so it is being read again now, whole; the ${saved.n.toLocaleString("en-US")} listings from before stay in his listings until the new reading is complete, and are replaced only then.`
    : `Its listings were not in his listings yet; the report is being read now and they are added when that is done.`;
}

/**
 * HIS REPORTS WHOSE LAST READ ENDED SHORT AND LEFT ROWS ON FILE (reads from before 10-09 that stopped part way),
 * with how many listings are saved and how many the report holds when a count was kept. For every answer from
 * his listings: it is partial, and says which report and how far.
 */
export async function readsCutShort(businessId: number): Promise<Array<{ fileName: string; kept: number; total?: number }>> {
  const docs = ((await getBusinessDocumentRows(businessId)) as Array<{ id: number; fileName: string; kind?: string | null }>).filter(isReport);
  if (!docs.length) return [];
  const last = await lastReadRow(businessId, docs.map((d) => d.id));
  const out: Array<{ fileName: string; kept: number; total?: number }> = [];
  for (const d of docs) {
    const row = last.get(d.id);
    // Never read at all is not a short read: nothing of it is in his listings to be partial.
    if (!row || readStateOf(row) !== "cut") continue;
    const kept = (await savedSoFar(businessId, d.id)).n;
    const total = asCount(row.result?.total);
    if (!kept) continue;
    out.push({ fileName: d.fileName, kept, ...(total ? { total } : {}) });
  }
  return out;
}

/**
 * THE READS NOT FINISHED YET, from the job rows (any process): each report waiting or being read,
 * with how many listings are saved from it so far and how many it holds when Claude has counted them.
 * For what Claude answers from the listings (a ranking, a count): the answer says it is partial.
 */
export type ReadInProgress = { documentId: number; fileName: string; kept: number; total?: number; waiting: boolean;
  /**
   * A report read AGAIN (op reread_report, or a report sent again after a read that did not end): the rows its
   * earlier read stored, which stay in his listings, whole, until the new read is in. Set while this read has
   * stored nothing itself (the test lane, 10-09: Claude was told "nothing saved from it yet" and "partial: 0 so
   * far" of a report whose 7 earlier rows were all there).
   */
  earlier?: number;
  /** While it reads, from the read's own row: the report's pages, when it began, and what is stored so far. */
  pages?: number; since?: number; spaces?: number; listings?: number; step?: string };
export async function readsInProgress(businessId: number): Promise<ReadInProgress[]> {
  const db = await getDb();
  if (!db) return [];
  const { jobs } = await import("../../../drizzle/schema");
  const { sql } = await import("drizzle-orm");
  const rows = await db.select({ label: jobs.label, result: jobs.result }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.status, "running"), sql`${jobs.result}->'resume'->>'name' = ${READ_REPORT_JOB}`))
    .orderBy(jobs.id);
  const out: ReadInProgress[] = [];
  for (const r of rows) {
    const res = (r.result ?? {}) as { total?: unknown; resume?: { args?: { documentId?: unknown } }; pages?: unknown; since?: unknown; spacesSoFar?: unknown; listingsSoFar?: unknown; step?: unknown };
    const documentId = Number(res.resume?.args?.documentId);
    // One report once, however many rows say it is running (a row a dead process left beside the new one).
    if (out.some((o) => o.documentId === documentId)) continue;
    const doc = Number.isInteger(documentId) ? ((await getBusinessDocumentOf(businessId, documentId)) as { fileName: string } | undefined) : undefined;
    if (!doc) continue;
    const live = progress.get(keyOf2(businessId, documentId));
    const total = live?.total ?? asCount(res.total);
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
    // What THIS read has stored: while it keeps an earlier read's rows in place and has stored nothing itself, none.
    const keepsEarlier = !!asCount((res as { keptEarlier?: unknown }).keptEarlier) && res.spacesSoFar === undefined;
    out.push({ documentId, fileName: doc.fileName, kept: keepsEarlier ? 0 : (await savedSoFar(businessId, documentId)).n, ...(total ? { total } : {}), waiting: r.label.startsWith("Waiting"),
      ...(keepsEarlier ? { earlier: asCount((res as { keptEarlier?: unknown }).keptEarlier) } : {}),
      ...(n(res.pages) ? { pages: n(res.pages) } : {}), ...(n(res.since) ? { since: n(res.since) } : {}),
      ...(n(res.spacesSoFar) !== undefined ? { spaces: n(res.spacesSoFar) } : {}), ...(n(res.listingsSoFar) ? { listings: n(res.listingsSoFar) } : {}), ...(typeof res.step === "string" && res.step ? { step: res.step } : {}) });
  }
  return out;
}
/**
 * THE REPORTS A CHAT TURN LEAVES TO THE READER (the realtor's three PDF reports, 10-06: his chat turn
 * put them in its own sandbox and read them itself, parts 1 of 30 and all 8 of another, 71 and 73
 * second model calls, and ran out of time, while the reader was reading the same reports). Of these
 * uploads (or all, with none passed), each report waiting or being read in the background, with the
 * listings saved from it so far.
 * A read just started whose row is not written yet counts as waiting, nothing saved. A failed read throws (G8, 10-17).
 */
export async function heldFromChat(businessId: number, uploadIds?: number[]): Promise<ReadInProgress[]> {
  const want = uploadIds ? new Set(uploadIds) : null;
  const rows = await readsInProgress(businessId);
  const out = rows.filter((r) => !want || want.has(r.documentId));
  for (const key of Array.from(reading)) {
    const [b, d] = key.split(":").map(Number);
    if (b !== businessId || (want && !want.has(d)) || out.some((r) => r.documentId === d)) continue;
    const doc = (await getBusinessDocumentOf(businessId, d)) as { fileName: string } | undefined;
    if (doc) out.push({ documentId: d, fileName: doc.fileName, kept: 0, waiting: true });
  }
  return out;
}

/**
 * A FILE STILL BEING READ IS NEVER OPENED BY THE TURN (the owner's go 10-23, L108: on the realtor's live test a question asked while
 * three reports were being read opened them in the turn's own sandbox, open_files, 92.7 s and 689K tokens read, $0.39, while their
 * read was reading the same files). The one rule for every turn while a read runs, said in every note of a read under way (heldNote,
 * readsInProgressLine), and kept by open_files, which opens no file whose typed state is being read (chatRouter.ts): what is saved of it so far answers, the read is said as still
 * going, the rest comes when the read is posted. Pure.
 */
export function whileBeingRead(one: boolean): string {
  return `A question about ${one ? "a file" : "files"} still being read (what ${one ? "it holds" : "they hold"}, how many listings or spaces, which ones, their figures) is answered from what is saved of ${one ? "it" : "them"} so far, in his listings (which fit a client: match; a listing by its #id: query_records), and the answer says plainly that the read is still going and that the rest comes in when the read is posted in this chat; with nothing saved yet, say that and that the answer comes with the read. Never open or read ${one ? "the file itself" : "the files themselves"} for it (no open_files, no read_file): ${one ? "its" : "their"} read is doing that now. Never say a question about ${one ? "it" : "them"} cannot be answered.`;
}

/**
 * What a chat turn is told of a report being read in the background, as a fact for Claude: which, how far its read has
 * got, that what is saved can be ranked now from his listings, and that its text is open to the turn (never held). Pure.
 */
export function heldNote(reads: Array<Pick<ReadInProgress, "documentId" | "fileName" | "kept" | "total" | "waiting" | "earlier">>): string {
  // EVERY ONE IS BEING READ AGAIN OVER ROWS THAT STAND: nothing is missing from his listings meanwhile, and Claude is told so.
  if (reads.length && reads.every((r) => !r.kept && r.earlier)) {
    const one = reads.length === 1;
    return forClaude(`${readsCounted(reads, true)} ${one ? "It is" : "They are"} being read AGAIN: what was in his listings from ${one ? "it" : "them"} before is there now, whole: which spaces fit a client is match, a listing by its #id is query_records. It is replaced only when the new read is in, and the result is posted in this chat then. ${whileBeingRead(one)} To him, say what this means for him, never how it is done. ${NO_VENDOR_NAME}`);
  }
  const one = reads.length === 1;
  // WHAT IS SAVED SO FAR ANSWERS, AND THE READ IS SAID AS STILL GOING (the owner's go 10-23, L108; this replaces "the file itself
  // answers" of 10-20): the turn never opens or reads a file its read is reading (whileBeingRead).
  return forClaude(`${readsCounted(reads, true)} ${one ? "Its" : "Their"} listings are being saved into his listings in the background. ${whileBeingRead(one)} To him, say what this means for him, never how it is done. `
    // Ranking, a survey and a tour run on his saved listings (Bug 430; the owner's screen, 10-08: "Rank for ..." offered while its report was still being read).
    + (reads.every((r) => !r.kept && !r.earlier)
      ? `Ranking, surveys and tours run on his saved listings: offer them for ${one ? "it" : "them"} once the read is posted in this chat.`
      : `The listings saved so far are in his listings now and can be ranked or counted now, from what is stored, with query_records; the rest are added as the read goes on.`)
    + ` ${NO_VENDOR_NAME}`);
}

const reportsWord = (n: number) => `${n} report${n === 1 ? "" : "s"}`;
/**
 * THE COUNT IS THE LIST (the owner's live test, 10-06: "Five of the six are still waiting", then six
 * named). The reads in two groups, each with its own count and only its own files, so a number said
 * is the number listed: being read now, then waiting their turn. Pure.
 */
export function readsCounted(reads: Array<Pick<ReadInProgress, "documentId" | "fileName" | "kept" | "total" | "waiting" | "earlier">>, withIds = false): string {
  const one = (r: (typeof reads)[number]) => `${JSON.stringify(r.fileName)}${withIds ? ` (upload #${r.documentId})` : ""}, ${r.kept ? `${ofTotal(r.kept, r.total)} listings saved so far`
    : r.earlier ? `being read again: the ${r.earlier.toLocaleString("en-US")} it had in his listings before ${r.earlier === 1 ? "is" : "are"} there, whole, until the new reading is complete` : "nothing saved from it yet"}`;
  const now = reads.filter((r) => !r.waiting);
  const later = reads.filter((r) => r.waiting);
  const groups = [
    ...(now.length ? [`being read now, ${reportsWord(now.length)}: ${now.map(one).join("; ")}`] : []),
    ...(later.length ? [`waiting their turn, ${reportsWord(later.length)}: ${later.map(one).join("; ")}`] : []),
  ];
  return `${reportsWord(reads.length)} in all ${reads.length === 1 ? "is" : "are"} still being read. ${groups.map((g) => `${g.charAt(0).toUpperCase()}${g.slice(1)}.`).join(" ")}`;
}

/** A file's read, as the chat is told it: being read (its listings not saved yet: the file itself answers) or saved (its listings answer). */
export type FileReadState = "being_read" | "saved";
/**
 * The reports being read in the background, as the module's hook (chatRouter.ts beingRead): their ids, names and the note; and
 * each file's TYPED STATE (the owner's scope, 10-20): being read, or saved when its last read finished (its listings are on file
 * and read back). The turn still reads their text.
 */
export async function beingReadForChat(businessId: number, uploadIds?: number[]): Promise<{ ids: number[]; names: string[]; note: string; files: Array<{ id: number; name: string; state: FileReadState }> } | null> {
  // THE INSTANT ANSWER STAYS (the owner, 10-08 night, on bringing this reader back): a turn sent a report does
  // not wait for the report's naming or for its read to take its place. While nothing reads it yet, the chat
  // may open the PDF and answer at once, as at the checkpoint. The wait of 10-08 morning is left out.
  const reads = await heldFromChat(businessId, uploadIds);
  const files: Array<{ id: number; name: string; state: FileReadState }> = reads.map((r) => ({ id: r.documentId, name: r.fileName, state: "being_read" }));
  for (const [id, state] of Array.from(uploadIds?.length ? await readStatesOf(businessId, uploadIds) : new Map<number, ReadState>())) {
    if (state !== "finished" || files.some((f) => f.id === id)) continue;
    const doc = (await getBusinessDocumentOf(businessId, id)) as { fileName: string } | undefined;
    if (doc) files.push({ id, name: doc.fileName, state: "saved" });
  }
  if (!files.length) return null;
  return { ids: reads.map((r) => r.documentId), names: reads.map((r) => r.fileName), note: reads.length ? heldNote(reads) : "", files };
}

/** The reads not finished yet, as a line for Claude in his chat turn (recordLines.ts); null when none. */
export async function readsInProgressLine(businessId: number): Promise<string | null> {
  // A FAILED READ IS NOT "NONE BEING READ" (G8, 10-17): the line says it could not be read.
  let reads: ReadInProgress[];
  try { reads = await readsInProgress(businessId); }
  catch (e) {
    console.error(`[market report reader] biz=${businessId}: the reads under way could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return forClaude(notReadWords(["which of his market reports are still being read"]));
  }
  if (!reads.length) return null;
  // Read again over rows that stand: his listings are whole meanwhile.
  if (reads.every((r) => !r.kept && r.earlier)) return `[For you, not the owner: ${reads.length === 1 ? "a market report is" : "market reports are"} being read AGAIN. His listings hold what was in them from before, whole, until the new reading is complete, so an answer from them is not partial. ${readsCounted(reads)}]`;
  // ONE PATH (the owner's go 10-23, L108, replacing the TWO PATHS of 10-21): a file being read is answered from what is saved of it so
  // far, the read said as still going; never opened or read by the turn (whileBeingRead).
  return `[For you, not the owner: market reports are still being read, so his listings are not complete yet. ${readsCounted(reads, true)} ${whileBeingRead(reads.length === 1)}]`;
}

// A PAID READ NEVER STARTS AGAIN BY ITSELF (the owner, 10-23, L102): a read cut by a restart, a stop or a deploy is not registered
// to start again (jobs.ts startAgainWith), so the recovery tells him "the server restarted while this was running" (jobs.ts
// recoverCutJobs, decideCut "tell") and he asks again. The read's row keeps its resume name and key: they are how the read is found.
