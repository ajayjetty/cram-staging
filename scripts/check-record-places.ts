/**
 * A FORM'S PLACES THAT NAME A PARTY OR THE DATE ARE FILLED FROM HIS TYPED RECORDS, ON EVERY LOI AND FORM (the owner 10-24, his real LOI:
 * the page-2 "Date", the brokers' names in the commissions line, his name line). A build check ($0, no database, no model): fails with
 * what it found.
 *  - a blank placed on a field of his records ("$", mapping.ts fromRecords) is written in the header and footer too (docx.ts fillDocx),
 *    unless Claude said everyPlace false, and its letterhead place is not named as a place to fill (docx.ts placesToName);
 *  - the other side's broker by name is a field (generate.ts $otherBroker);
 *  - the reply never says a form "has no line" for a term: only that no blank is placed on it (loiWork.ts, formCheck.ts).
 */
import PizZip from "pizzip";
import { readFileSync } from "node:fs";
import { fillDocx, placesToName, letterheadText } from "../server/templates/docx";
import { fromRecords, OPTIONAL_BLANK } from "../server/templates/mapping";
import { LETTER_BLANK_FIELDS } from "../server/verticals/realestate/generate";

const fails: string[] = [];
const para = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const zip = new PizZip();
zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`);
zip.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${para("Date")}${para("Dear Someone")}${para("A signed copy is delivered to Pat Signer by the date.")}${para("Sincerely,")}${para("Pat Signer")}</w:body></w:document>`);
zip.file("word/header1.xml", `<?xml version="1.0"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${para("Pat Signer")}${para("Page 2 Date")}</w:hdr>`);
const form = zip.generate({ type: "nodebuffer" }) as Buffer;
const values = { Date: "October 24, 2026", "Pat Signer": "Eval Broker" };
const placed = [{ token: "Date", field: "$today" }, { token: "Pat Signer", field: "$agentName" }];

if (!fromRecords("$today") || fromRecords("use") || fromRecords(null)) fails.push("fromRecords does not tell a field of his records from a term");
const filled = fillDocx(form, values, [], placed.map((p) => p.token), undefined, Object.fromEntries(placed.map((p) => [p.token, { ofRecord: fromRecords(p.field) }])));
const head = letterheadText(filled.buffer);
if (head.indexOf("Page 2 October 24, 2026") < 0) fails.push(`the header's date is not filled from the fill's date: "${head.replace(/\n/g, " | ")}"`);
if (head.indexOf("Eval Broker") < 0 || head.indexOf("Pat Signer") >= 0) fails.push("the header's name line is not filled from his records");
const named = placesToName(filled.buffer, placed, OPTIONAL_BLANK, Object.values(values));
// His name written alone on the signature line and again in the header is a value, not a place left to fill.
if (named.length) fails.push(`a record field's place, or its written value, is still named to fill: ${named.map((p) => p.mark).join(", ")}`);
const kept = fillDocx(form, values, [], placed.map((p) => p.token), undefined, { Date: { ofRecord: true, everyPlace: false }, "Pat Signer": { ofRecord: true, everyPlace: false } });
if (letterheadText(kept.buffer).indexOf("Page 2 Date") < 0) fails.push("everyPlace false no longer keeps the letterhead as written");
const term = fillDocx(form, { Date: "x" }, [], ["Date"], undefined, { Date: {} });
if (letterheadText(term.buffer).indexOf("Page 2 Date") < 0) fails.push("a blank not of his records is written into the letterhead unasked");
const body = (b: Buffer) => String(new PizZip(b).file("word/document.xml")?.asText() ?? "");
if (body(filled.buffer).indexOf("delivered to Eval Broker by") < 0 || body(filled.buffer).indexOf("Pat Signer") >= 0) fails.push("a name of his records is not written in every place it stands in the body");
if (!LETTER_BLANK_FIELDS.includes("$otherBroker")) fails.push("no field holds the other side's broker by name");
for (const f of ["server/verticals/realestate/loiWork.ts", "server/verticals/realestate/formCheck.ts"]) {
  const src = readFileSync(f, "utf8");
  if (src.indexOf("Your template has no line for") >= 0 || src.indexOf("Your form has no line for") >= 0) fails.push(`${f} still tells him the form has no line for a term`);
}
if (fails.length) { console.error(`check-record-places: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-record-places: a form's date and name places are filled from his records in the header too, the other broker is a field, and no reply says a form has no line");
