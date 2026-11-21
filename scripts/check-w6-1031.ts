/**
 * HIS WHOLE STATEMENT IS KEPT ON A SAY, AND RECALL SCRIPTS NO FAILURE (BUILD-1031 W6 and rule 3; the realtor's test 10-29: the say Claude passed
 * cut the sentence naming who called, so a later question who asked for the change had nothing on file; recall told the model to say "the
 * search failed" while the notes were still read). A build check ($0, no database, no model): fails with what it found.
 *  - a change_record call carries his message of the turn to the op (ApplyCtx.said), and a client search's say keeps that message's words,
 *    Claude's own `said` only off a turn;
 *  - recall hands the model no sentence about how the search went, and the chat's results script no claim (the rule 3 scan).
 * Not covered: the write itself (scripts/proof-w6-1031.ts runs it on a laptop copy).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const change = readFileSync("server/records/change.ts", "utf8");
if (change.indexOf('const applyCtx = { turnId: String(heldId ?? ""), reason: reason ?? said, idempotencyKey: setKey, actor: "owner" as const, said };') < 0) fails.push("a change does not carry his message of the turn to its op");
const ops = readFileSync("server/verticals/realestate/entities/searchOps.ts", "utf8");
const turn = ops.indexOf('const turnWords = (await import("../../../attachedTurn")).hisWordsOf(ctx.said);');
const pick = ops.indexOf("const hisWords = turnWords || ");
if (turn < 0 || pick < turn) fails.push("a client search's say does not keep his message of the turn first");
const { hisWordsOf } = await import("../server/attachedTurn");
const msg = "Pat called about the client. They now want no more than 4,321 SF.\n\n📎 a file.pdf (file #1)";
if (hisWordsOf(msg) !== "Pat called about the client. They now want no more than 4,321 SF.") fails.push("his words of a turn are not his message whole, less our own file line");
const chat = readFileSync("server/chatRouter.ts", "utf8");
if (/failed just now, so they were searched|meaningNote/.test(chat)) fails.push("recall still tells the model how the search by meaning went");
// The scan of fixed claims in the chat's own results (BUILD-1031 rule 3): each fact stays; no line scripts what the model says, and none
// claims what nobody checked ("saved exactly as asked", "asking again tries again").
for (const s of ["Say so plainly", "Say that plainly", "Say that, do not answer", "Say that it replaced", "say that plainly;", ". Say so.", "Say so; do not", "exactly as asked", "asking again tries again", "ask again in a moment"]) {
  if (chat.includes(s)) fails.push(`the chat's results still script or claim: "${s}"`);
}
if (fails.length) { console.error(`check-w6-1031: FAIL\n- ${fails.join("\n- ")}`); process.exit(1); }
console.log("check-w6-1031: ok (a say keeps his whole message of the turn; recall scripts no failure)");
