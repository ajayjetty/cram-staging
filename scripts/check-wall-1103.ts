/**
 * THE WALL FOR THE 39 TABLES HOLDS (MASTER 11-03 item 2.9, case T; IMPACT-2.9, passed by the checker). A build check, $0, no database.
 * It fails when:
 *  1. migration 0225 and server/tenantPolicies.ts WALL_39_RULES differ: a table in one and not the other, or a policy that is not its
 *     rule's shape (own, ownOrNone, shared, platform, as 0016 writes them), or a table without ENABLE and FORCE ROW LEVEL SECURITY;
 *  2. a reader that crosses accounts on purpose moves where a scope can reach it (the checker's condition, VERDICT-2.9-4):
 *     - repeatTick (repairRules.ts) and followUpTick (followUpRules.ts) are called from anywhere but the module's boot timers
 *       (verticals/realestate/index.ts), which run outside any scope;
 *     - planRows() with no business (the read across businesses) is called from anywhere but followUpTick;
 *     - a chatRounds row is written anywhere but roundTrace.ts flushRounds, or flushRounds writes it outside outsideScope.
 * Each rule is first shown to fail on made-up text.
 *   env -u DATABASE_URL npx tsx scripts/check-wall-1103.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { WALL_39_RULES, type Rule } from "../server/tenantPolicies";

const MIGRATION = "drizzle/migrations/0225_tenant_wall_39.sql";
const OWN = `USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id())`;
const SHAPE: Partial<Record<Rule["kind"], string>> = {
  own: OWN,
  ownOrNone: `USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id() OR "businessId" IS NULL)`,
  shared: "USING (true) WITH CHECK (true)",
  platform: "USING (false) WITH CHECK (false)",
};

/** What a migration's text says against a rule list. Pure. */
export function migrationBreaks(sql: string, rules: Rule[]): string[] {
  const out: string[] = [];
  // parse-only: the migration's own statements, as this file writes them
  const policies = new Map(Array.from(sql.matchAll(/CREATE POLICY "([^"]+)_tenant" ON "([^"]+)" (.+);/g)).map((m) => [m[2], m[3]] as [string, string]));
  for (const r of rules) {
    const want = SHAPE[r.kind];
    if (!want) { out.push(`${r.table}: rule kind ${r.kind} is not one this migration writes`); continue; }
    const got = policies.get(r.table);
    if (got == null) out.push(`${r.table}: no policy in ${MIGRATION}`);
    else if (got !== want) out.push(`${r.table}: its policy is not the ${r.kind} shape: ${got}`);
    for (const st of [`ALTER TABLE "${r.table}" ENABLE ROW LEVEL SECURITY;`, `ALTER TABLE "${r.table}" FORCE ROW LEVEL SECURITY;`]) if (!sql.includes(st)) out.push(`${r.table}: missing ${st}`);
  }
  for (const t of policies.keys()) if (!rules.some((r) => r.table === t)) out.push(`${t}: a policy in ${MIGRATION} with no rule in WALL_39_RULES`);
  return out;
}

/** Every server file's text, by path. */
function serverFiles(dir = "server", out = new Map<string, string>()): Map<string, string> {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) serverFiles(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n)) out.set(p.split("\\").join("/"), readFileSync(p, "utf8"));
  }
  return out;
}

/** Where the unscoped readers and chatRounds' writer are reached, against where they may be. Pure. */
export function scopeBreaks(files: Map<string, string>): string[] {
  const out: string[] = [];
  // parse-only: names and calls in source text, for this build check only
  // A comment naming a function is not a call to it: block and line comments are left out first.
  const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
  const called = (name: string) => Array.from(files).filter(([, t]) => new RegExp(`\\b${name}\\b`).test(code(t))).map(([f]) => f);
  for (const [fn, home] of [["repeatTick", "server/verticals/realestate/repairRules.ts"], ["followUpTick", "server/verticals/realestate/followUpRules.ts"]] as const) {
    for (const f of called(fn)) if (f !== home && f !== "server/verticals/realestate/index.ts") out.push(`${fn} is reached from ${f}: it reads across accounts and must stay on the boot timers, outside any scope`);
  }
  const follow = files.get("server/verticals/realestate/followUpRules.ts") ?? "";
  const bare = Array.from(follow.matchAll(/planRows\(\s*\)/g)).length;
  const tick = follow.slice(follow.indexOf("export async function followUpTick"));
  if (bare !== Array.from(tick.matchAll(/planRows\(\s*\)/g)).length || bare > 1) out.push("planRows() with no business (the read across businesses) is called outside followUpTick");
  for (const f of called("chatRounds")) {
    const t = files.get(f)!;
    if (/insert\(\s*chatRounds\s*\)|update\(\s*chatRounds\s*\)|delete\(\s*chatRounds\s*\)/.test(t) && f !== "server/_core/roundTrace.ts") out.push(`${f} writes chatRounds: its one writer is roundTrace.ts flushRounds, outside any scope`);
  }
  const trace = files.get("server/_core/roundTrace.ts") ?? "";
  const flush = trace.slice(trace.indexOf("export async function flushRounds"));
  const ins = flush.indexOf("insert(chatRounds)"), wrap = flush.indexOf("outsideScope(async");
  if (ins < 0 || wrap < 0 || wrap > ins) out.push("roundTrace.ts flushRounds does not write chatRounds inside outsideScope");
  return out;
}

const fails: string[] = [];
// ── Shown to fail where it should, on made-up text ───────────────────────────────────────────────────────
const ok = `ALTER TABLE "a" ENABLE ROW LEVEL SECURITY;\nALTER TABLE "a" FORCE ROW LEVEL SECURITY;\nCREATE POLICY "a_tenant" ON "a" ${OWN};`;
const ruleA: Rule[] = [{ table: "a", kind: "own" }];
if (migrationBreaks(ok, ruleA).length) fails.push("self-test: a matching migration was failed");
if (!migrationBreaks(ok.replace(OWN, SHAPE.shared!), ruleA).length) fails.push("self-test: a policy of the wrong shape was not caught");
if (!migrationBreaks(ok.replace(/ALTER TABLE "a" FORCE[^\n]*\n/, ""), ruleA).length) fails.push("self-test: a table without FORCE was not caught");
if (!migrationBreaks(ok, [...ruleA, { table: "b", kind: "own" }]).length) fails.push("self-test: a rule with no policy was not caught");
const goodFiles = new Map([
  ["server/verticals/realestate/repairRules.ts", "export async function repeatTick() {}"],
  ["server/verticals/realestate/index.ts", "setInterval(() => repeatTick(), 1); followUpTick();"],
  ["server/verticals/realestate/followUpRules.ts", "async function planRows(b?: number) {}\nexport async function followUpTick() { await planRows(); }"],
  ["server/_core/roundTrace.ts", "export async function flushRounds() { await outsideScope(async () => { await db.insert(chatRounds).values(r); }); }"],
]);
if (scopeBreaks(goodFiles).length) fails.push(`self-test: the code as it is was failed: ${scopeBreaks(goodFiles).join("; ")}`);
const moved = (f: string, t: string) => new Map([...goodFiles, [f, t]]);
if (!scopeBreaks(moved("server/routers.ts", "withBusinessScope(1, () => repeatTick())")).length) fails.push("self-test: repeatTick reached from a route was not caught");
if (!scopeBreaks(moved("server/verticals/realestate/followUpRules.ts", "async function planRows(b?: number) {}\nexport function x() { planRows(); }\nexport async function followUpTick() { await planRows(); }")).length) fails.push("self-test: planRows() outside followUpTick was not caught");
if (!scopeBreaks(moved("server/_core/roundTrace.ts", "export async function flushRounds() { await db.insert(chatRounds).values(r); }")).length) fails.push("self-test: chatRounds written outside outsideScope was not caught");
if (!scopeBreaks(moved("server/chatRouter.ts", "await db.insert(chatRounds).values(r);")).length) fails.push("self-test: a second chatRounds writer was not caught");
if (scopeBreaks(moved("server/verticals/realestate/entities/followUpOps.ts", "/** comes up on its day (followUpRules.ts followUpTick) */\nexport const x = 1; // repeatTick runs at boot")).length) fails.push("self-test: a comment naming a timer was failed as a call");

// ── This tree ───────────────────────────────────────────────────────────────────────────────────────────
fails.push(...migrationBreaks(readFileSync(MIGRATION, "utf8"), WALL_39_RULES));
fails.push(...scopeBreaks(serverFiles()));
if (WALL_39_RULES.length !== 39) fails.push(`WALL_39_RULES has ${WALL_39_RULES.length} rules, not 39`);

if (fails.length) { console.error(`check-wall-1103: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-wall-1103: pass (0225 matches WALL_39_RULES, ${WALL_39_RULES.length} tables; the timers' reads and chatRounds' writer stay outside any scope)`);
process.exit(0);
