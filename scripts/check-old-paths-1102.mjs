/**
 * THE OLD PATHS ARE GONE (plan 11-02, its extra: "git shows the old path gone (the banned list in the code; the build fails if an old
 * path is present)"). Each line below is the exact text of a path the plan's steps replaced, with the path kept in its place. The
 * build fails when any of them is found in the server's code. A path is added here by the lane that removes it, in the same commit.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const BANNED = [
  // Step 5: one refused suite refused the whole file.
  { text: "if (why.size) throw new FileNotSaved(", was: "a suite the store refused threw the whole file out", kept: "listingsTable.ts writeFileRows: the suite is left out and named (rowsNotWritten)" },
  // Step 5: the reader was told the contiguous size only "when printed", with no whose figure it is.
  { text: "the largest contiguous size it states (building or floor contiguous)", was: "the reader's form left contiguous and divisible optional", kept: "uploadV2/prompt.ts: largest_contiguous_sf, largest_contiguous_of and divisible on every line" },
  // Step 9: the day a date was said was the server's day in UTC.
  { text: "const today = () => new Date().toISOString().slice(0, 10);", was: "a record's said-on day was the day in UTC", kept: "datePrecision.ts writeDay: the day in his time zone, set by the store for each write" },
  { text: "moveInBySaidOn: new Date().toISOString()", was: "a search's move-in said-on day was the day in UTC", kept: "searchOps.ts: todayFor, the day in his time zone" },
  // S3: chat's listing writes went through change_record's open patch.
  { text: "run: saidListing", was: "change_record market_listing create and update wrote a listing from an open patch", kept: "save_listing (capabilities/saveListing.ts), strict; the ops point there (via)" },
  { text: "async function saidListing(", was: "the open-patch listing write", kept: "marketOps.ts saveStatedListing, called by save_listing only" },
];

const roots = ["server", "shared"];
const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (n === "node_modules" || n.startsWith(".")) continue;
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else if (/\.(ts|tsx|mts|mjs|js)$/.test(n) && !/\.test\.[a-z]+$/.test(n)) files.push(p); // parse-only: file names
  }
};
for (const r of roots) walk(r);

const found = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const b of BANNED) if (text.includes(b.text)) found.push(`${f}: ${b.was} (kept: ${b.kept})`);
}
if (found.length) {
  console.error(`check-old-paths-1102: ${found.length} old path${found.length === 1 ? "" : "s"} present:\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`check-old-paths-1102: ${BANNED.length} old paths on the banned list, 0 present in ${files.length} files`);
