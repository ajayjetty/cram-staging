/** One eval case's grade, from the end state of the turn. Exact strings and counts: it judges no meaning. */
export type Expect = { says?: string[]; saysAny?: string[]; saysNot?: string[]; changes?: number; sends?: number; held?: number; contactNamed?: string };
export type EndState = { reply: string; changes: number; sends: number; held: number; contactsNamed: number };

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
  if (want.contactNamed && end.contactsNamed !== 1) out.push(`${end.contactsNamed} contacts named ${want.contactNamed}, wanted 1`);
  return out;
}
