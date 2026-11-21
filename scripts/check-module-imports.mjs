// A MODULE STANDS ON ITS OWN: nothing under server/modules/ may import from an industry folder (server/verticals/), and no
// module may import another module. A module may import shared server code.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const files = execSync("git ls-files server/modules", { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"));
const fails = [];
for (const f of files) {
  const own = f.split("/").slice(0, 3).join("/"); // server/modules/<name>
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) { // parse-only: import syntax
    const target = path.normalize(path.join(path.dirname(f), m[1]));
    if (target.startsWith("server/verticals/")) fails.push(`${f} imports an industry folder: ${m[1]}`);
    else if (target.startsWith("server/modules/") && !target.startsWith(`${own}/`) && target !== own) fails.push(`${f} imports another module: ${m[1]}`);
  }
}
// THE CORE DOES NOT IMPORT AN INDUSTRY: shared server code reaches a trade only through the module contract
// (server/verticals/types.ts, registry.ts). The files that still import an industry folder directly are listed in
// quality/core-imports-industry.json. That list may only get shorter: a new file fails the build.
const KNOWN = new Set(JSON.parse(readFileSync("quality/core-imports-industry.json", "utf8")));
const core = execSync("git ls-files server shared", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n")
  .filter((f) => (f.endsWith(".ts") || f.endsWith(".tsx")) && !f.startsWith("server/verticals/") && !f.startsWith("server/modules/"));
const importing = new Set();
for (const f of core) {
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) { // parse-only: import syntax
    const target = path.normalize(path.join(path.dirname(f), m[1]));
    // The registry and the contract's own files are the door; an industry's own folder is anything deeper.
    if (/^server\/verticals\/[^/]+\//.test(target)) importing.add(f); // parse-only: a path's shape
  }
}
for (const f of importing) if (!KNOWN.has(f)) fails.push(`${f} imports an industry folder directly; ask through the module contract instead`);
for (const f of KNOWN) if (!importing.has(f)) fails.push(`${f} no longer imports an industry folder: take it off quality/core-imports-industry.json`);

if (fails.length) { console.error(`check-module-imports: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-module-imports: ${files.length} module file(s), none imports an industry folder or another module; ${importing.size} core file(s) still import an industry folder directly (the list may only shrink)`);
