/**
 * ONE FOOTER FOR EVERY ANSWER, AS A CLASS (FIX3, the owner 10-31: "one footer function for every answer path (query answers, uploads,
 * surveys, documents); it names only the file(s) the answer's rows came from. Build check: any other code that builds a footer or coverage
 * line fails"; core check T6). A build check ($0, no database, no model): fails with what it found.
 *  1. answerFooter (server/answerFooter.ts) names the files given and no other, once each; with none it names none (never every report
 *     on file); the client's form never says "your" or asks for an export; what he sent is said kept or filed;
 *  2. no other code in the app (server, shared, client) makes a footer or coverage line: none of its sentences, none of the old builders;
 *  3. every answer path says its footer through it: query answers, uploads, surveys and the survey document, the shortlist; the shortlist
 *     names the files its rows were read from, never the reports on file.
 * Not covered: whether Claude repeats the line in its own words (its choice; the reply check reads the reply).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { answerFooter } = await import("../server/answerFooter");

// 1. The function.
const eq = (what: string, got: string, want: string) => { if (got !== want) fails.push(`${what}: "${got}", not "${want}"`); };
eq("one file, twice", answerFooter({ from: ["report-a.pdf", "report-a.pdf"] }), "From your file report-a.pdf.");
eq("two files for the client", answerFooter({ from: ["a.xlsx", "", "b.pdf"], forClient: true }), "From the market reports a.xlsx and b.pdf.");
eq("no file", answerFooter({ from: ["", " "] }), "");
eq("a town no report covers", answerFooter({ from: ["EastPR.pdf"], notCovered: { towns: ["Newark"], size: null } }), "From your file EastPR.pdf.\nNo report on file covers Newark. Ask for a fresh export of Newark.");
eq("the client's form asks for nothing", answerFooter({ from: ["a.pdf"], forClient: true, notCovered: { towns: ["Newark"], size: "20,000 SF and up" } }), "From the market report a.pdf.");
eq("what he sent", answerFooter({ sent: [{ fileName: "report-a.pdf", onKnowledgeShelf: false }, { fileName: "LOI.docx" }], pictures: 2 }), "Kept in Knowledge: LOI.docx and 2 pictures. Filed in your Library: report-a.pdf.");

// 2. No other footer in the app. parse-only: our own source files' text, read by this build check only.
const SAYS = ["Kept in Knowledge", "Filed in your Library", "From your file", "From the market report", "From none of your", "From your ${", "No report on file covers", "No report it rests on", "fresh export of"];
const BUILDERS = /\b(coverageLineOf|fromFilesLine|keptLine|basedOnDocuments|answerBasedOn)\b/; // parse-only: the old builders' names
const own = new Set(["server/answerFooter.ts"]);
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|mts|mjs)$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p.split("\\").join("/")); } }; // parse-only: source file names
for (const d of ["server", "shared", "client/src"]) walk(d);
for (const f of files) {
  if (own.has(f)) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    const code = l.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, ""); // parse-only: comments say where the line moved; only code counts
    for (const s of SAYS) if (code.indexOf(s) >= 0) fails.push(`${f}:${i + 1} makes a footer line of its own ("${s}")`);
    if (BUILDERS.test(code)) fails.push(`${f}:${i + 1} still names an old footer builder (${BUILDERS.exec(code)![1]})`);
  });
}

// 3. Every answer path, through the one function.
const src = (f: string) => readFileSync(f, "utf8");
const PATHS: Array<[string, string, string]> = [
  ["query answers (query_sql)", "server/capabilities/horizontal/answers.ts", "answerFooter({ from: await filesOfDocuments(ctx.biz.id, docIds) })"],
  ["uploads (the files he sent, kept or filed)", "server/routers.ts", "answerFooter({ sent: storedDocs, pictures: storedPhotos })"],
  ["surveys (the brief's footer)", "server/verticals/realestate/surveyWork.ts", "basedOn: answerFooter({ from: got.rows.map((r) => String(r.fileName ?? \"\")), forClient: true }) || null"],
  ["the survey document (printed as kept)", "server/verticals/realestate/render.ts", "${s.basedOn ? `<p class=\"pdesc\">${esc(s.basedOn)}</p>` : \"\"}"],
  ["the shortlist (its rows' files, never the reports on file)", "server/verticals/realestate/entities/searchOps.ts", "answerFooter({ from: used.map((r) => r.fileName ?? \"\"), notCovered:"],
];
for (const [what, f, call] of PATHS) if (src(f).indexOf(call) < 0) fails.push(`${what}: ${f} does not say its footer through answerFooter`);

if (fails.length) { console.error(`check-footer-class-1031: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-footer-class-1031: PASS. One footer (server/answerFooter.ts) on ${PATHS.length} answer paths: ${PATHS.map((p) => p[0]).join("; ")}. ${files.length} source files hold no other footer.`);
process.exit(0);
