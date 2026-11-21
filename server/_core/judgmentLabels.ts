/**
 * EVERY JUDGMENT A TOOL RESULT CARRIES, AS A TYPED LABEL (the owner's general rule, 10-31: "any judgment in a reply ... must be the label
 * code returned in a tool result this turn"). The code that decides a judgment says it here, at its one door (match's groups, the cheapest
 * cost, a hold saved, a send gone, a letter out of date, ...), with the records it is about; the chat keeps them on the call's step
 * (chatRouter.ts LoopStep.labels) beside its text, so the reply check reads typed labels, never the tool's words.
 *
 * One store per tool call (AsyncLocalStorage, as turnPayload.ts): concurrent calls never see each other's labels. Outside a call (a key
 * run, a background job) nothing is collected and a label is dropped with no effect on the work.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The judgments a reply may state only when a tool result of the turn carries them. not_fit and not_on_file are each record's own verdict
 * where it is neither fit nor a near miss (match's not-fit and not-on-file groups, the owner's PLAN 11-02 step 5): a reply that calls such a
 * record a fit is checked against that record's own label, not against a fit label on another record. No reply phrase gives them.
 */
export const JUDGMENTS = ["fit", "near_miss", "cheapest", "meets_all", "ready", "held", "sent", "out_of_date", "confirmed", "none", "not_fit", "not_on_file"] as const;
export type Judgment = (typeof JUDGMENTS)[number];

/** One judgment code made, on the records it is about (a record's kind, #ids and names as stored; none when it is about the call as a whole). */
export type JudgmentLabel = { label: Judgment; kind?: string; ids?: number[]; names?: string[]; /** Each named record's gap as the deciding code wrote it, by the same place as names ("$0.50 over"); "" when none. */ gaps?: string[] };

const store = new AsyncLocalStorage<JudgmentLabel[]>();

/** Runs one tool call with its own labels; returns its result and the labels its code said. */
export async function withJudgmentLabels<T>(run: () => Promise<T>): Promise<{ result: T; labels: JudgmentLabel[] }> {
  const labels: JudgmentLabel[] = [];
  const result = await store.run(labels, run);
  return { result, labels };
}

/** Said by the code that decided it, with the records' names as stored (what a reply built from the labels says). Ids and names once each, in order. */
export function labelJudgment(label: Judgment, kind?: string, ids?: number[], names?: string[], gaps?: string[]): void {
  const at = store.getStore();
  if (!at) return;
  const own = ids ? Array.from(new Set(ids.filter((n) => Number.isInteger(n)))) : undefined;
  // Each name once, in order, with its own gap (the first one given with it).
  const pairs: Array<[string, string]> = [];
  (names ?? []).forEach((n, i) => { const name = n.trim(); if (name && !pairs.some(([m]) => m === name)) pairs.push([name, (gaps?.[i] ?? "").trim()]); });
  const named = pairs.map(([n]) => n);
  const gapped = pairs.some(([, g]) => g) ? pairs.map(([, g]) => g) : undefined;
  at.push({ label, ...(kind ? { kind } : {}), ...(own?.length ? { ids: own } : {}), ...(named.length ? { names: named } : {}), ...(gapped ? { gaps: gapped } : {}) });
}
