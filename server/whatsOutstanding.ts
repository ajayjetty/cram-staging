/**
 * THE CROSS-BOOK READER. One question, asked of every record the business has.
 *
 * "Give me a status." "What's waiting on me right now?" "Which ones do NOT have a
 * document yet?" All three are the same question, and on 2026-09-20 all three failed the
 * same way: every tool in this product reaches into ONE record, so the model reached for
 * the nearest single-record shape and the owner got a list they already had.
 *
 * WHAT THIS IS NOT. Not a dashboard, and not a total. "You have four records" is worth
 * nothing to somebody who owns them. What is worth opening the app for is the ABSENCE:
 * three records with agreed figures and no document, two that have not moved in three
 * weeks, nothing asked of anybody in five. Each one with the thing that closes it.
 *
 * THE TWO HALVES, AND WHY THEY ARE SEPARATE
 *
 *   HORIZONTAL (gapsHorizontal.ts), campaigns, review velocity, tasks due, open
 *   enquiries. Every business in every trade, always.
 *
 *   VERTICAL (the module's own `gaps`), whatever that trade's book is. Reached through
 *   verticalModule.moduleGapsFor, which is a registration point, so this file names no
 *   trade and speaks no trade's language. That is not tidiness: the moment shared code
 *   knows what one trade's document is called, every other trade becomes a special case.
 *
 * THE ORDER IS COMPUTED, NOT EXPLAINED. orderGaps (gaps.ts) sorts by blocked, then
 * overdue, then aging, then size, then key. Same inputs, same ranking, every time. The
 * model explains and acts; it does not decide what is urgent.
 *
 * EVERY FIGURE COMES FROM A ROW. Both finders count rows they read and nothing else, and
 * assertCounted throws rather than let a gap whose number does not match its records
 * reach the owner. The model never sees a number it could have composed, because it sees
 * finished sentences.
 */
import type { Gap } from "./gaps";
import { HORIZONTAL_CHECKED, horizontalGaps, readHorizontalSignals } from "./gapsHorizontal";
import { moduleGapsFor, reviewAudienceFor } from "./verticalModule";

export type OutstandingRead = {
  gaps: Gap[];
  /** What was actually read, in plain words. Only ever said when there is nothing to report. */
  checked: string[];
  /** True when the database could not be reached at all, which is not the same as "nothing". */
  unread: boolean;
  /** What the trade's half could not read this time, in plain words: its gaps are missing, not absent. */
  tradeUnread?: string[];
};

/**
 * Read both halves of the book.
 *
 * `nowMs` is a parameter, not a call to the clock inside the finders, so one reading of
 * "today" runs through every gap. Two finders reading the clock a few milliseconds apart
 * can put the same record on two different sides of a day boundary, and a list that
 * disagrees with itself is worse than one that is slightly stale.
 *
 * ⚠️ The two halves run ONE AFTER THE OTHER, not together. Between them they make eleven
 * reads, the session pooler caps at 15 clients and the server already holds five, so the
 * first real probe of this feature answered all three questions with "I could not read
 * your records". Honest, and honestly useless.
 */
export async function readOutstanding(businessId: number, nowMs = Date.now()): Promise<OutstandingRead> {
  const signals = await readHorizontalSignals(businessId, nowMs).catch((e: unknown) => {
    // Named, not swallowed. A read that quietly returns nothing is indistinguishable
    // from a book with nothing in it, and that is the failure this whole file is for.
    console.warn(`[gaps] horizontal read failed for business ${businessId}: ${e instanceof Error ? e.message : "unknown"}`);
    return null;
  });
  const trade = await moduleGapsFor(businessId, nowMs);
  // Who may be asked for a review is the trade's to say (Bug 229): counted here, from the trade's own rule.
  // The trade's rule could not be read: nobody is counted, so no gap is invented from the whole contact book.
  const audience = signals ? await reviewAudienceFor(businessId).catch(() => "unread" as const) : null;
  if (signals && audience === "unread") signals.reviewable = 0;
  else if (signals && audience && audience !== "unread") { const ids = audience.ids; signals.reviewable = (signals.contactIds ?? []).filter((id) => ids.has(id)).length; }

  const gaps = [...(signals ? horizontalGaps(signals, nowMs) : []), ...trade.gaps];
  return {
    gaps,
    checked: [...(signals ? HORIZONTAL_CHECKED : []), ...trade.checked],
    unread: signals === null,
    ...(trade.unread ? { tradeUnread: trade.unread } : {}),
  };
}
