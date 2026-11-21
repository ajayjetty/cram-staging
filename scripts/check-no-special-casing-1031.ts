/**
 * NO SPECIAL-CASING (BUILD-1031): no code, view or check may name a record, address, client, file or page an answer key names; fixes are
 * by mechanism only. Reads our own source with TypeScript's parser: code is the file printed without its comments. A keyed term in code
 * (a string a tool description shows the model, a name) and one in a comment are each counted, and neither count may grow past
 * scripts/checks-1031-baseline.json; code must reach 0 before a release (the release lane lowers the baseline as lanes fix them).
 * scripts/keys is the keys' own place and is not read.
 *   npx tsx scripts/check-no-special-casing-1031.ts      (exit 1 on any keyed term in code, or more in comments than the baseline)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { KEYED_TERMS } from "./keys/terms";

const ROOTS = ["server", "shared", "client/src", "drizzle"];
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/node_modules|__tests__|migrations\/meta/.test(p)) walk(p); } else if (/\.(ts|tsx|sql)$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p); } }; // parse-only: file names
for (const r of ROOTS) try { walk(r); } catch { /* a root this checkout does not have */ }
const lower = KEYED_TERMS.map((t) => t.toLowerCase());
const inCode: string[] = []; const inComments: string[] = [];
const hits = (s: string) => lower.filter((t) => s.toLowerCase().includes(t));
for (const f of files) {
  const src = readFileSync(f, "utf8");
  if (f.endsWith(".sql")) {
    src.split("\n").forEach((l, i) => { const at = l.indexOf("--"); const code = at >= 0 ? l.slice(0, at) : l; const com = at >= 0 ? l.slice(at) : ""; // parse-only: SQL's line comment
      for (const t of hits(code)) inCode.push(`${f}:${i + 1} "${t}"`); for (const t of hits(com)) inComments.push(`${f}:${i + 1} "${t}"`); });
    continue;
  }
  // Code is what the compiler keeps once comments are taken out; a comment's terms are the rest.
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, false, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const code = ts.createPrinter({ removeComments: true }).printFile(sf).toLowerCase();
  const all = src.toLowerCase();
  for (const t of lower) {
    const n = (s: string) => s.split(t).length - 1;
    const c = n(code), a = n(all);
    for (let i = 0; i < c; i++) inCode.push(`${f} "${t}"`);
    for (let i = 0; i < Math.max(0, a - c); i++) inComments.push(`${f} "${t}"`);
  }
}
const B = JSON.parse(readFileSync("scripts/checks-1031-baseline.json", "utf8")) as Record<string, number>;
const base = B["no-special-casing.comments"] ?? 0, baseCode = B["no-special-casing.code"] ?? 0;
console.log(`no-special-casing: ${files.length} files; keyed terms in code ${inCode.length} (baseline ${baseCode}; 0 before a release), in comments ${inComments.length} (baseline ${base})`);
for (const h of inCode) console.log(`  CODE     ${h}`);
if (process.env.SHOW) for (const h of inComments) console.log(`  comment  ${h}`);
process.exit(inCode.length > baseCode || inComments.length > base ? 1 : 0);
