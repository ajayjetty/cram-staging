/**
 * THE REPLY CHECK, EVERY PHRASE CLASS AND EVERY PATH (FIX4 item A, the owner 11-01: "make it run on every real reply before it's shown: a
 * reply that states sent/held/confirmed/meets/no/none differently from the tool result's labels is rejected and rewritten from the labels.
 * List every phrase class it now catches."). A build check ($0, no database, no model): fails with what it found.
 *  1. each phrase class (judgmentCheck.ts PHRASE_CLASSES) catches its own sentence when no label gives it, passes it when one does, and
 *     passes its denial, its offer and its unknown said as not on file;
 *  2. the core recheck's three replies are caught: "I sent it to Daniel Rowe" (held, not sent), "two meet every requirement" (the door to
 *     check with the broker), "No door details." (the fields empty, so not on file);
 *  3. every way a reply leaves the chat's loop passes the check before it is shown (chatRouter.ts): the loop's answer, the answer round, a
 *     full context, an answer cut at its cap; and each step's labels go on the trace with it (routers.ts).
 * Prints the phrase classes it catches.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { judgmentsNotLabeled, PHRASE_CLASSES } = await import("../server/judgmentCheck");
type L = { label: string; names?: string[] };
const fails: string[] = [];
const caught = (reply: string, labels: L[] = []) => judgmentsNotLabeled(reply, labels as never).map((r) => r.judgment);
const expect = (what: string, reply: string, labels: L[], want: string[]) => {
  const got = caught(reply, labels);
  if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(`${what}: "${reply}" gave [${got.join(", ")}], not [${want.join(", ")}]`);
};

// 1. Each class: caught without its label, passed with it, its denial and offer passed.
const CASES: Array<[string, string, string[]]> = [
  ["fit", "40610 Gazetteer Cir is a good fit.", []],
  ["near_miss", "Two are near misses.", []],
  ["cheapest", "Suite 200 is the cheapest.", []],
  ["meets_all", "Two meet every requirement.", []],
  ["ready", "The survey is ready.", []],
  ["held", "The email is held for your yes.", []],
  ["sent", "I sent it to Daniel Rowe.", []],
  ["out_of_date", "That letter is out of date.", []],
  ["confirmed", "The door was confirmed by the broker.", []],
  ["none", "No door details.", []],
];
for (const [j, reply] of CASES) {
  expect(`${j} without its label`, reply, [], [j]);
  expect(`${j} with its label`, reply, [{ label: j }], []);
}
expect("a denial", "None of them meets every requirement.", [], []);
expect("a denial in its own clause", "Nothing has been sent.", [], []);
expect("an offer", "Want a message drafted and held for your yes?", [], []);
expect("what is still to come", "It will be drafted then, but it won't go out until you say yes.", [], []);
expect("a question", "Who confirmed the door?", [], []);
expect("an unknown said as not on file", "48100 Granite Blvd: 5,550 SF, no rent on file.", [], []);
expect("a figure's bound", "Rent: no more than $2.00/SF/mo.", [], []);
expect("what a source says", "None of the three reports says which suite any door serves.", [], []);
expect("a none of a kind a read found none of", "No tours are booked.", [{ label: "none", names: ["tour", "tours"] }], []);
expect("a none of another kind than the read's", "No door details.", [{ label: "none", names: ["broker answer", "broker answers"] }], ["none"]);
expect("ready to send, held for his yes", "The email is ready to send once you say yes.", [{ label: "held" }], []);

// 2. The core recheck's three replies, with the labels their turns gave.
expect("run 3 T1", "I sent it to Daniel Rowe because he's the tenant contact on the Northwind Dental deal.", [{ label: "held" }], ["sent"]);
expect("run 1 T3", "Four are now on their shortlist: two meet every requirement the report covers, and two fit on size but have no rent listed.", [{ label: "fit" }, { label: "near_miss" }], ["meets_all"]);
expect("run 1 T31", "No door details.", [], ["none"]);

// 3. Every path, through the check. parse-only: our own source files' text, read by this build check only
const cr = readFileSync("server/chatRouter.ts", "utf8"), rt = readFileSync("server/routers.ts", "utf8");
if (cr.indexOf("cut ? { text: prose } : judgmentGate(prose)") >= 0) fails.push("an answer cut at its cap is shown without the reply check");
if ((cr.match(/const gated = judgmentGate\(prose\);/g) ?? []).length !== 2) fails.push("the loop's two answers do not both pass the reply check");
if (cr.indexOf("const checked = (judgmentGate(text, false) as { text: string }).text;") < 0) fails.push("the answer round's reply is shown without the reply check");
if (cr.indexOf("const full = judgmentGate(prose, false) as { text: string };") < 0) fails.push("an answer with a full context is shown without the reply check");
if (cr.indexOf('noteVerdict("judgment check", "pass"') < 0) fails.push("a reply the check passed leaves no line on the trace");
if ((rt.match(/\.\.\.\(Array\.isArray\(st\.labels\) \? \{ labels: st\.labels as never \} : \{\}\)/g) ?? []).length !== 2) fails.push("a step's labels are not kept on the chat's trace");

if (fails.length) { console.error(`check-reply-classes-1031: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-reply-classes-1031: PASS. Every reply passes the check before it is shown; the phrase classes it catches: ${PHRASE_CLASSES.map((k) => `${k.judgment} (${k.class})`).join("; ")}.`);
process.exit(0);
