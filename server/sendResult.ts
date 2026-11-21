/**
 * A SEND OR WRITE TOOL'S RESULT AS DATA (plan 11-03, items 2.5 S5, 2.6 S1, 2.7 G0; DECISIONS 1ar), in the one shape of
 * server/capabilities/result.ts (toolResult, resultForModel): the answer printed by code, then one JSON line {"data":...,"next":[...]},
 * the typed facts of what happened (a `why` is a typed value, never a sentence) and the next steps as data. No sentence tells Claude
 * what to say or do. Two wrappers for the results these tools return as text, so nothing here makes a shape of its own.
 */
import { resultForModel, toolResult, type NextStep } from "./capabilities/result";

export type { NextStep };

/** A result as the model reads it: the answer, then its JSON line (result.ts resultForModel). Pure. */
export const resultText = (answer: string, data: Record<string, unknown>, next: NextStep[] = []): string =>
  resultForModel(toolResult({ answer, data, next }));

/** The JSON line alone, for facts that follow an answer printed above them (result.ts resultForModel's line). Pure. */
export const resultLine = (data: Record<string, unknown>, next: NextStep[] = []): string =>
  resultForModel(toolResult({ answer: "", data, next })).slice(1);
