/**
 * CORRECTIONS, PER TURN (Telemetry 2), for our team.
 *
 * A correction is what Claude itself marked as replacing an earlier fact (the closing note's
 * `keep[].replaces`, or remember's `replaces`). Each is written on its turn's trace as a
 * "correction" line (chatRouter.ts archiveNamed): "pass" when the earlier fact was found and
 * archived, "fail" when none was and the old fact still stands. No pattern and no judge: this
 * only reads those lines back, per account and per turn.
 */
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { inList } from "./inList";
import { chatTraces } from "../drizzle/schema";
import { getDb } from "./db";

const DAY_MS = 86_400_000;

export type Correction = { traceId: number; at: string; said: string; was: string; now: string; applied: boolean };
type Verdict = { check?: string; result?: string; why?: string };

/** The correction lines of one trace's verdicts, in our own "was: … | now: …" format. */
export function correctionsIn(trace: { id: number; message: string | null; createdAt: Date | string; verdicts: unknown }): Correction[] {
  const vs = Array.isArray(trace.verdicts) ? (trace.verdicts as Verdict[]) : [];
  return vs.filter((v) => v?.check === "correction").map((v) => {
    const why = String(v.why ?? "");
    const cut = why.indexOf(" | now: ");
    return {
      traceId: trace.id,
      at: new Date(trace.createdAt).toISOString(),
      said: String(trace.message ?? "").slice(0, 200),
      // parse-only: our own "was: " prefix in a stored verdict
      was: cut >= 0 ? why.slice(0, cut).replace(/^was: /, "") : why,
      now: cut >= 0 ? why.slice(cut + " | now: ".length) : "",
      applied: v.result === "pass",
    };
  });
}

/** One account's corrections over the last days, newest first. */
export async function correctionsOf(businessId: number, days = 14, nowMs = Date.now()): Promise<Correction[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ id: chatTraces.id, message: chatTraces.message, createdAt: chatTraces.createdAt, verdicts: chatTraces.verdicts })
    .from(chatTraces)
    .where(and(eq(chatTraces.businessId, businessId), gte(chatTraces.createdAt, new Date(nowMs - days * DAY_MS)), isNotNull(chatTraces.verdicts)));
  return rows.flatMap(correctionsIn).sort((a, b) => b.at.localeCompare(a.at));
}

/** How many corrections each account's turns carried over the last seven days. */
export async function correctionCounts(ids: number[], nowMs = Date.now()): Promise<Map<number, number>> {
  const db = await getDb();
  if (!db || !ids.length) return new Map();
  const rows = await db.select({
    businessId: chatTraces.businessId,
    n: sql<number>`coalesce(sum((select count(*) from jsonb_array_elements(${chatTraces.verdicts}) v where v->>'check' = 'correction')), 0)::int`,
  }).from(chatTraces)
    .where(and(inList(chatTraces.businessId, ids), gte(chatTraces.createdAt, new Date(nowMs - 7 * DAY_MS)), isNotNull(chatTraces.verdicts)))
    .groupBy(chatTraces.businessId);
  return new Map(rows.map((r) => [Number(r.businessId), Number(r.n)]));
}
