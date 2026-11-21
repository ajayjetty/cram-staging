/**
 * A file sent in chat with a sentence saying what to make from it.
 *
 * The file and the sentence go to Claude, which reads both and picks the form (Improvement 34,
 * items 41-44). The word lists that took the turn before Claude read it (ASKS_FOR, MAKES,
 * LEASE_FROM_APPLICATION, APPLICATION) ran only on the emergency-off path and are gone. The
 * module keeps this hook because it is also what tells the composer this trade handles files in
 * chat (the paperclip, `attachInChat`); it never takes the turn.
 *
 * It is also where the reports sent with a message start being watched (reportBatch.ts): it runs at
 * the turn's start, in the turn's conversation, with the files he sent. Never waited on. Imported
 * here, at load, so a watch a restart cut is registered to start again (jobs.ts startAgainWith).
 */
import { watchSentFiles } from "./reportBatch";

type Claim = { text: string; link: string; cta: string };

export function claimAttachment(
  _message: string,
  files: Array<{ id: number; fileName: string; text: string }>,
  businessId?: number,
): Claim | null {
  if (businessId && files.length) {
    // His own words go with the watch: the message that says the reads are done answers what he asked with the files.
    try { watchSentFiles(businessId, files.map((f) => f.id), _message); } catch { /* the turn goes on without the watch */ }
  }
  return null;
}
