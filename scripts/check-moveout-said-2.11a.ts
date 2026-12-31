/**
 * EVERY MOVE-OUT IS PRINTED AS HE SAID IT (2.11a; the owner's month rule FIX3; VERDICT-2.11a-2). A build check, $0, no database, no model:
 * in server/, a move-out handed to sayDay without its precision counts 0. A day only would print "March 1, 2027" for "in March", a day he
 * never said (rule 3). Through its period's form (datePrecision.ts periodForm, with its precision) a month prints "March 2027" and a day as
 * a day. Two shapes are counted:
 *  1. a sayDay call whose argument names moveOutOn and does not hand it through periodForm with its precision;
 *  2. in a loop over a record's days that names "moveOutOn", a sayDay call not handed through periodForm.
 * Shown failing first on made-up lines of each shape. And the letter itself: a month prints "March 2027", a day and a move-out on file
 * with no precision print as before.
 *   env -u DATABASE_URL npx tsx scripts/check-moveout-said-2.11a.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Each sayDay call of a file, with its argument's text (balanced parentheses). Pure. */
function sayDayCalls(text: string): Array<{ at: number; arg: string }> {
  const out: Array<{ at: number; arg: string }> = [];
  const re = /\bsayDay\(/g; // parse-only: our own source text, read by this build check only
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let depth = 1, i = m.index + m[0].length;
    for (; i < text.length && depth; i++) { if (text[i] === "(") depth++; else if (text[i] === ")") depth--; }
    out.push({ at: m.index, arg: text.slice(m.index + m[0].length, i - 1) });
  }
  return out;
}

/** The move-outs printed without their precision in one file's text, each by its line. Pure. */
export function unsaidMoveOuts(text: string): number[] {
  text = text.replace(/\r\n/g, "\n");
  const lineOf = (at: number) => text.slice(0, at).split("\n").length;
  const bad = new Set<number>();
  const handed = (arg: string) => arg.includes("periodForm(") && arg.includes("Precision");
  // 1. An argument naming a move-out.
  for (const c of sayDayCalls(text)) if (c.arg.includes("moveOutOn") && !handed(c.arg)) bad.add(lineOf(c.at));
  // 2. A loop over a record's days that names the move-out: its body, to the loop's closing brace at the loop's own indent.
  const loop = /^(\s*)for \(const \[[^\]]*\] of \[[^\n]*"moveOutOn"[^\n]*\n/gm; // parse-only: our own source text
  for (let m = loop.exec(text); m; m = loop.exec(text)) {
    const end = text.indexOf(`\n${m[1]}}`, m.index + m[0].length);
    const body = text.slice(m.index, end < 0 ? text.length : end);
    for (const c of sayDayCalls(body)) if (!c.arg.includes("periodForm(")) bad.add(lineOf(m.index + c.at));
  }
  return Array.from(bad).sort((a, b) => a - b);
}

const fails: string[] = [];
// Red first: one made-up line of each shape is found, and a line handed through periodForm is not.
const madeUp = [
  "const a = `out ${sayDay(m.moveOutOn)}`;",
  "for (const [k, label] of [[\"noticeOn\", \"notice\"], [\"moveOutOn\", \"out\"]] as const) {",
  "  out.push(`${label} ${sayDay(now[k]!)}`);",
  "}",
  "const b = `out ${sayDay(periodForm(m.moveOutOn, m.moveOutOnPrecision))}`;",
].join("\n");
const found = unsaidMoveOuts(madeUp);
if (found.join(",") !== "1,3") fails.push(`the check found lines ${found.join(", ") || "none"} in the made-up text, not 1 and 3`);

// The letter itself (key 1, VERDICT-2.11a-5): "she moves out in March" prints "March 2027", never a day; a day said prints as a day.
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { tenancyValues } = await import("../server/verticals/realestate/tenancyLetter");
const letter = (said: Record<string, string>) => tenancyValues({ t: { tenantName: "Sam Lane" } as never, bizName: "Gate Brokerage", said: said as never }).moveOutOn;
const month = letter({ moveOutOn: "2027-03-01", moveOutOnPrecision: "month" });
if (month !== "March 2027") fails.push(`the letter prints a move-out said as March 2027 as "${month}", not "March 2027"`);
const day = letter({ moveOutOn: "2027-03-14", moveOutOnPrecision: "day" });
if (day !== "March 14, 2027") fails.push(`the letter prints a move-out said as March 14 as "${day}", not "March 14, 2027"`);
const old = letter({ moveOutOn: "2026-11-30" });
if (old !== "November 30, 2026") fails.push(`a move-out on file with no precision prints "${old}", not "November 30, 2026" as before`);

const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p.split("\\").join("/")] : [];
});
let n = 0;
for (const f of files("server")) for (const line of unsaidMoveOuts(readFileSync(f, "utf8"))) { n++; fails.push(`${f}:${line}: a move-out printed as a day only (sayDay without its precision)`); }
if (fails.length) { console.error(`check-moveout-said-2.11a: FAIL (${fails.length})\n${fails.map((x) => `  - ${x}`).join("\n")}`); process.exit(1); }
console.log("check-moveout-said-2.11a: pass (every move-out in server/ is printed with its precision; 0 printed as a day only; the letter prints \"March 2027\" for a month)");
process.exit(0);
