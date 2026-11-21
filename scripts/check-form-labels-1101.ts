/**
 * LABELS FROM THE FORM, NOT A DEFAULT (FIX4 D, the owner's yes 11-01), one check per rule, each over every instance it covers:
 *   1. TITLE: a document made from a form is titled and named by what the form calls itself (loiWork.ts formPaper, formDocumentTitle,
 *      paperOfLetter): the rule's cases, every place that files a document from a form titles it through them (no stock "Letter of intent:"
 *      or "Purchase offer:" title), and the held email names its letter through them;
 *   2. BLANK NAMES: a blank is named by the form's own label (blankNames.ts formLabelOf, namesOnList); a label that is only a mark keeps its
 *      plain name; the held email lists the letter's blanks as kept under those labels (paper.blanks), never by field names;
 *   3. NO NUMBER ON A CARD LABEL: a record's label as cards show it never carries its #id (records/doors.ts shownLabel, records/media.ts
 *      mediaLabel), and no card's label, title, name, subtitle, row or line is written with a record's #id, in every file that makes cards.
 * A miss fails the build. $0, no database, no model.
 */
// parse-only: this check reads our own source files for the code it counts; it never decides what runs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fails: string[] = [];
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p); } };
walk(fileURLToPath(new URL("../server", import.meta.url)));
const rel = (f: string) => f.split("/server/")[1];
const src = (f: string) => readFileSync(f, "utf8");
const code = (s: string) => s.split("\n").map((l, i) => ({ l, i })).filter(({ l }) => !/^\s*(\/\/|\*|\/\*)/.test(l));

// 1. Title from the form.
const { formPaper, formDocumentTitle } = await import("../server/verticals/realestate/loiWork");
const cases: Array<[string, unknown, unknown]> = [
  ["a form that keeps its own title", formPaper({ kind: "other", formTitle: "Proposal to Lease" }, "tenant_rep")?.title, "Proposal to Lease"],
  ["the same, named mid-sentence", formPaper({ kind: "other", formTitle: "Proposal to Lease" }, "tenant_rep")?.one, "Proposal to Lease"],
  ["a lease letter of intent form with none kept", formPaper({ kind: "loi_lease" }, "tenant_rep")?.title, "Letter of intent"],
  ["a purchase form on a sale with none kept", formPaper({ kind: "loi_purchase" }, "buyer_rep")?.title, "Purchase offer"],
  ["a form of another kind with none kept (asked, never a stock name)", formPaper({ kind: "other" }, "tenant_rep"), null],
  ["any other document from such a form: the form's own name", formDocumentTitle({ name: "Parking addendum", kind: "other" }, "tenant_rep"), "Parking addendum"],
];
for (const [said, got, want] of cases) if (got !== want) fails.push(`title: ${said}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
let fromForm = 0;
for (const f of files) {
  const s = src(f);
  for (const { l, i } of code(s)) if (/title\s*=\s*`(Letter of intent|Purchase offer|Proposal)[^`]*\$\{/.test(l) || /\?\s*`Letter of intent: /.test(l)) fails.push(`title: ${rel(f)}:${i + 1}: a document is titled by a stock name, not its form`);
  // Every document filed from a form (its templateId on the filed row) is titled through the form's rule.
  if (/templateId: tpl\.id, fileKey/.test(s)) {
    fromForm += 1;
    if (!/formDocumentTitle\(|formPaper\(|kindName/.test(s)) fails.push(`title: ${rel(f)}: files a document from a form and does not title it from the form`);
  }
}
const email = src(fileURLToPath(new URL("../server/verticals/realestate/emailLetter.ts", import.meta.url)));
if (/documentKindWords\(/.test(email) || !/paperOfLetter\(/.test(email)) fails.push("title: the held email does not name its letter as its form calls itself (paperOfLetter)");
const loi = src(fileURLToPath(new URL("../server/verticals/realestate/loiWork.ts", import.meta.url)));
// What the form calls itself, else the form's own name as he named it (the desk 11-02: a form with no title on file still drafts, its title named).
if (!/const paper = formOwn \?\? \{ one: tpl\.name, title: formDocumentTitle\(/.test(loi)) fails.push("title: the letter is not titled by its form (execDraftLoi formOwn, else formDocumentTitle)");
if (/const paper = paperOf\(dealRow\?\.kind\)/.test(loi)) fails.push("title: an opened letter is named by the deal's kind, not its form");

// 2. Blank names from the form.
const { namesOnList, formLabelOf } = await import("../server/verticals/realestate/blankNames");
const named = namesOnList([{ field: "offerExpires", label: "Proposal valid until" }, { field: "securityDeposit", label: "Security deposit:" }, { field: "offerExpires", label: "[                    ]" }], false);
if (named[0] !== "Proposal valid until") fails.push(`blank names: a blank with the form's own label is named ${JSON.stringify(named[0])}`);
if (named[1] !== "Security deposit") fails.push(`blank names: a label's trailing colon is kept: ${JSON.stringify(named[1])}`);
if (formLabelOf({ label: "[                    ]" }) !== "" || named[2] === "[                    ]") fails.push(`blank names: a label that is only a mark is used as a name: ${JSON.stringify(named[2])}`);
if (!/\["paper"\]\)\)\.paper\?\.blanks/.test(email) || /state === "missing" && String\(f\.name/.test(email)) fails.push("blank names: the held email does not list the letter's blanks as the form names them (paper.blanks)");

// 3. No record number on a card label.
const { shownLabel } = await import("../server/records/doors");
const { mediaLabel } = await import("../server/records/media");
if (/\d/.test(shownLabel({ label: "listing as a file stated it" }, { label: "" }))) fails.push("card labels: a record with no label of its own is shown with its number");
if (/\d/.test(mediaLabel({ id: 224710, kind: "photo", caption: null } as never))) fails.push("card labels: a photo with no caption is labeled with its number");
let cardFiles = 0;
for (const f of files) {
  const s = src(f);
  if (!/addTurnCard|replyWithCard|shared\/cards/.test(s) && !/records\/doors\.ts$/.test(f)) continue;
  cardFiles += 1;
  for (const { l, i } of code(s)) {
    if (/forClaude|For you, not the owner|noteForClaude/.test(l)) continue;
    if (/\b(label|title|name|subtitle|right|line|what|heading)\s*:\s*`[^`]*#\$\{/.test(l)) fails.push(`card labels: ${rel(f)}:${i + 1}: a card's words carry a record's #id`);
    if (/label\s*\|\|\s*`[^`]*#\$\{/.test(l)) fails.push(`card labels: ${rel(f)}:${i + 1}: a label with none of its own falls back to a #id`);
  }
}

console.log(`form-labels: title ${cases.length} case(s) over ${fromForm} file(s) filing from a form; blank names 3 case(s); card labels over ${cardFiles} card file(s); ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
