/**
 * WAITING FOR YOU PICKS UP WHERE IT STOPPED (New feature 32; PLAN-today-tasks.md block 3).
 *
 * A step the crew holds for the owner's yes (a send, a publish: band 3, shared/bands.ts)
 * used to be thrown away: the chat told the owner what it was about to do, and their yes
 * was a fresh turn that held the same call again. Now the exact step is saved when it is
 * held: which tool, with which inputs, and the sentence it came from. It waits under
 * Waiting for you on Today (an approval, `aiTasks` awaiting approval) until the owner
 * answers or sets it aside; a later message does not throw it away.
 *
 *   Tap Approve   runs that saved step (server/routers.ts, tasks.approve, runSavedStep)
 *   Say "yes"     Claude answers with answer_changes; the steps held in the last turn run,
 *                 through the same runner the chat uses (server/chatRouter.ts)
 *   Not now / no  sets it aside
 *
 * Nothing here decides anything from words: the model says yes or no with a tool, the
 * owner taps a button, and code runs what was saved. Shared code: it names no trade.
 */
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { inList } from "./inList";
import { aiTasks, chatMessages } from "../drizzle/schema";
import { optionalRead } from "./notRead";
import { getDb } from "./db";
import { currentThread, threadColumn } from "./_core/threadScope";
import { PLAIN_UNKNOWN, PLAIN_WORDS } from "./heldPlainWords";

export type HeldStep = {
  tool: string; args: Record<string, unknown>; said: string; thread: number | null; shown: string;
  /** The goal step it was held on, if any: running it completes that step. */
  move?: { missionId: number; moveId: number } | null;
  /** When it was last held (ISO). Asked for again, it is held again now, in this conversation. */
  heldAt?: string;
  /**
   * The file it was read from, by name, for a step a file's background read held (New feature 96). Its `said` is then
   * the file's own text, never his words, and is not shown as them (Flow 4 and 5, 10-14).
   */
  fromFile?: string;
};

/** A step held outside any conversation (the autopilot, a Do it press): only a tap answers it. */
export const NO_CONVERSATION = -1;

/** Only held steps inside the last turn answer a bare yes in chat; older ones wait for a tap. */
const LAST_TURN_MS = 15 * 60_000;

export function heldStepOf(payload: unknown): HeldStep | null {
  const h = (payload as { heldStep?: unknown } | null)?.heldStep as Partial<HeldStep> | undefined;
  if (!h || typeof h.tool !== "string" || !h.tool) return null;
  return {
    tool: h.tool, args: (h.args && typeof h.args === "object" ? h.args : {}) as Record<string, unknown>,
    said: typeof h.said === "string" ? h.said : "", thread: typeof h.thread === "number" ? h.thread : null,
    shown: typeof h.shown === "string" ? h.shown : "",
    move: h.move && typeof h.move.moveId === "number" && typeof h.move.missionId === "number" ? { missionId: h.move.missionId, moveId: h.move.moveId } : null,
    ...(typeof h.heldAt === "string" ? { heldAt: h.heldAt } : {}),
    ...(typeof h.fromFile === "string" && h.fromFile ? { fromFile: h.fromFile } : {}),
  };
}

/** The same tool with the same inputs is one waiting item, however often it was asked. */
export function sameStep(a: Pick<HeldStep, "tool" | "args">, b: Pick<HeldStep, "tool" | "args">): boolean {
  const norm = (o: Record<string, unknown>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  return a.tool === b.tool && norm(a.args) === norm(b.args);
}

/**
 * A HELD STEP'S TITLE IN PLAIN WORDS (his rule of 10-09, the screen says what, never how; the desk, 10-10: a held
 * email's card was titled "Email person", a tool's name). A tool that holds says here what the held thing IS,
 * from its settled arguments: "An email to Lisbet Okoro". Read wherever the title is shown, so a step held before
 * this reads the same way.
 */
const plainTitles = new Map<string, (args: Record<string, unknown>) => string>();
export function registerHeldTitle(tool: string, title: (args: Record<string, unknown>) => string): void { plainTitles.set(tool, title); }

/**
 * The line a waiting item shows: what it is, in plain words, from its own details (heldPlainWords.ts; a trade's
 * tool may register its own). NEVER THE TOOL'S NAME (the desk, 10-10): a tool with no words here is said as a
 * thing waiting, and the guard (heldPlainWords.test.ts) fails until it has words.
 */
export function heldTitle(tool: string, args?: Record<string, unknown>, /** His own sentence that asked for it, as the step keeps it. */ said?: string | null, /** The file a background read held it from (HeldStep.fromFile). */ fromFile?: string | null): string {
  const plain = (plainTitles.get(tool)?.(args ?? {}) ?? PLAIN_WORDS[tool]?.title(args ?? {}) ?? "").trim();
  if (plain) return plain.slice(0, 500);
  // READ FROM A FILE, NOT SAID BY HIM (Flow 5, 10-14: a spreadsheet's held step read 'Something waiting for your yes:
  // "Suite,Tenant,Rentable SF,..."'). Its `said` is the file's text: what it is, and the file by its name, in its place.
  const file = String(fromFile ?? "").trim();
  if (file) return `A change to your records, read from "${file.length > 90 ? `${file.slice(0, 90).trimEnd()}...` : file}"`.slice(0, 500);
  // NAMED BY WHAT HE ASKED (the realtor's account, 10-12, #65 and #3553: three items held on 10-07 read "Something waiting
  // for your yes" in the sent view, the waiting list and the card). A held step with no plain words of its own keeps the
  // sentence of his that asked for it; that names it in his words. Its arguments are never shown in their place.
  // parse-only: whitespace / typography
  const asked = String(said ?? "").replace(/\s+/g, " ").trim();
  if (asked) return `${PLAIN_UNKNOWN}: "${asked.length > 90 ? `${asked.slice(0, 90).trimEnd()}...` : asked}"`.slice(0, 500);
  return PLAIN_UNKNOWN;
}

/**
 * WHAT GOES, IN PLAIN WORDS, ONCE. A tool with words of its own for that here says them from the step's saved
 * details. A tool that already says what would go when it is held (an email, a text, an outreach) keeps those
 * words. A tool with neither had its arguments written out as the tool takes them; those are never shown: what
 * it is stands in their place.
 */
export function heldGoes(step: Pick<HeldStep, "tool" | "args" | "shown"> & { said?: string; fromFile?: string }): string {
  const words = PLAIN_WORDS[step.tool];
  const own = words?.goes?.(step.args ?? {}).trim();
  if (own) return shownOnce(own);
  // Its own words from when it was held: only for a tool known to write them in plain words.
  if ((words && !words.goes) || plainTitles.has(step.tool)) return shownOnce(step.shown) || `${heldTitle(step.tool, step.args)}.`;
  return shownOnce(heldTitle(step.tool, step.args, step.said, step.fromFile));
}

/** What a held step would do, said ONCE and ended once: no second full stop after one that is already there. Pure. */
export function shownOnce(shown: string | null | undefined): string {
  const s = String(shown ?? "").trim();
  if (!s) return "";
  // What ends it, a closing quote or bracket aside: 'He said "the keys are at the desk."' is ended already.
  let i = s.length - 1;
  while (i > 0 && (s[i] === '"' || s[i] === "'" || s[i] === ")" || s[i] === "”" || s[i] === "’")) i--;
  const last = s[i];
  return last === "." || last === "!" || last === "?" || last === "…" ? s : `${s}.`;
}

/** What every held step's card ends on: the one thing he needs to know about its state. */
export const WAITING_FOR_YES = "Waiting for your yes.";

/**
 * Saves a held step as a waiting item, once. Returns its id, or null when it could not be
 * saved (the hold still stands: nothing ran).
 */
export async function saveHeldStep(
  businessId: number, step: {
    tool: string; args: Record<string, unknown>; said: string; why: string; shown: string; move?: HeldStep["move"];
    /** Held in the owner's own conversation; false for the autopilot or a Do it press. */
    fromConversation?: boolean;
    /**
     * How much of `said` is kept. A step read from one of his files (New feature 96) keeps the file's
     * words, since every figure it writes is checked against them when it runs on his yes.
     */
    saidMax?: number;
    /** The file a background read held it from: `said` is then the file's text (HeldStep.fromFile). */
    fromFile?: string;
    /** That file's upload, by id (D2): a conversation turn that writes with it opened sets the step aside. */
    fromUploadId?: number;
  },
): Promise<number | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const waiting = await db.select().from(aiTasks)
      .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")))
      .orderBy(desc(aiTasks.id)); // every one waiting, not the newest 50
    const same = waiting.find((t) => {
      const h = heldStepOf(t.payload);
      return h && sameStep(h, step);
    });
    const heldStep: HeldStep = {
      tool: step.tool, args: step.args, said: step.saidMax ? step.said.slice(0, step.saidMax) : step.said, // his sentence whole; saidMax is the file path's own (excluded: files)
      // Not from a conversation: no conversation's "yes" answers it (NO_CONVERSATION).
      thread: step.fromConversation === false ? NO_CONVERSATION : threadColumn(currentThread()),
      // Whole: what he approves is exactly what goes, every word of it (the owner's rule 1, 10-13).
      shown: step.shown,
      // Asked again without a goal step keeps the one it was held on.
      move: step.move ?? (same ? heldStepOf(same.payload)?.move ?? null : null),
      heldAt: new Date().toISOString(),
      ...(step.fromFile ? { fromFile: step.fromFile } : {}),
    };
    if (same) {
      // Asked for again: the same item, held again now, in this conversation, so this turn's
      // yes answers it.
      await db.update(aiTasks).set({ payload: { heldStep }, ...(step.fromUploadId != null ? { fromUploadId: step.fromUploadId } : {}) } as never)
        .where(and(eq(aiTasks.id, same.id), eq(aiTasks.businessId, businessId)));
      // HELD, AS A LABEL (the owner's general rule, 10-31): the one door every held step is saved through.
      (await import("./_core/judgmentLabels")).labelJudgment("held", "held_step", [same.id], [heldTitle(step.tool, step.args, step.said, step.fromFile)]);
      return same.id;
    }
    // The row's own title and words, for every screen that reads the row: a held campaign's with its subject.
    const [named] = await withCampaignSubjects(businessId, [{ tool: step.tool, args: step.args ?? {}, shown: step.shown, said: step.said, ...(step.fromFile ? { fromFile: step.fromFile } : {}) }]);
    const [row] = await db.insert(aiTasks).values({
      businessId, agentType: "system", title: heldTitle(named.tool, named.args, step.said, step.fromFile),
      // What goes, once, and that it waits: no tool's name and no word of how (the desk, 10-10).
      description: [heldGoes(named), WAITING_FOR_YES].filter(Boolean).join(" "),
      status: "awaiting_approval", priority: "high",
      payload: { heldStep }, ...(step.fromUploadId != null ? { fromUploadId: step.fromUploadId } : {}),
    } as never).returning({ id: aiTasks.id });
    // A NEW item waiting rings his phone when it was held outside his own chat turn (a background read, the autopilot, a goal
    // step): kind waiting, by this row's id. Held again (above), it already rang.
    // Once the row is committed: a hold rolled back never rings.
    if (row?.id) {
      const [{ pushWaiting }, { inTurn }, { afterCommit }] = await Promise.all([import("./push"), import("./_core/turnPayload"), import("./tenant")]);
      const item = { held: "step" as const, heldId: row.id, what: heldTitle(named.tool, named.args, step.said, step.fromFile), outsideHisTurn: step.fromConversation === false || !inTurn() };
      afterCommit(() => { void pushWaiting(businessId, item); });
    }
    if (row?.id) (await import("./_core/judgmentLabels")).labelJudgment("held", "held_step", [row.id], [heldTitle(named.tool, named.args, step.said, step.fromFile)]);
    return row?.id ?? null;
  } catch (e) {
    console.warn(`[held] biz=${businessId} could not save ${step.tool}: ${(e as Error)?.message}`);
    return null;
  }
}

/**
 * The steps held in the last turn of this conversation: saved within the window, and nothing
 * said by the owner since. A bare yes answers these and only these.
 *
 * A READ THAT FAILS IS THROWN, NEVER ANSWERED (the build lane's sweep of 10-10, its seventh; the desk's order: a
 * check that cannot be made stops the send and says what could not be read). Whether he has said anything since a
 * step was held was a softened read: failed, it read as "nothing said since", so a step he had already talked
 * past was still the last turn's and a bare yes ran it. The held steps' own read was softened the same way and
 * read as "nothing is held". Each caller says what could not be read, or runs nothing.
 */
export async function heldStepsInLastTurn(businessId: number, nowMs = Date.now()): Promise<Array<{ id: number; step: HeldStep }>> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")))
    .orderBy(desc(aiTasks.id)); // every one waiting, not the newest 50
  const thread = threadColumn(currentThread());
  const mine = rows
    .map((r) => {
      const step = heldStepOf(r.payload);
      return { id: r.id, at: new Date(step?.heldAt ?? r.createdAt).getTime(), step }; // rule4-ok: one hold's time, its task row was made at the hold
    })
    .filter((r): r is { id: number; at: number; step: HeldStep } => !!r.step && r.step.thread === thread && r.at > nowMs - LAST_TURN_MS)
    .sort((a, b) => a.at - b.at);
  if (!mine.length) return [];
  const oldest = new Date(Math.min(...mine.map((r) => r.at)));
  const since = await db.select({ at: chatMessages.createdAt, role: chatMessages.role }).from(chatMessages)
    .where(and(
      eq(chatMessages.businessId, businessId), gt(chatMessages.createdAt, oldest),
      thread === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, thread),
    ));
  const t = (v: unknown) => new Date(v as string).getTime();
  return mine.filter((r) => !answeredSince(r.at, since.map((m) => ({ at: t(m.at), role: String(m.role) })))).map(({ id, step }) => ({ id, step }));
}

/**
 * EVERY step still held in this conversation, whenever it was held (the test lane's read of the yes fix, 10-10):
 * for the list of what still waits for his yes. One held before the last turn is not run by a yes in chat; it
 * waits for his tap on Today, and the list says so. Newest first.
 */
export async function heldStepsInChat(businessId: number): Promise<Array<{ id: number; step: HeldStep }>> {
  // A READ THAT FAILS IS THROWN, never answered as "none held" (his rule of 10-08; the bug lane's row on the yes
  // fix, 10-10): the caller says it could not be read. With no database to read at all, that is a failed read too.
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select().from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")))
    .orderBy(desc(aiTasks.id)); // every one waiting, not the newest 50
  const thread = threadColumn(currentThread());
  return rows.flatMap((r) => { const step = heldStepOf(r.payload); return step && step.thread === thread ? [{ id: r.id, step }] : []; });
}

/**
 * WHETHER A MESSAGE OF HIS AFTER THE HOLD HAS ALREADY BEEN ANSWERED (a tester's live turn, 10-08: an email held,
 * then "send it", and nothing was found waiting: his "send it" is saved before the turn's tools run, so it
 * counted as something he had said SINCE the hold, and the hold he was answering was set aside). The message
 * that follows the hold is the one that may be its yes; the hold is stale only once that message has had its
 * own reply, which means the turn after it has passed. Times compared; no words read. Pure.
 */
export function answeredSince(heldAt: number, since: Array<{ at: number; role: string }>): boolean {
  const next = since.filter((m) => m.role === "user" && m.at > heldAt).sort((a, b) => a.at - b.at)[0];
  return !!next && since.some((m) => m.role === "assistant" && m.at > next.at);
}

/**
 * EVERY STEP STILL WAITING FOR HIS YES, newest first: what Today lists under Waiting for you. For "what is
 * waiting on me" (whatsOutstanding.ts; the bridge, 10-08: with a note to a tenant held, "Nothing is waiting
 * on you" was the answer). Each with the tool's name in words and the first line of what it would do.
 */
export async function heldStepsWaiting(businessId: number): Promise<Array<{ id: number; step: HeldStep; line: string; title: string; whole: string }>> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")))
    // Every one waiting (bug 5): it read the newest 50 and said nothing of the rest, which were then on no list.
    .orderBy(desc(aiTasks.id));
  const held = rows.flatMap((r) => { const step = heldStepOf(r.payload); return step ? [{ id: r.id, step }] : []; });
  const named = await withCampaignSubjects(businessId, held.map((h) => h.step));
  return held.map(({ id, step }, i) => {
    // What goes, in its own first words: they say what it is and who it is for. The title alone when there are none.
    const goes = heldGoes(named[i]);
    const first = goes.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
    const title = heldTitle(named[i].tool, named[i].args, held[i].step.said, held[i].step.fromFile);
    // AND WHOLE, FOR CLAUDE (the bridge run of 10-22, F2/08: a held email's first line ends "The whole email:", so the body read
    // as empty to the model while the row's body was whole). The first line is the list's; the whole is what Claude is told.
    return { id, step, line: first || title, title, whole: goes.trim() || title };
  });
}

/**
 * A HELD CAMPAIGN'S SUBJECT, READ FROM THE CAMPAIGN ITSELF WHEN ITS CARD IS MADE (the desk, 10-10: a campaign held by
 * its number read "Your drafted email campaign", which did not say which). The subject is the one its email goes
 * out under (sendgrid.ts extractSubject); a campaign with no words yet gives its own name. Read when the card is
 * made, so one held earlier reads the same way, and one he reworded since shows its new subject. Only a campaign
 * of THIS business is read. A campaign that cannot be read leaves the card as it was, without a subject.
 */
export async function withCampaignSubjects<T extends { tool: string; args: Record<string, unknown> }>(businessId: number, steps: T[]): Promise<T[]> {
  const idOf = (s: T) => { const n = Number(String(s.args?.campaignId ?? "").replace("#", "").trim()); return s.tool === "send_campaign" && Number.isInteger(n) && n > 0 ? n : 0; };
  const ids = Array.from(new Set(steps.map(idOf).filter(Boolean)));
  if (!ids.length) return steps;
  const { campaignOf } = await import("./campaigns");
  const { extractSubject } = await import("./sendgrid");
  const subjects = new Map<number, string>();
  await Promise.all(ids.map(async (id) => {
    const c = await campaignOf(businessId, id).catch((e) => optionalRead(`campaign #${id}'s subject for its held card`, e));
    if (!c) return;
    const hasWords = String(c.content ?? "").split("\n").some((l) => l.trim());
    const subject = (hasWords ? extractSubject(String(c.content)) : String(c.title ?? "")).trim();
    if (subject) subjects.set(id, subject);
  }));
  return steps.map((s) => (subjects.has(idOf(s)) ? { ...s, args: { ...s.args, campaignSubject: subjects.get(idOf(s)) } } : s));
}

/**
 * The gap those make, or null when nothing waits: counted from the rows, and EVERY ONE COUNTED IS NAMED (the desk,
 * 10-10, from the test lane's read: "what is waiting for me" counted the held emails and did not name a held
 * change to a record beside them). Each is named by what it is, short enough that twenty fit in one answer:
 * a held action by its title, a held change (`changes`) by its own line. Pure.
 */
export function heldStepsGap(waiting: Array<{ id: number; line: string; title?: string }>, changes: Array<{ id: number; line: string }> = []): import("./gaps").Gap | null {
  const n = waiting.length + changes.length;
  if (!n) return null;
  // A name ends the way its words end it; the list puts the full stop.
  // parse-only: trailing full stop
  const bare = (v: string) => { const t = v.split("**").join("").trim(); return t.endsWith(".") ? t.slice(0, -1) : t; };
  return {
    key: "step_held_for_yes", priority: "blocked", count: n, each: true,
    said: `${n} ${n === 1 ? "thing is" : "things are"} written and waiting for your yes; nothing has run, been sent or been changed:`,
    names: [...waiting.map((w) => bare(w.title ?? w.line)), ...changes.map((c) => bare(c.line))],
    // In his words (2.6 S1): where each one is and what his taps do; the held items themselves are read by #id by the job that answers them.
    next: { tool: null, say: "Each is under Waiting for you on Today, where Approve runs it and Not now sets it aside." },
  };
}

/**
 * Takes a waiting item for running: only one caller gets it, and only while it still waits.
 * A tap and a "yes" at the same moment, or a second tap, run it once.
 */
export async function claimHeldStep(businessId: number, id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.update(aiTasks).set({ status: "approved" } as never)
    .where(and(eq(aiTasks.id, id), eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")))
    .returning({ id: aiTasks.id });
  return rows.length > 0;
}

/**
 * A HELD ITEM MADE FROM AN EVENT OF HIS STILL STANDS, OR IT IS WITHDRAWN (the owner, 10-24: "at publish, a just-leased or just-listed
 * post re-checks its deal"). An item carries its event typed (aiTasks.madeFromKind, madeFromId, 0166). His trade says whether the event
 * still stands (its hook heldEventStands, by the record's typed state); when it does not, the item is withdrawn: marked (status rejected,
 * withdrawnAt, the reason in resolvedNote), never deleted, and the reason is returned in his words. Null: it stands, or carries no event.
 * Asked before every approval (tasks.approve for web and phone, answerWaiting for a yes in chat) and after every write of the record.
 */
export async function withdrawIfStale(businessId: number, taskId: number): Promise<string | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [t] = await db.select({ kind: aiTasks.madeFromKind, id: aiTasks.madeFromId, status: aiTasks.status, payload: aiTasks.payload, createdAt: aiTasks.createdAt }).from(aiTasks)
    .where(and(eq(aiTasks.id, taskId), eq(aiTasks.businessId, businessId))).limit(1);
  if (!t) return null;
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const trade = moduleById(await moduleForBusiness(businessId) as never);
  // 1. The event it was made from (a just listed or just leased post).
  let why = t.kind && t.id != null && trade?.heldEventStands ? await trade.heldEventStands(businessId, t.kind, t.id) : null;
  // 2. EVERY HELD ITEM (the owner, 10-24): the records its step was drafted from, changed since it was held (heldBasis.ts), then
  //    what its trade checks of its own (a letter's terms changed since it was filled).
  if (!why) {
    const payload = (t.payload ?? null) as Record<string, unknown> | null;
    const step = heldStepOf(payload);
    const since = new Date(step?.heldAt ?? t.createdAt); // rule4-ok: one hold's time, its task row was made at the hold
    const { dependsOn, changedSince } = await import("./heldBasis");
    why = await changedSince(businessId, await dependsOn(businessId, step, payload), since);
    if (!why && step && trade?.heldStepStands) why = await trade.heldStepStands(businessId, step, since);
  }
  if (!why) return null;
  await db.update(aiTasks).set({ status: "rejected", withdrawnAt: new Date(), resolvedAt: new Date(), resolvedNote: why } as never)
    .where(and(eq(aiTasks.id, taskId), eq(aiTasks.businessId, businessId), inList(aiTasks.status, ["awaiting_approval", "pending"])));
  return why;
}

/**
 * AFTER A CHANGE IS ON FILE (entities/store.ts, every logged write): every item still waiting is re-checked, so nothing stale sits in
 * Waiting for you. Only the items that depend on the record changed are read further; none waiting, one read and done.
 */
export async function recheckWaiting(businessId: number): Promise<string[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const waiting = await db.select({ id: aiTasks.id }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), inList(aiTasks.status, ["awaiting_approval", "pending"])));
  const out: string[] = [];
  for (const w of waiting) { const why = await withdrawIfStale(businessId, w.id); if (why) out.push(why); }
  return out;
}

/** Every item still waiting that was made from this record: each withdrawn whose event no longer stands. The reasons, one per item. */
export async function withdrawStaleFor(businessId: number, madeFromId: number): Promise<string[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const waiting = await db.select({ id: aiTasks.id }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.madeFromId, madeFromId), inList(aiTasks.status, ["awaiting_approval", "pending"])));
  const out: string[] = [];
  for (const w of waiting) { const why = await withdrawIfStale(businessId, w.id); if (why) out.push(why); }
  return out;
}

/** The event a held item was made from, typed on it (0166). */
export async function markHeldEvent(businessId: number, taskId: number, kind: string, madeFromId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(aiTasks).set({ madeFromKind: kind, madeFromId } as never).where(and(eq(aiTasks.id, taskId), eq(aiTasks.businessId, businessId)));
}

/** Back to waiting: it stopped at its own confirmation, and nothing went. False when that could not be written
 *  (logged): the caller says so, never that it waits (G8b). */
export async function releaseHeldStep(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  return db.update(aiTasks).set({ status: "awaiting_approval" } as never).where(eq(aiTasks.id, id)).then(() => true, (e: unknown) => {
    console.error(`[held steps] waiting item #${id} could not be put back to wait: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return false;
  });
}

/** Marks a waiting item answered: run (completed), set aside (rejected), or failed (escalated). False when the mark
 *  could not be written (logged): the caller says it was not marked, never that it was (G8b). */
export async function closeHeldStep(id: number, status: "completed" | "rejected" | "escalated", note: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  return db.update(aiTasks).set({ status, resolvedNote: note.slice(0, 2000), resolvedAt: new Date() } as never).where(eq(aiTasks.id, id)).then(() => true, (e: unknown) => {
    console.error(`[held steps] waiting item #${id} could not be marked ${status}: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return false;
  });
}

/**
 * ONE WRITER PER UPLOAD (the owner's yes, 10-21, D2: the chat added a rent roll's tenants, a sheet's contacts and three forms, and
 * the same uploads' background imports then held the very same writes for his yes, aiTasks #295 to #304; a yes doubled them).
 * A conversation turn of his that wrote with these uploads opened is their writer: each is marked so (conversationWroteAt), and
 * every step their background imports hold waiting is set aside, never deleted, with why. Returns the steps set aside.
 */
export async function conversationWroteFrom(businessId: number, uploadIds: readonly number[], now = new Date()): Promise<number[]> {
  if (!uploadIds.length) return [];
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { businessDocuments } = await import("../drizzle/schema");
  const { inArray } = await import("drizzle-orm");
  await db.update(businessDocuments).set({ conversationWroteAt: now } as never).where(and(eq(businessDocuments.businessId, businessId), inList(businessDocuments.id, [...uploadIds])));
  return setAsideFromUploads(businessId, uploadIds);
}

/** Every step held from these uploads still waiting, set aside: a conversation of his wrote from them (D2). Returns their ids. */
export async function setAsideFromUploads(businessId: number, uploadIds: readonly number[]): Promise<number[]> {
  if (!uploadIds.length) return [];
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { inArray } = await import("drizzle-orm");
  const rows = await db.update(aiTasks).set({ status: "rejected", resolvedAt: new Date(), resolvedNote: "Not needed: a conversation of his wrote from the same file, so this held copy of it was set aside." } as never)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval"), inList(aiTasks.fromUploadId, [...uploadIds])))
    .returning({ id: aiTasks.id });
  return rows.map((r) => r.id);
}

/** What the owner is told when a waiting item's mark could not be written. */
export const HELD_NOT_MARKED = "It could not be marked on your list just now, so your list may still show it as it was.";
