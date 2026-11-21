/**
 * THE DELETE'S OWN TURN, ITS LOGS SCRUBBED WHEN IT ENDS (the owner's decision on the knowledge feed, 10-22). A turn that lists what
 * he told and then deletes one entry carries the entry's words in its own trace and its job's result, and both are written after
 * the delete ran. The delete marks its turn here; when the turn's trace and its job are written, their tool steps are taken out (his
 * own sentence and the answer stay: they never quote the entry). Ids only; nothing is read from any words.
 */
import { and, eq, sql } from "drizzle-orm";

/** The turns whose logs are scrubbed when they are written, by turn id. */
const pending = new Map<string, number>();

/** Mark this turn: its trace's steps and its job's result are scrubbed once written (scrubTurnLogs). */
export function scrubLogsWhenTurnEnds(businessId: number, turnId: string): void {
  pending.set(turnId, businessId);
}

/** Whether this turn's logs wait to be scrubbed. */
export const scrubPending = (turnId: string | null | undefined): boolean => !!turnId && pending.has(turnId);

/** The turn's trace steps and its job's result taken out (its id and outcome kept). `done`: the job ended, so the mark goes. */
export async function scrubTurnLogs(turnId: string, done = false): Promise<void> {
  const businessId = pending.get(turnId);
  if (businessId == null) return;
  const { chatTraces, jobs } = await import("../drizzle/schema");
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) return;
  await db.update(chatTraces).set({ steps: sql`'[]'::jsonb`, rewrite: null, resolved: null, diff: null, verdicts: null } as never)
    .where(and(eq(chatTraces.businessId, businessId), eq(chatTraces.turnId, turnId)));
  await db.update(jobs).set({ result: sql`jsonb_build_object('erased', true, 'runId', ${jobs.result}->>'runId')` } as never)
    .where(and(eq(jobs.businessId, businessId), sql`${jobs.result}->>'runId' = ${turnId}`));
  if (done) pending.delete(turnId);
}
