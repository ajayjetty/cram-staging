/**
 * THE LATEST LETTER AND WHAT NEEDS UPDATING (the owner's order 10-29, item 5), KEPT IN THE BUILD. A build check ($0, no database, no model):
 * fails with what it found. One letter's read (query_records kind document view one) says, from typed records only:
 *  1 its status: sent when shared (sharedAt) or carried by an email that went (a done email draft linked to it); a draft, not sent, else;
 *    signed is said as not on file (no signing is recorded in the app), never assumed;
 *  2 which letter it is among the letters of its kind on its deal (the latest, or an earlier one);
 *  3 the round it was made from, and each term it states against the deal's terms now, letter value against deal value.
 * Not covered: which read Claude makes (a real turn); the acceptance run (scripts/acceptance, the build lane's) proves the read's text.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const v = readFileSync("server/verticals/realestate/entities/documentViews.ts", "utf8");
if (v.indexOf("async function letterStanding(") < 0 || v.indexOf("LETTER_KINDS.has(String(d.kind)) && dealId ? await letterStanding(") < 0) fails.push("a letter's read does not say where it stands");
if (v.indexOf('const sent = row?.sharedAt ? `sent ${day(row.sharedAt)}` : emailed.length ? "sent by email" : "not sent";') < 0) fails.push("1: its sent status is not read from its records");
if (v.indexOf("signed: no signing of it is on file.") < 0) fails.push("1: signed is not said as not on file");
if (v.indexOf("It is the latest of ${mine.length} on its deal.") < 0) fails.push("2: which letter it is on its deal is not said");
if (v.indexOf("on the letter; ${is[k] ?? \"none\"} on the deal now.") < 0 || v.indexOf("deliverablePapers.termsRoundId") < 0) fails.push("3: its terms are not set against the deal's terms now, from the round it was made from");
if (/[–—]/.test(v.slice(v.indexOf("async function letterStanding("), v.indexOf("async function oneDocument(")))) fails.push("a letter's standing carries a long dash"); // parse-only: our own words
if (fails.length) { console.error(`check-loidiff-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-loidiff-1029: a letter's read says its status from records, which letter it is, and each term against the deal now");
