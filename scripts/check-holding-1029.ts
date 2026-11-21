/**
 * WHAT IS HOLDING UP A DEAL (the owner's order 10-29, item 4), KEPT IN THE BUILD. A build check ($0, no database, no model): fails with what it
 * found. The deal's status read (query_records kind deal view status) carries, from typed records only:
 *  1 what needs attention: the round on the table and whose move it is; its newest letter of each kind when out of date (the app's own
 *    rule) or with blanks still open; each with who is responsible;
 *  2 its open tasks with who has each (the assignee, else the task's typed kind) and the day it is due, soonest first, and the soonest deadline;
 *  3 its done tasks listed apart from the open ones.
 * Not covered: which read Claude makes (a real turn); the acceptance run (scripts/acceptance, the build lane's) proves the read's text.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const v = readFileSync("server/verticals/realestate/entities/dealViews.ts", "utf8");
if (v.indexOf('lines.push(...(await part("what is holding it up", missed, async () => holdingUp(businessId, d, w))));') < 0) fails.push("1: the status read does not say what is holding the deal up");
if (v.indexOf("async function holdingUp(") < 0 || v.indexOf("Responsible: ${w.on === \"me\" ? you : \"the other side\"}") < 0) fails.push("1: the round's whose-move is not said with who is responsible");
if (v.indexOf("const letters = all.filter((x, i) => all.findIndex((y) => y.kind === x.kind) === i);") < 0 || v.indexOf("checked.stale.get(l.id)") < 0) fails.push("1: the newest letter's out-of-date and open blanks are not read");
if (v.indexOf('"- Open, to do or to find out:"') < 0 || v.indexOf("- Soonest deadline: ") < 0) fails.push("2: open tasks with who and when, or the soonest deadline, are not said");
if (v.indexOf('x.kind === "we_do" ? "our team" : x.kind === "manager_only" ? "your account manager"') < 0) fails.push("2: who has a task is not read from its assignee or its typed kind");
if (v.indexOf('"- Done, kept apart:"') < 0) fails.push("3: done tasks are not kept apart");
if (/[–—]/.test(v.slice(v.indexOf("async function holdingUp("), v.indexOf("// ── status ──")))) fails.push("the holding-up lines carry a long dash"); // parse-only: our own words
if (fails.length) { console.error(`check-holding-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-holding-1029: a deal's status says what holds it up and who is responsible, its open tasks with who and when, the soonest deadline, the done apart");
