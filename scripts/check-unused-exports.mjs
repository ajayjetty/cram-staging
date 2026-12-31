// NO DEAD EXPORTS. An export whose name appears in no other tracked file fails the build: drop the word `export`, or the code.
// A file read as a whole namespace (import * as) may be enumerated, so it is passed over. It reads names, so it can only under-report.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const all = execSync("git ls-files server shared client/src scripts tests drizzle", { encoding: "utf8", maxBuffer: 1 << 27 }).split("\n").filter((f) => /\.(ts|tsx|mjs)$/.test(f) && existsSync(f));
const text = Object.fromEntries(all.map((f) => [f, readFileSync(f, "utf8")]));
const whole = new Set();
for (const f of all) for (const m of text[f].matchAll(/import \* as \w+ from "(\.[^"]+)"/g)) for (const e of [".ts", ".tsx", "/index.ts"]) whole.add((join(dirname(f), m[1]) + e).replace(/\\/g, "/"));
const per = {}, total = {};
for (const f of all) { const c = (per[f] = {}); for (const w of text[f].match(/\b[A-Za-z_]\w+\b/g) ?? []) { c[w] = (c[w] ?? 0) + 1; total[w] = (total[w] ?? 0) + 1; } }
const bad = [];
for (const f of all) {
  if (!/^(server|shared|client\/src)\//.test(f) || whole.has(f) || f.endsWith(".d.ts")) continue;
  for (const m of text[f].matchAll(/^export (?:async )?(?:function|const|class|type|interface) (\w+)/gm)) if (total[m[1]] === per[f][m[1]]) bad.push(`${f}: ${m[1]}`);
}
if (bad.length) { console.error(`check-unused-exports: FAIL (${bad.length})\n  ${bad.slice(0, 30).join("\n  ")}`); process.exit(1); }
console.log("check-unused-exports: every export is used by another file");
