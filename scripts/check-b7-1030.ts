/**
 * THE SCREEN SAYS WHAT, IN A BROKER'S WORDS (B7, the owner's build-1030; inv-1029 (j)). A build check ($0, no database, no model): fails
 * with what it found.
 *  - the line under an answer names the thing only, "2 rounds of terms" (screen-rules M4, the owner 11-04: "Open on the right:" was filler; its panel icon says where);
 *  - a draft's versions: "Version 4; versions 1 to 3 are kept", never "Version 4, the earlier one kept";
 *  - a send on a deal or a document names the email waiting to carry it and its person ("Email the letter of intent to Daniel Rowe"), and
 *    with none it is no step; a show on a deal names the deal ("Show the Northwind Dental deal"), never the client alone;
 *  - a change's "already has" and "Undone" lines name each field by its contract's label (labelsOf), never "size sf".
 * Not covered: the database reads behind a step (run on a copy of live: scratchpad b7-buttons.txt).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { panelLine } = await import("../client/src/shell/turnCards");
const p = panelLine({ kind: "list", card: { title: "2 rounds of terms" } } as never, false), q = panelLine({ kind: "list", card: { title: "2 rounds of terms" } } as never, true);
if (p !== "2 rounds of terms" || q !== "2 rounds of terms") fails.push(`the panel line reads "${p}" / "${q}"`);
const dt = readFileSync("server/draftTool.ts", "utf8");
if (dt.includes("the earlier one kept") || !dt.includes('`Version ${draft.version}; ${draft.version === 2 ? "version 1 is kept" : `versions 1 to ${draft.version - 1} are kept`}`')) fails.push("a draft's versions are not counted");
const { showWords, SEND_NOTHING } = await import("../server/stepActions");
if (showWords("deal", "Northwind Dental").label !== "Show the Northwind Dental deal" || showWords("contact", "Daniel Rowe").label !== "Show Daniel Rowe" || showWords("client_search", "Northwind Dental").label !== "Show Northwind Dental's search") fails.push("show does not name the thing shown");
const sa = readFileSync("server/stepActions.ts", "utf8"), ns = readFileSync("server/nextSteps.ts", "utf8");
if (sa.indexOf('if (on.type === "deal" || on.type === "document") {') < 0 || sa.indexOf("label: `Email the ${paper} to ${e.to}`") < 0 || !SEND_NOTHING) fails.push("a send on a deal or a document does not name the email waiting to carry it");
if (ns.indexOf('(sendW === SEND_NOTHING || sendW === null)) return null;') < 0) fails.push("a send with nothing waiting to go is still a step");
const ch = readFileSync("server/records/change.ts", "utf8");
if (ch.indexOf("`${labelsOf(kind)(k)} ${words(v)}`") < 0 || ch.indexOf("`${labelsOf(kind)(k)} back to ${show(before[k])}`") < 0) fails.push("a change's lines name a field by its key");
if (fails.length) { console.error(`check-b7-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-b7-1030: the screen says the place, the thing and the person ("${p}"; "Show the Northwind Dental deal"; a send names its email)`);
process.exit(0);
