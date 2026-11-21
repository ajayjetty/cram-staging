// EVERY SETTING THE CODE READS IS ON THE ONE LIST, AND .env.example NAMES EVERY SETTING ON IT.
// Fails when server code reads process.env.NAME for a name that server/_core/settings.ts does not list, or when a listed
// setting (that is not set by the platform itself) is missing from .env.example.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execSync("git ls-files server shared", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter((f) => f.endsWith(".ts"));
const read = new Map();
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[["']([A-Z][A-Z0-9_]+)["']\]/g)) { // parse-only: code syntax
    const name = m[1] ?? m[2];
    if (!read.has(name)) read.set(name, f);
  }
}
const settings = readFileSync("server/_core/settings.ts", "utf8");
const listed = new Set([...settings.matchAll(/S\("([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1])); // parse-only: code syntax
const ambient = new Set([...settings.matchAll(/S\("([A-Z][A-Z0-9_]+)"[^\n]*ambient: true/g)].map((m) => m[1])); // parse-only: code syntax
const example = readFileSync(".env.example", "utf8");
const inExample = new Set([...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1])); // parse-only: env file syntax

const notListed = [...read].filter(([n]) => !listed.has(n)).map(([n, f]) => `${n} (read in ${f})`);
const notInExample = [...listed].filter((n) => !ambient.has(n) && !inExample.has(n));
const fails = [...notListed.map((x) => `read by code, not on the settings list: ${x}`), ...notInExample.map((n) => `on the settings list, missing from .env.example: ${n}`)];
if (fails.length) { console.error(`check-settings-list: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-settings-list: ${read.size} settings read by code, all on the list of ${listed.size}; .env.example names every one that is yours to set`);
