/**
 * A RECORD ON ONE LINE, AS EVERY CARD, LIST AND PANEL LINE SAYS IT (L110, the owner's screen 10-23, rule 9): each fact with a
 * value, by its label, in the order the display gives (figures first), "base rate: $2.95/SF/mo NNN · their offer"; a value
 * said whole (a choice's own words) without its label. Never what the record does not state: that is the record whole,
 * opened. The one place this line is made: the server's cards (server/entities/display.ts displayLine) and the web's lines
 * (client/src/lib/recordWhole.ts wholeLine) both call it; the phone shows the server's lines as sent. Pure.
 */
export type StatedFact = { label: string; value: string };

export function recordLine(stated: ReadonlyArray<StatedFact> | null | undefined): string {
  return (stated ?? []).map((e) => (e.label ? `${e.label}: ${e.value}` : e.value)).join(" · ");
}
