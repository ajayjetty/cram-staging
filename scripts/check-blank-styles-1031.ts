/**
 * EVERY COMMON BLANK STYLE IS FOUND, EACH ONE PLACE, AND TAKES ITS VALUE THERE (the owner's FIX3 class, 10-31, item 4: "blank detection
 * recognizes every common style: runs of underscores, [ ] brackets, < > and { } placeholders, empty table cells, \"________ (name)\"",
 * with "a check that fails the build if any instance is left out"). Over the fixture scripts/fixtures/blank-styles.docx, read as the
 * upload reads a form (docx.ts formBytes, textOf, printedBlanks):
 *   1. each style's blank is found, under its label, its token standing once in the form;
 *   2. nothing else is found;
 *   3. filled through fillDocx by its own place (its token and part, as a stored blank is), every blank takes its value and no mark is
 *      left on the page.
 * A miss fails the build. $0, no database, no model.
 */
// parse-only: this check reads its own fixture's text for the values it wrote; it never decides what runs
import { readFileSync } from "node:fs";
import { fillDocx, formBytes, formTextOf, printedBlanks, textOf } from "../server/templates/docx";

const STYLES: Array<{ style: string; rowLabel: string }> = [
  { style: "a run of underscores", rowLabel: "Landlord" },
  { style: "[ ] brackets, wide", rowLabel: "Date" },
  { style: "[ ] brackets, narrow", rowLabel: "Approved" },
  { style: "< > placeholder", rowLabel: "Dear" },
  { style: "<< >> placeholder", rowLabel: "City" },
  { style: "{ } placeholder", rowLabel: "Tenant" },
  { style: "{{ }} placeholder", rowLabel: "Rent" },
  { style: "an empty table cell", rowLabel: "Suite" },
  { style: "an empty table cell", rowLabel: "Parking spaces" },
  { style: "\"________ (name)\"", rowLabel: "Printed name" },
];

const form = formBytes(readFileSync(new URL("./fixtures/blank-styles.docx", import.meta.url)));
const text = textOf(form);
const found = printedBlanks(text);
const fails: string[] = [];
for (const s of STYLES) {
  const b = found.find((x) => x.rowLabel === s.rowLabel);
  if (!b) { fails.push(`${s.style} under "${s.rowLabel}": not found`); continue; }
  const stands = text.split(b.token).length - 1;
  if (stands !== 1) fails.push(`${s.style} under "${s.rowLabel}": its token ${JSON.stringify(b.token)} stands ${stands} times`);
}
for (const b of found) if (!STYLES.some((s) => s.rowLabel === b.rowLabel)) fails.push(`found a blank no style lists: ${JSON.stringify(b)}`);

// Each filled by its own place, with a value that names its label.
const values = Object.fromEntries(found.map((b, i) => [b.token, `VALUE${i + 1}#`]));
const naming = Object.fromEntries(found.map((b) => [b.token, { part: b.part }]));
const filled = fillDocx(form, values, undefined, found.map((b) => b.token), undefined, naming);
const page = formTextOf(filled.buffer);
for (const [i, b] of found.entries()) {
  if (!filled.filled.includes(b.token)) fails.push(`"${b.rowLabel}": not filled (${JSON.stringify((filled.notTaken ?? []).find((n) => n.token === b.token) ?? null)})`);
  if (page.split(`VALUE${i + 1}#`).length - 1 !== 1) fails.push(`"${b.rowLabel}": its value stands ${page.split(`VALUE${i + 1}#`).length - 1} times on the filled page`);
}
const left = printedBlanks(page);
if (left.length) fails.push(`marks left on the filled page: ${left.map((b) => JSON.stringify(b.part)).join(", ")}`);

console.log(`blank-styles: ${STYLES.length} blanks of ${new Set(STYLES.map((s) => s.style.replace(/, (wide|narrow)$/, ""))).size} styles in the fixture; found ${found.length}; ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
