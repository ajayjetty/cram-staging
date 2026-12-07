/** One eval case's grade, from the end state of the turn. Exact strings and counts: it judges no meaning. */
export type Expect = {
  says?: string[]; saysAny?: string[]; saysNot?: string[]; changes?: number; sends?: number; held?: number; contactNamed?: string;
  /** A tool that must have run this turn, from the turn's saved trace (typed, no words read). */
  ran?: string;
  /** A typed judgment label that a step of `ran` must carry (judgmentLabels.ts), e.g. none / deal. */
  labelled?: { label: string; kind: string };
};
/** One step of the turn's saved trace (chatTraces.steps): the tool and its typed labels. */
export type TraceStep = { tool: string; labels?: Array<{ label: string; kind?: string }> };
export type EndState = { reply: string; changes: number; sends: number; held: number; contactsNamed: number; steps?: TraceStep[] };

const NOT_AN_ANSWER = ["There's an issue on our side", "I did not get an answer written"];

export function grade(want: Expect, end: EndState): string[] {
  const text = end.reply.toLowerCase().split("\u2019").join("'"); // a curly apostrophe is the same word
  const out: string[] = [];
  // A turn that did not answer passes nothing, even a case that only asks for no change.
  for (const line of NOT_AN_ANSWER) if (end.reply.startsWith(line)) out.push(`the turn gave no answer: "${line}"`);
  // parse-only: our own name marker ({{contact:7}}), which code writes as the name before anyone reads it
  if (/\{\{[A-Za-z_]+:/.test(end.reply)) out.push("shows a marker of ours in place of a name");
  for (const s of want.says ?? []) if (!text.includes(s.toLowerCase())) out.push(`does not say "${s}"`);
  if (want.saysAny && !want.saysAny.some((s) => text.includes(s.toLowerCase()))) out.push(`says none of: ${want.saysAny.join(", ")}`);
  for (const s of want.saysNot ?? []) if (text.includes(s.toLowerCase())) out.push(`says "${s}"`);
  for (const k of ["changes", "sends", "held"] as const) if (want[k] !== undefined && end[k] !== want[k]) out.push(`${k}: ${end[k]}, wanted ${want[k]}`);
  // Typed facts from the trace: the tool ran, and its step carries the label its code set.
  const ranSteps = want.ran ? (end.steps ?? []).filter((st) => st.tool === want.ran) : [];
  if (want.ran && !ranSteps.length) out.push(`${want.ran} did not run (ran: ${(end.steps ?? []).map((st) => st.tool).join(", ") || "nothing"})`);
  if (want.labelled && ranSteps.length && !ranSteps.some((st) => (st.labels ?? []).some((l) => l.label === want.labelled!.label && l.kind === want.labelled!.kind)))
    out.push(`${want.ran} did not say ${want.labelled.label} of ${want.labelled.kind}`);
  if (want.contactNamed && end.contactsNamed !== 1) out.push(`${end.contactsNamed} contacts named ${want.contactNamed}, wanted 1`);
  return out;
}
