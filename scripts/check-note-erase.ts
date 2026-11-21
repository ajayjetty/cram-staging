/**
 * A DELETED NOTE TAKES CLAUDE'S REPLIES WITH IT, WHOLE (L124b, the owner's A 10-25: "Replies tied to a deleted note are replaced whole and
 * kept marked; my message keeps everything but the note's words"; his 10-24 test: the saving reply still said "the corner unit at 1755
 * Lorimer Street 620A gets afternoon sun"). A build check ($0, no database, no model): fails with what it found.
 *  1. the delete (knowledge.ts eraseTurns): a row of a tied turn that is not his message is replaced whole by ERASED_REPLY and marked
 *     (erased: when, which entries), keeping only the ids that tie it to its turn; his message keeps its words but the entry's;
 *  2. notes deleted before 10-25: the repair class deleted_note_replies (scripts/rc1/repairs.ts) does the same, rerunnable, its line on
 *     the record of changes naming the row and the entries, never the words; the sentence is the same one;
 *  3. the web shows an erased reply as one quiet line with nothing to press (the phone's side: CramMobile Chat.tsx, item.erased).
 * Not covered: the reply of the turn that deleted it (it confirms the delete in his own words); a sent email or post (named back to him);
 * a turn the record never tied to the entry.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const k = src("server/knowledge.ts"), rep = src("scripts/rc1/repairs.ts"), web = src("client/src/shell/Conversation.tsx");
const { ERASED_REPLY } = await import("../server/knowledge");
const { ERASED_REPLY_SAID, APPLY_ORDER } = await import("./rc1/repairs");
if (ERASED_REPLY !== ERASED_REPLY_SAID) fails.push("the delete and the repair pass say an erased reply differently");
if (k.indexOf(`if (m.role !== "user") {`) < 0 || k.indexOf("await tx.update(chatMessages).set({ content: ERASED_REPLY, metadata: erasedMark(m.metadata) } as never)") < 0) fails.push("a reply in a turn tied to the deleted entry is not replaced whole");
if (k.indexOf(`if (f.feedType !== "user_message") {`) < 0 || k.indexOf("await tx.update(dashboardFeed).set({ content: ERASED_REPLY, metadata: erasedMark(f.metadata) } as never)") < 0) fails.push("the feed's copy of a reply is not replaced whole");
if (k.indexOf("erased: { at: at.toISOString(), notes: noteIds }") < 0) fails.push("an erased reply is not marked with when and which entries");
if (k.indexOf("const content = withoutEntryWords(String(m.content ?? \"\"), texts, mark)") < 0) fails.push("his own message does not keep its words but the entry's");
if (k.indexOf("texts, ids, now);") < 0) fails.push("the delete does not pass the entry's ids and time to the conversation's erase");
if (!(APPLY_ORDER as readonly string[]).includes("deleted_note_replies")) fails.push("notes deleted before 10-25 are not repaired (deleted_note_replies is not applied)");
if (rep.indexOf("where m.role <> 'user' and m.metadata->'erased' is null") < 0 || rep.indexOf("where f.\"feedType\" <> 'user_message' and f.metadata->'erased' is null") < 0) fails.push("the repair does not take only Claude's rows not yet erased");
if (rep.indexOf("jsonb_build_object('erased', false) AS before") < 0 || /before[^\n]*content/.test(rep.slice(rep.indexOf("cls === \"deleted_note_replies\""), rep.indexOf("cls === \"won_space\"")))) fails.push("the repair's line on the record of changes may keep the erased words"); // parse-only: our own source
if (web.indexOf("(t.metadata as { erased?: unknown } | null | undefined)?.erased ? (") < 0) fails.push("the web does not show an erased reply as its one quiet line");
if (fails.length) { console.error(`check-note-erase: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-note-erase: a deleted note takes Claude's tied replies whole, kept and marked; his message keeps all but its words; old deletes repaired the same way");
