// THE PAID EVAL'S SCRIPT REACHES ITS END. Run free with the stand-in: once to the end, and once with a failure after the
// cases, which must still leave every case's result on disk. No key is passed, so no model can be called.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "cram-eval-end-"));
const history = () => (existsSync("evals/history.jsonl") ? readFileSync("evals/history.jsonl", "utf8") : "");
const before = history();
const run = (name, extra) => {
  const file = join(dir, `${name}.json`);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TZ: "UTC", EVAL_STAND_IN: "yes", EVAL_TRANSCRIPT: file, NODE_OPTIONS: "--max-old-space-size=3072", ...extra };
  const r = spawnSync("npx", ["tsx", "scripts/eval.ts"], { env, encoding: "utf8", maxBuffer: 1 << 26 });
  return { status: r.status, out: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null, tail: `${r.stdout}${r.stderr}`.slice(-400) };
};
// Every case in the set, however many: the count is read from the set itself.
const all = JSON.parse(readFileSync("evals/cases.json", "utf8")).length;
const fails = [];
const whole = run("whole", {});
if (![0, 1].includes(whole.status)) fails.push(`the run ended with ${whole.status}: ${whole.tail}`);
if (whole.out?.complete !== true || whole.out?.cases?.length !== all || whole.out?.costUsd !== 0) fails.push(`the finished run did not save ${all} cases, complete, at no cost`);
const broken = run("broken", { EVAL_TEST_THROW: "yes" });
if (broken.status !== 3) fails.push(`a failure after the cases ended with ${broken.status}, not 3: ${broken.tail}`);
if (broken.out?.complete !== false || broken.out?.cases?.length !== all || !broken.out?.endError) fails.push("a failure after the cases lost the results");
if (history() !== before) fails.push("a stand-in run wrote to the eval history");
rmSync(dir, { recursive: true, force: true });
if (fails.length) { console.error(`check-eval-end: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-eval-end: the script reaches its end with ${all} cases saved, and a failure after the cases keeps all ${all}`);
