// Splitting the reply is pure string work, and it lives apart from the renderer on
// purpose: importing the component pulls in Streamdown -> katex CSS, which a node test
// environment cannot load. The logic that decides what the crew CONCLUDED is exactly the
// part that must stay testable.
/** Split a markdown reply into its verdict, its middle, and its closing recommendation. */
export function splitReply(md: string): { verdict: string; body: string; so: string } {
  const text = (md ?? "").trim();
  if (!text) return { verdict: "", body: "", so: "" };

  const lines = text.split(/\r?\n/);
  // The verdict is the first non-empty, non-bullet, non-heading line. A reply that opens
  // straight into a list has no verdict, and inventing one from the first bullet would
  // promote a finding into a conclusion.
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const first = (lines[i] ?? "").trim();
  // parse-only: markdown syntax (a bullet, a numbered item or a heading), never a word.
  const isListy = /^([-*+]|\d+\.|#{1,6})\s/.test(first);
  const verdict = isListy ? "" : first;
  const rest = (isListy ? lines.slice(i) : lines.slice(i + 1)).join("\n").trim();

  // No closing line is lifted out as "the recommendation" by its opening word ("So,"): that was code
  // reading the crew's words to decide what it concluded (rule 14, 10-16). The whole rest is the body.
  return { verdict, body: rest, so: "" };
}
