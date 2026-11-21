/**
 * A HANDOFF ON ONE CLIENT FROM RECORDS (the owner's order 10-29, item 7), KEPT IN THE BUILD. A build check ($0, no database, no model): fails
 * with what it found. The handoff's one path is client_handoff (clientSummary.ts, through searchViews.ts handoffOfSearch; DECISIONS 1cw: the
 * old client_search view handoff deleted, rule 21). handoffOfSearch says, from typed records only: the client and their people;
 * the needs now and each need a later say replaced; every space considered (their deals, tours booked with no deal); tours attended apart
 * from tours only scheduled; the feedback from each tour as recorded; each deal's rounds and the latest; open questions and tasks apart from
 * done ones; and what is not on file, with nothing assumed.
 * Not covered: which read Claude makes (a real turn); scripts/handoff-proof/judge.ts judges the read against the acceptance key's item 7.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const v = readFileSync("server/verticals/realestate/entities/searchViews.ts", "utf8");
const at = v.indexOf("export async function handoffOfSearch(");
const body = at < 0 ? "" : v.slice(at, v.indexOf("async function needs(", at));
if (!body) fails.push("searchViews.ts has no handoffOfSearch");
if (readFileSync("server/verticals/realestate/clientSummary.ts", "utf8").indexOf("handoffOfSearch(businessId, s.id, tz)") < 0) fails.push("client_handoff's summary does not read handoffOfSearch");
if (v.indexOf("  handoff: {") >= 0) fails.push("the old client_search view handoff is back (rule 21: client_handoff is the one path)");
for (const [what, needle] of [
  ["the client and their people", "their people: "], ["the needs now", "- Needs now: "], ["each need a later say replaced", "- Requirement changes: "],
  ["every space considered", "- Spaces considered:"], ["tours attended", "- Tours attended:"], ["tours only scheduled, apart", "- Tours scheduled, no attendance on file:"],
  ["the feedback as recorded", "- Feedback, as recorded:"], ["how each deal stands", "- Where each deal stands:"], ["open questions and tasks", "- Open questions and tasks:"],
  ["done tasks apart", "- Done, kept apart:"], ["what is not on file, nothing assumed", "- Not on file (nothing assumed in their place):"],
] as const) if (body.indexOf(needle) < 0) fails.push(`the handoff does not say ${what}`);
if (body.indexOf('if (a.status === "completed") attended.push(line);') < 0 || body.indexOf('s.status === "held"') < 0) fails.push("attended is not read from a typed status (a showing held, a booking completed)");
if (/[–—]/.test(body)) fails.push("the handoff carries a long dash"); // parse-only: our own words
if (fails.length) { console.error(`check-handoff-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-handoff-1029: client_handoff, the one path, gives a client's handoff from records, tours attended apart from scheduled, done apart from open, nothing assumed");
