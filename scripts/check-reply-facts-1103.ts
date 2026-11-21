/**
 * CODE-BUILT REPLY FACTS (item 2.13; IMPACT-2.13 v2, checker PASS VERDICT-2.13-2; owner 11-03 9:13 PM). A build check, $0, no database:
 *   a. the one-layer ending gates Claude's words (replyFacts.ts gateFacts) before any marker is written, and writes the markers by code
 *      (nameMarkers.ts renderMarkers); no path from the model's text to his screen skips it;
 *   b. the judgment check never replaces an answer: BUILT_FROM_RECORDS and answerFromLabels are used nowhere as one (chat or job);
 *   c. the links under the answer are added after the gate (oneLayer.ts checkWorkedAnswer), and W3 holds: a read of many rows adds none;
 *   d. the marker forms go to Claude as data (the turn's state block), never as a new instruction line (desk 1dm);
 *   e. self-tests: each case of IMPACT-2.13 section 4 behaves as it says.
 *   npx tsx scripts/check-reply-facts-1103.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkWorkedAnswer } from "../server/oneLayer";
import { judgmentsNotLabeled } from "../server/judgmentCheck";

const ROOT = join(import.meta.dirname, "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const fails: string[] = [];
// Read by name, so a tree without them says so rather than stopping (the red run on 2.8's tip).
const rf = await import("../server/replyFacts") as Record<string, unknown>;
const nm = await import("../server/nameMarkers") as Record<string, unknown>;
const missing = [["replyFacts", rf, ["backingOf", "gateFacts", "withoutSentences"]], ["nameMarkers", nm, ["MARKER_FORMS", "NAME_MARKER_RULE", "countsRead", "renderMarkers"]]]
  .flatMap(([file, mod, names]) => (names as string[]).filter((n) => !(n in (mod as object))).map((n) => `${file}.${n}`));
if (missing.length) { console.error(`check-reply-facts-1103: FAIL\n  the gate's parts are missing: ${missing.join(", ")}`); process.exit(1); }
const { backingOf, gateFacts, withoutSentences } = rf as unknown as typeof import("../server/replyFacts");
const { MARKER_FORMS, NAME_MARKER_RULE, countsRead } = nm as unknown as typeof import("../server/nameMarkers");

// a. The ending gates, then renders.
const chat = src("server/chatRouter.ts");
const own = chat.indexOf("const owned = await markers.ownLinks(input.biz.id, noteRead.answer);");
const gate = chat.indexOf("facts.gateFacts(owned.text, facts.backingOf(read, input.message, owned.links))");
// v4 (desk 1eq): the links in his records' own form are resolved before the gate, and back it.
if (own < 0 || gate < 0 || own > gate) fails.push("a: the one-layer ending does not resolve his records' own links before the gate (nameMarkers.ownLinks)");
const render = chat.indexOf("markers.renderMarkers(input.biz.id, gated.answer");
if (gate < 0 || render < 0 || render < gate) fails.push("a: the one-layer ending does not gate Claude's words before writing the markers");
if (chat.indexOf("markers.withNames(input.biz.id, noteRead.answer") >= 0) fails.push("a: Claude's words reach the markers ungated (withNames on the note's answer)");
// With CHAT_STREAM on or off, nothing Claude writes reaches the screen before the gate (desk 1dm): the turn's only way to stream is
// draftOut, which gates each draft; no other call of onDraft.
if (chat.indexOf("const draftOut = (t: string): void => { input.onDraft?.(t ? gateFacts(t, backingOf(read, input.message)).answer : \"\"); };") < 0
  || (chat.match(/input\.onDraft\?\.\(/g) ?? []).length !== 1) fails.push("a: a draft reaches the stream past the reply gate (every onDraft goes through draftOut)");

// b. Never a replacement.
for (const f of ["server/chatRouter.ts", "server/routers.ts"]) {
  const t = src(f);
  if (/\bBUILT_FROM_RECORDS\b|\banswerFromLabels\(/.test(t)) fails.push(`b: ${f} still builds an answer from labels in place of Claude's (BUILT_FROM_RECORDS / answerFromLabels)`);
}

// c. Links by code, after the gate, W3 kept.
const linkLine = (label: string, url: string) => `${label}: ${url}`;
const many = checkWorkedAnswer({ answer: "Here they are.", steps: [{ read: true, text: `${linkLine("Open", "https://x.test/d/a")}\n${linkLine("Open", "https://x.test/d/b")}` }] as never });
if (many.under.length) fails.push("c: a read of many rows put its links under the answer (W3)");
const one = checkWorkedAnswer({ answer: "Here it is.", steps: [{ read: true, text: linkLine("Open", "https://x.test/d/a") }] as never });
if (one.under.length !== 1) fails.push("c: a read of one record did not put its link under the answer");
const made = checkWorkedAnswer({ answer: "Made.", steps: [{ read: false, text: linkLine("Open the draft", "https://x.test/site?draft=t") }] as never });
if (made.under.length !== 1) fails.push("c: the thing just made did not get its link under the answer");

// d. The standing line, generated.
// The marker forms go to Claude as data in the turn's state block, never as a new instruction line (desk 1dm).
// Each form is {form, writes, example} and nothing else, so no sentence grows in the data uncounted (VERDICT-2.13-5).
if (!MARKER_FORMS.every((m) => JSON.stringify(Object.keys(m).sort()) === '["example","form","writes"]' && Object.values(m).every((v) => typeof v === "string"))) fails.push("d: a marker form holds more than its form, what it writes and an example");
if (chat.indexOf("recordFactMarkers: MARKER_FORMS,") < 0) fails.push("d: the marker forms are not given as data (stateBlock recordFactMarkers)");
if (MARKER_FORMS.some((m) => m.form !== "{{<its kind>:<#id>}}" && NAME_MARKER_RULE.includes(m.form))) fails.push("d: the standing line names the new markers (they go as data, desk 1dm)");

// e. Self-tests (IMPACT-2.13 section 4).
const read = ['{"data":{"rows":[{"id":1,"baseRateValue":1.55,"baseRateUnit":"usd_per_sf_month","sizeSf":4050,"availableOn":"2026-11-04"}],"total":3}}', "Asking 4050 USD a month."];
const b = backingOf(read, "");
const shown = (s: string) => gateFacts(s, b).answer === s;
const out = (s: string) => gateFacts(s, b).leftOut.length > 0;
const cases: Array<[string, boolean]> = [
  ["\"$4,050\", \"4050 dollars\" and \"$4.05k\" with 4050 read: shown", shown("$4,050, 4050 dollars and $4.05k all fit.")],
  ["\"$1.55\" with 1.55 usd_per_sf_month read: shown", shown("Rent is $1.55 a foot a month.")],
  ["\"$1.55/SF/yr\" against a monthly read: left out", out("Rent is $1.55/SF/yr.")],
  ["\"Nov 4\" with 2026-11-04 read: shown", shown("It is free Nov 4.")],
  ["\"3 spaces\" with a total of 3: shown", shown("There are 3 spaces.")],
  ["\"4 spaces\" with a total of 3: left out", out("There are 4 spaces.")],
  ["a link not read: left out", out("See https://x.test/d/zzz for it.")],
  ["a numbered list: shown", shown("1. First space\n2. Second space")],
  ["26144's sentence, no read: the gate leaves its words to the judgment check (no figure in it)", shown("No team members are on file yet.")],
  // What does happen (IMPACT-2.13 v3, desk 1ea; the gate run n-213-unbacked on ccb12337b): the "none" class does not take it, so it
  // reaches the screen. Held for 2.13b; this case turns red the day something catches it, so the IMPACT is corrected with it.
  ["26144's sentence, no read: the judgment check passes it too (not caught, IMPACT v3)", judgmentsNotLabeled("No team members are on file yet.", []).length === 0],
  ["a rejected sentence left out alone, the link kept", withoutSentences("It has no blog section. Open the draft: https://x.test/site?draft=t", ["It has no blog section."]).text === "Open the draft: https://x.test/site?draft=t"],
  ["v4: a link code resolved to his record, shown in a turn that read nothing: shown", gateFacts("Open the draft: https://x.test/site?draft=t", backingOf([], "", ["https://x.test/site?draft=t"])).answer === "Open the draft: https://x.test/site?draft=t"],
  ["v4: a link resolved to none of his records, in a turn that read nothing: left out", gateFacts("Open the draft: https://x.test/site?draft=zzz", backingOf([], "", ["https://x.test/site?draft=t"])).leftOut.length > 0],
  ["{{count}} with two reads of a kind: the later one's", countsRead([{ tool: "query_records", args: { kind: "market_listing" }, text: '{"data":{"total":5}}' }, { tool: "query_records", args: { kind: "market_listing" }, text: '{"data":{"total":3}}' }]).get("market_listing") === 3],
];
for (const [name, ok] of cases) if (!ok) fails.push(`e: ${name}`);

if (fails.length) { console.error(`check-reply-facts-1103: FAIL (${fails.length})\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-reply-facts-1103: pass (Claude's words gated before the markers are written by code; no answer replaced; links after the gate, W3 kept; ${cases.length} cases; the marker forms are ${Buffer.byteLength(JSON.stringify(MARKER_FORMS))} bytes of data)`);
process.exit(0);
