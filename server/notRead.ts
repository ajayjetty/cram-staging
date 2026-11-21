/**
 * A READ THAT FAILS IS NOT "NONE" (his rule of 10-08; the desk, 10-10, for the tools as the build lane did for
 * the routes). A tool that reads several things softened each read so one failure did not lose the answer, and a
 * softened read handed back its empty value: with who is on a deal unreadable the status said "Nobody on the
 * record yet", with what is held unreadable it said "Nothing is waiting on you". This keeps the softening and
 * the answer, and remembers WHICH part could not be read, so the tool says that in the part's place and Claude
 * is told never to say there is none.
 *
 * Shared by the trade's tools; it names no tool. Pure but for the log line, and the mark that the running call left a part
 * undone (_core/notDone.ts: the answer check counts a failure Claude reports on it, bug lane A3 10-28).
 */
import { forClaude } from "./whichOne";
import { notDone } from "./_core/notDone";

export type PartsNotRead = {
  /** Reads `p`; when it fails, `what` is remembered, the fault goes to our log, and `empty` is handed back. */
  part: <T>(what: string, p: Promise<T>, empty: T) => Promise<T>;
  /** Whether this part could not be read. */
  missed: (what: string) => boolean;
  /** The parts that could not be read, in the order they failed. */
  parts: string[];
  /** For Claude alone, with the answer: which parts are not in it, and never to say there is none. "" when all were read. */
  note: () => string;
};

export function partsNotRead(where: string, businessId: number): PartsNotRead {
  const parts: string[] = [];
  return {
    parts,
    // parse-only: our own part names in a list
    missed: (what) => parts.includes(what),
    part: (what, p, empty) => p.catch((e: unknown) => {
      // parse-only: our own part names in a list
      if (!parts.includes(what)) parts.push(what);
      console.error(`[${where}] biz=${businessId}: ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return empty;
    }),
    note: () => (parts.length ? forClaude(notReadWords(parts)) : ""),
  };
}

/** What Claude is told when parts of an answer could not be read. */
export const notReadWords = (parts: string[]): string =>
  notDone(`${parts.join("; ")} could not be read just now, so this answer does not show ${parts.length === 1 ? "it" : "them"}. Tell him that plainly; never say there is none, and do not act on it as if there were none. He can ask again in a moment.`);

/** The whole answer of a tool whose one read failed: what could not be read, that nothing was changed, and the note. */
export const couldNotRead = (what: string): string =>
  `I could not read ${what} just now, so I cannot say. Nothing was changed; ask again in a moment.\n\n${forClaude(notReadWords([what]))}`;

/** The ONLY allowed swallow: a read that is optional by design (a feature not configured, third-party enrichment,
 *  a cache, telemetry). It is named so every remaining one is greppable; it logs and hands back undefined. */
export const optionalRead = (what: string, e: unknown): undefined => {
  console.warn(`[optional] ${what} unavailable: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return undefined;
};

/** A fire-and-forget write (a timestamp, a log line, analytics) that failed: logged, never reported as done. */
export const backgroundWriteFailed = (what: string, e: unknown): undefined => {
  console.error(`[background write] ${what} failed: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return undefined;
};
