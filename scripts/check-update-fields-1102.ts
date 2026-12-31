/**
 * NO UPDATE CLEARS A FIELD IT DOES NOT MENTION, EVERY KIND AND EVERY PATH (the owner 11-02: search 1744's move-in made a month, through
 * the search's own change, cleared its kinds of space; the budget changed next cleared the move-in's precision). A build check ($0, no
 * database, no model): fails with what it found.
 *
 * Every write of every record kind goes through its contract's store (entities/store.ts), on every path (the chat's tools, change_record,
 * the app's routers, repairs and jobs), and a store clears a field only when its write names it to be cleared (`clear`). So every place a
 * field can be cleared is a `clear:` of a store write. Each one in the app is listed below with why the fields it clears are only the ones
 * its change names; a new one fails the build until it is read and listed. How each kind holds:
 *  - "his input": the caller passes only the fields the change names (a null in it is his "take it off");
 *  - "a diff": only the fields whose value moved against what is on file (`moved`);
 *  - "read, then changed": the record is read first and the change made on what was read, so a field the change does not touch is
 *    written back as it was;
 *  - "named": the fields to clear are written out by name in the code;
 *  - "the says, before and after": a client search's requirement, worked out from its says before the change and after it, the fields
 *    that differ only (searchParts.ts changeSearchRecord; the cause of the owner's 11-02 finding was this write taking the whole).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const fails: string[] = [];
type Why = "his input" | "a diff" | "read, then changed" | "named" | "the says, before and after";
const REVIEWED: Record<string, Why> = {
  "server/appointmentBook.ts|values as Record<string, unknown>": "his input",
  "server/audiences.ts|facts": "his input",
  "server/campaigns.ts|p": "his input",
  "server/contacts.ts|facts": "his input",
  "server/db.ts|columns": "his input",
  "server/db.ts|data": "his input",
  "server/entities/horizontal/socialPost.ts|facts": "his input",
  "server/entities/horizontal/website.ts|back": "read, then changed",
  "server/entities/childSync.ts|moved": "a diff",
  "server/heldSendDoors.ts|patch": "his input",
  "server/livePage.ts|facts": "his input",
  "server/missions.ts|values": "his input",
  "server/offers.ts|values": "his input",
  "server/pages.ts|facts": "his input",
  "server/pages.ts|patch": "his input",
  "server/posts.ts|values as Record<string, unknown>": "his input",
  "server/sequences.ts|facts": "his input",
  "server/taskStore.ts|facts": "his input",
  "server/db.ts|facts": "named: every value its caller passes is stated (updateOpportunity, R3)",
  "server/team.ts|facts": "his input",
  "server/verticals/realestate/closingStore.ts|moved": "a diff",
  "server/verticals/realestate/closingStore.ts|patch": "read, then changed",
  "server/verticals/realestate/entities/dealOps.ts|facts": "read, then changed",
  "server/verticals/realestate/entities/dealWrites.ts|patch": "his input",
  "server/verticals/realestate/entities/index.ts|patch": "his input",
  "server/verticals/realestate/entities/searchParts.ts|moved": "the says, before and after",
  "server/verticals/realestate/entities/searchParts.ts|patch": "his input",
  "server/verticals/realestate/entities/template.ts|cols": "his input",
  "server/verticals/realestate/exchangeStore.ts|moved": "a diff",
  "server/verticals/realestate/followUpRules.ts|patch": "read, then changed",
  "server/verticals/realestate/leadStore.ts|patch": "read, then changed",
  "server/verticals/realestate/leaseRecordStore.ts|head": "named",
  "server/verticals/realestate/leasingStore.ts|facts": "read, then changed",
  "server/verticals/realestate/leasingStore.ts|showingFacts(s)": "read, then changed",
  "server/verticals/realestate/listingIntake.ts|closing": "named",
  "server/verticals/realestate/listingIntake.ts|itemFacts(x)": "read, then changed",
  "server/verticals/realestate/moveInStore.ts|patch": "a diff",
  "server/verticals/realestate/moveInStore.ts|recordFactsOf(next)": "read, then changed",
  "server/verticals/realestate/ownerStore.ts|moved": "a diff",
  "server/verticals/realestate/propertyWork.ts|patch": "read, then changed",
  "server/verticals/realestate/propertyWork.ts|set": "named",
  "server/verticals/realestate/rankingKept.ts|moved!": "a diff",
  "server/verticals/realestate/repairStore.ts|set": "named",
  "server/verticals/realestate/repairStore.ts|{ ...facts, ...(opts.also ?? {}) }": "read, then changed",
  "server/verticals/realestate/tenancyFacts.ts|cols": "read, then changed",
};

// 1. Every clear site of the app, listed. parse-only: our own source files' text, read by this build check only
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p.split("\\").join("/")); } }; // parse-only: source file names
walk("server");
const seen = new Set<string>();
for (const f of files) {
  const src = readFileSync(f, "utf8");
  // parse-only: each nullsStated( call's argument in our own code, its parentheses balanced
  for (const m of src.matchAll(/nullsStated\(/g)) {
    if (src.slice(Math.max(0, m.index! - 9), m.index!) === "function ") continue;
    let depth = 1, i = m.index! + "nullsStated(".length; const start = i;
    while (i < src.length && depth) { if (src[i] === "(") depth++; else if (src[i] === ")") depth--; i++; }
    const key = `${f}|${src.slice(start, i - 1).trim()}`;
    seen.add(key);
    if (!REVIEWED[key]) fails.push(`${f}:${src.slice(0, m.index!).split("\n").length} clears what nullsStated(${src.slice(start, i - 1).trim()}) holds, not yet read: list it with why it clears only what its change names`);
  }
}
for (const k of Object.keys(REVIEWED)) if (!seen.has(k)) fails.push(`listed but gone: ${k} (take it off the list)`);

// 2. The search's say-writer writes only what the says change, never the whole requirement.
const sp = readFileSync("server/verticals/realestate/entities/searchParts.ts", "utf8");
if (sp.indexOf("const wasNeed = requirementFields(requirementFactsOf({ criteria: had.criteria, needs: had.needs, said: req.said }));") < 0
  || sp.indexOf("...moved }, {") < 0 || sp.indexOf("clear: [...nullsStated(moved),") < 0 || sp.indexOf("...need }, {") >= 0)
  fails.push("a client search's change writes its whole requirement again, so a field its says never held is cleared");

if (fails.length) { console.error(`check-update-fields-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
const by = Object.values(REVIEWED).reduce<Record<string, number>>((m, w) => ({ ...m, [w]: (m[w] ?? 0) + 1 }), {});
console.log(`check-update-fields-1102: PASS. ${seen.size} places a store write clears a field, each clearing only what its change names (${Object.entries(by).map(([w, n]) => `${n} ${w}`).join(", ")}).`);
process.exit(0);
