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



/** A field generated onto a kind view: its view column, its fact, and the table column it reads. */
export type KindViewColumn = { name: string; fact: string; column: string };

/** A field key as a view column's name: its words in lower case, joined by "_" (gradeDoorCount: grade_door_count). Pure. */
export function columnNameOf(key: string): string {
  let out = "";
  for (const ch of key) out += ch >= "A" && ch <= "Z" ? `_${ch.toLowerCase()}` : ch;
  return out;
}





/** The sheet's lines for the fields generated onto a view (the same list the migration made), each from its contract by the sheet's own fromFact. */
function kindSheetColumns(k: KindView, fromFact: (c: EntityContract, key: string, name: string) => SheetColumn): SheetColumn[] {
  return (KIND_VIEW_COLUMNS[k.view] ?? []).map((c) => fromFact(k.contract(), c.fact, c.name));
}

/** Each sheet of a kind view with the generated fields after its own lines, in the view's own column order. Pure. */
export function withKindColumns(sheets: ViewSheet[], kinds: KindView[], fromFact: (c: EntityContract, key: string, name: string) => SheetColumn): ViewSheet[] {
  return sheets.map((s) => { const k = kinds.find((x) => x.view === s.view); return k ? { ...s, columns: [...s.columns, ...kindSheetColumns(k, fromFact)] } : s; });
}
