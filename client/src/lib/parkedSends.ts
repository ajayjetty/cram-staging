/**
 * Which held sends a goal run has already collected.
 *
 * A run parks every bulk send it meets instead of stopping to ask, and hands them to the
 * owner together on the summary card. Several steps of one goal routinely decide the SAME
 * send is needed, "ask the guests for reviews" was reached from four different steps of
 * one goal, and the card offered the same eight people four times over. Four presses of
 * "Review & send" would have been four emails to each of those eight guests.
 *
 * So identity here is what a send actually DOES, not which step raised it: its kind, its
 * subject line, and exactly who it goes to. Two sends that differ in any of those are two
 * sends and both are kept.
 */
export type ParkedSend = {
  kind: string;
  title: string;
  recipients?: Array<{ id: number }>;
};

/** Stable identity for a held send. Recipient order must not make two copies look different. */
export function sendKey(c: ParkedSend): string {
  const to = (c.recipients ?? []).map((r) => r.id).sort((a, b) => a - b).join(",");
  return `${c.kind}|${c.title}|${to}`;
}

/** The incoming sends this run has not parked already, in the order they arrived. */
export function newParkedSends<T extends ParkedSend>(existing: T[], incoming: T[]): T[] {
  const seen = new Set(existing.map(sendKey));
  const out: T[] = [];
  for (const c of incoming) {
    const k = sendKey(c);
    if (seen.has(k)) continue; // also guards duplicates WITHIN one turn's batch
    seen.add(k);
    out.push(c);
  }
  return out;
}
