import { safeZone } from "./timezone";
/**
 * A MESSAGE WHOSE AI CALL FAILED IS NOT FORGOTTEN (Bug 435; the realtor, 10-07 and 10-08).
 *
 * He sent his preliminary title report with a full instruction to review it and connect it to its deal. The AI
 * call failed in under two seconds (the provider refused it), he was shown a line that there was an issue on
 * our side, and that was the end of it: the file was kept, the turn that would have named it, filed it and
 * checked it never ran, nothing tried again, and a day later Claude told him the report "wasn't processed" with
 * no idea why. The trace of the failed turn kept no reason either.
 *
 * Two things, and no table or column added for them:
 *   - the reason a turn's AI call failed is written on that turn's trace (the `reason` column, there for it);
 *   - the next time he writes, his messages of the last few days that got no answer are given to Claude as a
 *     fact: which ones, when, each whole with the files it named, and what had run before it stopped. Claude
 *     checks what has been dealt with since, tells him and offers the rest, in its own words. Nothing here
 *     writes a sentence for him.
 *
 * WHICH MESSAGES: read from the conversation itself, not from a mark on the trace (the owner, 10-08: reach back
 * to the two the realtor is owed, both older than any mark). A message of his is unanswered when what stands
 * after it in the conversation is our own line in place of an answer (directError.ts insteadOfAnAnswer).
 * RAISED ONCE: the turn that gives them to Claude and is answered writes their ids on its own trace (the
 * verdict "unansweredRaised"); a message on that list is not given again.
 * NOT WHEN HE SENT IT AGAIN AND IT WAS ANSWERED (Bug 546): see unansweredIn.
 * NOT IN THE TURN THAT IS ANSWERING ITS RE-SEND: see unansweredIn.
 */
import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import { chatMessages, chatTraces } from "../drizzle/schema";
import { getDb } from "./db";
import { insteadOfAnAnswer } from "./directError";

/** How the reason on a trace begins when the turn ended because the AI call failed. Our own mark, compared as written. */
export const AI_CALL_FAILED = "the AI call failed: ";

/** The reason as it is written on the trace. */
export const failedReason = (why: string): string => `${AI_CALL_FAILED}${why.trim() || "no message came with it"}`.slice(0, 700);

/** The verdict a turn's trace carries when it gave unanswered messages to Claude and was answered: `why` is their ids, as JSON. */
export const RAISED = "unansweredRaised";

export type Said = { id: number; role: string; content: string; threadId: number | null; createdAt: Date | string };
export type Unanswered = { id: number; at: Date | string; message: string; landed: string };

/** How far back his messages are read, how many of them, and how many are given at once (each whole). */
const DAYS_BACK = 3;
const MESSAGES_BACK = 150;
const AT_ONCE = 4;

/**
 * His messages that got no answer, oldest first: each is followed, in its own conversation, by our own line in
 * place of an answer. `said` is oldest first. One already raised is left out. A message with nothing after it
 * yet is not one (its turn may still be running). Pure.
 */
export function unansweredIn(said: Said[], raised: Set<number> = new Set()): Unanswered[] {
  /** What stands after a message of his in its own conversation: answered, our line in place of an answer, or nothing yet. */
  const after = (i: number): { answered: boolean; landed?: string } | null => {
    const m = said[i];
    const next = said.slice(i + 1).find((x) => (x.threadId ?? null) === (m.threadId ?? null));
    if (!next || next.role !== "assistant") return null;
    const failed = insteadOfAnAnswer(next.content);
    return failed ? { answered: false, landed: failed.landed } : { answered: true };
  };
  // HE SENT IT AGAIN AND IT WAS ANSWERED (Bug 546, a tester 10-09: ten messages of the hour the credit ran out were
  // offered a day later, each of which he had sent again that same day and had answered). The same message, sent
  // again later in any conversation and answered there, is not owed an answer. "The same" is his own words compared
  // as written, spaces and capitals aside: nothing is read for meaning. Sent again and still not answered, it is
  // owed once, the newest of them.
  /** Nothing stands after this message in its own conversation yet. */
  const newest = (j: number) => !said.slice(j + 1).some((x) => (x.threadId ?? null) === (said[j].threadId ?? null));
  // parse-only: the same message sent again, compared whole as written (spaces and case aside)
  const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
  const out: Unanswered[] = [];
  for (let i = 0; i < said.length; i++) {
    const m = said[i];
    if (m.role !== "user" || raised.has(m.id)) continue;
    const here = after(i);
    if (!here || here.answered) continue;
    const again = said.map((x, j) => ({ x, j })).filter(({ x, j }) => j > i && x.role === "user" && !!m.content.trim() && same(x.content, m.content));
    if (again.some(({ j }) => after(j)?.answered)) continue;
    if (again.some(({ j }) => after(j)?.answered === false)) continue;
    // SENT AGAIN IN THE TURN BEING ANSWERED NOW (the test lane on live, 10-09: the note named the very message that
    // turn was answering). His word-for-word re-send is the newest message of its conversation, with nothing after
    // it yet: it is left out of this turn's note and not written down as raised. If this turn fails too, the
    // re-send is the one owed, as above.
    if (again.some(({ j }) => newest(j))) continue;
    out.push({ id: m.id, at: m.createdAt, message: m.content, landed: here.landed ?? "" });
  }
  return out;
}

/** The ids every raising turn wrote on its trace. A verdict that does not read as a list of numbers adds none. Pure. */
export function raisedIds(verdicts: unknown[]): Set<number> {
  const ids = new Set<number>();
  for (const list of verdicts) {
    for (const v of Array.isArray(list) ? list : []) {
      if (!v || typeof v !== "object" || (v as { check?: unknown }).check !== RAISED) continue;
      try {
        const parsed = JSON.parse(String((v as { why?: unknown }).why ?? "[]")) as unknown; // rule4-ok: our own trace verdict JSON; none raised adds none
        for (const n of Array.isArray(parsed) ? parsed : []) if (Number.isInteger(n)) ids.add(n as number);
      } catch { /* not a list: nothing raised by it */ }
    }
  }
  return ids;
}

/** The fact for Claude and the messages it covers, or null when there is none. The newest few; day and time in his own zone. Pure. */
export function unansweredNote(found: Unanswered[], tz?: string | null): { note: string; ids: number[] } | null {
  const given = found.slice(-AT_ONCE);
  if (!given.length) return null;
  const when = (at: Date | string): string => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? "at a time not recorded" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: safeZone(tz) });
  };
  const lines = given.map((u) => {
    const said = u.message.trim();
    return `- ${when(u.at)}: "${said}" ${u.landed ? `Before it stopped: ${u.landed}` : "Nothing ran before it stopped."}`;
  });
  const one = given.length === 1;
  return {
    ids: given.map((u) => u.id),
    note: [
      `${one ? "An earlier message of his" : `${given.length} earlier messages of his`} got no answer: the AI call failed on our side, and all he was shown was a line saying there was an issue on our side. Oldest first:`,
      ...lines,
      `He has not been told which of his messages these were. Some of what ${one ? "it" : "they"} asked may have been done since by a later message (a file since named or filed, a question since answered): look at the record before you offer it. Tell him which got no answer, say what has been done since, and offer to do what is still undone now, alongside what he asks in this message. A file named in one of them is kept in his files and is read by its file number.`,
    ].join("\n"),
  };
}

/**
 * The conversation as this turn finds it, with the message being answered now at its end. A turn asks what got no
 * answer before its own message is written down (the test lane, 10-09: so "sent again in the turn being answered
 * now" never saw the re-send, and the note named the very message the turn was answering). The message this turn
 * is answering is put last, in its own conversation, unless the conversation's newest line is already it. Pure.
 */
export function withThisTurn(said: Said[], now?: { message: string; threadId: number | null } | null): Said[] {
  const words = now?.message ?? "";
  if (!now || !words.trim()) return said;
  const last = [...said].reverse().find((x) => (x.threadId ?? null) === (now.threadId ?? null));
  if (last && last.role === "user" && last.content === words) return said;
  const top = said.reduce((n, x) => Math.max(n, x.id), 0);
  return [...said, { id: top + 1, role: "user", content: words, threadId: now.threadId ?? null, createdAt: new Date() }];
}

/**
 * The fact for this turn, read from the account's own conversation. `now` is the message this turn is answering
 * and its conversation. Never throws: a turn is not lost to a note about an earlier one.
 */
export async function unansweredBefore(businessId: number, tz?: string | null, now?: { message: string; threadId: number | null } | null): Promise<{ note: string; ids: number[] } | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const since = new Date(Date.now() - DAYS_BACK * 86_400_000);
    const said = await db.select({ id: chatMessages.id, role: chatMessages.role, content: chatMessages.content, threadId: chatMessages.threadId, createdAt: chatMessages.createdAt })
      .from(chatMessages).where(and(eq(chatMessages.businessId, businessId), gt(chatMessages.createdAt, since))).orderBy(desc(chatMessages.id)).limit(MESSAGES_BACK);
    const found = unansweredIn(withThisTurn((said as Said[]).reverse(), now));
    if (!found.length) return null;
    const traced = await db.select({ verdicts: chatTraces.verdicts })
      .from(chatTraces).where(and(eq(chatTraces.businessId, businessId), gt(chatTraces.createdAt, since), isNotNull(chatTraces.verdicts)));
    const raised = raisedIds(traced.map((t) => t.verdicts));
    return unansweredNote(found.filter((u) => !raised.has(u.id)), tz);
  } catch {
    return null;
  }
}
