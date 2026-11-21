/**
 * THE WORKSPACE'S LINES, PURE (Workspace.tsx draws them): what is happening now in this chat, said in his words. No React, so
 * the lifecycle tests read them as they are.
 */
import type { ReadsView } from "./reportReads";

/** "45 s", "2 min 10 s", "1 h 5 min": how long something has run, the one way every clock on the panel says it (the owner,
 *  10-22: "901:13" read as 901 minutes for 15 hours). Pure. */
export function clockSaid(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

/** A piece of running work as the account's list gives it: its own words, its chat, how long it has run. */
export type RunningWork = { id: number; label: string; thread: number; elapsedSeconds: number };

/** A line of what is happening now. */
export type NowLine = { key: string; text: string };

/**
 * WHAT IS HAPPENING NOW IN THIS CHAT, AS LINES (M18, the owner, 10-21: every chat said "reading" while any one file was read).
 * Only this chat's: its answer being written (the turn's own current step), each of its files being read (its clock from the
 * upload, and how long its reports usually take on this account), and its other running work by its own words. A piece of
 * work that is one of its files' reads is said once, as that file. Pure.
 */
export function nowLines(o: {
  thread: number | null;
  turn: { since: number; step: string | null } | null;
  reads: ReadsView | null | undefined;
  work: readonly RunningWork[];
  /** When the running work was read (ms): its seconds go on from there. */ workAt: number;
  now: number;
}): NowLine[] {
  const out: NowLine[] = [];
  if (o.turn) {
    // A step whose own words are this line's words is not said twice ("Working on your answer: working on your answer", 10-22).
    const own = o.turn.step && o.turn.step.trim().toLowerCase() !== "working on your answer" ? o.turn.step : null;
    const step = own ? `: ${own.charAt(0).toLowerCase()}${own.slice(1)}` : "";
    out.push({ key: "turn", text: `Working on your answer${step}, ${clockSaid(o.now - o.turn.since)}` });
  }
  const files = o.reads && !o.reads.finished ? o.reads.files.filter((f) => f.state === "reading" || f.state === "waiting") : [];
  const usual = o.reads?.usual ? (o.reads.usual.low === o.reads.usual.high ? `usually about ${o.reads.usual.low} min` : `usually ${o.reads.usual.low} to ${o.reads.usual.high} min`) : "";
  for (const f of files) {
    if (f.state === "waiting") { out.push({ key: `file:${f.documentId}`, text: `${f.fileName}: waiting its turn` }); continue; }
    // A view that could not be refreshed keeps the time it was last read, so its clock stops rather than counting on.
    const ran = f.uploadedAt ? clockSaid((o.reads?.frozenAt ?? o.now) - f.uploadedAt) : "";
    out.push({ key: `file:${f.documentId}`, text: `Reading ${f.fileName}${ran ? `: ${ran}` : ""}${usual ? `, ${usual}` : ""}` });
  }
  const mine = o.thread == null ? [] : o.work.filter((w) => w.thread === o.thread);
  // parse-only: a file's name in our own work label, so its read is said once
  for (const w of mine.filter((w) => !files.some((f) => w.label.includes(f.fileName)))) {
    // While one of this chat's files is read, its clock since the upload is the one clock on the panel (the owner, 10-22: "Keeping
    // track of the report you sent: 30 s" beside "Reading ...: 1 min 11 s"); other work is said by its words alone.
    const label = `${w.label.charAt(0).toUpperCase()}${w.label.slice(1)}`;
    out.push({ key: `work:${w.id}`, text: files.length ? label : `${label}: ${clockSaid(w.elapsedSeconds * 1000 + Math.max(0, o.now - o.workAt))}` });
  }
  return out;
}

