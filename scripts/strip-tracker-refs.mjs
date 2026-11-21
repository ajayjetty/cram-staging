// Takes private tracker references out of code comments: "(Bug 123)", "(Improvement 42)", "(the owner, 10-25)",
// "(New feature 83)", "(DECISIONS 1dj)" and the like. They pointed at a private tracker and mean nothing in this repo.
//
//   node scripts/strip-tracker-refs.mjs --count            count them, change nothing
//   node scripts/strip-tracker-refs.mjs --top 50           clean the 50 largest files under server/, client/src and shared/
//   node scripts/strip-tracker-refs.mjs path/to/file.ts    clean the files named
//
// Only comment text is touched, and only a short bracketed reference: the sentence around it stays. A line that carries a
// build check's own marker (parse-only:, owner-held:, remaining:, say-ok:, rule4-ok:) is left exactly as it is.
import { execSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";

const REF = /\s?\((?:the owner|the desk|the review|the testing lane|plan|Bug|Bugs|Improvement|Improvements|New feature|Cost|DECISIONS|MASTER|IMPACT|BUILD|ORDER|RC1|item|rule|desk)\b[^()\n]{0,70}\)/g; // parse-only: our own comment conventions
const KEEP = /parse-only:|owner-held:|remaining:|say-ok:|rule4-ok:/; // parse-only: build check markers
const isComment = (line) => /^\s*(\/\/|\*|\/\*)/.test(line); // parse-only: comment syntax

function clean(text) {
  let removed = 0;
  const out = text.split("\n").map((line) => {
    if (KEEP.test(line)) return line;
    if (isComment(line)) return line.replace(REF, () => { removed++; return ""; });
    // A comment after code on the same line: only the part after the last "//" that has no quote after it.
    const at = line.lastIndexOf("//");
    if (at <= 0 || /["'`]/.test(line.slice(at))) return line; // parse-only: quote characters
    return line.slice(0, at) + line.slice(at).replace(REF, () => { removed++; return ""; });
  });
  return { text: out.join("\n"), removed };
}

const args = process.argv.slice(2);
const all = execSync("git ls-files server client/src shared", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter((f) => /\.(ts|tsx)$/.test(f)); // parse-only: file extensions
let files = all;
if (args[0] === "--top") files = all.map((f) => [f, statSync(f).size]).sort((a, b) => b[1] - a[1]).slice(0, Number(args[1] || 50)).map((x) => x[0]);
else if (args.length && args[0] !== "--count") files = args;

let total = 0, changed = 0;
for (const f of files) {
  const before = readFileSync(f, "utf8");
  const { text, removed } = clean(before);
  total += removed;
  if (args[0] !== "--count" && removed) { writeFileSync(f, text); changed++; }
}
console.log(args[0] === "--count" ? `${total} tracker reference(s) in comments across ${files.length} file(s)` : `${total} tracker reference(s) removed from ${changed} of ${files.length} file(s)`);
