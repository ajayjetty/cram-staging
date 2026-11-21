/**
 * TWO-TIER MEMORY: A SHORT PINNED PROFILE IN EVERY PROMPT, THE REST SEARCHED BY MEANING
 * (Improvement 120).
 *
 * Every prompt carried the 30 newest notes cut to 5,000 characters, and older facts dropped off
 * without a word: the "false absence" failures ("nothing is recorded about X" when X was told
 * months ago). Now:
 *
 *   the pinned profile   about 1,500 tokens on the business, its people and how the owner works,
 *                        in every prompt. The same Claude turn keeps it current: when a turn
 *                        learns something lasting it writes the whole profile again in its note
 *                        ("profile"), and code keeps it (no new model, no second call).
 *   every fact           every open note, whole, newest first (rule 1, 10-19: it was the newest
 *                        8 in 1,200 characters), so nothing told is out of view.
 *   everything else      searched by meaning when asked: `recall` over the notes' index
 *                        (pgvector with the word search beside it, server/retrieval).
 *
 * Kept as one note row per business (subjectType "profile"), as the conversation summary is:
 * no new table, no migration. Never read to callers, never shown as a fact of its own.
 */
import { and, eq } from "drizzle-orm";
import { notes } from "../drizzle/schema";
import { getDb } from "./db";
import { keepPage, NOTE_PAGE_KINDS } from "./entities/horizontal/note";

const SUBJECT_TYPE = "profile";
const KEY = "business";
export const PROFILE_STATUS = NOTE_PAGE_KINDS.profile;
/** About 1,500 tokens at this prompt's 2.5 to 3 characters a token: the size past which a profile is warned of, never cut. */
export const PROFILE_MAX = 4000;

export async function readProfile(businessId: number): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select({ body: notes.body }).from(notes)
    .where(and(eq(notes.businessId, businessId), eq(notes.subjectType, SUBJECT_TYPE), eq(notes.subjectKey, KEY), eq(notes.status, PROFILE_STATUS)))
    .limit(1);
  return row?.body?.trim() || null;
}

/** The profile as the note wrote it, whole (the owner's rule 1, 10-19: it was cut at PROFILE_MAX; past it now, warned). Empty writes nothing. */
export async function saveProfile(businessId: number, text: string): Promise<boolean> {
  // parse-only: whitespace and blank lines
  const body = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!body) return false;
  if (body.length > PROFILE_MAX) console.warn(`[PinnedProfile] biz=${businessId} the profile is ${body.length.toLocaleString("en-US")} characters, over ${PROFILE_MAX.toLocaleString("en-US")}; kept whole`);
  // Through the kept page's one door (G3.15, entities/horizontal/note.ts).
  return keepPage(businessId, { status: PROFILE_STATUS, subjectType: SUBJECT_TYPE, subjectKey: KEY, subjectLabel: null }, body);
}

/** A note row that is the profile or a conversation's summary, not a fact the owner told. */
export const isMemoryOwnRow = (r: { status?: string | null }): boolean => r.status === PROFILE_STATUS || r.status === NOTE_PAGE_KINDS.summary;

/** What the turn is told about keeping the profile, with the profile (the part that changes each turn). */
export function profileAsk(hasProfile: boolean): string {
  return [
    `PINNED PROFILE. whatTheOwnerHasToldYouBefore opens with the business's pinned profile${hasProfile ? "" : " (none yet)"}: who the business is, its people, its clients and partners that matter, how the owner likes to work.`,
    `When this turn taught you something lasting about any of that, or there is no profile yet, add "profile" to your note: the WHOLE profile again, plain short lines, at most about 1,500 tokens, keeping everything still true and dropping what is not. A one-off fact about a client, a property or a deal is not for the profile: it goes in keep.`,
    `Only what the owner said, the records or a tool result show. Omit "profile" when nothing lasting changed.`,
  ].join("\n");
}
