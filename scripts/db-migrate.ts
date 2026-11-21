/**
 * Applying migrations.
 *
 *   npx tsx scripts/db-migrate.ts           apply whatever has not run
 *   npx tsx scripts/db-migrate.ts --status  show what has run, change nothing
 *
 * NAMED ONLY (L102b, the desk's G, 10-23): a journal entry with "byName": true (a one-time change to his data, such as
 * 0138_broker_kept_apart) is passed over by a plain run and by --status, said as held; it runs only by its name, --only <tag>,
 * so the push day's order (its count first, a backup, then it) holds whatever plain run comes before.
 *
 * Two rules this exists to enforce.
 *
 * NEVER `drizzle-kit push`. Push compares the schema file to the live database and works
 * out the change itself, which is how a colleague's column gets dropped for the crime of
 * not being in our file. A migration applies exactly what is written in it and nothing
 * else.
 *
 * The BASELINE is marked, not run. `0000_baseline.sql` describes the whole schema as it
 * stood when migrations were introduced. Both existing databases already look like that,
 * so running it would fail on the first CREATE TABLE. It is therefore recorded as applied
 * without executing, and `0001_reconcile.sql` is the one that actually runs: it is
 * idempotent, so it creates whatever a database is missing and does nothing where it is
 * already current.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";

const FOLDER = "drizzle/migrations";
/** Marked as applied rather than executed, because both databases predate it. */
const BASELINE = "0000_baseline";

type Entry = { idx: number; when: number; tag: string; breakpoints: boolean; /** Runs only by its name (--only). */ byName?: boolean };

const hashOf = (tag: string) =>
  createHash("sha256").update(readFileSync(`${FOLDER}/${tag}.sql`).toString()).digest("hex");

const statusOnly = process.argv.includes("--status");

(async () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required.");
  // A notice ("policy does not exist, skipping") is said in one plain line, not dumped as an object.
  const sql = postgres(url, {
    prepare: false, ssl: url.includes("localhost") || url.includes("127.0.0.1") || process.env.DATABASE_SSL === "false" ? undefined : { rejectUnauthorized: false }, max: 1,
    onnotice: (n) => console.log(`    note: ${n.message}`),
  });

  const journal = JSON.parse(readFileSync(`${FOLDER}/meta/_journal.json`).toString()) as { entries: Entry[] };

  await sql`CREATE SCHEMA IF NOT EXISTS drizzle`;
  await sql`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
    id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`;

  const applied = await sql<Array<{ hash: string }>>`SELECT hash FROM drizzle.__drizzle_migrations`;
  const seen = new Set(applied.map((r) => r.hash));

  // A database with tables but no migration history predates this system. Its baseline is
  // already true, so it is recorded rather than executed.
  const tables = await sql<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
  const preexisting = (tables[0]?.n ?? 0) > 0;

  console.log(`database has ${tables[0]?.n ?? 0} tables | ${seen.size} migration(s) already recorded\n`);

  // --only <tag>: that one migration and no other (10-18: production has 0030-0041 applied by hand, unrecorded,
  // and 0037 deliberately not at all, so a plain run would run them again).
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
  if (only && !journal.entries.some((e) => e.tag === only)) throw new Error(`No migration named ${only} in the journal.`);
  for (const entry of journal.entries) {
    if (only && entry.tag !== only) continue;
    const hash = hashOf(entry.tag);
    if (seen.has(hash)) { console.log(`  skip    ${entry.tag}  (already applied)`); continue; }
    if (entry.byName && only !== entry.tag) { console.log(`  hold    ${entry.tag}  (runs only by its name: --only ${entry.tag})`); continue; }

    const isBaselineOnExisting = entry.tag === BASELINE && preexisting;
    if (statusOnly) {
      console.log(`  ${isBaselineOnExisting ? "would MARK" : "would RUN "} ${entry.tag}`);
      continue;
    }

    if (isBaselineOnExisting) {
      await sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${hash}, ${entry.when})`;
      console.log(`  mark    ${entry.tag}  (database predates migrations; recorded, not executed)`);
      continue;
    }

    const text = readFileSync(`${FOLDER}/${entry.tag}.sql`).toString();
    const statements = text.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
    console.log(`  run     ${entry.tag}  (${statements.length} statement block(s))`);
    // One transaction per migration: a half-applied schema change is the worst outcome
    // available, worse than a failure that leaves everything as it was.
    await sql.begin(async (tx) => {
      for (const stmt of statements) await tx.unsafe(stmt);
      await tx`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${hash}, ${entry.when})`;
    });
  }

  console.log(statusOnly ? "\nnothing was changed." : "\ndone.");
  await sql.end();
  process.exit(0);
})().catch((e) => {
  console.error("\nmigration failed, nothing was left half applied:", e?.message ?? e);
  process.exit(1);
});
