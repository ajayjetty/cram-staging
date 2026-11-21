/**
 * ONE RECORD WHOLE, AS THE SERVER SENDS IT (server/entities/displayLinks.ts shownOf; display.ts displayOf): every fact its
 * contract shows, each by its label and said by its type ("7,500 SF", "$4.25/SF/mo NNN", "yes"), links by the linked
 * record's name, then what it does not state. The screen lists these lines as sent and picks none (the owner's order,
 * 10-20, rule 1); the phone lists the same (rule 10).
 */
import { recordLine } from "@shared/recordLine";
export type RecordShown = { stated: Array<{ label: string; value: string }>; notStated: string[]; /** The record's card, the line a list shows for it (each cell with a value, by its label). */ card?: Array<{ label: string; text: string }> };

/** The record whole as a panel's rows: each fact by its label, then one row naming what is not stated. Pure. */
export function wholeRows(s: RecordShown | null | undefined): Array<{ name: string; meta?: string }> {
  if (!s) return [];
  return [
    ...s.stated.map((x) => ({ name: x.label, meta: x.value })),
    ...(s.notStated.length ? [{ name: "Not stated", meta: s.notStated.join(", ") }] : []),
  ];
}

/**
 * A record on a list's or a panel's line, as the server's displayLine says it: each fact with a value, "label: value · ...";
 * never what it does not state (L110, rule 9: that is the record whole, opened, wholeRows). Pure.
 */
export function wholeLine(s: RecordShown | null | undefined): string {
  return recordLine(s?.stated);
}

/** The record's card as a list's summary line ("warehouse · 7,500 SF · Austin"): the contract's card cells with a value. Pure. */
export function cardLine(s: RecordShown | null | undefined): string {
  return (s?.card ?? []).map((x) => x.text).join(" · ");
}
