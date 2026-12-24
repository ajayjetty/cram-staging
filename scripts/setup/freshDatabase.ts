/**
 * A NEW, EMPTY DATABASE MADE READY FOR CRAM.
 *
 * The migration files in drizzle/migrations describe how an older database was changed step by step; a new database
 * cannot be built by running them in order. So a new database is built the way the tests build theirs:
 *
 *  1. every table, straight from drizzle/schema.ts (drizzle-kit's own generator);
 *  2. the two search columns the schema file cannot express, and their indexes;
 *  3. the wall between accounts (the role, its grants, the functions and every row rule) and the read-only views, read
 *     from the migration files in order;
 *  4. the record of migrations, marked as applied, so `pnpm db:migrate` later runs only what is new.
 *
 * It needs the `vector` and `pg_trgm` extensions (the compose file's database image has both).
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

/** One statement at a time; a `$$ ... $$` body is kept whole. */
export function statementsOf(sql: string): string[] {
  const out: string[] = []; let cur = ""; let inBody = false;
  for (const raw of sql.split(/\r?\n/)) {
    const line = inBody ? raw : raw.replace(/--.*$/, "");
    if (!line.trim() && !inBody) continue;
    cur += `${line}\n`;
    inBody = (cur.split("$$").length - 1) % 2 === 1;
    if (!inBody && line.trimEnd().endsWith(";")) { out.push(cur.trim()); cur = ""; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** The statements of a migration that build the wall between accounts. */
export const WALL = /^(DO \$\$\s*BEGIN\s*CREATE ROLE|GRANT |ALTER DEFAULT PRIVILEGES|CREATE OR REPLACE FUNCTION (current_business_id|tenant_)|ALTER TABLE "[^"]+" (ENABLE|FORCE) ROW LEVEL SECURITY|DROP POLICY|CREATE POLICY)/;

/**
 * The other things only the migration files make: the schema of read-only views the answers are read from, the views
 * themselves (the latest wording of each wins, since they are applied in order), helper functions, and who may read what.
 */
export const VIEWS = /^(CREATE SCHEMA|CREATE( OR REPLACE)? VIEW|DROP VIEW|ALTER VIEW|COMMENT ON VIEW|CREATE( OR REPLACE)? FUNCTION|REVOKE )/;

export type Run = (sql: string, params?: unknown[]) => Promise<unknown>;

/** Whether this database already has Cram's tables. */
export async function isBuilt(query: (sql: string) => Promise<Array<Record<string, unknown>>>): Promise<boolean> {
  const r = await query(`select 1 as yes from information_schema.tables where table_schema = 'public' and table_name = 'businesses'`);
  return r.length > 0;
}

export async function buildFreshDatabase(run: Run, say: (line: string) => void = () => {}): Promise<{ tables: number; wall: number; passedOver: number }> {
  await run("CREATE EXTENSION IF NOT EXISTS vector");
  await run("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  // drizzle-kit's generator adds helpers to Array.prototype; they are taken off again so nothing else sees them.
  const arrayKeys = new Set(Object.keys(Array.prototype));
  const { generateDrizzleJson, generateMigration } = createRequire(import.meta.url)("drizzle-kit/api") as {
    generateDrizzleJson: (schema: unknown) => unknown; generateMigration: (from: unknown, to: unknown) => Promise<string[]>;
  };
  const schema = await import("../../drizzle/schema");
  const ddl = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const k of Object.keys(Array.prototype)) if (!arrayKeys.has(k)) delete (Array.prototype as unknown as Record<string, unknown>)[k];
  for (const s of ddl) await run(s);
  say(`tables made: ${ddl.filter((s) => /^CREATE TABLE/i.test(s)).length}`);
  await run(`ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "embedding" vector(1536)`);
  await run(`ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, text)) STORED`);
  await run(`CREATE INDEX IF NOT EXISTS "documentChunks_trgm_idx" ON public."documentChunks" USING gin (text gin_trgm_ops)`);
  await run(`CREATE INDEX IF NOT EXISTS "documentChunks_tsv_idx" ON public."documentChunks" USING gin (tsv)`);

  const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as { entries: Array<{ tag: string; when?: number }> };
  let wall = 0, passedOver = 0;
  for (const e of journal.entries) {
    if (e.tag.startsWith("0037")) continue;
    for (const s of statementsOf(readFileSync(`drizzle/migrations/${e.tag}.sql`, "utf8")).filter((x) => WALL.test(x) || VIEWS.test(x))) {
      // A wall statement for a table the schema has since renamed or dropped is passed over.
      try { await run(s); wall++; } catch { passedOver++; }
    }
  }
  say(`account wall and view statements applied: ${wall} (${passedOver} for tables that no longer exist were passed over)`);

  await run(`CREATE SCHEMA IF NOT EXISTS drizzle`);
  await run(`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`);
  for (const e of journal.entries) {
    const hash = createHash("sha256").update(readFileSync(`drizzle/migrations/${e.tag}.sql`).toString()).digest("hex");
    await run(`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)`, [hash, e.when ?? null]);
  }
  return { tables: ddl.filter((s) => /^CREATE TABLE/i.test(s)).length, wall, passedOver };
}
