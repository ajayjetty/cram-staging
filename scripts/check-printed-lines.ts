/**
 * A FILLED FORM PRINTS ONLY CLEAN SENTENCES AND NO BRACKET (the owner 10-25: the Commencement line printed "commence upon rent starts 60
 * days after delivery"; "check every blank, not just this one"; "'[your name]' or any bracket must never print ... if the value is
 * missing, the blank map says so in plain words"; the no-deal letter printed "[Property address]" and "[Premises]"). A build check ($0,
 * no database, no model): fails with what it found.
 *  1. a letter, an offer and a packet are filled by code alone (plan 11-03, item 2.5): no line is put to Claude and none is reworded by
 *     it (wholeLinesAsk, readsRight, lines and figuresLeftOut are gone, count 0); the notices still read theirs (linesToRead) until 2.5
 *     commit 4; no word of the form is matched by code (saysTwice and doubledSays are gone);
 *  2. a blank with no value prints a line to fill in, never its name in brackets, and a place left as written whose text is marked as a
 *     blank by its brackets ("[your name]", "(Date)") is a line too; the map says "not on file" for it.
 * Not covered: whether Claude's reworded line keeps the same facts (the model's judgment, read in a real turn); a form's own prose in
 * brackets that is not a blank; the free look on his form #48 is in the report, not here.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const gen = src("server/verticals/realestate/generate.ts"), loi = src("server/verticals/realestate/loiWork.ts"), notice = src("server/verticals/realestate/tenancyLetter.ts");
const generate = await import("../server/verticals/realestate/generate") as Record<string, unknown>;
const { markedAsBlank } = generate as { markedAsBlank: (t: string) => boolean };
const { mapToConfirmAsk } = await import("../server/verticals/realestate/blankAsk");

// 1. No line read or reworded by Claude on a letter, an offer or a packet (item 2.5; the old path's count 0).
for (const name of ["wholeLinesAsk", "readsRightOf", "linesGiven", "namingAskFirst", "figuresLeftOut", "figureLinesAsk"]) if (name in generate) fails.push(`generate.ts still has ${name} (Claude reads or rewords a form's lines)`);
const packet = src("server/verticals/realestate/packetWork.ts"), fd = src("server/verticals/realestate/capabilities/fillDocument.ts");
for (const [f, t] of [["packetWork.ts", packet], ["fillDocument.ts", fd], ["loiWork.ts", loi], ["buyWork.ts", src("server/verticals/realestate/buyWork.ts")]] as const)
  for (const word of ["readsRight", "linesKeptPlain", "linesNotOnFile", "mapConfirmed:"]) if (t.indexOf(word) >= 0) fails.push(`${f} still has ${word}`);
if (/lines: z\.record|blanks: BLANKS/.test(fd)) fails.push("fill_document still takes lines or blanks for a form");
if (notice.indexOf("const twice = filled.linesToRead.filter(") < 0 || notice.indexOf("linesToRead: mine.filter((p) => p.field && toWrite[p.token] && (p.leadingWord || p.leadingMark || p.trailingWord || p.trailingWords))") < 0) fails.push("a notice does not put every line with the form's words around it to Claude");
for (const [f, s] of [["generate.ts", gen], ["loiWork.ts", loi], ["tenancyLetter.ts", notice]] as const) if (/\bsaysTwice\(|\bdoubledSays\(/.test(s)) fails.push(`${f} still matches a form's words as text (saysTwice/doubledSays)`); // parse-only: our own source, for the old names

// 2. No bracket prints.
for (const [t, want] of [["[your name]", true], ["<<cty>>", true], ["{{date}}", true], ["(Date)", true], ["()", true], ["Sam Arden", false], ["Use:", false]] as const) if (markedAsBlank(t) !== want) fails.push(`"${t}" is ${want ? "not " : ""}read as marked as a blank`);
if (gen.indexOf("shownAsName[p.token] = `[${p.name}]`") >= 0) fails.push("a blank with no value prints its name in brackets");
if (gen.indexOf("if ((p.part || !isBareWord(p.token)) && !String(values[p.token] ?? \"\").trim() && (p.field !== OPTIONAL_BLANK || markedAsBlank(p.token))) shownAsName[p.token] = FILL_IN_LINE;") < 0 || gen.indexOf("for (const p of placeholders) {\n    // One named with the words of its line") < 0) fails.push("not every blank with no value prints a line to fill in");
const map = mapToConfirmAsk("his form", [{ place: "Square Footage", fills: "Premises", notOnFile: true }], { formId: 1 });
if (map.indexOf("not on file for this letter: it prints as a line to fill in by hand") < 0) fails.push("the blank map does not say plainly that a place is not on file");
if (gen.indexOf("const notOnFile = !v && !!p.field && p.field !== OPTIONAL_BLANK;") < 0) fails.push("the map shown is not marked not on file from the letter's own values");

if (fails.length) { console.error(`check-printed-lines: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-printed-lines: a letter, an offer and a packet are filled by code, no line read or reworded by Claude; the notices read theirs; no bracket prints; the map says what is not on file");
