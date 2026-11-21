/**
 * WHAT A FILE IS, AS CLAUDE NAMED IT (the owner, 10-05: "NO HARDCODING. The model reads and understands everything ... never
 * file-kind rules"). A file's kind is the name Claude gave it with the trade's own op (change_record kind upload op name,
 * entities/uploadOps.ts), stored on the file's own row; code only reads it.
 *
 * NAMED IN THE TURN, NEVER BY A SEPARATE PASS (the owner, 10-19: "no separate naming pass before a file can be used; it cost
 * about two minutes"). An upload used to start an unattended naming turn here (nameInBackground, NAME_FILE_JOB), which read the
 * file again and named it before anything that follows from its kind could start. Deleted: the turn the file comes with has
 * its whole text (chatRouter.ts), says what it is in its answer, and passes the name as typed fields (op name) in that same
 * turn. A file added without a message is named by its own import (fileImport.ts), the same turn that imports it. Shared code:
 * no trade's words.
 */

/** A file's kind: the name Claude gave it, or "unknown" until it has named it. No rule reads the file. */
export function kindOf(d: { kind?: string | null }): string {
  return d.kind || "unknown";
}
