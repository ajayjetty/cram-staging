/**
 * FROM AGREED TERMS TO KEYS, AS OPS OF THE CLOSING'S DESCRIPTION (New feature 65; rebuilt on the descriptions, 10-18). A
 * closing is opened for a deal (op start: the steps of a lease or a sale, his own added, the standard ones that do not apply
 * dropped), and moved (op update: each step done, back to do, its day due or done, who it waits on, his notes, his files
 * that show it came in; steps added or dropped; the closing ended). A step is named by its own #id (query_records kind
 * closing view one lists them); a step added in the same call by the name he gave it. The closing and its task are written
 * through their stores on the version read (closingRules.ts writeClosing). A closing changes nothing on its deal (the deal's
 * own ops close it). Nothing is sent to anyone.
 *
 * Closings were partly touched by the deals' rebuild: a deal marked lost ends its open closings there (dealOps.ts closeDeal);
 * a deal's new name reaches its closings there too. Neither is done again here.
 */
import { optionalRead } from "../../../notRead";
import { resultLine } from "../../../sendResult";
import { stageAfter } from "../../../../shared/dealStage";
import { isEndedStage } from "../../../../shared/dealStage";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { personOf } from "../../../personMatch";
import { eq } from "drizzle-orm";
import { closingRecords as closingRecordsTable } from "../../../../drizzle/schema";
import { getBusinessById, getBusinessDocumentOf } from "../../../db";
import { createTask } from "../../../taskStore";
import { dealValues } from "../../../taskTies";
import { CLOSING, CLOSING_STEP, WAITS_ON, type WaitsOn } from "./closing";
import { dealRec } from "./dealWrites";
import { insertClosing } from "../closingStore";
import { leaseDraftedOn } from "../dealStages";
import {
  closingKindOf, closingSummary, closings, dealNote, factsOf, left, movedOntoSteps, nextDated, noteDay, noteLines, sayDay, sayOn, sayStep,
  standardSteps, titleFor, todayIn, whatIsLeft, withNote, writeClosing, findStep, type Closing, type ClosingStep, type OpenClosing,
} from "../closingRules";
import { isOwed, type ExchangeItem } from "../exchangeRules";
import { safeZone } from "../../../timezone";
import { dealInBook } from "./deal";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const key = (s: string) => s.trim().toLowerCase();
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });

async function tzOf(businessId: number): Promise<string> {
  return safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | undefined)?.timezone);
}
/** The closings of one deal, or the one closing of a #id (the whole-account reads, 10-23: never every closing of the account). */
async function allClosings(businessId: number, of: { dealId: number } | { id: number }): Promise<OpenClosing[]> {
  try { return "dealId" in of ? await closings(businessId, { dealId: [of.dealId] }) : await closings(businessId, {}, { where: [eq(closingRecordsTable.id, of.id)] }); }
  catch { return refuse("I could not read the closings just now, so nothing was changed. Try again in a moment."); }
}
async function closingRowNow(businessId: number, recordId: number, fallback: RecordRow): Promise<RecordRow> {
  const { CLOSING_STORE } = await import("./index");
  const p = await CLOSING_STORE.get(businessId, recordId);
  return p ? rowOfProjection(CLOSING, p) : fallback;
}

/** Who a step waits on, as the role they hold on a deal (for what moves between the parties). */
const ON_ROLE: Partial<Record<WaitsOn, string>> = {
  landlord: "landlord", tenant: "tenant", buyer: "buyer", seller: "seller", attorney: "attorney", lender: "lender",
  "title or escrow": "title", city: "city", vendor: "vendor", "other broker": "co_broker",
};

// ── Opening a closing ────────────────────────────────────────────────────────────

/** His own steps, kept only when he said them (provenance on the step's name: stated ["name"] when he named his own steps). */
const START_PROVENANCE = provenanceForm([[CLOSING_STEP as unknown as EntityContract, ["name"]]]);
const START_FORM = {
  add: z.array(z.string().trim().min(1).max(120)).optional().describe("His own steps, in his words."),
  drop: z.array(z.string().trim().min(1).max(120)).optional().describe("Standard steps that do not apply, by their names as the standard list writes them."),
  ...START_PROVENANCE.shape,
};

/**
 * THE CLOSING FOR ONE DEAL (op start): the steps of a lease or a sale, each with who it usually waits on, his own added and
 * the standard ones he drops left off; a lease already drafted (their agreement read, or the deal at its lease step) is done;
 * notes he gave for its steps before it was open go onto them. One open closing a deal. The deal is not changed.
 */
async function start(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const tz = await tzOf(businessId);
  // His own steps are kept only when he said them; steps passed and not stated are asked back, the standard ones stand.
  const gated = gateSaid(START_PROVENANCE, { name: rawPatch.add, stated: rawPatch.stated, inferred: rawPatch.inferred }, [], "change_record op update on the closing with add keeps those steps, on his word.");
  const { stated: _s, inferred: _i, ...rest } = rawPatch;
  const patch: Patch = { ...rest, ...(gated.patch.name !== undefined ? { add: gated.patch.name } : { add: undefined }) };
  const asked = gated.asked;
  const d = await dealRec(businessId, inputId(patch.dealId, "dealId"));
  if (!d || !dealInBook(d)) refuse(`There is no deal #${patch.dealId} in the book. Nothing was started.`);
  const deal = d!;
  const kind = closingKindOf(deal.kind);
  if (!kind) refuse(`**${deal.title}** is a management engagement: there is nothing to close on it. Nothing was started.`);
  if (isEndedStage(deal.stage)) refuse(`**${deal.title}** is already marked ${deal.stage}. Nothing was started.`);
  // THE CLOSING IDENTITY RULE (closingIdentity.ts; RC1, the owner 10-23): a closing is its deal; one open closing per deal.
  const open = (await import("../closingIdentity")).openClosingOf(await allClosings(businessId, { dealId: deal.id }), deal.id);
  if (open) refuse([`The closing for **${deal.title}** is already open (closing #${open.record.recordId}); nothing new was started. What is left:`, ...whatIsLeft(open)].join("\n"));
  const standard = standardSteps(kind!);
  const gone = new Set<ClosingStep>();
  const notDropped: string[] = [];
  for (const name of (patch.drop as string[] | undefined) ?? []) {
    const hit = findStep(standard, name);
    if (hit) gone.add(hit.step); else notDropped.push(name);
  }
  const own: ClosingStep[] = [];
  for (const name of (patch.add as string[] | undefined) ?? []) {
    if (standard.some((x) => key(x.name) === key(name)) || own.some((x) => key(x.name) === key(name))) continue;
    own.push({ name, done: false });
  }
  const steps = [...standard.filter((x) => !gone.has(x)), ...own];
  if (!steps.length) refuse(`That would open a closing for **${deal.title}** with no steps on it. Nothing was started: keep at least one step, or add one of your own.`);
  // The lease already drafted, from the deal's own record: their agreement read against the agreed terms, or its lease step.
  const drafted = kind === "lease" ? leaseDraftedOn(deal.kind, deal.stageTrack) : null;
  const draftStep = drafted ? steps.find((x) => x === standard[0]) : undefined;
  if (drafted && draftStep) {
    const at = new Date(drafted.read?.at ?? "");
    const day = todayIn(tz, Number.isNaN(at.getTime()) ? new Date() : at);
    draftStep.done = true;
    draftStep.doneOn = day;
    if (drafted.read) draftStep.files = [{ id: drafted.read.uploadId, name: drafted.read.fileName || `upload #${drafted.read.uploadId}`, on: day }];
  }
  // Notes he gave for its steps before the closing was open (kept on the deal under our own mark) go onto them now.
  const moved = movedOntoSteps(deal.notes, steps);
  const closing: Closing = { dealId: deal.id, dealTitle: deal.title, kind: kind!, steps };
  const made = await insertClosing(businessId, async () => (await createTask(businessId, {
    title: titleFor(deal.title), description: closingSummary(closing), status: "pending", recordKind: "closing", ...dealValues({ id: deal.id, title: deal.title }),
  }, { op: "start", said: ctx.reason })).id, { dealId: deal.id, dealTitle: deal.title, kind: kind!, steps });
  if (moved.said.length) {
    const { writeDeal } = await import("./dealWrites");
    await writeDeal(businessId, deal, { notes: moved.notes || null }, "kept_notes_moved", { undo: "his", domain: true, said: ctx.reason });
  }
  // THE CLOSING STARTED MOVES THE ONE STAGE (L29, shared/dealStage.ts stageAfter "closing"), forward only, in this change set.
  const toClosing = stageAfter(deal.kind, deal.stage, "closing");
  if (toClosing) {
    const { writeDeal } = await import("./dealWrites");
    const now = (await dealRec(businessId, deal.id)) ?? deal;
    await writeDeal(businessId, now, { stage: toClosing }, "follows", { undo: "his", domain: true, said: ctx.reason });
  }
  const after = await closingRowNow(businessId, made.recordId, EMPTY(deal.title));
  // WHAT IS ON FILE (rule 5): the steps as read back after the write.
  const opened = (await allClosings(businessId, { id: made.recordId })).find((x) => x.record.recordId === made.recordId);
  if (!opened) refuse(`The closing for ${deal.title} could not be read back after it was saved, so it is not said as open.`);
  const said = [
    `The closing for **${deal.title}** is open (closing #${made.recordId}): the steps of a ${opened!.kind === "lease" ? "lease" : "sale"}, each with who it usually waits on. It stays on your list until the last one is done.`,
    ...opened!.steps.map((s) => `${sayStep(s)} (#${s.rowId})`),
    ...(drafted && draftStep ? [drafted.read ? `"${draftStep.name}" is done: their draft, ${drafted.read.fileName || `upload #${drafted.read.uploadId}`}, was read against the agreed terms.` : `"${draftStep.name}" is done: the deal is at ${drafted.stage} on its stages.`] : []),
    ...(notDropped.length ? [`Not one of the standard steps, so nothing was dropped for: ${notDropped.join("; ")}.`] : []),
    ...(moved.said.length ? [`Notes you gave before this closing was open are on their steps now: ${moved.said.join("; ")}.`] : []),
    ...(moved.left.length ? [`Kept on the deal, as no step of this closing has that name: ${moved.left.join("; ")}.`] : []),
    toClosing ? `**${deal.title}** is at closing now.` : "",
    ...(asked ? ["", asked] : []),
    "",
    resultLine({ closing: { closingId: made.recordId } }, [{ job: "change_a_record", kind: "closing", ids: { targetId: made.recordId }, args: { op: "update" } }]),
  ].join("\n");
  return { before: EMPTY(after.label), after, changed: [{ field: "kind", after: kind! }], said };
}

// ── Moving a closing ─────────────────────────────────────────────────────────────

/** A step: its #id, or the name of a step added in this same call. */
const STEP = z.union([z.number().int().positive(), z.string().trim().min(1).max(120)]).describe("The step's #id; a step added in this same call by its name.");
const DAY = (CLOSING_STEP.updateShape as Record<string, z.ZodTypeAny>).dueOn;
const UPDATE_FORM = {
  done: z.array(STEP).optional().describe("Steps done (today, unless doneOn or dates gives the day)."),
  undone: z.array(STEP).optional().describe("Steps back to do."),
  add: z.array(z.string().trim().min(1).max(120)).optional().describe("New steps, in his words."),
  drop: z.array(STEP).optional().describe("Steps that do not apply (kept, marked dropped)."),
  dates: z.array(z.object({ step: STEP, on: DAY })).optional().describe("A step's due day, YYYY-MM-DD: ONE day he said, never a rule worked out (a rule goes in notes)."),
  doneOn: z.array(z.object({ step: STEP, on: DAY })).optional().describe("The day a step was DONE, when he gave it ('signed May 17')."),
  waits: z.array(z.object({
    step: STEP, on: z.enum(WAITS_ON).optional(),
    contactId: z.number().int().positive().optional().describe("The person it waits on, by contact #id."),
    who: z.string().trim().min(1).max(160).optional().describe("Or the person's name EXACTLY as said: matched to his contacts by email or phone, else by the whole name (several or a different number asked about), else added."),
    email: z.string().trim().max(320).optional().describe("Their email, as said."),
    phone: z.string().trim().max(40).optional().describe("Their number, as said."),
    samePerson: z.boolean().optional().describe("Only on his word: true when he says they are the one of that name on file, false when someone new."),
  }).strict()).optional().describe(`Who a step waits on: one of ${WAITS_ON.join(", ")}; the person by contactId or named (who).`),
  notes: z.array(z.object({ step: STEP, note: z.string().trim().min(1), corrects: z.boolean().optional() })).optional().describe("A note on a step, VERBATIM; corrects true ONLY when he corrects its last note."),
  files: z.array(z.object({ step: STEP, fileId: z.number().int().positive() })).optional().describe("His upload that shows a step came in, by its #id: the step is received on the day the file came."),
  end: z.boolean().optional().describe("true when he says the closing is over with steps still to do."),
  why: z.string().trim().min(1).optional().describe("Why it ended, VERBATIM."),
};

/**
 * WHAT MOVED ON A CLOSING'S STEPS BETWEEN TWO READS (rule 5): each step added or dropped, done or back to do, its due day,
 * who it waits on, its note and its files, as read after the save. Pure.
 */
function stepsMoved(was: ClosingStep[], now: ClosingStep[]): string[] {
  const out: string[] = [];
  const byId = new Map(was.filter((x) => x.rowId != null).map((x) => [x.rowId!, x] as const));
  for (const st of now) {
    const b = st.rowId != null ? byId.get(st.rowId) : undefined;
    if (!b) { out.push(`added: ${st.name}`); continue; }
    if (st.done !== b.done) out.push(st.done ? `done: ${st.name}${st.doneOn ? ` (${sayDay(st.doneOn)})` : ""}` : `back to do: ${st.name}`);
    else if (st.done && st.doneOn !== b.doneOn && st.doneOn) out.push(`${st.name}: done ${sayDay(st.doneOn)}`);
    if (st.dueOn !== b.dueOn) out.push(st.dueOn ? `${st.name}: due ${sayDay(st.dueOn)}` : `${st.name}: no due day`);
    // rule4-ok: who a step waits on, by name when he named the person, else by role: one fact said as finely as it is kept
    if (st.waitsOn !== b.waitsOn || st.who !== b.who) out.push(`${st.name}: waits on ${st.who ?? st.waitsOn ?? "nobody named"}`);
    if (st.note !== b.note && st.note) out.push(`${st.name}: noted ${st.note}`);
    if ((st.files?.length ?? 0) !== (b.files?.length ?? 0)) out.push(`${st.name}: ${st.files?.length ?? 0} file${(st.files?.length ?? 0) === 1 ? "" : "s"}`);
  }
  const ids = new Set(now.map((x) => x.rowId));
  for (const b of was) if (b.rowId != null && !ids.has(b.rowId)) out.push(`dropped: ${b.name}`);
  return out;
}

/**
 * WHAT HE SAYS OF A CLOSING (op update): each step done (on the day he gave, else today), back to do, its due day, who it
 * waits on, a note (added under the others, or in place of the last when he corrects it), his file that shows it came in; a
 * step added or dropped; the closing ended. A step that waits on a person he named is what they owe between the parties; a
 * step done is no longer owed there. The last step done takes it off his list; the deal is not closed by it.
 */
async function update(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const tz = await tzOf(businessId);
  const today = todayIn(tz);
  const c = (row?.id != null ? await allClosings(businessId, { id: row.id }) : []).find((x) => x.record.recordId === row?.id) ?? refuse("That closing is not on file. Nothing was changed.");
  if (c.ended) refuse(`The closing for ${c.dealTitle} was ended on ${sayDay(c.ended)}${c.endedWhy ? ` (${c.endedWhy})` : ""}. Nothing was changed. If the deal is on again, start its closing again.`);
  /** The steps as read before any change, to say what moved from the read after the save (rule 5). */
  const stepsWere = JSON.parse(JSON.stringify(c.steps)) as ClosingStep[];
  const other = (await allClosings(businessId, { dealId: c.dealId })).find((x) => !x.closed && x.dealId === c.dealId && x.record.recordId !== c.record.recordId);
  if (c.closed && other && (patch.undone as unknown[] | undefined)?.length) refuse(`${c.dealTitle} has another closing open (closing #${other.record.recordId}), and a deal has one. Nothing was changed: make the change on closing #${other.record.recordId}.`);
  // The people the steps wait on, matched before anything is written: a question asks, and nothing is changed.
  type Wait = { step: number | string; on?: WaitsOn; contactId?: number; who?: string; email?: string; phone?: string; samePerson?: boolean };
  const waitsIn = (patch.waits as Wait[] | undefined) ?? [];
  const people = new Map<Wait, { id: number; name: string }>();
  for (const w of waitsIn) {
    if (w.contactId != null) {
      const { CONTACT_STORE } = await import("../../../entities/horizontal");
      const p = await CONTACT_STORE.get(businessId, w.contactId);
      if (!p || p.facts.removedAt != null) refuse(`There is no contact #${w.contactId}. Nothing was changed.`);
      people.set(w, { id: p!.id, name: p!.label });
    } else if (w.who) {
      const who = await personOf(businessId, { name: w.who, ...(w.email ? { email: w.email } : {}), ...(w.phone ? { phone: w.phone } : {}), ...(w.samePerson != null ? { samePerson: w.samePerson } : {}) }, ctx.reason, { again: "op update again, that wait", idField: "contactId" });
      if ("ask" in who) refuse(who.ask);
      people.set(w, who as { id: number; name: string });
    }
  }
  const did: string[] = [];
  const added = new Map<string, ClosingStep>();
  for (const name of (patch.add as string[] | undefined) ?? []) {
    if (c.steps.some((x) => key(x.name) === key(name))) continue;
    const st: ClosingStep = { name, done: false };
    c.steps.push(st);
    added.set(key(name), st);
    did.push(`added: ${name}`);
  }
  const unknown: string[] = [];
  /** A step by its #id, or one added in this call by its name; unknown said back. */
  const find = (ref: number | string): ClosingStep | undefined => {
    const st = typeof ref === "number" ? c.steps.find((x) => x.rowId === ref) : added.get(key(ref));
    if (!st) unknown.push(typeof ref === "number" ? `#${ref}` : `"${ref}"`);
    return st;
  };
  const leftOut: string[] = [];
  type DayRef = { step: number | string; on: string };
  for (const d of (patch.doneOn as DayRef[] | undefined) ?? []) {
    const st = find(d.step);
    if (!st) continue;
    if (!st.done) { st.done = true; st.doneOn = d.on; did.push(`done: ${st.name} (${sayDay(d.on)})`); }
    else if (st.doneOn !== d.on) { st.doneOn = d.on; did.push(`${st.name}: done ${sayDay(d.on)}`); }
  }
  // A step marked done in this call with a day in `dates` that is today or before is done on that day, not due on it.
  const marked = new Set(((patch.done as Array<number | string> | undefined) ?? []).map((r) => (typeof r === "number" ? c.steps.find((x) => x.rowId === r) : added.get(key(r)))).filter((x): x is ClosingStep => !!x));
  const doneNow = new Map<ClosingStep, string>();
  for (const d of (patch.dates as DayRef[] | undefined) ?? []) {
    const st = typeof d.step === "number" ? c.steps.find((x) => x.rowId === d.step) : added.get(key(d.step));
    if (st && d.on <= today && marked.has(st) && !st.done) doneNow.set(st, d.on);
  }
  for (const ref of (patch.done as Array<number | string> | undefined) ?? []) {
    const st = find(ref);
    const on = st ? doneNow.get(st) : undefined;
    if (st && !st.done) { st.done = true; st.doneOn = on ?? today; did.push(on ? `done: ${st.name} (${sayDay(on)})` : `done: ${st.name}`); }
  }
  for (const f of (patch.files as Array<{ step: number | string; fileId: number }> | undefined) ?? []) {
    const st = find(f.step);
    if (!st) continue;
    let doc: { fileName: string; label?: string | null; createdAt?: Date | string | null } | undefined;
    try { doc = (await getBusinessDocumentOf(businessId, f.fileId)) as typeof doc; } catch { refuse(`Your upload #${f.fileId} could not be read just now. Nothing was changed.`); }
    if (!doc) { leftOut.push(`a file for "${st.name}" (no upload of yours is #${f.fileId})`); continue; }
    const name = doc.label || doc.fileName;
    const on = doc.createdAt ? todayIn(tz, new Date(doc.createdAt)) : today;
    const already = (st.files ?? []).some((x) => x.id === f.fileId);
    st.files = [...(st.files ?? []).filter((x) => x.id !== f.fileId), { id: f.fileId, name, on }];
    if (!st.done) { st.done = true; st.doneOn = on; did.push(`received: ${st.name} (${name}, ${sayDay(on)})`); }
    else if (!already) did.push(`${st.name}: ${name} filed with it`);
  }
  for (const ref of (patch.undone as Array<number | string> | undefined) ?? []) {
    const st = find(ref);
    if (st?.done) { st.done = false; delete st.doneOn; did.push(`back to do: ${st.name}`); }
  }
  for (const d of (patch.dates as DayRef[] | undefined) ?? []) {
    const st = find(d.step);
    if (!st || doneNow.get(st) === d.on) continue;
    if (st.dueOn !== d.on) { st.dueOn = d.on; did.push(`${st.name}: due ${sayDay(d.on)}`); }
  }
  for (const w of waitsIn) {
    const st = find(w.step);
    const person = people.get(w);
    if (!st || (!w.on && !person)) continue;
    if ((w.on && st.waitsOn !== w.on) || (person && (st.who !== person.name || st.whoContactId !== person.id))) {
      if (w.on) st.waitsOn = w.on;
      // The person by their contact's #id, LINKED WHEN HE NAMES THEM (RC1), their name read through it.
      if (person) { st.who = person.name; st.whoContactId = person.id; } else if (w.on) { delete st.who; delete st.whoContactId; }
      did.push(`${st.name}: waiting on ${[st.who, st.waitsOn ? (st.who ? `(${sayOn(st.waitsOn)})` : sayOn(st.waitsOn)) : ""].filter(Boolean).join(" ")}`);
    }
  }
  for (const n of (patch.notes as Array<{ step: number | string; note: string; corrects?: boolean }> | undefined) ?? []) {
    const st = find(n.step);
    if (!st) continue;
    const next = withNote(st.note, n.note, noteDay(today), n.corrects === true);
    if (next.changed) { st.note = next.note; did.push(`${st.name}: ${next.corrected ? "its last note corrected" : "noted"}; its notes now: ${noteLines(st.note).join("; ")}`); }
  }
  for (const ref of (patch.drop as Array<number | string> | undefined) ?? []) {
    const st = find(ref);
    if (!st) continue;
    c.steps = c.steps.filter((x) => x !== st);
    did.push(`dropped: ${st.name}`);
  }
  const ending = patch.end === true;
  if (ending) { c.ended = today; if (typeof patch.why === "string") c.endedWhy = patch.why; did.push("ended"); }
  const notOn = unknown.length ? `Not a step of this closing, so not changed: ${Array.from(new Set(unknown)).join("; ")}.` : "";
  if (!did.length) refuse([`Nothing was changed on the closing for ${c.dealTitle}.`, notOn, leftOut.length ? `Left out: ${leftOut.join("; ")}.` : "", "Its steps:", ...c.steps.map((s) => `${sayStep(s)} (#${s.rowId})`)].filter(Boolean).join("\n"));
  const facts = factsOf(c);
  if (!facts.steps.length && !ending) refuse(`That would leave the closing for ${c.dealTitle} with no steps. Nothing was changed.\n${resultLine({ wouldLeaveNoSteps: true }, [{ job: "change_a_record", kind: "closing", args: { op: "update", end: true } }])}`);
  if (!(await writeClosing(businessId, c, facts, { op: "update", said: ctx.reason, who: "owner" }))) refuse(`The closing for ${c.dealTitle} was changed by something else at the same moment, so nothing was recorded. Say it again.`);
  // A step that waits on a person he named is what they owe between the parties; a step done is no longer owed there.
  const owedLines: string[] = [];
  const { addItem, itemCameBack } = await import("./exchangeOps");
  for (const w of waitsIn) {
    const st = typeof w.step === "number" ? facts.steps.find((x) => x.rowId === w.step) : facts.steps.find((x) => key(x.name) === key(String(w.step)));
    const person = people.get(w);
    if (!st || st.done || !st.who || !person || st.waitsOn === "me") continue;
    const role = st.waitsOn ? ON_ROLE[st.waitsOn] : undefined;
    try {
      await addItem(businessId, { dealId: c.dealId, contactId: person.id, ...(role ? { role } : {}), owes: st.name, owedBy: "them", ...(st.dueOn ? { dueOn: st.dueOn } : {}) }, ctx.reason);
      owedLines.push(`Kept between the parties: ${st.who} owes ${st.name}${st.dueOn ? ` by ${sayDay(st.dueOn)}` : ""}.`);
    } catch (e) {
      owedLines.push(`Not kept between the parties: ${st.who} owes ${st.name}${e instanceof RefusedWrite ? ` (${e.words})` : ""}.`);
    }
  }
  const settled: string[] = [];
  if (facts.steps.some((x) => x.done && x.doneOn && x.doneOn <= today)) {
    const { exchangesOf } = await import("../exchangeRules");
    const kept = (await exchangesOf(businessId).catch((e) => { optionalRead("what is owed between the parties", e); settled.push("What is owed between the parties could not be read just now, so nothing there was marked as come back."); return null; }))?.find((x) => x.dealId === c.dealId);
    for (const st of facts.steps.filter((x) => x.done && x.doneOn && x.doneOn <= today)) {
      for (const item of (kept?.items ?? []).filter((i: ExchangeItem) => isOwed(i) && i.by !== "me" && key(i.owes ?? "") === key(st.name) && i.rowId != null)) {
        const said = await itemCameBack(businessId, c.dealId, item.rowId!, st.doneOn, undefined, ctx.reason).catch((e: unknown) => (e instanceof RefusedWrite ? null : Promise.reject(e)));
        settled.push(said ? `Between the parties: ${item.who} no longer owes ${st.name} (done ${sayDay(st.doneOn!)}).` : `Between the parties: ${item.who} still shows as owing ${st.name}; it could not be marked as come back just now.`);
      }
    }
  }
  // WHAT IS ON FILE NOW (rule 5): the closing read back after the save, never the steps built from what was sent.
  const back = (await allClosings(businessId, { id: c.record.recordId })).find((x) => x.record.recordId === c.record.recordId);
  if (!back) refuse(`The closing for ${c.dealTitle} could not be read back after it was saved, so it is not said as changed.`);
  const kept = factsOf(back!);
  const moved = stepsMoved(stepsWere, back!.steps);
  const next = nextDated(kept);
  const allDone = kept.steps.length > 0 && kept.steps.every((x) => x.done);
  const dealLine = c.dealState === "won" ? "The deal is already marked won." : c.dealState === "lost" ? "The deal is marked lost." : c.dealState === "gone" ? "The deal is archived or no longer on file."
    : `The deal itself is still open.\n${resultLine({ dealOpen: { dealId: c.dealId } }, [{ job: "change_a_record", kind: "deal", ids: { targetId: c.dealId }, args: { op: "close", outcome: "won" } }])}`;
  const said = [
    `The closing for **${c.dealTitle}**, on file now: ${moved.join("; ") || "nothing new"}.`,
    notOn,
    leftOut.length ? `Left out: ${leftOut.join("; ")}.` : "",
    back!.ended ? `It is ended and off your list${back!.endedWhy ? ` (${back!.endedWhy})` : ""}; its steps are kept. The deal itself is not changed by this.`
      : allDone ? `Every step is done, so the closing is off your list. ${dealLine}`
        : `Left (${left(kept).length}): ${left(kept).map((x) => x.name).join("; ")}.`,
    !back!.ended && !allDone && next ? `Next by date: ${next.name}, ${sayDay(next.dueOn!)}${next.dueOn! < today ? " (that day has passed)" : ""}.` : "",
    !back!.ended && !allDone && dealNote(c.dealState) ? `Note: ${dealNote(c.dealState)}.` : "",
    ...owedLines, ...settled,
  ].filter(Boolean).join("\n");
  return { before: row!, after: await closingRowNow(businessId, c.record.recordId, row!), changed: [], said };
}

/**
 * WHAT IS OWED ON A DEAL IS A STEP OF ITS CLOSING (break 59): the step, by its #id on the deal's open closing, takes the day it
 * is due and who it waits on (the person's role on the deal). Returns the line to say, or why it was not tied.
 */
export async function stepOwedBy(businessId: number, dealId: number, stepId: number, item: ExchangeItem, dueOn: string | undefined, said: string): Promise<string> {
  const open = (await allClosings(businessId, { dealId })).filter((c) => !c.closed && c.dealId === dealId);
  const c = open.find((x) => x.steps.some((s) => s.rowId === stepId));
  if (!c) return `Not tied to a closing step: #${stepId} is no step of an open closing of this deal.`;
  const st = c.steps.find((s) => s.rowId === stepId)!;
  const on = (Object.entries(ON_ROLE).find(([, r]) => r === item.role)?.[0] as WaitsOn | undefined) ?? (item.role === "escrow" ? "title or escrow" : undefined); // party-pick-ok: a role name in a table of ours, no party
  if (dueOn) st.dueOn = dueOn;
  if (on) st.waitsOn = on;
  st.who = item.who;
  // The person by their contact's #id (RC1); an item kept with no contact names them only.
  if (item.contactId != null) st.whoContactId = item.contactId; else delete st.whoContactId;
  if (!(await writeClosing(businessId, c, factsOf(c), { op: "update", said, who: "owner" }))) return `Not tied to the closing step "${st.name}": the closing was changed by something else at the same moment.`;
  return `The closing's step "${st.name}" now says${dueOn ? ` due ${sayDay(dueOn)}` : ""}, waiting on ${item.who}.`;
}

/**
 * WHAT A #id PASSED FOR A CLOSING IS, WHEN IT IS NO CLOSING (the closing's door, notFound): a deal's #id with no closing open
 * is said plainly, and starting one offered; a step or a note for it is never kept anywhere else (rules 4 and 14). With a
 * closing open, its own #id is named. Null when the id is no deal either.
 */
export async function closingOfDealSaid(businessId: number, id: number): Promise<string | null> {
  const d = await dealRec(businessId, id);
  if (!d || !dealInBook(d)) return null;
  const open = (await allClosings(businessId, { dealId: d.id })).find((c) => !c.closed && c.dealId === d.id);
  if (open) return resultLine({ isDeal: { dealId: id }, openClosing: { closingId: open.record.recordId } }, [{ job: "change_a_record", kind: "closing", ids: { targetId: open.record.recordId } }]);
  return `No closing is open for **${d.title}**, so nothing was kept for its steps. Start its closing now? Then the step and the note go on it.\n${resultLine({ noOpenClosing: { dealId: d.id } }, [{ job: "change_a_record", kind: "closing", args: { op: "start", dealId: d.id } }, { job: "change_a_record", kind: "closing", args: { op: "update" } }])}`;
}

export const CLOSING_OPS: Record<string, OpSpec> = {
  start: {
    effect: "internal", creates: true, fields: ["dealId"], form: START_FORM, notOnCard: ["stated", "inferred"],
    describe: "the terms are agreed and the closing starts (dealId): the steps of a lease (lease drafted, comments back, each signature, deposit and first rent, insurance certificate, delivery and keys) or of a sale (purchase agreement, escrow, earnest money, title, inspections, each contingency removed, financing, closing documents, recorded, keys), his own added, standard ones dropped; the deal is not changed",
    example: { say: "we're agreed on Oakmead, start the closing", patch: { dealId: 41 } },
    run: (biz, _row, patch, ctx) => start(biz, patch, ctx),
  },
  update: {
    effect: "internal", form: UPDATE_FORM,
    describe: "a closing step is done, gets its date, waits on someone (the person by contactId or named), is noted, gets his file, is added or dropped (each step by its #id), or the closing is ended (end, why); the last step done takes it off his list, the deal is not closed by it. A note or a step for a deal with NO closing open is never kept elsewhere: say plainly no closing is open and offer to start one (op start)",
    example: { say: "the lease draft is due from their attorney Friday, and the tenant signed", patch: { dates: [{ step: 512, on: "2026-10-23" }], waits: [{ step: 512, on: "attorney" }], done: [514] } },
    run: update,
  },
};

