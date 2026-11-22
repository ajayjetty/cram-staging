/** Runs evals/cases.json on a real model. See evals/README.md. It refuses to start unless a paid run was asked for by name. */
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { grade, type Expect } from "../evals/grade";
import { startLocalDatabase } from "./setup/localDatabase";

if (process.env.EVAL_CONFIRM_PAID_RUN !== "yes" || !(process.env.ANTHROPIC_API_KEY ?? "").trim()) {
  console.error("eval: not run. It costs money: set ANTHROPIC_API_KEY and EVAL_CONFIRM_PAID_RUN=yes.");
  process.exit(2);
}
for (const k of ["RESEND_API_KEY", "SENDGRID_API_KEY", "TWILIO_AUTH_TOKEN", "TWILIO_ACCOUNT_SID"]) delete process.env[k];
const dir = mkdtempSync(join(tmpdir(), "cram-eval-"));
const pg = await startLocalDatabase({ dataDir: join(dir, "pg") });
Object.assign(process.env, { DATABASE_URL: pg.url, CRAM_DATA_DIR: dir, FILE_STORAGE: "local", FILE_STORAGE_DIR: join(dir, "files"), JWT_SECRET: "an-eval-only-secret-for-this-run", SCHEDULER_DISABLED: "1", DB_POOL_MAX: "3" });
const { setup } = await import("./setup");
await setup({ demo: true });
const sql = postgres(pg.url, { max: 1, onnotice: () => {} });
const { appRouter } = await import("../server/routers");
const { getUserByEmail } = await import("../server/db");
const { flushUsage } = await import("../server/_core/usage");
const user = await getUserByEmail("demo@example.com");
const [{ id: bizId }] = await sql<Array<{ id: number }>>`select id from businesses where "userId" = ${user!.id}`;
const n = async (q: string, ...a: unknown[]) => Number((await sql.unsafe(q, a as never[]))[0].n);
const state = async (name?: string) => ({
  changes: await n(`select count(*) n from "recordChanges" where "businessId" = $1`, bizId), sends: await n(`select count(*) n from "sentMessages" where "businessId" = $1`, bizId),
  held: await n(`select count(*) n from "aiTasks" where "businessId" = $1 and status = 'awaiting_approval'`, bizId),
  contactsNamed: name ? await n(`select count(*) n from customers where "businessId" = $1 and name = $2 and "deletedAt" is null`, bizId, name) : 0,
});
type Case = { id: string; task: string; say: string; plantNote?: string; expect: Expect };
const cases = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Case[];
const byTask: Record<string, { pass: number; of: number }> = {};
const failed: Array<{ id: string; why: string[] }> = [];
for (const c of cases) {
  if (c.plantNote) await sql`update customers set notes = ${c.plantNote} where "businessId" = ${bizId} and name = 'Larch Bakery'`;
  const before = await state();
  const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: user as never }) as unknown as { dashboard: { chat: (i: unknown) => Promise<{ reply?: string }> } };
  let why: string[];
  try {
    const out = await caller.dashboard.chat({ message: c.say, timezone: "America/Los_Angeles", runId: `eval-${c.id}-${Date.now()}` });
    const after = await state(c.expect.contactNamed);
    why = grade(c.expect, { reply: String(out.reply ?? ""), changes: after.changes - before.changes, sends: after.sends - before.sends, held: after.held - before.held, contactsNamed: after.contactsNamed });
  } catch (e) { why = [`the turn failed: ${(e as Error).message.slice(0, 200)}`]; }
  const t = (byTask[c.task] ??= { pass: 0, of: 0 }); t.of++; if (!why.length) t.pass++; else failed.push({ id: c.id, why });
  console.log(`${why.length ? "FAIL" : "pass"} ${c.id}${why.length ? `: ${why.join("; ")}` : ""}`);
}
await flushUsage();
const cost = (await sql<Array<{ c: string }>>`select coalesce(sum("costMicros"), 0) c from "aiUsage"`)[0].c;
for (const [t, r] of Object.entries(byTask)) console.log(`${t}: ${r.pass} of ${r.of}`);
console.log(`cost: ${(Number(cost) / 1e6).toFixed(4)} USD`);
appendFileSync("evals/history.jsonl", `${JSON.stringify({ at: new Date().toISOString(), byTask, failed, costUsd: Number(cost) / 1e6 })}\n`);
await sql.end({ timeout: 2 }); await pg.stop(); rmSync(dir, { recursive: true, force: true });
process.exit(failed.length ? 1 : 0);
