/**
 * THE KIND OF RECORD A TASK ROW KEEPS (g10a, the owner's go 10-17). Some work is kept as one task row with its
 * record on it: a lead, a closing, a vacancy's leasing, the signatures on a deal. Its kind is a typed column,
 * `tasks.recordKind`, set on insert by the code that makes the row, and its values are typed columns of the task and
 * child tables of their own (G3.5, step 6; migration 0048_task_values); only a column map's is still `tasks.record`
 * (jsonb), read by recordOf below (verticals/realestate/columnMaps.ts). Every
 * reader finds its rows by that kind (and the typed ids inside the record), never by the title: the title is what
 * he reads and may rename, and a renamed row is still the same record.
 *
 * Before this, each kind was found by its title's first words ("Lead: ", "Closing: "); a task renamed by hand
 * dropped out of its reader, and the next save made a second row. The old rows are given their kind and their
 * record once, by drizzle/pending/g10a-taskkind.sql.
 */

// ONE VOCABULARY (G3.5): the kinds and the private ones are the task's own, defined once in taskVocabulary.ts.
export { RECORD_KINDS, PRIVATE_RECORD_KINDS, type RecordKind } from "./entities/horizontal/taskVocabulary";

/**
 * A record row's value, as its reader reads it: its own copy, so a reader that changes it never changes the record
 * as read. Null when the row has none. Read only for a column map (columnMaps.ts), the one kind kept as JSON. Pure.
 */
export function recordOf<T>(row: { record?: unknown }, key: string): T | null {
  const r = row.record;
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const v = (r as Record<string, unknown>)[key];
  return v == null ? null : (structuredClone(v) as T);
}
