/**
 * THE DATABASE AT THE CODE'S MIGRATION BEFORE ANY MODEL CALL (the owner's order, 10-22: golden run 2 paid for the read, then failed
 * on 0099's missing properties.sourceAsOf). The code's expected migration is the journal's newest tag; the database's is its own
 * record of applied migrations (drizzle.__drizzle_migrations, as scripts/db-migrate.ts keeps it).
 *  - the start line: "[db] migrations: database at X, code expects Y", from the app's start (server/_core/index.ts);
 *  - a database behind by one: the upload job fails at once, "database not up to date" with the missing tag, before the model
 *    stand-in is called, and writes nothing.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { newBusiness, pdf, rows, tool, until, upload } from "./helpers";

vi.hoisted(() => { process.env.VITEST = ""; });
afterAll(() => { process.env.VITEST = "true"; });
vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
import { modelPart } from "../../server/verticals/realestate/uploadV2/job";

const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as { entries: Array<{ tag: string; when: number }> };
const newest = journal.entries[journal.entries.length - 1];
let calls = 0;
modelPart.sandbox = async () => { calls++; throw new Error("the model stand-in was called"); };

describe("U12: the database at the code's migration", () => {
  it("the start line says where the database stands and what the code expects, and the app's start says it", async () => {
    const { announceMigrations } = await import("../../server/dbVersion");
    const log = vi.spyOn(console, "log");
    const line = await announceMigrations();
    expect(line).toBe(`[db] migrations: database at ${newest.tag}, code expects ${newest.tag}`);
    expect(log.mock.calls.some((c) => c[0] === line)).toBe(true);
    log.mockRestore();
    // The app's start runs it (test code reads the start file).
    expect(readFileSync("server/_core/index.ts", "utf8")).toContain(`import("../dbVersion").then((m) => m.announceMigrations())`);
  });

  it("a database behind by one: the upload job fails before any model call, naming the missing tag, and writes nothing", async () => {
    const { bizId } = await newBusiness("u12");
    const up = await upload(bizId, "Behind.pdf", await pdf([["1 Behind St, San Carlos"]]), "application/pdf");
    // Behind by one: the newest migration's record taken out for this test, put back after.
    const taken = await rows<{ hash: string; created_at: string }>(`delete from drizzle.__drizzle_migrations where created_at = $1 returning hash, created_at`, [newest.when]);
    expect(taken.length).toBe(1);
    try {
      const { announceMigrations } = await import("../../server/dbVersion");
      expect(await announceMigrations()).toBe(`[db] migrations: database at ${journal.entries[journal.entries.length - 2].tag}, code expects ${newest.tag}; missing ${newest.tag}`);
      await tool(bizId, "change_record", { kind: "upload", targetId: up.id, op: "name", patch: { kind: "market_export" } }, "the report");
      const job = (await until("the read's job", () => rows<{ status: string; error: string | null }>(`select status, error from jobs where "businessId" = $1 and kind = 'document' and coalesce(result->'resume'->>'name', result->>'batch', '') <> 'report_batch' order by id desc limit 1`, [bizId]),
        (r) => r.length > 0 && ["done", "failed"].includes(r[0].status), 120_000))[0];
      expect(job.status).toBe("failed");
      expect(job.error).toMatch(new RegExp(`database not up to date: missing ${newest.tag}`));
      expect(calls, "no model call").toBe(0);
      const written = await rows(`select id from extraction_runs where business_id = $1 union all select id from source_pages where business_id = $1 union all select id from listings where "businessId" = $1`, [bizId]);
      expect(written.length, "nothing written").toBe(0);
    } finally {
      for (const t of taken) await rows(`insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)`, [t.hash, t.created_at]);
    }
  });
});
