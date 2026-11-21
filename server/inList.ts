/**
 * A LIST OF IDS IN A STATEMENT AS ONE PARAMETER (10-22).
 *
 * drizzle's inArray(col, xs) writes `col in ($1, $2, ...)`: one parameter per value. postgres-js refuses a statement of
 * 65,534 parameters or more (MAX_PARAMETERS_EXCEEDED), so a read of a longer list never ran: a full-size account's
 * 130,351 listing cells, read through customOf, failed that way. inList writes `col = any($1)` and notInList `col <> all($1)`:
 * the whole list is ONE parameter, which Postgres types as an array of the left side's own type (the type each `in`
 * parameter had), so a list of any length is one statement with the same rows as `in` / `not in`. An empty list
 * matches no row (inList) and every row (notInList), as inArray and notInArray do.
 */
import { Column, is, sql, type SQL, type SQLWrapper } from "drizzle-orm";

/** Each value as the column writes it (its own encoder, as inArray binds each value), the list as one parameter. */
const asOne = (left: SQLWrapper, values: readonly unknown[]) =>
  sql.param(is(left, Column) ? values.map((v) => (v === null ? null : (left as Column).mapToDriverValue(v))) : [...values]);

/** `left = any($1)`: the row's value is one of the values (inArray, with the list as one parameter). */
export function inList(left: SQLWrapper, values: readonly unknown[]): SQL {
  return sql`${left} = any(${asOne(left, values)})`;
}

/** `left <> all($1)`: the row's value is none of the values (notInArray, with the list as one parameter). */
export function notInList(left: SQLWrapper, values: readonly unknown[]): SQL {
  return sql`${left} <> all(${asOne(left, values)})`;
}
