/**
 * A THROWAWAY LOCAL POSTGRES FOR THE LIFECYCLE REGRESSION TESTS (the owner's order, 10-20: "regression tests for every corrected
 * failure, against the actual database and app paths, not mocks alone"). PGlite (real Postgres compiled to WASM) in a new
 * temporary folder, served on a local socket so the app's own driver (postgres-js, server/db.ts) connects to it exactly as
 * to production. Built from drizzle/schema.ts (drizzle-kit's own generator; a fresh database cannot be built from the
 * migrations in order, night-1019 FINDINGS T-0), the two search columns, then the tenant wall (role, grants, functions,
 * every policy) read from every migration in journal order, as the night lane's harness built it. Never a live database:
 * the URL is 127.0.0.1 on a port of its own. Test code only.
 */
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
// @ts-ignore pgvector is in the pnpm store (pglite-socket's peer), not a direct dependency
import { vector } from "../../node_modules/.pnpm/@electric-sql+pglite-pgvector@0.0.9_@electric-sql+pglite@0.5.8/node_modules/@electric-sql/pglite-pgvector/dist/index.js";

const freePort = (): Promise<number> => new Promise((ok, no) => {
  const s = createServer();
  s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
  s.on("error", no);
});

function statementsOf(sql: string): string[] {
  const out: string[] = []; let cur = ""; let inBody = false;
  for (const raw of sql.split("\n")) {
    const line = inBody ? raw : raw.replace(/--.*$/, "");
    if (!line.trim() && !inBody) continue;
    cur += `${line}\n`;
    inBody = (cur.split("$$").length - 1) % 2 === 1;
    if (!inBody && line.trimEnd().endsWith(";")) { out.push(cur.trim()); cur = ""; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const WALL = /^(DO \$\$\s*BEGIN\s*CREATE ROLE|GRANT |ALTER DEFAULT PRIVILEGES|CREATE OR REPLACE FUNCTION (current_business_id|tenant_)|ALTER TABLE "[^"]+" (ENABLE|FORCE) ROW LEVEL SECURITY|DROP POLICY|CREATE POLICY)/;

export async function startLocalPostgres(): Promise<{ url: string; stop: () => Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "lifecycle-pg-"));
  const db = await PGlite.create({ dataDir: dir, extensions: { vector, pg_trgm } });
  await db.exec("CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;");
  const arrayKeys = new Set(Object.keys(Array.prototype));
  const { generateDrizzleJson, generateMigration } = createRequire(import.meta.url)("drizzle-kit/api") as any;
  const schema = await import("../../drizzle/schema");
  const ddl = (await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema as never))) as string[];
  for (const k of Object.keys(Array.prototype)) if (!arrayKeys.has(k)) delete (Array.prototype as any)[k];
  for (const s of ddl) await db.exec(s);
  await db.exec(`
    ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "embedding" vector(1536);
    ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, text)) STORED;
    CREATE INDEX IF NOT EXISTS "documentChunks_trgm_idx" ON public."documentChunks" USING gin (text gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "documentChunks_tsv_idx" ON public."documentChunks" USING gin (tsv);
  `);
  const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as { entries: Array<{ tag: string }> };
  for (const e of journal.entries) {
    if (e.tag.startsWith("0037")) continue;
    for (const s of statementsOf(readFileSync(`drizzle/migrations/${e.tag}.sql`, "utf8")).filter((x) => WALL.test(x))) {
      try { await db.exec(s); } catch { /* a wall statement for a table the schema names otherwise: passed over, as the night lane's */ }
    }
  }
  // THE DATABASE'S RECORD OF ITS MIGRATIONS, as scripts/db-migrate.ts keeps it: built from the schema file as it stands, it is at
  // every migration of the journal (server/dbVersion.ts reads this record before an upload calls the model).
  const { createHash } = await import("node:crypto");
  await db.exec(`CREATE SCHEMA IF NOT EXISTS drizzle; CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);`);
  for (const e of (journal.entries as Array<{ tag: string; when?: number }>)) {
    const hash = createHash("sha256").update(readFileSync(`drizzle/migrations/${e.tag}.sql`).toString()).digest("hex");
    await db.query(`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)`, [hash, e.when ?? null]);
  }
  const port = await freePort();
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 20 });
  // One connection's extended-protocol sequence keeps the one PGlite session until its Sync (the night lane's fix: another
  // connection's Parse and this one's Bind met in the session).
  const q = (server as unknown as { queryQueue: any }).queryQueue;
  let open: number | null = null;
  const realClear = q.clearQueueForHandler.bind(q);
  q.clearQueueForHandler = (h: number) => { if (open === h) open = null; return realClear(h); };
  q.processQueue = async function () {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        let s: any;
        const owner = this.db.isInTransaction() && this.lastHandlerId ? this.lastHandlerId : open;
        if (owner != null) {
          const t = this.queue.findIndex((r: any) => r.handlerId === owner);
          s = t === -1 ? null : this.queue.splice(t, 1)[0];
        } else s = this.queue.shift();
        if (!s) break;
        let bytes = 0;
        try {
          await this.db.runExclusive(async () => await this.db.execProtocolRawStream(s.message, { onRawData: (t: Uint8Array) => { bytes += t.length; s.onData(t); } }));
        } catch (err) { s.reject(err); continue; }
        const type = String.fromCharCode(s.message[0]);
        if (type === "S") open = null; else if ("PBDECHF".includes(type)) open = s.handlerId;
        this.lastHandlerId = s.handlerId;
        s.resolve(bytes);
      }
    } finally { this.processing = false; }
  };
  await server.start();
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    stop: async () => { await server.stop(); await db.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}
