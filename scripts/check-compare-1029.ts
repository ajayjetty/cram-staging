/**
 * THE CHEAPEST OPTION WITH ITS EXTRAS, WORKED OUT IN CODE (Stable 1.0 item 6, the owner's order 10-29). A build check ($0, no database, no
 * model): fails with what it found. On the acceptance key's five options (spaceCosts.ts, through compare):
 *  - each total is size x (rent + operating costs) on NNN, to the cent, with its working, its term and direct or sublease;
 *  - an option whose operating costs are not on file gets no total: its base rent is said as not a total, and it is not compared;
 *  - an all-in basis (full service, gross) is the rent alone; any other basis, or none, gets no total;
 *  - the cheapest is named among the full totals only;
 *  - no em dash; compare answers from these rows.
 * Not covered: which listings Claude passes is the model's choice; a listing's free rent is not a column, so it is said as not on file.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { costRowOf, costLines, cheapestFirst } = await import("../server/verticals/realestate/spaceCosts");

const key = [
  { id: 4, a: "2201 Elm St", sf: 2800, rent: 3.5, opex: 0.9, term: "3-5 years", type: "Direct", monthly: 12320, calc: "2,800 x (3.50 + 0.90)" },
  { id: 2, a: "455 Harbor Blvd", sf: 2950, rent: 3.25, opex: 0.95, term: "Through 2031-06-30", type: "Sublease", monthly: 12390, calc: "2,950 x (3.25 + 0.95)" },
  { id: 3, a: "88 Mission Ct", sf: 3500, rent: 2.95, opex: 1.2, term: "5-10 years", type: "Direct", monthly: 14525, calc: "3,500 x (2.95 + 1.20)" },
  { id: 5, a: "75 Plaza Way", sf: 3800, rent: 3.05, opex: 1.1, term: "5-7 years", type: "Direct", monthly: 15770, calc: "3,800 x (3.05 + 1.10)" },
  { id: 1, a: "120 Lorimer Ave", sf: 3100, rent: 3.1, opex: null, term: "5-7 years", type: "Direct", monthly: null, calc: "3,100 x 3.10" },
];
const row = (k: typeof key[number], basis = "NNN") => costRowOf(k.id, { address: k.a, sfMin: k.sf, sfMax: k.sf, rentMonthMin: k.rent, rentMonthMax: k.rent, leaseBasis: basis, opexMonth: k.opex, leaseTerm: k.term, leaseType: k.type });
const rows = key.map((k) => row(k));
for (const [i, k] of key.entries()) {
  const r = rows[i];
  if ((r.monthly?.low ?? null) !== k.monthly || r.calc !== k.calc || r.term !== k.term || r.structure !== k.type) fails.push(`${k.a}: ${JSON.stringify({ monthly: r.monthly, calc: r.calc, term: r.term, structure: r.structure })}, expected ${k.monthly} with ${k.calc}`);
}
if (rows[4].monthly || !rows[4].flag || rows[4].base?.low !== 9610) fails.push("an option with no operating costs on file has a total, or its base rent is lost");
const text = costLines(rows).join("\n");
if (!text.includes("$12,320.00 a month all-in, $147,840.00 a year = 2,800 x (3.50 + 0.90)") || !text.includes("Cheapest with every cost on file: 2201 Elm St at $12,320.00 a month (Direct); next 455 Harbor Blvd at $12,390.00 (Sublease)")) fails.push("the cheapest is not named among the full totals with its working");
if (!/120 Lorimer Ave \(#1\): no total, operating costs not on file; base rent \$9,610\.00 a month, \$115,320\.00 a year, not a total/.test(text) || !text.includes("Not compared, a cost not on file: 120 Lorimer Ave")) fails.push("the missing operating costs are not said, or the base rent reads as a total");
if (/[–—]/.test(text)) fails.push("a dash in the comparison");
// Every basis.
const fs = row({ ...key[0], opex: null }, "Full Service"), mg = row(key[0], "Modified Gross"), none = row(key[0], "");
if (fs.monthly?.low !== 9800 || mg.monthly || none.monthly || cheapestFirst([fs, mg, none]).ranked.length !== 1) fails.push("an all-in basis is not the rent alone, or a basis with costs on top not all on file has a total");
// The tool answers from these rows.
// calculate's listing_rent_month is gone (the plan 11-02, step 8): what spaces cost side by side is compare (match.ts), which answers from
// these rows (costLines); scripts/check-listing-search-1102.ts holds that it stays gone.
const cmp = readFileSync("server/verticals/realestate/match.ts", "utf8");
if (cmp.indexOf("const lines = costLines(costs.filter((c) => !out.has(c.listingId)));") < 0) fails.push("compare does not answer from the cost rows");

if (fails.length) { console.error(`check-compare-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-compare-1029: each option's monthly cost with its extras, worked out with its working; a cost not on file is said and gets no total; the cheapest named among the full totals");
process.exit(0);
