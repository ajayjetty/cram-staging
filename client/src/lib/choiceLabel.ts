/**
 * What the transcript shows for a click, in one line.
 *
 * WHY THIS IS ITS OWN FILE
 *
 * The chip echoes the message that was actually sent, and the messages our own cards send
 * are paragraphs. The goal runner's are the worst of them, `movePrompt` produces:
 *
 *   Continue "ask my past customers for Google reviews". Move 3: Share testimonials and
 *   past events.
 *   Do whatever part of this you can do for me right now, then tell me what's left for me.
 *
 * Truncating that at 64 characters gave a transcript with three consecutive lines reading
 * `you chose "Continue "ask my past customers for Google reviews". Move 3:…"`, our own
 * instructions, attributed to the owner, cut off before the only informative word in them.
 * The owner could not see what they had supposedly chosen, because they had not chosen it:
 * the runner had.
 *
 * So recognise the shapes we ourselves generate and show the part that means something.
 * Anything the owner genuinely typed or clicked is short already and passes through.
 */

/**
 * `Continue "<goal>". Move <n>: <step title>.`, what the runner and the goal card's
 * Continue button send. The step title is the whole of the useful content.
 */
// ⚠️ The title runs to the END OF THE LINE, not to the first full stop.
//
// This was `([^.\n]+)` and a step called "Put your 4.9★ rating on every listing" rendered
// as "Step 3: Put your 4", the decimal point ended the match. Titles carry ratings,
// prices and times, so a full stop is a terrible terminator. movePrompt puts the title on
// its own line, so the newline is the real boundary; the trailing period comes off after.
const MOVE_PROMPT_RE = /^continue\s+"[^"]*"\.\s*move\s+(\d+)\s*:\s*([^\n]+)/i;

/**
 * Did the CREW fire this, rather than the owner choosing it?
 *
 * The transcript prefixes these lines with "you chose …". For a step the goal runner fired
 * on its own that is simply untrue, and it is the kind of small untruth that makes an owner
 * distrust the rest of the screen: they are being told they clicked something they never
 * saw. The runner's turns carry our own `movePrompt` shape, so they are recognisable.
 */
export function isCrewStep(text: string): boolean {
  return MOVE_PROMPT_RE.test((text ?? "").trim()); // parse-only: our own movePrompt shape, written by the goal runner
}

export function choiceLabel(text: string): string {
  // ⚠️ Match BEFORE flattening. Collapsing whitespace first turns the newline after the
  // title into a space, and then "to the end of the line" means "to the end of the whole
  // prompt", which put the boilerplate tail back into the label the regex exists to
  // remove. Only the captured title gets flattened.
  const raw = (text ?? "").trim();
  if (!raw) return "";

  const move = MOVE_PROMPT_RE.exec(raw);
  if (move) {
    const n = move[1];
    const title = move[2].replace(/\s+/g, " ").trim().replace(/[.,;:]+$/, ""); // parse-only: whitespace tidy
    return title ? `Step ${n}: ${title}` : `Step ${n}`;
  }

  return raw.replace(/\s+/g, " ").trim(); // parse-only: whitespace tidy; shown whole, never cut
}
