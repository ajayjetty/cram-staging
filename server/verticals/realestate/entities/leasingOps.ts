/**
 * WHAT MAY BE DONE TO A VACANCY AND ITS PROSPECTS, DECLARED ON THEIR DESCRIPTIONS (the leasing tools rebuilt on the
 * descriptions, 10-18). A vacancy is opened with nobody on it (op open on a vacancy); someone who enquired is added to one
 * (op add on a prospect), moved along (op update: stage, a showing's outcome, the next step, a note, a signing), shown the
 * space (op book: on the calendar), written to (draft_prospect_message, its own capability since step 4: the showing's
 * confirmation or a message, held, never sent), or taken back up after being lost (op reopen). Each is run by change_record on the record found by its
 * #id, the patch checked by the op's typed form first; the vacancy is written through its stores (leasingStore.ts), one
 * change set per call.
 *
 * A reference is a record's #id: a vacancy by its #id (the model finds it from his words with query_records kind leasing and
 * passes the id), a prospect by theirs, a showing by its own. Someone added who is already on the vacancy (their email or
 * number, their web enquiry, else their whole name) is asked about, never added twice.
 */

import { z } from "zod";
import { deals } from "../../../../drizzle/schema";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite, rowsOf } from "../../../entities/store";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { formBut, givenFields, neededFields, saidFields } from "../../../entities/saidFields";
import { movedSaid } from "../../../entities/writtenSaid";
import { askOf, matchPerson } from "../../../personMatch";
import { getBusinessById } from "../../../db";
import { forClaude } from "../../../whichOne";
import { formatInZone, safeZone } from "../../../timezone";
import { namePossessive } from "../../../../shared/possessive";
import { LEASING, LEASING_PROSPECT, LEASING_STAGES, SHOWING_STATUSES } from "./leasing";
import { LISTING } from "./listing";
import { dealOpen } from "./deal";
import { DEAL_PARTY } from "./dealParty";
import { LISTING_ROLES } from "./vocabularies";
import { unitKey } from "../units";
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";
import {
  AUTO_FOLLOW_UP, DAY_MS, DEFAULT_MINUTES, STAGE_WORD, confirmationsLeft, dayIn, follow, hold, isOpen, leasings, mapLink, newVacancy, nextShowing,
  ownNotRead, releaseOthers, reopenOthers, save, sayDay, sayProspect, showingAt, vacancyLabel, withdrawConfirmations, withdrawOwnNoLonger,
  type Biz, type OpenLeasing, type Prospect, type Showing, type ShowingState,
} from "../leasingRules";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });

async function bizOf(businessId: number): Promise<Biz & { timezone: string }> {
  const b = (await getBusinessById(businessId)) as { id: number; name: string; email?: string | null; timezone?: string | null } | undefined;
  if (!b) refuse("Your account could not be read just now. Nothing was changed.");
  return { id: b!.id, name: b!.name, email: b!.email ?? null, timezone: safeZone(b!.timezone) };
}

/** Every vacancy, read strictly: unread is said, never taken as none. */
async function allVacancies(businessId: number): Promise<OpenLeasing[]> {
  try { return await leasings(businessId, true); }
  catch { return refuse("I could not read the vacancies just now, so nothing was changed. Try again in a moment."); }
}

/** The vacancy and the prospect a prospect's #id is. */
async function prospectHere(businessId: number, row: RecordRow | null): Promise<{ all: OpenLeasing[]; l: OpenLeasing; p: Prospect }> {
  const all = await allVacancies(businessId);
  for (const l of all) {
    const p = l.prospects.find((x) => x.rowId === row?.id);
    if (p) return { all, l, p };
  }
  return refuse("That prospect is not on file. Nothing was changed.");
}

async function prospectRowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const { LEASING_PROSPECT_STORE } = await import("./index");
  const p = await LEASING_PROSPECT_STORE.get(businessId, id);
  return p ? rowOfProjection(LEASING_PROSPECT, p) : fallback;
}

/** The open vacancies, each by its #id, for a question. Pure. */
const vacancyLines = (open: OpenLeasing[]): string[] => open.map((l) => `- #${l.recordId} ${vacancyLabel(l)} (${l.prospects.filter(isOpen).length} open)`);

// ── A vacancy opened with nobody on it ───────────────────────────────────────────

/**
 * A SPACE GOING UP FOR LEASE (op open on a vacancy): the building by its #id and the suite as said. One already open for
 * that suite, or for the building with no suite said, is that vacancy, not a second one; a second in a building that has
 * one open is opened only on his word (newVacancy). A tenant on file in that unit is said, never blocked.
 */
const LC = LEASING as unknown as EntityContract;
/** A vacancy's facts the open takes: its create form (its contract) but what the open works out from the file. */
const OPEN_FIELDS = formBut(LC.createShape, { taskId: "the vacancy's task is made with it", propertyLabel: "the building's address as it is on file" });
/** What he said, kept only when he said it (provenance, every fact but links): a suite guessed is asked, never opened on. */
const OPEN_SAID = saidFields(LC, OPEN_FIELDS);
const OPEN_PROVENANCE = provenanceForm([[LC, OPEN_SAID]]);

async function openVacancyOp(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { PROPERTY_STORE } = await import("./index");
  const { patch } = gateSaid(OPEN_PROVENANCE, rawPatch, OPEN_SAID, "change_record op open again with the suite named in stated opens it.");
  const p = await PROPERTY_STORE.get(businessId, inputId(patch.propertyId, "propertyId"));
  if (!p) refuse(`There is no building #${patch.propertyId}. Nothing was opened.`);
  const address = String(p!.facts.address ?? p!.label);
  const unit = typeof patch.unit === "string" ? patch.unit.trim() : "";
  const open = (await allVacancies(businessId)).filter((x) => !x.closed && x.propertyId === p!.id);
  const same = open.find((x) => unitKey(x.unit) === unitKey(unit));
  if (same) refuse(`A vacancy for ${vacancyLabel(same)} is already open (#${same.recordId}); nothing new was opened.`);
  if (open.length && patch.newVacancy !== true) refuse([`${address} already has ${open.length === 1 ? "a vacancy" : "vacancies"} being leased. Nothing was opened; if ${unit || "this"} is another space, say so (newVacancy):`, ...vacancyLines(open)].join("\n"));
  const made = await newVacancy(businessId, { propertyId: p!.id, propertyLabel: address, unit, prospects: [] });
  void ctx;
  let inUnit = "";
  if (unit) {
    try {
      const { tenancyRows } = await import("../tenancyStore");
      const there = (await tenancyRows(businessId, { propertyId: [p!.id] })).filter((t) => t.status !== "past" && unitKey(t.unit) === unitKey(unit));
      if (there.length) inUnit = ` On file, ${there.map((t) => `${t.tenantName} has a lease in this unit${t.leaseEndOn ? ` to ${leaseDaySaid(t.leaseEndOn)}` : ""}`).join("; and ")}. The vacancy is open.`;
    } catch { inUnit = " Whether a tenant is on file in this unit could not be read just now."; }
  }
  const { LEASING_STORE } = await import("./index");
  const row = made.recordId ? await LEASING_STORE.get(businessId, made.recordId) : null;
  const after = row ? rowOfProjection(LEASING, row) : EMPTY(vacancyLabel(made));
  return { before: EMPTY(after.label), after, changed: [{ field: "unit", after: unit }],
    said: `${vacancyLabel(made)} is on your vacancies list (#${after.id}) with nobody on it yet.${inUnit}\n\n${forClaude(`change_record kind leasingProspect op add with leasingRecordId ${after.id} and the name of whoever enquires puts them on it.`)}` };
}

// ── Someone who enquired ─────────────────────────────────────────────────────────

const PC = LEASING_PROSPECT as unknown as EntityContract;
/** Someone who enquired: the prospect's create form (its contract) but what the add and the vacancy's own steps write. */
const ADD_FIELDS = formBut(PC.createShape, {
  stage: "a prospect added is new", addedOn: "the day added", lastTouchOn: "the day of the last change",
  lostWhy: "said when he marks them lost (op update)", bySigning: "set when a signing releases them", signedDealId: "set when they sign",
});
/** What he said of someone who enquired, fact by fact (provenance, every fact but links): one passed and not stated, or guessed, is asked back. */
const ADD_SAID = saidFields(PC, ADD_FIELDS);
const ADD_PROVENANCE = provenanceForm([[PC, ADD_SAID]]);
const ADD_FORM = {
  leasingRecordId: z.number().int().positive().optional().describe("The vacancy's #id; never guessed. Without it: propertyId, and unit when he says one."),
  samePerson: z.boolean().optional().describe("Only on his word: false when he says this is someone new though one of that name is on the vacancy."),
  ...ADD_PROVENANCE.shape,
  name: (LEASING_PROSPECT.createSchema.shape as Record<string, z.ZodTypeAny>).name.optional().describe("Who enquired, exactly as he said it; none with leadId (the web form's own)."),
  propertyId: z.number().int().positive().optional().describe("The building's #id, when no vacancy #id is given: its vacancy opens when it has none."),
  unit: z.string().trim().min(1).max(80).optional().describe("With propertyId: the suite or unit as said."),
  newVacancy: z.boolean().optional().describe("true ONLY when the building already has a vacancy being leased and he says this is another space."),
};

/**
 * A PROSPECT ADDED (op add): on a vacancy by its #id, or at a building by its #id (its vacancy opened when it has none; a
 * second only on his word), with only what he said; from a web enquiry by its #id, who they are and what they wrote come
 * from the form. Nobody is added to his contacts and nothing is sent.
 */
async function addProspect(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  // Only what he said is kept; their name, guessed, is asked first (a web enquiry's own name is the form's).
  const { patch, asked } = gateSaid(ADD_PROVENANCE, rawPatch, typeof rawPatch.leadId === "number" ? [] : neededFields(PC, ADD_SAID), "change_record op update on the prospect with that fact, and the fact named in stated, keeps it.");
  const tz = biz.timezone;
  const today = dayIn(Date.now(), tz);
  const all = await allVacancies(businessId);
  const open = all.filter((l) => !l.closed);
  const leadId = typeof patch.leadId === "number" ? patch.leadId : null;
  const { getLeadsByBusinessId } = await import("../../../db");
  const lead = leadId != null ? ((await getLeadsByBusinessId(businessId)) as Array<{ id: number; name: string | null; email: string | null; phone: string | null; message: string | null }>).find((x) => x.id === leadId) : undefined;
  if (leadId != null && !lead) refuse(`There is no web enquiry #${leadId}. Nothing was added.`);
  const name = lead ? (lead.name?.trim() || "Web enquiry") : typeof patch.name === "string" ? patch.name : "";
  if (!name) refuse(`Who enquired? Nothing was added.\n\n${forClaude("pass name (exactly as he said it) or leadId (a web enquiry). A space going up for lease with nobody enquiring yet is op open on a vacancy.")}`);
  let l: OpenLeasing | undefined;
  if (typeof patch.leasingRecordId === "number") {
    l = all.find((x) => x.recordId === patch.leasingRecordId);
    if (!l) refuse([`There is no vacancy #${patch.leasingRecordId}. Nothing was added. The open ones:`, ...vacancyLines(open)].join("\n"));
    if (l!.closed) refuse(`${vacancyLabel(l!)} is leased. Nothing was added.`);
  } else {
    if (typeof patch.propertyId !== "number") refuse([`Which vacancy? Nothing was added; pass leasingRecordId, or propertyId and unit:`, ...vacancyLines(open)].join("\n"));
    const { PROPERTY_STORE } = await import("./index");
    const p = await PROPERTY_STORE.get(businessId, inputId(patch.propertyId, "propertyId"));
    if (!p) refuse(`There is no building #${patch.propertyId}. Nothing was added.`);
    const here = open.filter((x) => x.propertyId === p!.id);
    if (here.length && patch.newVacancy !== true) refuse([`${String(p!.facts.address ?? p!.label)} already has ${here.length === 1 ? "a vacancy" : "vacancies"} being leased. Nothing was added; pass leasingRecordId for one of these, or newVacancy true if ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ patch.unit ?? "this"} is another space:`, ...vacancyLines(here)].join("\n"));
    l = await newVacancy(businessId, { propertyId: p!.id, propertyLabel: String(p!.facts.address ?? p!.label), unit: typeof patch.unit === "string" ? patch.unit : "", prospects: [] });
  }
  const v = l!;
  // THE SAME PERSON ON THIS VACANCY ALREADY (typed: their email or number, their web enquiry, else their whole name): asked
  // about, never added twice; one marked lost is taken back up by op reopen, with what was known kept.
  if (rawPatch.samePerson !== false) {
    const on = v.prospects.filter((x) => x.rowId != null).map((x) => ({ id: x.rowId!, name: x.name, email: x.email ?? null, phone: x.phone ?? null, p: x }));
    const byLead = lead ? on.filter((x) => x.p.leadId === lead.id) : [];
    const m = byLead.length === 1 ? { one: byLead[0] } : matchPerson(on, { name, ...(typeof patch.email === "string" ? { email: patch.email } : lead?.email ? { email: lead.email } : {}), ...(typeof patch.phone === "string" ? { phone: patch.phone } : lead?.phone ? { phone: lead.phone } : {}), ...(rawPatch.samePerson === true ? { samePerson: true } : {}) });
    if ("one" in m) {
      const x = m.one;
      refuse(x.p.stage === "lost"
        ? `${x.name} is on ${vacancyLabel(v)} already (prospect #${x.id}), marked lost${x.p.lostWhy ? ` (${x.p.lostWhy})` : ""}. Take them back up on that record? Nothing was added.\n\n${forClaude(`op reopen on prospect #${x.id} opens the same record again with what was known kept; if he says it is someone else, op add again with samePerson false.`)}`
        : `${x.name} is on ${vacancyLabel(v)} already (prospect #${x.id}, ${STAGE_WORD[x.p.stage]}). Nothing was added.\n\n${forClaude(`op update on prospect #${x.id} records what he said now; if he says it is someone else, op add again with samePerson false.`)}`);
    }
    if ("several" in m || "differs" in m) refuse(askOf(m, "prospects on this vacancy", "op update", "targetId"));
  }
  const p: Prospect = {
    id: Math.max(0, ...v.prospects.map((x) => x.id)) + 1, name,
    // Every fact of the add he said (the prospect's create form); a web enquiry's own who and what come from its form.
    ...givenFields(patch, ADD_SAID.filter((n) => n !== "name")),
    ...(lead ? {
      ...(lead.email ? { email: lead.email } : {}), ...(lead.phone ? { phone: lead.phone } : {}),
      ...(lead.message ? { need: lead.message } : {}), source: "web form", leadId: lead.id,
    } : {}),
    stage: "new",
    addedOn: today, lastTouchOn: today, notes: [], showings: [],
  };
  v.prospects.push(p);
  await save(businessId, v, "add");
  const now = (await allVacancies(businessId)).find((x) => x.recordId === v.recordId || x.taskId === v.taskId)?.prospects.find((x) => x.id === p.id);
  const after = now?.rowId ? await prospectRowNow(businessId, now.rowId, EMPTY(name)) : EMPTY(name);
  void ctx;
  return { before: EMPTY(name), after, changed: [{ field: "stage", after: "new" }],
    said: [`Added to **${vacancyLabel(v)}** (vacancy #${v.recordId ?? ""}), prospect #${after.id}:`, sayProspect(now ?? p, tz, Date.now()), `${v.prospects.filter(isOpen).length} open on this vacancy. Nothing was sent to anyone.`, ...(asked ? ["", asked] : [])].join("\n") };
}

/** A lost prospect who enquires again (op reopen): the same record open again, what was known kept, why they were lost kept as a note. */
async function reopenProspect(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  const { l, p } = await prospectHere(businessId, row);
  if (p.stage !== "lost") refuse(`${p.name} is ${STAGE_WORD[p.stage]} on ${vacancyLabel(l)}, not lost. Nothing was changed.`);
  if (l.closed) refuse(`${vacancyLabel(l)} is leased. Nothing was changed.`);
  const today = dayIn(Date.now(), biz.timezone);
  p.notes.push({ on: today, text: `Enquired again. Was marked lost${p.lostWhy ? `: ${p.lostWhy}` : ""}.` });
  delete p.lostWhy;
  p.stage = "new";
  delete p.nextStep; delete p.nextStepOn;
  if (typeof patch.need === "string") p.need = patch.need;
  p.lastTouchOn = today;
  await save(businessId, l, "add");
  void ctx;
  // As read back after the save (rule 5).
  const pNow = (await allVacancies(businessId)).find((x) => x.recordId === l.recordId)?.prospects.find((x) => x.rowId === p.rowId) ?? p;
  return { before: row!, after: await prospectRowNow(businessId, row!.id, row!), changed: [{ field: "stage", before: "lost", after: "new" }],
    said: [`${pNow.name} is open again on **${vacancyLabel(l)}** (${STAGE_WORD[pNow.stage]}), with what was on file kept; no second prospect was made.`, sayProspect(pNow, biz.timezone, Date.now())].join("\n") };
}

// ── A prospect moved, a showing happened, a signing ──────────────────────────────

/** What he says of a prospect: its update form (its contract) but the day of the last change, which every update sets. */
const UPDATE_FIELDS = formBut(PC.updateShape, { lastTouchOn: "the day of this change, set by every update" });
/** The facts the update writes by their own rules (a stage moved, why lost, the next step); every other is written as said. */
const BY_THEIR_RULES = ["stage", "lostWhy", "nextStep", "nextStepOn"];
const UPDATE_FORM = {
  stepDone: z.boolean().optional().describe("true when he says the next step on file is done."),
  note: z.string().trim().min(1).optional().describe("A note he said, VERBATIM."),
  showing: z.enum(["done", "cancelled", "no_show"]).optional().describe("How a showing went."),
  showingId: z.number().int().positive().optional().describe("Which showing, by its #id, when they have more than one."),
  feedback: z.string().trim().min(1).optional().describe("What they said about the space, in his words."),
  dealId: z.number().int().positive().optional().describe("With stage signed: the company's own deal on the listing they signed, by #id; it is closed as won."),
};

/** The listing deals in play on the vacancy's suite, and those a company is on (someone on the other side). By #id, never by a name. */
async function dealsOnSuite(businessId: number, l: OpenLeasing): Promise<{ inPlay: Array<typeof deals.$inferSelect>; companies: Array<typeof deals.$inferSelect> }> {
  // The listings on the building through the listing's contract, oldest first.
  const rows = (await rowsOf<typeof deals.$inferSelect>(LISTING, businessId, { propertyId: [l.propertyId] })).sort((a, b) => a.id - b.id)
    .filter((d) => dealOpen(d) && unitKey(d.suite) === unitKey(l.unit));
  const companies: typeof rows = [];
  for (const d of rows) {
    const other = LISTING_ROLES[d.kind as keyof typeof LISTING_ROLES]?.other;
    const people = rows.length ? await rowsOf(DEAL_PARTY, businessId, { dealId: [d.id], role: [other] }) : [];
    if (people.length) companies.push(d);
  }
  return { inPlay: rows, companies };
}

/**
 * WHAT HE SAYS OF A PROSPECT (op update): a showing's outcome and what they said, the stage (signed marks the vacancy
 * leased, releases the others and, by the company's own deal #id, closes that deal won through the deal's op close), why
 * lost, their details, the next step done or new and its day, a note. Confirmations that no longer have a showing to confirm
 * are withdrawn; a vacancy leased or opened again says what it did to the others. Nothing is sent.
 */
async function updateProspect(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  const tz = biz.timezone;
  const nowMs = Date.now();
  const today = dayIn(nowMs, tz);
  const here = await prospectHere(businessId, row);
  let l = here.l;
  const p = here.p;
  /** The prospect as read before any change, to say what moved from the read after the save (rule 5). */
  const was = JSON.parse(JSON.stringify(here.p)) as typeof p;
  const did: string[] = [];
  let touched: Showing | null = null;
  if (patch.showing || patch.feedback) {
    const booked = p.showings.filter((sh) => sh.status === "booked");
    const target = typeof patch.showingId === "number" ? p.showings.find((sh) => sh.rowId === patch.showingId)
      : booked.length === 1 ? booked[0] : booked.length === 0 && p.showings.length === 1 ? p.showings[0] : undefined;
    if (!target) {
      if (!p.showings.length) refuse(`${p.name} has no showing on file, so no outcome was recorded. Nothing was changed.`);
      refuse([`Which showing of ${namePossessive(p.name)}? Nothing was changed; pass showingId:`, ...p.showings.map((sh) => `- #${sh.rowId} ${formatInZone(new Date(sh.at), tz)}, ${sh.status.split("_").join(" ")}`)].join("\n"));
    }
    const sh = target!;
    const feedback = typeof patch.feedback === "string" ? patch.feedback : "";
    const next: ShowingState | null = patch.showing ? (patch.showing as ShowingState) : sh.status === "booked" && Date.parse(sh.at) < nowMs ? "done" : null;
    // A showing still to come is not what happened: a tour told as done is a showing of its own now; a no-show cannot be said of it yet.
    const toCome = sh.status === "booked" && Date.parse(sh.at) > nowMs;
    if (toCome && next === "no_show") refuse(`${namePossessive(p.name)} showing is on ${formatInZone(new Date(sh.at), tz)} and has not happened yet, so it stays booked. Nothing was changed.`);
    if (toCome && next === "done") {
      p.showings.push({ id: Math.max(0, ...p.showings.map((x) => x.id)) + 1, at: new Date(nowMs).toISOString(), minutes: sh.minutes, status: "done", ...(feedback ? { feedback } : {}) });
      did.push(`a showing today, done${feedback ? `; they said: ${feedback}` : ""}`, `the showing booked for ${formatInZone(new Date(sh.at), tz)} stays booked`);
    } else {
      if (next && sh.status !== next) { sh.status = next; touched = sh; did.push(`showing ${formatInZone(new Date(sh.at), tz)}: ${next.split("_").join(" ")}`); }
      if (feedback) { sh.feedback = feedback; did.push(`they said: ${feedback}`); }
    }
  }
  const stageBefore = p.stage;
  if (typeof patch.stage === "string" && patch.stage !== p.stage) {
    p.stage = patch.stage as Prospect["stage"];
    did.push(`stage: ${STAGE_WORD[p.stage]}`);
    // Our own follow-up ends with the prospect; a step he set himself stays.
    if ((p.stage === "signed" || p.stage === "lost") && p.nextStep === AUTO_FOLLOW_UP) { delete p.nextStep; delete p.nextStepOn; }
  }
  if (typeof patch.lostWhy === "string") { p.lostWhy = patch.lostWhy; did.push(`why: ${patch.lostWhy}`); }
  // Every other fact of the update form he gave, as he said it (rule 1: a fact added to the prospect is written the day it is added).
  const held = p as unknown as Record<string, unknown>;
  for (const [field, v] of Object.entries(givenFields(patch, UPDATE_FIELDS.filter((n) => BY_THEIR_RULES.indexOf(n) < 0)))) {
    if (v !== held[field]) { held[field] = v; did.push(`${PC.fieldLabel(field)}: ${String(v)}`); }
  }
  if (patch.stepDone === true && p.nextStep) { did.push(`done: ${p.nextStep}`); delete p.nextStep; delete p.nextStepOn; }
  if (typeof patch.nextStep === "string") { p.nextStep = patch.nextStep; if (typeof patch.nextStepOn !== "string") delete p.nextStepOn; did.push(`next: ${patch.nextStep}`); }
  if (typeof patch.nextStepOn === "string") { p.nextStepOn = patch.nextStepOn; did.push(`next step on ${sayDay(patch.nextStepOn)}`); }
  if (typeof patch.note === "string") { p.notes.push({ on: today, text: patch.note }); did.push(`noted: ${patch.note}`); }
  if (!did.length) refuse([`Nothing was changed on ${p.name}.`, sayProspect(p, tz, nowMs)].join("\n"));
  p.lastTouchOn = today;

  // SIGNED, WITH A COMPANY'S OWN DEAL ON THE SUITE: that deal, by its #id, is closed as won through the deal's own op close.
  let wonLines: string[] = [];
  if (p.stage === "signed" && stageBefore !== "signed") {
    const onSuite = await dealsOnSuite(businessId, l).catch(() => refuse(`${p.name} on ${vacancyLabel(l)} was not marked signed, and nothing was changed: the deals on that space could not be read just now.`));
    const given = typeof patch.dealId === "number" ? onSuite.inPlay.find((d) => d.id === patch.dealId) ?? refuse(`${p.name} on ${vacancyLabel(l)} was not marked signed, and nothing was changed: deal #${patch.dealId} is not a deal in play on that space.`) : null;
    if (!given && onSuite.companies.length) {
      refuse(`${p.name} on ${vacancyLabel(l)} was not marked signed, and nothing was changed. A signing closes the deal they signed as won and marks the others on the space lost. Which deal did they sign: ${onSuite.companies.map((d) => `**${d.title}** (#${d.id})`).join(", ")}?\n\n${forClaude("nothing was written. On his answer, op update again with the same patch and that deal's dealId.")}`);
    }
    if (given) {
      // THE SIGNING IS THE DEAL'S OWN OP CLOSE (dealOps.ts, the one way a deal is signed): the others on the listing lost,
      // the vacancy closed, the tenant on the building, the messages held for his yes. Refused: said, nothing signed.
      const { dealOpsAtDoor } = await import("./dealOps");
      const signed = await dealOpsAtDoor(businessId, given.id, [["close", { outcome: "won" }]], ctx.reason);
      if (!signed.ok) refuse(`${p.name} on ${vacancyLabel(l)} was not marked signed: ${signed.words}`);
      p.signedDealId = given.id;
      wonLines = [`Their deal, ${given.title}, is closed as won.`, ...(signed.ok ? signed.lines : [])];
      // THE SIGNING CHANGED THE VACANCY ITSELF (dealSigning.ts leases it and releases the others): this prospect's changes
      // are carried onto the vacancy as it is now, so the save below writes on the current version, never over the signing.
      const fresh = (await allVacancies(businessId)).find((x) => x.recordId === l.recordId);
      if (fresh) {
        fresh.prospects = fresh.prospects.map((x) => (x.rowId === p.rowId ? Object.assign(x, { ...x, ...p }) : x));
        l = fresh;
      }
    }
  }
  const wasClosed = l.closed;
  const moot = p.stage === "lost" ? p.showings : p.showings.filter((sh) => sh.status === "cancelled" || sh.status === "no_show");
  const { withdrawn, left: confLeft } = await withdrawConfirmations(businessId, moot);
  await save(businessId, l, "update");
  if (touched) await follow(businessId, touched);
  const now = (await allVacancies(businessId)).find((x) => x.recordId === l.recordId) ?? l;
  const justLeased = now.closed && !wasClosed;
  const justReopened = wasClosed && !now.closed;
  const others = justLeased ? await releaseOthers(biz, l, p, tz, nowMs).catch((e: unknown) => {
    if (e instanceof RefusedWrite) throw e;
    return [`The others on ${vacancyLabel(l)} could not be released just now: their showings, and what is waiting for your yes to them, stand as they were.`];
  }) : [];
  const ownGone = p.stage === "signed" && stageBefore !== "signed" ? await withdrawOwnNoLonger(businessId, l, p).catch(ownNotRead(businessId, l, p)) : "";
  const back = justReopened ? await reopenOthers(biz, l, p, tz).catch(() => [`The others on ${vacancyLabel(l)} could not be looked at just now: what is waiting for your yes to them stands as it was, and may no longer be true.`]) : [];
  if (justLeased || justReopened) await save(businessId, l, "update");
  // WHAT IS ON FILE NOW (rule 5): the prospect read back after the save, never what was sent; what moved on its row, its
  // showings' outcomes and his notes as kept.
  const pNow = now.prospects.find((x) => x.rowId === p.rowId) ?? p;
  const afterRow = await prospectRowNow(businessId, row!.id, row!);
  const shown = pNow.showings.filter((sh) => { const b = was.showings.find((x) => x.id === sh.id); return !b || b.status !== sh.status || b.feedback !== sh.feedback; })
    .map((sh) => `showing ${formatInZone(new Date(sh.at), tz)}: ${sh.status.split("_").join(" ")}${sh.feedback ? `; they said: ${sh.feedback}` : ""}`);
  const noted = pNow.notes.slice(was.notes.length).map((n) => `noted: ${n.text}`);
  const onFile = [...movedSaid(LEASING_PROSPECT as unknown as EntityContract, row!.fields, afterRow.fields), ...shown, ...noted];
  const said = [
    `${pNow.name} on ${vacancyLabel(l)}, on file now: ${onFile.join("; ") || "nothing new"}.`,
    ...wonLines,
    ...(ownGone ? [ownGone] : []),
    ...(withdrawn ? [`The showing confirmation that was waiting for your yes is withdrawn${withdrawn > 1 ? ` (${withdrawn} of them)` : ""}: it will not be sent.`] : []),
    ...(confLeft.length ? [`${confirmationsLeft(confLeft)}.`] : []),
    sayProspect(pNow, tz, nowMs),
    ...(justLeased ? [`${vacancyLabel(l)} is leased, so this vacancy is closed. The tenant is not on the building yet and no move-in checklist is open.\n\n${forClaude(`change_record {"kind":"tenancy","op":"add","patch":{"propertyId":${l.propertyId},"tenantName":${JSON.stringify(p.name)}${l.unit ? `,"unit":${JSON.stringify(l.unit)}` : ""}}} with the lease dates and rent he gives puts the tenant on the building; then {"kind":"moveIn","op":"open","patch":{"tenancyId":<their #id>}} opens the move-in checklist.`)}`] : []),
    ...(others.length ? ["", "The others on this vacancy (nothing has been sent to any of them; each message waits for your yes, here in chat or under Waiting for you on Today):", ...others.map((o) => `- ${o}`)] : []),
    ...(justReopened ? [`${vacancyLabel(l)} is open again: nobody on it is marked signed now.`] : []),
    ...(back.length ? ["", "The others on this vacancy (nothing was sent to any of them):", ...back.map((o) => `- ${o}`)] : []),
  ].join("\n");
  const after = afterRow;
  return { before: row!, after, changed: Object.keys(patch).filter((f) => LEASING_PROSPECT.fields[f]).map((f) => ({ field: f, before: String(row!.fields[f] ?? ""), after: String(after.fields[f] ?? "") })), said };
}

// ── A showing of the space ───────────────────────────────────────────────────────

const SHOWING_FORM = {
  when: z.string().trim().min(16).max(16).describe("The showing's local date and time in his time zone, YYYY-MM-DDTHH:MM (for \"Thursday at 2pm\", that Thursday T14:00). A day or a time he did not say is asked of him, never filled."),
  minutes: z.number().int().min(10).max(240).optional().describe("How long, when he says."),
  access: z.string().trim().min(1).optional().describe("Directions and access notes, in his words."),
};

/**
 * A SHOWING BOOKED (op book on a prospect): on the prospect and the calendar (no email, no number on the calendar
 * entry); an earlier showing's held confirmation withdrawn; the prospect to touring; our own follow-up the day after,
 * unless he set a step. Its confirmation is its own capability (draft_prospect_message, kind confirmation). Nothing is sent.
 */
async function bookShowing(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  const tz = biz.timezone;
  const nowMs = Date.now();
  const { l, p } = await prospectHere(businessId, row);
  if (l.closed) refuse(`${vacancyLabel(l)} is leased, so nothing was booked.`);
  const read = showingAt(String(patch.when), tz, new Date(nowMs));
  if (!read.ok) refuse(read.ask);
  const at = (read as { at: Date }).at;
  const clash = p.showings.find((sh) => sh.status === "booked" && Date.parse(sh.at) === at.getTime());
  if (clash) refuse(`${p.name} already has a showing at ${vacancyLabel(l)} on ${formatInZone(at, tz)}. Nothing new was booked.`);
  const minutes = typeof patch.minutes === "number" ? patch.minutes : DEFAULT_MINUTES;
  const access = typeof patch.access === "string" ? patch.access : "";
  const { appt } = await (await import("../../../routers/appointments")).bookAppointment(biz, {
    customerName: `${p.name}${p.company ? ` (${p.company})` : ""}`.slice(0, 255),
    service: `Showing: ${vacancyLabel(l)}`.slice(0, 255), startsAt: at, durationMin: minutes, status: "scheduled",
    notes: access ? `Access: ${access}` : null, sendConfirmation: false,
  }, { said: ctx.reason }).catch(() => refuse(`The showing for ${p.name} could not be put on the calendar just now, so nothing was booked.`));
  const showing: Showing = { id: Math.max(0, ...p.showings.map((sh) => sh.id)) + 1, at: at.toISOString(), minutes, status: "booked", ...(access ? { access } : {}), appointmentId: appt.id };
  const earlier = p.showings.filter((sh) => sh.status === "booked" && sh.holdTaskId);
  const { left } = await withdrawConfirmations(businessId, earlier, "a later showing was booked; its confirmation replaces this one.");
  p.showings.push(showing);
  if (p.stage === "new" || p.stage === "contacted") p.stage = "touring";
  p.lastTouchOn = dayIn(nowMs, tz);
  const followOn = dayIn(at.getTime() + DAY_MS, tz);
  const kept = p.nextStep ? `Your next step stays: ${p.nextStep}${p.nextStepOn ? ` (${sayDay(p.nextStepOn)})` : ""}.` : "";
  if (!p.nextStep) { p.nextStep = AUTO_FOLLOW_UP; p.nextStepOn = followOn; }
  await save(businessId, l, "book");
  const whenSaid = formatInZone(at, tz);
  const said = [
    `Booked: **${p.name}** at **${vacancyLabel(l)}**, ${whenSaid}, ${minutes} minutes. It is on the calendar.`,
    ...(earlier.length > left.length ? ["The confirmation held for the earlier showing was withdrawn; this one replaces it."] : []),
    ...(left.length ? ["The confirmation held for the earlier showing could not be withdrawn just now and is still waiting for your yes: do not send it, as it has the old time."] : []),
    kept || `Next step: follow up on ${sayDay(followOn)}.`,
    "",
    // The confirmation is its own capability (draft_prospect_message, kind confirmation), drafted and held for his yes.
    forClaude(`draft_prospect_message with prospectId ${row!.id} and kind "confirmation" drafts this showing's confirmation, held for his yes.`),
  ].join("\n");
  return { before: row!, after: await prospectRowNow(businessId, row!.id, row!), changed: [{ field: "stage", before: String(row!.fields.stage ?? ""), after: p.stage }], said };
}

// ── Real work, its own capability (step 4): a message to a prospect ──────────────────────────────────────────

/**
 * A MESSAGE TO A PROSPECT (draft_prospect_message): HELD on a task of its own for his yes, by email when there is an address,
 * a text when only a number. A confirmation is the next booked showing's, written by code from the showing (its day, the
 * directions, his access notes) and tied to that showing, so a later booking or a cancellation withdraws it.
 */
export async function draftProspectMessage(businessId: number, prospectId: number, input: { kind: "follow_up" | "reminder" | "thanks" | "confirmation"; message?: string; subject?: string }): Promise<string> {
  try {
    const biz = await bizOf(businessId);
    const { l, p } = await prospectHere(businessId, { id: prospectId, label: "", fields: {} });
    if (input.kind === "confirmation") {
      const sh = nextShowing(p, Date.now());
      if (!sh) return `${p.name} has no showing booked ahead at ${vacancyLabel(l)}, so there is nothing to confirm. Nothing was drafted.`;
      const whenSaid = formatInZone(new Date(sh.at), biz.timezone);
      if (sh.holdTaskId) return `The confirmation of ${namePossessive(p.name)} showing on ${whenSaid} is already held as #${sh.holdTaskId}. Nothing new was drafted.`;
      const body = [`Hi ${p.name}, this is ${biz.name}. Your showing at ${vacancyLabel(l)} is confirmed for ${whenSaid}.`, `Directions: ${mapLink(l.propertyLabel)}`, ...(sh.access ? [sh.access] : []), "Reply here if the time needs to change."].join("\n");
      const held = await hold(biz, l, p, { heading: `Showing confirmation, ${whenSaid},`, subject: `Your showing at ${vacancyLabel(l)}, ${whenSaid}`, body });
      if (held.taskId) {
        const fresh = (await allVacancies(businessId)).find((x) => x.recordId === l.recordId) ?? l;
        const on = fresh.prospects.find((x) => x.id === p.id)?.showings.find((x) => x.id === sh.id);
        if (on) { on.holdTaskId = held.taskId; await save(businessId, fresh, "book"); }
      }
      return held.lines.join("\n");
    }
    if (!input.message?.trim()) return `What should the ${input.kind === "reminder" ? "reminder" : input.kind === "thanks" ? "thank-you" : "follow-up"} to ${p.name} say? Write it and it is held for your yes. Nothing was drafted.`;
    const heading = input.kind === "reminder" ? "Showing reminder" : input.kind === "thanks" ? "Thank-you" : "Follow-up";
    const held = await hold(biz, l, p, { heading, subject: input.subject?.trim() || vacancyLabel(l), body: input.message });
    return held.lines.join("\n");
  } catch (e) { if (e instanceof RefusedWrite) return e.words; throw e; }
}

export const LEASING_OPS: Record<string, OpSpec> = {
  open: {
    effect: "internal", creates: true, fields: OPEN_FIELDS, form: { newVacancy: z.boolean().optional().describe("true ONLY when the building already has a vacancy being leased and he says this is another space."), ...OPEN_PROVENANCE.shape }, notOnCard: ["stated", "inferred"],
    describe: "put a space up for lease with nobody on it yet: the building (propertyId) and the suite as said",
    example: { say: "put unit 1 at 400 Kestrel back up for lease", patch: { propertyId: 7, unit: "Unit 1" } },
    run: (biz, _row, patch, ctx) => openVacancyOp(biz, patch, ctx),
  },
};

export const PROSPECT_OPS: Record<string, OpSpec> = {
  add: {
    effect: "internal", creates: true, fields: ADD_FIELDS, form: ADD_FORM, notOnCard: ["stated", "inferred", "samePerson"],
    describe: "someone enquired about a vacant suite we are leasing (not a company with its own deal on his listing): on a vacancy by leasingRecordId, or a building by propertyId and unit (its vacancy opens when it has none); name exactly as said, or leadId for a web enquiry; stated names each fact he said (one not named is asked back, not kept); someone already on that vacancy (same email or number, same web enquiry, else same whole name) is asked about, never added twice, and one marked lost is taken back up by op reopen; they are not added to his contacts and nothing is sent",
    example: { say: "Dr. Patel of Bright Smile Dental called about Suite B at 1290 Raywood, needs 2,400 feet, saw the sign, 408 555 0142", patch: { leasingRecordId: 4, name: "Dr. Patel", company: "Bright Smile Dental", need: "2,400 feet for a dental office", source: "saw the sign", phone: "408 555 0142", stated: ["name", "company", "need", "source", "phone"] } },
    run: (biz, _row, patch, ctx) => addProspect(biz, patch, ctx),
  },
  update: {
    effect: "internal", fields: UPDATE_FIELDS, form: UPDATE_FORM,
    describe: "a prospect moved or a showing happened: showing (done, cancelled, no_show) and feedback, stage (signed closes the vacancy and releases the others; with a company's own deal on the suite, its dealId closes that deal won), lostWhy, their details, stepDone, nextStep and nextStepOn, a note; pass only what changed",
    example: { say: "Dr. Patel toured and liked it but wants more parking, next step send the parking plan Monday", patch: { showing: "done", feedback: "liked it but wants more parking", nextStep: "send the parking plan", nextStepOn: "2026-10-19" } },
    run: updateProspect,
  },
  book: {
    effect: "internal", form: SHOWING_FORM,
    describe: "a showing of the vacant suite for this prospect: on the calendar (its confirmation, held for his yes, is draft_prospect_message kind confirmation; nothing sent)",
    example: { say: "book Thursday 2pm at Suite B for the dental group, the lockbox is on the back door", patch: { when: "2026-10-22T14:00", access: "the lockbox is on the back door" } },
    run: bookShowing,
  },
  reopen: {
    effect: "internal", form: { need: z.string().trim().min(1).optional().describe("What they need now, in his words, when he says it.") },
    describe: "a prospect marked lost who enquired again: the same record open again, what was on file kept",
    example: { say: "Harbor Foods is back asking about Suite B" },
    run: reopenProspect,
  },
};

void LEASING_STAGES;
void SHOWING_STATUSES;
