/**
 * A LIST OF RECORDS PRINTED UNDER THE ANSWER BY CODE (plan 11-03, item 2.3; the owner 11-03: a live reply said "a deal not on file" for a
 * deal on file and named three deals by their client person). What a read found, as its code built it: a list of records (each one line,
 * made from its row by the registry: records/renderRecords.ts printFound), or a tool's own answer about records (a view, a summary, a
 * comparison), line by line. Claude writes no record line. The lines go in the message's words (routers.ts finishTurn), so web and phone
 * show them as written, and the message keeps the records by #id (metadata.printed).
 */
export type PrintedList = {
  /** The kind of record it is about (a registry kind, or the tool's own subject). */
  kind: string;
  /** The records it holds, by #id. With `noun`, one per line, in the lines' order. */
  ids: number[];
  /** The lines as built. With `noun`, one per record; without, the answer's own lines, printed as they are. */
  lines: string[];
  /** A list of records: what one record and several are called ("deal", "deals"). It is printed as how many, then one bullet a record. */
  noun?: { one: string; many: string };
};

/** One record's line: its name, then its cells, each after " · ". Pure. */
export const printedLine = (r: { name: string; cells: string[] }): string => [r.name, ...r.cells].join(" · ");

/** The list as printed in the message: a list of records as how many, then one line per record; any other answer as its lines. Pure. */
export function printedText(p: PrintedList): string {
  if (!p.noun) return p.lines.join("\n");
  const n = p.lines.length;
  return [`${n.toLocaleString("en-US")} ${n === 1 ? p.noun.one : p.noun.many}:`, ...p.lines.map((l) => `- ${l}`)].join("\n");
}
