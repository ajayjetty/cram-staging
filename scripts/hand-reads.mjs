// NO SCREEN READS A RECORD BY HAND (step reads2, 10-19). Runs in front of every build, beside no-word-code.
//
// From every tRPC query (what a screen reads), follows each function it calls, through every file, and finds each read of
// a record table written by hand (a select from it, a join on it, db.query.<table>, or SQL text naming it). A record table
// is every table of drizzle/schema.ts but the system tables (server/entities/systemTables.ts). A read inside the contracts
// themselves (the store, the views, the record doors) is the contract's. Every other one fails the build unless its
// function, or a function it is written inside, is named in server/entities/crossAccountReads.ts with its reason.
// It also fails on a view's read across accounts (acrossAccounts, firstAcrossAccounts) made anywhere outside a function
// named there, and on a name there that no longer exists.
//
//   node scripts/hand-reads.mjs            the check
//   node scripts/hand-reads.mjs --list     also every hand read a query reaches, declared or not
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const ts = createRequire(import.meta.url)("typescript");
const LIST = process.argv.includes("--list");
const rel = (f) => relative(ROOT, f).split("\\").join("/");

const schemaFile = join(ROOT, "drizzle/schema.ts");
const tables = new Map();
for (const m of readFileSync(schemaFile, "utf8").matchAll(/export const (\w+) = pgTable\(\s*"([^"]+)"/g)) tables.set(m[1], m[2]); // parse-only: our schema file's table declarations
const system = new Set([...readFileSync(join(ROOT, "server/entities/systemTables.ts"), "utf8").matchAll(/^\s+(\w+): \{ family:/gm)].map((m) => m[1])); // parse-only: the system tables' keys
const record = new Map([...tables].filter(([k]) => !system.has(k)));
const recordSql = new Map([...record].map(([k, v]) => [v.toLowerCase(), k]));

const files = [schemaFile];
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); }
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(p); // parse-only: source file names
  }
};
walk(join(ROOT, "server")); walk(join(ROOT, "shared"));
const program = ts.createProgram(files, { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ESNext, allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: true, baseUrl: ROOT, paths: { "@shared/*": ["./shared/*"] } });
const checker = program.getTypeChecker();
const srcs = program.getSourceFiles().filter((s) => !s.isDeclarationFile && !/node_modules/.test(s.fileName)); // parse-only: file paths

// The contracts' own files: a read in them is the contract's.
const CONTRACT = /^server\/(entities\/(store|view|display|customFields|customFilter|defineEntity|registry|facts|childRows|tableCheck|systemTables)\.ts|records\/(find|query|doors|change|types|registry)\.ts)/; // parse-only: file paths
// The chat turn is the answer path, inventoried apart.
const TURN = /^server\/(chatRouter|turn|_core\/llm|claude|agent)/; // parse-only: file paths
const ROUTER = /^server\/(routers\.ts|routers\/|verticals\/[^/]+\/(router|templatesRouter|deliverablesRouter)\.ts|chatRouter\.ts|_core\/systemRouter\.ts)/; // parse-only: file paths
const ACROSS = new Set(["acrossAccounts", "firstAcrossAccounts"]);

const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n);
const lineOf = (n) => n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1;
function ownName(n) {
  if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) return n.name.getText();
  const p = n.parent;
  if (p && (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p))) return p.name.getText();
  return null;
}
/** The names a function goes by: its own, and each function or property it is written inside. */
function namesOf(fn) {
  const out = [];
  for (let n = fn; n; n = n.parent) {
    if (isFn(n)) { const nm = ownName(n); if (nm) out.push(nm); }
    else if (ts.isPropertyAssignment(n)) out.push(n.name.getText());
  }
  return out;
}
const label = (fn) => `${namesOf(fn)[0] ?? "<fn>"}@${rel(fn.getSourceFile().fileName)}:${lineOf(fn)}`;

function resolveTable(expr) {
  if (!ts.isIdentifier(expr) && !ts.isPropertyAccessExpression(expr)) return null;
  let sym = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expr) ? expr.name : expr);
  if (!sym) return null;
  if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  const d = sym.declarations?.[0];
  if (!d || rel(d.getSourceFile().fileName) !== "drizzle/schema.ts") return null;
  return record.has(sym.name) ? sym.name : null;
}
function declsOf(expr) {
  let sym = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expr) ? expr.name : expr);
  if (!sym) return [];
  if (sym.flags & ts.SymbolFlags.Alias) { try { sym = checker.getAliasedSymbol(sym); } catch { return []; } }
  return sym.declarations ?? [];
}
function fnDeclsOf(expr) {
  const out = [];
  for (const d of declsOf(expr)) {
    const sf = d.getSourceFile();
    if (sf.isDeclarationFile || /node_modules/.test(sf.fileName)) continue; // parse-only: file paths
    if (isFn(d)) out.push(d);
    else if ((ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer && isFn(d.initializer)) out.push(d.initializer);
  }
  return out;
}

// Each function's hand reads, the functions it calls, and every read across accounts through a view.
const reads = new Map();
const calls = new Map();
const across = [];
const add = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
for (const sf of srcs) {
  (function visit(node, owner) {
    if (isFn(node)) { if (owner) add(calls, owner, node); owner = node; }
    if (owner && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const m = node.expression.name.text;
      if (["from", "innerJoin", "leftJoin", "rightJoin", "fullJoin"].includes(m) && node.arguments[0]) { // parse-only: drizzle's method names
        const t = resolveTable(node.arguments[0]);
        if (t) add(reads, owner, `${t}:${lineOf(node)}`);
      }
      if (ACROSS.has(m) && declsOf(node.expression).some((d) => rel(d.getSourceFile().fileName) === "server/entities/view.ts")) across.push({ owner, node });
    }
    if (owner && ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "query" && record.has(node.name.text)) add(reads, owner, `${node.name.text}:${lineOf(node)}`);
    if (owner && (ts.isTaggedTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node))) {
      const txt = node.getText();
      // parse-only: SQL text naming a table
      for (const mm of txt.matchAll(/\b(?:from|join)\s+"?(\w+)"?/gi)) { const k = recordSql.get(mm[1].toLowerCase()); if (k && /select|join/i.test(txt)) add(reads, owner, `${k}:${lineOf(node)}`); } // parse-only: SQL text
    }
    if (owner && (ts.isCallExpression(node) || ts.isNewExpression(node)) && node.expression) for (const d of fnDeclsOf(node.expression)) add(calls, owner, d);
    if (owner && ts.isIdentifier(node) && node.parent && ts.isCallExpression(node.parent) && node.parent.arguments.includes(node)) for (const d of fnDeclsOf(node)) add(calls, owner, d);
    ts.forEachChild(node, (c) => visit(c, owner));
  })(sf, null);
}

// The declared list, read from its file's own literal.
function declared(name) {
  const sf = program.getSourceFile(join(ROOT, "server/entities/crossAccountReads.ts"));
  if (!sf) throw new Error("server/entities/crossAccountReads.ts is missing");
  let out = null;
  (function visit(n) {
    if (ts.isVariableDeclaration(n) && n.name.getText() === name && n.initializer && ts.isArrayLiteralExpression(n.initializer)) {
      out = n.initializer.elements.map((e) => Object.fromEntries(e.properties.map((p) => [p.name.getText(), p.initializer.text])));
    }
    ts.forEachChild(n, visit);
  })(sf);
  if (!out) throw new Error(`crossAccountReads.ts: no ${name}`);
  return out;
}
const declaredReads = declared("CROSS_ACCOUNT_READS");
const isDeclared = (fn) => {
  const f = rel(fn.getSourceFile().fileName);
  const names = namesOf(fn);
  return declaredReads.some((d) => d.file === f && names.includes(d.read));
};
const problems = [];
// A name on the list that names no function in its file.
const namedIn = new Map();
for (const sf of srcs) (function visit(n) {
  if (isFn(n)) for (const nm of namesOf(n)) add(namedIn, rel(sf.fileName), nm);
  ts.forEachChild(n, visit);
})(sf);
for (const d of declaredReads) if (!namedIn.get(d.file)?.has(d.read)) problems.push(`crossAccountReads.ts names ${d.read} in ${d.file}, which is not there: take it off the list`);

// Every query procedure, and each hand read it reaches.
const procs = [];
for (const sf of srcs) {
  if (!ROUTER.test(rel(sf.fileName))) continue;
  (function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "query" && /Procedure/.test(node.expression.expression.getText().slice(0, 400)) && node.arguments[0] && isFn(node.arguments[0])) { // parse-only: tRPC's builder names
      procs.push({ at: `${rel(sf.fileName)}:${lineOf(node)}`, fn: node.arguments[0] });
    }
    ts.forEachChild(node, visit);
  })(sf);
}
const reached = new Map();
for (const p of procs) {
  const seen = new Set();
  const stack = [[p.fn, 0]];
  while (stack.length) {
    const [fn, depth] = stack.pop();
    if (seen.has(fn)) continue;
    seen.add(fn);
    const f = rel(fn.getSourceFile().fileName);
    if (CONTRACT.test(f) || (depth > 0 && TURN.test(f))) continue;
    if (reads.has(fn)) { if (!reached.has(fn)) reached.set(fn, new Set()); reached.get(fn).add(p.at); }
    for (const c of calls.get(fn) ?? []) stack.push([c, depth + 1]);
  }
}
let ok = 0;
for (const [fn, by] of reached) {
  const what = `${label(fn)} [${[...reads.get(fn)].join(", ")}]`;
  if (isDeclared(fn)) { ok++; if (LIST) console.log(`declared  ${what} (${by.size} queries)`); continue; }
  problems.push(`a screen reads a record by hand: ${what}, reached by ${by.size} quer${by.size === 1 ? "y" : "ies"} (first ${[...by][0]}). Read it through its contract (its store or a view), or, when it reads across accounts on purpose, name it in server/entities/crossAccountReads.ts with why.`);
}
for (const { owner, node } of across) {
  if (!isDeclared(owner)) problems.push(`a read across accounts outside the declared list: ${node.expression.getText()} in ${label(owner)}. Name its function in server/entities/crossAccountReads.ts with why, or read this account's rows.`);
}

console.log(`hand-reads: ${procs.length} queries; ${reached.size} hand reads of a record table reached, ${ok} declared; ${across.length} view reads across accounts`);
if (problems.length) {
  console.error(`hand-reads: ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
