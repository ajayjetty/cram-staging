/**
 * EVERY COLUMN A RECORD CONTRACT NAMES IS IN THE LIVE TABLES, AND A VALUE READ FROM ANOTHER RECORD IS NEVER COUNTED AS A COLUMN (F4, the
 * realtor's 10-28 turn 19: "column r.party does not exist", 42703). A build check ($0, no database): fails with what it found.
 *  1. The cause: a contract's `reads` (a value read through its own SQL: a round of terms' party, a deal party's name) are listed as
 *     fields with column = their key (queryRecords.ts factsOf), and the count of the other fields on file named them as r."<key>". On a
 *     copy of live, 87 of 1,241 reads failed this way (rounds of terms 54, deals 32, deal parties 1); after, 0.
 *  2. Each column every contract names (each fact's, each money part's, its id) is in the live tables (drizzle/schema-live-columns.json,
 *     read from a copy of live by scripts/reads/schema-snapshot.mts), or made by a migration in drizzle/migrations not yet on that copy.
 * Not covered: SQL written by hand outside the contracts (each query_sql view, a hand-built read) is not parsed here; the sweep
 * scripts on a copy run every kind's read with no field chosen and with each field chosen alone.
 */
import { readFileSync, readdirSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");

// 1. The count of the other fields leaves reads out and counts each through its own SQL.
const qr = src("server/records/queryRecords.ts");
if (qr.indexOf("const others = facts.filter((f) => f.column && !shown.has(f.key) && f.key !== c.labelField && !c.reads?.[f.key]);") < 0) fails.push("F4: the count of the other fields on file names a value read from another record as a column");
if (qr.indexOf("const readOthers = Object.entries(c.reads ?? {}).filter(([k]) => !shown.has(k));") < 0 || qr.indexOf("sql`count(${r.sql})::int as ${ident(`q${i}`)}`") < 0) fails.push("F4: a value read from another record is not counted through its own SQL");

// 2. Every contract column is in the live tables or made by a migration.
await import("../server/verticalModule");
await import("../server/verticals/realestate/entities");
const { contractsMade } = await import("../server/entities/store");
const { getTableName } = await import("drizzle-orm");
const live = JSON.parse(src("drizzle/schema-live-columns.json")) as { tables: Record<string, string[]> };
// parse-only: the build check reading our own migration files for a column they make
const migrations = readdirSync("drizzle/migrations").filter((f) => f.endsWith(".sql")).map((f) => src(`drizzle/migrations/${f}`)).join("\n");
const nameOf = (c: unknown) => (c as { name?: string } | undefined)?.name;
let checked = 0;
const contracts = contractsMade();
for (const c of contracts) {
  if (!c.table) continue;
  const table = getTableName(c.table as never);
  const have = new Set(live.tables[table] ?? []);
  const named = [nameOf(c.idColumn), ...Object.values(c.facts as Record<string, Record<string, unknown>>).flatMap((f) => f.kind === "money" ? Object.values((f.columns ?? {}) as Record<string, unknown>).map(nameOf) : [nameOf(f.column)])].filter((x): x is string => !!x);
  for (const col of named) {
    checked++;
    if (have.has(col)) continue;
    // parse-only: our own migration text naming the table and the column
    if (migrations.indexOf(`"${table}"`) >= 0 && migrations.indexOf(`"${col}"`) >= 0) continue;
    fails.push(`F4: ${c.name} names "${table}"."${col}", which is in neither the live tables nor any migration`);
  }
}
if (contracts.length < 50 || checked < 1000) fails.push(`F4: only ${contracts.length} contracts and ${checked} columns were found to check`);

if (fails.length) { console.error(`check-f4-1028: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-f4-1028: ${checked} columns of ${contracts.length} contracts are in the live tables or a migration; a value read from another record is counted through its own SQL`);
process.exit(0);
