/**
 * SETUP: MAKE THE TABLES AND LOAD THE MADE-UP DEMO DATA.
 *
 *   pnpm run setup              build the database DATABASE_URL names if it is empty, then load the demo data once
 *   pnpm run setup -- --no-demo build only
 *
 * Safe to run again: a database that already has Cram's tables is left as it is, and the demo data is loaded only when
 * its demo login is not there yet. Run it against a new database of your own, never one that holds real records.
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import postgres from "postgres";
import { buildFreshDatabase, isBuilt } from "./setup/freshDatabase";
import { demoDataLoaded, loadDemoData, type DemoLogin } from "./setup/demoData";

export function sayLogins(logins: DemoLogin[]): void {
  const data = (process.env.CRAM_DATA_DIR ?? "").trim() || "data";
  mkdirSync(data, { recursive: true });
  const lines = ["Demo logins (made-up accounts, for this machine only):", ...logins.map((l) => `  ${l.account}\n    email:    ${l.email}\n    password: ${l.password}`)];
  writeFileSync(`${data}/demo-login.txt`, `${lines.join("\n")}\n`, { mode: 0o600 });
  console.log(`\n${lines.join("\n")}\n\nAlso written to ${data}/demo-login.txt\n`);
}

export async function setup(opts: { demo: boolean }): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env, or use `pnpm demo`, which needs no database of your own.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    if (await isBuilt((q) => sql.unsafe(q) as never)) console.log("[setup] the database already has Cram's tables; left as it is");
    else {
      console.log("[setup] building a new database");
      await buildFreshDatabase((q, params) => sql.unsafe(q, (params ?? []) as never[]), (line) => console.log(`[setup] ${line}`));
    }
  } finally { await sql.end({ timeout: 5 }); }
  if (!opts.demo) return;
  if (await demoDataLoaded(url)) { console.log("[setup] the demo data is already loaded (the logins are in demo-login.txt in the data folder)"); return; }
  console.log("[setup] loading the made-up demo data");
  sayLogins(await loadDemoData((line) => console.log(`[setup] ${line}`)));
}

if (process.argv[1]?.endsWith("setup.ts")) {
  process.env.SCHEDULER_DISABLED ??= "1";
  setup({ demo: !process.argv.includes("--no-demo") }).then(() => process.exit(0), (e) => { console.error(`[setup] failed: ${(e as Error)?.message ?? e}`); process.exit(1); });
}
