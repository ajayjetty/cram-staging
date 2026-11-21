/**
 * THE LINE AN ANSWER RESTS ON NAMES ITS OWN FILES (B4, the owner's build-1030; inv-1029 (j): "From your 1 report: Menlo Park; flex & office,
 * ...; 100 to 846,254 SF; Oct 24." ended every answer, the whole report's coverage, and Claude was told to end with it "word for word"; (h):
 * survey 1489's footer named "8 market reports" by the client's towns while its spaces came from one file). A build check ($0, no database,
 * no model): fails with what it found.
 *  - the line is one plain line naming the file or files the rows came from (the one footer, answerFooter.ts, FIX3), never their towns, kinds, sizes or days;
 *  - query_sql hands it to Claude as what it is, with no instruction to end the answer with it word for word;
 *  - a survey's footer names the files its own rows came from.
 * Not covered: whether Claude says the line (its choice).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { answerFooter } = await import("../server/answerFooter");
const fromFilesLine = (names: string[], forClient = false) => answerFooter({ from: names, forClient }) || null;
const one = fromFilesLine(["office-500locations-belmont2sunnyvale.xlsx", "office-500locations-belmont2sunnyvale.xlsx"]);
if (one !== "From your file office-500locations-belmont2sunnyvale.xlsx.") fails.push(`one file: "${one}"`);
const two = fromFilesLine(["a.xlsx", "b.pdf", ""], true);
if (two !== "From the market reports a.xlsx and b.pdf.") fails.push(`two files for the client: "${two}"`);
if (fromFilesLine(["", "  "]) !== null) fails.push("no file named still gives a line");
const ans = readFileSync("server/capabilities/horizontal/answers.ts", "utf8");
if (/word for word/.test(ans)) fails.push("query_sql still tells Claude to end its answer with the line word for word");
if (ans.indexOf("answerFooter({ from: await filesOfDocuments(ctx.biz.id, docIds) })") < 0) fails.push("the answer's line is not made from its own files");
const sw = readFileSync("server/verticals/realestate/surveyWork.ts", "utf8");
if (sw.indexOf("basedOn: answerFooter({ from: got.rows.map((r) => String(r.fileName ?? \"\")), forClient: true }) || null") < 0) fails.push("the survey's footer does not name its own rows' files");
if (fails.length) { console.error(`check-b4-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-b4-1030: an answer's line and a survey's footer name the files their rows came from ("${one}")`);
process.exit(0);
