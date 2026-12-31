/**
 * THE SPEED WORK OF 10-26, KEPT IN THE BUILD. A build check ($0, no database, no model): fails with what it found.
 *  1. A file in the sandbox is named to Claude by its path (/files/input/<its folder>/<its name>), never left to be searched for.
 *  2. A form is filled by code (2.5): what it needs (its blanks linked, his yes to its map) is asked once, in one answer.
 *  3. How long an answer is, by what was asked, is in Claude's standing instructions; every needed fact stays in, the rest is offered;
 *     nothing is cut by code.
 *  4. The focus step's parts are read together, once a message (item 2.8 deleted its carries: the conversation's client, his deals, a deal's newest document).
 *  A. The hours and learnings subselects name the business as "businesses"."id"; learnings read with a note plus the newest.
 *  H. A held change's button answers in code, no model turn, and his press and the answer are written into the conversation.
 *  L. The weekly learning pass is not run by the scheduler (the owner 10-26: it wrote an empty row every 30 s); its rows stay.
 * Not covered: the real seconds of 1, 2 and 3 need a model turn; which kind of question a message is, is Claude's judgment.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");

const box = src("server/sandboxFiles.ts");
if (box.indexOf("export const sandboxPathOf = (name: string): string => `${SANDBOX_INPUT}/*/${name}`;") < 0) fails.push("1: no path is made for a file in the sandbox");
if (box.indexOf("(in your sandbox as ") >= 0 || (box.match(/inSandboxSaid\(/g) ?? []).length < 3) fails.push("1: a file in the sandbox is named without its path");

const gen = src("server/verticals/realestate/generate.ts"), loi = src("server/verticals/realestate/loiWork.ts");
// Every form is filled by code (plan 11-03, item 2.5): no form asks Claude its names or lines (allAsksAtOnce and namingAsk are gone);
// what a form needs is asked once, in one answer (loiWork.ts formReadyAsk), for the letter and each form of a packet.
if (gen.indexOf("export function allAsksAtOnce(") >= 0 || gen.indexOf("export function namingAsk(") >= 0) fails.push("2: a form still asks Claude its names or lines (deleted in 2.5)");
if (loi.indexOf("export async function formReadyAsk(") < 0 || src("server/verticals/realestate/packetWork.ts").indexOf("await formReadyAsk(biz, start.deal, tpl as never,") < 0) fails.push("2: the letter's form, or a packet's, is not checked ready in one answer");

const chat = src("server/chatRouter.ts");
if (chat.indexOf("export const ANSWER_LENGTH = [") < 0 || chat.indexOf("    ANSWER_LENGTH,\n") < 0) fails.push("3: how long an answer is, is not in Claude's standing instructions");
if (chat.indexOf("a needed fact is never left out to be short.") < 0 || chat.indexOf("end with one short offer of the rest") < 0) fails.push("3: the answer length does not keep every needed fact and offer the rest");

const focus = src("server/verticals/realestate/focus.ts");
// Item 2.8 (one resolver + context) deleted the focus step's carries: the conversation's client, his deals line and the deal's newest
// document are no longer read at all. What stays is read together, once a message.
if (focus.indexOf("const [searches, uses, managed, pressedDeal] = await Promise.all([searchesRead, usesRead, managedRead, pressedRead]);") < 0) fails.push("4: the focus step's parts are read one after another");
if (/clientOfLastTurn\(|openDealsLine\(|deliverables\./.test(focus)) fails.push("4: the focus step reads a carry item 2.8 deleted (the conversation's client, his deals line, a deal's newest document)");

const row = src("server/businessRow.ts");
if (row.slice(row.indexOf("export const BUSINESS_SELECT")).indexOf("${businesses.id}") >= 0) fails.push("A: a subselect names the business as ${businesses.id} (printed bare, it is the row's own id)");
if (row.indexOf('h."businessId" = "businesses"."id"') < 0 || row.indexOf('l."businessId" = "businesses"."id" and (l."note" is not null or l."position" = (select max(m."position")') < 0) fails.push("A: the hours or learnings subselect does not name the business, or learnings read every quiet row");

// H. A held change's button answers in code (the owner 10-26): the card's buttons carry the change by its #id and the answer, typed; the
// route answers it through Today's door and writes his press and the answer into the conversation.
const change = src("server/records/change.ts"), mobile = src("server/routers/mobileApp.ts"), cards = src("shared/cards.ts");
if (cards.indexOf('answers?: { held: "change"; id: number; answer: "yes" | "no" };') < 0) fails.push("H: a card's button cannot carry a held change's answer, typed");
if (change.indexOf('answers: { held: "change", id: changeId, answer: "yes" }') < 0 || change.indexOf('answers: { held: "change", id: changeId, answer: "no" }') < 0) fails.push("H: a held change's Yes and No buttons are sentences only, so each press is a model turn");
if (mobile.indexOf("said: z.string().trim().min(1).max(400).optional()") < 0 || mobile.indexOf('await insertChatMessage({ businessId: biz.id, role: "assistant", content: shown } as never);') < 0) fails.push("H: a press answered in code is not written into the conversation");

// L. The weekly learning pass stopped (the owner 10-26); nothing deletes its rows.
const sched = src("server/_core/scheduler.ts");
if (sched.indexOf("runLearningTick") >= 0) fails.push("L: the scheduler runs the weekly learning pass again (it wrote an empty row every 30 s)");

if (fails.length) { console.error(`check-speed-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-speed-1029: sandbox files by path; a fill's asks in one answer; answer length guided; focus read together; hours and learnings by the business's id; a held change's button answers in code");
