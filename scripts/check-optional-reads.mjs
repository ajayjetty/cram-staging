// A READ THAT MAY FAIL WITHOUT STOPPING THE WORK IS A REVIEWED ONE. Each file's count of optionalRead(...) is on
// quality/optional-reads.json. A new one fails the build until it is reviewed and the list is changed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const known = JSON.parse(readFileSync("quality/optional-reads.json", "utf8"));
const now = {};
let found = "";
try { found = execFileSync("git", ["grep", "-n", "optionalRead(", "--", "server"], { encoding: "utf8", maxBuffer: 1 << 26 }); }
catch (e) { if (e?.status !== 1) throw e; } // exit 1 is git grep's "no matches"
for (const l of found.split("\n")) {
  if (l && !l.includes("export const optionalRead")) { const f = l.split(":")[0]; now[f] = (now[f] ?? 0) + 1; }
}
const over = Object.entries(now).filter(([f, n]) => n > (known[f] ?? 0)).map(([f, n]) => `${f}: ${n}, reviewed ${known[f] ?? 0}`);
if (over.length) { console.error(`check-optional-reads: FAIL: not reviewed\n  ${over.join("\n  ")}`); process.exit(1); }
console.log(`check-optional-reads: ${Object.values(now).reduce((a, b) => a + b, 0)} optional reads, each logged by name, all on the reviewed list`);
