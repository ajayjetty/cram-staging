/**
 * A LEAD, ON ITS STORES (G3.5 R1, 10-17; entities/lead.ts is its contract).
 *
 * Each lead is a task on his list (its title, open or done) and one row in `leadRecords` keyed to that task, holding every
 * fact of the lead in its own typed column, with its steps, its notes and its agreement's terms as rows of their own. A
 * lead is FOUND by its row (by its task's #id, its deal's #id, its step), never by its task's title, and nothing here is
 * read back from JSON on the task.
 *
 * Every write goes through the lead's stores: checked against the contract, scoped to the business, the lead's version as
 * the guard (a write made on what was read before another is refused as stale, nothing written), one transaction with its
 * task: made together (createTask), renamed together, closed through the task's one door to done (completeTask, which
 * writes the one Done line), reopened through reopenTask. A read that fails throws: it is never "no leads".
 */
import type { Projection } from "../../entities/defineEntity";
import { RefusedWrite, type Written } from "../../entities/store";
import { inOneTransaction } from "../../tenant";
import { completeTask, createTask, reopenTask, tasksByIds, writeTask } from "../../taskStore";
import { dealValues, forValues } from "../../taskTies";
import type { TaskDoneBy } from "../../entities/horizontal/taskVocabulary";
import { LEAD, LEAD_STEPS, type LeadSource, type LeadStep } from "./entities/lead";
import { nullsStated } from "../../entities/stated";

export type { LeadSource, LeadStep } from "./entities/lead";

export type Lead = {
  dealId: number; client: string; contactId: number | null; company?: string; /** The company's contact, by its #id (RC1). */ companyContactId?: number | null; kind: string;
  need?: string; source?: LeadSource; referrer?: { name: string; contactId: number | null };
  step: LeadStep; openedOn: string; lastTouchOn: string;
  steps: Array<{ step: LeadStep; on: string }>;
  notes: Array<{ on: string; text: string }>;
  nextStep?: string; nextStepOn?: string;
  /** The next step's time on its day, HH:MM on his wall clock, when Claude passed one (Flow 3, row 2). */
  nextStepAt?: string;
  lostWhy?: string;
  /**
   * His agreement: its own terms as he said them (keyed as a letter's terms are: commissions, term ...), its title and the
   * day it was filed, and its own start and end days (the realtor's #3531), each YYYY-MM-DD.
   */
  agreement?: { terms: Record<string, string>; filedOn?: string; title?: string; startsOn?: string; endsOn?: string };
};

/**
 * A lead as read, with its place: its task's #id, whether that task is done, the lead row's #id and version (the guard a
 * write is made on), and its list rows by their #ids (so a write adds only what is new and changes only what moved).
 */
export type OpenLead = Lead & {
  taskId: number; closed: boolean; id: number; version: number;
  termRows: Array<{ id: number; term: string; value: string }>;
};

const stores = async () => {
  const m = await import("./entities");
  return { lead: m.LEAD_STORE, step: m.LEAD_STEP_STORE, note: m.LEAD_NOTE_STORE, term: m.LEAD_TERM_STORE };
};

/** A search the contract refused (a filter of the wrong type), in his words. */
export class RefusedLeadSearch extends Error {}

const found = (r: Projection[] | { refused: string }): Projection[] => {
  if (!Array.isArray(r)) throw new RefusedLeadSearch(r.refused);
  return r;
};
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const byPosition = (a: Projection, b: Projection) => Number(a.facts.position) - Number(b.facts.position) || a.id - b.id;
/** A list row still on its list. */
const kept = (p: Projection) => p.facts.removedAt == null;

/**
 * THE LEAD'S FACTS AS ITS TOOLS HOLD THEM, ONE TABLE FOR THE READER AND THE WRITER (rule 1: leadOf and factsOf were two hand
 * maps of the lead's columns): the two parts kept nested on a Lead (who referred it; his agreement), each by the lead
 * contract's own fields; every other field of the contract is on the Lead by its own name. A fact added to the lead is read
 * and written back the day it is added.
 */
const LEAD_PARTS = {
  referrer: { name: "referrerName", contactId: "referrerContactId" },
  agreement: { title: "agreementTitle", filedOn: "agreementFiledOn", startsOn: "agreementStartsOn", endsOn: "agreementEndsOn" },
} as const;
const inParts = new Set<string>(Object.values(LEAD_PARTS).flatMap((p) => Object.values(p)));
/** The lead's own fields by name, but its parts and its task (the lead's place, read with its task). */
const flatNames = (fields: Record<string, unknown>) => Object.keys(fields).filter((n) => !inParts.has(n) && n !== "taskId");
const isValue = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && !v);
/** The lead's update form, the fields its writer writes (the contract's own). */
const LEAD_UPDATE_FORM = LEAD.updateShape as Record<string, unknown>;

/** A lead from its row and its list rows, typed. `fields`: the lead contract's fields. Pure. */
export function leadOf(p: Projection, steps: Projection[], notes: Projection[], terms: Projection[], fields: Record<string, unknown> = LEAD.fields as Record<string, unknown>): Lead {
  const f = p.facts;
  const lead: Lead = {
    // Every field of the lead on file, by its own name (a value only).
    ...(Object.fromEntries(flatNames(fields).filter((n) => isValue(f[n])).map((n) => [n, f[n]])) as Partial<Lead>),
    dealId: Number(f.dealId), client: str(f.client) ?? "", contactId: (f.contactId as number | null) ?? null, kind: String(f.kind ?? ""),
    step: f.step as LeadStep, openedOn: String(f.openedOn ?? ""), lastTouchOn: String(f.lastTouchOn ?? ""),
    steps: steps.map((s) => ({ step: s.facts.step as LeadStep, on: String(s.facts.on ?? "") })),
    notes: notes.map((n) => ({ on: String(n.facts.on ?? ""), text: String(n.facts.text ?? "") })),
  };
  if (str(f[LEAD_PARTS.referrer.name])) lead.referrer = { name: str(f[LEAD_PARTS.referrer.name])!, contactId: (f[LEAD_PARTS.referrer.contactId] as number | null) ?? null };
  const agreed = Object.fromEntries(Object.entries(LEAD_PARTS.agreement).map(([k, col]) => [k, str(f[col])]));
  if (terms.length || Object.values(agreed).some(Boolean)) {
    lead.agreement = { terms: Object.fromEntries(terms.map((t) => [String(t.facts.term), String(t.facts.value)])) };
    for (const [k, v] of Object.entries(agreed)) if (v) (lead.agreement as Record<string, unknown>)[k] = v;
  }
  return lead;
}

/**
 * THE LEADS MATCHING TYPED FILTERS OF THE CONTRACT'S SEARCH (none: every lead), newest first, each with its lists and its
 * task's state. A lead whose task was taken off his list is on no list. A filter the contract does not have is refused
 * (RefusedLeadSearch); a read that fails throws.
 */
export async function leadRows(businessId: number, filter: Record<string, unknown> = {}): Promise<OpenLead[]> {
  const s = await stores();
  const rows = found(await s.lead.find(businessId, filter));
  if (!rows.length) return [];
  const ids = rows.map((p) => p.id);
  const steps = found(await s.step.find(businessId, { leadId: ids })).filter(kept).sort(byPosition);
  const notes = found(await s.note.find(businessId, { leadId: ids })).filter(kept).sort(byPosition);
  const terms = found(await s.term.find(businessId, { leadId: ids })).filter(kept).sort(byPosition);
  const tasks = new Map((await tasksByIds(businessId, rows.map((p) => Number(p.facts.taskId)))).map((t) => [t.id, t] as const));
  const of = (list: Projection[], id: number) => list.filter((x) => Number(x.facts.leadId) === id);
  const out: OpenLead[] = [];
  for (const p of rows) {
    const task = tasks.get(Number(p.facts.taskId));
    if (!task || task.removedAt) continue;
    const t = of(terms, p.id);
    out.push({
      ...leadOf(p, of(steps, p.id), of(notes, p.id), t, s.lead.contract.fields),
      taskId: task.id, closed: task.status === "done", id: p.id, version: Number(p.bookkeeping.version ?? 0), // rule4-ok: a record's own version counter, bookkeeping not a value
      termRows: t.map((x) => ({ id: x.id, term: String(x.facts.term), value: String(x.facts.value) })),
    });
  }
  return out;
}

/** The leads on file whose step is still open (not signed, not lost), searched by the contract's own step filter. */
export const OPEN_STEPS = LEAD_STEPS.filter((s) => s !== "signed" && s !== "lost");

/** The lead a task carries, by the task's #id; null when that task carries none of this business's. */
export async function leadByTask(businessId: number, taskId: number): Promise<OpenLead | null> {
  return (await leadRows(businessId, { taskId: [taskId] }))[0] ?? null;
}

/** The company given on the leads of one deal (the newest that has one), for a letter's client company; undefined: none. */
export async function leadCompanyOnDeal(businessId: number, dealId: number): Promise<string | undefined> {
  const s = await stores();
  return found(await s.lead.find(businessId, { dealId: [dealId] })).map((p) => str(p.facts.company)?.trim()).find(Boolean);
}

/**
 * A lead's own facts as its store takes them: each field of the lead's update form by its name (`form`, the contract's;
 * default the lead store's own), its parts from LEAD_PARTS, a value not there as null. Pure.
 */
export function factsOf(l: Lead, form: Record<string, unknown> = LEAD_UPDATE_FORM): Record<string, unknown> {
  const own = l as unknown as Record<string, unknown>;
  const parts = { referrer: l.referrer as Record<string, unknown> | undefined, agreement: l.agreement as Record<string, unknown> | undefined };
  const out: Record<string, unknown> = {};
  for (const n of Object.keys(form)) if (!inParts.has(n)) out[n] = isValue(own[n]) ? own[n] : null;
  for (const [part, cols] of Object.entries(LEAD_PARTS) as Array<[keyof typeof LEAD_PARTS, Record<string, string>]>) {
    for (const [k, col] of Object.entries(cols)) out[col] = parts[part] && isValue(parts[part]![k]) ? parts[part]![k] : null;
  }
  return out;
}

const given = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
const must = (w: Written): Written & { ok: true } => {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w;
};

export type LeadSaved = { ok: true; taskId: number } | { ok: false; stale?: true; refused?: string };

/**
 * A LEAD WRITTEN, AS ONE CHANGE (G3.5): a new lead's task and its row and lists made together; a lead on file changed only
 * where it moved, if it is still at the version read (`stale` when another write came first: nothing written, the caller
 * reads again). Its title follows its name when its name changed. `close`: a lead signed or lost finishes its task through
 * the one door to done (its one Done line, who and when); a lead opened again goes back on the list. One transaction: all
 * of it, or none of it. A refusal of a contract is thrown (RefusedWrite), nothing written.
 */
export async function saveLead(businessId: number, lead: Lead, existing: OpenLead | null, opts: {
  close: boolean; who: TaskDoneBy | null; title: string;
  /** The deal the lead is on (a new lead's task carries it, typed). */
  deal: { id: number; title: string };
  said?: string;
}): Promise<LeadSaved> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    if (!existing) {
      const task = await createTask(businessId, {
        title: opts.title, description: "A lead, up to a signed client: its steps, the next one and when. It closes when the client signs or the lead is lost.",
        status: "pending", recordKind: "lead", ...dealValues(opts.deal), ...(lead.contactId != null ? forValues({ id: lead.contactId, name: lead.client }) : {}),
      });
      const made = must(await s.lead.create(businessId, given({ ...factsOf(lead), taskId: task.id, dealId: lead.dealId, kind: lead.kind, openedOn: lead.openedOn }), { op: "opened", said: opts.said }));
      await addLists(businessId, made.id, lead, { steps: 0, notes: 0, terms: [] }, opts.said);
      if (opts.close) await completeTask(businessId, task.id, opts.who ?? "owner", { trade: true, what: opts.title }); // rule4-ok: who closed the task, the caller's option not a record value
      return { ok: true as const, taskId: task.id };
    }
    // The lead's own facts, written only where they moved, on the version read (the store logs only the fields that moved).
    const was = factsOf(existing);
    const next = factsOf(lead);
    const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => !sameish(was[k], v)));
    const w = await s.lead.update(businessId, existing.id, patch, { clear: nullsStated(patch), expectVersion: existing.version, op: "lead", said: opts.said });
    if (!w.ok) {
      if (w.stale || w.missing) return { ok: false as const, stale: true as const };
      throw new RefusedWrite(w.refused);
    }
    await addLists(businessId, existing.id, lead, { steps: existing.steps.length, notes: existing.notes.length, terms: existing.termRows }, opts.said);
    // The title is what he reads and may rename: set again only when the lead's own name changed.
    if (opts.title && nameOf(existing) !== nameOf(lead)) await writeTask(businessId, existing.taskId, { title: opts.title }, { op: "rename" });
    if (opts.close && !existing.closed) await completeTask(businessId, existing.taskId, opts.who ?? "owner", { trade: true, what: opts.title }); // rule4-ok: who closed the task, the caller's option not a record value
    // Opened again: back on the list and off the Done tab, as any task reopened.
    if (!opts.close && existing.closed && lead.step !== "signed" && lead.step !== "lost") await reopenTask(businessId, existing.taskId);
    return { ok: true as const, taskId: existing.taskId };
  });
}

const nameOf = (l: Pick<Lead, "client" | "company">) => (l.company && l.client ? `${l.company} (${l.client})` : l.company || l.client); // rule4-ok: names the lead by its company else its person, both its own
const sameish = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

/**
 * The lists' new rows: the steps and notes past those on file (a lead's steps and notes are only ever added to), and each
 * agreement term said: a new term a new row, a term said again with another value that row's value changed.
 */
async function addLists(businessId: number, leadId: number, lead: Lead, had: { steps: number; notes: number; terms: Array<{ id: number; term: string; value: string }> }, said?: string): Promise<void> {
  const s = await stores();
  for (let i = had.steps; i < lead.steps.length; i++) {
    must(await s.step.create(businessId, { leadId, position: i, step: lead.steps[i].step, on: lead.steps[i].on }, { op: "step", said }));
  }
  for (let i = had.notes; i < lead.notes.length; i++) {
    must(await s.note.create(businessId, { leadId, position: i, on: lead.notes[i].on, text: lead.notes[i].text }, { op: "note", said }));
  }
  let position = had.terms.length;
  for (const [term, value] of Object.entries(lead.agreement?.terms ?? {})) {
    const on = had.terms.find((t) => t.term === term);
    if (!on) { must(await s.term.create(businessId, { leadId, position: position++, term, value }, { op: "term", said })); continue; }
    if (on.value !== value) must(await s.term.update(businessId, on.id, { value }, { op: "term", said }));
  }
}
