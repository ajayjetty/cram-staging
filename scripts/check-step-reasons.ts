/**
 * A NEXT STEP'S LINE IS NEVER CLAUDE'S WORDS (L143, the owner 10-24: "Send Maya the confirmation, she still has the old Tuesday time",
 * and nothing had been sent). A build check ($0, no database, no model): fails with what it found.
 *  1. a step read from Claude's note keeps no reason line, even one marked as code's;
 *  2. a step kept in the log keeps its line only when code wrote it (whyByCode);
 *  3. the Next card shows a line only when code wrote it, and a card kept before 10-24 with Claude's line shows none (shared/answerCards.ts);
 *  4. the line from stored sends says a withdrawn message as withdrawn and never sent, and says when nothing went;
 *  5. the note's rule asks Claude for no reason, and the turn builds each shown step's line from its record before the card.
 * Not covered: the button's own words (label, say) are Claude's; the panel's While you wait lines (ahead) are Claude's.
 */
import { readFileSync } from "node:fs";
const { readNext, nextCard } = await import("../server/nextSteps");
const { answerCards } = await import("../shared/answerCards");
const { sendsSaid, reasonLine } = await import("../server/stepReason");

const fails: string[] = [];
const fromNote = readNext([{ label: "Send Maya the confirmation", say: "Send it", why: "she still has the old Tuesday time", whyByCode: true, tool: "draft", on: { type: "appointment", id: 1 } }]);
if (fromNote[0]?.why || fromNote[0]?.whyByCode) fails.push(`a step from Claude's note kept its line: "${fromNote[0]?.why}"`);
const stored = readNext([{ label: "a", say: "a", why: "by code", whyByCode: true, tool: "t" }, { label: "b", say: "b", why: "by Claude", tool: "t" }], { stored: true });
if (stored[0]?.why !== "by code" || stored[1]?.why) fails.push("a kept step's line is read back without asking whether code wrote it");
const card = answerCards([nextCard([{ label: "a", say: "a", why: "by code", whyByCode: true, tool: "t", action: "show" }, { label: "b", say: "b", why: "free", tool: "t", action: "show" }])] as never[])[0] as { rows: Array<{ meta?: string }> };
if (card.rows[0]?.meta !== "by code" || card.rows[1]?.meta) fails.push(`the Next card shows a line code did not write: ${JSON.stringify(card.rows)}`);
// A Next card kept before 10-25 (buttons with no typed action, Claude's words) is not shown at all (the owner 10-25, labels by code).
const old = answerCards([{ kind: "list", title: "Next", oneTap: true, rows: [{ name: "x", meta: "she still has the old Tuesday time" }], actions: [{ label: "x", prompt: "x" }] }] as never[]);
if (old.length) fails.push("a Next card kept before 10-25, its buttons in Claude's words, is still shown");
const said = sendsSaid([{ status: "withdrawn", heldAt: "2026-10-24T21:15:00Z", sentAt: null, title: "x", kind: null, appointmentStartsAt: "2026-10-27T21:00:00Z", appointmentWhich: "confirmation" }], (at) => String(at).slice(0, 10));
if (!/withdrawn, never sent/.test(said[0] ?? "") || !/confirmation for 2026-10-27/.test(said[0] ?? "")) fails.push(`a withdrawn confirmation reads "${said[0]}"`); // parse-only: our own sentence
if (reasonLine("time: Thu", said, true).indexOf("nothing sent yet") < 0) fails.push("a record nothing went to does not say so");
const layer = readFileSync("server/oneLayer.ts", "utf8"), router = readFileSync("server/chatRouter.ts", "utf8");
const nextRule = layer.split("\n").find((l) => l.indexOf("`- next:") >= 0) ?? "";
if (nextRule.indexOf('"why"') >= 0) fails.push("the note's rule still asks Claude for a reason line");
if (layer.indexOf('"why":"the letter is ready to go"') >= 0 || layer.indexOf('"why":"you asked how to thank them"') >= 0) fails.push("the note's examples still give a reason line");
if (router.indexOf("const shown = await withRecordReasons(") < 0) fails.push("the turn shows Claude's steps without their lines from the records");
// Shown again later (Today, the start screen, the panel) only while its record is open, its line read again then (the owner 10-25).
const typed = nextCard([{ label: "a", say: "a", tool: "t", on: { type: "deal", id: 7 } }]).actions[0] as { on?: { type: string; id: number } };
if (typed.on?.type !== "deal" || typed.on?.id !== 7) fails.push("the Next card's button does not keep its record, so a later screen cannot ask whether it is still open");
const steps = readFileSync("server/nextSteps.ts", "utf8"), panel = readFileSync("server/workspace.ts", "utf8"), re = readFileSync("server/verticals/realestate/index.ts", "utf8");
if (steps.indexOf("const recent = await withRecordReasons(businessId, (await stepsShown(") < 0) fails.push("Today and the start screen show the line kept when the step was shown, not the record as it is now");
if (panel.indexOf("if (on && (await recordOpenFor(businessId, on.type, on.id).catch(() => null)) === false) return null;") < 0 || panel.indexOf("const why = on ? await stepReason(businessId, on)") < 0) fails.push("the panel's You can do next shows a step whose record closed, or its kept line");
if (re.indexOf("!(d as { spaceGoneAs?: string | null }).spaceGoneAs") < 0 || re.indexOf("return !!l && l.facts.offMarketAs == null;") < 0) fails.push("a deal whose space went to another deal, or a space marked leased, still counts as open for a next step");
if (fails.length) { console.error(`check-step-reasons: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-step-reasons: a next step's line comes only from its stored record and its messages; Claude's line is never kept or shown");
