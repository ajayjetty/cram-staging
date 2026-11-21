/**
 * A DATE AS HE SAID IT, AND RESOLVED (the owner 10-28, release 5 of 8), KEPT IN THE BUILD. A build check ($0, no database, no model): fails
 * with what it found.
 *  1 each date he may say vaguely keeps, typed on its own record, the day (a period's first), its precision, the day said, his words and a
 *    confirm flag: a deal's needs-by, a search's move-in, a task's due day, a round's four day terms (0182, additive, nothing filled in);
 *  2 one place for every record (defineEntity): a period passed is written as its first day with its precision and confirm flag; a period
 *    that had ended before the day it was said is refused ("next June" said Oct 28, 2026 is June 2027, never June 2026);
 *  3 a form's date blank is typed as needing a day or a month: a day blank is asked for, pointing at the date on file, when the date is a
 *    period; a month blank takes a month; a blank typed as neither fills as before;
 *  4 the screens say it as said ("June 2027, said Oct 28, to confirm"), web and phone, with no em dash.
 * Not covered: which calls Claude makes (whether it passes the period and its words).
 */
import { readFileSync, statSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const has = (p: string): boolean => { try { statSync(p); return true; } catch { return false; } };
const src = (p: string): string => (has(p) ? readFileSync(p, "utf8") : "");

// 1
const mig = src("drizzle/migrations/0182_dates_as_said.sql");
if (!mig) fails.push("1: no migration 0182_dates_as_said");
const COLS: Array<[string, string]> = [
  ["deals", "clientNeedsBySaid"], ["deals", "clientNeedsByConfirm"], ["searches", "moveInBySaid"], ["searches", "moveInByConfirm"],
  ["tasks", "dueDayPrecision"], ["tasks", "dueDaySaidOn"], ["tasks", "dueDaySaid"], ["tasks", "dueDayConfirm"],
  ...["rentalCommencement", "deliveryOfPremises", "closingDays", "offerExpires"].flatMap((k) => [["dealTerms", `${k}OnPrecision`], ["dealTerms", `${k}OnConfirm`]] as Array<[string, string]>),
  ["templatePlaceholders", "dateNeeds"], ["templateProposedBlanks", "dateNeeds"],
];
for (const [t, c] of COLS) if (mig.indexOf(`ALTER TABLE "${t}" ADD COLUMN IF NOT EXISTS "${c}"`) < 0) fails.push(`1: 0182 does not add ${t}."${c}"`);
if (/\bUPDATE\b|\bDELETE\b|\bDROP\b|\bDEFAULT\b/i.test(mig.split("\n").filter((l) => !l.startsWith("--")).join("\n"))) fails.push("1: 0182 fills, changes or drops a row, or gives a default"); // parse-only: our own migration's text
if (src("drizzle/migrations/meta/_journal.json").indexOf('"0182_dates_as_said"') < 0) fails.push("1: 0182 is not in the journal");
if (src("server/entities/horizontal/task.ts").indexOf("dueDay: fact.date({ ahead: true,") < 0) fails.push("1: a task's due day takes no period");
if (src("server/verticals/realestate/entities/termsRound.ts").indexOf("return fact.date({ ahead: true,") < 0) fails.push("1: a round's day terms take no period");

// 2: the five ways he says it, through the one place, on Oct 28, 2026.
// FIX3 (0218): every date takes a period, each with its precision fact; a day said ahead (these) refuses a period already ended
let periodFacts: undefined | ((d: ReadonlyArray<{ day: string; precision: string; ahead: boolean }>, h: (f: string) => boolean, data: Record<string, unknown>, merged: Record<string, unknown>, today: string) => { refused: string } | { extra: Record<string, unknown> });
let dateAsSaid: undefined | ((d: string, p: string | null, s: string | null, c?: boolean | null) => string);
try { ({ periodFacts, dateAsSaid } = await import("../server/entities/datePrecision") as never); } catch (e) { fails.push(`2: the date module could not be read: ${(e as Error).message}`); }
if (typeof periodFacts !== "function") fails.push("2: there is no one place that keeps a period said (datePrecision.ts periodFacts)");
else {
  const facts = new Set(["dueDay", "dueDayPrecision", "dueDaySaidOn", "dueDaySaid", "dueDayConfirm"]);
  const run = (when: string) => { const data: Record<string, unknown> = { dueDay: when }; const r = periodFacts!([{ day: "dueDay", precision: "dueDayPrecision", ahead: true }], (f) => facts.has(f), data, { ...data }, "2026-10-28"); return { r, data }; };
  const want: Array<[string, string, string, string | null, boolean]> = [
    ["next June", "2027-06", "2027-06-01", "month", true],
    ["end of Q1", "2027-Q1", "2027-01-01", "quarter", true],
    ["spring", "2027-spring", "2027-03-01", "season", true],
    ["in two weeks", "2026-11-11", "2026-11-11", null, false],
    ["December 1", "2026-12-01", "2026-12-01", null, false],
  ];
  for (const [said, passed, day, prec, confirm] of want) {
    const { r, data } = run(passed);
    if ("refused" in r) { fails.push(`2: "${said}" (${passed}) was refused: ${r.refused}`); continue; }
    const p = (data.dueDayPrecision ?? r.extra.dueDayPrecision ?? null) as string | null;
    if (data.dueDay !== day || p !== prec || r.extra.dueDayConfirm !== confirm || r.extra.dueDaySaidOn !== "2026-10-28") fails.push(`2: "${said}" (${passed}) kept ${data.dueDay} ${p ?? "day"} confirm ${r.extra.dueDayConfirm}, not ${day} ${prec ?? "day"} confirm ${confirm}`);
  }
  if (!("refused" in run("2026-06").r)) fails.push("2: \"next June\" passed as June 2026 on Oct 28, 2026 was kept, not refused");
}
if (src("server/entities/defineEntity.ts").indexOf("const periodDays = Object.keys(spec.facts).filter(") < 0) fails.push("2: the contracts do not keep a period through the one place");
if (typeof dateAsSaid === "function" && dateAsSaid("2027-06-01", "month", "2026-10-28", true) !== "June 2027, said Oct 28, to confirm") fails.push(`2: a month said reads "${dateAsSaid("2027-06-01", "month", "2026-10-28", true)}"`);

// 3: the two blanks, filled from a round whose commencement and delivery were said as "next June".
try {
  const { buildValues } = await import("../server/verticals/realestate/generate") as unknown as { buildValues: (p: unknown[], t: Record<string, string>, c: unknown, f: unknown) => { values: Record<string, string>; missing: unknown[]; dateAsks?: Record<string, string> } };
  const june = { value: 20270601, unit: "date", precision: "month", confirm: true };
  const out = buildValues(
    [{ token: "[COMMENCEMENT]", label: "Commencement", field: "rentalCommencement", dateNeeds: "day" }, { token: "[DELIVERY]", label: "Delivery", field: "deliveryOfPremises", dateNeeds: "month" }],
    { rentalCommencement: "next June", deliveryOfPremises: "next June" }, {}, { rentalCommencement: june, deliveryOfPremises: june });
  if (out.values["[COMMENCEMENT]"] || !out.dateAsks?.["[COMMENCEMENT]"] || out.dateAsks["[COMMENCEMENT]"].indexOf("June 2027") < 0) fails.push(`3: a blank that needs a day was not asked for with the date on file (${JSON.stringify(out.dateAsks ?? {})})`);
  if (out.values["[DELIVERY]"] !== "June 2027" || out.dateAsks?.["[DELIVERY]"]) fails.push(`3: a blank that needs a month did not take "June 2027" (${out.values["[DELIVERY]"]})`);
  if (Object.values(out.dateAsks ?? {}).some((l) => /[–—]/.test(l))) fails.push("3: an ask carries a long dash"); // parse-only: our own words
} catch (e) { fails.push(`3: the letter's fill could not be read: ${(e as Error).message.split("\n")[0]}`); }
if (src("server/templates/mapping.ts").indexOf("dateNeeds?: DateNeeds;") < 0) fails.push("3: a form's blank has no typed date need");
if (src("server/verticals/realestate/entities/template.ts").indexOf("dateNeeds: p.dateNeeds ?? null") < 0) fails.push("3: a blank's date need is not kept on the form");

// 4
if (src("server/today.ts").indexOf("function daySaidOf(t: Task)") < 0 || src("client/src/shell/Today.tsx").indexOf("Due {t.daySaid}") < 0) fails.push("4: Today does not say a due day as said");
if (src("server/entities/display.ts").indexOf("(Precision|SaidOn|Said|Confirm)$") < 0) fails.push("4: the display shows a date's words or confirm flag as lines of their own");
if (src("server/verticals/realestate/entities/dealViews.ts").indexOf("periodSaid(on, prec)") < 0) fails.push("4: a round's day term said as a period is shown as a day");

if (fails.length) { console.error(`check-dates-1028: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-dates-1028: a date kept as said and resolved, typed on its record; one place for every record, a period past refused; a day blank asks, a month blank fills; the screens say it as said");
process.exit(0);
