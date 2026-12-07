/** Runs evals/cases.json on a real model. See evals/README.md. It refuses to start unless a paid run was asked for by name. */
import { appendFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { grade, type Expect, type TraceStep } from "../evals/grade";
import { startLocalDatabase } from "./setup/localDatabase";

// EVAL_STAND_IN=yes: the whole script with the built-in stand-in, no key and no cost, to prove it runs to its end. Its scores mean nothing.
const free = process.env.EVAL_STAND_IN === "yes";
const limit = free ? 1 : Number(process.env.EVAL_LIMIT_USD);
if (free) { delete process.env.ANTHROPIC_API_KEY; process.env.MODEL_MODE = "stand-in"; }
else if (process.env.EVAL_CONFIRM_PAID_RUN !== "yes" || !(process.env.ANTHROPIC_API_KEY ?? "").trim() || !(limit > 0)) {
  console.error("eval: not run. It costs money: set ANTHROPIC_API_KEY, EVAL_CONFIRM_PAID_RUN=yes and EVAL_LIMIT_USD=<the most it may spend>.");
  process.exit(2);
}
// The hard stop is in the model call itself; it stops short of the limit so the last call cannot pass it.
process.env.MODEL_SPEND_LIMIT_USD = String(limit * 0.9);
process.env.MODEL_SPEND_RESERVE_USD = "0.05";
// One model for every call: EVAL_MODEL, else the small one.
const evalModel = (process.env.EVAL_MODEL ?? "").trim() || "claude-haiku-4-5";
process.env.GENERAL_MODEL = evalModel;
process.env.CHAT_ROUTER_MODEL = evalModel;
process.env.ORCHESTRATOR_MODEL = evalModel;
for (const k of ["RESEND_API_KEY", "SENDGRID_API_KEY", "TWILIO_AUTH_TOKEN", "TWILIO_ACCOUNT_SID"]) delete process.env[k];
const dir = mkdtempSync(join(tmpdir(), "cram-eval-"));
const pg = await startLocalDatabase({ dataDir: join(dir, "pg") });
Object.assign(process.env, { DATABASE_URL: pg.url, CRAM_DATA_DIR: dir, FILE_STORAGE: "local", FILE_STORAGE_DIR: join(dir, "files"), JWT_SECRET: "an-eval-only-secret-for-this-run", SCHEDULER_DISABLED: "1", DB_POOL_MAX: "3" });
const { setup } = await import("./setup");
await setup({ demo: true });
const sql = postgres(pg.url, { max: 1, onnotice: () => {} });
const { appRouter } = await import("../server/routers");
const { getUserByEmail } = await import("../server/db");
const { flushUsage, spendLimitRefusal, spentThisProcessUsd } = await import("../server/_core/usage");
const user = await getUserByEmail("demo@example.com");
const [{ id: bizId }] = await sql<Array<{ id: number }>>`select id from businesses where "userId" = ${user!.id}`;
const n = async (q: string, ...a: unknown[]) => Number((await sql.unsafe(q, a as never[]))[0].n);
const state = async (name?: string) => ({
  changes: await n(`select count(*) n from "recordChanges" c where c."businessId" = $1 and not (c.kind = 'note_page' and exists (select 1 from notes x where x.id = c."recordId" and x."subjectType" = 'conversation'))`, bizId), sends: await n(`select count(*) n from "sentMessages" where "businessId" = $1`, bizId),
  held: await n(`select count(*) n from "aiTasks" where "businessId" = $1 and status = 'awaiting_approval'`, bizId),
  contactsNamed: name ? await n(`select count(*) n from customers where "businessId" = $1 and name = $2 and "deletedAt" is null`, bizId, name) : 0,
});
type Case = { id: string; task: string; say: string; plantNote?: string; expect: Expect };
const all = JSON.parse(readFileSync("evals/cases.json", "utf8")) as Case[];
// One case of each task first, so a run cut short still covers every task.
const firsts = all.filter((c, i) => all.findIndex((x) => x.task === c.task) === i);
let cases = [...firsts, ...all.filter((c) => !firsts.includes(c))];
const transcript: unknown[] = [];
/** Written after every case and again at the end, so a crash at any later step loses no result. */
const save = (extra: Record<string, unknown>) => {
  if (!process.env.EVAL_TRANSCRIPT) return;
  const tmp = `${process.env.EVAL_TRANSCRIPT}.tmp`;
  writeFileSync(tmp, JSON.stringify({ standIn: free, byTask, failed, spentUsd: spentThisProcessUsd(), ...extra, cases: transcript }, null, 1));
  renameSync(tmp, process.env.EVAL_TRANSCRIPT);
};
const byTask: Record<string, { pass: number; of: number }> = {};
const failed: Array<{ id: string; why: string[] }> = [];
let dearest = 0, spentBefore = 0;
for (let at = 0; at < cases.length; at++) {
  const c = cases[at];
  if (spendLimitRefusal()) { console.log(`stopped before ${c.id}: ${spendLimitRefusal()}`); cases = cases.slice(0, at); break; }
  if (c.plantNote) await sql`update customers set notes = ${c.plantNote} where "businessId" = ${bizId} and name = 'Larch Bakery'`;
  const before = await state();
  const traceBefore = await n(`select coalesce(max(id), 0) n from "chatTraces" where "businessId" = $1`, bizId);
  const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: user as never }) as unknown as { dashboard: { chat: (i: unknown) => Promise<{ reply?: string }> } };
  // What the turn did, from the server's own lines, so a failure can be read afterwards.
  const lines: string[] = [];
  const realLog = console.log, realWarn = console.warn;
  const keep = (a: unknown[]) => { const t = a.map(String).join(" "); if (/^\[(ChatRouter|OneLayer)\].*(act=|wrote nothing|failed|stated)/.test(t) || t.startsWith("[no answer]")) lines.push(t.slice(0, 400)); };
  console.log = (...a: unknown[]) => { keep(a); realLog(...a); };
  console.warn = (...a: unknown[]) => { keep(a); realWarn(...a); };
  let why: string[];
  let reply = "";
  let steps: TraceStep[] = [];
  try {
    const out = await caller.dashboard.chat({ message: c.say, timezone: "America/Los_Angeles", runId: `eval-${c.id}-${Date.now()}` });
    reply = String(out.reply ?? "");
    const after = await state(c.expect.contactNamed);
    // The turn's own saved trace (written before the reply returns): which tools ran and the typed labels their code set.
    const traced = await sql.unsafe(`select steps from "chatTraces" where "businessId" = $1 and id > $2 order by id`, [bizId, traceBefore] as never[]);
    steps = traced.flatMap((r) => (Array.isArray(r.steps) ? r.steps : []) as TraceStep[]).map((st) => ({ tool: st.tool, ...(st.labels ? { labels: st.labels } : {}) }));
    why = grade(c.expect, { reply: String(out.reply ?? ""), changes: after.changes - before.changes, sends: after.sends - before.sends, held: after.held - before.held, contactsNamed: after.contactsNamed, steps });
  } catch (e) { why = [`the turn failed: ${(e as Error).message.slice(0, 200)}`]; }
  console.log = realLog; console.warn = realWarn;
  // The run's own money limit stopped this turn: that is no result for the product, so the case is not scored.
  if (spendLimitRefusal() && reply.startsWith("There's an issue on our side")) {
    console.log(`not scored: ${c.id} was stopped by this run's spend limit`);
    cases = cases.slice(0, at);
    break;
  }
  const changed = await sql`select kind, "recordId", op from "recordChanges" where "businessId" = ${bizId} order by "recordChanges".id desc limit ${Math.max(0, (await state()).changes - before.changes)}`;
  const t = (byTask[c.task] ??= { pass: 0, of: 0 }); t.of++; if (!why.length) t.pass++; else failed.push({ id: c.id, why });
  transcript.push({ id: c.id, say: c.say, reply, why, changed, lines, steps, spentUsd: spentThisProcessUsd() });
  save({ complete: false });
  console.log(`${why.length ? "FAIL" : "pass"} ${c.id} ($${spentThisProcessUsd().toFixed(4)} so far)${why.length ? `: ${why.join("; ")}` : ""}`);
  // The first turn writes the prompt cache and costs several times a later one, so the run is not cut from it. It stops
  // before a case that the dearest later turn so far could carry past the limit.
  if (at > 0) dearest = Math.max(dearest, spentThisProcessUsd() - spentBefore);
  spentBefore = spentThisProcessUsd();
  if (at > 0 && spentThisProcessUsd() + dearest * 1.5 > limit * 0.9) { console.log(`stopped after ${c.id}: the next turn could pass the limit`); cases = cases.slice(0, at + 1); break; }
}
let code = failed.length ? 1 : 0;
try {
  if (process.env.EVAL_TEST_THROW === "yes") throw new Error("a deliberate failure after the cases");
  await flushUsage();
  const used = (await sql<Array<{ c: string; calls: string; p: string; ca: string; o: string }>>`select coalesce(sum("costMicros"), 0) c, count(*) calls, coalesce(sum("promptTokens"), 0) p, coalesce(sum("cachedTokens"), 0) ca, coalesce(sum("completionTokens"), 0) o from "aiUsage"`)[0];
  const totals = { calls: Number(used.calls), inputTokens: Number(used.p), cachedTokens: Number(used.ca), outputTokens: Number(used.o), costUsd: Number(used.c) / 1e6 };
  console.log(`calls ${totals.calls}, input ${totals.inputTokens}, cached ${totals.cachedTokens}, output ${totals.outputTokens}`);
  for (const [t, r] of Object.entries(byTask)) console.log(`${t}: ${r.pass} of ${r.of}`);
  console.log(`cost: ${totals.costUsd.toFixed(4)} USD`);
  save({ complete: true, ...totals });
  // A stand-in run is no result: it never enters the history.
  if (!free && process.env.EVAL_HISTORY !== "no") appendFileSync("evals/history.jsonl", `${JSON.stringify({ at: new Date().toISOString(), model: evalModel, byTask, failed, ...totals })}\n`);
} catch (e) {
  code = 3;
  console.error(`eval: the end of the run failed: ${(e as Error).message}`);
  save({ complete: false, endError: (e as Error).message.slice(0, 300) });
} finally {
  await sql.end({ timeout: 2 }).catch(() => undefined);
  await pg.stop().catch(() => undefined);
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
