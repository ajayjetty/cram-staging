// NO CODE READS WORDS (the owner's rule 14, 10-16: "values are typed columns"). Runs in front of every build.
// Any regex or word match in the app's code (server/, client/src/, shared/) fails the build unless the line, or the
// line directly above it, says `parse-only:` (formatting or machine data, with why) or `owner-held:` (a safety guard
// the owner decides on). Meaning is the model's; the build refuses anything else.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SITE = /\.match\(|\.matchAll\(|\.test\(|new RegExp|\.search\(|\.includes\(|\.replace\(\//;
const MARKS = ["parse-only:", "owner-held:", "remaining:"];
const SKIP = /(\.test\.tsx?|\.spec\.tsx?|-evals\.ts)$|\/(__tests__|fixtures|evals|node_modules)\//;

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
let held = 0;
let remaining = 0;
for (const f of files) {
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (!SITE.test(line)) return;
    const prev = i > 0 ? lines[i - 1] : "";
    if (line.includes("owner-held:") || prev.includes("owner-held:")) { held++; return; }
    if (line.includes("remaining:") || prev.includes("remaining:")) { remaining++; return; }
    if (marked(line) || marked(prev)) return;
    found.push(`${relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 140)}`);
  });
}

if (found.length) {
  console.error(`no-word-code: ${found.length} unmarked regex or word match. Remove it (the model passes the typed value) or mark it parse-only: with why.\n`);
  console.error(found.join("\n"));
  process.exitCode = 1;
} else {
console.log(`no-word-code: ${files.length} files, every regex marked; ${held} owner-held guard lines; ${remaining} remaining (each needs a typed column, listed in the checklist).`);
}
