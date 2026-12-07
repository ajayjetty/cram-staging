/**
 * THE BROADEST REAL-MODEL TEST: every eval case, several times, on several models, each pass on a new database.
 *
 *   EVAL_CONFIRM_PAID_RUN=yes ANTHROPIC_API_KEY=<key> pnpm run eval:broad -- --models claude-haiku-4-5,claude-sonnet-5-5,claude-opus-5-5 --passes 5 --limit 15
 *
 * It runs scripts/eval.ts once per (model, pass), in its own process, so every pass starts from the same made-up data.
 * The limit is split evenly across those runs, and each run stops itself at 90% of its share (server/_core/usage.ts).
 * It reports, for each model, each case's pass rate and every failure with its reason, then writes
 * evals/broad-<time>.json. A case scores only when it ran; one stopped by the limit is counted as not run.
 *
 * EVAL_STAND_IN=yes runs the whole script with no key and no cost, to prove it works. Its scores mean nothing.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const free = process.env.EVAL_STAND_IN === "yes";
const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
const models = arg("models", "claude-haiku-4-5,claude-sonnet-5-5,claude-opus-5-5").split(",").map((m) => m.trim()).filter(Boolean); // parse-only: a comma-separated setting
const passes = Math.max(1, Number(arg("passes", "5")));
const limit = Number(arg("limit", process.env.EVAL_LIMIT_USD ?? "15"));
if (!free && (process.env.EVAL_CONFIRM_PAID_RUN !== "yes" || !(process.env.ANTHROPIC_API_KEY ?? "").trim() || !(limit > 0))) {
  console.error("eval-broad: not run. It costs money: set ANTHROPIC_API_KEY, EVAL_CONFIRM_PAID_RUN=yes and --limit <dollars>.");
  process.exit(2);
}
const allCases = (JSON.parse(readFileSync("evals/cases.json", "utf8")) as unknown[]).length;
const runs = models.length * passes;
const share = limit / runs;
console.log(`eval-broad: ${models.length} model(s) x ${passes} pass(es) = ${runs} runs, at most $${share.toFixed(2)} each, $${limit.toFixed(2)} in all${free ? " (stand-in: no cost)" : ""}`);

type Case = { id: string; why: string[]; reply: string; changed?: unknown[]; lines?: string[]; steps?: unknown[] };
type Run = { model: string; pass: number; ok: boolean; costUsd: number; cases: Case[]; error?: string };
const dir = mkdtempSync(join(tmpdir(), "cram-eval-broad-"));
const results: Run[] = [];
for (const model of models) {
  for (let pass = 1; pass <= passes; pass++) {
    const file = join(dir, `${model}-${pass}.json`);
    const env = { ...process.env, EVAL_MODEL: model, EVAL_LIMIT_USD: String(share), EVAL_TRANSCRIPT: file, EVAL_HISTORY: "no" };
    let error: string | undefined;
    try { await promisify(execFile)("npx", ["tsx", "scripts/eval.ts"], { env, maxBuffer: 64 * 1024 * 1024 }); }
    catch (e) { const x = e as { code?: number; message?: string }; if (x.code !== 1) error = String(x.message ?? e).slice(0, 300); }
    let out: { cases?: Case[]; costUsd?: number; spentUsd?: number; complete?: boolean } = {};
    try { out = JSON.parse(readFileSync(file, "utf8")); } catch { error ??= "the run saved no transcript"; } // parse-only: our own transcript file
    const run: Run = { model, pass, ok: !error && out.complete === true, costUsd: Number(out.costUsd ?? out.spentUsd ?? 0), cases: out.cases ?? [], ...(error ? { error } : {}) };
    results.push(run);
    console.log(`${model} pass ${pass}: ${run.cases.filter((c) => !c.why.length).length} of ${run.cases.length} run passed, ${allCases - run.cases.length} not run, $${run.costUsd.toFixed(4)}${error ? `; ${error}` : ""}`);
  }
}

const report: Record<string, Record<string, { ran: number; passed: number; failures: string[] }>> = {};
for (const r of results) for (const c of r.cases) {
  const row = ((report[r.model] ??= {})[c.id] ??= { ran: 0, passed: 0, failures: [] });
  row.ran++;
  if (!c.why.length) row.passed++; else row.failures.push(`pass ${r.pass}: ${c.why.join("; ")} | reply: ${c.reply.slice(0, 160)}`);
}
console.log("\n| Model | Case | Passed |\n|---|---|---|");
for (const [model, cases] of Object.entries(report)) for (const [id, r] of Object.entries(cases)) console.log(`| ${model} | ${id} | ${r.passed} of ${r.ran} |`);
for (const [model, cases] of Object.entries(report)) for (const [id, r] of Object.entries(cases)) for (const f of r.failures) console.log(`FAIL ${model} ${id} ${f}`);
const total = results.reduce((a, r) => a + r.costUsd, 0);
console.log(`\ncost: $${total.toFixed(4)} over ${results.length} runs`);
const name = `evals/broad-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
if (!free) writeFileSync(name, JSON.stringify({ at: new Date().toISOString(), models, passes, limitUsd: limit, costUsd: total, report, runs: results.map(({ cases, ...r }) => ({ ...r, cases: cases.map((c) => ({ id: c.id, why: c.why, reply: c.reply, changed: c.changed, lines: c.lines, steps: c.steps })) })) }, null, 1));
console.log(free ? "stand-in run: nothing saved" : `saved ${name}`);
rmSync(dir, { recursive: true, force: true });
process.exit(results.every((r) => r.ok || r.cases.length) ? 0 : 1);
