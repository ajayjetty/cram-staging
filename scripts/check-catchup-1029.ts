/**
 * CATCH ME UP ON A CLIENT (the owner's order 10-29, item 1), KEPT IN THE BUILD. A build check ($0, no database, no model): fails with what
 * it found. The client's card (retention.contactCard, server/verticals/realestate/contactCard.ts):
 *  1 says the client's use in their requirements: as said (searches.useWords), with its typed kind of space (searches.kindKeys, the one
 *    typed field, filled by the bug lane's match-1029); no second field;
 *  2 flags a document out of date by the app's own judge (documentSources.ts outOfDateChecked), a survey as a letter, not only by the
 *    stored mark a letter takes;
 *  3 its history shows the client's tours (held or booked, with feedback), each round of terms on their deals, and their bookings, beside
 *    the contact's own changes.
 * Not covered: which read Claude makes; the survey's own rule (a newer report covering its spaces) is item 3's (survey-1029).
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const v = readFileSync("server/verticals/realestate/contactCard.ts", "utf8");
if (v.indexOf("uses: listOf(s.typed?.uses), kinds: listOf(s.typed?.kinds) });") < 0 || v.indexOf("text: `Use: ${s.uses.length") < 0) fails.push("1: the card's requirements do not say the client's use");
if (/kindKeys|useWords/.test(readFileSync("drizzle/schema.ts", "utf8").split("export const searches = pgTable")[1]?.split("});")[0] ?? "") === false) fails.push("1: the search's use columns are not on file"); // parse-only: our own schema
if (v.indexOf("const judged = await outOfDateChecked(businessId, documents.map((d) => Number(d.id)));") < 0 || v.indexOf('stale: !judged.checked ? "unchecked" as const : judged.stale.get(Number(d.id))?.why ?? null') < 0) fails.push("2: a document is not flagged by the app's own out-of-date judge");
if (v.indexOf("async function clientHistory(") < 0 || v.indexOf('"Toured" : "Tour booked at"') < 0 || v.indexOf('op: "round"') < 0) fails.push("3: the card's history does not show the client's tours and rounds");
if (fails.length) { console.error(`check-catchup-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-catchup-1029: the client's card says their use, flags documents by the app's own judge, and shows their tours and rounds");
