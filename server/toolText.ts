/**
 * HOW LONG ONE TOOL ANSWER IS, AND A PAGE OF ROWS THAT FITS IT (cost-1028, the owner's yes 10-27 for this line of rule 1: the realtor's turn
 * 4 read one answer of 52,731 characters whole, and every later round of the turn carried it). A list of rows over TOOL_TEXT_CAP comes back as
 * its first rows that fit, with the total and where the next page starts: nothing is lost, every row stays reachable by its offset. An
 * answer that is not a list of rows is still read whole, its length warned (chatRouter.ts forTheModel).
 */
export const TOOL_TEXT_CAP = 14000;

/** The most rows, at least one, whose answer (render(k): the answer with its first k rows) is within the cap; all of them when all fit. Pure. */
export function rowsThatFit(count: number, render: (k: number) => string, cap = TOOL_TEXT_CAP): number {
  if (count <= 1 || render(count).length <= cap) return count;
  let lo = 1, hi = count - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (render(mid).length <= cap) lo = mid; else hi = mid - 1;
  }
  return lo;
}
