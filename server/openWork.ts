/**
 * What the crew is doing right now, said in a way the owner can act on.
 *
 * Work moved off the request in the last change, which is better for everyone except
 * that it made the work invisible. The owner asks for a report, the reply comes back
 * immediately saying it has started, and then nothing. Silence after a request reads as
 * a failure whether or not anything failed, and the owner's next move is to ask again
 * and start a second copy of the same job.
 *
 * So: one honest line per piece of work. It is running, it finished, it failed and here
 * is what went wrong, or it stopped and nobody noticed. That last one matters most. A
 * deploy or a crash leaves a row saying "running" with nothing behind it, and a spinner
 * that never resolves is the single worst thing this screen could show, because the
 * owner waits on work that will never arrive.
 */
import { STALE_AFTER_MS } from "./jobs";

export type JobRow = {
  id: number;
  kind: string;
  label: string;
  status: string;
  error?: string | null;
  startedAt?: Date | string | null;
  finishedAt?: Date | string | null;
  createdAt?: Date | string | null;
  /** Its process touched it in the last 45 seconds (server/jobs.ts): it is running, however long ago it started. */
  alive?: boolean | null;
};

export type WorkItem = {
  id: number;
  label: string;
  /** running | done | failed | stopped */
  state: "running" | "done" | "failed" | "stopped";
  /** The one line the owner reads. */
  said: string;
  /** True when the owner should do something about it. */
  needsYou: boolean;
};

const ms = (d: Date | string | null | undefined): number | null => {
  if (!d) return null;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? t : null;
};

/** "4 minutes", "just now", "2 hours". Rounded, because precision here is false comfort. */
export function howLong(fromMs: number, nowMs: number): string {
  const secs = Math.max(0, Math.round((nowMs - fromMs) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"}`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** "3 minutes ago", but "just now", never the "just now ago" the plain suffix made. */
function agoPhrase(fromMs: number, nowMs: number): string {
  const d = howLong(fromMs, nowMs);
  return d === "just now" ? d : `${d} ago`;
}

export function describeJob(row: JobRow, nowMs: number): WorkItem {
  const started = ms(row.startedAt) ?? ms(row.createdAt);
  const finished = ms(row.finishedAt);

  if (row.status === "failed") {
    return {
      id: row.id,
      label: row.label,
      state: "failed",
      // The stored error is already in the owner's language; jobs.ts keeps stack traces
      // out of it. If it is somehow empty, say that rather than inventing a cause.
      said: row.error
        ? `Stopped: ${row.error}`
        : "Stopped, and nothing was recorded about why. Worth trying again.",
      needsYou: true,
    };
  }

  if (row.status === "done") {
    return {
      id: row.id,
      label: row.label,
      state: "done",
      said: finished ? `Finished ${agoPhrase(finished, nowMs)}` : "Finished",
      needsYou: false,
    };
  }

  // Running, or queued and never picked up.
  const age = started == null ? null : nowMs - started;
  // A job its process is still touching is running, however long ago it started (Improvement 87): it was called stopped at fifteen minutes, and "ask again" then started a second copy beside it.
  if (age != null && age > STALE_AFTER_MS && !row.alive) {
    return {
      id: row.id,
      label: row.label,
      state: "stopped",
      // Said plainly. A restart is the usual cause and the owner cannot tell that from
      // a hang, so the sentence has to carry the one thing they can act on.
      said: `Started ${agoPhrase(started!, nowMs)} and stopped without finishing. Ask again and it will start fresh.`,
      needsYou: true,
    };
  }

  return {
    id: row.id,
    label: row.label,
    state: "running",
    said: started ? `Working on it, started ${agoPhrase(started, nowMs)}` : "Working on it",
    needsYou: false,
  };
}

/**
 * The list for the screen: everything unfinished, plus what finished recently enough to
 * still be the answer to "did that work?". Ordered by what the owner should look at
 * first, which is anything wanting them, then anything still going.
 */
export function openWork(rows: JobRow[], nowMs: number, recentWindowMs = 60 * 60_000): WorkItem[] {
  const items = rows
    .filter(r => {
      if (r.status === "running" || r.status === "queued" || r.status === "failed") return true;
      const finished = ms(r.finishedAt);
      return finished != null && nowMs - finished <= recentWindowMs;
    })
    .map(r => describeJob(r, nowMs));

  const rank = { failed: 0, stopped: 1, running: 2, done: 3 } as const;
  return items.sort((a, b) => rank[a.state] - rank[b.state] || b.id - a.id);
}
