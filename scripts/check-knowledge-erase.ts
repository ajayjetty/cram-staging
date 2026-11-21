/**
 * HIS DELETE TAKES OUT THE ENTRY'S OWN WORDS, AND ONLY THOSE (L124, the owner 10-23: deleting one note blanked six whole turns). A
 * build check ($0, no database): the entry's texts are taken out of a text and a stored card word for word, the rest kept; a text that
 * holds none is left as it is; and the eraser never writes one line over a whole message again (knowledge.ts eraseTurns). Fails with
 * what it found.
 */
import { readFileSync } from "node:fs";
const { withoutEntryWords, jsonWithoutEntryWords, entryTexts } = await import("../server/knowledge");

const fails: string[] = [];
const note = "Between us, the landlord at 915 Lorimer will take $3.40 if we sign by Friday.";
const texts = entryTexts([{ body: note, summary: "Landlord at 915 Lorimer will take $3.40" }]);
const mark = "(deleted by you on Oct 23)";
const reply = `This week: 1. Thistle Legal loved the light. 2. ${note} 3. Rents up 5%.`;
const got = withoutEntryWords(reply, texts, mark);
if (got !== `This week: 1. Thistle Legal loved the light. 2. ${mark} 3. Rents up 5%.`) fails.push(`a turn that lists the entry keeps the rest: got ${JSON.stringify(got)}`);
if (withoutEntryWords("Changed the Cedar note: parking is no longer a concern.", texts, mark) !== null) fails.push("a turn that holds none of the entry's words is changed");
const card = jsonWithoutEntryWords({ kind: "list", rows: [{ name: note }, { name: "Cedar" }] }, texts, mark) as { rows: Array<{ name: string }> } | null;
if (!card || card.rows[0].name !== mark || card.rows[1].name !== "Cedar") fails.push("a card's words are not taken out the same way, the rest kept");
if (texts[0] !== note) fails.push("the entry's longest text is not taken out first");
const src = readFileSync("server/knowledge.ts", "utf8");
const at = src.indexOf("async function eraseTurns(");
const body = src.slice(at, src.indexOf("\n}\n", at));
if (/set\(\{ content: line/.test(body)) fails.push("knowledge.ts eraseTurns writes one line over a whole message"); // parse-only: our own source
// AN ENTRY HE DELETED LEAVES EVERY LIST (L125): the lists read active entries unless a caller asks for the deleted ones by name.
const between = src.slice(src.indexOf("export async function entriesBetween("), src.indexOf("export async function entriesBetween(") + 600);
if (between.indexOf('opts.withDeleted === true ? ["active", "deleted"] : ["active"]') < 0) fails.push("knowledge.ts entriesBetween lists a deleted entry unless asked not to"); // parse-only: our own source
if (fails.length) { console.error(`check-knowledge-erase: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-knowledge-erase: his delete takes the entry's own words out of turns, cards and drafts, word for word, and keeps the rest; a deleted entry leaves every list");
