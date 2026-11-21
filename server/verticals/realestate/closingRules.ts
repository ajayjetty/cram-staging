/**
 * FROM AGREED TERMS TO KEYS (New feature 65; the plan is
 * Next Phase - Planning Phase/PLAN-new-feature-65-from-agreed-terms-to-keys.md).
 *
 * A deal went from agreed terms straight to won or lost. What happens in between is where a
 * deal is late or lost: the lease draft, the signatures, the deposit, the insurance
 * certificate, delivery; or for a sale the purchase agreement, escrow, title, the inspections,
 * the financing, each contingency's last day, the closing. Each has a date and someone it
 * waits on.
 *
 * A CLOSING IS A RECORD ON HIS LIST, the way a move-in is: a task "Closing: <deal>" carries it,
 * and the closing itself is its own typed rows (G3.5 R3: closingRecords, closingSteps,
 * closingStepFiles; closingStore.ts), written under the closing's version so two updates close
 * together lose neither. One open closing per deal. The steps start from a table of ours by
 * kind (a lease, a sale); he adds and drops in his own words (a dropped step is marked, never
 * deleted).
 *
 * Its operations are on its description (entities/closingOps.ts: op start, op update), its reads its views
 * (entities/closingViews.ts); a step is named by its own #id, a new step in his words.
 *
 * ONLY WHAT HE SAID. A date is kept when it is in his sentence and IS a date: a month and a
 * day, a full date, today, tomorrow, a weekday. A rule ("17 days after acceptance") is not
 * turned into one; it is said back. A name on a step is kept only when he said it.
 *
 * NOTHING ELSE CHANGES. A closing does not move the deal's stage and does not close the deal:
 * when the last step is done the reply says so, and won or lost is still his to say. Nothing is
 * sent to anyone.
 */
import { isWonStage } from "../../../shared/dealStage";
import { forClaude } from "../../whichOne";
import { isoDay } from "./isoDay";
import { dealRowsOf } from "./deals";
import { deals as dealsTable } from "../../../drizzle/schema";
import { inList } from "../../inList";
import type { SQL } from "drizzle-orm";
import { completeTask, reopenTask, tasksByIds, writeTask } from "../../taskStore";
import { dealValues } from "../../taskTies";
import { inOneTransaction } from "../../tenant";
import { closingRecords, saveClosing, type ClosingRecord, type StepRow } from "./closingStore";
import { WAITS_ON, type ClosingKind, type WaitsOn } from "./entities/closing";
import type { TaskDoneBy } from "../../entities/horizontal/taskVocabulary";
import { dealInBook } from "./entities/deal";


export const CLOSING_TITLE_PREFIX = "Closing: ";
/** Who a step can wait on: the closing contract's one list (entities/closing.ts). */
export { WAITS_ON, type WaitsOn, type ClosingKind } from "./entities/closing";
/** A coming date shows on Today this many days ahead. */
export const COMING_DAYS = 7;

/**
 * A step: done (and the day), the day it is due, who it waits on (and by name), his notes, and his uploads that show it
 * received (Improvement 79). Its row's id (`rowId`) is bookkeeping, never said. Typed columns of closingSteps.
 */
export type ClosingStep = StepRow;
export type Closing = {
  dealId: number; dealTitle: string; kind: ClosingKind; steps: ClosingStep[];
  /** The day he ended it with steps still to do (the deal died, or it is simply over), and why, in his words. */
  ended?: string; endedWhy?: string;
};
/**
 * Where a closing's deal stands, read with it: "open"; "won" (closed, and a closing may still
 * have delivery or keys to go); "lost"; or "gone" (archived, deleted or merged away). A closing
 * whose deal is lost or gone is not on Today and is listed apart, until he ends it.
 */
export type DealState = "open" | "won" | "lost" | "gone";
/**
 * A closing as read with its task: `record` is the closing's rows as read (its version the guard for the write back,
 * closingStore.ts saveClosing), never changed by a reader; `taskStatus` the task's own status on his list.
 */
export type OpenClosing = Closing & { taskId: number; closed: boolean; dealState: DealState; record: ClosingRecord; taskStatus: string };
/** Still his to work: not finished, not ended, and its deal not lost or gone. Pure. */
export const isLive = (c: { closed: boolean; dealState?: DealState }): boolean => !c.closed && c.dealState !== "lost" && c.dealState !== "gone";

/** What a closing starts from, for a lease and for a sale, each step with who it usually waits on. The owner adds and drops from here. */
export function standardSteps(kind: ClosingKind): ClosingStep[] {
  const s = (name: string, waitsOn: WaitsOn): ClosingStep => ({ name, done: false, waitsOn });
  return kind === "lease" ? [
    s("lease drafted", "landlord"),
    s("lease comments back from both sides", "attorney"),
    s("lease signed by the tenant", "tenant"),
    s("lease signed by the landlord", "landlord"),
    s("deposit and first rent paid", "tenant"),
    s("insurance certificate delivered", "tenant"),
    s("space delivered and keys handed over", "landlord"),
  ] : [
    s("purchase agreement signed", "other broker"),
    s("escrow opened", "title or escrow"),
    s("earnest money deposited", "buyer"),
    s("title report received", "title or escrow"),
    s("inspections done", "buyer"),
    s("inspection contingency removed", "buyer"),
    s("financing approved", "lender"),
    s("financing contingency removed", "buyer"),
    s("closing documents signed", "title or escrow"),
    s("closed and recorded", "title or escrow"),
    s("keys handed over", "seller"),
  ];
}

/** The kind of closing a deal has, from the deal's own kind. Null for a management engagement: nothing closes. Pure. */
export function closingKindOf(dealKind: string): ClosingKind | null {
  return dealKind === "listing_lease" || dealKind === "tenant_rep" ? "lease"
    : dealKind === "listing_sale" || dealKind === "buyer_rep" ? "sale" : null;
}

const key = (s: string) => s.trim().toLowerCase();
export const todayIn = (tz: string, now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: tz });
export const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shiftDay = (iso: string, days: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
export const left = (c: Closing) => c.steps.filter((s) => !s.done);




/** Who a step waits on, as he reads it. Pure. */
export const sayOn = (w: WaitsOn): string => (w === "me" ? "you" : w === "client" ? "your client" : w === "title or escrow" ? "title or escrow" : `the ${w}`);

/** A step as he reads it: done or to do, its date, who it waits on. Pure. */
export function sayStep(s: ClosingStep): string {
  const on = s.waitsOn ? sayOn(s.waitsOn) : "";
  const waits = !s.done && (on || s.who) ? `, waiting on ${[s.who, s.who && on ? `(${on})` : on].filter(Boolean).join(" ")}` : "";
  const files = s.files?.length ? `, on file: ${s.files.map((f) => f.name).join(", ")}` : "";
  return `- ${s.done ? "done" : "to do"}: ${s.name}${!s.done && s.dueOn ? `, due ${sayDay(s.dueOn)}` : ""}${s.done && s.doneOn ? ` (${sayDay(s.doneOn)})` : ""}${files}${waits}${s.note ? ` (${noteLines(s.note).join("; ")})` : ""}`;
}

/**
 * A STEP KEEPS EVERY NOTE (the realtor, 10-09: his own note on a step, "review the purchase agreement draft", was
 * gone when the step was noted again; a step held one note and a new one was written over it with no word). Its
 * notes are lines of the one field, each as it was written with its day in front ("Oct 9: ..."); a note from
 * before this is a line with no day. Pure.
 */
/** The day in front of a note: "Oct 9, 2026". */
export const noteDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const noteLines = (note?: string | null): string[] => String(note ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
/** The step's notes after one more: added under the others, or, when Claude says it corrects the last one, in its place. The same words again add nothing. Pure. */
export function withNote(note: string | null | undefined, said: string, day: string, corrects = false): { note: string; changed: boolean; corrected: boolean } {
  const lines = noteLines(note);
  const has = (l: string) => l === said || l.endsWith(`: ${said}`);
  const line = `${day}: ${said}`;
  if (corrects && lines.length) return has(lines[lines.length - 1]) ? { note: lines.join("\n"), changed: false, corrected: false } : { note: [...lines.slice(0, -1), line].join("\n"), changed: true, corrected: true };
  if (lines.some(has)) return { note: lines.join("\n"), changed: false, corrected: false };
  return { note: [...lines, line].join("\n"), changed: true, corrected: false };
}

/** The step with the soonest date still to do, or null. Pure. */
export const nextDated = (c: Closing): ClosingStep | null =>
  left(c).filter((s) => !!s.dueOn).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!))[0] ?? null;

/** The task's title for a closing of this deal. Pure. */
export const titleFor = (dealTitle: string) => `${CLOSING_TITLE_PREFIX}${dealTitle}`.slice(0, 512);

/**
 * Every closing on file, each with where its deal stands today and the deal's name as it is
 * now (a deal renamed is not listed under its old name). Read from the closing's own rows
 * (closingStore.ts), each with its task (a task taken off his list takes its closing with it).
 * A failed read is always thrown (G8, 10-17): it is never "none", which a caller would say as a
 * fact or answer by opening a second one. Only those of `filter` (the closing contract's: a deal's, dealId) and `where` (one
 * by its #id) when given, and only their own deals read (the whole-account reads, 10-23).
 */
export async function closings(businessId: number, filter: Record<string, unknown> = {}, opts: { where?: SQL[] } = {}): Promise<OpenClosing[]> {
  const recs = await closingRecords(businessId, filter, opts);
  if (!recs.length) return [];
  const tasks = new Map((await tasksByIds(businessId, recs.map((r) => r.taskId))).filter((t) => t.removedAt == null).map((t) => [t.id, t] as const));
  const read = recs.filter((r) => tasks.has(r.taskId)).map((r) => {
    const t = tasks.get(r.taskId)!;
    const c: Closing = { dealId: r.dealId, dealTitle: r.dealTitle, kind: r.kind, steps: structuredClone(r.steps), ...(r.endedOn ? { ended: r.endedOn } : {}), ...(r.endedWhy ? { endedWhy: r.endedWhy } : {}) };
    // Finished is read from the steps themselves as well as the task's status: one closing, one answer.
    const finished = t.status === "done" || !!c.ended || (c.steps.length > 0 && c.steps.every((s) => s.done));
    return { ...c, taskId: r.taskId, closed: finished, record: structuredClone(r), taskStatus: String(t.status) };
  });
  if (!read.length) return [];
  // The deals of these closings by their #ids, left out as the deals' list leaves them out (listDeals: archived or deleted): "gone".
  const deals = (await dealRowsOf(businessId, {}, [inList(dealsTable.id, Array.from(new Set(read.map((c) => c.dealId))))]))
    .filter((d) => dealInBook(d));
  const byId = new Map(deals.map((d) => [d.id, d] as const));
  return read.map((c) => {
    const d = byId.get(c.dealId);
    const dealState: DealState = !d ? "gone" : d.stage === "lost" ? "lost" : isWonStage(d.stage) ? "won" : "open";
    return { ...c, dealTitle: d?.title ?? c.dealTitle, dealState };
  });
}

/**
 * A CLOSING WRITTEN BACK, WITH ITS TASK, AS ONE CHANGE (G3.5 R3): the closing's rows through its stores, only if it is still
 * at the version read (closingStore.ts saveClosing); then its task: the summary, the title and the deal it is on when the
 * deal changed, and its status by the task's own doors (done once every step is done or it is ended, through completeTask;
 * open again through reopenTask). All in one transaction. False: another write came first, nothing was written.
 * `keepTime`: a write that is no news about the closing (its deal renamed) keeps the task's time.
 */
export async function writeClosing(businessId: number, c: OpenClosing, next: Closing, ctx: { op: string; said?: string; who: TaskDoneBy; keepTime?: boolean }): Promise<boolean> {
  return inOneTransaction(businessId, async () => {
    const saved = await saveClosing(businessId, c.record, { steps: next.steps, endedOn: next.ended, endedWhy: next.endedWhy, dealId: next.dealId, dealTitle: next.dealTitle }, { op: ctx.op, said: ctx.said });
    if (!saved.ok) return false;
    const moved = next.dealTitle !== c.record.dealTitle || next.dealId !== c.record.dealId;
    const values = {
      ...(ctx.keepTime ? {} : { description: closingSummary(next) }),
      ...(moved ? { title: titleFor(next.dealTitle), ...dealValues({ id: next.dealId, title: next.dealTitle }) } : {}),
    };
    if (Object.keys(values).length) {
      const [t] = ctx.keepTime ? await tasksByIds(businessId, [c.taskId]) : [];
      await writeTask(businessId, c.taskId, values, { op: ctx.op, ...(t?.updatedAt ? { columns: { updatedAt: t.updatedAt } } : {}) });
    }
    const finished = !!next.ended || (next.steps.length > 0 && next.steps.every((s) => s.done));
    if (finished && c.taskStatus !== "done") await completeTask(businessId, c.taskId, ctx.who, { trade: true, said: ctx.said });
    else if (!finished && c.taskStatus === "done") await reopenTask(businessId, c.taskId);
    return true;
  });
}

/** The closing's facts as a reader holds them, without what was read with them. Pure. */
export const factsOf = (c: OpenClosing): Closing => ({ dealId: c.dealId, dealTitle: c.dealTitle, kind: c.kind, steps: c.steps, ...(c.ended ? { ended: c.ended } : {}), ...(c.endedWhy ? { endedWhy: c.endedWhy } : {}) });

/**
 * THE CLOSING'S ROW ON HIS LIST FOLLOWS THE DEAL'S NAME (Bug 232). The row is titled with the
 * deal's name as it was when the closing opened; lists and replies already read the name as
 * it is now, but the row itself (his list, Today) kept the old one. Every closing of the deal,
 * open or finished: the task's title and the deal's title kept on the closing. Returns how many changed.
 * The title is display only: it is set again when the deal's name kept on the closing changed, never by reading it.
 */
export async function closingRenamed(businessId: number, dealId: number, dealTitle: string): Promise<number> {
  let changed = 0;
  // Twice at most: a closing somebody else wrote between the read and the write (a step marked done
  // from chat while the Deals page renames) is read again, never written over.
  for (let pass = 0, lost = true; pass < 2 && lost; pass++) {
    lost = false;
    for (const c of await closings(businessId)) {
      if (c.dealId !== dealId || c.record.dealTitle === dealTitle) continue;
      // Only the name is written: the steps stay as they are, and so does the row's time (a closing finished long ago
      // is not "finished this week").
      if (await writeClosing(businessId, c, { ...factsOf(c), dealTitle }, { op: "rename", who: "owner", keepTime: true })) changed++;
      else lost = true;
    }
    // Lost twice: the row keeps its old name until the name is said again (the deal's update op with its title repairs it). Logged, never silent.
    if (lost && pass === 1) console.error(`[closing] rename: a closing of deal ${dealId} was written by something else twice; its row keeps the old name`);
  }
  return changed;
}

/** What a closing's deal state means for him, as a few words after its name; empty for an open deal. Pure. */
export const dealNote = (state: DealState): string =>
  state === "lost" ? "its deal is marked lost" : state === "gone" ? "its deal is archived or no longer on file" : state === "won" ? "its deal is marked won" : "";

/** The row on his list under the closing's title: what is left and what is next. Pure. */
export function closingSummary(c: Closing): string {
  if (c.ended) return `ended ${sayDay(c.ended)}${c.endedWhy ? `: ${c.endedWhy}` : ""}.`;
  const rest = left(c).length;
  const next = nextDated(c);
  return `${rest ? `${rest} of ${c.steps.length} steps left` : "every step done"}${next ? `; next: ${next.name}, ${sayDay(next.dueOn!)}` : ""}.`;
}

export const whatIsLeft = (c: Closing) => c.steps.filter((s) => !s.done).map(sayStep);

/**
 * The step a name means: the step so named (the same after case and spacing), nothing else. A name
 * that is only part of a step's name is not matched (rule 14, 10-16): the step's whole name comes
 * back in the list he and Claude read, and Claude passes it as written. Pure.
 */
export function findStep(steps: ClosingStep[], name: string): { step: ClosingStep } | null {
  const exact = steps.find((x) => key(x.name) === key(name));
  return exact ? { step: exact } : null;
}

// ── a step's note given before the closing is open ────────────────────────────────────────────

/**
 * A NOTE ON A CLOSING STEP, GIVEN WITH NO CLOSING OPEN, IS KEPT ON THE DEAL (Bug 502; the owner's own test, 10-09:
 * two notes on a closing's steps were answered "no closing is open and nothing was changed"; his choice: keep them
 * on the deal, and move them onto the step when a closing opens). One line a note in the deal's own notes, under a
 * prefix of ours; nothing else of the call is kept (a step cannot be done or dated with no closing).
 */
export const KEPT_NOTE = "For the closing, ";
/** The kept lines of a deal's notes: each with its step, its note and the day it was said. Pure. */
export function keptNotes(notes: string | null | undefined): Array<{ line: string; step: string; note: string; day: string }> {
  return String(notes ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith(KEPT_NOTE)).flatMap((line) => {
    const m = /^(.+?): (.+) \(said (.+)\)$/.exec(line.slice(KEPT_NOTE.length));
    return m ? [{ line, step: m[1], note: m[2], day: m[3] }] : [];
  });
}
/** The kept notes put onto the steps they name; what moved, what no step of this closing is named for, and the deal's notes without the moved lines. Pure (the steps are changed in place). */
export function movedOntoSteps(notes: string | null | undefined, steps: ClosingStep[]): { said: string[]; left: string[]; notes: string } {
  const said: string[] = [], left: string[] = [], gone = new Set<string>();
  for (const k of keptNotes(notes)) {
    const hit = findStep(steps, k.step);
    if (!hit) { left.push(`${k.step}: ${k.note}`); continue; }
    hit.step.note = withNote(hit.step.note, k.note, k.day).note;
    said.push(`${hit.step.name}: ${k.note}`);
    gone.add(k.line);
  }
  return { said, left, notes: String(notes ?? "").split("\n").filter((l) => !gone.has(l.trim())).join("\n") };
}
// ── Who each step waits on ────────────────────────────────────────────────────────────────

/** Every open step across the open closings, grouped by who it waits on (a name alone when no role was given), each group soonest first. Pure. */
export function waitingOn(open: Closing[]): Array<{ on: string; steps: Array<{ deal: string; step: ClosingStep }> }> {
  const groups = new Map<string, Array<{ deal: string; step: ClosingStep }>>();
  for (const c of open) {
    for (const s of left(c)) {
      const on = s.waitsOn ?? (s.who ? s.who : "nobody named");
      groups.set(on, [...(groups.get(on) ?? []), { deal: c.dealTitle, step: s }]);
    }
  }
  const soonest = (rows: Array<{ step: ClosingStep }>) => rows.map((r) => /* rule4-ok: a sort key only, never said or stored */ r.step.dueOn ?? "9999").sort()[0];
  return Array.from(groups, ([on, steps]) => ({ on, steps: steps.sort((a, b) => (/* rule4-ok: a sort key only, never said or stored */ a.step.dueOn ?? "9999").localeCompare(b.step.dueOn ?? "9999")) }))
    // What waits on him first; then whoever has the soonest date.
    .sort((a, b) => (a.on === "me" ? -1 : b.on === "me" ? 1 : soonest(a.steps).localeCompare(soonest(b.steps))));
}

// ── Today ────────────────────────────────────────────────────────────────────────

type ClosingGap = { key: string; priority: "overdue" | "aging"; count: number; said: string; names: string[]; next: { tool: string; say: string; press?: string; label?: string } };

/**
 * Counted from the closings still his to work (not finished, not ended, the deal not lost or
 * gone): steps whose date has passed and are not done; and steps whose date is inside the next
 * COMING_DAYS days. Pure.
 */
export function closingGapsFrom(all: Array<Closing & { closed: boolean; dealState?: DealState }>, today: string): ClosingGap[] {
  const open = all.filter(isLive);
  const rows = open.flatMap((c) => left(c).filter((s) => !!s.dueOn).map((s) => ({ c, s })));
  const until = shiftDay(today, COMING_DAYS);
  const late = rows.filter(({ s }) => s.dueOn! < today).sort((a, b) => a.s.dueOn!.localeCompare(b.s.dueOn!));
  const coming = rows.filter(({ s }) => s.dueOn! >= today && s.dueOn! <= until).sort((a, b) => a.s.dueOn!.localeCompare(b.s.dueOn!));
  // rule4-ok: who a step waits on, by name when he named the person, else by role: one fact said as finely as it is kept
  const name = ({ c, s }: { c: Closing; s: ClosingStep }) => `${c.dealTitle}: ${s.name} (${sayDay(s.dueOn!)}${s.who || s.waitsOn ? `, waiting on ${s.who ?? sayOn(s.waitsOn!)}` : ""})`;
  const out: ClosingGap[] = [];
  if (late.length) {
    out.push({
      key: "closing-step-past-its-date", priority: "overdue", count: late.length, names: late.map(name),
      said: `${late.length} closing step${late.length === 1 ? " is" : "s are"} past ${late.length === 1 ? "its" : "their"} date and not done: ${late.map(name).join("; ")}.`,
      next: { tool: "query_records", say: forClaude("change_record kind closing op update on the closing's #id, with done or dates by each step's #id, records each one as he gives it."), press: "Who am I waiting on?", label: "Who is it waiting on" },
    });
  }
  // AN OPEN CLOSING WITH NO DATE ON ANY STEP IS SAID AS EXACTLY THAT (the owner, 10-09: "If it doesn't exist, it
  // doesn't exist. Say so."; a purchase under contract had 37 of 39 steps open and none dated, so nothing could
  // be counted late and the briefing said nothing of it). The deal is named; nothing is called late.
  const undated = open.filter((c) => left(c).length > 0 && !left(c).some((s) => !!s.dueOn));
  if (undated.length) {
    const each = undated.map((c) => `${c.dealTitle}: ${left(c).length} of ${c.steps.length} steps open, none has a date`);
    out.push({
      key: "closing-no-dates", priority: "aging", count: undated.length, names: undated.map((c) => c.dealTitle),
      said: `${undated.length} open closing${undated.length === 1 ? " has" : "s have"} no date on any step, so nothing on ${undated.length === 1 ? "it" : "them"} can be called late or on time: ${each.join("; ")}.`,
      next: { tool: "query_records", say: forClaude("Never work a step's date out: a day goes on a step only when he gives one."), press: "Which closings have no dates on their steps?", label: "Closings with no dates" },
    });
  }
  if (coming.length) {
    out.push({
      key: "closing-date-coming", priority: "aging", count: coming.length, names: coming.map(name),
      said: `${coming.length} closing date${coming.length === 1 ? " is" : "s are"} within ${COMING_DAYS} days: ${coming.map(name).join("; ")}.`,
      next: { tool: "query_records", say: forClaude("change_record kind closing op update on the closing's #id, with done by each step's #id, records each one as he says it is done."), press: "What closings are open?", label: "Open closings" },
    });
  }
  return out;
}

/** A failed read is thrown to the caller, never handed back as no gaps (G8, 10-17). */
export async function closingGaps(businessId: number, today: string): Promise<ClosingGap[]> {
  return closingGapsFrom(await closings(businessId), today);
}
