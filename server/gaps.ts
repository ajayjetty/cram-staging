/**
 * A GAP, and the order gaps are read in.
 *
 * WHY THIS EXISTS
 *
 * Every tool in this product reaches into ONE record. Nothing looked ACROSS the book, and
 * three separate failures on 2026-09-20 had that single cause: "give me a status" came
 * back as a bare list, "what's waiting on me right now?" came back as the same list, and
 * a question about which records were missing a document ran the document tool three
 * times and handed back one file. The model was not being stupid. The tool that answers
 * those questions did not exist, so it reached for the nearest shape.
 *
 * WHAT A GAP IS, AND IS NOT
 *
 * Not a total. "You have 4 records" is worth nothing: the owner knows how many they have.
 * A gap is the ABSENCE of something the record should have by now, said with the number
 * it applies to and carrying the move that closes it. A gap with no next move is a nag.
 *
 * TWO RULES THIS FILE ENFORCES
 *
 *   Every figure is COUNTED from rows. Nothing here composes a number, and nothing that
 *   reaches this file may. A gap arrives with `count` already equal to `names.length`
 *   where the records are nameable, and `assertCounted` fails the build of a reply rather
 *   than letting a figure nobody calculated reach the owner.
 *
 *   The ORDER is computed, never explained by a model. Same inputs, same ranking, every
 *   time. The model explains and acts; it does not get to decide what is urgent, because
 *   "what is urgent" is the one judgement the owner is paying us to be consistent about.
 *
 * SHARED CODE. This file is horizontal: it belongs to every business in every trade, and
 * it may not know what any trade calls anything. The SENTENCES come from the gap finders
 *, the horizontal ones beside this file, the trade's own from its module, so a trade's
 * vocabulary never has to appear here. See server/verticals/isolation.test.ts.
 */

/**
 * The three classes, in the order they are read. This ordering IS the product decision.
 *
 *   blocked, the work has stopped and it is stopped ON THE OWNER. Something is drafted,
 *             recorded or asked and cannot move until they act. Nothing outranks it:
 *             every hour it sits is an hour nobody else can spend.
 *   overdue, a date the owner themselves set has passed. Late, but not blocking anyone.
 *   aging  , nothing is late; something has simply gone quiet long enough to be worth
 *             saying out loud. The weakest signal and always last, because promoting it
 *             above real blockage is how a list becomes a nag nobody reads.
 */
export const GAP_PRIORITIES = ["blocked", "overdue", "aging"] as const;
export type GapPriority = (typeof GAP_PRIORITIES)[number];

/** Lower sorts first. Written as data so the ordering can be read in one line. */
const PRIORITY_RANK: Record<GapPriority, number> = { blocked: 0, overdue: 1, aging: 2 };

export type Gap = {
  /**
   * Stable identity. Used to break ties in the ordering and to pin a gap in a test, so it
   * must not carry a figure or a record name: those change and the key must not.
   */
  key: string;
  priority: GapPriority;
  /** COUNTED from rows. The one number in `said`, and the reason `said` may carry one. */
  count: number;
  /**
   * The sentence the owner reads, in the vocabulary of whoever found the gap.
   *
   * It states the absence and the count together, because that is the only form worth
   * opening the app for. The finder writes it; this file never composes one, which is
   * how a trade's words stay inside its module.
   */
  said: string;
  /**
   * The records behind the count, named.
   *
   * This is what makes the negative question answerable: "which ones do NOT have it" is
   * a list of names, and a bare count answers it with something the owner cannot act on.
   * Empty only where the records genuinely have no names to give.
   */
  names: string[];
  /**
   * EACH RECORD OF THIS GAP IS A THING OF ITS OWN THAT NEEDS HIM, AND EACH IS NAMED IN IT (the things held for his
   * yes: six of them are six yeses, said one by one). The headline counts them, not the one gap, so it never
   * reads "one thing needs you" over a list of six (the desk, 10-10, from the test lane's run). Only a gap that
   * names every one of its records sets this: the headline must not promise more than the list below it holds.
   */
  each?: boolean;
  /**
   * The move that closes it.
   *
   * `tool` is the capability to run when one exists, so the gap is a button rather than a
   * complaint. Null where the close is the owner's own doing and no tool can do it for
   * them, `say` still has to name the move, or the gap does not earn its place.
   */
  next: {
    tool: string | null; say: string;
    /**
     * The same move as a button (Improvement 46): the sentence a press sends, as the owner
     * would say it, and the button's own few words. Given only where one tap can honestly
     * start the move; a move that needs him to say something first has none.
     */
    press?: string; label?: string;
    /** The tool the button's sentence runs, when it is not `tool` (a button that reads the list a write would close). */
    pressTool?: string;
    /** Which document a fill_document button makes (step 5, the owner's order 10-21), typed. */
    document?: string;
  };
};

/**
 * A gap whose count does not match the rows behind it is a composed number.
 *
 * Thrown rather than dropped: a figure nobody calculated reaching the owner is the
 * failure this whole file exists to prevent, and swallowing it would hide exactly the
 * bug worth finding. Finders that cannot name their records pass `names: []` and are
 * exempt, because an empty list is an honest "these have no names", not a mismatch.
 */
export function assertCounted(gap: Gap): Gap {
  if (gap.names.length && gap.names.length !== gap.count) {
    throw new Error(
      `gap "${gap.key}" says ${gap.count} but carries ${gap.names.length} record(s). `
      + `Every figure has to be counted from the rows it describes.`,
    );
  }
  if (!Number.isInteger(gap.count) || gap.count < 0) {
    throw new Error(`gap "${gap.key}" has a count that was not counted: ${gap.count}`);
  }
  return gap;
}

/**
 * THE DETERMINISTIC PRIORITY ORDER. Plain code, no model, same answer every time.
 *
 * Three keys, applied in order:
 *
 *   1. the class, blocked, then overdue, then aging. See GAP_PRIORITIES above for why
 *      that is the right order and not a matter of taste.
 *   2. the count, largest first. Within one class, the gap covering more records is the
 *      one worth an hour. Three records missing a document beats one, every time.
 *   3. the key, alphabetically. Not meaningful, and that is the point: it exists only so
 *      that two gaps with the same class and the same count can never swap places
 *      between two runs with identical inputs.
 *
 * Non-mutating: the caller's array is left alone, because a finder's own list being
 * silently reordered under it is the kind of surprise that costs an afternoon.
 */
export function orderGaps(gaps: Gap[]): Gap[] {
  return [...gaps].sort((a, b) =>
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    || b.count - a.count
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * "3 things need you", "one thing needs you".
 *
 * Counts GAPS, never the records inside them: five tasks in one gap is one thing to look
 * at, and a headline that said five would promise a longer list than the one below it.
 */
function headline(n: number): string {
  // It opens his answer, so it opens with a capital (the test lane's night run on stable-38, 10-12).
  return n === 1 ? "One thing needs you" : `${n} things need you`;
}

/** Whole days between two instants, floored. Never negative, because a future date is not late. */
export function daysBetween(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / 86_400_000));
}
