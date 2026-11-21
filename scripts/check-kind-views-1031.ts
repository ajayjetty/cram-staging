/**
 * EVERY FIELD OF A KIND IS ON ITS ANSWERS VIEW (build-1031 Rule 1B, Rule 1D: a read missing a registry field fails the build). For each
 * view whose rows are one kind (server/answers/kindViewSpecs.ts and each trade's, scripts/kindViewsAll.ts): each column a field of the kind's contract is bound to is read by
 * the view's hand-written SQL or generated beside it (server/answers/kindViewColumns.ts, written with migration 0202 by
 * scripts/gen-kind-views.ts). A field added to a contract and not on its view fails here until the generator is run again. No
 * database; the registry and the generated list only.
 */
import { getTableName } from "drizzle-orm";

const { KIND_VIEWS } = await import("./kindViewsAll");
const { KIND_VIEW_COLUMNS, KIND_VIEW_READS } = await import("../server/answers/kindViewColumns");
const missing: string[] = [];
let fields = 0;
for (const k of KIND_VIEWS) {
  const c = k.contract();
  const on = new Set([...(KIND_VIEW_READS[k.view] ?? []), ...(KIND_VIEW_COLUMNS[k.view] ?? []).map((x) => x.column)]);
  for (const b of c.bindings()) {
    const col = (b.column as unknown as { name: string }).name;
    const f = (c.facts as Record<string, { sensitive?: boolean; copyOf?: string }>)[b.fact];
    // A copy of another record's fact is shown by its home (Rule 5); a sensitive one is never written out.
    if (f?.sensitive || f?.copyOf) continue;
    fields++;
    if (!on.has(col)) missing.push(`${k.view}: ${c.name}.${b.field} (${getTableName(c.table as never)}.${col}) is on no column of the view; run scripts/gen-kind-views.ts`);
  }
}
console.log(`check-kind-views-1031: ${KIND_VIEWS.length} kind views, ${fields} fields of their kinds, ${missing.length} missing`);
for (const m of missing) console.log(`  ${m}`);
process.exit(missing.length ? 1 : 0);
