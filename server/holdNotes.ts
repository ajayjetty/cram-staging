/**
 * WHAT A HELD STEP WOULD DO, READ FROM THE RECORDS (New feature 20).
 *
 * A band 3 call is held before it runs, and the owner is shown its arguments: "campaignId: 7"
 * says nothing about who a send reaches. A tool may register a note here that reads the
 * records and says it plainly ("goes now to 42 of your own customers who take your email").
 * The chat adds it to what it shows at the hold and to the item waiting on Today. The note
 * only reads; it never runs the step, and a note that fails is left out, never guessed.
 *
 * Shared code: it names no trade.
 */
export type HoldNote = (businessId: number, args: Record<string, unknown>, said?: string) => Promise<string>;

const notes = new Map<string, HoldNote>();
const wholeNotes = new Set<string>();

/**
 * A tool that leaves the building says, before the yes, what it would do. `whole`: the note
 * is everything the owner is shown (an email's recipient, subject and every word of it); the
 * arguments are not listed beside it, each cut short.
 */
export function registerHoldNote(tool: string, note: HoldNote, opts: { whole?: boolean } = {}): void {
  notes.set(tool, note);
  if (opts.whole) wholeNotes.add(tool); else wholeNotes.delete(tool);
}

/** True when this tool's note stands in place of its arguments. */
export const holdNoteIsWhole = (tool: string): boolean => wholeNotes.has(tool);

/** The note for this held call, or "" when the tool has none or it could not be read. `said`: the owner's sentence at the hold. */
export async function holdNoteFor(tool: string, businessId: number, args: Record<string, unknown>, said?: string): Promise<string> {
  const note = notes.get(tool);
  if (!note) return "";
  try {
    return String((await note(businessId, args, said)) ?? "").trim();
  } catch (e) {
    console.warn(`[hold note] ${tool} biz=${businessId}: ${(e as Error)?.message ?? e}`);
    return "";
  }
}

/**
 * WHAT A HELD STEP ACTS ON, FIXED AT THE HOLD (the review of 09-30). "Track P1 and P3" names
 * two rows of a list on screen. Saved as bare numbers, the step ran later on whatever list was
 * on screen then: none after a restart or a day (so the yes saved nothing), another list
 * after a second search (so it saved other businesses). A tool may register what its
 * arguments point at, and the step is saved with it: the yes runs on exactly what he was shown.
 */
export type HoldArgs = (businessId: number, args: Record<string, unknown>, said?: string) => Record<string, unknown> | Promise<Record<string, unknown>>;

const fixers = new Map<string, HoldArgs>();

export function registerHoldArgs(tool: string, fix: HoldArgs): void {
  fixers.set(tool, fix);
}

/**
 * A HELD STEP THAT COULD ONLY BE REFUSED IS NOT HELD (Bug 382, the test lane's app round t7b, 10-04):
 * "Ask my clients for a Google review." on a brokerage with nobody who may be asked was held for his
 * yes, and the yes could only have answered "nobody to ask". A tool may register a check, read from the
 * records, that says why it cannot run at all; then nothing is held and that is said. A check that
 * cannot read holds as before (the run says what it finds).
 */
export type HoldRefusal = (businessId: number, args: Record<string, unknown>, said?: string) => Promise<string | null>;
/** Each tool's checks by their key, in the order registered; the same key registered again replaces its check. */
const refusals = new Map<string, Map<string, HoldRefusal>>();
export function registerHoldRefusal(tool: string, check: HoldRefusal, key = ""): void {
  const mine = refusals.get(tool) ?? new Map<string, HoldRefusal>();
  mine.set(key, check);
  refusals.set(tool, mine);
}
/** What he and the hold record are told when a check could not run (the desk's ruling 10-30 on rule 8: held, never quietly). */
export const HOLD_CHECK_FAILED = "The send check failed, so this is held for your yes.";
/** Where a check's failure is kept on the turn's trace: the chat sets it (chatRouter.ts), so this file imports no chat. */
let traceFailed: ((tool: string, why: string) => void) | null = null;
export function onHoldCheckFailed(note: (tool: string, why: string) => void): void { traceFailed = note; }
/**
 * Why this held call cannot run at all (`refused`), or null to hold it. The first check that refuses is the reason. A check that throws
 * still holds (nothing goes out), and is NOT QUIET (real-run-1031 item 5, the desk's ruling 10-30): `failed` is set, its error kept on the
 * trace, and the caller says HOLD_CHECK_FAILED with the hold and on its record.
 */
export async function holdRefusalFor(tool: string, businessId: number, args: Record<string, unknown>, said?: string): Promise<{ refused: string | null; failed: boolean }> {
  let failed = false;
  for (const check of Array.from(refusals.get(tool)?.values() ?? [])) {
    try {
      const why = await check(businessId, args, said);
      if (why && why.trim()) return { refused: why.trim(), failed };
    } catch (e) {
      const why = (e as Error)?.message ?? String(e);
      console.warn(`[hold refusal] ${tool} biz=${businessId}: ${why}`);
      traceFailed?.(tool, why);
      failed = true;
    }
  }
  return { refused: null, failed };
}

/**
 * WHAT FOLLOWS ONCE A HELD CALL IS SAVED (Flow 5 bridge, 10-06: one ask left two held emails, one
 * with no address and one with it). A tool may register what its saved hold settles in the records,
 * such as an earlier hold of its own that this one replaces. Returns a line for Claude, or "".
 */
export type HoldSaved = (businessId: number, args: Record<string, unknown>, savedId: number) => Promise<string | null>;
const afterSave = new Map<string, HoldSaved>();
export function registerHoldSaved(tool: string, fn: HoldSaved): void {
  afterSave.set(tool, fn);
}
export async function holdSavedFor(tool: string, businessId: number, args: Record<string, unknown>, savedId: number): Promise<string> {
  const fn = afterSave.get(tool);
  if (!fn) return "";
  try {
    return String((await fn(businessId, args, savedId)) ?? "").trim();
  } catch (e) {
    console.warn(`[hold saved] ${tool} biz=${businessId}: ${(e as Error)?.message ?? e}`);
    return "";
  }
}

/** The arguments to save for this held call: the tool's own, with what they point at. */
export async function holdArgsFor(tool: string, businessId: number, args: Record<string, unknown>, said?: string): Promise<Record<string, unknown>> {
  const fix = fixers.get(tool);
  if (!fix) return args;
  try {
    return (await fix(businessId, args, said)) ?? args;
  } catch (e) {
    console.warn(`[hold args] ${tool} biz=${businessId}: ${(e as Error)?.message ?? e}`);
    return args;
  }
}

/**
 * THIS CALL IS HELD NOW, AND WHY (the owner, 10-10, on his own test: "fix it ... no guessing"). A band 3 call is
 * held by its tool's name. Some calls of a tool that is not band 3 must wait for his yes too, and only the
 * records say which: a write on a deal after a turn that worked on more than one deal went on Claude's word alone
 * that his message named that deal. A tool may register a check here; the chat asks it before the call runs,
 * and a call it holds goes down the very same path as a band 3 hold: the exact call is saved, he is asked,
 * his yes by its number runs exactly that call, his no sets it aside.
 *
 * `why` is for Claude, in place of the band's reason. `asks` is the question, in the app's own words from the
 * records, shown to him on the waiting item and under the reply. Null: not held, the call runs.
 * A check that cannot be made is thrown to the chat, which runs nothing and says so.
 */
export type HoldWhen = (businessId: number, args: Record<string, unknown>, said?: string) => Promise<{ why: string; asks: string } | null>;
const holdWhens = new Map<string, HoldWhen>();
export function registerHoldWhen(tool: string, check: HoldWhen): void { holdWhens.set(tool, check); }
/** True for a tool with such a check: a call of it may be waiting for his yes though its tool is not band 3. */
export const hasHoldWhen = (tool: string): boolean => holdWhens.has(tool);
export async function holdWhenFor(tool: string, businessId: number, args: Record<string, unknown>, said?: string): Promise<{ why: string; asks: string } | null> {
  const check = holdWhens.get(tool);
  return check ? check(businessId, args, said) : null;
}

