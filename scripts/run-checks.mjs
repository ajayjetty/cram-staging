// Runs every build check listed in scripts/checks.txt, one at a time, and fails if any fails.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const checks = readFileSync("scripts/checks.txt", "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const failed = [];
for (const file of checks) {
  const cmd = file.endsWith(".mjs") ? ["node", [file]] : ["npx", ["tsx", file]];
  const env = { ...process.env };
  delete env.DATABASE_URL; // the checks read code, never a database
  const r = spawnSync(cmd[0], cmd[1], { env, encoding: "utf8" });
  if (r.status !== 0) { failed.push(file); console.error(`FAIL ${file}\n${(r.stdout + r.stderr).trim().split("\n").slice(-6).join("\n")}`); }
  else console.log(`ok   ${file}`);
}
console.log(`${checks.length - failed.length} of ${checks.length} checks passed`);
if (failed.length) process.exit(1);
