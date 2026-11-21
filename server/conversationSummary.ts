/**
 * A RUNNING SUMMARY FOR A LONG CONVERSATION (Improvement 31, the owner 09-29).
 *
 * The brain read the last 20 messages; since 10-19 (the owner) it reads every message word for word until the
 * conversation passes CHAT_HISTORY_WHOLE_TOKENS, and past that the summary stands for the oldest. Past LONG_AFTER
 * messages the turn is given the summary on file ("earlier in this conversation")
 * and asked to write it up to date in its end-of-turn note (server/oneLayer.ts). Code keeps the
 * newest one per conversation. No extra model call: the note is written in the same answer.
 * A short conversation is sent exactly what it was before.
 *
 * Kept as a notes row the crew's readers never see: status "summary", as the support channel's
 * rows are "support" (server/support.ts has the argument). Every reader of notes asks for
 * "active" ones. No migration.
 */
import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { chatMessages, notes, summaryMentions } from "../drizzle/schema";
import { getDb } from "./db";
import { NOTE_PAGE, NOTE_PAGE_KINDS, NOTE_PAGE_STORE } from "./entities/horizontal/note";
import { rowsOf } from "./entities/store";
import { threadColumn } from "./_core/threadScope";

export const LONG_AFTER = 20;
const SUBJECT_TYPE = "conversation";
const STATUS = NOTE_PAGE_KINDS.summary;
/** The size past which a summary is warned of; it is kept whole (the owner's rule 1, 10-19: it was cut here). */
export const SUMMARY_MAX = 1500;

/** Which conversation: the thread in scope, or the one every account had before threads. */
export const summaryKey = (thread: number | null = threadColumn()) => `thread:${thread ?? "main"}`;

/** Messages in the conversation in scope. */
export async function conversationLength(businessId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const thread = threadColumn();
  const [row] = await db.select({ n: count() }).from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), thread === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, thread)));
  return Number(row?.n ?? 0);
}

/** A mention a summary makes, as kept (IMPACT-2.8 section 9): a record by its kind and #id, or his words for one not on file. */
export type Mention = { said: string; kind: string | null; id: number | null };
/** The summary on file, with what it names as its rows hold it; `mentions` empty for a summary written before 2.8 (it cites none). */
export type SummaryOnFile = { id: number; body: string; mentions: Array<{ onFile: true; kind: string; id: number } | { onFile: false; said: string }> };

export async function readSummary(businessId: number, thread: number | null = threadColumn()): Promise<SummaryOnFile | null> {
  // A kept page of the summary kind (its status), this chat's by its key, the newest one not superseded (item 2.8: a new summary is a
  // new row; the one before it is marked, never written over).
  const rows = await rowsOf<typeof notes.$inferSelect>(NOTE_PAGE, businessId, {}, { where: [eq(notes.status, STATUS), eq(notes.subjectType, SUBJECT_TYPE), eq(notes.subjectKey, summaryKey(thread)), isNull(notes.supersededBy)] });
  const row = rows.sort((a, b) => b.id - a.id)[0];
  if (!row) return null;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const kept = await db.select().from(summaryMentions).where(and(eq(summaryMentions.businessId, businessId), eq(summaryMentions.noteId, row.id))).orderBy(asc(summaryMentions.id));
  return { id: row.id, body: row.body ?? "", mentions: kept.map((m) => (m.onFile && m.kind && m.recordId != null ? { onFile: true as const, kind: m.kind, id: m.recordId } : { onFile: false as const, said: m.said ?? "" })) };
}

/** A short chat's last messages, oldest first, as they were said, for a new chat to carry. Pure. */
export function endOfChat(rows: Array<{ role: string; content: string }>): string {
  return `The end of the last chat: ${rows.map((r) => `${r.role === "user" ? "Owner" : "You"}: ${String(r.content).replace(/\s+/g, " ")}`).join(" | ")}`; // parse-only: whitespace tidy
}

/**
 * What a new chat carries of the last one's conversation (New feature 44): its summary, or, for
 * a chat too short to have one, its last six messages as they were said. Saved as the new
 * chat's summary, so its first turn is given it and keeps it up to date. No model call.
 */
export async function carrySummary(businessId: number, from: number | null, to: number): Promise<boolean> {
  const summary = await readSummary(businessId, from);
  let text = summary?.body ?? null;
  if (!text) {
    const db = await getDb();
    if (!db) return false;
    const rows = await db.select({ role: chatMessages.role, content: chatMessages.content, id: chatMessages.id }).from(chatMessages)
      .where(and(eq(chatMessages.businessId, businessId), from === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, from)))
      .orderBy(desc(chatMessages.id)).limit(6);
    if (!rows.length) return false;
    text = endOfChat(rows.reverse());
  }
  // Its mentions carried with it, each record's id checked again at the copy (a gone one is kept as his words, not on file).
  const carried: Mention[] = (summary?.mentions ?? []).map((m) => (m.onFile ? { said: "", kind: m.kind, id: m.id } : { said: m.said, kind: null, id: null }));
  await saveSummary(businessId, `From the last chat. ${text}`, carried, to);
  return true;
}

/**
 * THE NEWEST SUMMARY, A NEW ROW (item 2.8, IMPACT-2.8 section 9): its words, and a row for each thing it names. A mention whose kind and
 * #id resolve now (resolver.ts resolveRef by id) is kept by them; one that does not, or came with no id, is kept as his words only, not
 * on file (rule 3: nothing dropped, no record invented). The summary before it is marked superseded by the new row, never written over
 * or deleted (rule 5).
 */
export async function saveSummary(businessId: number, text: string, mentions: Mention[], thread: number | null = threadColumn()): Promise<void> {
  const body = text.replace(/\s+/g, " ").trim(); // parse-only: whitespace tidy
  if (!body) return;
  if (body.length > SUMMARY_MAX) console.warn(`[ConversationSummary] biz=${businessId} a summary of ${body.length.toLocaleString("en-US")} characters, over ${SUMMARY_MAX.toLocaleString("en-US")}, kept whole`);
  const { resolveFor } = await import("./resolver");
  const rows: Array<{ said: string | null; kind: string | null; recordId: number | null; onFile: boolean }> = [];
  for (const m of mentions) {
    const r = m.kind && m.id != null ? await resolveFor(businessId, { by: "id", kind: m.kind, id: m.id }) : null;
    rows.push(r && "one" in r ? { said: null, kind: r.one.kind, recordId: r.one.id, onFile: true } : { said: m.said || null, kind: null, recordId: null, onFile: false });
  }
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const before = (await db.select({ id: notes.id }).from(notes).where(and(eq(notes.businessId, businessId), eq(notes.status, STATUS), eq(notes.subjectType, SUBJECT_TYPE), eq(notes.subjectKey, summaryKey(thread)), isNull(notes.supersededBy)))).map((r) => r.id);
  // Through the kept page's store (G3.15, entities/horizontal/note.ts): a new row, then the ones before it marked.
  const w = await NOTE_PAGE_STORE.add(businessId, { body, subjectType: SUBJECT_TYPE, subjectKey: summaryKey(thread), subjectLabel: "conversation summary", source: "said", status: STATUS });
  if (!w.ok) throw new Error(`the summary could not be kept: ${w.refused}`);
  const id = w.id;
  if (rows.length) await db.insert(summaryMentions).values(rows.map((r) => ({ businessId, noteId: id, ...r })));
  for (const old of before) {
    const m = await NOTE_PAGE_STORE.write(businessId, old, { supersededBy: id });
    if (!m.ok) throw new Error(`the summary before it could not be marked superseded: ${"refused" in m ? m.refused : "not written"}`);
  }
}

/**
 * What a long conversation's turn is told, just before its messages. Since 10-19 (the owner) every message goes word
 * for word until the conversation passes CHAT_HISTORY_WHOLE_TOKENS (chatRouter.ts keptWhole): `left` is how many of the
 * oldest were not sent, and only then does the summary stand for them. Kept up to date past LONG_AFTER messages either
 * way, so it already covers the oldest part when they stop being sent. With a worked example, because a field the model
 * is only told about is a field it does not write (CLAUDE.md, prompting rule 1). Pure.
 */
export function earlierBlock(summary: SummaryOnFile | null, view: { shown: number; left: number }): string {
  return [
    view.left > 0
      ? `EARLIER IN THIS CONVERSATION. You see its newest ${view.shown} messages word for word; the ${view.left} before them are too long to send. What came before them, as summarised at the end of an earlier turn:`
      : `EARLIER IN THIS CONVERSATION. Every message of this conversation is below, word for word. The running summary, as written at the end of an earlier turn:`,
    summary ? JSON.stringify({ summary: summary.body, mentions: summary.mentions.length ? summary.mentions : "none cited" }) : "(no summary yet: write the first one from the messages you see)",
    `In your note, add "summary": the whole conversation so far, in 3 to 6 plain sentences: who and what it is about, what was decided or made, and what is still open. Keep what the summary above says unless it has changed.`,
    `Example of the note's end: <note>{"did":[],"cannot":null,"keep":[],"summary":"Jordan Pell needs 8,000 to 14,000 SF of flex in Hayward, Union City or Fremont under $1.95/SF NNN. The survey and a private client page were made from the Flex export. Still open: whether to publish the page and book tours.","summaryMentions":[{"said":"Jordan Pell","kind":"contact","id":812},{"said":"Jordan Pell's search","kind":"client_search","id":96}]}</note>`,
  ].join("\n");
}
