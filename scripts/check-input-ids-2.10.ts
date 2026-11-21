/**
 * AN ID FROM AN OPERATION'S PATCH IS A NUMBER OR A TYPED REFUSAL, NEVER NaN IN SQL (DECISIONS 1ep; the reliability run on a81406725:
 * clientTalkEntry.record with no dealId reached SQL as NaN, 22P02; listing_check.record with no listingId said "There is no listing #NaN").
 * A build check, $0, no database, no model:
 *  1. records/inputId.ts: a whole positive number (or its digits) is the id; absent, null, "", a word, a fraction, 0 or less refuse as data
 *     {refused: "missing", field}, thrown as the change door's refusal (RefusedWrite, change.ts).
 *  2. The class at 0: no operation's run in the record doors (server/**\/entities, files named *Ops, *Door, *Counter) takes Number() of an id
 *     straight from its patch or arguments. Red on a81406725: 32 such reads in 19 files.
 *   env -u DATABASE_URL npx tsx scripts/check-input-ids-2.10.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { inputId } = await import("../server/records/inputId");
const { RefusedWrite } = await import("../server/entities/store");
const fails: string[] = [];
// 1.
for (const [v, want] of [[41, 41], ["41", 41]] as const) { try { if (inputId(v, "dealId") !== want) fails.push(`inputId(${JSON.stringify(v)}) is not ${want}`); } catch { fails.push(`inputId(${JSON.stringify(v)}) was refused`); } }
for (const v of [undefined, null, "", "abc", 1.5, 0, -3, NaN, true]) {
  try { inputId(v, "dealId"); fails.push(`inputId(${String(v)}) gave an id`); }
  catch (e) {
    if (!(e instanceof RefusedWrite)) { fails.push(`inputId(${String(v)}) threw something other than the door's refusal`); continue; }
    const line = JSON.parse(e.words.split("\n").pop() ?? "{}") as { data?: { refused?: string; field?: string } };
    if (line.data?.refused !== "missing" || line.data?.field !== "dealId") fails.push(`inputId(${String(v)}) refused without {refused: missing, field: dealId}: ${e.words}`);
  }
}
// 2.
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });
// parse-only: our own source text, read by this build check only
const bare = /Number\((?:args|patch|input|p)\??\.\w*[Ii]ds?\)/;
// parse-only: the record doors' operation files, by their own file names
const opFile = /\/entities\/[^/]*(Ops|Door|Counter)\.ts$/;
const found = files("server").filter((f) => opFile.test(f)).flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => [f, i + 1, l] as const).filter(([, , l]) => bare.test(l) && !/^\s*(\/\/|\*)/.test(l)));
for (const [f, n] of found) fails.push(`${f}:${n} takes Number() of an id straight from its patch or arguments`);
if (fails.length) { console.error(`check-input-ids-2.10: FAIL (${fails.length})\n${fails.map((x) => `  - ${x}`).join("\n")}`); process.exit(1); }
console.log("check-input-ids-2.10: pass (an operation's id is a number or the typed refusal {refused: missing, field}; 0 Number() of a patch's id in the record doors)");
process.exit(0);
