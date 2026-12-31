/**
 * EMPTY MEANS UNKNOWN (BUILD-1031 RULE 4, the owner 10-30): a field with no value is unknown; never filled from another field, never
 * guessed, never counted as met. This check reads the server's code with TypeScript's parser and lists, by file and line, every place a
 * record's field (a fact name of the registry) is read with a stand-in when it is empty:
 *   substitute   one field filled from another: `l.maxContigSf ?? l.sfMax`, `x.rentMin || x.rentMax` (both sides registry fields, different)
 *   default      a field filled with a fixed value: `l.gradeDoorCount ?? 0`, `s.rentBasis || "NNN"` (an empty string is not counted)
 *   met          an empty field counted as met: `?? true`, or `x.f == null ? true : …`, or `if (x.f == null) return true`
 *   zone         a time zone written in as a stand-in, whatever field it stands for (the desk's ruling 10-30): a zone literal
 *                ("America/Los_Angeles") after `??` or `||`, as a parameter's default, held in a constant (DEFAULT_TZ = "..."), or
 *                written into an object's field ({ timeZone: "..." })
 * A site that only shares a name with a registry fact (a turn's user id, a form blank's part, a page footer's sign-off) is marked on its
 * line, or the line above, `rule4-ok: <why it is not a record's value>` (a reason of at least three words); a marked site is counted and
 * listed apart as "marked", never against the counts. A mark with no reason does not count as a mark.
 * Each count may not grow past scripts/checks-1031-baseline.json and must reach 0 before a release (the lanes list and fix their own;
 * the release lane collects the list in REPORT.md). It reads our own code and never decides what runs.
 *   npx tsx scripts/check-empty-unknown-1031.ts      (SHOW=1 lists every place; exit 1 when a count grows)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const { allContracts } = await import("../server/entities/registry");
const FACTS = new Set<string>();
for (const c of await allContracts()) for (const k of Object.keys((c as unknown as { facts: Record<string, unknown> }).facts)) FACTS.add(k);
for (const generic of ["id", "name", "label", "kind", "status", "title", "notes", "type"]) FACTS.delete(generic); // every record has these; not a value of the trade
// Names that are fact names of some kind but far more often the code's own words (a count n, a chat message, a value in a filter, the
// model, a channel's platform, a list's category): read as a record's field they flagged mostly counters and settings (the bug lane's
// triage of its 257, 10-30). Passed over; a real fallback on one of them is found by its other field.
for (const common of ["n", "message", "value", "model", "platform", "category"]) FACTS.delete(common);

const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/node_modules|__tests__/.test(p)) walk(p); } else if (/\.tsx?$/.test(f) && !/\.(test|d)\.tsx?$/.test(f)) files.push(p); } }; // parse-only: file names
walk("server");
const fieldOf = (e: ts.Expression): string | null => {
  let x = e;
  while (ts.isParenthesizedExpression(x) || ts.isNonNullExpression(x) || ts.isAsExpression(x)) x = x.expression;
  if (ts.isPropertyAccessExpression(x)) return FACTS.has(x.name.text) ? x.name.text : null;
  if (ts.isElementAccessExpression(x) && ts.isStringLiteral(x.argumentExpression)) return FACTS.has(x.argumentExpression.text) ? x.argumentExpression.text : null;
  return null;
};
// A fixed value that stands for a fact: a number, false, or words. An empty string is no value said (a blank in print), not a guess.
// "not on file" is Rule 4's own words for an empty field: said as unknown, not a value in its place.
const isFixed = (e: ts.Expression) => ts.isNumericLiteral(e) || ((ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && e.text !== "" && e.text.trim().toLowerCase() !== "not on file") || e.kind === ts.SyntaxKind.FalseKeyword || (ts.isPrefixUnaryExpression(e) && ts.isNumericLiteral(e.operand));
const isTrue = (e: ts.Expression) => e.kind === ts.SyntaxKind.TrueKeyword;
const isNullTest = (e: ts.Expression): string | null => {
  if (!ts.isBinaryExpression(e)) return null;
  const op = e.operatorToken.kind;
  if (op !== ts.SyntaxKind.EqualsEqualsToken && op !== ts.SyntaxKind.EqualsEqualsEqualsToken) return null;
  const nul = (x: ts.Expression) => x.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(x) && x.text === "undefined");
  return nul(e.right) ? fieldOf(e.left) : nul(e.left) ? fieldOf(e.right) : null;
};

const found: Record<"substitute" | "default" | "met" | "zone", string[]> = { substitute: [], default: [], met: [], zone: [] };
// parse-only: an IANA zone's shape, "Area/City"
const isZone = (e: ts.Expression | undefined) => !!e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && /^(Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific|US|Etc)\/[A-Za-z_]+(\/[A-Za-z_]+)?$/.test(e.text);
const marked: string[] = [];
// parse-only: the mark a person writes beside a site, with its reason
const MARK = /rule4-ok:\s*(\S+\s+\S+\s+\S+.*)$/;
for (const f of files) {
  const src = readFileSync(f, "utf8").replace(/\r\n/g, "\n");
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = src.split("\n");
  const markOf = (n: ts.Node) => { const i = sf.getLineAndCharacterOfPosition(n.getStart()).line; return (lines[i].match(MARK) ?? (i > 0 ? lines[i - 1].match(MARK) : null))?.[1] ?? null; };
  const put = (k: "substitute" | "default" | "met" | "zone", n: ts.Node) => { const why = markOf(n); if (why) marked.push(`${k}  ${at(n)}  [rule4-ok: ${why.trim().slice(0, 80)}]`); else found[k].push(at(n)); };
  const at = (n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}  ${n.getText().replace(/\s+/g, " ").slice(0, 110)}`;
  const visit = (n: ts.Node) => {
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || n.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
      const a = fieldOf(n.left);
      if (a) {
        const b = fieldOf(n.right);
        if (b && b !== a) put("substitute", n);
        else if (isTrue(n.right)) put("met", n);
        else if (isFixed(n.right)) put("default", n);
      }
    }
    if (ts.isConditionalExpression(n) && isNullTest(n.condition) && isTrue(n.whenTrue)) put("met", n);
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || n.operatorToken.kind === ts.SyntaxKind.BarBarToken) && isZone(n.right)) put("zone", n);
    if (ts.isParameter(n) && isZone(n.initializer)) put("zone", n);
    if (ts.isVariableDeclaration(n) && isZone(n.initializer)) put("zone", n);
    // a zone written into an object's field ({ timeZone: "America/Los_Angeles" }), the same stand-in in another form
    if (ts.isPropertyAssignment(n) && isZone(n.initializer)) put("zone", n);
    if (ts.isIfStatement(n) && isNullTest(n.expression)) {
      const t = n.thenStatement;
      const ret = ts.isReturnStatement(t) ? t : ts.isBlock(t) && t.statements.length === 1 && ts.isReturnStatement(t.statements[0]) ? t.statements[0] : null;
      if (ret?.expression && isTrue(ret.expression)) put("met", n);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
const B = JSON.parse(readFileSync("scripts/checks-1031-baseline.json", "utf8")) as Record<string, number>;
let grew = false;
for (const k of ["substitute", "default", "met", "zone"] as const) {
  const base = B[`empty-unknown.${k}`] ?? 0;
  if (found[k].length > base) grew = true;
  console.log(`empty-unknown.${k}: ${found[k].length} (baseline ${base}; 0 before a release)`);
  if (process.env.SHOW) for (const x of found[k]) console.log(`  ${k}  ${x}`);
}
console.log(`empty-unknown.marked: ${marked.length} (rule4-ok, each with its reason; listed, not counted)`);
if (process.env.SHOW) for (const x of marked) console.log(`  marked  ${x}`);
process.exit(grew ? 1 : 0);
