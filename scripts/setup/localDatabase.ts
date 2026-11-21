/**
 * A POSTGRES THAT RUNS INSIDE NODE, FOR A MACHINE WITH NO DATABASE AND NO DOCKER.
 *
 * PGlite is real Postgres compiled to WebAssembly. It is served on a local socket so the app's own driver connects to it
 * exactly as it would to any Postgres. With a folder, the data is kept between runs; without one, it is thrown away
 * (the tests). It listens on 127.0.0.1 only. Fine for a demo and for tests; use a real Postgres for real work.
 */
import { createServer } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { vector } from "@electric-sql/pglite-pgvector";

const freePort = (): Promise<number> => new Promise((ok, no) => {
  const s = createServer();
  s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
  s.on("error", no);
});

export async function startLocalDatabase(opts: { dataDir: string; port?: number }): Promise<{ url: string; db: PGlite; stop: () => Promise<void> }> {
  const db = await PGlite.create({ dataDir: opts.dataDir, extensions: { vector, pg_trgm } });
  const port = opts.port ?? (await freePort());
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 20 });
  // One connection's extended-protocol sequence keeps the one PGlite session until its Sync: without this, another
  // connection's Parse and this one's Bind can meet in the session.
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
    db,
    stop: async () => { await server.stop(); await db.close(); },
  };
}
