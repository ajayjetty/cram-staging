/**
 * THE REPORTS BEING READ, IN THE RIGHT-HAND PANEL (the owner, 10-06: after the answer, his six
 * reports went on being read with nothing on screen to say how far, or that they had finished).
 *
 * The server keeps where each report he sent with his last message stands (deliverables.reportReads,
 * server/verticals/realestate/reportBatch.ts). This turns that into the panel: one row per file with
 * its state, and the line at the top ("Reading X: 120 of 1,218 listings · 4 more waiting", then
 * "All read: 1,830 listings"). Code-written status, from stored facts. Pure.
 */
import type { PanelContent } from "./Panel";
import { clockSaid } from "./workspaceLines";
import { REVIEW_LINE } from "@shared/uploadReview";

export const READS_PANEL = "report-reads";

export type ReadsView = {
  since: number; finished: boolean; listings: number; line: string;
  /** This is what the panel last had: where the files stand could not be read just now (the server's field, or a request of ours that failed). */
  notRefreshed?: true;
  /** With notRefreshed: when the panel last had where the files stand (ms). Every clock stops there. */
  frozenAt?: number;
  /** How long his reports usually take on this account, in whole minutes (the shortest and longest of its earlier reads); absent when not known. */
  usual?: { low: number; high: number };
  /** `saved` is the file's SPACES (one row, one available space); `listings` its numbered listings with rows; `pages` its pages, all read; `count` the reader's count line. */
  files: Array<{ documentId: number; fileName: string; state: "waiting" | "reading" | "done" | "failed";
    /** Its stage by name, from the read's own row (server reportBatch.ts FileStage); absent from an older server. */
    stage?: "waiting" | "reading the pages" | "saving the listings" | "done" | "not read";
    /** When he uploaded it (ms): every clock counts from here. Done: from the upload to its end (ms). */
    uploadedAt?: number; fromUploadMs?: number; saved: number; total?: number; why?: string; pages?: number; listings?: number; count?: string; since?: number; /** How long its read may run (ms), from the server's own limit. */ limitMs?: number; none?: boolean; tookMs?: number; check?: string[];
    /** Not read: an earlier read's spaces put back and standing (the server's typed keptEarlier). */
    earlierKept?: number;
    /** Saved for review (the server's typed review, L102b): said by REVIEW_LINE alone, never a count. */
    review?: true }>;
};

const n = (v: number) => v.toLocaleString("en-US");
/** A space is one available space, one row; a listing is one numbered entry of a report. */
const spaces = (k: number) => `${n(k)} ${k === 1 ? "space" : "spaces"}`;


/**
 * THE STAGE, THE PROGRESS AND THE TIME SINCE THE UPLOAD, ON ONE LINE (the owner, 10-19; issues 20 to 22 of 10-18: the clock
 * counted from the read's start, "took 5:20" was really 7:17, and a large report showed only "your listings will show up").
 * The stage by name ("Reading the pages", "Saving the listings"), the pages ("32 pages", then "all 32 pages read"), the
 * listings and spaces saved so far, and the time since he uploaded it, all from the job rows' own times. No promise word. Pure.
 */
export function progressSaid(f: ReadsView["files"][number], now: number): string {
  const pages = f.pages ? (f.stage === "reading the pages" ? `${n(f.pages)} ${f.pages === 1 ? "page" : "pages"}` : `all ${n(f.pages)} ${f.pages === 1 ? "page" : "pages"} read`) : "";
  // WHAT IS SAVED, NEVER WHAT WAS FOUND (the owner's test, 10-19, #13): `saved` and `listings` are the database's own count of
  // what is in his listings from this file (server reportBatch.ts savedNow). Nothing saved yet is said as nothing, never as 0.
  const so = !f.saved ? ""
    : f.listings ? `${n(f.listings)} ${f.listings === 1 ? "listing" : "listings"} saved, ${spaces(f.saved)}`
        : `${spaces(f.saved)} saved`;
  // THE STAGE FROM THE FIRST SECOND (the owner's test, 10-19, #6: only a clock showed for the first minutes): a row with no
  // stage of its own says where its state puts it, never nothing.
  const waiting = f.stage === "waiting" || (!f.stage && f.state === "waiting");
  const stage = waiting ? "Waiting its turn"
    : f.stage === "saving the listings" ? "Saving the listings" : "Reading the pages";
  // ONE CLOCK, FROM THE UPLOAD (the owner, 10-22: "read 0:31 of 12:00 · 1:10 since upload" showed three times for one
  // read). The read's own time against its limit is how the read works, not what he needs, and is not on screen.
  const clock = f.uploadedAt ? `${clockSaid(now - f.uploadedAt)} since upload` : "";
  return [stage, waiting ? "" : pages, so, clock].filter(Boolean).join(" · ");
}
/** "Saved: 64 listings, 108 spaces": read back from his listings rows (the server's count of what is stored from this file). Pure. */
export function savedSaid(f: ReadsView["files"][number]): string {
  return `Saved: ${f.listings ? `${n(f.listings)} ${f.listings === 1 ? "listing" : "listings"}, ` : ""}${spaces(f.saved)}`;
}
/**
 * WHY IT IS NOT SAVED, IN PLAIN WORDS, AND WHAT WAS KEPT (the owner, 10-21): from typed facts only (the read ended before its
 * end; what of it is in his listings; an earlier read put back), never the stored reason, which can speak of how a read works
 * (the owner, 10-09). Pure.
 */
export function notSavedSaid(f: ReadsView["files"][number]): string {
  const kept = f.earlierKept ? `the ${spaces(f.earlierKept)} from its earlier read are kept as they were`
    : f.saved ? `${spaces(f.saved)} from it are kept` : "nothing from it was stored";
  return `Not saved: the read stopped before the end; ${kept}. Send it again to read it again.`;
}
/** A finished file's time, from the upload to its end. */
const tookSaid = (f: ReadsView["files"][number]) => (f.fromUploadMs ? `done in ${clockSaid(f.fromUploadMs)} from upload` : "");

/**
 * HOW LONG, SAID HONESTLY (the owner, 10-09): only what the account's own earlier reads show, as "usually", never
 * as time left. Nothing when it is not known: the clock on each row is then all there is. Pure.
 */
export function usualSaid(u: ReadsView["usual"]): string {
  if (!u) return "";
  return u.low === u.high ? `Your reports usually take about ${u.low} ${u.low === 1 ? "minute" : "minutes"}` : `Your reports usually take ${u.low} to ${u.high} minutes`;
}

/**
 * WHAT HE CAN DO WITH WHAT HE SENT (the owner, 10-09: "show them ... what they can do, the capabilities"). Each is
 * something the app does with listings today: rank them for a client, answer about them, make the survey.
 * While they are read it is one plain sentence; when they are in, three sentences he can tap.
 */
export const WHILE_READING_CAN = "When they are in you can ask what fits a client, compare rents by town, or have a survey made.";
export const WHEN_IN_ASK = ["Which of these fit my clients' searches?", "Compare the rents in these by town.", "Make an availability survey from these."];

/**
 * THE PANEL'S TITLE NEVER SAYS THEY ARE IN WHEN ONE IS NOT (the owner's screen, 10-10: "Your files are in" stood
 * over a report that could not be read). All in: as it was. Some not: how many of them are. None: that they could
 * not be read. Pure.
 */
export function readsTitle(v: ReadsView): string {
  if (!v.finished) return v.files.length === 1 ? "Reading your file" : "Reading your files";
  const total = v.files.length;
  // Saved for review (L102b) is neither saved into his listings nor not saved: said as that.
  const held = v.files.filter((f) => f.review).length;
  if (held === total) return "Saved for review";
  const inNow = v.files.filter((f) => f.state === "done" && !f.review).length;
  if (inNow === total) return total === 1 ? "Your file is saved" : "Your files are saved";
  const what = total === 1 ? "file" : "files";
  if (!inNow) return `Your ${what} could not be saved`;
  return `${n(inNow)} of your ${n(total)} ${what} ${inNow === 1 ? "is" : "are"} saved`;
}

/**
 * WHEN WHERE THEY STAND COULD NOT BE READ, THE PANEL KEEPS WHAT IT HAD AND SAYS SO (the desk, 10-10). It never
 * shows none, never closes and never says the reports are read on the strength of a look that failed.
 */
export const NOT_REFRESHED = "This could not be refreshed just now. It shows where things stood a moment ago.";

/** The view to draw from a request's outcome: the answer, or what the panel last had, marked, when the request failed. Pure. */
export function viewToShow(data: ReadsView | null | undefined, failed: boolean, /** When `data` was last read (ms). */ readAt?: number): ReadsView | null | undefined {
  return failed && data ? { ...data, notRefreshed: true, ...(readAt ? { frozenAt: readAt } : {}) } : data;
}
/** "Last update 2:48 PM": when a panel that could not be refreshed last had where things stand. Pure. */
export function lastUpdateSaid(at: number): string {
  return `Last update ${new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`;
}

export function readsPanel(v: ReadsView, /** The time now, for the time each read has run (the panel is asked again every few seconds while a read runs). */ nowIn = Date.now()): PanelContent {
  // Not refreshed: every clock stops at the last time the panel had where things stand.
  const now = v.frozenAt ?? nowIn;
  return {
    key: READS_PANEL,
    title: readsTitle(v),
    // STATUS, THEN TIME, THEN WHAT HE CAN DO WITH IT, each on a line of its own that wraps (the owner's screen,
    // 10-10: they were one line, cut off mid-word after the status, so the time and what he can do were never
    // seen). Nothing of how it is read.
    lines: [...(v.finished ? [v.line] : [v.line, usualSaid(v.usual) ? `${usualSaid(v.usual)}.` : "", WHILE_READING_CAN].filter(Boolean)), ...(v.notRefreshed ? [v.frozenAt ? `${NOT_REFRESHED} ${lastUpdateSaid(v.frozenAt)}` : NOT_REFRESHED] : [])],
    kind: "list",
    ...(v.finished && v.files.some((f) => f.state === "done" && !f.none && f.saved > 0) ? { ask: WHEN_IN_ASK } : {}),
    rows: v.files.map((f) => ({
      name: f.fileName,
      // While it reads (the owner, 10-07: it must show working the whole time): listings and spaces so far, time running.
      // WHAT A PERSON WANTS TO KNOW (the owner, 10-07 night: "not informational"), AND NOTHING OF HOW IT IS DONE (the
      // owner, 10-08: the reader's own step lines are ours, not his to see). While it reads: that it is being read and
      // the clock; what is found so far only once something is saved.
      // A FILE'S STATE IS SAID ONCE ON ITS ROW (the owner's screen, 10-10: "Done" at the right and "Done: 108 spaces"
      // under the name; the same for Reading, Next and Not read). The word at the right is the state; the line under
      // the name is what the state does not say: what is found, the clock, what to do.
      // While it reads or waits: its stage by name, its pages, what is saved so far and the time since the upload (progressSaid).
      meta: f.state === "reading" || f.state === "waiting" ? progressSaid(f, now)
          : f.review ? REVIEW_LINE
          : f.state === "done" && f.none ? "No listings in this file"
          // Done: listings and spaces found, how long from the upload to the end, and what to check. No page count: a finished read read every page.
          : f.state === "done" ? [savedSaid(f), tookSaid(f), f.check?.length ? `worth a look: ${f.check.length === 1 ? "listing" : "listings"} ${f.check.join(", ")}` : ""].filter(Boolean).join(" · ")
            : notSavedSaid(f),
      right: f.state === "reading" ? "Reading" : f.state === "waiting" ? "Waiting" : f.review ? "For review" : f.state === "done" ? "Saved" : "Not saved",
      // Its colour by its state (#89, the phone's readRow): reading amber, saved green, not saved red; waiting stays quiet.
      ...(f.state === "reading" ? { tone: "working" as const } : f.review ? { tone: "gap" as const } : f.state === "done" ? { tone: "good" as const } : f.state === "failed" ? { tone: "gap" as const } : {}),
      // A saved file with spaces opens as a table of what it saved (Workbook.tsx), beside the chat.
      ...(f.state === "done" && !f.none && f.saved > 0 ? { sheet: { documentId: f.documentId, fileName: f.fileName } } : {}),
    })),
  };
}

/**
 * What the panel does with a new view: open it once for a batch first seen while it is being read
 * (never for one already finished, say after a reload), and keep it current while it is the panel
 * on screen. Returns the panel to show, or "leave" to leave the panel as it is. Pure.
 */
export function nextReadsPanel(v: ReadsView | null | undefined, openedFor: number | null, shownKey: string | undefined): { show: PanelContent; openedFor: number } | "leave" {
  if (!v || !v.files.length) return "leave";
  if (openedFor !== v.since) return v.finished ? "leave" : { show: readsPanel(v), openedFor: v.since };
  return shownKey === READS_PANEL ? { show: readsPanel(v), openedFor } : "leave";
}
