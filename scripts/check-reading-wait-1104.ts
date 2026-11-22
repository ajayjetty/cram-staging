/**
 * A JOB THAT READS WHAT A REPORT SENT WITH THIS MESSAGE IS STILL READING WAITS FOR IT (2.7, the desk's 1eg-f, 1eg-a). A build check ($0, no
 * database, no network):
 *  1. open_deal, save_listing, match and fill_letter declare afterReports (typed; define.ts);
 *  2. the pick waits only on readings of this message's own files (filesSent and filesInHand, dashboard.chat's attachmentIds): never by
 *     business, never by another chat (R6), never an earlier message's file (R6b, the gap in WAITING.md until the tracker batch);
 *  3. the turn ends with the line from code, a waiting card, and his message queued with `after` (the readings) and `continued.done`;
 *  4. a queued turn waits while its readings run (runNext's skip), and one whose reading failed or ran past READING_STUCK_AFTER_MS
 *     (15 minutes) is closed and said, never answered on missing data (R3);
 *  5. the continued turn writes no second copy of his message, and carries `done` as data.
 * Red on 958dabf64 (no afterReports, no wait); green on the send path.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");

// 1. The four declare it.
for (const [f, at] of [["server/verticals/realestate/capabilities/roundTools.ts", 'name: "open_deal",'], ["server/verticals/realestate/capabilities/saveListing.ts", 'name: "save_listing",'],
  ["server/verticals/realestate/capabilities/match.ts", 'name: "match",'], ["server/verticals/realestate/capabilities/fillLetter.ts", "name: FILL_LETTER,"]] as const) {
  const s = src(f), i = s.indexOf(at);
  if (i < 0 || s.indexOf("afterReports: true,", i) < 0 || s.indexOf("afterReports: true,", i) - i > 400) fails.push(`1: ${f} does not declare afterReports`);
}
if (src("server/capabilities/define.ts").indexOf("afterReports?: true;") < 0) fails.push("1: the capability spec has no afterReports");

// 2. Only this message's files.
const router = src("server/chatRouter.ts");
if (router.indexOf("const sentNow = [...(input.filesSent ?? []), ...(input.filesInHand ?? [])];") < 0 || router.indexOf("tradeHook(\"reportsStillReading\")(input.biz.id, sentNow)") < 0) fails.push("2: the pick does not wait on this message's own files only");
const reader = src("server/verticals/realestate/marketReportReader.ts");
// 2b. The chat is chatNumber() (the desk's 1ei-a): 0 is the first chat and waits; no chat known (null) never waits nor queues into chat 0.
if (router.indexOf("const chat = chatNumber();") < 0 || router.indexOf("if (waitsOnReports && sentNow.length && chat != null && turnUserId() != null) {") < 0 || /const chat = (threadColumn|currentThread)\(\)/.test(router)) fails.push("2b: the chat is not chatNumber(): the first chat (0) must wait, and a turn with no chat known must not"); // parse-only: our own source
if (reader.indexOf("export async function runningReadingsOf(businessId: number, documentIds: number[]): Promise<number[]>") < 0 || reader.indexOf("if (!documentIds.length) return [];") < 0) fails.push("2: runningReadingsOf is missing, or reads with no files named");

// 3. The turn ends with the line, the card, the queued message.
const { WAITS_FOR_REPORT } = await import("../server/chatRouter");
if (WAITS_FOR_REPORT !== "I'll do this as soon as your report is read.") fails.push(`3: the line is "${WAITS_FOR_REPORT}"`);
if (router.indexOf("after: { jobIds: readings }, continued: { done } });") < 0 || router.indexOf('title: "Waiting for your report to be read", state: "waiting"') < 0 || router.indexOf("reply: WAITS_FOR_REPORT,") < 0) fails.push("3: the turn does not end with the line, the waiting card and the queued message");

// 4. The queue waits, and closes a failed or stuck reading.
const queue = await import("../server/queuedTurns");
if (queue.READING_STUCK_AFTER_MS !== 15 * 60_000) fails.push(`4: READING_STUCK_AFTER_MS is ${queue.READING_STUCK_AFTER_MS}, not 15 minutes`);
const q = src("server/queuedTurns.ts");
if (q.indexOf(`w."status" in ('queued', 'running', 'held'))`) < 0) fails.push("4: a queued turn does not wait while its readings run");
if (q.indexOf("await closeWaitsThatCannotRun(businessId, thread);") < 0 || q.indexOf("Your report could not be read, so this was not done:") < 0 || q.indexOf("Your report's reading is taking much longer than it should, so this was not done yet:") < 0) fails.push("4: a failed or stuck reading's waiting message is not closed and said");

// 5. The continued turn.
const routes = src("server/routers.ts");
if (routes.indexOf("let turnStarted = isResumedTurn(input.runId) || !!input.continued;") < 0) fails.push("5: the continued turn writes his message again");
if (routes.indexOf("THIS MESSAGE, CONTINUED AFTER YOUR REPORT WAS READ (data): ${JSON.stringify({ done: input.continued.done })}") < 0) fails.push("5: the continued turn does not carry done as data");

if (fails.length) { console.error(`check-reading-wait-1104: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-reading-wait-1104: the four jobs that read a report's spaces wait for the reading of a report sent with this message, never another's; the turn ends with code's line and his message waits, continued with what was done; a failed or stuck reading is said");
process.exit(0);
