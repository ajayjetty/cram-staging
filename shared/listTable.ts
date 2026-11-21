/**
 * A LIST'S TABLE, SORTED AND AS A SPREADSHEET (shared/cards.ts ListTable; the owner's test, 10-18). Pure, for the web; the
 * phone keeps the same two rules in its own card code (rule 10).
 */
import type { ListTable } from "./cards";

/** The rows sorted by one column (-1: the name), up or down; a cell with nothing stated always last. Pure. */
export function sortedRows(t: ListTable, col: number, up: boolean): ListTable["rows"] {
  const key = (r: ListTable["rows"][number]) => (col < 0 ? r.name : r.cells[col]?.sort ?? null);
  return [...t.rows].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en-US", { numeric: true, sensitivity: "base" });
    return up ? d : -d;
  });
}

/** One spreadsheet cell, quoted when it must be. */
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.split("\"").join("\"\"")}"` : v); // parse-only: CSV quoting of a cell

/** What he added on a record, as one column's heading. */
const ADDED = "fields you added";

/** What says a missing value, everywhere a record is shown: the table, its spreadsheet, the record whole (server display.ts). */
export const NOT_STATED = "not stated";

/**
 * The whole list as a spreadsheet: the table's own columns first (its name, then each column as the table shows it, each cell
 * its text as shown, "not stated" included: a fact not on file is never a blank that reads as "no"), then every other fact
 * any row states, each by its label: "not stated" for a row that lists it so, empty for a row that has no such fact. Pure.
 */
export function tableCsv(t: ListTable): string {
  const shown = new Set([t.name, ...t.columns.map((c) => c.label)]);
  const more: string[] = [];
  for (const r of t.rows) for (const w of r.whole) {
    const label = w.label || ADDED;
    if (!shown.has(label) && more.indexOf(label) < 0) more.push(label);
  }
  const head = [t.name, ...t.columns.map((c) => c.label), ...more];
  const lines = t.rows.map((r) => {
    const byLabel = new Map<string, string>();
    for (const w of r.whole) {
      const label = w.label || ADDED;
      byLabel.set(label, byLabel.has(label) ? `${byLabel.get(label)}; ${w.value}` : w.value);
    }
    const unstated = new Set(r.notStated);
    return [r.name, ...r.cells.map((c) => c.text), ...more.map((m) => byLabel.get(m) ?? (unstated.has(m) ? NOT_STATED : ""))];
  });
  return [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
}
