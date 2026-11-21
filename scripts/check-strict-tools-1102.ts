/**
 * THE DEAL'S STRICT WRITE TOOLS AND THE OLD PATHS GONE (the plan 11-02, step 3; the owner: "git shows the old path gone: a banned list in code;
 * the build fails if an old path is present"). A build check ($0, no database, no model): fails with what it found.
 *  1. new_client, open_deal and save_round: each input required, none nullable, 0 optional fields and 0 unions, nothing Claude's strict mode
 *     refuses; each a job the router reaches (server/router/jobs.ts TOOL_AREA).
 *  2. each op a strict tool took is off change_record's list (internal) and marked that tool's own (OpSpec.tool).
 *  3. THE BANNED LIST: no text Claude reads, anywhere in the server, tells it to save a round or open a deal through change_record.
 *  4. A deposit's units: "months" on a deposit is months of rent; months of rent is a deposit's unit only (termsRound.ts unitForTerm);
 *     the round's write applies the table (dealOps.ts newRound).
 *  5. Our letter reads our side's round (generate.ts ourLatestVersion), never the latest round of either side.
 *  6. A refused part is never carried: the call door carries only a tool's declared parts (check-carried-request-1101.ts holds the rest).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
// parse-only: our own source files' text, read by this build check only
const src = (p: string) => readFileSync(p, "utf8");

// 1. The tools, strict and each a job.
const { ROUND_TOOL_CAPABILITIES } = await import("../server/verticals/realestate/capabilities/roundTools");
const { toolSchemaOf } = await import("../server/toolSchema");
const { strictCost, strictForm, strictRefusals, unNullable } = await import("../server/_core/claudeBrain");
const { TOOL_AREA } = await import("../server/router/jobs");
const NAMES = ["new_client", "open_deal", "save_round"];
for (const n of NAMES) {
  const cap = ROUND_TOOL_CAPABILITIES.find((c) => c.name === n);
  if (!cap) { fails.push(`${n}: no such tool`); continue; }
  const t = toolSchemaOf(cap.form, { strict: true });
  if (!t.strict) fails.push(`${n}: its form does not convert to a strict schema`);
  // As the request sends it (claudeClient.ts:312-313): our strict shape back to Claude's, then Claude's strict form.
  const sent = strictForm(unNullable(t.parameters as never));
  const cost = strictCost(sent);
  if (cost.optional || cost.unions) fails.push(`${n}: ${cost.optional} optional field(s) and ${cost.unions} union(s), not 0 and 0`);
  const off = strictRefusals(sent, n);
  if (off.length) fails.push(`${n}: parts strict mode refuses: ${off.join(", ")}`);
  if (!TOOL_AREA[n]) fails.push(`${n}: no job: no area names it (TOOL_AREA)`);
}

// 2. The moved ops are off change_record's list, each marked its tool's own.
const { DEAL_OPS, ROUND_OPS } = await import("../server/verticals/realestate/entities/dealOps");
const want: Record<string, Record<string, string>> = { termsRound: { propose: "save_round" }, deal: { open_deal: "open_deal" } };
const opsOf: Record<string, Record<string, { tool?: string }>> = { termsRound: ROUND_OPS as never, deal: DEAL_OPS as never };
for (const [kind, ops] of Object.entries(want)) for (const [op, tool] of Object.entries(ops)) {
  // An op taken off the list altogether (deal open_deal, toolgen 11-04) is no op to mark: only one still on it must name its tool.
  if (opsOf[kind]?.[op] && opsOf[kind][op].tool !== tool) fails.push(`${kind} op ${op} is not marked ${tool}'s own`);
}
if (ROUND_OPS.propose && !ROUND_OPS.propose.internal) fails.push("termsRound op propose is still offered on change_record's list");
// Off the list since toolgen 11-04 (dealOps.ts OPEN_DEAL_SPEC): gone counts as not offered; on the list it must be internal.
if (DEAL_OPS.open_deal && !DEAL_OPS.open_deal.internal) fails.push("deal op open_deal is still offered on change_record's list");

// 3. THE BANNED LIST: a text Claude reads that sends a round or a deal's open through change_record.
const BANNED: Array<[RegExp, string]> = [
  [/termsRound","op":"propose"/, "change_record {\"kind\":\"termsRound\",\"op\":\"propose\"}"], // parse-only: our own source text
  [/kind termsRound op propose/, "change_record kind termsRound op propose"], // parse-only: our own source text
  [/termsRound op propose/, "termsRound op propose"], // parse-only: our own source text
  [/"kind":"deal","op":"open_deal"/, "change_record {\"kind\":\"deal\",\"op\":\"open_deal\"}"], // parse-only: our own source text
];
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p); } }; // parse-only: source file names
walk("server");
for (const f of files) {
  src(f).split("\n").forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*")) return; // a comment is read by no model
    for (const [re, what] of BANNED) if (re.test(line)) fails.push(`${f}:${i + 1}: tells Claude to use the old path (${what})`);
  });
}

// 4. A deposit's units.
const { unitForTerm, unitsOfTerm } = await import("../server/verticals/realestate/entities/termsRound");
if (unitForTerm("securityDeposit", "months") !== "months_of_rent") fails.push("a deposit's \"months\" is not months of rent");
if (unitForTerm("securityDeposit", "months_of_rent") !== "months_of_rent") fails.push("a deposit does not take months of rent");
if (unitForTerm("securityDeposit", "usd") !== "usd") fails.push("a deposit does not take dollars");
if (unitForTerm("freeRent", "months") !== "months") fails.push("free rent's months changed");
if (unitForTerm("freeRent", "months_of_rent") !== null || unitsOfTerm("term").indexOf("months_of_rent") >= 0) fails.push("months of rent is taken by a term other than the deposit");
if (src("server/verticals/realestate/entities/dealOps.ts").indexOf("const kept = unitForTerm(k, String(u));") < 0) fails.push("the round's write does not apply each term's unit table");

// 5. Our letter reads our side's round.
const gen = src("server/verticals/realestate/generate.ts");
if (gen.indexOf(": ourLatestVersion(businessId, deal.id, deal.kind),") < 0 || /[^r]latestVersion\(businessId, deal\.id/.test(gen)) fails.push("the letter does not read our side's newest round");

// 6. The call door carries only declared parts.
if (src("server/routers.ts").indexOf("carriedInto(biz.id, tool, args, slow.carries ?? [])") < 0) fails.push("the call door carries parts a tool does not declare");

if (fails.length) { console.error(`check-strict-tools-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-strict-tools-1102: PASS. ${NAMES.join(", ")} strict with 0 optional and 0 unions, each a job; termsRound propose and deal open_deal marked their tools' own, off change_record's list; ${BANNED.length} banned old-path texts at 0; a deposit's months are months of rent; our letter reads our round; only declared parts are carried.`);
process.exit(0);
