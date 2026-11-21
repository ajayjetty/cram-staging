/** His notes' door, in its own file so a trade can build on it without loading every shared door first (load order). */
import type { Fact, RecordRow } from "./types";
import type { DoorOverlay } from "./doors";
import { NOTE, NOTE_STORE } from "../entities/horizontal/note";

// parse-only: a list of record ids, numbers, never words
const pick = (ids?: number[]) => (r: { id: number }) => !ids || ids.includes(r.id);

/**
 * HIS NOTES, THE NOTE CONTRACT'S DOOR (G3.15: its kind is the contract's, entities/horizontal/note.ts), read only: a note is
 * changed by remember and forget. An archived note is off the books, as a deleted deal is: never a match, never a count.
 */
type NoteRow = { id: number; subjectLabel: string | null; body: string | null; subjectType: string | null; createdAt: Date | string };
const notesStanding = async (biz: number): Promise<NoteRow[]> => (await NOTE_STORE.rows(biz, { status: ["active"] })) as unknown as NoteRow[];
export const noteDoor: DoorOverlay = {
  entities: [NOTE.name], madeBy: { by: "tool", tool: "remember" },
  synonyms: ["memo", "reminder to self"],
  display: ["subjectLabel", "body"],
  withhold: { update: "a note is changed by remember and forget, which keep it in search and its history" },
  read: async (biz, ids) => (await notesStanding(biz)).filter(pick(ids))
    .map((n): RecordRow => ({ id: n.id, label: n.subjectLabel ?? (n.body ?? "").slice(0, 40), fields: { subjectLabel: n.subjectLabel, body: n.body, subjectType: n.subjectType } })),
  query: {
    facts: async (biz) => (await notesStanding(biz))
      .map((n): Fact => ({ id: n.id, label: n.subjectLabel ?? String(n.body ?? "").slice(0, 60), createdAt: new Date(n.createdAt as string), body: n.body })),
    time: { added: { describe: "date written", field: "createdAt" } },
    // A NOTE'S OWN WORDS, WHEN ASKED FOR (the test lane's night questions on stable-38, 10-12, #46: withBody said "Notes
    // carry no text to show beyond what is listed", and each note has its words).
    body: { describe: "the note as he said it", field: "body" },
  },
};

