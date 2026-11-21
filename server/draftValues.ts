/**
 * A LIVING DRAFT'S BOUND FIGURES, READ FROM THE VIEWS EVERY TIME (the owner's spec 10-22, HORIZONTAL-ONE-WAY: "living content does not
 * store copied figures; it stores data_bindings and renders current values from the views every time it's viewed").
 *
 * Read through the same read-only path as Claude's own SQL (answers/querySql.ts: the role that may only SELECT the views of the
 * answers schema, the transaction scoped to ONE business, 5 seconds), and only what is bound: for each view the draft binds, one
 * SELECT of the bound columns of the bound rows, by id. No other query: the view, the columns and the id column are checked against
 * the database's own list of the views' columns first, and only then put in the statement, quoted. The business is always the one
 * the caller hands over, which for a public page is the business on the stored page record (draftPage.ts), never anything in the URL.
 * Shared code: it names no trade (the views are whatever the answers schema holds).
 */
import { ANSWER_SCHEMA, READER_ROLE, STATEMENT_TIMEOUT } from "./answers/querySql";
import type { BindingFormat } from "./entities/horizontal/draft";

/** One bound figure as it is kept (draftBindings). */
export type Binding = { marker: string; viewName: string; rowId: number; columnName: string; extrasKey?: string | null; format: BindingFormat };
/** One bound figure read: its value as the view holds it (null: not on file), and as it is written on the page. */
export type BoundValue = Binding & { value: unknown; shown: string | null; found: boolean };

/** A bound figure the views cannot answer: a view or column that is not there (the binding is refused before anything is saved). */
export type BindingFault = { marker: string; why: string };

/** The postgres.js transaction handle, as much of it as is used here. */
type Tx = { unsafe: (q: string, args?: unknown[]) => Promise<Array<Record<string, unknown>>> };

/** A name of ours, checked to be the database's own, put in a statement quoted. Pure. */
const quoted = (name: string): string => `"${name.split("\"").join("\"\"")}"`;

/** The views' columns, as the database lists them, for the views asked about: view -> its columns in order. */
async function columnsOf(tx: Tx, views: string[]): Promise<Map<string, string[]>> {
  const rows = await tx.unsafe(
    `SELECT table_name::text AS view, column_name::text AS col FROM information_schema.columns WHERE table_schema = $1 AND table_name = ANY($2::text[]) ORDER BY table_name, ordinal_position`,
    [ANSWER_SCHEMA, views]);
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const v = String(r.view);
    if (!out.has(v)) out.set(v, []);
    out.get(v)!.push(String(r.col));
  }
  return out;
}

/** A view's own id column: its first column, named <thing>_id (v_suites.suite_id, v_properties.property_id). Pure. */
function idColumnOf(cols: string[]): string | null {
  const first = cols[0] ?? "";
  // parse-only: our own views' column names (0097), never anyone's words
  return first.endsWith("_id") ? first : null;
}

/** The figure as it is written on a page. Null: not on file. Pure. */
export function shownValue(value: unknown, format: BindingFormat): string | null {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  if (format === "text") return String(value);
  if (format === "date") {
    const d = value instanceof Date ? value : new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (format === "money") return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/**
 * THE BOUND FIGURES OF ONE DRAFT, READ NOW, for one business: each binding's value and how it is written, or the faults of the
 * bindings the views cannot answer (a view or column that is not there). Read only; nothing is kept.
 */
export async function readBound(businessId: number, bindings: Binding[]): Promise<{ values: BoundValue[]; faults: BindingFault[] }> {
  if (!Number.isInteger(businessId) || businessId <= 0) throw new Error(`Refusing to scope the database to ${JSON.stringify(businessId)}`);
  if (!bindings.length) return { values: [], faults: [] };
  const { outsideScope } = await import("./tenant");
  return outsideScope(async () => {
    const { getSql } = await import("./db");
    const client = await getSql();
    if (!client) throw new Error("the database is not available just now");
    let answer: { values: BoundValue[]; faults: BindingFault[] } = { values: [], faults: [] };
    await (client as unknown as { begin: (fn: (tx: Tx) => Promise<unknown>) => Promise<unknown> }).begin(async (tx) => {
      // Our own text: read only, the reader's role, the business (a checked whole number), the timeout.
      await tx.unsafe(`SET TRANSACTION READ ONLY; SET LOCAL ROLE ${READER_ROLE}; SET LOCAL app.business_id = '${businessId}'; SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`);
      const views = Array.from(new Set(bindings.map((b) => b.viewName)));
      const cols = await columnsOf(tx, views);
      const faults: BindingFault[] = [];
      const values: BoundValue[] = [];
      for (const view of views) {
        const of = bindings.filter((b) => b.viewName === view);
        const have = cols.get(view);
        const idCol = have ? idColumnOf(have) : null;
        if (!have || !idCol) { for (const b of of) faults.push({ marker: b.marker, why: `there is no view ${view} to read it from (the views are in the schema sheet)` }); continue; }
        const ok = of.filter((b) => {
          if (have.indexOf(b.columnName) >= 0) return true;
          faults.push({ marker: b.marker, why: `${view} has no column ${b.columnName}` });
          return false;
        });
        if (!ok.length) continue;
        const wanted = Array.from(new Set(ok.map((b) => b.columnName)));
        const ids = Array.from(new Set(ok.map((b) => b.rowId)));
        const rows = await tx.unsafe(
          `SELECT ${quoted(idCol)}::int AS "__id", ${wanted.map(quoted).join(", ")} FROM ${ANSWER_SCHEMA}.${quoted(view)} WHERE ${quoted(idCol)} = ANY($1::int[])`,
          [ids]);
        const byId = new Map(rows.map((r) => [Number(r.__id), r] as const));
        for (const b of ok) {
          const row = byId.get(b.rowId);
          let value: unknown = row ? row[b.columnName] : null;
          // An extras column (jsonb): the key's own value ({key: {value, unit, raw}}).
          if (row && b.extrasKey) {
            const part = (value && typeof value === "object" ? (value as Record<string, unknown>)[b.extrasKey] : null) as Record<string, unknown> | null | undefined;
            value = part && typeof part === "object" ? part.value ?? null : null;
          }
          values.push({ ...b, value: value ?? null, shown: shownValue(value, b.format), found: !!row });
        }
      }
      answer = { values, faults };
      // Nothing is kept: the transaction is read only and ends here.
    });
    return answer;
  });
}
