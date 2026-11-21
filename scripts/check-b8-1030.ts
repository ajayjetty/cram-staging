/**
 * THE LAST TURN'S CLIENT IS SAID AS THAT, NEVER AS WHO HE MEANS NOW (B8, the owner's build-1030; inv-1029 3.4 read "Active client in this
 * conversation: Ravenwood Pottery" in a turn about Northwind Dental). Evidence: that line was the measuring tool's, run with no thread (thread 0's
 * client, kept 10-22); his threads 156 and 157 had Northwind Dental all night (nine [activeClient] log lines, 03:08 to 03:37 UTC). The class it
 * shows is real: the line is built before his words are read, from the client the last turn worked for. A build check ($0, no database):
 *  - no focus line names an earlier turn's client (item 2.8 deleted that carry; the client he names is found by its record);
 *  - the measuring tool weighs a turn in the conversation it is given (--thread), and says when it weighs thread 0.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const f = readFileSync("server/verticals/realestate/focus.ts", "utf8"), w = readFileSync("scripts/prompt-weigh.ts", "utf8");
// Item 2.8 (one resolver + context) deleted the carry this line was built from: no client of an earlier turn is said at all; the client he
// names is found by its record (server/resolver.ts). The class stays closed: a line naming an earlier turn's client must not come back.
if (f.includes("`Active client in this conversation") || f.includes("The client the last turn worked for") || f.includes("active.name")) fails.push("the focus line states an earlier turn's client (the carry item 2.8 deleted)");
if (w.indexOf('await withThread(thread, () => runToolLoop({') < 0 || w.indexOf("(no --thread: weighed as thread 0") < 0) fails.push("the measuring tool weighs thread 0 without saying so");
if (fails.length) { console.error(`check-b8-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-b8-1030: no earlier turn's client is said; the client he names is found by its record; the measuring tool weighs the thread given");
process.exit(0);
