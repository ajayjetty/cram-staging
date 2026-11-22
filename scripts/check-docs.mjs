// THE DOCS POINT AT THINGS THAT EXIST, AND THE README HAS NO CLAIM WITHOUT A PROOF ROW.
//  1. Every relative link in a Markdown file opens a file in this repo. (Outside links are not fetched: the build has no network to rely on.)
//  2. Every path in backticks in ARCHITECTURE.md exists.
//  3. Every feature bullet of the README's use cases names a proof row: quality/CLAIMS.md has a row per claim, and a bullet is
//     mapped there by its bold lead-in.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const fails = [];
const md = execSync("git ls-files '*.md'", { encoding: "utf8" }).split("\n").filter(Boolean).filter((f) => existsSync(f));
for (const f of md) {
  const text = readFileSync(f, "utf8").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const to = m[1].split("#")[0].split(":")[0];
    if (!to || /^[a-z]+$/i.test(m[1].split(":")[0]) && m[1].includes(":")) continue;
    if (!existsSync(join(dirname(f), to))) fails.push(`${f}: a link to ${m[1]} opens nothing`);
  }
}
for (const m of readFileSync("ARCHITECTURE.md", "utf8").matchAll(/`([a-zA-Z_.][^` ]*\/[^` ]*\.[a-z]{2,4})`/g)) {
  if (!existsSync(m[1])) fails.push(`ARCHITECTURE.md names ${m[1]}, which does not exist`);
}
const claims = readFileSync("quality/CLAIMS.md", "utf8");
const readme = readFileSync("README.md", "utf8");
const uses = readme.slice(readme.indexOf("## Use cases"));
const leads = [...uses.slice(0, uses.indexOf("\n## ", 5) < 0 ? undefined : uses.indexOf("\n## ", 5)).matchAll(/^- \*\*([^*]+?)\.?\*\*/gm)].map((m) => m[1].replace(/:$/, (x) => (m[1].startsWith("Not there") ? x : "")));
for (const l of leads) if (!claims.includes(`README: ${l}`)) fails.push(`README's "${l}" has no row in quality/CLAIMS.md`);
if (fails.length) { console.error(`check-docs: FAIL (${fails.length})\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-docs: ${md.length} Markdown files, every relative link opens; ARCHITECTURE.md's paths exist; ${leads.length} README bullets each have a proof row`);
