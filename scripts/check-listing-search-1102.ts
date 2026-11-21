/**
 * NO RANKING OR FILTERING OF HIS LISTINGS OUTSIDE match() (the plan 11-02, step 8; key K8). A build check ($0, no database, no model): fails with
 * what it found.
 *  1. query_records on market listings answers a lookup by #id only: a filter, a sort, a count, a group or a text search is turned back and
 *     pointed to match and compare (run here on the refusal, which reads no database).
 *  2. calculate's listing_rent_month is gone (compare is what spaces cost side by side).
 *  3. THE BANNED LIST: the texts that told Claude to rank, filter or pick his listings itself, at 0 anywhere in the server (the three of
 *     AUDIT.md item 11, and the ones found beside them).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];

// 1. The refusal, run.
const { runQueryRecords } = await import("../server/records/queryTool");
const { kindsFor } = await import("../server/records/registry");
const { moduleById } = await import("../server/verticals/registry");
const kinds = kindsFor(moduleById("realestate") as never);
const old = await runQueryRecords(1, { kind: "market_listing", where: [{ op: "contains", field: "spaceUse", value: "Medical" }, { op: "eq", field: "town", value: "Mountain View" }], select: ["address"], limit: 20 } as never, kinds, "UTC");
// parse-only: the tool's own answer, read by this build check only
if (!/refused/.test(old.text) || !/\bmatch\b/.test(old.text)) fails.push(`the 10-29 listing query is not turned back to match: ${old.text.slice(0, 200)}`);
for (const args of [{ kind: "market_listing", sort: [{ field: "rentMonthMin", dir: "asc" }] }, { kind: "market_listing", aggregate: { measure: "count", groupBy: "town" } }, { kind: "market_listing", where: [{ field: "town", op: "eq", value: "Mountain View" }], aggregate: { measure: "count" } }, { kind: "market_listing", text: "medical" }, { kind: "market_listing" },
  { kind: "market_listing", where: [{ field: "address", op: "contains", value: "Castro" }, { field: "sfMax", op: "gte", value: 2000 }] }]) {
  const out = await runQueryRecords(1, args as never, kinds, "UTC");
  if (!/refused/.test(out.text)) fails.push(`query_records ${JSON.stringify(args)} is not turned back`); // parse-only: the tool's own answer
}
// A named listing's lookup by its address stays (the plan): it is not turned back here (it reads the database after this point).
const { readFileSync: rf } = await import("node:fs");
if (rf("server/records/queryTool.ts", "utf8").indexOf('const LISTING_NAME_FIELDS = ["address", "space"];') < 0) fails.push("a named listing's lookup by its address is no longer open");
// A count of his listings, overall or in one file, stays (the key's K8.4): its only condition the file the listings came from.
if (rf("server/records/queryTool.ts", "utf8").indexOf('const LISTING_COUNT_FIELDS = ["lastFileName"];') < 0) fails.push("a count of his listings by file is no longer open");

// 2. listing_rent_month gone.
// parse-only: our own source files' text, read by this build check only
const calc = readFileSync("server/verticals/realestate/capabilities/calculate.ts", "utf8");
if (/"listing_rent_month"/.test(calc) || /function listingRentMonth/.test(calc)) fails.push("calculate's listing_rent_month is back");

// 3. THE BANNED LIST.
const BANNED = [
  "rank his listings again against the needs now (query_records",
  "When you judge listings for a client's use, every value above",
  "Read his listings with query_records kind market_listing",
  "A listing's facts are answered by query_records",
  "query_records (kind market_listing) answers across",
  "can be ranked, counted and asked about from there with query_records",
  'say: "Which listings fit one of my clients?", tool: "query_records"',
];
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p); } }; // parse-only: source file names
walk("server");
for (const f of files) {
  const src = readFileSync(f, "utf8");
  for (const b of BANNED) if (src.indexOf(b) >= 0) fails.push(`${f}: an old text that sends Claude to judge listings itself is back ("${b.slice(0, 60)}")`);
}

if (fails.length) { console.error(`check-listing-search-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-listing-search-1102: PASS. His listings are read by #id only outside match (6 old-style reads turned back; a count by file stays); listing_rent_month gone; ${BANNED.length} banned texts at 0.`);
process.exit(0);
