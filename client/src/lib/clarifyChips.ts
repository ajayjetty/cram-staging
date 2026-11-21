/**
 * Which quick-answer chips to show alongside the details picker.
 *
 * WHY THIS IS ITS OWN FILE
 *
 * When the crew needs a date, a time and a price, it renders a DetailsPicker, a date
 * field, start/end times, and a Free | Paid toggle. The clarification ALSO carries plain
 * text options, and one of them is "It's free".
 *
 * So the owner saw two controls for the same fact, six inches apart: a Free/Paid toggle and
 * a separate "It's free" button. Worse, they do not agree. The toggle is one field of a
 * form you submit with "Use these details"; the chip sends an answer on its own and ends
 * the question, so pressing it after filling in the date threw the date away. Their words:
 * "why does it have a second free button which overrides everythin?? very buggy and tacky."
 *
 * The Dashboard's own clarification bar already filtered this chip out. InlineAsk, the
 * copy rendered INSIDE the reply, which is the one on screen during a goal run, did not.
 * One rule, implemented twice, fixed once. So it lives here now and both call it.
 */

/**
 * Filter the chips for a clarification.
 *
 * Every chip the ask carries is shown. The "It's free" chip beside the picker's Free | Paid toggle used to
 * be dropped by matching its words ("free", "it's free"); that was code reading words to decide two
 * controls meant the same fact (rule 14, 10-16). No server ask sends a details picker today, so nothing
 * on screen changes; an ask that sends one leaves the price out of its chips.
 */
export function chipsForAsk(options: string[] | undefined, _hasPicker: boolean): string[] {
  return options ?? [];
}
