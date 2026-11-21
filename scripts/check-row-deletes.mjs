// NOTHING DELETES A USER'S ROWS UNLESS IT IS ON THE REVIEWED LIST (quality check K3).
//
// Finds every place server code deletes rows from a database table: a drizzle `.delete(<table>)` on a table of
// drizzle/schema.ts, and a raw `delete from <table>` in SQL text. Each one must be on quality/row-deletes.json with the
// reason it is allowed (a system table, a cache that is rebuilt, a login's own removal). A new delete fails the build
// until someone reviews it and adds its line. `--list` prints what is found.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const schema = readFileSync("drizzle/schema.ts", "utf8");
const tables = new Set([...schema.matchAll(/export const (\w+) = pgTable\("(\w+)"/g)].flatMap((m) => [m[1], m[2]])); // parse-only: code syntax
const files = execSync("git ls-files server", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter((f) => f.endsWith(".ts"));
const found = new Map(); // "file table" -> count
for (const f of files) {
  const text = readFileSync(f, "utf8");
  const hits = [
    ...[...text.matchAll(/\.delete\(\s*(\w+)\s*\)/g)].map((m) => m[1]).filter((t) => tables.has(t)), // parse-only: code syntax
    ...[...text.matchAll(/delete\s+from\s+"?(\w+)"?/gi)].map((m) => m[1]).filter((t) => tables.has(t)), // parse-only: SQL syntax
  ];
  for (const t of hits) found.set(`${f} ${t}`, (found.get(`${f} ${t}`) ?? 0) + 1);
}
if (process.argv.includes("--list")) { for (const [k, n] of [...found].sort()) console.log(n, k); process.exit(0); }

const reviewed = JSON.parse(readFileSync("quality/row-deletes.json", "utf8"));
const allowed = new Map(reviewed.map((r) => [`${r.file} ${r.table}`, r]));
const fails = [];
for (const [k, n] of found) {
  const r = allowed.get(k);
  if (!r) fails.push(`${k}: ${n} delete(s), not reviewed`);
  else if (n > r.count) fails.push(`${k}: ${n} delete(s), ${r.count} reviewed`);
}
for (const k of allowed.keys()) if (!found.has(k)) fails.push(`${k}: on the reviewed list but no longer in the code; take its line out`);
if (fails.length) { console.error(`check-row-deletes: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-row-deletes: ${[...found.values()].reduce((a, b) => a + b, 0)} row delete(s) in ${found.size} place(s), each on the reviewed list`);
