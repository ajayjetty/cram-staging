// THE NAME GUARD: the build fails if a private term appears anywhere in the repo.
//
// The terms are never kept in the repo. Give them at run time, one per line or with commas between:
//
//   NAME_GUARD_TERMS="First Last,Some Company" pnpm run names:check
//   NAME_GUARD_FILE=/path/outside/the/repo/terms.txt pnpm run names:check
//
// In a checks workflow, put the list in a secret and pass it as NAME_GUARD_TERMS. With no terms given the check passes
// and says that it checked nothing, so nobody mistakes an empty run for a clean sweep.
//
// A hit is reported by file, line and the term's NUMBER in the list, never by the term itself, so the private list does
// not end up in a build log.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const fromFile = process.env.NAME_GUARD_FILE ? readFileSync(process.env.NAME_GUARD_FILE, "utf8") : "";
const terms = `${process.env.NAME_GUARD_TERMS ?? ""}\n${fromFile}`
  .split(/[\n,]/) // parse-only: a list split at its commas and line ends
  .map((t) => t.trim().toLowerCase())
  .filter((t) => t.length >= 3);

if (!terms.length) {
  console.log("name-guard: no terms were given, so nothing was checked. Set NAME_GUARD_TERMS or NAME_GUARD_FILE.");
  process.exit(0);
}

const files = execSync("git ls-files", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean);
const hits = [];
for (const file of files) {
  if (file === "pnpm-lock.yaml") continue;
  let text;
  try { text = readFileSync(file, "utf8"); } catch { continue; }
  if (text.includes("\u0000")) continue; // a binary file
  const nameLower = file.toLowerCase();
  terms.forEach((term, n) => { if (nameLower.includes(term)) hits.push(`${file}: the file's own name holds term #${n + 1}`); });
  const lines = text.toLowerCase().split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (let n = 0; n < terms.length; n++) if (lines[i].includes(terms[n])) hits.push(`${file}:${i + 1}: term #${n + 1}`);
  }
}

if (hits.length) {
  console.error(`name-guard: FAIL, ${hits.length} place(s) hold a private term:\n  ${hits.slice(0, 200).join("\n  ")}`);
  process.exit(1);
}
console.log(`name-guard: ${files.length} files checked against ${terms.length} term(s); none found`);
