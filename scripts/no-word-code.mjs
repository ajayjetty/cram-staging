// NO CODE READS WORDS (the owner's rule 14, 10-16: "values are typed columns"). Runs in front of every build.
// Any regex or word match in the app's code (server/, client/src/, shared/) fails the build unless the line, or the
// line directly above it, says why it is not reading meaning:
//   parse-only:      formatting or machine data
//   exact-value:     a value already on file compared as it is (an address, a figure, a name), never a list of words
//   carrier-keyword: the exact opt-out words carriers define; the owner's only exception, and only in server/customerText.ts
// Meaning is the model's, and code acts on its typed result. The build refuses anything else.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SITE = /\.match\(|\.matchAll\(|\.test\(|new RegExp|\.search\(|\.includes\(|\.replace\(\//;
const MARKS = ["parse-only:", "exact-value:", "carrier-keyword:"];
const RETIRED = ["owner-held:", "remaining:"];
const SKIP = /(\.test\.tsx?|\.spec\.tsx?|-evals\.ts)$|[\\/](__tests__|fixtures|evals|node_modules)[\\/]/;

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(p) && !SKIP.test(p)) files.push(p);
  }
};
for (const d of ["server", "client/src", "shared"]) walk(join(ROOT, d));

const marked = (l) => MARKS.some((m) => l.includes(m));
const found = [];
const count = { "exact-value:": 0, "carrier-keyword:": 0 };
for (const f of files) {
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (!SITE.test(line)) return;
    const prev = i > 0 ? lines[i - 1] : "";
    const rel = relative(ROOT, f).split("\\").join("/");
    if (RETIRED.some((m) => line.includes(`// ${m}`) || prev.includes(`// ${m}`))) { found.push(`${rel}:${i + 1}: a retired mark: ${line.trim().slice(0, 120)}`); return; }
    const has = (m) => line.includes(m) || prev.includes(m);
    if (has("carrier-keyword:") && !rel.endsWith("server/customerText.ts")) { found.push(`${rel}:${i + 1}: carrier-keyword is allowed only in server/customerText.ts`); return; }
    for (const m of Object.keys(count)) if (has(m)) { count[m]++; return; }
    if (marked(line) || marked(prev)) return;
    found.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
  });
}

if (found.length) {
  console.error(`no-word-code: ${found.length} unmarked regex or word match. Remove it (the model passes the typed value) or mark it parse-only: with why.\n`);
  console.error(found.join("\n"));
  process.exitCode = 1;
} else {
console.log(`no-word-code: ${files.length} files, every regex marked; ${count["exact-value:"]} exact-value compares; ${count["carrier-keyword:"]} carrier opt-out line.`);
}
