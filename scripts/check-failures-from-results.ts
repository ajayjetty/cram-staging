/**
 * A FAILURE IS SAID ONLY FROM THIS TURN'S TOOL RESULTS (the owner, 10-23: the Northwind reply said "I tried several times and those two
 * changes didn't stick" when the draft was saved and nothing was refused). A build check ($0, no model): the note's typed "failed" list is
 * read; a failure naming a tool that did its work is caught and its answer asked for again; one naming a tool that was refused or wrote
 * nothing stands; the rule is in the prompt; the loop asks again. Fails with what it found.
 */
import { readFileSync } from "node:fs";
const { readNote, failuresNotInResults, NOTE_RULES } = await import("../server/oneLayer");
const fails: string[] = [];
// The L128 turn as the live log shows it: three reads, then draft, which saved the email (nothing refused).
const l128 = [{ tool: "query_records", read: true }, { tool: "query_sql", read: true }, { tool: "query_records", read: true }, { tool: "draft", wrote: true }];
const said = readNote(`I couldn't finish this email. <note>{"did":["draft"],"failed":[{"tool":"draft","what":"recipient not added"},{"tool":"draft","what":"letter not attached"}],"cannot":null,"keep":[]}</note>`).note;
if (said?.failed.length !== 2) fails.push("the note's typed failed list is not read");
if (failuresNotInResults(said, l128).length !== 2) fails.push("a failure naming a tool that did its work is not caught (the L128 turn)");
// A true failure: act was refused (or wrote nothing), so saying it did not go stands.
const real = readNote(`Nothing was held. <note>{"did":[],"failed":[{"tool":"act","what":"not held: nobody on the deal has an email"}],"cannot":null,"keep":[]}</note>`).note;
if (failuresNotInResults(real, [{ tool: "act", wrote: false }]).length) fails.push("a failure a tool result does say is caught");
if (failuresNotInResults(real, [{ tool: "act", refused: true }]).length) fails.push("a failure a refused tool says is caught");
if (failuresNotInResults(readNote(`Done. <note>{"did":["draft"],"failed":[],"cannot":null,"keep":[]}</note>`).note, l128).length) fails.push("an answer with no failure is caught");
if (String(NOTE_RULES).indexOf("- failed:") < 0) fails.push("the prompt does not ask for every reported failure in \"failed\"");
const loop = readFileSync("server/chatRouter.ts", "utf8");
if (loop.indexOf("if (!cut && failureRecheck(prose)) continue;") < 0) fails.push("the loop does not ask again when a failure has no tool result behind it"); // parse-only: our own source
if (fails.length) { console.error(`check-failures-from-results: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-failures-from-results: a failure the answer reports must name a tool of this turn that failed; the L128 turn's invented failures are caught and asked for again");
