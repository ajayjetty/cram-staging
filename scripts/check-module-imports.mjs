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
if (fails.length) { console.error(`check-module-imports: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-module-imports: ${files.length} module file(s); none imports an industry folder or another module`);
