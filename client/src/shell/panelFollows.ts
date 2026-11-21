/**
 * THE PANEL FOLLOWS THE CONVERSATION AND THE TURN (the owner's Flow 2 screen, 10-07: through the first two
 * steps of a NEW chat about one building the panel still showed a letter from his earlier conversation; and
 * three turns after "what is hosted" was answered it still showed that readout).
 *
 *   - A new chat starts with the panel empty, and so does another conversation opened from the list.
 *     A new chat getting its number is the same conversation: the panel stays.
 *   - A readout that answered one question (a list, a count, a before and after) closes when a later
 *     answer in that conversation opens nothing. Something MADE (a letter, a post, a page) and a deal stay:
 *     he keeps talking about those while he looks at them.
 *   - The panel of reports being read is about work in the background, not a conversation: it is left alone.
 *   - A deal that is open on the right is READ AGAIN when an answer lands that opened nothing else (the owner's own
 *     test, 10-09: he settled terms at $1.9 million in the chat and the panel beside it still showed the $1.95
 *     million counter and "Nothing agreed yet"; the panel was a picture taken when it was opened).
 * Pure, so it is tested without a browser.
 */
import { READS_PANEL } from "./reportReads";

/** Which conversation an address shows: "new", its number, or null for his newest ("/app") and every other place. */
export type Conv = number | "new" | null;

export function convOf(here: string): Conv {
  if (here === "/app/new") return "new";
  const m = /^\/app\/t\/(\d+)\/?$/.exec(here);
  return m ? Number(m[1]) : null;
}

/** Whether what the panel shows goes when the address moves from one conversation to another. */
export function closesOnMove(was: Conv, now: Conv, panelKey?: string | null): boolean {
  if (was === now || panelKey === READS_PANEL) return false;
  // A fresh chat: empty, whatever was open.
  if (now === "new") return true;
  // One numbered conversation to another. From "new" to a number is the new chat getting its number.
  return typeof was === "number" && typeof now === "number";
}

/** The key a readout that answered one turn is opened under, so a later turn can tell it is still that readout. */
export const answerKey = (turnId: number): string => `answer:${turnId}`;

/** Whether the panel still shows the readout an earlier turn opened, so a later answer that opens nothing closes it. */
export function closesOnQuietTurn(opened: { id: number; answer?: boolean } | null, panelKey?: string | null): boolean {
  return !!opened?.answer && panelKey === answerKey(opened.id);
}

/**
 * THE DEAL TO READ AGAIN WHEN AN ANSWER LANDS: the deal the panel shows, when new answers came in and none of them
 * opened something in the panel itself (one that did has just put its own thing there, a deal read fresh among
 * them). Null when the panel shows no deal, or nothing new was answered. By the panel's own record of what it is
 * about; no word of the answer is read.
 */
export function dealToReadAgain(openedByAnswer: boolean, freshAnswers: number, about: { type: string; id?: number } | null | undefined): number | null {
  if (openedByAnswer || freshAnswers < 1 || about?.type !== "deal" || typeof about.id !== "number") return null;
  return about.id;
}

/**
 * WHAT A REPLY OPENED ON THE RIGHT, AND WHETHER IT IS STILL THAT (the desk, 10-10). The conversation opens things in
 * the panel by itself after an answer: the deal a turn changed, a letter it drafted. Such a panel stays open while
 * later turns work on another deal, and it was handed to Claude as "what he is looking at: they mean this first".
 * A message now says when what is open was opened by a reply and not by him, so the server can tell a panel he
 * chose from one that is merely still there.
 *
 * The mark is set when a reply opens something; it is gone the moment he opens anything himself, or closes the
 * panel. It counts only while the thing the reply opened is still what the panel shows. Pure.
 */
export type ReplyOpened = { type: string; id?: number; slug?: string } | null;

/** The mark after something happens to the panel. */
export function replyOpenedAfter(was: ReplyOpened, what: { reply: ReplyOpened } | "he opened something" | "the panel closed"): ReplyOpened {
  void was;
  return typeof what === "string" ? null : what.reply;
}

/** Whether what the panel shows now is what a reply opened, with nothing of his own opened since. */
export function stillByReply(mark: ReplyOpened, about: { type: string; id?: number; slug?: string } | null | undefined): boolean {
  if (!mark || !about || mark.type !== about.type) return false;
  if (typeof mark.id === "number" || typeof about.id === "number") return mark.id === about.id;
  return !!mark.slug && mark.slug === about.slug;
}
