/**
 * THE LINE UNDER A REPLY THAT SAYS WORK IS STILL RUNNING. Every piece of work behind the chat shows by its own name. (Until
 * 10-19 a file's background naming was left out once its message had its answer, Bugs 520 and 538; that naming is deleted:
 * the turn names the file, server/fileNames.ts, so there is nothing of it to leave out.)
 */
export type RunningWork = { id: number; label: string };

/** The running work to show under a reply: all of it. */
export function runningToShow<T extends RunningWork>(agents: readonly T[] | undefined): T[] {
  return [...(agents ?? [])];
}

/**
 * ONE PLAIN LINE FOR THE FILES BEING READ (the owner's screen, 10-10: under the reply it said "Keeping track of the
 * 3 files you sent, Reading the listings in Benicia industrial, October.pdf, Waiting to read the listings in Vallejo
 * flex, October.pdf…", three pieces of work named one after another). While the files he sent are read, that is one
 * line, "Reading your 3 files: 1 done, 1 being read, 1 waiting."; the panel has each file. Pure.
 */
export type ReadsNow = { since: number; finished: boolean; files: Array<{ fileName: string; state: "waiting" | "reading" | "done" | "failed" }> };

export function filesSaid(reads: ReadsNow | null | undefined): string {
  if (!reads || reads.finished || !reads.files.length) return "";
  const of = (state: string) => reads.files.filter((f) => f.state === state).length;
  const parts = [[of("done"), "done"], [of("reading"), "being read"], [of("waiting"), "waiting"], [of("failed"), "not read"]].filter(([k]) => (k as number) > 0).map(([k, w]) => `${k} ${w}`);
  return reads.files.length === 1 ? `Reading ${reads.files[0].fileName}.` : `Reading your ${reads.files.length} files: ${parts.join(", ")}.`;
}

/**
 * The line under a reply while work runs behind the chat: the files being read as their one line, then any other
 * work by its own name. A piece of work that is the reading of those files (the watch over them, by its number;
 * a read or an add, by the file's name in its own line) is not named a second time. "" when nothing is to be said.
 */
export function underReplySaid<T extends RunningWork>(agents: readonly T[] | undefined, reads?: ReadsNow | null): string {
  const shown = runningToShow(agents);
  const files = shown.length ? filesSaid(reads) : "";
  // parse-only: a file name in our own work label
  const ofTheFiles = (a: T) => !!files && !!reads && (a.id === reads.since || reads.files.some((f) => a.label.includes(f.fileName)));
  const others = shown.filter((a) => !ofTheFiles(a)).map((a) => a.label.charAt(0).toUpperCase() + a.label.slice(1));
  if (!files) return others.length ? `${others.join(", ")}…` : "";
  return others.length ? `${files} ${others.join(", ")}…` : files;
}

