/**
 * THE ANSWERS VIEWS OF ONE KIND, COMPLETE FROM THE REGISTRY (build-1031 Rule 1B, the owner's brief 10-30: "views ... are GENERATED
 * from it ... one complete read per kind"). A view whose rows are one record kind (v_suites a listing, v_properties a building,
 * v_contacts a contact, v_tenancies a tenancy) carries every field of that kind: the columns its hand-written SQL already works out
 * (kept, by the same names, as answers_hand.<view>, a schema query_sql cannot read) and, beside them, each field of the kind's contract that SQL does not read, generated
 * here by the field's own column and named by its key (gradeDoorCount: grade_door_count). One spec makes both the view's SQL
 * (migration 0202, written by scripts/gen-kind-views.ts) and the sheet's columns (fromFact: the contract's own label, unit and line),
 * so the view and the sheet cannot say different things; scripts/check-kind-views-1031.ts fails when a field of a kind is in neither.
 * A view over several kinds (v_contact_roles, v_reports, v_extra_keys, v_pages, v_knowledge) is a view of relations, not of a kind,
 * and is not generated here. Pure: no database.
 */
import type { EntityContract } from "../entities/defineEntity";
import type { SheetColumn, ViewSheet } from "./sheet";
import { KIND_VIEW_COLUMNS } from "./kindViewColumns";

/** A view whose rows are one kind: the kind's contract, and the view's column holding each row's record id. */
export type KindView = { view: string; contract: () => EntityContract; idColumn: string };

/**
 * A VIEW OF A RELATION OR A TALLY, DECLARED (build-1031, the desk 10-30, ruling (b)): its rows are no record, so it carries no record's id;
 * each row is linked by its own key, the view's own columns named here, and each record that key names has its complete read through
 * query_records. check-registry-1031 holds that each declared key is a column of the view; a view not declared here carries the id of
 * every record it reads.
 */
export const AGGREGATE_VIEWS: Record<string, { key: string[]; why: string }> = {
  "answers.v_extra_keys": { key: ["entity", "key"], why: "one row per extras key per kind of record, a tally of the keys; each record is read whole by query_records" },
  "answers.v_reports": { key: ["document_id"], why: "one row per report, its figures tallied over the listings it printed; the report is read whole by its #id" },
};

/** A field generated onto a kind view: its view column, its fact, and the table column it reads. */
export type KindViewColumn = { name: string; fact: string; column: string };

/** A field key as a view column's name: its words in lower case, joined by "_" (gradeDoorCount: grade_door_count). Pure. */
export function columnNameOf(key: string): string {
  let out = "";
  for (const ch of key) out += ch >= "A" && ch <= "Z" ? `_${ch.toLowerCase()}` : ch;
  return out;
}

/**
 * The fields of the kind a view must add: every fact bound to a column of the kind's own table that the hand-written SQL does not
 * read, except a fact the contract marks sensitive (never written out). `used`: the table's columns that SQL reads; `taken`: the
 * view's column names already. A name taken already is the field's name with "_of_<kind>" after it. Pure.
 */
export function kindColumnsToAdd(contract: EntityContract, used: ReadonlySet<string>, taken: ReadonlySet<string>, before: readonly KindViewColumn[] = []): KindViewColumn[] {
  // A VIEW ONLY GROWS (Postgres replaces a view only with its columns kept, in order): every field generated before stays where it is, and
  // a new one is added after them. A field declared a copy of another record's (Rule 5, copyOf) is shown by its home, not added.
  const out: KindViewColumn[] = [...before];
  const seen = new Set<string>(before.map((c) => c.column));
  for (const b of contract.bindings()) {
    const column = (b.column as unknown as { name: string }).name;
    const f = (contract.facts as Record<string, { sensitive?: boolean; copyOf?: string }>)[b.fact];
    if (used.has(column) || seen.has(column) || f?.sensitive || f?.copyOf) continue;
    seen.add(column);
    const plain = columnNameOf(b.field);
    out.push({ name: taken.has(plain) ? `${plain}_of_${columnNameOf(contract.name)}` : plain, fact: b.fact, column });
  }
  return out;
}

/** The view's SQL: its hand-written columns as they are, then every field generated for it, joined on the row's id. Pure. */
export function kindViewSql(k: KindView, table: string, columns: KindViewColumn[]): string {
  const added = columns.map((c) => `r."${c.column}" AS ${c.name}`);
  return [
    `CREATE OR REPLACE VIEW answers.${k.view} AS`,
    `SELECT h.*${added.length ? `, ${added.join(", ")}` : ""}`,
    `FROM answers_hand.${k.view} h LEFT JOIN "${table}" r ON r."id" = h.${k.idColumn};`,
  ].join("\n");
}

/** The sheet's lines for the fields generated onto a view (the same list the migration made), each from its contract by the sheet's own fromFact. */
export function kindSheetColumns(k: KindView, fromFact: (c: EntityContract, key: string, name: string) => SheetColumn): SheetColumn[] {
  return (KIND_VIEW_COLUMNS[k.view] ?? []).map((c) => fromFact(k.contract(), c.fact, c.name));
}

/** Each sheet of a kind view with the generated fields after its own lines, in the view's own column order. Pure. */
export function withKindColumns(sheets: ViewSheet[], kinds: KindView[], fromFact: (c: EntityContract, key: string, name: string) => SheetColumn): ViewSheet[] {
  return sheets.map((s) => { const k = kinds.find((x) => x.view === s.view); return k ? { ...s, columns: [...s.columns, ...kindSheetColumns(k, fromFact)] } : s; });
}
