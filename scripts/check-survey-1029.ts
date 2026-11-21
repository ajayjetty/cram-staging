/**
 * A SURVEY BEHIND A NEWER REPORT (the owner's order 10-29, item 3), KEPT IN THE BUILD. A build check ($0, no database, no model): fails with
 * what it found.
 *  1 a survey is out of date when a report uploaded after it covers any of its spaces, by the report's typed coverage (businessDocuments
 *    reportDate, coverageTowns, coverageTypes, coverageSfMin and coverageSfMax, 0184) against each space's town, use and size: a PDF report
 *    counts as a spreadsheet does, and no file's name is read for it;
 *  2 the document shelf says an earlier version that is out of date under its document, by its own #id, never folded into a count.
 * Not covered: which read Claude makes (a real turn).
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const src = readFileSync("server/verticals/realestate/documentSources.ts", "utf8");
const at = src.indexOf('if (d.kind === "availability_survey") {');
const surveyRule = at < 0 ? "" : src.slice(at, src.indexOf("\n    }", at));
if (src.indexOf("export async function newerCoveringReports(") < 0 || src.indexOf("const SURVEY_NEWER_REPORT = entityView(DOCUMENT, {") < 0 || surveyRule.indexOf("newerCoveringReports(businessId, [d.id])") < 0) fails.push("1: a survey is not judged by a newer report's typed coverage");
// The report's name is printed in the reason; what decides is the typed coverage, never the old rule that read a file's extension.
if (/newerExport|exportBefore/.test(surveyRule)) fails.push("1: a survey's rule still reads a file's name or kind of file"); // parse-only: our own source
for (const col of ['b."coverageTowns"', 'b."coverageTypes"', 'b."coverageSfMin"', 'b."coverageSfMax"', 'b."reportDate" IS NOT NULL', 'b."createdAt" > ${OF_DOC.createdAt}']) if (src.indexOf(col) < 0) fails.push(`1: the coverage test does not read ${col}`);
const views = readFileSync("server/verticals/realestate/entities/documentViews.ts", "utf8");
if (views.indexOf("`  - Earlier: #${o.id} of ${when(o.createdAt, tz)}, out of date: ${stale.get(o.id)!.why}`") < 0) fails.push("2: the shelf folds an earlier version that is out of date into a count");
if (fails.length) { console.error(`check-survey-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-survey-1029: a survey is out of date by a newer report's typed coverage, a PDF too; the shelf names an earlier one out of date");
