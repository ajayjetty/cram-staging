/**
 * A PART NOT DONE IS A FAILURE THE RESULT SAYS (bug lane A3, 10-28), KEPT IN THE BUILD. A build check ($0, no database, no model): fails
 * with what it found, then checks the rule on cases. The answer check (oneLayer.ts failuresNotInResults) asked for the answer again
 * in 6 of the realtor's 35 turns of 10-27 and 10-28, each one model round more, and each time what Claude reported was true: a
 * query refused in its own answer, a write with a fact not kept, a view whose part could not be read, a file whose pages are
 * pictures. The code that knows marks the call (_core/notDone.ts notDone); the check counts the mark; the guard stays for a
 * failure no result says.
 * Not covered: an answer that leaves a part undone without saying it through one of the marked places below (a new tool's own
 * unread sentence must call notDone); whether Claude lists a failure in its note is the model's choice.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");

// The rule, on cases.
const { failuresNotInResults } = await import("../server/oneLayer");
const said = { failed: [{ tool: "query_records", what: "its last ranking could not be read" }] };
if (failuresNotInResults(said, [{ tool: "query_records", read: true, notDone: true }]).length) fails.push("a failure said on a call marked not done is still asked again");
if (!failuresNotInResults(said, [{ tool: "query_records", read: true }]).length) fails.push("the guard is gone: a failure said on a read that did all it was asked is no longer asked again");
if (failuresNotInResults(said, [{ tool: "query_records", refused: true }]).length) fails.push("a refused call no longer supports a failure");

// The mark: inside a call it is kept and the words are unchanged; outside one, the words are unchanged and nothing is kept.
const { withNotDone, notDone } = await import("../server/_core/notDone");
const inCall = await withNotDone(async () => notDone("X could not be read just now."));
if (inCall.value !== "X could not be read just now." || inCall.notDone.length !== 1) fails.push("notDone does not mark the running call, or changes its words");
if (notDone("Y.") !== "Y." || (await withNotDone(async () => "fine")).notDone.length) fails.push("notDone marks outside a call, or a call that marked nothing");
// A whole-call refusal (1em 4, refusedCall) is a mark too: not done, and refused.
{
  const { refusedCall } = await import("../server/_core/notDone");
  const w = await withNotDone(async () => refusedCall("Z refused."));
  if (w.value !== "Z refused." || w.notDone.length !== 1 || w.refused !== true) fails.push("refusedCall does not mark the call not done and refused, or changes its words");
  if ((await withNotDone(async () => notDone("part."))).refused) fails.push("a part not done is marked as the whole call refused");
}
const { notReadWords } = await import("../server/notRead");
if ((await withNotDone(async () => notReadWords(["the team"]))).notDone.length !== 1) fails.push("the shared not-read words (notRead.ts) do not mark the call");

// The places.
const loop = src("server/chatRouter.ts");
if (loop.indexOf("const { notDone: left, refused } = await withNotDone(() => perform(c));") < 0 || /\bawait perform\(c\)|parallel\.map\(perform\)/.test(loop)) fails.push("a call runs without its mark (chatRouter.ts performMarked)");
if (loop.indexOf("failuresNotInResults(readNote(prose).note, [...steps, ...notDoneCalls])") < 0) fails.push("the answer check does not count the marks");
// With cost-1028 (rel-cost1028b): the line is also typed not run (say's second argument), as cost-1028 types every call that threw.
if (loop.indexOf("return say(notDone(`That tool failed: ${why}`), true);") < 0) fails.push("a call that threw is not marked");
const views = ["server/entities/horizontal/businessViews.ts", "server/entities/horizontal/contactViews.ts", "server/entities/horizontal/pageViews.ts", "server/entities/horizontal/eventViews.ts",
  "server/verticals/realestate/entities/closingViews.ts", "server/verticals/realestate/entities/dealViews.ts", "server/verticals/realestate/entities/tenancyViews.ts",
  "server/verticals/realestate/entities/documentViews.ts", "server/verticals/realestate/entities/searchViews.ts", "server/records/queryTool.ts", "server/readFile.ts"];
for (const f of views) {
  src(f).split("\n").forEach((l, i) => {
    if (/console\.|^\s*(\/\/|\*|\/\*)|throw new Error/.test(l)) return;
    // parse-only: the build check reading our own source for an unread sentence said without its mark
    // A sentence kept in a constant is marked where it is returned: the closings' NOT_READ (closingViews.ts) and a scan's scanSay (readFile.ts).
    if (/^\s*const NOT_READ = |^\s*\+ `\$\{SCAN_PAGES\} Otherwise say it is a scan/.test(l)) return;
    if (/["`][^"`]*[Cc]ould not (be )?read[^"`]*["`]/.test(l) && !/notDone\(|notRead\(|couldNotRead\(|optionalRead\(/.test(l)) fails.push(`${f}:${i + 1} says a part could not be read without marking it`);
  });
}
const qt = src("server/records/queryTool.ts");
// parse-only: the build check reading our own source
const bareRefusals = qt.split("\n").filter((l) => /JSON\.stringify\(\{ refused|JSON\.stringify\(check\)/.test(l) && !/notDone\(|refusedCall\(/.test(l) && !/^\s*(\/\/|\*)/.test(l));
if (qt.indexOf('text: "refused" in out ? refusedCall(JSON.stringify(out)) : JSON.stringify(out)') < 0 || (src("server/verticals/realestate/entities/closingViews.ts").match(/notDone\(NOT_READ\)/g) ?? []).length !== 3 || src("server/readFile.ts").indexOf("notDone(scanSay)") < 0) fails.push("a refused query, the closings unread or a scan's pages is said without its mark");
if (bareRefusals.length) fails.push(`query_records turns a call back in its answer without marking it: ${bareRefusals.length} place(s)`);
const store = src("server/entities/store.ts");
if (store.indexOf("out.push(notDone(`Not kept: ") < 0 || store.indexOf("out.push(notDone(`Not changed on **") < 0) fails.push("a write that kept some facts and not others is not marked (store.ts heldSaid)");

if (fails.length) { console.error(`check-a3-1028: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-a3-1028: a part not done is marked where it is known, and the answer check counts it; a failure no result says is still asked again");
process.exit(0);
