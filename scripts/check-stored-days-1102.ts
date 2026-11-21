/**
 * A STORED DAY IS SAID AS EXACT AS IT WAS SAID, ON EVERY GENERIC PATH (T6, the desk 11-02: a month-only move-in, "by March 2027", was said
 * back in the tool's result as "March 1, 2027", a day nobody gave; rule 3). A build check ($0, no database, no model): fails with what it
 * found.
 *  1. Every date fact of every contract that keeps a precision beside it, kept as a month, is said as its month through the one formatter
 *     (display.ts storedDaySaid) and each renderer that says a record's day: a value with its record (factValueSaid, as writtenSaid and
 *     movedSaid call it), a change line (changeLines), an undo line (backLines). None says the first of the month.
 *  2. The search's needs line says a month-only move-in as its month (requirement.ts moveInCriterion with the say's typed precision).
 *  3. THE BANNED LIST: the move-in criterion made without its precision, and a date said by valueSaid on the record display, at 0.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
await import("../server/routers");
const { everyContract } = await import("../server/entities/registry");
const { allModules } = await import("../server/verticals/registry");
const { storedDaySaid, factValueSaid, changeLines, backLines } = await import("../server/entities/display");

// parse-only: a rendered line, read by this build check only, for the first day of a month said as a day
const FINER = /\b(Mar(ch)?|3\/)\s*1(st)?\b,?\s*2027|2027-03-01/;
let n = 0;
for (const c of everyContract(allModules() as never)) {
  for (const k of Object.keys(c.facts)) {
    if (c.facts[k].kind !== "date" || !c.facts[`${k}Precision`]) continue;
    n++;
    const rec: Record<string, unknown> = { [k]: "2027-03-01", [`${k}Precision`]: "month" };
    const field = Object.keys(c.fields).find((f) => c.fields[f].fact === k) ?? k;
    const said: Array<[string, string]> = [
      ["storedDaySaid", storedDaySaid(c, k, "2027-03-01", rec)],
      ["factValueSaid with its record", factValueSaid(c, field, "2027-03-01", undefined, undefined, rec)],
      ...changeLines(c, [field], {}, rec).map((l) => ["changeLines", l.after] as [string, string]),
      ...backLines(c, [field], rec).map((l) => ["backLines", l] as [string, string]),
    ];
    for (const [where, text] of said) if (FINER.test(text)) fails.push(`${c.name}.${k}, kept as March 2027: ${where} says "${text}"`);
  }
}
if (n < 100) fails.push(`only ${n} date facts with a precision were found: the registry was not read whole`);

// 2. The search's needs line.
const { criteriaFromArgs } = await import("../server/verticals/realestate/requirement");
const { typed } = criteriaFromArgs({ moveInBy: "2027-03-01", moveInByPrecision: "month" } as never);
const { readRequirement } = await import("../server/verticals/realestate/requirement");
const read = readRequirement({ criteria: [typed], needs: {}, said: "" } as never);
const moveIn = (read.criteria as Array<{ attribute: string; required?: unknown }>).find((x) => x.attribute === "availableBy");
if (!moveIn) fails.push("the search's reading keeps no move-in for a month-only move-in");
else if (FINER.test(String(moveIn.required))) fails.push(`the search's needs line says a month-only move-in as "${String(moveIn.required)}"`);

// 2b. The search's own typed facts, as the write keeps them from the reading, and the reading made back from them (what the reply's
// needs line reads in the same write): the month kept with the day, the line its month.
{
  const { requirementFactsOf, readingOfFacts } = await import("../server/verticals/realestate/entities/search");
  const facts = requirementFactsOf({ criteria: [typed], needs: { availableBy: "must" }, said: "" } as never) as Record<string, unknown>;
  if (facts.moveInByPrecision !== "month") fails.push(`the search's typed facts keep the month-only move-in's precision as ${JSON.stringify(facts.moveInByPrecision)}, not month`);
  const back = readingOfFacts({ ...facts, moveInClass: "must" } as never);
  const line = (back.criteria as Array<{ attribute: string; required?: unknown }>).find((x) => x.attribute === "availableBy");
  if (!line || FINER.test(String(line.required))) fails.push(`the search read back from its facts says the move-in as "${String(line?.required)}"`);
}

// 3. THE BANNED LIST.
// parse-only: our own source files' text, read by this build check only
const src = (p: string) => readFileSync(p, "utf8");
const BANNED: Array<[string, string, string]> = [
  ["server/verticals/realestate/requirement.ts", "out.push(moveInCriterion(t.moveIn));", "the move-in criterion made without the say's precision"],
  ["server/entities/display.ts", 'if (f.kind === "date" && typeof v === "string") return valueSaid({ type: "date", unit: null, value: v });', "a record's day said as a day whatever its precision"],
];
for (const [f, s, what] of BANNED) if (src(f).indexOf(s) >= 0) fails.push(`${f}: ${what} is back`);

if (fails.length) { console.error(`check-stored-days-1102: FAIL\n  ${fails.slice(0, 40).join("\n  ")}${fails.length > 40 ? `\n  ...and ${fails.length - 40} more` : ""}`); process.exit(1); }
console.log(`check-stored-days-1102: PASS. ${n} date facts kept with a precision are said as their month on every generic path; the search's needs line says a month-only move-in as its month; ${BANNED.length} banned old paths at 0.`);
process.exit(0);
