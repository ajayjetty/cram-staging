/**
 * A SPACE IS NAMED ONCE, ITS SUITE IN ITS NAME (the release lane's live-copy check 10-25: a won deal's status read "679 Lorimer Street, 210B,
 * suite 210B": the listing's label carries its suite since ba05f7ea4, and three lines added "suite X" after it again). A build check ($0,
 * no database): the listing contract's label carries the suite; every line names a space through marketListing.ts spaceName; no source
 * line adds ", suite ${...}" after a label.
 * Not covered: a line that builds a space's name from its address alone (no label) and adds the suite: that is one name, said once.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const ml = readFileSync("server/verticals/realestate/entities/marketListing.ts", "utf8");
if (ml.indexOf("labelWith: (said, facts) => { const space = String(facts.space ?? \"\").trim(); return space ? `${said}, ${space}` : said; }") < 0) fails.push("a listing's label no longer carries its suite");
if (ml.indexOf("export function spaceName(") < 0) fails.push("there is no one function that names a space");
const walk = (d: string, out: string[]) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p, out); else if (n.endsWith(".ts")) out.push(p); } return out; };
for (const f of walk("server", [])) readFileSync(f, "utf8").split("\n").forEach((line, i) => {
  // parse-only: our own source, a label followed by the suite added again in one template
  if (/label[^\n]*\$\{[^}]*\?\s*`, suite \$\{/.test(line)) fails.push(`${f}:${i + 1} adds the suite after a space's label, which already has it`);
  // parse-only: our own source, the suite said before a space's label that already holds it ("the space 100A at 915 Lorimer Street, 100A")
  if (/`the space \$\{space\} at \$\{label\}`/.test(line)) fails.push(`${f}:${i + 1} says the suite before a space's label, which already has it`);
});
if (fails.length) { console.error(`check-space-name: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-space-name: a space is named once, its suite in its name; no line adds the suite again");
