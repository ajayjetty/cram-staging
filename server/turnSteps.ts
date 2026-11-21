/**
 * EACH STEP SAVED AS IT HAPPENS; A RESTART RESUMES, NEVER REPEATS (Improvement 122).
 *
 * A turn cut by a restart used to be told "part of it may already be done, say it again" as
 * soon as anything could have changed (server/turnRecovery.ts), because nothing said WHAT had
 * run. Twenty restarts on 10-01. Now every tool step of a turn is written to the turn's own row
 * (`jobs`, kind "turn") as it finishes, under a key made from the call (the tool and its
 * arguments, the send ledger's idea for every write):
 *
 *   started   written just before a write runs
 *   done      written when it finished, with what it said
 *
 * A turn caught in a restart is answered again only when every write it started also finished.
 * Then the same calls are replayed from the row instead of run, so the record that changed, the
 * letter that was drafted, the step that was held, change once; the reads run again. A write
 * started and never finished may or may not have happened: that turn is not run again, and the
 * owner is told, as before. Stays in Postgres; nothing new to run.
 */
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { jobs } from "../drizzle/schema";
import { getDb } from "./db";
import { outsideScope } from "./tenant";
import { backgroundWriteFailed } from "./notRead";

export type LedgerEntry = {
  key: string; tool: string; status: "started" | "done"; at: number;
  /** What it said, kept to replay it: done only. */
  text?: string; async?: boolean; held?: boolean; refused?: boolean; pending?: boolean;
};

/** A call's key: the tool and its arguments, key order not mattering. Pure. */
export function stepKeyOf(tool: string, args: Record<string, unknown>): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return createHash("sha256").update(`${tool}|${JSON.stringify(sort(args ?? {}))}`).digest("hex").slice(0, 24);
}

/** The newest entry of each key, in the order the keys first appeared. Pure. */
export function latestByKey(entries: LedgerEntry[]): Map<string, LedgerEntry> {
  const out = new Map<string, LedgerEntry>();
  for (const e of entries) out.set(e.key, e);
  return out;
}

/** May a turn with these entries be answered again: every write it started also finished. Pure. */
export function resumable(entries: LedgerEntry[]): boolean {
  return Array.from(latestByKey(entries).values()).every((e) => e.status === "done");
}

async function append(rowId: number, entry: LedgerEntry): Promise<void> {
  // Outside any account's scope, as the turn's heartbeat is (turnRecovery.ts): the row is ours.
  await outsideScope(async () => {
    const db = await getDb();
    if (!db) return;
    await db.update(jobs)
      .set({ result: sql`jsonb_set(coalesce(${jobs.result}, '{}'::jsonb), '{ledger}', coalesce(${jobs.result}->'ledger', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb)` } as never)
      .where(eq(jobs.id, rowId));
  });
}

export async function ledgerOf(rowId: number): Promise<LedgerEntry[]> {
  return outsideScope(async () => {
    const db = await getDb();
    if (!db) return [];
    const [row] = await db.select({ ledger: sql<unknown>`${jobs.result}->'ledger'` }).from(jobs).where(eq(jobs.id, rowId)).limit(1);
    return Array.isArray(row?.ledger) ? (row!.ledger as LedgerEntry[]) : [];
  });
}

type Out = { text: string; async?: boolean; held?: boolean; refused?: boolean; pending?: boolean };
type Call = { tool: string; args: Record<string, unknown> };

/**
 * A tool runner that writes each step to the turn's row, and on a turn answered again replays
 * each finished one instead of running it. `rowOf` is read at each call (the row is made just
 * before the turn); with no row the runner is as it was. A step that cannot be written still
 * runs: the bookkeeping never costs the owner his answer.
 */
export function durableSteps<C extends Call, R extends Out>(
  rowOf: () => number | undefined,
  isRead: (tool: string) => boolean,
  run: (call: C) => Promise<R>,
): (call: C) => Promise<R> {
  let saved: Map<string, LedgerEntry> | null = null;
  return async (call: C): Promise<R> => {
    const rowId = rowOf();
    if (!rowId) return run(call);
    const key = stepKeyOf(call.tool, call.args);
    // The saved steps keep a finished write from running twice: unread, a write is refused (it may
    // already have run), never run as if nothing had; a read runs.
    if (saved === null) {
      try { saved = latestByKey(await ledgerOf(rowId)); }
      catch (e) {
        const why = (e as Error)?.message?.split("\n")[0] ?? String(e);
        console.error(`[Turns] row #${rowId} ${call.tool}: the saved steps could not be read: ${why}`);
        if (isRead(call.tool)) return run(call);
        throw new Error(`The steps this turn already took could not be read just now, so ${call.tool} was not run: it may already have been done. Nothing was changed.`);
      }
    }
    const before = saved.get(key);
    // Replayed: a finished write that did something. One that stopped at its own confirmation
    // (nothing went) or handed its work to a job (which starts only after the reply) did not
    // happen yet, and runs again. One that was refused, or held for his yes, wrote nothing, and
    // runs again (the test lane's T-9, 10-20: a round refused for want of the company's deal was
    // answered with the same refusal after the deal was opened, as the refusal itself asked).
    if (before?.status === "done" && !isRead(call.tool) && !before.pending && !before.async && !before.refused && !before.held) {
      console.log(`[Turns] row #${rowId} ${call.tool}: replayed from the saved step, not run again`);
      const { text = "", async, held, refused, pending } = before;
      return { text, ...(async ? { async } : {}), ...(held ? { held } : {}), ...(refused ? { refused } : {}), ...(pending ? { pending } : {}) } as R;
    }
    if (!isRead(call.tool)) await append(rowId, { key, tool: call.tool, status: "started", at: Date.now() }).catch((e) => backgroundWriteFailed(`the started step of ${call.tool} on turn row #${rowId}`, e));
    const out = await run(call);
    const done: LedgerEntry = {
      key, tool: call.tool, status: "done", at: Date.now(), text: String(out?.text ?? ""), // whole, so a replay reads what the step said (it was cut at 6,000; rule 1, 10-19)
      ...(out?.async ? { async: true } : {}), ...(out?.held ? { held: true } : {}), ...(out?.refused ? { refused: true } : {}), ...(out?.pending ? { pending: true } : {}),
    };
    saved.set(key, done);
    await append(rowId, done).catch((e) => backgroundWriteFailed(`the finished step of ${call.tool} on turn row #${rowId}`, e));
    return out;
  };
}
