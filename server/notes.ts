/**
 * Memory, the things the owner TELLS the system.
 *
 * Three kinds of thing arrive in a conversation and they behave completely differently:
 *
 *   a DOCUMENT is evidence. It is dated, it does not change, you look things up in it.
 *   a TASK is work with a deadline. It gets done and then it is over.
 *   a NOTE is standing context. "Marrick Law always pays late." "This owner hates jargon."
 *     Nobody uploads it, it comes out of the owner's mouth, it changes, and it is never
 *     finished.
 *
 * This module is the third one. Two rules shape everything here.
 *
 * A note BELONGS to something, by that record's id. Claude passes the kind (contact, property,
 * deal) and the id of what it is about; code stores them. With no id it is a note about the
 * business: its words are never matched to a record. No document writer is handed notes: a
 * writer gets typed inputs and the owner's words for that document only (g6-notes, 10-16).
 *
 * A note must be CORRECTABLE. The day Marrick Law starts paying on time, "pays late" stops
 * being memory and becomes a lie that quietly poisons every report after it. So notes are
 * editable, archivable, and stamped with the last time anything actually used them.
 */
import { backgroundWriteFailed } from "./notRead";
import { eq } from "drizzle-orm";
import { notes } from "../drizzle/schema";
import { getNotesByBusinessId, insertNote, updateNote } from "./db";
import { indexChunks, removeSource } from "./retrieval/index";
import { NOTE } from "./entities/horizontal/note";
import { rowsOf } from "./entities/store";

export type NoteSubjectType = "business" | "property" | "tenant" | "owner" | "contact" | "document" | "deal";
export const SUBJECT_TYPES: NoteSubjectType[] = ["business", "property", "tenant", "owner", "contact", "document", "deal"];

export type NoteRow = {
  id: number;
  body: string;
  subjectType: string;
  subjectKey: string;
  subjectLabel: string | null;
  /** The record it is filed on, by id (with subjectType). Null: no record. */
  subjectId?: number | null;
  source: string;
  status: string;
  lastUsedAt?: Date | null;
  createdAt?: Date | string;
};

/** The kinds of record a note can be filed on, by id (notes.subjectType with notes.subjectId). */
export const NOTE_RECORD_KINDS = ["contact", "property", "deal"] as const;
export type NoteRecordKind = typeof NOTE_RECORD_KINDS[number];

/**
 * Where a note is filed, from the kind and id Claude passed. Pure. Both given: that record.
 * Either missing: the business, and nothing is matched by words.
 */
export function noteSubject(kind: unknown, id: unknown): { subjectType: NoteSubjectType; subjectId: number | null } {
  const n = typeof id === "number" ? id : typeof id === "string" && /^\d+$/.test(id.trim()) ? Number(id.trim()) : NaN; // parse-only: our own #id digits
  if (Number.isInteger(n) && n > 0 && (NOTE_RECORD_KINDS as readonly string[]).includes(kind as string)) { // parse-only: membership in a typed list, our own keys or ids
    return { subjectType: kind as NoteRecordKind, subjectId: n };
  }
  return { subjectType: "business", subjectId: null };
}

/** The active notes of this business filed on one record by its id, oldest first. */
export async function notesOn(businessId: number, kind: NoteRecordKind, id: number): Promise<NoteRow[]> {
  // What a note is on is its own columns (subjectType, subjectId), on the same table.
  const rows = await rowsOf<NoteRow>(NOTE, businessId, { status: ["active"] }, { where: [eq(notes.subjectType, kind), eq(notes.subjectId, id)] });
  return rows.reverse();
}

/**
 * The form a subject is stored in: lowercased, letters and digits only, space-joined. No word is
 * left out and none is matched (the owner's rule 14, 10-16): records are found by their ids.
 */
export function subjectKeyOf(label: string): string {
  return ((label ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" "); // parse-only: a slug, letters and digits
}

// ── Writing ───────────────────────────────────────────────────────────────────

export type NewNote = {
  body: string;
  subjectType?: NoteSubjectType;
  subjectLabel?: string | null;
  /** The record's id, with subjectType contact | property | deal, as Claude passed it. */
  subjectId?: number | null;
  /** Keep the label on a business note: the owner's own words for what it is about, shown, never matched. */
  keepLabel?: boolean;
  source?: "said" | "explicit" | "manual";
  /** Longest body kept. 600 unless the caller stores something longer by nature. */
  maxLength?: number;
};

/** A note that says the same thing about the same subject is not a second note. */
export function isSameNote(a: { body: string; subjectKey: string }, b: { body: string; subjectKey: string }): boolean {
  if (a.subjectKey !== b.subjectKey) return false;
  const norm = (s: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim(); // parse-only: whitespace and line breaks
  return norm(a.body) === norm(b.body);
}

export async function addNote(businessId: number, n: NewNote): Promise<NoteRow | null> {
  // WHAT HE TOLD IT IS KEPT WHOLE (the owner's order from the limits audit, 10-13): a note is stored whole unless its caller names a length.
  const body = n.maxLength ? (n.body ?? "").trim().slice(0, n.maxLength) : (n.body ?? "").trim();
  if (!body) return null;
  const subjectType = (n.subjectType && SUBJECT_TYPES.includes(n.subjectType) ? n.subjectType : "business") as NoteSubjectType; // parse-only: membership in a typed list, our own keys or ids
  const subjectLabel = subjectType === "business" && !n.keepLabel ? null : (n.subjectLabel ?? "").trim().slice(0, 200) || null;
  const subjectId = subjectType !== "business" && Number.isInteger(n.subjectId) && (n.subjectId as number) > 0 ? n.subjectId as number : null;
  const subjectKey = subjectLabel ? subjectKeyOf(subjectLabel) : "";

  // The duplicate check guards the insert: a failed read is thrown and nothing is written (G8), never "no notes yet".
  const existing = (await getNotesByBusinessId(businessId)) as unknown as NoteRow[];
  if (existing.some((e) => e.status === "active" && (e.subjectId ?? null) === subjectId && isSameNote({ body: e.body, subjectKey: e.subjectKey }, { body, subjectKey }))) {
    return null;
  }

  const row = (await insertNote({
    businessId, body, subjectType, subjectKey, subjectLabel, subjectId,
    source: n.source ?? "said", status: "active", // rule4-ok: the starting value written at creation, the column's own default
  } as never)) as unknown as NoteRow;

  // The turn that kept it, by ids (knowledge.ts markTurn, 0131): his delete of it erases that turn's words too.
  if (row?.id) await (await import("./knowledge")).markTurn(businessId, [row.id]);
  // Searchable immediately. A note the realtor cannot find the minute after saying it
  // reads as a note that was never saved.
  if (row?.id) {
    void indexChunks(businessId, [{
      sourceType: "note", sourceId: row.id, ord: 0,
      label: subjectLabel ?? "note about the business", text: body,
    }]).catch((e) => backgroundWriteFailed("indexing the note for search", e));
  }
  return row;
}

/** Correcting a note REPLACES it. Memory that only ever grows is memory nobody trusts. */
export async function editNote(id: number, businessId: number, body: string): Promise<void> {
  const clean = (body ?? "").trim();
  if (!clean) return;
  // Read first (its label is what search files it under): a failed read is thrown before anything is written (G8),
  // never an edit saved that search goes on missing.
  const row = ((await getNotesByBusinessId(businessId)) as unknown as NoteRow[])
    .find((n) => n.id === id);
  await updateNote(id, businessId, { body: clean } as never);
  if (row) {
    void indexChunks(businessId, [{
      sourceType: "note", sourceId: id, ord: 0,
      // Rule 4: the business-note label only for a note typed about the business; any other with no label says not on file.
      label: row.subjectLabel ?? (row.subjectType === "business" ? "note about the business" : "not on file"), text: clean,
    }]).catch((e) => backgroundWriteFailed("indexing the edited note for search", e));
  }
}

export async function archiveNote(id: number, businessId: number): Promise<void> {
  await updateNote(id, businessId, { status: "archived" } as never);
  // A forgotten note must stop being findable, or "forget" was a lie.
  void removeSource(businessId, "note", id).catch((e) => backgroundWriteFailed("removing the forgotten note from search", e));
}
