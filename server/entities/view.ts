/**
 * A NAMED VIEW OF A CONTRACT'S RECORDS (step reads2, 10-19): a read a screen needs in a shape of its own, kept on the
 * contract instead of written by hand beside it. The account row (the business with its hours lines and weekly learnings
 * from their child rows, businessRow.ts) and the uploads list without each file's text (Bug 284) are views.
 *
 * A view names the columns it reads, and a column its contract leaves unread (defineEntity `unread`, the store's
 * readColumns) or the view itself leaves out (`leaveOut`: a file's extracted text, up to 600,000 characters) can never be
 * one of them: checked when the view is made, so the server does not start with a view that would load it. Beside the
 * columns a view may read SQL of the same row (the first 200 characters of a text, a child table's rows aggregated).
 *
 * Its reads: this business's records (`rows`, `first`), its own rows of the table (the contract's scope) and none taken off,
 * as the store reads; `where`: the caller's own conditions on the same table. A read across accounts (`acrossAccounts`,
 * `firstAcrossAccounts`) is only for a function declared in crossAccountReads.ts with its reason: the build check
 * (scripts/hand-reads.mjs) fails on one anywhere else. A read that cannot be made throws (never "none").
 */
import { and, Column, eq, is, type SQL } from "drizzle-orm";
import type { SelectResultFields } from "drizzle-orm/query-builders/select.types";
import { crossAccountDb, getDb } from "../db";
import type { EntityContract } from "./defineEntity";
import type { Col } from "./facts";

type Selection = Record<string, unknown>;

export type ViewSpec<S extends Selection, T> = {
  /** What it is called in a fault ("account", "uploads list"). */
  name: string;
  /** The columns and SQL of one row it reads. */
  select: S;
  /** Columns of the contract's table this view never reads (a file's text): refused in `select` when the view is made. */
  leaveOut?: Col[];
  /** Its order; none: the database's own, as the reads it replaced. */
  order?: () => SQL[];
  /** One row read, as its readers take it. Pure. */
  shape: (row: SelectResultFields<S>) => T;
};

export function entityView<S extends Selection, T>(c: EntityContract, spec: ViewSpec<S, T>) {
  const readable = new Set<unknown>(Object.values(c.readColumns));
  for (const col of spec.leaveOut ?? []) readable.delete(col);
  for (const [key, v] of Object.entries(spec.select)) {
    if (is(v, Column) && !readable.has(v)) throw new Error(`entity view ${c.name} ${spec.name}: ${key} is a column this view leaves unread`);
  }
  const table = c.table as never;

  async function read(conds: Array<SQL | undefined>, limit?: number, across = false): Promise<T[]> {
    // A read across accounts is declared as one (crossAccountReads.ts), so it is not a forgotten scope.
    const db = across ? await crossAccountDb() : await getDb();
    if (!db) throw new Error("Database not available");
    const base = db.select(spec.select as never).from(table).where(and(...conds));
    const ordered = spec.order ? base.orderBy(...spec.order()) : base;
    const rows = (await (limit ? ordered.limit(limit) : ordered)) as unknown as Array<SelectResultFields<S>>;
    return rows.map(spec.shape);
  }

  return {
    contract: c,
    name: spec.name,
    /** This business's records in the view, in its order. `where`: the caller's own conditions on the contract's table. */
    rows: (businessId: number, where: SQL[] = []): Promise<T[]> => read([eq(c.tenantColumn, businessId), c.where(), ...where]),
    /** This business's first record in the view; undefined when none is on file. */
    first: async (businessId: number, where: SQL[] = []): Promise<T | undefined> => (await read([eq(c.tenantColumn, businessId), c.where(), ...where], 1))[0],
    /** Records of every account matching the caller's conditions. Only in a function declared in crossAccountReads.ts. */
    acrossAccounts: (where: SQL[] = []): Promise<T[]> => read([c.where(), ...where], undefined, true),
    /** The first record of any account matching the caller's conditions. Only in a function declared in crossAccountReads.ts. */
    firstAcrossAccounts: async (where: SQL[]): Promise<T | undefined> => (await read([c.where(), ...where], 1, true))[0],
  };
}

