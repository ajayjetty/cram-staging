/**
 * A WRITE SAYS WHAT CHANGED, FROM THE ROWS WRITTEN (the desk 11-02, after the listing regression: on a7d1f1f3e save_listing answered
 * "Saved listing #" with none of its facts written). A build check ($0, no database, no model): fails with what it found.
 *  1. save_listing's answer (capabilities/saveListing.ts listingSaid), run on each case: made; saved, naming each fact the rows changed;
 *     with 0 changed, "Nothing was saved", with why. Its old line, "Made" or "Saved" whatever was written, is gone.
 *  2. The record path (records/change.ts): what an op wrote is Postgres's own count of the data rows it wrote in its change set
 *     (store.ts rowsWrittenSoFar, around the op); 0 is said "Nothing was saved", never "Done." or its own words.
 *  3. No op result sets wrote: true by hand: 0 literals in the server (85 at efa5b4787).
 *   env -u DATABASE_URL npx tsx scripts/check-saved-from-rows-1102.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];

// 1. save_listing's answer.
const { listingSaid } = await import("../server/verticals/realestate/capabilities/saveListing");
const at = { id: 7, label: "410 Quarry Road, 200" };
const said = {
  made: listingSaid({ ...at, made: true, changed: ["sfMax"] }, ["address", "space", "sfMax"]),
  saved: listingSaid({ ...at, made: false, changed: ["dockDoors", "space"] }, ["address", "space", "dockDoors", "clearHeightFt"]),
  same: listingSaid({ ...at, made: false, changed: [] }, ["address", "space", "dockDoors"]),
  none: listingSaid({ ...at, made: false, changed: ["space"] }, ["address", "town", "zip", "space"]),
};
if (!said.made.startsWith("Made listing #7")) fails.push(`a listing made is not said as made: ${said.made}`);
if (!said.saved.startsWith("Saved on listing #7") || !/dock doors/i.test(said.saved) || /clear height/i.test(said.saved)) fails.push(`a save does not name exactly the facts its rows changed: ${said.saved}`);
for (const k of ["same", "none"] as const) if (!said[k].startsWith("Nothing was saved on listing #7") || !/: /.test(said[k])) fails.push(`0 facts changed is not said as nothing saved, with why: ${said[k]}`);
const src = (p: string) => readFileSync(p, "utf8");
// parse-only: our own source text, read by this build check only
if (src("server/verticals/realestate/capabilities/saveListing.ts").includes('"Made" : "Saved"')) fails.push("save_listing's old answer is back: Made or Saved whatever was written");

// 2. The record path.
const change = src("server/records/change.ts");
if (!change.includes("const nothingWritten = !applied.wrote;") || !change.includes("const answer = nothingWritten ? `Nothing was saved: ")) fails.push("records/change.ts no longer says a change that wrote nothing as nothing saved");
if (!change.includes("return { ...a, wrote: (await rowsWrittenSoFar()) > before };")) fails.push("records/change.ts no longer takes what an op wrote from the rows it wrote");
if (!src("server/entities/store.ts").includes("from pg_stat_xact_user_tables where relname not in ('recordChanges', 'dashboardFeed')")) fails.push("entities/store.ts no longer counts the rows written from Postgres's own count");

// 3. The class, listed for the desk.
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const q = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(q).isDirectory()) walk(q); else if (n.endsWith(".ts") && !n.endsWith(".test.ts")) files.push(q); } };
walk("server");
const literal = files.flatMap((f) => src(f).split("\n").flatMap((l, i) => (/\bwrote: true\b/.test(l) ? [`${f}:${i + 1}`] : [])));
if (literal.length) fails.push(`${literal.length} result(s) set wrote: true by hand, not from the rows written:\n    ${literal.join("\n    ")}`);

if (fails.length) { console.error(`check-saved-from-rows-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-saved-from-rows-1102: PASS. save_listing says made, saved (each fact its rows changed) or nothing saved with why; the record path takes what an op wrote from the rows it wrote, 0 said as nothing saved; 0 results set wrote: true by hand (${files.length} files)`);
process.exit(0);
