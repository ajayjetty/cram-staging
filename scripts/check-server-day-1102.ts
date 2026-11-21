/**
 * NO WRITE PATH WORKS OUT TODAY FROM THE SERVER'S CLOCK (the desk's ruling 11-02; plan 11-02 step 9). Today is his, from the one helper
 * (server/entities/hisDay.ts: hisDayOf, hisDayIn, daySaidOf, todayInZone; the store's writeDay reads it). The build fails when any write
 * path (the records' stores and doors, every kind's ops, every capability) works out today any other way:
 *   - the day in UTC:            new Date().toISOString().slice(0, 10), new Date(Date.now()).toISOString().slice(0, 10)
 *   - today in a zone, by hand:  new Date().toLocaleDateString("en-CA", ...)   (the helper's own line only)
 *   - a UTC day for want of his: timeZone: "UTC" } as the other side of a zone that is not on file
 * A stored day said in words (`${day}T12:00:00Z` ... timeZone: "UTC") is a day already kept, not today, and is not counted.
 * The day in UTC is banned in every server file, not only the write paths (a line, a note, a review's day). And the rule itself is run,
 * $0 with no database: with his zone a write's day said is his day; with none the write goes on, the day said is empty, and the step's
 * answer gets the line once (hisDay.ts withDaysNotDated).
 *   env -u DATABASE_URL npx tsx scripts/check-server-day-1102.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const HELPER = "server/entities/hisDay.ts";
const ROOTS = ["server"];
// A write path: a store or door of the records, a kind's ops or writes, a capability (every module's).
const isWritePath = (f: string) => f.startsWith("server/entities/") || f.startsWith("server/records/") || f.startsWith("server/capabilities/")
  || /^server\/verticals\/[^/]+\/(entities|capabilities)\//.test(f) || /(Ops|Writes|Door)\.ts$/.test(f); // parse-only: our own file names
const RULES = [
  { name: "the day in UTC", re: /new Date\((Date\.now\(\))?\)\.toISOString\(\)\.slice\(0, ?10\)/ },
  { name: "today in a zone worked out by hand", re: /new Date\((Date\.now\(\))?\)\.toLocaleDateString\("en-CA"/ },
  { name: "a UTC day for want of his zone", re: /\?\s*\{\s*timeZone:\s*tz\s*\}\s*:\s*\{\s*timeZone:\s*"UTC"\s*\}/ },
]; // parse-only: our own source text, read by this build check only

const files: string[] = [];
const walk = (d: string) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (n === "node_modules" || n.startsWith(".")) continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.ts$/.test(n) && !/\.test\.ts$/.test(n)) files.push(p); // parse-only: file names
  }
};
for (const r of ROOTS) walk(r);

const found: string[] = [];
let read = 0;
for (const f of files) {
  if (f === HELPER) continue;
  const writes = isWritePath(f);
  if (writes) read++;
  readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    // The day in UTC: in every server file. Today in a zone by hand, or a UTC day for want of his: in a write path.
    for (const r of RULES) if ((r === RULES[0] || writes) && r.re.test(line)) found.push(`${f}:${i + 1}  ${r.name}: ${line.trim().slice(0, 140)}`);
  });
}

// THE RULE, RUN ($0, no database): the store's day for a write, a period's day said, and the line said once.
{
  const { withWriteDay, periodFacts } = await import("../server/entities/datePrecision");
  const { withDaysNotDated, hisDayIn, DAY_NOT_ON_FILE } = await import("../server/entities/hisDay");
  const has = (k: string) => ["moveInBy", "moveInByPrecision", "moveInBySaidOn", "moveInByConfirm"].indexOf(k) >= 0;
  const days = [{ day: "moveInBy", precision: "moveInByPrecision", ahead: true }];
  const { writeDay } = await import("../server/entities/datePrecision");
  const run = (day: ReturnType<typeof hisDayIn>, moveInBy: string) => withWriteDay(day, () => periodFacts(days, has, { moveInBy }, {}, () => writeDay()));
  const z = hisDayIn("America/Los_Angeles", new Date("2026-11-03T00:30:00Z"));
  if (z.day !== "2026-11-02") found.push(`at 4:30 PM Pacific on Nov 2, his day is not 2026-11-02: ${JSON.stringify(z)}`);
  const a = run(z, "2027-03");
  if (!("extra" in a) || a.extra.moveInBySaidOn !== "2026-11-02") found.push(`with his time zone, the day said is not his day: ${JSON.stringify(a)}`);
  const none = hisDayIn(null);
  const { out: b, notDated } = await withDaysNotDated(async () => { run(none, "2027-03"); return run(none, "2027-04"); });
  if (!("extra" in b) || b.extra.moveInBySaidOn !== null) found.push(`with no time zone on file, the write did not go on with the day said empty: ${JSON.stringify(b)}`);
  if (notDated.length !== 1 || notDated[0] !== DAY_NOT_ON_FILE) found.push(`with no time zone on file, the step's answer does not name it once: ${JSON.stringify(notDated)}`);
}
if (found.length) {
  console.error(`check-server-day-1102: ${found.length} write path line(s) work out today from the server's clock, not his (use server/entities/hisDay.ts):\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`check-server-day-1102: ${files.length} server files (${read} write paths); 0 work out today from the server's clock (today is his, from ${HELPER}); with no time zone the write goes on, the day said empty, named once`);
