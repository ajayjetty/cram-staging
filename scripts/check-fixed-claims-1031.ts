/**
 * CODE SAYS ONLY WHAT IT READ (BUILD-1031 RULE 3): a sentence code writes about records is filled from the record, or it is not written.
 * This check reads every string the server can show him or hand the model (string and template literals, by TypeScript's parser) and
 * finds two kinds of fixed claim:
 *   fulfilled   a sentence that says a request was met, with nothing read to fill it ("with a cover note matching what you requested")
 *   scripted    an instruction that hands the model a claim to say ("... failed just now ... say that")
 * Each finding is listed with its file and line; the count may not grow past scripts/checks-1031-baseline.json and must reach 0 before
 * a release. It reads our own source and never decides what runs.
 *   npx tsx scripts/check-fixed-claims-1031.ts      (exit 1 when the count grows)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// parse-only: the shapes of a fixed claim in our own strings
const RULES: Array<{ rule: string; re: RegExp }> = [
  { rule: "fulfilled", re: /\b(matching|written for|exactly as|just as|in line with) (what )?(you|they|he) (requested|asked for|asked|wanted)\b/i },
  { rule: "fulfilled", re: /\bas (you|he|they) (requested|asked for|asked)\b/i },
  { rule: "scripted", re: /\bfailed just now\b[^]*\bsay that\b/i },
  { rule: "scripted", re: /\b(say|tell (him|the owner)) (that|exactly)\b[^.]*\b(failed|was saved|is saved|is done|was sent|matching)\b/i },
];
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/node_modules|__tests__/.test(p)) walk(p); } else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !/\.d\.ts$/.test(f)) files.push(p); } }; // parse-only: file names
walk("server"); try { walk("shared"); } catch { /* none */ }
const found: string[] = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (n: ts.Node) => {
    let text: string | null = null;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) text = n.text;
    else if (ts.isTemplateExpression(n)) text = [n.head.text, ...n.templateSpans.map((s) => `\${…}${s.literal.text}`)].join("");
    if (text) for (const { rule, re } of RULES) if (re.test(text)) { found.push(`${rule}  ${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}  "${text.replace(/\s+/g, " ").slice(0, 140)}"`); break; }
    if (!ts.isTemplateExpression(n)) ts.forEachChild(n, visit);
  };
  visit(sf);
}
const base = (JSON.parse(readFileSync("scripts/checks-1031-baseline.json", "utf8")) as Record<string, number>)["fixed-claims"] ?? 0;
console.log(`fixed-claims: ${files.length} files; ${found.length} fixed claim(s) (baseline ${base}; 0 before a release)`);
for (const x of found) console.log(`  ${x}`);
process.exit(found.length > base ? 1 : 0);
