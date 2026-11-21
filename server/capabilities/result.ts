/**
 * THE ONE RESULT EVERY JOB'S TOOL RETURNS (plan 11-03, batch A; DECISIONS 1ar; MASTER (2): tool results are generated, never
 * handwritten): the answer the user reads, printed by code; the typed facts of what happened, by registry name; and the next steps as
 * data, each a job on 2.2's generated job list. No sentence tells Claude what to say or do next: what follows is in `next`.
 *
 * The screen shows `answer` only. The model reads resultForModel: the answer, then one JSON line with `data` and `next`.
 */

/** One next step: a job on the job list, the record kind it acts on (change_a_record, read_records), its records by fact name, its typed values. */
export type NextStep = { job: string; kind?: string; ids?: Record<string, number>; args?: Record<string, unknown> };

export type ToolResult = { answer: string; data: Record<string, unknown>; next: NextStep[] };

/** A job's result: its answer, its typed facts (a `why` inside is a typed value, never a sentence), its next steps. Pure. */
export function toolResult(r: { answer: string; data?: Record<string, unknown>; next?: NextStep[] }): ToolResult {
  return { answer: r.answer, data: r.data ?? {}, next: r.next ?? [] };
}

/** How a result's JSON line starts, our own fixed form: what never reaches his screen (chatRouter.ts forTheOwner). */
export const RESULT_LINE_START = '{"data":';

/** What the model reads for a result: the answer as printed, then one JSON line {"data":...,"next":[...]}. Pure. */
export function resultForModel(r: ToolResult): string {
  return `${r.answer}\n${JSON.stringify({ data: r.data, next: r.next })}`;
}

/** Whether a value a run returned is a ToolResult (typed fields, not words). Pure. */
export function isToolResult(v: unknown): v is ToolResult {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.answer === "string" && !!o.data && typeof o.data === "object" && Array.isArray(o.next);
}
