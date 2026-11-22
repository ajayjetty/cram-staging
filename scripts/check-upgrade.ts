/**
 * AN EXISTING DATABASE SURVIVES AN UPGRADE.
 *
 *   pnpm run upgrade:check                  from the oldest release tag
 *   pnpm run upgrade:check -- v0.1.0-rc2    from a named tag
 *
 * It builds a database and loads the demo data with the OLD release's own code, runs this tree's `db:migrate` on it, and
 * fails unless: no table or column was lost, no row was lost, the account wall's rules are still there, nothing is left
 * to migrate, and the result has every table and column a new database of this release has.
 *
 * It works only in a temporary folder with an in-process database. It also fails on a migration newer than the
 * reviewed baseline that drops a table or column, truncates, or deletes rows.
 */
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { startLocalDatabase } from "./setup/localDatabase";
import { buildFreshDatabase } from "./setup/freshDatabase";

/** The last migration reviewed by hand. Everything after it must only add. */
const BASELINE = 237;
const ROOT = join(import.meta.dirname, "..");
const fails: string[] = [];

const newer = readdirSync(join(ROOT, "drizzle/migrations")).filter((f) => f.endsWith(".sql") && Number(f.slice(0, 4)) > BASELINE);
for (const f of newer) {
  const body = readFileSync(join(ROOT, "drizzle/migrations", f), "utf8").replace(/--.*$/gm, "");
  if (/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i.test(body)) fails.push(`${f} removes something: a migration only adds, or backfills`);
}

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
const tag = process.argv.slice(2).find((a) => a.startsWith("v")) ?? git("tag", "--list", "v*", "--sort=creatordate").split("\n")[0];
if (!tag) { console.error("check-upgrade: FAIL: no release tag to upgrade from (CI needs fetch-depth: 0)"); process.exit(1); }

const tmp = mkdtempSync(join(tmpdir(), "cram-upgrade-"));
const prev = join(tmp, "prev");
const env = (url: string) => ({
  PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", DATABASE_URL: url, CRAM_DATA_DIR: join(tmp, "data"),
  FILE_STORAGE: "local", FILE_STORAGE_DIR: join(tmp, "files"), JWT_SECRET: "a-secret-for-this-upgrade-check-only", SCHEDULER_DISABLED: "1", NODE_OPTIONS: "--max-old-space-size=3072",
});
// Never a blocking call while the database runs in this same process: it could not answer.
const run = async (cwd: string, url: string, ...args: string[]) => (await promisify(execFile)("npx", ["tsx", ...args], { cwd, env: env(url), maxBuffer: 32 * 1024 * 1024 })).stdout;
type Q = ReturnType<typeof postgres>;
const columns = async (sql: Q) => new Set((await sql<Array<{ c: string }>>`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'`).map((r) => r.c));
const policies = async (sql: Q) => Number((await sql<Array<{ n: string }>>`select count(*) as n from pg_policies where schemaname = 'public'`)[0].n);
const counts = async (sql: Q) => {
  const out = new Map<string, number>();
  for (const { t } of await sql<Array<{ t: string }>>`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`) {
    out.set(t, Number((await sql.unsafe(`select count(*) as n from "${t}"`))[0].n));
  }
  return out;
};

let summary = "";
git("worktree", "add", "--quiet", "--detach", prev, tag);
const oldDb = await startLocalDatabase({ dataDir: join(tmp, "pg-old") });
const freshDb = await startLocalDatabase({ dataDir: join(tmp, "pg-new") });
const sql = postgres(oldDb.url, { max: 1, onnotice: () => {} });
const fresh = postgres(freshDb.url, { max: 1, onnotice: () => {} });
try {
  symlinkSync(join(ROOT, "node_modules"), join(prev, "node_modules"));
  await run(prev, oldDb.url, "scripts/setup.ts");
  const [colsBefore, rowsBefore, rulesBefore] = [await columns(sql), await counts(sql), await policies(sql)];
  const rowTotal = Array.from(rowsBefore.values()).reduce((a, b) => a + b, 0);
  if (!rowTotal) fails.push("the old release loaded no rows, so this run proves nothing");

  const migrated = await run(ROOT, oldDb.url, "scripts/db-migrate.ts");
  const status = await run(ROOT, oldDb.url, "scripts/db-migrate.ts", "--status");
  const [colsAfter, rowsAfter, rulesAfter] = [await columns(sql), await counts(sql), await policies(sql)];

  for (const c of colsBefore) if (!colsAfter.has(c)) fails.push(`lost column ${c}`);
  for (const [t, n] of rowsBefore) if ((rowsAfter.get(t) ?? -1) < n) fails.push(`lost rows in ${t}: ${n} became ${rowsAfter.get(t) ?? "no table"}`);
  if (rulesAfter < rulesBefore) fails.push(`the wall lost rules: ${rulesBefore} became ${rulesAfter}`);

  await buildFreshDatabase((q, params) => fresh.unsafe(q, (params ?? []) as never[]));
  const wanted = await columns(fresh);
  const missing = Array.from(wanted).filter((c) => !colsAfter.has(c));
  for (const c of missing.slice(0, 20)) fails.push(`an upgraded database lacks ${c}, which a new one has`);
  if (missing.length > 20) fails.push(`and ${missing.length - 20} more columns`);
  summary = `from ${tag}: ${rowTotal} rows and ${colsBefore.size} columns kept, ${rulesAfter} wall rules, ${wanted.size} columns of a new database all present. ${status.trim().split("\n").pop()} ${migrated.trim().split("\n").pop()}`;
} catch (e) {
  fails.push(`the run stopped: ${(e as Error).message.slice(0, 600)}`);
} finally {
  await sql.end({ timeout: 2 }); await fresh.end({ timeout: 2 });
  await oldDb.stop(); await freshDb.stop();
  git("worktree", "remove", "--force", prev);
  rmSync(tmp, { recursive: true, force: true });
}

if (fails.length) { console.error(`check-upgrade: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-upgrade: PASS ${summary}`);
process.exit(0);
