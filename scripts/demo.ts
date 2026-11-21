/**
 * THE DEMO, IN ONE COMMAND, WITH NO KEYS, NO DATABASE SERVER AND NO DOCKER:
 *
 *   pnpm demo
 *
 * It starts a Postgres that runs inside Node (PGlite, data kept in data/pg), builds the tables, loads the made-up demo
 * data, and starts Cram on http://localhost:3000 with the built-in stand-in model and files kept on this machine's disk.
 * Nothing leaves the machine. Stop it with Ctrl-C. Delete the data folder to start again from nothing.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { startLocalDatabase } from "./setup/localDatabase";

async function main() {
  // Everything the demo keeps lives in one folder (CRAM_DATA_DIR, default "data"): delete it to start again from nothing.
  const data = (process.env.CRAM_DATA_DIR ?? "").trim() || "data";
  process.env.CRAM_DATA_DIR = data;
  mkdirSync(`${data}/pg`, { recursive: true });
  mkdirSync(`${data}/files`, { recursive: true });
  // A sign-in secret of this machine's own, made once and kept beside the data.
  const secretFile = `${data}/demo-secret.txt`;
  if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(48).toString("base64url"), { mode: 0o600 });

  const dbPort = Number(process.env.DEMO_DB_PORT || 54329);
  const pg = await startLocalDatabase({ dataDir: `${data}/pg`, port: dbPort });
  console.log(`[demo] local database ready on 127.0.0.1:${dbPort} (data kept in ${data}/pg)`);
  process.env.FILE_STORAGE_DIR ??= `${data}/files`;

  process.env.DATABASE_URL = pg.url;
  process.env.JWT_SECRET ??= readFileSync(secretFile, "utf8").trim();
  process.env.NODE_ENV ??= "development";
  process.env.PORT ??= "3000";
  process.env.APP_URL ??= `http://localhost:${process.env.PORT}`;
  process.env.FILE_STORAGE ??= "local";
  process.env.DB_POOL_MAX ??= "5";

  const { setup } = await import("./setup");
  await setup({ demo: true });

  // `pnpm demo -- --setup-only` builds and loads, then stops: for a check that setup works.
  if (process.argv.includes("--setup-only")) { await pg.stop(); process.exit(0); }

  const stop = async () => { try { await pg.stop(); } finally { process.exit(0); } };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  console.log(`[demo] starting Cram on http://localhost:${process.env.PORT} (stand-in model unless ANTHROPIC_API_KEY is set)`);
  // `--built` runs the production build (dist/, made by `pnpm build`) instead of the source: the same thing the Docker image runs.
  if (process.argv.includes("--built")) {
    process.env.NODE_ENV = "production";
    const { pathToFileURL } = await import("node:url");
    const { resolve } = await import("node:path");
    await import(pathToFileURL(resolve("dist/index.js")).href);
  } else await import("../server/_core/index");
}

main().catch((e) => { console.error(`[demo] failed: ${(e as Error)?.stack ?? e}`); process.exit(1); });
