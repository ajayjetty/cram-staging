/**
 * THE FIXES OF ACCOUNT 43'S SESSION, 10-26, KEPT IN THE BUILD. A build check ($0, no database, no model): fails with what it found.
 *  1. A letter's blank can be placed on the account's own address, phone and email (its profile), in the body or in the form's
 *     letterhead; none on file is said as not on file. Every list of letter fields names them.
 *  2. A team alarm reaches each superadmin login's phones by the login (not through an account it holds), and an unfinished turn is
 *     told once, its email and its push together, so an email that went is never logged as reaching nobody.
 *  3. A file Claude's code writes in a chat that is not a PDF or a photo (a Word form) is kept in his files with a Download.
 *  4. A deal marked lost and reopened goes back to the stage it was closed from.
 * Not covered: which blank Claude places on which field; a letterhead's other words (fax, website, license) and its logo stay as written.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const OWN = ["$agentAddress", "$agentPhone", "$agentEmail"];

// 1
const gen = src("server/verticals/realestate/generate.ts");
// The record fields live in their leaf list (letterFields.ts, step 6 of the plan 11-02), which LETTER_BLANK_FIELDS spreads in.
const list = gen.indexOf("...RECORD_BLANK_FIELDS") >= 0 ? src("server/verticals/realestate/letterFields.ts") : gen.slice(gen.indexOf("export const LETTER_BLANK_FIELDS"), gen.indexOf("]));", gen.indexOf("export const LETTER_BLANK_FIELDS")));
for (const f of OWN) if (list.indexOf(`"${f}"`) < 0) fails.push(`1: ${f} is not a letter field`);
for (const [f, col] of [["$agentAddress", "address"], ["$agentPhone", "phone"], ["$agentEmail", "email"]]) {
  if (gen.indexOf(`${f}: String(biz.${col} ?? "").trim() || undefined,`) < 0) fails.push(`1: ${f} is not read from the account's ${col}`);
}
if (gen.indexOf('export const ACCOUNT_OWN_FIELDS: readonly string[] = ["$agentAddress", "$agentPhone", "$agentEmail"];') < 0
  // From the form's saved links (plan 11-03, item 2.5: no map passed on a call).
  || gen.indexOf("return p.field && ACCOUNT_OWN_FIELDS.includes(p.field) && token ? letterheadLines.filter((l) => l.includes(token)) : [];") < 0) fails.push("1: a blank on his own address, phone or email is not looked for in the form's letterhead");
const says: Array<[string, string]> = [["generate.ts", gen.slice(gen.indexOf("const CONTEXT_FIELD_SAYS"))], ["formCheck.ts", src("server/verticals/realestate/formCheck.ts")],
  ["blankNames.ts", src("server/verticals/realestate/blankNames.ts")], ["templatesRouter.ts", src("server/verticals/realestate/templatesRouter.ts")]];
for (const [file, text] of says) for (const f of OWN) if (text.indexOf(`  ${f}: `) < 0) fails.push(`1: ${file} does not name ${f}`);
if (src("server/verticals/realestate/loiWork.ts").indexOf('if (field === "$agentAddress" || field === "$agentPhone" || field === "$agentEmail") return `Not on file: ') < 0) fails.push("1: his own address, phone or email not on file is not said as that");

// 2
const credit = src("server/modelCredit.ts"), chat = src("server/chatRouter.ts");
if (credit.indexOf("return Number(await sendPushToUsers(staff, { title, body: body.slice(0, 180), data: { tab: \"chat\" } })") < 0) fails.push("2: a team alarm reaches a superadmin's phones only through an account it holds");
if (credit.indexOf("export async function tellTeamOfOwnTrouble(businessId: number, bizName: string, note: string)") < 0 || credit.indexOf("{ emailBody: `${said}") < 0) fails.push("2: an unfinished turn's email and push are not one telling");
const own = chat.slice(chat.indexOf("async function reportOwnTrouble("), chat.indexOf("\n}\n", chat.indexOf("async function reportOwnTrouble(")));
if (own.indexOf("sendEmail(") >= 0 || own.indexOf("tellTeamOfOwnTrouble(businessId, bizName, note)") < 0) fails.push("2: an unfinished turn is emailed apart from its push");

// 3
const made = src("server/sandboxPdfFiled.ts");
if (made.indexOf("const doc = await insertBusinessDocument({") < 0 || made.indexOf("url: absolute(`/api/business-file/${doc.id}?download=1`)") < 0) fails.push("3: a file Claude's code writes that is not a PDF or a photo is not kept in his files with a Download");
if (made.indexOf("(only a PDF or a photo is filed)") >= 0) fails.push("3: a file Claude's code writes is still refused for not being a PDF or a photo");

// 4
const ops = src("server/verticals/realestate/entities/dealOps.ts");
if (ops.indexOf(": lostFrom && stages.indexOf(lostFrom) >= 0 && !isEndedStage(lostFrom) ? { stage: lostFrom, step: null } : null;") < 0) fails.push("4: a deal marked lost and reopened does not go back to the stage it was closed from");

if (fails.length) { console.error(`check-letterhead-1026: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-letterhead-1026: his own address, phone and email fill a letter and its letterhead; team alarms reach the staff's phones and are told once; a file the code writes is kept; a lost deal reopens where it was");
