/**
 * THE NEXT BEST ACTION, ALWAYS IN VIEW (Improvement 46; the plan is
 * Next Phase - Planning Phase/PLAN-improvement-46-next-best-action.md).
 *
 * The owner, 09-30: "make sure the user always sees the next best action ... users really
 * should be just clicking on those most of the time." Under every reply, one to three buttons
 * that are the next steps for THIS owner now.
 *
 * CLAUDE PROPOSES, CODE SUPPLIES FACTS AND VERIFIES. Claude writes the steps in its end-of-answer
 * note (the same call that writes the answer; no second model). Code hands it facts it cannot
 * see: the gaps in the records, what this owner usually does next, what he has never used, and
 * what happened to earlier suggestions. Under a reply, code checks only a step's shape (the tool
 * is one the account has) and shows the rest as Claude wrote them.
 * What was shown and what was clicked is counted, and the counts go back to Claude.
 *
 * No pattern here chooses a suggestion. Shared code: it names no trade.
 */
import { outsideScope } from "./tenant";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { activityLogs, chatTraces } from "../drizzle/schema";
import { getDb, insertActivityLog } from "./db";
import type { ListCard } from "../shared/cards";
import { actionOfTool } from "../shared/looks";
import type { Gap } from "./gaps";
import { BANDS, bandOf } from "../shared/bands";
import { backgroundWriteFailed, optionalRead } from "./notRead";
import { SEND_NOTHING, STEP_ACTIONS, actionNamesPerson, recordName, sendWordsOf, showWords, stepWords } from "./stepActions";

/** `on`: the record a step is about, a typed field beside the button and never in its words. */
export type NextStep = {
  label: string; say: string; why: string; tool: string; on?: { type: string; id: number };
  /** The typed action of the fixed list (stepActions.ts) Claude named: the button and its sentence are built from it and the record's
   *  name by code (the owner 10-25). A step of Claude's with none is not shown; a step code made (its records, gaps, tools) needs none. */
  action?: string;
  /** Which document a fill_document step makes (step 5, the owner's order 10-21): typed beside its tool, never read from its words. */
  document?: string;
  /**
   * Claude's own word that this is the same tool on the NEXT item of a list it is working through
   * (Improvement 102): on a checklist the next step IS the tool just used, with the next item.
   */
  again?: boolean;
  /**
   * THE REASON LINE WAS WRITTEN BY CODE (L143, the owner 10-24): from the stored record the step is about (stepReason.ts), or by a
   * code-made step's own rule. A reason without it is never shown: Claude's words never make the line under a button.
   */
  whyByCode?: boolean;
};

/**
 * "YOU ASK THIS OFTEN" IS OFF (the owner 10-25: "turn it off until we save records-read per turn (after launch)"): his own past
 * sentences carry no typed record, so one about a deal since won was still offered. True brings them back on Today and the start
 * screen (web and phone read this one list), once each turn keeps the records it read.
 */
export const ASKED_OFTEN_SHOWN = false;

const SHOWN = "next_shown";
const CLICKED = "next_clicked";
const FAILED = "next_failed";
const FAILED_FOR_MS = 14 * 86_400_000;

/** One step, as the same step wherever it is proposed: its tool and its sentence. */
export const stepKey = (s: Pick<NextStep, "tool" | "say">): string => `${s.tool}|${s.say.trim().toLowerCase()}`;
export const onKey = (on: { type: string; id: number }): string => `${on.type}:${on.id}`;

// ── What Claude wrote, read and checked ──────────────────────────────────────────

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""); // parse-only: whitespace and line breaks

/** The note's `next`, read leniently: anything that is not a step is left out. */
export function readNext(v: unknown, opts: { stored?: boolean } = {}): NextStep[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => {
      const on = x.on as { type?: unknown; id?: unknown } | null | undefined;
      const id = Number(on?.id);
      const action = text(x.action).toLowerCase();
      return {
        // Claude's note gives no reason line (L143): a step's why is only one code wrote and kept (stored, marked whyByCode).
        // Claude's note gives no button words either (the owner 10-25): its action, typed; code builds the words (withRecordReasons). A
        // stored step keeps the words code built, only with its action; one kept before 10-25 has none and is not shown again.
        label: opts.stored && action ? text(x.label) : "", say: opts.stored && action ? text(x.say) : "", why: opts.stored && x.whyByCode === true ? text(x.why) : "",
        tool: STEP_ACTIONS[action]?.tool ?? text(x.tool),
        ...(action ? { action } : {}),
        ...(opts.stored && x.whyByCode === true && text(x.why) ? { whyByCode: true } : {}),
        ...(on && typeof on === "object" && text(on.type) && Number.isInteger(id) && id > 0 ? { on: { type: text(on.type).toLowerCase(), id } } : {}),
        ...(x.again === true ? { again: true } : {}),
        ...(text(x.document) ? { document: text(x.document) } : {}),
      };
    });
}

export type Checked = { kept: NextStep[]; dropped: Array<{ step: NextStep; why: string }> };

/**
 * Each step Claude proposed, as Claude wrote it (the owner's rule, 10-05: code checks only a
 * step's shape). Left out only when it has no button or no sentence, or its tool is not one this
 * account has; every one kept, in Claude's order. What is left out is on the trace, with why.
 */
export function checkSteps(raw: NextStep[], facts: { available: Iterable<string>; /** The records this turn's own tool calls named, as "type:id" (recordsTouched). */ touched?: ReadonlySet<string> }): Checked {
  const available = new Set(facts.available);
  const out: Checked = { kept: [], dropped: [] };
  const drop = (step: NextStep, why: string) => { out.dropped.push({ step, why }); };
  // A STEP BELONGS TO THE RECORDS OF ITS TURN (the realtor's own chat, 10-09: he keeps everything in one chat, and
  // under replies about a new buyer the buttons offered another purchase's title report and another client's
  // ranking; the owner, 10-10: what is offered next is about the last turn). Claude names the record a step is
  // about in a typed field (`on`). ON A TURN THAT WORKED ON A RECORD: a step about a record the turn did not work
  // on is not shown, and neither is a step that names no record (the desk's decision, 10-10, his to reverse: our
  // code cannot say whose such a step is without reading its words, so it is not shown). ON A TURN THAT WORKED ON
  // NOTHING (a question about the whole book): steps show as before. By ids; no word of his is read.
  const worked = (facts.touched?.size ?? 0) > 0;
  for (const step of raw) {
    const act = step.action ? STEP_ACTIONS[step.action] : undefined;
    if (!act) drop(step, `${step.action ? `"${step.action}" is` : "no action named, or one"} not an action of the list`);
    else if (act.record && !step.on) drop(step, NO_RECORD);
    else if (act.tool && !available.has(act.tool)) drop(step, `${act.tool} is not a tool this account has`);
    else if (worked && step.on && !facts.touched!.has(onKey(step.on))) drop(step, `about ${step.on.type} ${step.on.id}, which this turn did not work on`);
    else out.kept.push(step);
  }
  return out;
}

/**
 * The records a turn's own tool calls named: each call's dealId, contactId, propertyId and tenancyId, as "type:id".
 * Read from the typed arguments Claude passed; nothing is read from a tool's words or his. Pure.
 */
export function recordsTouched(steps: Array<{ args?: Record<string, unknown> | null }>): Set<string> {
  const out = new Set<string>();
  const ARGS: Record<string, string> = { dealId: "deal", contactId: "contact", propertyId: "property", tenancyId: "tenancy", searchId: "search" };
  for (const s of steps) for (const [arg, type] of Object.entries(ARGS)) {
    const n = Number(String(s.args?.[arg] ?? "").replace(/^#/, "").trim()); // parse-only: our own #id
    if (Number.isInteger(n) && n > 0) out.add(`${type}:${n}`);
  }
  return out;
}

/** Why a step that names no record is not shown on a turn that worked on one; counted on the trace by this. */
export const NO_RECORD = "names no record, on a turn that worked on one";

/** For the trace, by turn: how many steps were not shown, and for which of the two reasons. Pure. */
export function hiddenCount(dropped: Checked["dropped"]): { noRecord: number; otherRecord: number } {
  return { noRecord: dropped.filter((d) => d.why === NO_RECORD).length, otherRecord: dropped.filter((d) => d.why.endsWith("which this turn did not work on")).length };
}

/**
 * EACH STEP'S REASON FROM THE RECORD IT IS ABOUT (L143): Claude's step names its record (`on`); the line is that record as stored and the
 * messages held for it (stepReason.ts). A step about no record has no line. A read that fails gives no line, never Claude's words.
 */
export async function withRecordReasons(businessId: number, steps: NextStep[]): Promise<NextStep[]> {
  const { stepReason, reasonsOnce, forAction } = await import("./stepReason");
  // THE BUTTON TOO (the owner 10-25): built from the step's typed action and its record's name as stored now; a step with no action of
  // the list, or whose record is not on file, is not shown (a step kept before 10-25 has no action).
  const built = await Promise.all(steps.map(async (s): Promise<{ step: NextStep; parts: import("./stepReason").ReasonParts | null } | null> => {
    if (!s.action) return null;
    const name = s.on ? await recordName(businessId, s.on, { person: actionNamesPerson(s.action) }).catch((e) => { optionalRead(`the name of the record a next step is about (${s.on!.type} #${s.on!.id})`, e); return null; }) : null;
    const words0 = stepWords(s.action, name);
    if (!words0) return null;
    // A send is said as emailing its person (L154).
    const sendW = s.action === "send" && s.on ? await sendWordsOf(businessId, s.on).catch((e) => optionalRead("sendWordsOf (an empty answer is used in its place)", e) ?? null) : null;
    // Nothing waiting to go on that deal or document: no send step (B7).
    if (s.action === "send" && s.on && (s.on.type === "deal" || s.on.type === "document") && (sendW === SEND_NOTHING || sendW === null)) return null;
    const showW = s.action === "show" && s.on && name ? showWords(s.on.type, name) : null;
    const words = sendW ? { ...words0, ...sendW } : showW ? { ...words0, ...showW } : words0;
    const step: NextStep = { ...s, label: words.label, say: words.say, tool: words.tool, ...(words.document ? { document: words.document } : {}) };
    if (!s.on) return { step: { ...step, why: s.whyByCode ? s.why : "" }, parts: null };
    const parts = await stepReason(businessId, s.on).catch((e) => { optionalRead(`the record a next step is about (${s.on!.type} #${s.on!.id})`, e); return null; });
    return { step, parts };
  }));
  // Each held message said on the first row that names it only (R1 P1 7), in the rows' order.
  const kept = built.filter((b): b is NonNullable<typeof b> => !!b);
  const lines = reasonsOnce(kept.map((b) => (b.step.on ? forAction(b.parts, b.step.action) : null)));
  return kept.map((b, i) => (!b.step.on ? b.step : lines[i] ? { ...b.step, why: lines[i], whyByCode: true } : { ...b.step, why: "" }));
}

/** The card under the reply: a row a step (the button's words, and why), a button a step. Both clients draw it. */
export function nextCard(steps: NextStep[]): ListCard {
  return {
    kind: "list",
    title: "Next",
    // The line under each button only when code wrote it (L143); shared/answerCards.ts shows a Next row's meta only with fromRecords.
    rows: steps.map((s) => ({ name: s.label, ...(s.why && s.whyByCode ? { meta: s.why, fromRecords: true } : {}) })),
    // What each button does, by the tool it runs (shared/looks.ts): its colour on both screens.
    actions: steps.map((s) => { const look = actionOfTool(s.tool); return { label: s.label, prompt: s.say, ...(look ? { look } : {}), ...(s.on ? { on: s.on } : {}), ...(s.action ? { action: s.action } : {}) }; }),
    // One tap on a row sends its sentence (Bug 224): the web opened a panel instead, and the
    // real button was a bubble under "Ask about this".
    oneTap: true,
    // The panel's YOU CAN DO NEXT is this card's steps (server/workspace.ts), found by this mark, never by its title.
    next: true,
  };
}

// ── Shown, clicked, ignored ──────────────────────────────────────────────────────

type Shown = { at: number; steps: NextStep[] };
/**
 * THE STEPS OF THE LAST REPLIES, NEWEST FIRST (the desk, 10-10, from the test lane's run: a button under an OLDER
 * reply was not found, so its record was not carried and its write was turned back). His screen still shows the
 * buttons of earlier replies, and a button pressed is found with the record it was offered for whichever reply
 * it sits under. THE BOUND, the desk's: the last 30 replies that are under a day old, in memory only; after a
 * restart they are read back from the activity log, where every reply's steps were already written, in one read.
 * A button past the bound runs as typed, as the newest reply's does after a day.
 */
const KEPT_REPLIES = 30;
const shownKept = new Map<number, Shown[]>();
const DAY_MS = 86_400_000;

/** The kept replies' steps as the log has them: the last 30 under a day old. Null with no database or when the read failed (said in the log). */
async function readKept(businessId: number, now: number): Promise<Shown[] | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db.select({ details: activityLogs.details, at: activityLogs.createdAt }).from(activityLogs)
      .where(and(eq(activityLogs.businessId, businessId), eq(activityLogs.action, SHOWN), gte(activityLogs.createdAt, new Date(now - DAY_MS))))
      .orderBy(desc(activityLogs.createdAt)).limit(KEPT_REPLIES);
    return rows.map((r) => ({ at: new Date(r.at).getTime(), steps: readNext(JSON.parse(r.details ?? "[]"), { stored: true }) })); // rule4-ok: the app's own log of steps it showed; none written reads as none
  } catch (err) {
    console.warn(`[NextSteps] biz=${businessId} the steps shown under earlier replies could not be read: ${String((err as Error)?.message ?? err).slice(0, 120)}`);
    return null;
  }
}

/** The replies whose steps are kept, newest first, each under a day old. */
async function repliesShown(businessId: number, now = Date.now()): Promise<Shown[]> {
  let kept = shownKept.get(businessId);
  if (!kept) {
    // Kept once read, an account with none included: a read that could not be made is asked again next time.
    const read = await readKept(businessId, now);
    if (read) shownKept.set(businessId, read);
    kept = read ?? [];
  }
  return kept.filter((r) => now - r.at < DAY_MS);
}

/** A reply carried these steps: kept for the messages after it, and written to the activity log. */
export async function recordShown(businessId: number, steps: NextStep[], now = Date.now()): Promise<void> {
  if (!steps.length) return;
  // The earlier replies' steps first (read back once after a restart), so this reply's go on top of them.
  const before = shownKept.get(businessId) ?? (await readKept(businessId, now)) ?? [];
  shownKept.set(businessId, [{ at: now, steps }, ...(shownKept.get(businessId) ?? before)].slice(0, KEPT_REPLIES));
  stale(businessId);
  await insertActivityLog({
    businessId, actorType: "ai", actorId: 0, action: SHOWN,
    details: JSON.stringify(steps.map((s) => ({ tool: s.tool, label: s.label, say: s.say, why: s.why, ...(s.whyByCode ? { whyByCode: true } : {}), ...(s.on ? { on: s.on } : {}), ...(s.action ? { action: s.action } : {}) }))),
  } as never).catch((e) => backgroundWriteFailed("next steps shown log", e));
}

/** The steps under the owner's last reply, while they are less than a day old. After a restart, from the log. */
export async function stepsShown(businessId: number, now = Date.now()): Promise<NextStep[]> {
  return (await repliesShown(businessId, now))[0]?.steps ?? [];
}

/**
 * Was this message a press of one of the buttons under the last reply? It is when it is, word
 * for word, a sentence we showed. Read on the server, so the web and the phone both count
 * without sending anything new. A press is written to the activity log.
 */
export async function noteClick(businessId: number, message: string): Promise<NextStep | null> {
  // Under the reply, at the top of Today or on an empty chat: a press is a press wherever it was.
  const step = await pressedStep(businessId, message);
  if (step) {
    await insertActivityLog({ businessId, actorType: "human", actorId: 0, action: CLICKED, details: JSON.stringify({ tool: step.tool, label: step.label }) } as never).catch((e) => backgroundWriteFailed("next step pressed log", e));
  }
  return step;
}

// ── The facts handed to Claude ───────────────────────────────────────────────────

/**
 * What an owner usually does next, from his own turns in order: for each tool run in at least
 * three turns that another turn followed, the tool he most often ran in that next turn. Pure.
 */
export function usualNext(turns: string[][], atLeast = 3): Array<{ after: string; next: string; times: number; of: number }> {
  const followed = new Map<string, number>();
  const pairs = new Map<string, Map<string, number>>();
  for (let i = 0; i + 1 < turns.length; i++) {
    const now = Array.from(new Set(turns[i])), then = Array.from(new Set(turns[i + 1]));
    if (!now.length || !then.length) continue;
    for (const a of now) {
      followed.set(a, (followed.get(a) ?? 0) + 1);
      for (const b of then) {
        if (b === a) continue;
        const m = pairs.get(a) ?? new Map<string, number>();
        m.set(b, (m.get(b) ?? 0) + 1);
        pairs.set(a, m);
      }
    }
  }
  const out: Array<{ after: string; next: string; times: number; of: number }> = [];
  for (const [after, of] of Array.from(followed)) {
    if (of < atLeast) continue;
    const best = Array.from(pairs.get(after) ?? []).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
    if (best && best[1] >= 2) out.push({ after, next: best[0], times: best[1], of });
  }
  return out.sort((x, y) => y.times - x.times || x.after.localeCompare(y.after)).slice(0, 5);
}

/** How often each tool's step was shown, pressed, and failed after a press. Pure. */
export function shownAndClicked(rows: Array<{ action: string; details: string | null }>): Array<{ tool: string; shown: number; clicked: number; failed: number }> {
  const by = new Map<string, { shown: number; clicked: number; failed: number }>();
  const at = (tool: string) => { const c = by.get(tool) ?? { shown: 0, clicked: 0, failed: 0 }; by.set(tool, c); return c; };
  for (const r of rows) {
    try {
      const d = JSON.parse(r.details ?? "null") as unknown; // rule4-ok: JSON text of our own log; empty parses to null, counted nowhere
      if (r.action === SHOWN && Array.isArray(d)) for (const s of d) { const t = text((s as { tool?: unknown })?.tool); if (t) at(t).shown++; }
      if (r.action === CLICKED && d && typeof d === "object") { const t = text((d as { tool?: unknown }).tool); if (t) at(t).clicked++; }
      if (r.action === FAILED && d && typeof d === "object") { const t = text((d as { tool?: unknown }).tool); if (t) at(t).failed++; }
    } catch { /* a row we did not write this way */ }
  }
  return Array.from(by, ([tool, c]) => ({ tool, ...c })).sort((a, b) => b.shown - a.shown || a.tool.localeCompare(b.tool)).slice(0, 8);
}

export type Facts = {
  /** The gaps in the records, each as its own finished sentence. */
  gaps: string[];
  usual: ReturnType<typeof usualNext>;
  neverUsed: string[];
  counts: ReturnType<typeof shownAndClicked>;
  /** The same counts across every business of this trade: counts only, nobody's content. */
  trade?: ReturnType<typeof shownAndClicked>;
};

// ── The trade's counts (second version) ──────────────────────────────────────────

// ── A pressed step that failed (second version) ──────────────────────────────────

const failedKept = new Map<number, { at: number; keys: Set<string> }>();
const failedNow = new Map<number, Set<string>>();

/**
 * The step this message is a press of, or null. Counts nothing (noteClick counts the press).
 * `his` is set on a step that is his own repeated question: typing it again is not a press of
 * ours, so it is never judged as one.
 */
export async function pressedStep(businessId: number, message: string): Promise<NextStep | null> {
  const said = text(message).toLowerCase();
  if (!said) return null;
  if (ownSays.get(businessId)?.has(said)) return null;
  // Under the last reply, under an earlier one the chat still shows, or at the top of Today: newest first.
  const shown = [...(await repliesShown(businessId)).flatMap((r) => r.steps), ...(everywhere.get(businessId)?.steps ?? [])];
  const same = shown.filter((s) => s.say.toLowerCase() === said);
  if (!same.length) return null;
  // THE SAME SENTENCE OFFERED FOR TWO DIFFERENT RECORDS cannot be told apart by its words (the desk, 10-10): no
  // record is taken from it, so the message runs as typed and the check of whose deal a write is on asks him.
  const records = new Set(same.map((s) => (s.on ? onKey(s.on) : "")));
  if (records.size > 1) { const { on: _none, ...typed } = same[0]; return typed; }
  return same[0];
}

/**
 * Did a pressed step fail (pure). It did when the turn it started ran no tool at all and held
 * nothing for his yes, or when the answer's note says it cannot. A step whose tool is HELD for
 * a yes did what its button said; a turn that ran another tool than the one guessed did work.
 */
export function pressFailed(turn: { toolsRun: number; held: number; cannot: boolean }): string | null {
  if (turn.cannot) return "the answer said it could not";
  return turn.toolsRun === 0 && turn.held === 0 ? "nothing ran" : null;
}

/**
 * A pressed step did not do what its button said: its tool did not run, or the answer said it
 * could not. Written to the activity log; the step is not proposed or shown for fourteen days.
 */
export async function recordFailed(businessId: number, step: NextStep, why: string): Promise<void> {
  // Known at once, whether or not the log has been read yet: the next proposal must not carry it.
  const mine = failedNow.get(businessId) ?? new Set<string>();
  mine.add(stepKey(step));
  failedNow.set(businessId, mine);
  failedKept.get(businessId)?.keys.add(stepKey(step));
  stale(businessId);
  await insertActivityLog({ businessId, actorType: "ai", actorId: 0, action: FAILED, details: JSON.stringify({ tool: step.tool, label: step.label, say: step.say, why: why.slice(0, 200) }) } as never).catch((e) => backgroundWriteFailed("next step failed log", e));
}

/** The steps that failed in the last fourteen days, by stepKey. Read at most once in five minutes. */
export async function failedSteps(businessId: number, now = Date.now()): Promise<Set<string>> {
  const hit = failedKept.get(businessId);
  if (hit && now - hit.at < 5 * 60_000) return hit.keys;
  // What failed since this server started is known without the log (a read can lose a race with its own write).
  const keys = new Set<string>(failedNow.get(businessId) ?? []);
  try {
    const db = await getDb();
    const rows = db
      ? await db.select({ details: activityLogs.details }).from(activityLogs)
        .where(and(eq(activityLogs.businessId, businessId), eq(activityLogs.action, FAILED), gte(activityLogs.createdAt, new Date(now - FAILED_FOR_MS))))
        .orderBy(desc(activityLogs.createdAt)).limit(100)
      : [];
    for (const r of rows) {
      // rule4-ok: JSON text of our own log; empty parses to null and is skipped
      try { const d = JSON.parse(r.details ?? "null") as { tool?: unknown; say?: unknown } | null; if (d && text(d.tool) && text(d.say)) keys.add(stepKey({ tool: text(d.tool), say: text(d.say) })); } catch { /* not ours */ }
    }
  } catch { /* a read that fails hides no step */ }
  failedKept.set(businessId, { at: now, keys });
  return keys;
}

/** Which of these steps are about a record that is closed or gone, by onKey. `isOpen` answers for one record; null means it cannot say, and the step stays. */
export async function goneRecords(steps: NextStep[], isOpen: (type: string, id: number) => Promise<boolean | null>): Promise<Set<string>> {
  const gone = new Set<string>();
  const seen = new Set<string>();
  for (const s of steps) {
    if (!s.on || seen.has(onKey(s.on))) continue;
    seen.add(onKey(s.on));
    if ((await isOpen(s.on.type, s.on.id).catch((e) => optionalRead("whether a suggested step's record is still open", e))) === false) gone.add(onKey(s.on));
  }
  return gone;
}

// THE STEPS NOT OF THIS JOB (Bug 225) were found by reading the owner's sentence for record
// names. Gone with the next best action from the records: the steps under a reply are the next
// steps of the records this turn touched, by their ids (server/nextFromRecords.ts), and Claude's
// own one step is offered only when the records give none.

// ── The next step, everywhere, from the book (second version) ────────────────────

/** Cut at a word, with a mark, never in the middle of one. Pure. */
export function wholeWords(s: string, max: number): string {
  const t = text(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), Math.floor(max / 2))).trimEnd()}…`;
}

/**
 * A gap's reason for a button: its own counted sentence when it fits; otherwise the count and
 * what it is, then as many whole names as fit, then "and more". Never cut inside a name or a
 * figure: half a dollar amount is a wrong amount. Pure.
 */
export function gapReason(g: Pick<Gap, "said" | "names">, max = 160): string {
  const said = g.said.trim();
  const colon = said.indexOf(":");
  // parse-only: our own gap line's colon, a format of our text
  const whole = said.endsWith(":") ? `${said} ${g.names.join(", ")}` : said;
  // parse-only: our own gap line's colon, a format of our text
  if (whole.length <= max && !(said.endsWith(":") && g.names.length > 2)) return whole;
  const head = colon >= 0 ? said.slice(0, colon) : said.split(". ")[0];
  let out = head.trim();
  let shown = 0;
  for (const name of g.names) {
    const next = `${out}${shown ? ", " : ": "}${name}`;
    if (shown >= 2 || next.length + ", and more".length > max) break;
    out = next;
    shown++;
  }
  return shown < g.names.length && shown > 0 ? `${out}, and more` : out.length <= max ? out : wholeWords(out, max);
}

/** A gap as a button: the move that closes it, with the gap's own counted sentence as the reason. Pure. */
export function stepsFromGaps(gaps: Gap[]): NextStep[] {
  const out: NextStep[] = [];
  for (const g of gaps) {
    const tool = g.next.pressTool ?? g.next.tool;
    if (!tool || !g.next.press) continue;
    out.push({ label: wholeWords(g.next.label ?? g.next.press, 48), say: g.next.press, why: gapReason(g), tool, ...(g.next.document ? { document: g.next.document } : {}) });
  }
  return out;
}

/**
 * What he asks again and again: a sentence he has sent, word for word, three times or more,
 * where every one of those turns only READ (nothing was written or sent by it). His words,
 * not ours. Most often first. Pure.
 */
export function ownQuestions(turns: Array<{ message: string; tools: string[] }>, isRead: (tool: string) => boolean, atLeast = 3): Array<{ say: string; times: number; tool: string }> {
  const by = new Map<string, { say: string; times: number; readsOnly: boolean; tool: string }>();
  for (const t of turns) {
    const say = text(t.message);
    if (say.length < 12 || say.length > 70) continue;
    const key = say.toLowerCase();
    const c = by.get(key) ?? { say, times: 0, readsOnly: true, tool: t.tools[0] ?? "" };
    // A time it ran nothing (it was held, refused or only answered) is not a time it only read.
    if (!t.tools.length) { c.readsOnly = false; by.set(key, c); continue; }
    if (!c.tool) c.tool = t.tools[0];
    c.times++;
    // A READ, by the account's own list of read tools. "Runs without asking" is not the same
    // thing: a yes that sends, a close and a delete all run without asking.
    if (!t.tools.every(isRead)) c.readsOnly = false;
    by.set(key, c);
  }
  return Array.from(by.values()).filter((c) => c.times >= atLeast && c.readsOnly)
    .sort((a, b) => b.times - a.times || a.say.localeCompare(b.say)).slice(0, 3)
    .map(({ say, times, tool }) => ({ say, times, tool }));
}

/** A tool he has never run, as its own example question. Only once he has a history. Pure. */
export function neverUsedSteps(tryIt: Record<string, string>, used: ReadonlySet<string>): NextStep[] {
  if (used.size < 3) return [];
  return Object.entries(tryIt).filter(([tool, say]) => !used.has(tool) && !!text(say))
    .map(([tool, say]) => ({ label: wholeWords(say, 48), say: text(say), why: "Not used in the last 60 days", tool }));
}

/**
 * The same move twice: the same tool on the same record, or the same tool when either names no
 * record (Improvement 129: two deals each waiting on their counter both show). Pure.
 */
export function sameMove(a: Pick<NextStep, "tool" | "on">, b: Pick<NextStep, "tool" | "on">): boolean {
  if (a.tool !== b.tool) return false;
  if (!a.on || !b.on) return true;
  return a.on.type === b.on.type && a.on.id === b.on.id;
}

/** Several lists as one, in order, without the same sentence or the same move twice. Pure. */
export function mergeSteps(lists: NextStep[][], max: number, skip: { failed?: ReadonlySet<string>; gone?: ReadonlySet<string> } = {}): NextStep[] {
  const out: NextStep[] = [];
  for (const s of lists.flat()) {
    if (out.length >= max) break;
    if (!s.label || !s.say) continue;
    if (skip.failed?.has(stepKey(s)) || (s.on && skip.gone?.has(onKey(s.on)))) continue;
    if (out.some((k) => k.say.toLowerCase() === s.say.toLowerCase() || sameMove(k, s))) continue;
    out.push(s);
  }
  return out;
}

/**
 * MAY ONE TAP ON THIS TOOL SIT ON TODAY OR AN EMPTY CHAT. Yes when it reads; when it only drafts
 * (a document to read, or a message held for his yes); or when it is held for his yes before
 * anything leaves (band 3). No for everything else: a tool that changes a record directly
 * (terms, a close, an archive, a party, a payment) or that sends. Those stay under the reply
 * they came with, where pressing is a decision. Pure.
 */
export function safeOnToday(tool: string, sets: { reads: ReadonlySet<string>; draftsOnly: ReadonlySet<string> }): boolean {
  // Held by NAME: a tool the bands do not know also reads as band 3, and a name nobody listed is not safe.
  return sets.reads.has(tool) || sets.draftsOnly.has(tool) || (Object.hasOwn(BANDS, tool) && bandOf(tool) === 3);
}

const everywhere = new Map<number, { at: number; steps: NextStep[] }>();
const EVERYWHERE_MS = 60_000;
const working = new Map<number, Promise<NextStep[]>>();
/** His own repeated questions, by business: typing one again is not a press of a button of ours. */
const ownSays = new Map<number, Set<string>>();
/** His history (what he asks, what he has used), read at most once in ten minutes. */
const history = new Map<number, { at: number; own: NextStep[]; used: Set<string> }>();
const HISTORY_MS = 10 * 60_000;
/** Marked stale, not thrown away: the steps on screen are still what a press is matched against. Called after every turn. */
export function nextStepsStale(businessId: number): void { stale(businessId); }
function stale(businessId: number): void {
  const hit = everywhere.get(businessId);
  if (hit) hit.at = 0;
}

/**
 * THE NEXT STEPS FOR THIS BUSINESS NOW, with no reply needed and no model call: what is at the
 * top of Today and in an empty chat. In order: Claude's steps under the last reply (under a
 * day old), the gaps in the book, what he asks again and again, tools he has never used.
 *
 * ONE TAP HERE MUST BE SAFE BY ACCIDENT. A step is shown only when its tool reads, only drafts,
 * or is held for his yes before anything leaves (`safe`, see safeOnToday). A step that changes
 * a record directly or sends stays under the reply it came with, where pressing it is a
 * decision; it is not carried to a screen he opens for another reason. A step that failed when pressed, or whose record is
 * closed or gone, is left out.
 *
 * Kept a minute and worked out again after each turn; one working-out at a time per business,
 * however many screens ask. Everything it needs to reach is handed in.
 */
export async function stepsFor(businessId: number, deps: {
  /** The next step of every open record, from the flow map (server/nextFromRecords.ts): first on Today. */
  records?: () => Promise<NextStep[]>;
  gaps: () => Promise<Gap[]>;
  isOpen: (type: string, id: number) => Promise<boolean | null>;
  tryIt: () => Promise<Record<string, string>>;
  /** True when one tap on this tool is safe: it reads, or it is held for a yes. */
  safe: (tool: string) => Promise<boolean> | boolean;
  isRead: (tool: string) => Promise<boolean> | boolean;
  /** What a step needs before it can be pressed, or null when it can (Improvement 128): Today asks the same as a reply. */
  notReady?: (step: NextStep) => Promise<string | null>;
}, max = 5, now = Date.now()): Promise<NextStep[]> {
  const hit = everywhere.get(businessId);
  if (hit && now - hit.at < EVERYWHERE_MS) return hit.steps.slice(0, max);
  const running = working.get(businessId);
  if (running) return (await running).slice(0, max);
  const work = (async (): Promise<NextStep[]> => {
    const fromRecords = deps.records ? (await deps.records().catch((e) => optionalRead("suggested steps from the records", e))) ?? [] : [];
    // Claude's steps under his last reply, each line read again from its record as it is now, never the copy kept when it was shown
    // (the owner 10-25: a kept "waiting for your yes" after the message went).
    const recent = await withRecordReasons(businessId, (await stepsShown(businessId, now).catch((e) => optionalRead("steps shown under the last reply", e))) ?? []);
    const fromGaps = stepsFromGaps((await deps.gaps().catch((e) => optionalRead("suggested steps from the gaps", e))) ?? []);
    const tryIt = (await deps.tryIt().catch((e) => optionalRead("tools not tried yet", e))) ?? {};
    // Which tools read, asked once for every tool in play.
    const reads = new Map<string, boolean>();
    const safeOnes = new Map<string, boolean>();
    let hist = history.get(businessId);
    if (!hist || now - hist.at >= HISTORY_MS) {
      try {
        const db = await getDb();
        // Only each turn's sentence and the names of the tools it ran: not the steps' arguments or results.
        const traces = db
          ? await db.select({ message: chatTraces.message, tools: sql<unknown>`jsonb_path_query_array(coalesce(${chatTraces.steps}, '[]'::jsonb), '$[*].tool')` }).from(chatTraces)
            .where(and(eq(chatTraces.businessId, businessId), gte(chatTraces.createdAt, new Date(now - 60 * DAY_MS)))).orderBy(desc(chatTraces.id)).limit(300)
          : [];
        const turns = traces.map((t) => ({ message: t.message, tools: Array.isArray(t.tools) ? (t.tools as unknown[]).map((x) => text(x)).filter(Boolean) : [] }));
        for (const tool of Array.from(new Set(turns.flatMap((t) => t.tools)))) reads.set(tool, !!(await deps.isRead(tool)));
        const own = ownQuestions(turns, (tool) => reads.get(tool) === true)
          .map((q) => ({ label: wholeWords(q.say, 48), say: q.say, why: `You ask this often (${q.times} times)`, tool: q.tool }));
        hist = { at: now, own, used: new Set(turns.flatMap((t) => t.tools)) };
      } catch {
        // His history is a help, not a need; an empty one is kept as long, so a failing read is not retried on every poll.
        hist = { at: now, own: [], used: new Set() };
      }
      history.set(businessId, hist);
      ownSays.set(businessId, new Set(hist.own.map((s) => s.say.toLowerCase())));
    }
    const untried = neverUsedSteps(tryIt, hist.used);
    const failed = await failedSteps(businessId, now);
    const gone = await goneRecords(recent, deps.isOpen);
    // The records' own next steps lead: the same answer every time, from the book as it is.
    const all = [fromRecords, recent, fromGaps, ASKED_OFTEN_SHOWN ? hist.own : [], untried];
    for (const tool of Array.from(new Set(all.flat().map((s) => s.tool)))) safeOnes.set(tool, !!(await deps.safe(tool)));
    // THE OWNER'S CALL, 10-04 (Improvement 129): a step worked out from his own records (the flow
    // map, the gaps) shows on Today whatever its band, when it is ready: pressing it is his own
    // action. What may have come from the model (a step shown under a reply), his history, or a
    // tool he has not tried stays to the safe ones (reads, drafts, held for a yes).
    const fromBook = new Set([fromRecords, fromGaps]);
    const merged = mergeSteps(all.map((list) => (fromBook.has(list) ? list : list.filter((s) => safeOnes.get(s.tool) === true))), 8, { failed, gone });
    // Shown only when it can run (Improvement 128): a step code worked out (the records, the gaps,
    // his history, a tool not tried) that still needs something is left off Today. A step Claude
    // proposed under his last reply is Claude's judgement of the record it saw, and is not
    // re-judged here on stored terms (audit category B, 10-06). A check that fails keeps it.
    const claudes = new Set(recent.map(stepKey));
    const steps: NextStep[] = [];
    for (const st of merged) if (claudes.has(stepKey(st)) || !deps.notReady || !(await deps.notReady(st).catch((e) => optionalRead("whether a suggested step is ready", e)))) steps.push(st);
    everywhere.set(businessId, { at: now, steps });
    return steps;
  })();
  working.set(businessId, work);
  try { return (await work).slice(0, max); } finally { working.delete(businessId); }
}

