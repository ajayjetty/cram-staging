/**
 * THE REPORTS HE SENT WITH ONE MESSAGE, READ IN THE BACKGROUND, SEEN AND TOLD ONCE (the owner's
 * Flow 1 run, 10-06: six reports sent with "reports from this week"; the answer was good, but
 * after it the reading went on with nothing to show how far it was, and nothing said when it ended).
 *
 * A message sent with files starts a look at those files (attachment.ts, at the turn's start, in
 * the turn's conversation). Which of them are reports is the reader's call, not ours: a file is in
 * the batch when the reader is reading it, waiting to, or has a read row for it. A file Claude has
 * not named yet may still become one. Nothing here reads a report, calls the reader or changes a read.
 *
 *   - As soon as one of them is being read, the batch becomes a job row (jobs.ts) holding the files'
 *     ids and the conversation, so a restart starts the watch again rather than losing it. It waits
 *     on the reads, as a read waiting its turn does, so its age never cuts it.
 *   - Each report's state is read from the reader's own rows, for the right-hand panel on the web
 *     and the card on the phone (deliverables.reportReads). Any process can answer it.
 *   - When every report of the batch has finished, ONE message goes into the conversation the files
 *     were sent in, written by Claude from the facts (jobMessage.ts, as every background job's
 *     result is): which were read, the listings saved, and any read that stopped with its error.
 *
 * Files sent with a later message are a batch of their own, with their own message.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { inList } from "../../inList";
import { businessDocuments, jobs } from "../../../drizzle/schema";
import { getDb, insertChatMessage, insertFeedItem } from "../../db";
import { currentThread, withThread } from "../../_core/threadScope";
import type { JobHandle, JobOutcome } from "../../jobs";
import { backgroundWriteFailed, optionalRead } from "../../notRead";
import { outsideTransaction } from "../../tenant";
import { REVIEW_LINE } from "../../../shared/uploadReview";

export const REPORT_BATCH_JOB = "report_batch";

export type FileReadState = "waiting" | "reading" | "done" | "failed";
/**
 * WHERE A FILE STANDS, BY NAME (the owner, 10-19: "stage by name (reading the pages, saving the listings, done)"), from the
 * read's own row: waiting its turn; reading the pages (Claude reading the file, nothing stored yet); saving the listings
 * (stored so far); done; not read.
 */
export type FileStage = "waiting" | "reading the pages" | "saving the listings" | "done" | "not read";
export type FileRead = { documentId: number; fileName: string; state: FileReadState; saved: number; total?: number; why?: string;
  /** Its stage by name (FileStage). */
  stage?: FileStage;
  /**
   * WHEN HE UPLOADED IT (ms): every clock on the panel counts from here, never from a stage's start (the owner's issue 22, 10-18:
   * "took 5:20" was really 7:17). From the upload's own row, its age read on the database's clock.
   */
  uploadedAt?: number;
  /** Done or not read: how long from the upload to its end (ms), from the rows' own times. */
  fromUploadMs?: number;
  /** The pages in the file (the reader's own result). */
  pages?: number;
  /** What the reader's count check said: listings saved against the report's own numbering, and spaces (marketReportReader.ts countSaid). */
  count?: string;
  /** The report's own numbered listings that have rows saved, when it numbers them. `saved` is its SPACES: one row, one available space. */
  listings?: number;
  /** Read to its end with no listing in it (a file that is not a listing report). */
  none?: boolean;
  /**
   * SAVED FOR REVIEW (the owner, 10-23, L102b): its newest run that saved is marked review (uploadV2/runs.ts heldForReview), its
   * rows are in no answer until it is reviewed, and every screen says REVIEW_LINE for it, never a count. `saved` is 0: nothing of
   * it is in his listings.
   */
  review?: true;
  /** While it reads: when the read began (ms), for the time running on the panel. */
  since?: number;
  /** While it reads: how long its read may run before it is closed (ms, marketReportReader.ts fixedReadMs): shown beside its time. */
  limitMs?: number;
  /** Not read: the spaces of an earlier read of it that were put back and stand (its typed keptEarlier), as stored. */
  earlierKept?: number;
  // HOW THE READER WORKS IS NOT SHOWN (the owner, 10-08, watching the panel: "we are showing way too many details
  // ... let's not allow them to reverse engineer what we are doing, this is our proprietary thing"). The step a read
  // is on (Claude's own line about its code, and ours) stays on the read's job row and in our log; it is not part
  // of what any screen is sent, web or phone, on any account. No field for it exists here.
  /** A finished read: how long it took, start to end (ms), and the listings worth his check, by the report's own numbers (what the reader was unsure of or could not reconcile). */
  tookMs?: number; check?: string[];
  /** A finished read: what the reader noted about the report as a whole, in its own words (a note that names no listing of the report). */
  wholeNotes?: string[];
  /** A finished read: of its stored spaces, how many carry no leasing company, no contact name and no phone. Absent when every space has all three. */
  noBroker?: { of: number; company: number; contact: number; phone: number; /** Spaces with no email (L69); absent on a count made before. */ email?: number;
    /** The numbered listings with a space missing what other spaces of the report carry, in the report's order (every one). */
    listings?: string[] } };
export type ReportBatchView = { since: number; files: FileRead[]; finished: boolean; listings: number; line: string;
  /**
   * This is what the panel last had, not where the files stand now: the look just made failed. Only ever true;
   * absent on a view read whole. The web says so in a line; a phone that does not know the field shows what it had.
   */
  notRefreshed?: true;
  /**
   * HOW LONG HIS REPORTS USUALLY TAKE, in whole minutes, from this account's own earlier reads (usualMinutes):
   * the shortest and the longest of them. Absent when the account has fewer than two. Never a figure of ours.
   */
  usual?: { low: number; high: number } };

/** How often a batch being read is looked at. */
let everyMs = 4000;
/** A file not named after this long (the turn it came with names it, upload op name) is taken as not a report, so the batch can finish. */
let namingWaitMs = 10 * 60_000;
/** A file named, with no read started for it this long after: not a report (the reader starts at naming). */
let namedGraceMs = 20_000;
/** A batch that never finishes is let go after this long, and says so. */
const GIVE_UP_MS = 3 * 60 * 60_000;
/** A finished batch stays for the panel this long. */
const KEEP_FINISHED_S = 30 * 60;

const looks = new Set<ReturnType<typeof setInterval>>();

const count = (n: number) => n.toLocaleString("en-US");
/**
 * The listings of a finished read worth his check, by the report's own numbers, from what the reader put on
 * its row: what its code was unsure of, what did not match its own count, numbers not found, and listings whose
 * sizes or rent unit look off as read (toCheck on the row). Each once, in the order found. Pure.
 */
export function toCheck(result: Record<string, unknown> | null | undefined): string[] {
  const r = (result ?? {}) as { codeUnsure?: unknown; countsDiffer?: unknown; listingsMissing?: unknown; toCheck?: unknown };
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const all = [...list(r.codeUnsure).map((u) => (u as { listing?: unknown } | null)?.listing), ...list(r.countsDiffer), ...list(r.listingsMissing), ...list(r.toCheck)]
    .map((v) => (v == null ? "" : String(v).trim())).filter(Boolean);
  return Array.from(new Set(all));
}
/**
 * WHAT HE IS TOLD OF A FINISHED READ SAYS WHAT IT MEANS (the owner's screen, 10-08: "One listing needs your check
 * ... The rentUnit came from the Asking Rent line", and the panel's "check listing all", for a note the reader had
 * written about the whole report; and not a word that no broker had been stored on 108 of 108 spaces). All of it
 * is here, in the message's own file: the reader and what it stores are not touched.
 *   - a note of the reader's that names no listing stored from the report is a note about the whole report: it is
 *     never counted or named as a listing to check, in the message or on the panel;
 *   - what is stored of each space's broker is counted from the stored rows, and a missing company, contact or
 *     phone is always said.
 * Which notes are about a listing is settled by the stored rows' own listing numbers, compared exactly; no word
 * of a note is read.
 */
const sameListing = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export function notesOf(result: Record<string, unknown> | null | undefined, storedListings: string[]): { whole: string[]; ofListings: Array<{ listing: string; why: string }>; all: Array<{ listing: string; why: string }> } {
  const raw = Array.isArray((result ?? {}).codeUnsure) ? ((result as { codeUnsure: unknown[] }).codeUnsure) : [];
  const all = raw.map((u) => ({ listing: String((u as { listing?: unknown } | null)?.listing ?? "").trim(), why: String((u as { why?: unknown } | null)?.why ?? "").trim() })).filter((u) => u.listing);
  const real = (u: { listing: string }) => storedListings.some((L) => sameListing(L, u.listing));
  return { whole: all.filter((u) => !real(u)).map((u) => u.why).filter(Boolean), ofListings: all.filter(real), all };
}
/**
 * The reader's count line without its sentence about notes that name no listing: that sentence, exactly as the
 * reader writes it for those notes, is taken out (they are said as notes about the whole report instead). When
 * some of its notes do name listings, only the entries that do not are taken out. Compared as whole strings.
 */
export function countWithoutWholeNotes(count: string, n: ReturnType<typeof notesOf>): string {
  if (!n.whole.length) return count;
  const entry = (u: { listing: string; why: string }) => `listing ${u.listing}${u.why ? ` (${u.why})` : ""}`;
  // parse-only: membership in a typed list of ids, keys or enum values
  const wholeOnes = n.all.filter((u) => !n.ofListings.includes(u));
  let out = count;
  if (!n.ofListings.length) {
    const sentence = `WORTH CHECKING: ${n.all.length === 1 ? "one listing" : `${n.all.length} listings`} not settled for certain, to check against the report: ${n.all.slice(0, 20).map(entry).join("; ")}${n.all.length > 20 ? `; and ${n.all.length - 20} more` : ""}.`;
    out = out.split(sentence).join("");
  } else {
    for (const u of wholeOnes) out = out.split(`${entry(u)}; `).join("").split(`; ${entry(u)}`).join("");
  }
  // parse-only: whitespace and character cleanup for display
  return out.replace(/[ \t]{2,}/g, " ").trim();
}
/**
 * Of the stored spaces of one report, how many carry no leasing company, no contact and no phone; null when every
 * one has all three. WHICH LISTINGS (Bug 448; the test lane, 10-09: the line said how many spaces, not which
 * listings): where some spaces carry a thing and others do not, the numbered listings without it, every one.
 * A thing no space of the report carries names no listing: it is every one. Pure.
 */
export function brokerGaps(rows: Array<Record<string, string>>): FileRead["noBroker"] | null {
  const spaces = rows.filter((r) => !r.whole);
  if (!spaces.length) return null;
  const has = (r: Record<string, string>, k: string) => !!(r[k] ?? "").trim();
  const none = (k: string) => spaces.filter((r) => !has(r, k)).length;
  const gaps = { of: spaces.length, company: none("company"), contact: none("contact"), phone: none("phone"), email: none("email") };
// rule4-ok: a presence test over four counts, each said as itself
  if (!(gaps.company || gaps.contact || gaps.phone || gaps.email)) return null;
  const partly = (["company", "contact", "phone", "email"] as const).filter((k) => gaps[k] > 0 && gaps[k] < spaces.length);
  const listings = Array.from(new Set(spaces.filter((r) => (r.listing ?? "").trim() && partly.some((k) => !has(r, k))).map((r) => r.listing.trim())));
  return { ...gaps, ...(listings.length ? { listings } : {}) };
}
/**
 * WHAT IS STORED OF THE BROKER, WHAT IS THERE FIRST (L69, the owner's live test 10-22: "of its 48 spaces, none carries a leasing company"
 * read as an error over files whose every space has a broker name, phone and email and that name no company): what every space carries,
 * then what some carry, then what none does, said as the file not naming it. Counted from the stored rows. Pure.
 */
export function brokerOnFileSaid(b: NonNullable<FileRead["noBroker"]>): string {
  const parts = [["contact", "broker name"], ["phone", "phone"], ["email", "email"], ["company", "leasing company"]] as const;
  const missing = (k: (typeof parts)[number][0]) => (k === "email" ? b.email : b[k]);
  const all = parts.filter(([k]) => missing(k) === 0).map(([, w]) => w);
  const some = parts.filter(([k]) => { const m = missing(k); return m != null && m > 0 && m < b.of; }).map(([k, w]) => `${w} on ${count(b.of - (missing(k) as number))} of ${count(b.of)}`);
  const none = parts.filter(([k]) => missing(k) === b.of).map(([, w]) => w);
  const and = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  return [all.length ? `${and(all)} on all ${count(b.of)}` : "", ...some, none.length ? `no ${and(none)} named in the file` : ""].filter(Boolean).join("; ");
}
/** The rows the reader stored for one report, under the report's own upload, read as stored. [] when there is none. A failed read is thrown (LookNotRead). */
/**
 * WHAT ONE REPORT HAS SAVED IN HIS LISTINGS SO FAR, READ FROM THE DATABASE (the owner's test, 10-19, #13: the panel said "60
 * listings, 97 spaces so far" while 5 of the report's listings were saved; it counted what the reader's code had found).
 * `spaces`: its readings stored, one row one space; `listings`: the report's own numbered listings among them, or, in a
 * report that numbers none, the listings they landed on. Never the reader's own count.
 */
async function savedNow(businessId: number, documentId: number): Promise<{ spaces: number; listings: number }> {
  const rows = await strict("stored", async () => (await import("./marketStore")).marketReadings(businessId, [documentId]));
  const { reportPlaceOf } = await import("./reportLayout");
  const numbered = new Set(rows.map((r) => reportPlaceOf(r.fields as never).listing.trim()).filter(Boolean));
  // A listing marked the same space as an older one (0083, #70) is that one: counted once.
  const marks = numbered.size ? new Map<number, number>() : await strict("stored", async () => (await import("./marketStore")).sameAsMarks(businessId));
  const listingOf = (r: (typeof rows)[number]) => (r.listingId != null ? `#${marks.get(r.listingId) ?? r.listingId}` : r.propertyKey);
  return { spaces: rows.length, listings: numbered.size || new Set(rows.map(listingOf)).size };
}

async function storedRowsOf(businessId: number, documentId: number): Promise<Array<Record<string, string>>> {
  const { reportPlaceOf } = await import("./reportLayout");
  // Its stored rows through the reading's store, as typed (G3.14b), never the file's text: each one's place in the report and its broker.
  return (await strict("stored", async () => (await import("./marketStore")).marketReadings(businessId, [documentId]))).map((r) => reportPlaceOf(r.fields));
}

const sleep = (ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); t.unref?.(); });

/**
 * A LOOK THAT COULD NOT BE MADE IS NOT A LOOK THAT FOUND NOTHING (the nightly run of 10-10: one read under the look
 * failed, the look came back with no files, and the watcher took that as "all read": the finishing message went into
 * the conversation with no report in it while the reports were still being read, and the panel's route answered
 * "none to show"). A read the look rests on that fails is thrown as this. The watcher looks again at its next turn;
 * the panel is given what it last had, said as not refreshed.
 */
export class LookNotRead extends Error {
  constructor(what: string, cause?: unknown) {
    super(`${what} could not be read just now`);
    this.name = "LookNotRead";
    (this as { cause?: unknown }).cause = cause;
  }
}
const notRead = (what: string) => (e: unknown): never => { throw new LookNotRead(what, e); };
/** The reads a look rests on, by the words each failure is said in. */
export const LOOK_READS = { files: "The files sent", rows: "Where each report's read stands", stored: "What a finished report's read stored", batch: "Which files were sent last", live: "Which reports are being read now" } as const;
/** For tests: one of the look's reads fails as the database would, until set back to null. */
let failing: keyof typeof LOOK_READS | null = null;
/** One read of the look: its failure, or a test's switch, is thrown as LookNotRead and never softened. */
async function strict<T>(which: keyof typeof LOOK_READS, run: () => PromiseLike<T>): Promise<T> {
  if (failing === which) throw new LookNotRead(LOOK_READS[which], new Error("switched off by a test"));
  return Promise.resolve(run()).catch(notRead(LOOK_READS[which]));
}

type ReadRow = { status: string; result: Record<string, unknown> | null; error: string | null; tookMs?: number; endedAt?: number };

/** The newest read row of each report, by the key the reader's job carries (jobs.ts jobKey), not one superseded by a later ask. */
async function lastRows(businessId: number, ids: number[]): Promise<Map<number, ReadRow>> {
  const out = new Map<number, ReadRow>();
  const db = await getDb();
  if (!db || !ids.length) return out;
  const { jobKey } = await import("../../jobs");
  const { READ_REPORT_JOB } = await import("./marketReportReader");
  const byKey = new Map(ids.map((d) => [jobKey({ name: READ_REPORT_JOB, args: { documentId: d } }), d] as const));
  const rows = await strict("rows", () => db.select({ status: jobs.status, result: jobs.result, error: jobs.error, createdAt: jobs.createdAt, finishedAt: jobs.finishedAt }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), inList(sql<string>`${jobs.result}->>'key'`, Array.from(byKey.keys())), sql`not (coalesce(${jobs.result}, '{}'::jsonb) ? 'askedAgain')`))
    .orderBy(desc(jobs.id)));
  for (const row of rows) {
    const d = byKey.get(String((row.result as { key?: unknown } | null)?.key ?? ""));
    const took = row.finishedAt && row.createdAt ? new Date(row.finishedAt as never).getTime() - new Date(row.createdAt as never).getTime() : NaN;
    const ended = row.finishedAt ? new Date(row.finishedAt as never).getTime() : NaN;
    if (d !== undefined && !out.has(d)) out.set(d, { status: String(row.status), result: (row.result ?? null) as Record<string, unknown> | null, error: row.error ?? null, ...(Number.isFinite(took) && took > 0 ? { tookMs: took } : {}), ...(Number.isFinite(ended) ? { endedAt: ended } : {}) });
  }
  return out;
}

const asCount = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
};

/**
 * Where each report of these uploads stands, from what the reader stores. `unnamed`: files Claude has
 * not named yet. `named`: files named with no read of them so far (not a report, once that holds a
 * moment). A read it rests on that fails is thrown as LookNotRead, never answered as no files: the files
 * themselves, each report's newest read row, a spreadsheet's own row of work, what a finished read stored.
 * (The reads in progress, from the reader's own file, are read as strictly as the rest, G8.)
 */
export async function readsOfFiles(businessId: number, ids: number[]): Promise<{ files: FileRead[]; unnamed: number[]; named: number[] }> {
  const db = await getDb();
  if (!db || !ids.length) return { files: [], unnamed: [], named: [] };
  // The upload's own time, and its age on the database's clock (now() less it, in one clock: the panel's time since the upload).
  const { UPLOAD_AGES } = await import("../../entities/horizontal/upload");
  const docs = await strict("files", () => UPLOAD_AGES.rows(businessId, [inList(businessDocuments.id, ids)]));
  const reader = await import("./marketReportReader");
  // Not softened (G8): the reads in progress failing is said as such, never as nothing being read.
  const live = await strict("live", () => reader.heldFromChat(businessId, ids));
  const rows = await lastRows(businessId, ids);
  // Held for review now, by each upload's newest run that saved (uploadV2/runs.ts): released, it is said as any read that saved.
  const held = await strict("stored", async () => (await import("./uploadV2/runs")).heldForReview(businessId, ids));
  const files: FileRead[] = [];
  const unnamed: number[] = [];
  const named: number[] = [];
  const nowMs = Date.now();
  for (const id of ids) {
    const doc = docs.find((d) => d.id === id);
    if (!doc) continue;
    // Every clock from the upload: its age read on the database's clock; an end, against the upload's own stored time.
    const uploadedAt = Number.isFinite(Number(doc.ageS)) ? nowMs - Math.round(Number(doc.ageS) * 1000) : undefined;
    const createdMs = doc.createdAt ? new Date(doc.createdAt as never).getTime() : NaN;
    const fromUpload = (endedAt?: number) => (endedAt != null && Number.isFinite(createdMs) && endedAt > createdMs ? { fromUploadMs: endedAt - createdMs } : {});
    const at = uploadedAt != null ? { uploadedAt } : {};
    const now = live.find((r) => r.documentId === id);
    if (now) {
      // Its stage from the read's own row: nothing stored yet is the pages being read; stored so far, or typed, the listings being saved.
      // What is SAVED, from the database (savedNow), never what the reader's code has found: a read again over rows that
      // stand has saved nothing of its own yet (its earlier rows are the last read's).
      const kept = now.earlier ? { spaces: 0, listings: 0 } : await savedNow(businessId, id);
// rule4-ok: a progress stage from counts kept so far, not a record's value
      const stage: FileStage = now.waiting ? "waiting" : (kept.spaces > 0 || (now.spaces ?? 0) > 0) ? "saving the listings" : "reading the pages";
      files.push({ documentId: id, fileName: doc.fileName, ...at, stage, state: now.waiting ? "waiting" : "reading", saved: kept.spaces, ...(now.total ? { total: now.total } : {}),
        ...(now.pages ? { pages: now.pages } : {}), ...(kept.listings ? { listings: kept.listings } : {}), ...(now.since ? { since: now.since, limitMs: reader.fixedReadMs() } : {}) });
      continue;
    }
    const row = rows.get(id);
    if (!row) {
      (doc.kind ? named : unnamed).push(id);
      continue;
    }
    const state = reader.readStateOf(row);
    const total = asCount(row.result?.total);
    // A finished read's SPACES (the owner's test, 10-20: "64 listings, 64 spaces" for 108 spaces): the spaces its read stored
    // (marketReportReader.ts result.spaces); a read finished before its result carried them kept its count in result.listings.
    const saved = asCount(row.result?.spaces) ?? asCount(row.result?.listings) ?? 0;
    // Still running: what is saved, from the database (savedNow), as above.
    if (state === "running") {
      const kept = await savedNow(businessId, id);
      files.push({ documentId: id, fileName: doc.fileName, ...at, stage: kept.spaces ? "saving the listings" : "reading the pages", state: "reading", saved: kept.spaces, ...(kept.listings ? { listings: kept.listings } : {}), ...(total ? { total } : {}) });
    }
    // A read that ended short wrote no count of its own: what it saved is counted from his listings (10-07:
    // "0 listings saved" was said over an error that said two were).
    // A READ CUT SHORT IS NEVER "DONE" (the owner's panel, 10-21): a row that ended without its finish (readStateOf "cut") is
    // said as not read, as a failed one is. What it kept is counted from his listings; an earlier read put back is said so.
    else if (row.status === "failed" || state === "cut") files.push({ documentId: id, fileName: doc.fileName, ...at, ...fromUpload(row.endedAt), stage: "not read", state: "failed", saved: await reader.listingsSavedFrom(businessId, id), ...(total ? { total } : {}), why: (row.error ?? "").trim().slice(0, 600) || "no message came with it",
      ...(row.result?.earlierPutBack === true && asCount(row.result?.keptEarlier) ? { earlierKept: asCount(row.result?.keptEarlier) } : {}) });
    else if (held.has(id))
      files.push({ documentId: id, fileName: doc.fileName, ...at, ...fromUpload(row.endedAt), stage: "done", state: "done", saved: 0, review: true, ...(row.tookMs ? { tookMs: row.tookMs } : {}) });
    else {
      // What he is told says what it means (notesOf): from the rows stored for this report, as stored.
      const stored = await storedRowsOf(businessId, id);
      const listingsStored = Array.from(new Set(stored.map((r) => (r.listing ?? "").trim()).filter(Boolean)));
      const notes = notesOf(row.result, listingsStored);
      const gaps = brokerGaps(stored);
      const check = toCheck(row.result).filter((L) => !stored.length || !notes.all.some((u) => sameListing(u.listing, L)) || notes.ofListings.some((u) => sameListing(u.listing, L)));
      files.push({ documentId: id, fileName: doc.fileName, ...at, ...fromUpload(row.endedAt), stage: "done", state: "done", saved, ...(total ? { total } : {}), ...(asCount(row.result?.pages) ? { pages: asCount(row.result?.pages) } : {}), ...(typeof row.result?.countSaid === "string" && countWithoutWholeNotes(row.result.countSaid, stored.length ? notes : { whole: [], ofListings: [], all: [] }) ? { count: countWithoutWholeNotes(row.result.countSaid, stored.length ? notes : { whole: [], ofListings: [], all: [] }) } : {}), ...((asCount(row.result?.listingsSaved) ?? asCount(row.result?.listings)) ? { listings: asCount(row.result?.listingsSaved) ?? asCount(row.result?.listings) } : {}), ...(row.result?.noListings === true ? { none: true } : {}), ...(row.tookMs ? { tookMs: row.tookMs } : {}), ...(check.length ? { check } : {}), ...(stored.length && notes.whole.length ? { wholeNotes: notes.whole.slice(0, 5) } : {}), ...(gaps ? { noBroker: gaps } : {}) });
    }
  }
  return { files, unnamed, named };
}

/** "1 space", "102 spaces". */
const spacesWord = (k: number) => `${count(k)} ${k === 1 ? "space" : "spaces"}`;

/** The line at the top of the panel: the report being read, how far, and how many wait; or what was read. Pure. */
export function batchLine(all: FileRead[], finished: boolean): string {
  const files = all;
  if (!files.length) return "";
  // Reports that are all in, or have all failed, say what is in while the batch is still open (its one message
  // being written): "Reading" with nothing after it stood in front of a spreadsheet's words, and then for half a
  // minute over a batch whose only report had already failed (the test lane, 10-09, twice). A report that failed
  // is said as not read at once.
  const reportsOpen = files.some((f) => f.state === "reading" || f.state === "waiting");
  const reports = reportsLine(files, finished || !reportsOpen);
  return reports;
}


function reportsLine(files: FileRead[], finished: boolean): string {
  const listings = files.reduce((n, f) => n + f.saved, 0);
  if (finished) {
    // THE COUNT BELONGS TO THE REPORTS THAT WERE READ (the owner's screen, 10-10: "108 spaces from 2 reports; 1 was
    // not read to the end" said the spaces came from two reports when they came from one). A report that was not
    // read is said beside them, never counted among them; what a read that stopped short did keep is said as that.
    // A report saved for review (L102b) is said as that, never counted: its rows are in no answer until it is reviewed.
    const held = files.filter((f) => f.review);
    const read = files.filter((f) => f.state !== "failed" && !f.review);
    const notRead = files.filter((f) => f.state === "failed");
    if (!read.length && !notRead.length) return REVIEW_LINE;
    const kept = notRead.reduce((n, f) => n + f.saved, 0);
    const reports = (k: number) => (k === 1 ? "1 report" : `${count(k)} reports`);
    const beside = [notRead.length
      ? kept ? `${reports(notRead.length)} ${notRead.length === 1 ? "was" : "were"} not read to the end (${spacesWord(kept)} kept)` : `${reports(notRead.length)} could not be read`
      : "", held.length ? `${reports(held.length)} saved for review` : ""].filter(Boolean).join("; ");
    if (!read.length) return beside[0].toUpperCase() + beside.slice(1);
    // A SPACE is one available space (one row); a LISTING is one numbered entry of a report (the owner, 10-07:
    // the panel said "329 listings" for 296 spaces in 169 listings). Listings are said when every report numbers them.
    const numbered = read.every((f) => f.state !== "done" || f.listings || f.none) && read.some((f) => f.listings);
    const inListings = numbered ? ` in ${count(read.reduce((k, f) => k + (f.listings ?? 0), 0))} listings` : "";
    // ONE LINE A PERSON READS (the owner, 10-07 night: "296 spaces in 169 listings from 3 reports").
    const said = `${spacesWord(read.reduce((n, f) => n + f.saved, 0))}${inListings} from ${reports(read.length)}`;
    return beside ? `${said}; ${beside}` : said;
  }
  const now = files.find((f) => f.state === "reading");
  const waiting = files.filter((f) => f.state === "waiting").length;
  // Reads may run side by side: the others being read are said beside the first.
  const alsoReading = files.filter((f) => f.state === "reading").length - 1;
  const more = `${alsoReading > 0 ? ` · ${count(alsoReading)} more reading` : ""}${waiting ? ` · ${count(waiting)} more waiting` : ""}`;
  if (!now) return waiting ? `${count(waiting)} waiting to be read` : "Reading";
  // Nothing saved yet is not "0 spaces": a read by code saves at its end. What is saved is the database's count (savedNow).
  return `Reading ${now.fileName}${now.saved ? `: ${now.listings ? `${count(now.listings)} ${now.listings === 1 ? "listing" : "listings"}` : spacesWord(now.saved)} saved` : ""}${more}`;
}

/**
 * THE FINISHED BATCH'S ONE MESSAGE, WRITTEN BY CODE FROM THE STORED COUNTS (the desk's F7/01, 10-22: a model writing it from the
 * facts said "Leasing contact information was not in the report" while all 551 spaces had a contact stored, and "all property
 * details came through", which nothing counted). A status says only what the job holds, typed: each report's listings and
 * spaces as stored (savedNow), whether it was read to its end and its error as given, the broker details its stored spaces
 * lack (counted from the stored rows), the reader's notes on the whole report and the listings worth his check, by the
 * report's own numbers. Anything else he asked about the files is a question for the chat. Pure.
 */
export function batchMessage(all: FileRead[], stillOpen: FileRead[] = [], /** Read again on his ask. */ again = false): string {
  // SAVED FOR REVIEW (L102b): such a report is said by its one line (REVIEW_LINE), never in the counts or the table; a batch of only
  // such reports is that line alone.
  const held = all.filter((f) => f.review);
  const files = all.filter((f) => !f.review);
  if (!files.length) return REVIEW_LINE;
  const spaces = files.reduce((n, f) => n + f.saved, 0);
  const listings = files.reduce((k, f) => k + (f.listings ?? 0), 0);
  // Listings are said in the total only when every report numbers them (as the panel's line, reportsLine).
  const numbered = files.every((f) => f.listings || f.none) && files.some((f) => f.listings);
  const short = files.filter((f) => f.state === "failed").length;
  const one = files.length === 1;
  const which = one ? (again ? "The report you asked me to read again" : "Your report") : (again ? `The ${count(files.length)} reports you asked me to read again` : `Your ${count(files.length)} reports`);
  const where = `${numbered ? `${count(listings)} ${listings === 1 ? "listing" : "listings"} with ` : ""}${spacesWord(spaces)} ${spaces === 1 ? "is" : "are"} in your listings now`;
  const lead = short
    ? `${which} ${one ? "was not read to its end" : `were not all read to the end (${count(short)} stopped before ${short === 1 ? "its" : "their"} end)`}. ${cap(where)}.`
    : stillOpen.length
      ? `${which} ${one ? "has not finished being read" : "have not all finished being read"} after three hours. ${cap(where)} so far.`
      : `${which} ${one ? "is" : "are"} read. ${cap(where)}.`;
  const table = [
    "| Report | Listings | Spaces |",
    "|---|---|---|",
    ...files.map((f) => `| ${f.fileName.replace(/\|/g, "/")} | ${f.listings ? count(f.listings) : ""} | ${count(f.saved)} |`), // parse-only: a table cell's own divider
  ];
  const notes = files.flatMap((f) => {
    const name = one ? "" : `${f.fileName}: `;
    if (f.state === "failed") return [`${name}the read stopped before its end, so ${spacesWord(f.saved)} from it ${f.saved === 1 ? "is" : "are"} kept.${f.why ? ` The reason given: ${f.why}` : ""}`];
    if (f.state !== "done") return [`${name}still being read; ${spacesWord(f.saved)} from it so far.`];
    if (f.none) return [`${name}no listing is in it, so nothing was saved from it.`];
    return [
      ...(f.noBroker ? [`${name}the broker on its ${spacesWord(f.noBroker.of)}: ${brokerOnFileSaid(f.noBroker)}.${f.noBroker.listings?.length ? ` ${f.noBroker.listings.length === 1 ? "Listing" : "Listings"} missing a part the others have: ${f.noBroker.listings.join(", ")}.` : ""}`] : []),
      ...(f.wholeNotes?.length ? [`${name}about the whole report: ${f.wholeNotes.join(" ")}`] : []),
      ...(f.check?.length ? [`${name}worth your check: ${f.check.length === 1 ? "listing" : "listings"} ${f.check.join(", ")}.`] : []),
    ];
  }).concat(held.map((f) => `${f.fileName}: ${REVIEW_LINE}`)).map((x) => `- ${cap(x)}`);
  return [lead, "", ...table, ...(notes.length ? ["", ...notes] : [])].join("\n");
}
const cap = (x: string) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);

/** The batch's files, from its row (while it runs, from how it is started again; after, from its result). */
function idsOfRow(result: Record<string, unknown> | null): number[] {
  const r = (result ?? {}) as { documentIds?: unknown; resume?: { args?: { documentIds?: unknown } } };
  const raw = Array.isArray(r.documentIds) ? r.documentIds : Array.isArray(r.resume?.args?.documentIds) ? (r.resume?.args?.documentIds as unknown[]) : [];
  return raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

/**
 * The watch, as a job: looks at the reads until every report of the batch has finished, then
 * posts the one message in Claude's words into the conversation it was sent in.
 */
/**
 * Whether files of the batch may still turn out to be reports: one Claude has not named yet (until
 * the naming wait), or one just named whose read has not started yet (a moment's grace).
 */
function stillNaming(seen: { unnamed: number[]; named: number[] }, started: number, namedSince: Map<number, number>, now = Date.now()): boolean {
  seen.named.forEach((id) => { if (!namedSince.has(id)) namedSince.set(id, now); });
  return (seen.unnamed.length > 0 && now - started < namingWaitMs) || seen.named.some((id) => now - (namedSince.get(id) ?? now) < namedGraceMs);
}

/**
 * Of these uploads, those whose newest read or import row had ended (done or failed) before `at`, by the row's own
 * finish time. One with no row, or still running, is not among them.
 */
export async function endedBefore(businessId: number, ids: number[], at: number): Promise<number[]> {
  const db = await getDb();
  if (!db || !ids.length) return [];
  const { jobKey } = await import("../../jobs");
  const { READ_REPORT_JOB } = await import("./marketReportReader");
  const byKey = new Map(ids.map((d) => [jobKey({ name: READ_REPORT_JOB, args: { documentId: d } }), d] as const));
  const rows = await db.select({ status: jobs.status, result: jobs.result, finishedAt: jobs.finishedAt }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), inList(sql<string>`${jobs.result}->>'key'`, Array.from(byKey.keys())), sql`not (coalesce(${jobs.result}, '{}'::jsonb) ? 'askedAgain')`))
    .orderBy(desc(jobs.id));
  const newest = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    const d = byKey.get(String((row.result as { key?: unknown } | null)?.key ?? ""));
    if (d !== undefined && !newest.has(d)) newest.set(d, row);
  }
  return ids.filter((d) => {
    const row = newest.get(d);
    const ended = row?.finishedAt ? new Date(row.finishedAt as never).getTime() : NaN;
    return !!row && (row.status === "done" || row.status === "failed") && Number.isFinite(ended) && ended < at;
  });
}

async function watchBatch(businessId: number, ids: number[], job: JobHandle, said?: string, again = false, /** Files of the batch already finished before the message (sent again): watched, never told again. */ toldBefore: number[] = []): Promise<JobOutcome> {
  // parse-only: membership in a typed list of ids, keys or enum values
  const ours = (files: FileRead[]) => files.filter((f) => !toldBefore.includes(f.documentId));
  const started = Date.now();
  const namedSince = new Map<number, number>();
  for (;;) {
    // NOTHING IS DECIDED FROM A LOOK THAT FAILED: the batch stays open and is looked at again at the next turn. It
    // ends, and the finishing message is written, only from a look that was read whole.
    let seen: Awaited<ReturnType<typeof readsOfFiles>>;
    try {
      seen = await readsOfFiles(businessId, ids);
    } catch (e) {
      if (!(e instanceof LookNotRead)) throw e;
      console.error(`[report batch] biz=${businessId} job=${job.id} a look failed, looking again: ${e.message}:`, (e.cause as Error | undefined)?.message ?? e.cause);
      await sleep(everyMs);
      continue;
    }
    const now = Date.now();
    const naming = stillNaming(seen, started, namedSince, now);
    const open = seen.files.filter((f) => f.state === "waiting" || f.state === "reading");
    if (!open.length && !naming) return tell(businessId, job, ours(seen.files), [], said, again);
    if (now - started > GIVE_UP_MS) return tell(businessId, job, ours(seen.files), open, said, again);
    await sleep(everyMs);
  }
}

async function tell(businessId: number, job: JobHandle, files: FileRead[], open: FileRead[], said?: string, again = false): Promise<JobOutcome> {
  const listings = files.reduce((n, f) => n + f.saved, 0);
  // Marked as this batch's on the job row after it ends (how it is started again is taken off then).
  const result = { batch: REPORT_BATCH_JOB, documentIds: files.map((f) => f.documentId), reports: files.length, listings };
  // THE MESSAGE IS CODE'S, FROM THE STORED COUNTS (batchMessage; the desk's F7/01, 10-22): a status states only typed facts.
  void said;
  const text = batchMessage(files, open, again);
  await insertChatMessage({ businessId, role: "assistant", content: text, metadata: { reportReads: result } } as never);
  await insertFeedItem({
    businessId, feedType: "assistant_message", agentType: "system",
    content: text, metadata: { kind: "crew_answer", reportReads: result },
  } as never).catch((e) => console.error("[report batch] could not post the finish:", (e as Error)?.message));
  console.log(`[report batch] biz=${businessId} job=${job.id} ${files.length} file(s), ${listings} rows; told once in thread ${currentThread()}`);
  // parse-only: markdown marks stripped for display
  return { message: text.split("\n")[0].replace(/\*\*/g, "").slice(0, 240), result: { ...result, deliveredToChat: true }, notify: true };
}

/**
 * Files sent with a message: look at them from the turn's start, in the turn's conversation, and
 * once one of them is being read, keep the watch as a job. Never throws, never waits.
 */
export function watchSentFiles(businessId: number, ids: number[], /** What he wrote with the files, for the message that says they are read. */ said?: string, opts: { /** A report already read, read again on his ask. */ again?: boolean } = {}): void {
  if (!businessId || !ids.length) return;
  const thread = currentThread();
  const since = Date.now();
  const namedSince = new Map<number, number>();
  let busy = false;
  let over = false;
  /** Files whose read or import had ended before this message (sent again), from the first look. */
  let toldBefore: number[] | null = null;
  const timer: ReturnType<typeof setInterval> = setInterval(() => { void tick(); }, everyMs);
  timer.unref?.();
  looks.add(timer);
  const done = () => { over = true; clearInterval(timer); looks.delete(timer); };
  // OUTSIDE THE TRANSACTION THAT STARTED IT (the owner's re-read of SouthPR, 10-20, #24): a report read again is started from
  // change_record, inside its change's one transaction, and every look of this watch inherited that transaction, finished by then,
  // so its first look never came back and the Reports panel was never given the read. Each look reads the database on its own.
  const tick = (): Promise<void> => outsideTransaction(look);
  async function look(): Promise<void> {
    if (busy || over) return;
    busy = true;
    try {
      const seen = await readsOfFiles(businessId, ids);
      // A FILE SENT AGAIN WAS TOLD WHEN IT FINISHED (the tester's retest, 10-12, T9, #385: one spreadsheet sent again,
      // and "37 listings are now in your listings" posted a second time, 15 seconds after the first, with nothing
      // added). A file whose read or import ENDED BEFORE THIS MESSAGE, by the time on its own row, is left out of what
      // is watched for and said; with only such files, nothing is watched or said. One that ends during the turn is
      // this message's and is told. A report asked to be read again is told whole.
      if (toldBefore === null) {
        toldBefore = opts.again ? [] : await endedBefore(businessId, ids, since);
        // parse-only: membership in a typed list of ids, keys or enum values
        if (toldBefore.length && ids.every((id) => toldBefore!.includes(id))) { done(); return; }
      }
      const before = toldBefore;
      // parse-only: membership in a typed list of ids, keys or enum values
      const fresh = seen.files.filter((f) => !before.includes(f.documentId));
      if (fresh.length) {
        done();
        const { runInBackground } = await import("../../jobs");
        const n = fresh.length;
        const kind = n === 1 ? "report" : `${n} reports`;
        await withThread(thread, () => runInBackground(businessId, "document", `Keeping track of the ${kind} you sent`,
          (job) => watchBatch(businessId, ids, job, said, !!opts.again, before), { name: REPORT_BATCH_JOB, args: { documentIds: ids, ...(said?.trim() ? { said: said.trim().slice(0, 600) } : {}), ...(opts.again ? { again: true } : {}), ...(before.length ? { toldBefore: before } : {}) } }, { waiting: true, thread, keyedByChat: true }));
        return;
      }
      // Nothing of it is a report, or nothing named in time: nothing to show, nothing to tell.
      if (!stillNaming(seen, since, namedSince)) done();
    } catch (e) {
      console.error("[report batch] could not look at the reads:", (e as Error)?.message);
    } finally {
      busy = false;
    }
  }
  void tick();
}

/** What each account's panel was last given by this process, read whole. Kept only to answer a look that fails. */
const lastView = new Map<number, ReportBatchView>();

/**
 * The account's newest batch as the panel and the phone show it; null when there is none to show.
 *
 * WHEN THE LOOK FAILS IT IS NEVER "NONE TO SHOW" (the desk, 10-10): the panel keeps the last state it had and says
 * it could not be refreshed. This process answers with the view it last gave, marked `notRefreshed`; with none to
 * give (it has not answered for this account yet) the failure is thrown, and each screen keeps what it has itself.
 */
export async function reportBatchView(businessId: number): Promise<ReportBatchView | null> {
  try {
    const view = await batchViewNow(businessId);
    if (view) lastView.set(businessId, view); else lastView.delete(businessId);
    return view;
  } catch (e) {
    if (!(e instanceof LookNotRead)) throw e;
    console.error(`[report batch] biz=${businessId} the panel's look failed: ${e.message}:`, (e.cause as Error | undefined)?.message ?? e.cause);
    const had = lastView.get(businessId);
    if (!had) throw e;
    return { ...had, notRefreshed: true };
  }
}

async function batchViewNow(businessId: number): Promise<ReportBatchView | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await strict("batch", () => db.select({ id: jobs.id, status: jobs.status, result: jobs.result }).from(jobs)
    .where(and(eq(jobs.businessId, businessId),
      sql`(${jobs.result}->'resume'->>'name' = ${REPORT_BATCH_JOB} or ${jobs.result}->>'batch' = ${REPORT_BATCH_JOB})`,
      sql`(${jobs.status} = 'running' or ${jobs.finishedAt} > now() - make_interval(secs => ${KEEP_FINISHED_S}))`))
    .orderBy(desc(jobs.id)).limit(1));
  if (!row) return null;
  const ids = idsOfRow((row.result ?? null) as Record<string, unknown> | null);
  const { files } = await readsOfFiles(businessId, ids);
  if (!files.length) return null;
  const finished = row.status !== "running";
  const usual = finished ? null : (await usualMinutes(businessId).catch((e) => optionalRead("how long reads usually take", e))) ?? null;
  return { since: row.id, files, finished, listings: files.reduce((n, f) => n + f.saved, 0), line: batchLine(files, finished), ...(usual ? { usual } : {}) };
}

/**
 * THIS CHAT'S FILES, EVERY ONE, AS STORED (the owner's top priority, 10-21: "the right panel must accurately show what is
 * happening"; it lied, emptied, and showed another chat's files). Every batch of files sent in this conversation (the job
 * rows that carry its id, kept on the row after it ends: jobs.ts finishOwn), newest batch first, each file once, with where
 * its read stands from the reader's own rows and what is saved from his listings (readsOfFiles). No time cut: a chat's
 * files stay on its panel. `finished`: no file is being read or waiting, and no batch of this chat is still open.
 * The same look as the account's panel: a failure is thrown as LookNotRead, never answered as none.
 */
export async function chatReadsView(businessId: number, thread: number): Promise<ReportBatchView | null> {
  const db = await getDb();
  if (!db) return null;
  const batches = await strict("batch", () => db.select({ id: jobs.id, status: jobs.status, result: jobs.result }).from(jobs)
    .where(and(eq(jobs.businessId, businessId),
      sql`(${jobs.result}->'resume'->>'name' = ${REPORT_BATCH_JOB} or ${jobs.result}->>'batch' = ${REPORT_BATCH_JOB})`,
      eq(jobs.threadId, thread)))
    .orderBy(desc(jobs.id)));
  if (!batches.length) return null;
  const ids: number[] = [];
  // parse-only: each upload id once, in a list of ids
  for (const b of batches) for (const d of idsOfRow((b.result ?? null) as Record<string, unknown> | null)) if (!ids.includes(d)) ids.push(d);
  const { files } = await readsOfFiles(businessId, ids);
  if (!files.length) return null;
  // A finished read's counts, read back from his listings (the owner, 10-21: "Saved: N listings, M spaces" from the listings rows).
  for (const f of files) {
    if (f.state !== "done" || f.none || f.review) continue;
    const kept = await savedNow(businessId, f.documentId);
    f.saved = kept.spaces;
    f.listings = kept.listings || undefined;
  }
  const open = files.some((f) => f.state === "reading" || f.state === "waiting") || batches.some((b) => b.status === "running");
  const finished = !open;
  const usual = finished ? null : (await usualMinutes(businessId).catch((e) => optionalRead("how long reads usually take", e))) ?? null;
  return { since: batches[0].id, files, finished, listings: files.reduce((n, f) => n + f.saved, 0), line: batchLine(files, finished), ...(usual ? { usual } : {}) };
}

/**
 * HOW LONG A REPORT'S READ HAS TAKEN ON THIS ACCOUNT (the owner, 10-09: show how much time is left, honestly). From
 * the account's own finished reads, each from when it began to when it ended: the shortest and the longest of the
 * last ten, in whole minutes. Null with fewer than two: one read is not "usually", and no figure is made up.
 * It is said as "usually N to M minutes", never as what is left.
 */
export async function usualMinutes(businessId: number): Promise<{ low: number; high: number } | null> {
  const db = await getDb();
  if (!db) return null;
  // From the row's making, when he sent the file, to its end: the wait he has (#78), its queue too.
  const rows = await db.select({ createdAt: jobs.createdAt, finishedAt: jobs.finishedAt }).from(jobs)
    .where(and(eq(jobs.businessId, businessId), eq(jobs.status, "done" as never), sql`${jobs.result} ? 'listingsSaved'`, sql`${jobs.finishedAt} is not null`))
    .orderBy(desc(jobs.id)).limit(10);
  const mins = rows.map((r) => (new Date(r.finishedAt as never).getTime() - new Date(r.createdAt as never).getTime()) / 60_000)
    .filter((m) => Number.isFinite(m) && m > 0).map((m) => Math.max(1, Math.round(m)));
  return mins.length >= 2 ? { low: Math.min(...mins), high: Math.max(...mins) } : null;
}

// A watch cut by a restart is started again (jobs.ts), registered as this file loads.
void import("../../jobs").then(({ startAgainWith }) => startAgainWith(REPORT_BATCH_JOB, async (biz, a, job) =>
  watchBatch(biz, idsOfRow({ documentIds: a.documentIds }), job, undefined, a.again === true, idsOfRow({ documentIds: a.toldBefore })))).catch((e) => backgroundWriteFailed("registering the report watch to start again after a restart", e));
