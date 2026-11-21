// A FAILED READ MUST NOT QUIETLY BECOME "NOTHING": THE COUNT OF PLACES WHERE IT CAN MAY ONLY GO DOWN.
//
// Counts, in server/ and shared/, the shapes that turn any error into an empty answer with no word said:
//
//   .catch(() => [])      .catch(() => null)      .catch(() => undefined)      .catch(() => ({}))
//   .catch(() => 0)       .catch(() => false)     .catch(() => "")
//   catch { return []; }  catch { return null; }  catch (e) { return []; } and the like
//
// A line that only guards a parse (new URL, JSON.parse, Buffer.from) is not counted: a wrong shape there is the answer.
//
// The count is kept in scripts/failed-read-baseline.json. The check fails when the count goes UP. When you remove some,
// run it with --write to lower the baseline. A place where an empty answer really is right should name why with
// optionalRead(...) from server/notRead.ts, which this check does not count.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const SWALLOW = [
  /\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\[\]|null|undefined|\(\{\}\)|0|false|""|'')\s*\)/g, // parse-only: code shapes, not words
  /catch\s*(\(\s*\w*\s*\))?\s*\{\s*return\s*(\[\]|null|undefined|\{\}|0|false|""|'')?\s*;?\s*\}/g, // parse-only: code shapes, not words
];
const BASELINE = "scripts/failed-read-baseline.json";

const files = execSync("git ls-files server shared", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter((f) => /\.(ts|tsx)$/.test(f)); // parse-only: file extensions
let total = 0;
const byFile = [];
// A line that only guards a parse ("is this text a URL, is it JSON") is not a read: a wrong shape there IS the answer.
const PARSE_GUARD = /new URL\(|JSON\.parse\(|Buffer\.from\(|decodeURIComponent\(|parse-only:/; // parse-only: code shapes, not words
for (const f of files) {
  const text = readFileSync(f, "utf8");
  let n = 0;
  for (const line of text.split("\n")) {
    if (PARSE_GUARD.test(line)) continue;
    for (const re of SWALLOW) n += (line.match(re) ?? []).length;
  }
  if (n) { total += n; byFile.push([f, n]); }
}
byFile.sort((a, b) => b[1] - a[1]);

if (process.argv.includes("--write")) {
  writeFileSync(BASELINE, `${JSON.stringify({ count: total, counted: new Date().toISOString().slice(0, 10) }, null, 2)}\n`);
  console.log(`failed-read-count: baseline written: ${total}`);
  process.exit(0);
}
if (process.argv.includes("--list")) for (const [f, n] of byFile.slice(0, 40)) console.log(String(n).padStart(4), f);

const allowed = JSON.parse(readFileSync(BASELINE, "utf8")).count;
if (total > allowed) {
  console.error(`failed-read-count: FAIL: ${total} places turn an error into an empty answer; the most allowed is ${allowed}. Say the failure, or use optionalRead with the reason.`);
  process.exit(1);
}
console.log(`failed-read-count: ${total} places turn an error into an empty answer (the most allowed is ${allowed}); it may only go down${total < allowed ? `. Lower the baseline: node scripts/check-failed-read-count.mjs --write` : ""}`);
