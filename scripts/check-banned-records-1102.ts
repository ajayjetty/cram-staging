/**
 * THE SURVEY, THE BOOKING AND THE TASK EACH HAVE ONE TYPED PATH (the owner's plan 11-02, step 7; ORDER S8, S9, S10; "git shows the old
 * path gone: a banned list in code; the build fails if present"). A build check over our own source and the tools as registered ($0, no
 * database, no model):
 *   1. survey_for_search takes the search and the printed name; book_appointment the contact, the time, the deal and the minutes; add_task the
 *      task, whether it rings, its searches, deals, contacts and when it is due: every input required, none nullable;
 *   2. fill_document makes no survey; change_record's appointment op book and task op add are the tools' own (internal, now);
 *   3. a survey's places are match()'s fits and a survey standing on the search becomes its earlier version; a booking's length is never a
 *      made-up 30; its held confirmation is on its deal; a task's search brings its deal and client, its deal its search and client;
 *   4. no text sends Claude to a path that is gone; the three tools are jobs the router reaches (TOOL_AREA).
 * A miss fails the build.
 */
// parse-only: this check reads our own source files for the code it counts; it never decides what runs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { z } from "zod";

const fails: string[] = [];
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p); } };
walk(fileURLToPath(new URL("../server", import.meta.url)));
const rel = (f: string) => f.split("/server/")[1];
const src = (f: string) => readFileSync(f, "utf8");
const at = (name: string) => src(fileURLToPath(new URL(`../server/${name}`, import.meta.url)));
const code = (s: string) => s.split("\n").map((l, i) => ({ l, i })).filter(({ l }) => !/^\s*(\/\/|\*|\/\*)/.test(l));

// 1. The tools as registered.
const { HORIZONTAL_CAPABILITIES } = await import("../server/capabilities/horizontal");
const { allModules } = await import("../server/verticals/registry");
const caps = [...HORIZONTAL_CAPABILITIES, ...allModules().flatMap((m) => m.capabilities ?? [])];
const shape = (n: string): Record<string, z.ZodTypeAny> | null => (caps.find((c) => c.name === n)?.input as Record<string, z.ZodTypeAny> | undefined) ?? null;
const exactly = (n: string, keys: string[]) => {
  const s = shape(n);
  if (!s) { fails.push(`${n}: not a tool`); return; }
  const have = Object.keys(s).sort().join(","), want = [...keys].sort().join(",");
  if (have !== want) fails.push(`${n}: its inputs are ${have}, not ${want}`);
  for (const k of Object.keys(s)) if (s[k].isOptional() || s[k].isNullable()) fails.push(`${n}.${k}: optional or nullable (every input is required, none nullable)`);
};
exactly("survey_for_search", ["searchIds", "placeIds", "printedName", "dealIds"]);
exactly("book_appointment", ["contactIds", "name", "startsAt", "dealId", "minutes", "service", "customerPhone", "customerEmail", "notes"]);
exactly("add_task", ["title", "remind", "kind", "platform", "whenSaid", "sameAsLeadStep", "brief", "searchIds", "dealIds", "contactIds", "tenancyIds", "propertyIds", "waitsOn", "priority", "description", "madeFrom", "due"]);

// 2. The old doors.
const fd = shape("fill_document");
if (fd && "survey" in fd) fails.push("fill_document still makes document survey");
const { APPOINTMENT_OPS } = await import("../server/entities/horizontal/appointmentOps");
const { TASK_OPS } = await import("../server/entities/horizontal/taskOps");
if (!(APPOINTMENT_OPS.book.internal && (APPOINTMENT_OPS.book as { tool?: string }).tool === "book_appointment")) fails.push("change_record still offers the appointment op book");
if (!(TASK_OPS.add.internal && (TASK_OPS.add as { tool?: string }).tool === "add_task")) fails.push("change_record still offers the task op add");

// 3. What code links and chooses.
const survey = at("verticals/realestate/surveyWork.ts");
const own = survey.slice(survey.indexOf("export async function execSurvey("));
// Tracker 21-25 T3: with no places named, its places are the shortlist kept for the search (every group), else matching's shortlist of it now, read only.
if (own.indexOf("places = keptIds.length ? keptIds : keptOf(out).map((k) => k.id);") < 0 || own.indexOf("await match(") >= 0) fails.push("survey_for_search: with no places named, its places are not the kept shortlist, or it keeps a new ranking (match)");
if (own.indexOf("keepNotFit: notFit") < 0 || /places = places\.filter/.test(own)) fails.push("survey_for_search: a place he named that does not fit is dropped, or not said with its verdict (hard rule 1)");
if (own.indexOf("which client is it for, or which places?") < 0) fails.push("survey_for_search: with no search and no places it does not ask");
// Tracker 21-25 T3: a survey made for a search stands beside the one before it; only the version he asked to change is replaced.
if (survey.indexOf("replacesStanding") >= 0 || survey.indexOf("currentSurveyOfSearch") >= 0 || survey.indexOf("const replacing = replaces;") < 0) fails.push("survey_for_search: a survey made for a search still replaces the one standing on it");
if (survey.indexOf("?? datedSurveyTitle(new Date(), zoneOfBiz)") < 0) fails.push("a survey for nobody named is not titled \"Survey\" and its day");
if (at("appointmentBook.ts").indexOf("...(given(linked.durationMin) ? {} : { columns: { durationMin: null } })") < 0) fails.push("a booking with no length said takes the column's 30, or is refused");
if (at("verticals/realestate/appointmentHold.ts").indexOf("...(appt.dealId != null ? { dealId: appt.dealId } : {}),") < 0) fails.push("a booking's held confirmation is not on its deal");
const task = at("entities/horizontal/taskOps.ts");
if (task.indexOf("onDealRow = await linking.dealOfTask(businessId, onSearch.dealId)") < 0) fails.push("a task's search does not bring its deal");
if (task.indexOf("const links = await linking.dealLinksOfTask(businessId, onDealRow.id);") < 0) fails.push("a task's deal does not bring its search and client");

// 4. No text sends Claude to a path that is gone.
const GONE = [/\bdocument survey\b/, /"document":"survey"/, /kind appointment, op book/, /kind task, op add/, /\bfill_document survey\b/];
let gone = 0;
for (const f of files) {
  if (f.endsWith("check-banned-records-1102.ts")) continue;
  for (const { l, i } of code(src(f))) for (const g of GONE) if (g.test(l)) { gone += 1; fails.push(`${rel(f)}:${i + 1}: names a path that is gone (${g.source})`); }
}
const { TOOL_AREA } = await import("../server/router/jobs");
for (const n of ["survey_for_search", "book_appointment", "add_task"]) if (!TOOL_AREA[n]) fails.push(`${n} is no job: no area names it (TOOL_AREA)`);

console.log(`banned-records: survey_for_search ${Object.keys(shape("survey_for_search") ?? {}).length} inputs, book_appointment ${Object.keys(shape("book_appointment") ?? {}).length}, add_task ${Object.keys(shape("add_task") ?? {}).length}; old-path texts ${gone}; ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
