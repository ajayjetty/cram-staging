/**
 * THE OLD LETTER PATHS ARE GONE (the owner's plan 11-02, step 6; "git shows the old path gone: a banned list in code; the build fails if
 * present"). A build check over our own source and the tools as registered ($0, no database, no model):
 *   1. one letter fill: fill_letter (S7) takes the deal and his form only, both required; fill_document makes no letter or offer and takes
 *      no send; the letter's work reads no AI input but the two #ids;
 *   2. one form link: link_form_blanks (S6) takes the form, its kind, its title, its blanks and his yes, all required;
 *   3. one letter opener: open_letter; open_loi is not a tool;
 *   4. the other side's email is held with its blanks named, never refused on them, and goes on his yes;
 *   5. no text sends Claude to a path that is gone;
 *   6. each letter tool is a job the router reaches (server/router/jobs.ts TOOL_AREA).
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

// 1-3. The tools as registered.
const { HORIZONTAL_CAPABILITIES } = await import("../server/capabilities/horizontal");
const { allModules } = await import("../server/verticals/registry");
const caps = [...HORIZONTAL_CAPABILITIES, ...allModules().flatMap((m) => m.capabilities ?? [])];
const named = (n: string) => caps.find((c) => c.name === n);
const shape = (n: string): Record<string, z.ZodTypeAny> | null => (named(n)?.input as Record<string, z.ZodTypeAny> | undefined) ?? null;
const exactly = (n: string, keys: string[]) => {
  const s = shape(n);
  if (!s) { fails.push(`${n}: not a tool`); return; }
  const have = Object.keys(s).sort().join(","), want = [...keys].sort().join(",");
  if (have !== want) fails.push(`${n}: its inputs are ${have}, not ${want}`);
  for (const k of Object.keys(s)) if (s[k].isOptional() || s[k].isNullable()) fails.push(`${n}.${k}: optional or nullable (every input is required, none nullable)`);
};
exactly("fill_letter", ["dealIds", "contactIds", "templateIds", "uploadIds", "companyIds", "listingIds", "addressedTo", "additionalTerms", "clientSide", "draftLabel"]);
exactly("link_form_blanks", ["templateId", "formKind", "formTitle", "blanks", "confirmed"]);
if (named("open_loi")) fails.push("open_loi is still a tool (open_letter is the one opener)");
if (!named("open_letter")) fails.push("open_letter is not a tool");
const fd = shape("fill_document");
if (fd) {
  if ("sendTo" in fd) fails.push("fill_document still takes sendTo");
  // A letter is fill_letter's alone (plan 11-03, item 2.5): fill_document takes no letter kind, as a document or as inputs.
  for (const k of ["loi", "purchase_offer"]) if (k in fd) fails.push(`fill_document still takes ${k}`);
  const { DOCUMENT_KINDS } = await import("../server/verticals/realestate/capabilities/fillDocument");
  for (const k of ["loi", "purchase_offer"]) if ((DOCUMENT_KINDS as readonly string[]).indexOf(k) >= 0) fails.push(`fill_document still makes document ${k}`);
}

// The letter's work reads no AI input but the two #ids.
// The typed inputs fill_letter keeps (the desk's ruling 11-02: dealIds or contactIds, additionalTerms, clientSide, draftLabel) are read by letterOrderOf alone.
const AI_INPUTS = ["lines", "blanks", "readsRight", "mapConfirmed", "formTitle", "onForm", "addTerms", "confirmed", "useAgreed"];
for (const f of ["verticals/realestate/loiWork.ts", "verticals/realestate/buyWork.ts"]) {
  const s = at(f);
  const begin = f.endsWith("loiWork.ts") ? s.indexOf("async function loiStart(") : s.indexOf("async function offerStart(");
  const end = f.endsWith("loiWork.ts") ? s.indexOf("export async function execSendLoi(") : s.length;
  const body = s.slice(begin, end);
  for (const k of AI_INPUTS) if (new RegExp(`args\\.${k}\\b`).test(body)) fails.push(`${f}: the letter's work reads args.${k}, an AI input that is gone`);
}
if (/db\.update\(documentTemplates\)/.test(at("verticals/realestate/loiWork.ts"))) fails.push("loiWork.ts: a form written outside its store (the title is kept by link_form_blanks through TEMPLATE_STORE)");

// 4. The other side's email.
const act = at("draftAct.ts");
if (/Nothing is held: \$\{empty\.map/.test(act)) fails.push("draftAct.ts: an email to the other side is refused at the hold on its blanks");
if (/refused: `Nothing was sent: \$\{empty\.map/.test(act)) fails.push("draftAct.ts: his yes to the other side is refused on its blanks");
if (!/blankLine/.test(act)) fails.push("draftAct.ts actNote: what he approves does not name the blanks");
// The release at his yes is documentSendChecks.ts carriedAtYes's, which both send paths take (item 2.6).
if (!/blanksShown \}/.test(readFileSync("server/documentSendChecks.ts", "utf8")) || act.indexOf(".carriedAtYes(") < 0) fails.push("draftAct.ts: the send does not open the letter with the blanks his yes approved");

// 5. No text sends Claude to a path that is gone.
const GONE = [/fill_document \{"document":"loi"/, /fill_document \{"document":"purchase_offer"/, /\bdocument loi\b/, /\bdocument purchase_offer\b/, /\bopen_loi\b/];
let gone = 0;
for (const f of files) {
  if (f.endsWith("check-banned-letter-1102.ts")) continue;
  for (const { l, i } of code(src(f))) for (const g of GONE) if (g.test(l) && !/rule-banned-ok/.test(l)) { gone += 1; fails.push(`${rel(f)}:${i + 1}: names a letter path that is gone (${g.source})`); }
}

// 6. Each a job.
const { TOOL_AREA } = await import("../server/router/jobs");
for (const n of ["fill_letter", "link_form_blanks", "open_letter"]) if (!TOOL_AREA[n]) fails.push(`${n} is no job: no area names it (TOOL_AREA)`);

console.log(`banned-letter: fill_letter ${Object.keys(shape("fill_letter") ?? {}).length} inputs, link_form_blanks ${Object.keys(shape("link_form_blanks") ?? {}).length}; open_loi ${named("open_loi") ? "present" : "gone"}; old-path texts ${gone}; ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
