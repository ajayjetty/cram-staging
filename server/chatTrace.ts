/**
 * Writing down what happened on a turn, so a bad answer can be looked at.
 *
 * The router already knew all of this, which tools it chose, what it passed them, what
 * came back, how long, how many tokens, and wrote it to the console, where it lived
 * until the next restart. "It answered that wrong yesterday" therefore had no answer.
 *
 * That is not a small gap. Every multi-round tool loop was failing on its second round
 * and silently falling back to the retired lane, for weeks, and it presented as "the model
 * declined to answer" because nothing durable disagreed with that story.
 *
 * And it is the honest foundation for knowing whether a change helped. A regression set
 * built from FLAGGED REAL TURNS is made of things that actually went wrong; one written by
 * reading the code can only ever assert what the code already does, which is how a hundred
 * and forty green cases coexisted with not being able to ask two questions in a row.
 */
import { eq, and, desc, gte } from "drizzle-orm";
import { getDb } from "./db";
import { chatTraces } from "../drizzle/schema";
import { loginColumn } from "./_core/loginScope";

export type TraceStep = {
  tool: string;
  args?: Record<string, unknown>;
  /** Truncated. This is a diagnostic record, not a second copy of the conversation. */
  text?: string;
  ms?: number;
  /** When it began (epoch ms): the steps of a trace are in the order they ran. */
  at?: number;
  /** Did the record actually move, the read-back witness's verdict. */
  wrote?: boolean;
  async?: boolean;
  /** Arguments the quote guard refused, which is usually WHY a turn looks wrong. */
  dropped?: string[];
  /** A read the loop answers itself (a file, a record, his notes): it ran, and is not in the reply (#2904). */
  own?: true;
  /** The judgments its code made, typed (judgmentLabels.ts): what a reply may state. */
  labels?: import("./_core/judgmentLabels").JudgmentLabel[];
};

/**
 * WHO THE TURN WAS FOR, typed (G3.14c, Phase 4 carry): the owner's own turn (his chat, a step he pressed, work finished
 * behind his conversation), or a turn nobody watched: the autopilot, a schedule, a message that came in (a missed call, an
 * email to his inbox), or a job run in the background (Do it now, a file named, a report read). Only his own turns' loaded
 * tools are carried into his next turn.
 */
export const TRACE_CALLERS = ["owner", "autopilot", "scheduled", "inbound", "background"] as const;
export type TraceCaller = (typeof TRACE_CALLERS)[number];

export type TraceInput = {
  businessId: number;
  /** Who the turn was for (TRACE_CALLERS); its row's `caller` column. */
  caller: TraceCaller;
  message: string;
  outcome: "tools" | "spoke" | "defer";
  steps?: TraceStep[];
  /** The record facts the reply stated with no read this turn (replyFacts.ts), measured for rule 7; absent when not measured. */
  unreadFacts?: string[];
  model?: string | null;
  ms?: number;
  tokens?: { prompt?: number; completion?: number; cached?: number };
  reason?: string | null;
  /** The rewrite of the turn into explicit asks (Phase C). */
  rewrite?: unknown;
  /** The tools the model was shown this turn. */
  shortlist?: string[];
  /** The records a name in the sentence resolved to. */
  resolved?: Array<{ kind: string; id: number; label: string }>;
  /** What a change did to a record, before and after (Phase B). */
  diff?: unknown;
  /** What each check decided: the claim judge, the read judge, the absence check. */
  verdicts?: Array<{ check: string; result: "pass" | "retry" | "fail"; why?: string }>;
  /** The turn's run id, the same as on its aiUsage rows (Phase 4). */
  turnId?: string | null;
  /** What the turn's model calls cost, in millionths of a dollar. */
  costMicros?: number | null;
  /** What tool discovery did on the turn (chatRouter.ts TurnDiscovery). */
  discovery?: {
    upFrontSchemaTokens: number; argRefusals: number; unknownToolCalls: number;
  } | null;
};

/**
 * The loop's own reads put on the trace as steps, among the tools in the order all of them ran; and a turn that read something is
 * "tools", not "spoke" (#2904: three file reads traced as "no tool ran", as if the answer were
 * made up). Only the record of the turn: the reply is untouched. Pure.
 */
export function withOwnReads(
  kind: TraceInput["outcome"], lookups: Array<{ tool: string; args?: Record<string, unknown>; text: string; ms: number; at?: number }>, steps: TraceStep[],
): { outcome: TraceInput["outcome"]; steps: TraceStep[] } {
  const own = lookups.map((l) => ({ tool: l.tool, ...(l.args ? { args: l.args } : {}), text: l.text, ms: l.ms, ...(l.at != null ? { at: l.at } : {}), own: true as const }));
  // IN THE ORDER THEY RAN (the desk, 10-09: a trace listed the loop's own reads first, and a file read AFTER the
  // rows was read as a file read before them). By when each began; one with no time keeps its place at the front.
  const all: TraceStep[] = [...own, ...steps];
  // rule4-ok: a sort key the code timed itself; a step with no time keeps its place at the front
  const ordered = all.map((st, i) => ({ st, i })).sort((x, y) => (x.st.at ?? 0) - (y.st.at ?? 0) || x.i - y.i).map((x) => x.st);
  return { outcome: kind === "spoke" && own.length ? "tools" : kind, steps: ordered };
}

/**
 * Record a turn. Never throws, never blocks.
 *
 * A diagnostic write that can fail a chat turn is worse than no diagnostics: the owner
 * would lose the answer to gain the record of losing it.
 */
export async function recordTurn(t: TraceInput): Promise<number | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const [row] = await db.insert(chatTraces).values({
      businessId: t.businessId,
      caller: t.caller,
      message: t.message.slice(0, 2000),
      userId: loginColumn(),
      outcome: t.outcome,
      // EACH TOOL RESULT WHOLE (the owner, 10-31: "Yes to keeping tool results whole"): no cut, so the reply check reads what the turn read,
      // with each step's typed labels. Additive: traces kept before stay as they were.
      steps: t.steps ?? [],
      model: t.model ?? null,
      ms: t.ms ?? null,
      promptTokens: t.tokens?.prompt ?? null,
      completionTokens: t.tokens?.completion ?? null,
      cachedTokens: t.tokens?.cached ?? null,
      reason: t.reason ?? null,
      rewrite: (t.rewrite ?? null) as never,
      shortlist: (t.shortlist?.length ? t.shortlist : null) as never,
      resolved: (t.resolved?.length ? t.resolved : null) as never,
      diff: (t.diff ?? null) as never,
      verdicts: (t.verdicts?.length ? t.verdicts : null) as never,
      turnId: t.turnId ?? null,
      costMicros: t.costMicros ?? null,
      upFrontSchemaTokens: t.discovery?.upFrontSchemaTokens ?? null,
      argRefusals: t.discovery?.argRefusals ?? null,
      unknownToolCalls: t.discovery?.unknownToolCalls ?? null,
      ...(t.unreadFacts ? { unreadFacts: t.unreadFacts } : {}),
    }).returning({ id: chatTraces.id });
    // A turn that deleted something he told: its steps carried the words, so they are taken out now that they are written.
    if (t.turnId) { const te = await import("./turnErase"); if (te.scrubPending(t.turnId)) await te.scrubTurnLogs(t.turnId); }
    // The id goes back to the client so a turn can be flagged by the person who SAW it
    // go wrong, in the moment, rather than reconstructed from a timestamp later.
    return row?.id ?? null;
  } catch {
    // Deliberately silent. See above.
    return null;
  }
}

/** The owner says this turn was wrong. One click, and it becomes a real test case. */
export async function flagTurn(id: number, businessId: number, note?: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.update(chatTraces)
    .set({ flaggedAt: new Date(), flagNote: note ?? null })
    // Scoped by business as well as id: a trace id from one account must never reach
    // another's row, whatever the caller passes.
    .where(and(eq(chatTraces.id, id), eq(chatTraces.businessId, businessId)))
    .returning({ id: chatTraces.id });
  return rows.length > 0;
}

/**
 * His thumbs on an answer (Improvement 135), on the turn's own row: down flags the turn with what was
 * wrong and his words (the same flag as flagTurn, so it joins the regression set); up is kept as a
 * note on a turn that is not flagged. Scoped by business, as flagTurn.
 */
export async function rateTurn(id: number, businessId: number, rating: "up" | "down", wrong?: string, words?: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const said = [wrong?.trim(), words?.trim()].filter(Boolean).join(": ");
  const note = rating === "down" ? `Thumbs down${said ? `: ${said}` : ""}` : "Thumbs up";
  const rows = await db.update(chatTraces)
    .set({ flaggedAt: rating === "down" ? new Date() : null, flagNote: note })
    .where(and(eq(chatTraces.id, id), eq(chatTraces.businessId, businessId)))
    .returning({ id: chatTraces.id });
  return rows.length > 0;
}
