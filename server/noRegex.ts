/**
 * No regex deciding (Improvement 24; docs/ARCHITECTURE.md step 7).
 *
 * Code patterns (regex) that decided what the owner meant, before or around Claude, are turned
 * off: the day and recap words that forced a read, the trade's must-call list, the "then" that
 * let a turn keep going, the scripted event interview, the canned "what can you do" and "I'll
 * paste it" replies, and the "yes" and "undo that" word lists. Claude reads the sentence and
 * picks the tool from the tools' own "Use when" lines. Patterns stay only for reading formats:
 * a card button's own text, money, dates, files.
 *
 * A change waiting for the owner's yes, and the change just made, were answered by the word
 * lists; Claude answers them with `answer_changes` instead.
 *
 * For every account since Improvement 121: the switch (CHAT_NO_REGEX) and the patterns behind it
 * are gone. The one layer (server/oneLayer.ts) stands between the model and a wrong reply.
 */
import { toolSchemaOf } from "./toolSchema";
import { toolDescription } from "./router/describe";
import { LOOP_TOOLS } from "./router/loopTools";
import { ANSWER_CHANGES_FORM } from "./loopForms";

export const ANSWER_CHANGES = "answer_changes";

/**
 * THE NUMBERS A YES NAMES (the owner's number one, 10-10; the test lane's sweep, row B1). What Claude passed for
 * `change` or `step`: one number or several ("12", "#12", "7, 8", 12, ["7", 8]). Reading a format: every run of
 * digits is a number, each once, in the order given. Nothing of his words is read here; which numbers his answer
 * covers is Claude's reading of his message. Pure.
 */
export function numbersNamed(passed: unknown): number[] {
  const text = Array.isArray(passed) ? passed.map((v) => String(v ?? "")).join(",") : String(passed ?? "");
  const out: number[] = [];
  let run = "";
  for (const ch of `${text} `) {
    if (ch >= "0" && ch <= "9") { run += ch; continue; }
    if (run) {
      const n = Number(run);
      // parse-only: ids already collected
      if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
      run = "";
    }
  }
  return out;
}

export function answerChangesSpec() {
  return {
    type: "function" as const,
    function: {
      name: ANSWER_CHANGES,
      description:
        toolDescription(LOOP_TOOLS.answer_changes) + "\n" + "Use when the owner answers a change or an action waiting for their yes (\"yes\", \"go ahead\", \"no, leave it\"), "
        + "or asks to undo the change just made (\"undo that\", \"put it back\"). A YES ANSWERS ONLY WHAT IT NAMES BY NUMBER. "
        + "There are two kinds of number and they are not the same: change is a held CHANGE to a record, its #id from the change's result; "
        + "step is a held ACTION (a send, a publish), its number from the note you got when it was held (\"held action #41\"). "
        + "Pass the number of each thing their answer covers; several go in one string (\"7, 8\"). Their plain yes, or \"send them all\", "
        + "to several shown together is a yes to all of them: pass every number. Which numbers their words cover is yours to read; "
        + "when you cannot tell, ask them and call nothing. With no number at all, a yes goes through only when exactly ONE thing is waiting; "
        + "with two or more waiting nothing is applied and nothing is sent, and each comes back with its number. "
        + "Everything else waiting stays waiting, and the result names it: tell them what still waits. "
        + "no drops what the numbers name, or everything held in the last turn when none is named; "
        + "undo reverses the change named by change (with none, nothing is undone and the changes come back with their ids). "
        + "Only when a change or an action was just shown waiting for a yes, or a change was just made. A card's button names its own change "
        + "(\"yes to change #12\" = {\"answer\":\"yes\",\"change\":\"12\",\"step\":null}; \"undo that\", after change #12 = {\"answer\":\"undo\",\"change\":\"12\",\"step\":null}).",
      parameters: toolSchemaOf(ANSWER_CHANGES_FORM).parameters,
      strict: true,
    },
  };
}
