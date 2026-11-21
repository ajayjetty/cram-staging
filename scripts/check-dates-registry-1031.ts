/**
 * EVERY DATE OF THE REGISTRY KEEPS HOW EXACT IT WAS SAID (FIX3, the owner 10-31: each fix as a class, with a check that fails the build
 * when an instance is left out; the desk: "the registry declares every date field as a date with precision"). For every fact of kind
 * date on every contract:
 *   1. it declares its precision column (fact.date's `precision`), a column of the record's own table;
 *   2. exactly one fact of the record is bound to that column, a typed choice of DATE_PRECISIONS (defineEntity withPrecisions adds it);
 *   3. its form takes a period: a month passed as "2029-02" is accepted, not refused as no day.
 * Prints every date with its precision fact (the list the model-facing inputs move onto: check-dates-class-1031, bug lane) and each
 * finding; any finding fails the build. Reads the registry only: no database, no model call.
 */
import { getTableColumns, getTableName } from "drizzle-orm";

const { allContracts } = await import("../server/entities/registry");
const { DATE_PRECISIONS } = await import("../server/entities/datePrecision");
type F = { kind: string; column?: unknown; precision?: unknown; vocabulary?: readonly string[]; schema: { safeParse: (v: unknown) => { success: boolean } } };
const found: string[] = [];
const listed: string[] = [];
for (const c of await allContracts()) {
  const facts = c.facts as unknown as Record<string, F>;
  const table = getTableName(c.table as never);
  const cols = new Set(Object.values(getTableColumns(c.table as never)));
  for (const [k, f] of Object.entries(facts)) {
    if (f.kind !== "date") continue;
    const where = `${c.name}.${k}`;
    if (!f.precision) { found.push(`${where}: declares no precision column`); continue; }
    if (!cols.has(f.precision as never)) { found.push(`${where}: its precision column is not on ${table}`); continue; }
    const bound = Object.entries(facts).filter(([n, g]) => n !== k && g.column === f.precision);
    if (bound.length !== 1) { found.push(`${where}: ${bound.length} facts keep its precision, not one`); continue; }
    const [pn, pf] = bound[0];
    const vocab = pf.kind === "enum" ? pf.vocabulary ?? [] : [];
    if (DATE_PRECISIONS.some((p) => !vocab.includes(p))) found.push(`${where}: ${pn} is not a choice of every date precision`);
    if (!f.schema.safeParse("2029-02").success) found.push(`${where}: a month (2029-02) is refused`);
    listed.push(`${where}\t${table}.${(f.column as { name: string }).name}\t${pn}\t${(f.precision as { name: string }).name}${(f as { ahead?: true }).ahead ? "\tahead" : ""}`);
  }
}
console.log(`check-dates-registry-1031: ${listed.length} date(s) of the registry, each with its precision`);
if (process.argv.includes("--list")) console.log(listed.join("\n"));
for (const x of found) console.log(`  ${x}`);
if (found.length) { console.log(`check-dates-registry-1031: ${found.length} date(s) without a precision. FAIL`); process.exit(1); }
console.log("check-dates-registry-1031: PASS");
process.exit(0);
