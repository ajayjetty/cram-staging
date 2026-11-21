/**
 * What the owner is asked to approve.
 *
 * Only things that LEAVE. An email reaching a customer, a page going public, a send
 * arming itself to fire on Monday. Those are irreversible in the way that matters: the
 * recipient has already read it.
 *
 * Never an intermediate step. Approving the text extraction, the compliance scan or the
 * tax lookup would be asking somebody to supervise machinery they cannot judge, four
 * times per document, and the predictable result is that they stop reading the prompts
 * and start clicking yes. At that point the approval gate has become worse than no gate,
 * because everyone believes there is one.
 *
 * The list is closed on purpose. Adding a hold point should be a decision somebody defends, not a line somebody adds: for a
 * capability that decision is its declaration (server/capabilities/define.ts), whose band 3 (an outbound one held for his
 * yes, or a paid lookup) puts it here by its name as it is declared; the old reasons are each declaration's `why`. Only the
 * two holds that are no capability are written below. The startup check (scripts/boot-check.ts) refuses a start where this
 * set and the band 3 rows (shared/bands.ts) are not the same set.
 *
 * Out since 10-19, said plainly: publish_blog_post and build_review_wall were listed here and are band 2 drafts (since
 * before); what puts either in front of the public is publish_content, which is here.
 */
const NOT_CAPABILITIES = [
  /** The same, armed to fire at a future time. Scheduling IS the irreversible act. */
  "schedule_send",
  /** Copy going onto a page the public can read. */
  "publish_live_page",
];

const TERMINAL = new Set<string>(NOT_CAPABILITIES);

/** A capability that waits for his yes (band 3), put here by its name when it is declared (server/capabilities/define.ts). */
export function registerTerminalApproval(action: string): void {
  TERMINAL.add(action);
}

/** Every terminal approval: the two above and every capability declared to wait for his yes. */
export function terminalApprovals(): string[] {
  return Array.from(TERMINAL);
}

export type TerminalApproval = string;

export function isTerminalApproval(kind: string): kind is TerminalApproval {
  // parse-only: a typed approval kind
  return TERMINAL.has(kind);
}
