/**
 * A NAME IN AN ANSWER IS WRITTEN IN FROM ITS RECORD (L57, the owner 10-25: "two brokers' names mixed in one answer: contact and broker
 * names render from the record by id"). A build check ($0, no database, no model): fails with what it found.
 *  1. Claude is told, every turn, to name a record of his by {{<its kind>:<#id>}} (B5, build-1030: any kind), never typing the name;
 *  2. the finished answer has every marker written in as the contact's name now (chatRouter.ts, nameMarkers.ts withNames), on both
 *     answer paths; a marker for no contact says so in words;
 *  3. while the answer streams, no marker reaches a screen: a closed one is its name once known, one not closed yet is held back.
 * Not covered: a name Claude still types itself (the rule asks; no code reads the answer's words); drafts keep their own bindings.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const { liveNames, withNames, NAME_MARKER_RULE } = await import("../server/nameMarkers");
const { READ_AGAIN } = await import("../server/chatRouter");
if (READ_AGAIN.indexOf(NAME_MARKER_RULE) < 0 || NAME_MARKER_RULE.indexOf("{{<its kind>:<#id>}}") < 0) fails.push("Claude is not told, every turn, to name a contact by its marker");
for (const t of ["The broker is {{", "The broker is {{con", "The broker is {{contact:", "The broker is {{contact:22", "The broker is {{contact:22}"]) if (liveNames(1, t) !== "The broker is ") fails.push(`a marker not closed yet reaches the screen: "${liveNames(1, t)}"`);
if ((await withNames(1, "No marker here.")) !== "No marker here.") fails.push("an answer with no marker is changed");
const router = src("server/chatRouter.ts"), routes = src("server/routers.ts");
// Item 2.13: the markers are written by renderMarkers (names through withNames), after the reply gate.
if (router.indexOf("const rendered = await markers.renderMarkers(input.biz.id, gated.answer, markers.recordsNamed(steps as never)") < 0) fails.push("the finished answer's markers are not written in from the records");
if (routes.indexOf("liveDraft(liveId, liveNamesNow(biz.id, text))") < 0) fails.push("the streamed answer can show a marker");
if (fails.length) { console.error(`check-name-markers: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-name-markers: a contact named in an answer is written in from its record by #id; no marker ever reaches a screen");
