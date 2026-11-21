/**
 * A THROWAWAY LOCAL POSTGRES FOR THE LIFECYCLE TESTS: real Postgres (PGlite) in a new temporary folder, served on a local
 * socket so the app's own driver connects to it as it would to any database, built exactly as `pnpm run setup` builds a new
 * one (scripts/setup/freshDatabase.ts: every table from drizzle/schema.ts, then the wall between accounts). Never a live
 * database: the address is 127.0.0.1 on a port of its own, and the folder is removed at the end. Test code only.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFreshDatabase } from "../../scripts/setup/freshDatabase";
import { startLocalDatabase } from "../../scripts/setup/localDatabase";

export async function startLocalPostgres(): Promise<{ url: string; stop: () => Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "lifecycle-pg-"));
  const pg = await startLocalDatabase({ dataDir: dir });
  await buildFreshDatabase(async (sql, params) => { if (params?.length) await pg.db.query(sql, params as never[]); else await pg.db.exec(sql); });
  return { url: pg.url, stop: async () => { await pg.stop(); rmSync(dir, { recursive: true, force: true }); } };
}
