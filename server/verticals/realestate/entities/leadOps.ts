/**
 * WHAT MAY BE DONE TO A LEAD, DECLARED ON ITS DESCRIPTION (the lead tool rebuilt on the descriptions, 10-18). A lead is a
 * person or a business on its way to a signed client, on a deal at its first stage: opened (op open), moved along its steps
 * with his notes, its next step and its day, where it came from and who referred it (op record), and his agreement's terms
 * and days kept (op agreement; his own form filled is fill_document agreement since step 5). Each op is
 * run by change_record on the lead found by its #id (none for op open), the patch checked by the op's typed form first; the
 * lead is written through its stores with its task (leadStore.ts), the deal through the deal's own ops and stores.
 *
 * A person is a contact's #id, or named (client with email and phone, the company, the referrer): matched to his contacts as
 * every person named is (personMatch.ts: number or email, else the whole name; several or a different number asked about),
 * else made a new contact through the contact contract.
 */
import { optionalRead } from "../../../notRead";
import { todayInZone } from "../../../entities/hisDay";
import { stageAfter, stageLabel } from "../../../../shared/dealStage";

import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../../inList";
import { dealParties, deals } from "../../../../drizzle/schema";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { getBusinessById } from "../../../db";
import { changeContact } from "../../../contacts";
import { PERSON, personOf, type Person } from "../../../personMatch";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { formBut, givenFields, neededFields, saidFields } from "../../../entities/saidFields";
import { wroteOnDeal } from "../lastList";
import { forClaude } from "../../../whichOne";
import type { Who } from "../../../today";
import { LEAD, LEAD_KINDS, LEAD_STEPS, type LeadStep } from "./lead";
import { CLIENT_ROLE, PROSPECT_ROLE, type DealKind } from "./vocabularies";
import { db, dealRec, isListingKind, said as sayWord, storeOfKind, writeDeal, type DealRec } from "./dealWrites";
import { factsOf, leadRows, saveLead as saveLeadRow, type Lead, type OpenLead } from "../leadStore";
import { movedSaid } from "../../../entities/writtenSaid";
import {
  KIND_SAY, SOURCE_SAY, STEP_SAY, agreementSpan, isOpenLead, leadLine, leadName, saveLead, sayDay, sayNextWhen, titleOf, withStep,
} from "../leadRules";
import { fillAgreement } from "../leadRealWork";
import { safeZone } from "../../../timezone";
import { dealInBook, dealOpen } from "./deal";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });
type Biz = { id: number; name: string; timezone: string };

async function bizOf(businessId: number): Promise<Biz> {
  const b = (await getBusinessById(businessId)) as { id: number; name: string; timezone?: string | null } | undefined;
  if (!b) refuse("Your account could not be read just now. Nothing was changed.");
  return { id: b!.id, name: b!.name, timezone: safeZone(b!.timezone) };
}
const todayIn = (tz: string | null | undefined) => todayInZone(safeZone(tz));

/** The lead as read through its stores, by its own #id; refused when it is gone. */
async function leadById(businessId: number, id: number): Promise<OpenLead> {
  const { LEAD_STORE } = await import("./index");
  const p = await LEAD_STORE.get(businessId, id);
  const [l] = p ? await leadRows(businessId, { taskId: [Number(p.facts.taskId)] }) : [];
  return l ?? refuse("That lead is not on file. Nothing was changed.");
}
async function leadRowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const { LEAD_STORE } = await import("./index");
  const p = await LEAD_STORE.get(businessId, id);
  return p ? rowOfProjection(LEAD, p) : fallback;
}

/** A contact of this business, on file and not merged away. */
async function contactOnFile(businessId: number, id: number): Promise<{ id: number; name: string } | null> {
  const { CONTACT_STORE } = await import("../../../entities/horizontal");
  const p = await CONTACT_STORE.get(businessId, id);
  return p && p.facts.removedAt == null ? { id: p.id, name: p.label } : null;
}

// ── What a step, a note, the next step and the touch do to a lead ────────────────

/** The day a step or a note happened: the day he gave, gone by; refused when it is still to come. */
function dayGoneBy(on: unknown, today: string): string {
  if (typeof on !== "string") return today;
  if (on > today) refuse(`Nothing was changed: the day of the step (${sayDay(on)}) is still to come. A step or a note is on a day gone by.`);
  return on;
}

/** A step, a note, what they need, the next step and its day and time, a touch: on the lead, and the lines that say it. Pure. */
function applyChanges(l: Lead, patch: Patch, tz: string, today: string): { lead: Lead; lines: string[]; notes: string[] } {
  const lines: string[] = [];
  const notes: string[] = [];
  let lead = l;
  const on = dayGoneBy(patch.on, today);
  const step = patch.step as LeadStep | undefined;
  if (step) {
    const r = withStep(lead, step, on);
    lead = r.lead;
    if (r.said) lines.push(`- ${r.said}, ${on === today ? "today" : sayDay(on)}.`);
    if (step === "lost" && typeof patch.note === "string") lead = { ...lead, lostWhy: patch.note };
  }
  const note = step === "lost" ? undefined : typeof patch.note === "string" ? patch.note : undefined;
  if (note) {
    lead = { ...lead, notes: [...lead.notes, { on, text: note }], lastTouchOn: on > lead.lastTouchOn ? on : lead.lastTouchOn };
    lines.push(`- Noted: ${note}`);
  }
  if (typeof patch.need === "string" && patch.need !== lead.need) { lead = { ...lead, need: patch.need }; lines.push(`- Needs: ${patch.need}.`); }
  const nextStep = typeof patch.nextStep === "string" ? patch.nextStep : undefined;
  const nextOn = typeof patch.nextStepOn === "string" ? patch.nextStepOn : undefined;
  if (typeof patch.nextStepAt === "string" && !nextOn) refuse("A next step's time needs its day (nextStepOn). Nothing was changed.");
  if (nextStep || nextOn) {
    if (!nextStep && !lead.nextStep) refuse("What is the next step on that day? Nothing was changed.\n\n" + forClaude("pass nextStep, his words for it, with nextStepOn."));
    lead = { ...lead, nextStep: nextStep ?? lead.nextStep };
    if (nextOn) {
      lead.nextStepOn = nextOn;
      if (typeof patch.nextStepAt === "string") lead.nextStepAt = patch.nextStepAt; else delete lead.nextStepAt;
    } else { delete lead.nextStepOn; delete lead.nextStepAt; }
    lines.push(`- Next: ${lead.nextStep}${lead.nextStepOn ? `, ${sayNextWhen(lead, tz)} (on Today that day)` : ", no day kept"}.`);
    if (!lead.nextStepOn) notes.push(forClaude("no day or time was stored for the next step. If he said when, op record with nextStepOn (YYYY-MM-DD) and nextStepAt (HH:MM) stores it."));
  } else if (step && step !== l.step && lead.nextStep) {
    // A step moved keeps the next step he set, and says so.
    lines.push(`- Kept: next: ${lead.nextStep}${lead.nextStepOn ? `, ${sayNextWhen(lead, tz)}` : ""}.`);
  }
  if (patch.touched === true && !step && !note) {
    lead = { ...lead, lastTouchOn: on > lead.lastTouchOn ? on : lead.lastTouchOn };
    lines.push(`- Touched ${on === today ? "today" : sayDay(on)}.`);
  }
  return { lead, lines, notes };
}

/** A lead signed or lost on a deal other leads are still open on: the lead alone closes; the deal stays. Pure. */
function sharedDealLine(deal: DealRec, step: "signed" | "lost", others: Lead[]): string {
  const where = isListingKind(deal.kind) ? "listing" : "deal";
  // resolver-ok: a stage label said in lower case for display
  return `- ${step === "signed" ? "Signed: this lead is closed" : "The lead is lost"}. ${deal.title} stays open at ${stageLabel(deal.kind, deal.stage).toLowerCase()}, with ${others.length} other lead${others.length === 1 ? "" : "s"} on this ${where}: ${others.map((l) => leadName(l)).join("; ")}.`;
}

/**
 * A SIGNING: the deal's one stage moves by the event (L29, shared/dealStage.ts stageAfter "engaged": a listing to marketing, a
 * management deal to active; a tenant's or buyer's deal stays where it is), through the deal's own op set_stage.
 */
async function onSigned(businessId: number, deal: DealRec, reason: string): Promise<string> {
  const to = stageAfter(deal.kind, deal.stage, "engaged");
  if (!to) return `- Signed: off the leads list. ${deal.title} stays at ${stageLabel(deal.kind, deal.stage).toLowerCase()}.`;
  const { dealOpOnItsDoor } = await import("./dealOps");
  const words = await dealOpOnItsDoor(businessId, deal.id, "set_stage", { stage: to }, reason);
  const now = await dealRec(businessId, deal.id);
  // resolver-ok: a stage label said in lower case for display
  return now?.stage === to ? `- Signed: ${deal.title} is at ${stageLabel(deal.kind, to).toLowerCase()} now, off the leads list.` : `- Signed, but ${deal.title} was not moved to ${stageLabel(deal.kind, to).toLowerCase()}: ${words}`;
}

/** A lost lead closes its deal lost, through the deal's own op close (its open closings end with it). */
async function onLost(businessId: number, deal: DealRec, why: string): Promise<string> {
  const { dealOpOnItsDoor } = await import("./dealOps");
  return `- ${await dealOpOnItsDoor(businessId, deal.id, "close", { outcome: "lost" }, why)}`;
}

/** A signed lead's next step goes on as its own task on the deal, on its day and time; the lead keeps it as it was. */
async function carryNextStep(biz: Biz, l: Lead, deal: { id: number; title: string }): Promise<string> {
  if (!l.nextStep) return "";
  const { endOfDay, resolveDueAt } = await import("../../../timezone");
  const { dealValues, forValues } = await import("../../../taskTies");
  const { createTask } = await import("../../../taskStore");
  const dueAt = l.nextStepOn ? (l.nextStepAt ? resolveDueAt(`${l.nextStepOn}T${l.nextStepAt}`, biz.timezone) : endOfDay(l.nextStepOn, biz.timezone)) : null;
  await createTask(biz.id, {
    title: l.nextStep.slice(0, 512), description: null, dueAt, status: "pending", kind: "needs_you",
    ...(l.nextStepOn && !l.nextStepAt ? { dueDay: l.nextStepOn } : {}),
    ...dealValues({ id: deal.id, title: deal.title }),
    ...(l.contactId != null ? forValues({ id: l.contactId, name: l.client }) : {}),
  });
  return `- ${l.nextStep} goes on as its own task on ${deal.title}${l.nextStepOn ? `, ${sayNextWhen(l, biz.timezone)}, on Today that day` : ", no day kept"}.`;
}

/** What a lead's end does to its deal: the lead alone when others are open on it; else the deal engaged or lost. */
async function endEffects(biz: Biz, deal: DealRec, lead: Lead, was: LeadStep | null, others: OpenLead[], reason: string): Promise<string[]> {
  const out: string[] = [];
  const ends = (lead.step === "signed" && was !== "signed") || (lead.step === "lost" && was !== "lost");
  if (!ends) return out;
  if (others.length) out.push(sharedDealLine(deal, lead.step as "signed" | "lost", others));
  else if (lead.step === "signed") out.push(await onSigned(biz.id, deal, reason));
  else out.push(await onLost(biz.id, deal, lead.lostWhy || reason));
  if (lead.step === "signed") out.push(await carryNextStep(biz, lead, deal));
  return out.filter(Boolean);
}

/** Who referred it: a contact on file by #id (renamed when he gives the whole name now), or the person named, matched or made. */
async function referrerOf(businessId: number, patch: Patch, said: string, again: string): Promise<{ name: string; contactId: number | null; note?: string } | null> {
  const id = typeof patch.referrerContactId === "number" ? patch.referrerContactId : null;
  const given = patch.referrer && typeof patch.referrer === "object" ? patch.referrer as Person : null;
  const name = typeof patch.referrerName === "string" ? patch.referrerName : given?.name ?? "";
  if (id != null) {
    const c = await contactOnFile(businessId, id) ?? refuse(`There is no contact #${id} for who referred it. Nothing was changed.`);
    if (name && name !== c.name) {
      const ok = await changeContact(businessId, c.id, { name }).then(() => true, () => false);
      if (!ok) refuse(`I could not change the name of ${c.name} to ${name}. Nothing was changed.`);
      return { name, contactId: c.id };
    }
    return { name: c.name, contactId: c.id };
  }
  if (!name) return null;
  const who = await personOf(businessId, { ...(given ?? {}), name }, said, { again, idField: "referrerContactId" });
  if ("ask" in who) return refuse(who.ask);
  return { name: who.name, contactId: who.id };
}

/** Where it came from, on the deal's own columns too, through the deal's store. */
async function sourceOnDeal(businessId: number, deal: DealRec, source: string | undefined, referrerId: number | null, reason: string): Promise<void> {
  const patch = { ...(source ? { sourceKind: source } : {}), ...(referrerId != null ? { sourceContactId: referrerId } : {}) };
  if (Object.keys(patch).length) await writeDeal(businessId, deal, patch, "source", { undo: "his", domain: true, said: reason });
}

// ── A new lead ───────────────────────────────────────────────────────────────────

const LC = LEAD as unknown as EntityContract;
/** The lead's agreement: its own op (agreement), never a fact of the open or of op record. */
const BY_AGREEMENT = {
  agreementTitle: "the agreement is the lead's op agreement", agreementFiledOn: "the agreement is the lead's op agreement",
  agreementStartsOn: "the agreement is the lead's op agreement", agreementEndsOn: "the agreement is the lead's op agreement",
};
/** A new lead's facts: the lead's create form (its contract, rule 1) but what the open works out and the agreement's. */
const OPEN_FIELDS = formBut(LC.createShape, {
  taskId: "the lead's task is made with it", step: "a new lead starts at new; a step further on is the op's own step",
  openedOn: "the day it opens", lastTouchOn: "the newest day of a step or note, else the day it opens",
  lostWhy: "why it was lost is the note said with step lost", ...BY_AGREEMENT,
});
/** What he said of a new lead, fact by fact (provenance, every fact but links): one passed and not stated, or guessed, is asked back, not kept. */
const OPEN_SAID = saidFields(LC, OPEN_FIELDS, {
  // The owner's call (10-20): the gate covers what it always covered; who the lead is and who referred it are not held.
  client: "the person named is matched to his contacts; never asked back", referrerName: "who referred it is matched to his contacts; never asked back",
});
const OPEN_PROVENANCE = provenanceForm([[LC, OPEN_SAID]]);
const REFERRER = { referrer: PERSON.optional().describe("Who referred it, named here with their email or number when he gave them (referrerName alone is their name): matched to his contacts, or made a new contact.") };
const STEP_FORM = {
  step: z.enum(LEAD_STEPS).optional().describe("The step it is at now, when he says one: first_call, meeting, proposal, signed or lost."),
  on: (LEAD.updateShape as Record<string, z.ZodTypeAny>).lastTouchOn.optional().describe("The day the step or the note happened, YYYY-MM-DD, a day gone by; today when he gives none."),
  note: z.string().trim().min(1).optional().describe("What happened, or why it was lost, VERBATIM."),
};
const OPEN_FORM = {
  ...STEP_FORM,
  dealId: z.number().int().positive().optional().describe("An open deal to put the new lead on, by #id (on a listing, the person is a prospect on it). Without it a deal is opened at its first stage."),
  // D7 (the owner's yes, 10-21; trace 3979): "needs 3,000 sf of office" was passed as tenant_rep but not named stated, so it was
  // asked back four times and no lead opened. What he says they need IS the kind, read by Claude; nothing is guessed by code.
  // F3/01 (10-22, the owner's rule: the model decides, code never overrides it): D7's words above did not hold; the kind passed
  // and not named in stated was still held back by the gate and the lead never opened. The kind is now Claude's reading, kept.
  kind: z.enum(LEAD_KINDS).optional().describe("Without dealId: the deal's kind, YOUR reading of what his words say they need: someone who needs space to lease is tenant_rep (space to buy: buyer_rep); an owner leasing or selling a building is listing_lease or listing_sale; an owner whose building he will manage is management. Always pass it: the lead opens with it and it is kept, said back as your reading unless he named the kind himself (then name kind in stated). Never ask him for it."),
  email: z.string().trim().min(3).max(320).optional().describe("The person's email, as said: with client, it finds them in his contacts first."),
  phone: z.string().trim().min(7).max(40).optional().describe("The person's phone, as said: with client, it finds them in his contacts first."),
  samePerson: z.boolean().optional().describe("Only on his word: true when he says the client named is the contact of that name on file, false when someone new."),
  companyContactId: z.number().int().positive().optional().describe("The company's own contact #id, when it is on file: the person is tied to it. Without it, the company he named is matched to his contacts by its whole name (or made one) and the person is tied to it."),
  newDeal: z.boolean().optional().describe("true when he says it is a new deal for a contact already on an open one."),
  ...REFERRER,
  ...OPEN_PROVENANCE.shape,
};

/**
 * THE LEAD'S KIND IS CLAUDE'S READING, KEPT (F3/01, the bridge 10-22; the owner's rule: the model decides, code never overrides
 * it). "Needs 3,000 sf of office" passed as tenant_rep, not named in stated or named under inferred, was held by the gate and
 * the lead never opened. The kind Claude passes, or the value it names for kind under inferred, opens the lead and is kept on
 * its deal; it is taken out of the gate, never held, refused or asked back. `his` is whether he named the kind himself (kind
 * in stated, not under inferred): otherwise it is said as Claude's reading. Typed fields only; no words are read. Pure.
 */
function kindRead(raw: Patch): { patch: Patch; kind: unknown; his: boolean } {
  const stated = Array.isArray(raw.stated) ? (raw.stated as unknown[]) : null;
  const inferred = Array.isArray(raw.inferred) ? (raw.inferred as unknown[]) : null;
  const isKind = (g: unknown) => !!g && typeof g === "object" && (g as { fact?: unknown }).fact === "kind";
  const guess = inferred?.find(isKind) as { value?: unknown } | undefined;
  const { kind: passed, ...rest } = raw;
  return {
    patch: { ...rest, ...(stated ? { stated: stated.filter((n) => n !== "kind") } : {}), ...(inferred ? { inferred: inferred.filter((g) => !isKind(g)) } : {}) },
    kind: passed ?? guess?.value,
    his: !!stated?.includes("kind") && !guess, // parse-only: a typed fact name in the stated list, never his words
  };
}

async function openLead(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  // The kind is Claude's reading, kept (kindRead); every other fact is kept only when he said it.
  const read = kindRead(rawPatch);
  const { patch, asked } = gateSaid(OPEN_PROVENANCE, read.patch, neededFields(LC, OPEN_SAID), "change_record op record on the lead with that fact, and the fact named in stated, keeps it.");
  const today = todayIn(biz.timezone);
  const client = typeof patch.client === "string" ? patch.client : "";
  const company = typeof patch.company === "string" ? patch.company : "";
  const contactId = typeof patch.contactId === "number" ? patch.contactId : null;
  const dealId = typeof patch.dealId === "number" ? patch.dealId : null;
  if (client && contactId != null) refuse("The person is either given by contactId or named (client), not both. Nothing was opened.\n\n" + forClaude("pass contactId for a contact by #id; or client (with email and phone when he gave them), matched to his contacts or added."));
  if (client && company && client.trim().toLowerCase() === company.trim().toLowerCase()) refuse(`Nothing was opened: the person and the company came as the same name, ${company}.\n\n${forClaude("client is the PERSON he named with it; company is the business. When he named no person, pass company alone.")}`);
  if (!dealId && !client && contactId == null && !company && typeof patch.companyContactId !== "number") refuse(`Who is the lead? Nothing was opened.\n\n${forClaude("a new lead needs contactId (a person on file), client (a new person), or the company (companyContactId on file, or company), and kind unless dealId names its deal.")}`);
  if (typeof patch.step === "string" && patch.step === "new") refuse("A new lead starts at new; pass step only when he says it is further on. Nothing was opened.");
  dayGoneBy(patch.on, today);
  let deal = dealId != null ? await dealRec(businessId, dealId) : null;
  if (dealId != null && (!deal || !dealInBook(deal))) refuse(`There is no deal #${dealId} in the book. Nothing was opened.`);
  const kind = (deal ? deal.kind : read.kind) as DealKind | undefined;
  // No kind passed: Claude is told to pass its own reading; he is never asked (the owner's rule, 10-22).
  if (!kind || (LEAD_KINDS as readonly string[]).indexOf(kind) < 0) refuse(`Nothing was opened.\n\n${forClaude(`a new lead needs kind (${LEAD_KINDS.join(", ")}): your reading of what his words say they need. Call again now with it; it is kept and said as your reading. Never ask him for it.`)}`);
  /** The kind said back as Claude's reading, with his words of what they need when he gave them (F3/01). */
  const kindSaid = !deal && !read.his ? `- Opened as a ${KIND_SAY[kind!] ?? kind} lead${typeof patch.need === "string" && patch.need.trim() ? `, from "${patch.need.trim()}"` : ""}.` : "";
  let person = contactId != null ? await contactOnFile(businessId, contactId) ?? refuse(`There is no contact #${contactId}. Nothing was opened.`) : null;
  // The person named: matched to his contacts (number or email, else the whole name), or made a new contact.
  let personMade = false;
  if (!person && client) {
    const who = await personOf(businessId, { name: client, ...(typeof patch.email === "string" ? { email: patch.email } : {}), ...(typeof patch.phone === "string" ? { phone: patch.phone } : {}), ...(typeof patch.samePerson === "boolean" ? { samePerson: patch.samePerson } : {}) }, ctx.reason, { again: "op open again", idField: "contactId" });
    if ("ask" in who) refuse(who.ask);
    person = { id: (who as { id: number }).id, name: (who as { name: string }).name };
    personMade = (who as { made: boolean }).made;
  }
  // A contact already on an open deal: the lead goes on that deal only by its #id, or on a new one when he says so.
  if (!deal && person && !personMade && patch.newDeal !== true) {
const mine = await (await db()).select({ dealId: dealParties.dealId }).from(dealParties).where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, person.id), isNull(dealParties.removedAt)));
    const open = mine.length ? (await (await db()).select().from(deals).where(and(eq(deals.businessId, businessId), inList(deals.id, mine.map((m) => m.dealId))))).filter((d) => dealOpen(d)) : [];
    if (open.length) refuse([`${person.name} is already on ${open.length === 1 ? "a deal that is open" : `${open.length} open deals`}. Put the lead on ${open.length === 1 ? "it" : "one of them"} (dealId), or say it is a new deal (newDeal). Nothing was opened:`,
      ...open.map((d) => `- #${d.id} ${d.title} (${KIND_SAY[d.kind] ?? d.kind}, ${sayWord(d.stage)})`)].join("\n"));
  }
  // Every check has passed: now the writes.
  const notes: string[] = [];
  const referrer = await referrerOf(businessId, patch, ctx.reason, "op open again");
  if (referrer?.note) notes.push(referrer.note);
  // The company he named, LINKED AT CREATION BY ITS #ID (RC1, the owner 10-23): by its #id, or matched by its whole name among his
  // contacts (one of that name is asked about) or made one; for the person's tie, and the lead's own company (companyContactId).
  let company_: { id: number; name: string; made: boolean } | null = null;
  if (typeof patch.companyContactId === "number") {
    const co = await contactOnFile(businessId, patch.companyContactId) ?? refuse(`There is no contact #${patch.companyContactId}. Nothing was opened.`);
    company_ = { id: co.id, name: co.name, made: false };
  } else if (company) {
    const co = await personOf(businessId, { name: company }, ctx.reason, { again: "op open again", idField: "companyContactId" });
    if ("ask" in co) refuse(co.ask);
    company_ = co as { id: number; name: string; made: boolean };
  }
  // THE LEAD IDENTITY RULE (leadIdentity.ts; RC1, the owner 10-23): his open lead of this person and company is the lead he means.
  if (person || company_) {
    const { sameLeadOf } = await import("../leadIdentity");
    const open = (await leadRows(businessId, person ? { contactId: [person.id] } : { companyContactId: [company_!.id] })).filter((l) => isOpenLead(l));
    const same = sameLeadOf(open, { contactId: person?.id ?? null, companyContactId: company_?.id ?? null });
    if (same && patch.newDeal !== true) refuse(`${leadName(same)} is already an open lead, #${same.id}, on deal #${same.dealId}. Nothing was opened.\n\n${forClaude("op record on that lead records its step or note; the same call with newDeal true opens another deal for them, when he says so.")}`);
  }
  /** Who the deal is for: the person, else the company (by its #id, linked at creation, RC1). */
  const clientOf = person ?? (company_ ? { id: company_.id, name: company_.name } : null);
  /** The company's name: as he said it, else as its contact by #id holds it. */
  const companyName = company || company_?.name || "";
  const source = (patch.source as string | undefined) ?? (referrer ? "referral" : undefined);
  if (!deal) {
    // The deal identity rule (dealIdentity.ts), as every path that opens a deal asks it; a lead opens with no space, so it finds none.
    const same = clientOf ? await (await import("../dealIdentity")).sameDealOf(businessId, { kind: kind!, clientId: clientOf.id }) : null;
    if (same && patch.newDeal !== true) refuse(`${clientOf!.name} already has this deal open, #${same.id} ${same.title}. Put the lead on it (dealId), or say it is a new deal (newDeal). Nothing was opened.`);
    const w = await storeOfKind(kind!).create(businessId, { kind, title: companyName || person?.name || client, stage: "prospect", ...(source ? { sourceKind: source } : {}), ...(referrer?.contactId != null ? { sourceContactId: referrer.contactId } : {}) }, { op: "open", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
    deal = await dealRec(businessId, (w as { id: number }).id);
    if (!deal) refuse("The lead's deal could not be read back just now.");
  } else await sourceOnDeal(businessId, deal, source, referrer?.contactId ?? null, ctx.reason);
  const d = deal!;
  // A person put on a listing's deal by its #id is a prospect on it; a lead that opens its own deal is its client.
  const prospect = dealId != null && isListingKind(d.kind);
  // The person, else the company, on the deal by its #id (RC1: a deal always links its client at creation).
  if (clientOf) {
    const role = prospect ? PROSPECT_ROLE : CLIENT_ROLE[d.kind as DealKind];
    const { DEAL_PARTY_STORE } = await import("./index");
    const w = await DEAL_PARTY_STORE.create(businessId, { dealId: d.id, contactId: clientOf.id, role }, { ifAbsent: true, op: "create", said: ctx.reason });
    if (!w.ok && !w.exists) notes.push(`${clientOf.name} could not be put on ${d.title} as ${prospect ? "a prospect" : `the ${role}`}: ${w.refused}`);
  }
  const name = person?.name ?? (companyName ? "" : d.title);
  let fresh: Lead = {
    dealId: d.id, client: name, contactId: person?.id ?? null, ...(companyName ? { company: companyName } : {}), ...(company_ ? { companyContactId: company_.id } : {}), kind: d.kind,
    ...(typeof patch.need === "string" ? { need: patch.need } : {}), ...(source ? { source: source as Lead["source"] } : {}),
    ...(referrer ? { referrer: { name: referrer.name, contactId: referrer.contactId } } : {}),
    step: "new", openedOn: today, lastTouchOn: today, steps: [{ step: "new", on: today }], notes: [],
  };
  const moved = applyChanges(fresh, { ...patch, need: undefined }, biz.timezone, today);
  fresh = moved.lead;
  // Its last touch is the newest day he gave for a step or a note; with none, the day it opened.
  const given = [...fresh.steps.slice(1).map((x) => x.on), ...fresh.notes.map((n) => n.on)].filter(Boolean).sort();
  if (given.length) fresh = { ...fresh, lastTouchOn: given[given.length - 1] };
  const others = (await leadRows(businessId, { dealId: [d.id] })).filter((l) => isOpenLead(l));
  const saved = await saveLeadRow(businessId, fresh, null, { close: !isOpenLead(fresh), who: "owner", title: titleOf(fresh), deal: { id: d.id, title: d.title }, said: ctx.reason });
  if (!saved.ok) refuse(`I opened the deal for ${leadName(fresh)} but could not keep the lead just now.`);
  // The person tied to the company he named, by the company's own #id.
  let tied = "";
  if (person && company_) {
    const co = company_;
    const { setEntityLink } = await import("../../../contactEntities");
    tied = co && (await setEntityLink(businessId, person.id, co.id, "", false, undefined, null).catch((e) => optionalRead("setEntityLink (an empty answer is used in its place)", e) ?? false)) ? `- ${person.name} is tied to ${co.name}${company_?.made ? " (added to your contacts as a company)" : ""}.` : `- ${person.name} is not tied to the company: ${co ? "the tie could not be saved just now" : `there is no contact #${patch.companyContactId}`}.`;
  }
  // A company-only lead's company, made a contact for it, is said (RC1: linked at creation, by its #id).
  if (!person && company_?.made) tied = `- ${company_.name} is in your contacts now (contact #${company_.id}), as the lead's company.`;
  // What the turn worked on: this deal (lastList.ts), so "that lead" and "it" point here next.
  wroteOnDeal(businessId, d.id);
  const ends = await endEffects(biz, d, fresh, "new", others, ctx.reason);
  const [made] = saved.ok ? await leadRows(businessId, { taskId: [saved.taskId] }) : [];
  const after = made ? await leadRowNow(businessId, made.id, EMPTY(leadName(fresh))) : EMPTY(leadName(fresh));
  // WHAT IS ON FILE (rule 5): the lead as its store read it back after the write, never what was sent.
  const kept: Lead = made ?? fresh;
  const text = [
    `**Lead opened: ${leadName(kept)}** (${KIND_SAY[d.kind] ?? d.kind})${after.id ? `, lead #${after.id}` : ""}.`,
    `- ${dealId != null ? `It is on ${d.title}` : `It is on your deals now: ${d.title}`}, at ${sayWord(d.stage)}.`,
    kindSaid,
    kept.referrer ? `- Referred by ${kept.referrer.name}.` : kept.source ? `- Source: ${SOURCE_SAY[kept.source]}.` : "- Where it came from is not said yet.",
    kept.need ? `- Needs: ${kept.need}.` : "",
    ...(made ? [`- ${leadLine(made, today)}`] : []),
    tied,
    ...ends,
    ...(notes.length ? ["Not kept:", ...notes.map((n) => `- ${n}`)] : []),
  ].filter(Boolean).join("\n") + moved.notes.map((n) => `\n\n${n}`).join("") + (asked ? `\n\n${asked}` : "")
    + `\n\n${forClaude(`the lead is #${after.id} on deal #${d.id} ("${d.title}")${kindSaid ? `; its kind (${KIND_SAY[d.kind] ?? d.kind}) is your reading of his words, not a kind he named: say it as that, never ask him for it` : ""}${person ? `; ${person.name} is contact #${person.id}` : ""}${fresh.referrer?.contactId ? `; the referrer is contact #${fresh.referrer.contactId} (a correction of that name is op record with referrerContactId and referrerName)` : ""}.`)}`;
  return { before: EMPTY(after.label), after, changed: [{ field: "step", after: STEP_SAY[fresh.step] }], said: text };
}

// ── A lead on file ───────────────────────────────────────────────────────────────

/** What he says of a lead on file: its update form (its contract, rule 1) but the facts another path keeps. */
const RECORD_FIELDS = formBut(LC.updateShape, {
  contactId: "the person on a lead is its deal's party, changed on the deal", lastTouchOn: "a touch is touched, or the day of a step or note (on)",
  ...BY_AGREEMENT,
});
/** The facts op record writes by their own rules (a step, a note, the next step, where it came from); every other as said. */
const BY_THEIR_RULES = ["step", "need", "source", "referrerName", "referrerContactId", "nextStep", "nextStepOn", "nextStepAt"];
const RECORD_FORM = { ...STEP_FORM, ...REFERRER, touched: z.boolean().optional().describe("true when he says he was in touch with them (on the day in on; today when none).") };

/**
 * WHAT HE SAYS OF A LEAD ON FILE (op record; and Today's "They signed" and "It is lost"): a step dated, a note, what they
 * need, the next step and its day and time, a touch, where it came from and who referred it. A lead signed or lost closes
 * with its task; its deal goes to engaged or lost, unless other leads are still open on it.
 */
export async function recordOnLead(businessId: number, lead: OpenLead, patch: Patch, reason: string, who: Who): Promise<string> {
  const biz = await bizOf(businessId);
  const today = todayIn(biz.timezone);
  const deal = await dealRec(businessId, lead.dealId);
  if (!deal || !dealInBook(deal)) refuse(`The deal behind the lead ${leadName(lead)} is no longer in the book. Nothing was changed.`);
  const step = patch.step as LeadStep | undefined;
  if (!isOpenLead(lead) && step && step !== lead.step) {
    refuse(lead.step === "signed" ? `${leadName(lead)} has signed; the lead is closed and the deal is ${sayWord(deal!.stage)}. Nothing was changed.`
      : `${leadName(lead)} is marked lost${lead.lostWhy ? ` (${lead.lostWhy})` : ""}. Nothing was changed. To carry it on, reopen the deal (change_record kind deal op close, outcome reopen).`);
  }
  const { taskId: _t, closed: _c, id: _i, version: _v, termRows: _r, ...stored } = lead;
  const before = JSON.stringify(stored);
  let next: Lead = { ...stored };
  const lines: string[] = [];
  const notKept: string[] = [];
  if (patch.referrerName != null || patch.referrerContactId != null || patch.referrer != null || patch.source != null) {
    const referrer = await referrerOf(businessId, patch, reason, "op record again");
    if (referrer?.note) notKept.push(referrer.note);
    const src = (patch.source as Lead["source"] | undefined) ?? (referrer ? "referral" : undefined);
    if (src) next.source = src;
    if (referrer) next.referrer = { name: referrer.name, contactId: referrer.contactId };
    await sourceOnDeal(businessId, deal!, src, referrer?.contactId ?? null, reason);
    lines.push(next.referrer ? `- Referred by ${next.referrer.name}.` : `- Source: ${SOURCE_SAY[next.source!]}.`);
  }
  const moved = applyChanges(next, patch, biz.timezone, today);
  next = moved.lead;
  lines.push(...moved.lines);
  // Every other fact of op record he gave, as he said it (the lead's update form): its name, its company, why it was lost.
  const own = next as unknown as Record<string, unknown>;
  for (const [n, v] of Object.entries(givenFields(patch, RECORD_FIELDS.filter((x) => BY_THEIR_RULES.indexOf(x) < 0)))) {
    if (own[n] !== v) { own[n] = v; lines.push(`- ${LC.fieldLabel(n)}: ${String(v)}.`); }
  }
  if (JSON.stringify(next) === before) {
    const kept = lead.notes.length ? [`- Its notes: ${lead.notes.map((n) => `${n.on}: "${n.text}"`).join("; ")}.`] : ["- No note is kept on it."];
    return [`Nothing was changed on the lead ${leadName(lead)}.`, `- ${leadLine(lead, today)}`, ...kept].join("\n");
  }
  if (!(await saveLead(businessId, next, lead, !isOpenLead(next), who, { id: deal!.id, title: deal!.title }, reason))) refuse(`I could not save the lead ${leadName(lead)} just now: it was changed by something else at the same moment. Nothing was changed.`);
  const others = (await leadRows(businessId, { dealId: [deal!.id] })).filter((l) => l.id !== lead.id && isOpenLead(l));
  const ends = await endEffects(biz, deal!, next, lead.step, others, reason);
  wroteOnDeal(businessId, deal!.id);
  // WHAT IS ON FILE NOW (rule 5): the lead read back after the save; each fact that moved, the steps and notes it kept.
  const back = (await leadRows(businessId, { taskId: [lead.taskId] }))[0] ?? null;
  const keptNow: Lead = back ?? next;
  const onFile = [
    ...movedSaid(LEAD as unknown as EntityContract, factsOf(lead), factsOf(keptNow)),
    ...keptNow.steps.slice(lead.steps.length).map((x) => `${STEP_SAY[x.step] ?? x.step}, ${x.on === today ? "today" : sayDay(x.on)}`),
    ...keptNow.notes.slice(lead.notes.length).map((n) => `noted: ${n.text}`),
  ];
  return [
    `**Lead: ${leadName(keptNow)}**`,
    `- On file now: ${onFile.join("; ") || "nothing new"}.`,
    ...ends,
    ...(notKept.length ? ["Not kept:", ...notKept.map((d) => `- ${d}`)] : []),
    isOpenLead(keptNow) ? `- ${leadLine(keptNow, today)}` : "",
  ].filter(Boolean).join("\n") + moved.notes.map((n) => `\n\n${n}`).join("");
}

async function record(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const lead = await leadById(businessId, row!.id);
  const text = await recordOnLead(businessId, lead, patch, ctx.reason, "owner");
  const after = await leadRowNow(businessId, row!.id, row!);
  return { before: row!, after, changed: Object.keys(patch).filter((f) => LEAD.fields[f]).map((f) => ({ field: f, before: String(row!.fields[f] ?? ""), after: String(after.fields[f] ?? "") })), said: text };
}

/** Today's Done on a lead's task: "They signed" or "It is lost", by the lead its task carries (index.ts doneAnswer). */
export async function leadEndedOnToday(businessId: number, lead: OpenLead, step: "signed" | "lost", said: string, who: Who): Promise<string> {
  try { return await recordOnLead(businessId, lead, { step }, said, who); }
  catch (e) { if (e instanceof RefusedWrite) return e.words; throw e; }
}

// ── His agreement for the lead ───────────────────────────────────────────────────

const AGREEMENT_FORM = {
  terms: z.record(z.string().trim().min(1).max(120), z.string().trim().min(1)).optional().describe("The agreement's terms, VERBATIM, by his form's names: {\"commissions\":\"3%\",\"term\":\"12 months\"}."),
  startsOn: (LEAD.updateShape as Record<string, z.ZodTypeAny>).agreementStartsOn.optional().describe("The agreement's start, YYYY-MM-DD."),
  endsOn: (LEAD.updateShape as Record<string, z.ZodTypeAny>).agreementEndsOn.optional().describe("Its end, YYYY-MM-DD."),
};

async function agreement(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const biz = await bizOf(businessId);
  const lead = await leadById(businessId, row!.id);
  const deal = await dealRec(businessId, lead.dealId);
  if (!deal || !dealInBook(deal)) refuse(`The deal behind the lead ${leadName(lead)} is no longer in the book. Nothing was changed.`);
  const terms = (patch.terms as Record<string, string> | undefined) ?? {};
  const startsOn = patch.startsOn as string | undefined, endsOn = patch.endsOn as string | undefined;
  const s = startsOn ?? lead.agreement?.startsOn, e = endsOn ?? lead.agreement?.endsOn;
  if (s && e && e < s) refuse(`The agreement's end (${e}) is before its start (${s}). Nothing was changed.`);
  if (!Object.keys(terms).length && !startsOn && !endsOn) refuse("Nothing was given for the agreement. Nothing was changed.");
  const { taskId: _t, closed: _c, id: _i, version: _v, termRows: _r, ...stored } = lead;
  let next: Lead = { ...stored, agreement: { ...(stored.agreement ?? { terms: {} }), terms: { ...(stored.agreement?.terms ?? {}), ...terms }, ...(startsOn ? { startsOn } : {}), ...(endsOn ? { endsOn } : {}) } };
  const lines: string[] = [];
  if (Object.keys(terms).length) lines.push(`- Its terms kept: ${Object.entries(terms).map(([k, v]) => `${k} ${v}`).join("; ")}.`);
  if (startsOn || endsOn) lines.push(`- The agreement's days are kept: ${agreementSpan(next)}.`);
  if (!(await saveLead(businessId, next, lead, false, null, { id: deal!.id, title: deal!.title }, ctx.reason))) refuse(`I could not save the lead ${leadName(lead)} just now: it was changed by something else at the same moment. Nothing was changed.`);
  wroteOnDeal(businessId, deal!.id);
  const after = await leadRowNow(businessId, row!.id, row!);
  return { before: row!, after, changed: [], said: [`**Agreement: ${leadName(next)}**`, ...lines].join("\n") };
}

/**
 * HIS AGREEMENT FILLED FOR A LEAD (fill_document agreement, since step 5): his representation or listing agreement
 * (his own form) filled from the lead's deal and the terms kept on the lead, filed with the deal, and the lead marked with
 * what was filed. Nothing is sent.
 */
export async function fillLeadAgreement(businessId: number, leadId: number, templateId: number | null, said: string): Promise<string> {
  try {
    const biz = await bizOf(businessId);
    const lead = await leadById(businessId, leadId);
    const deal = await dealRec(businessId, lead.dealId);
    if (!deal || !dealInBook(deal)) refuse(`The deal behind the lead ${leadName(lead)} is no longer in the book. Nothing was filled.`);
    const filled = await fillAgreement(biz, deal!, lead, "", templateId);
    if (!filled.ok) return [`**Agreement: ${leadName(lead)}**`, ...filled.lines].join("\n");
    const { taskId: _t, closed: _c, id: _i, version: _v, termRows: _r, ...stored } = lead;
    const next: Lead = { ...stored, agreement: { ...(stored.agreement ?? { terms: {} }), filedOn: todayIn(biz.timezone), title: filled.title } };
    const saved = await saveLead(businessId, next, lead, false, null, { id: deal!.id, title: deal!.title }, said);
    wroteOnDeal(businessId, deal!.id);
    return [`**Agreement: ${leadName(lead)}**`, ...filled.lines, ...(saved ? [] : [`The lead could not be marked with the filed agreement just now: it was changed by something else at the same moment. The form itself is filed.`])].join("\n");
  } catch (e) { if (e instanceof RefusedWrite) return e.words; throw e; }
}

export const LEAD_OPS: Record<string, OpSpec> = {
  open: {
    effect: "internal", creates: true, fields: OPEN_FIELDS, form: OPEN_FORM, notOnCard: ["stated", "inferred", "samePerson"],
    describe: "open a lead or a referral: the person by contactId, or named as client (with email and phone when said: matched to his contacts by number or email, else by whole name, several or a different number asked about, else added), company (or companyContactId, its contact by #id: the person tied to it, and the lead's company; a lead of the same person and company already open is pointed to), kind (unless dealId puts it on an open deal; on a listing they are a prospect on it), need, source, who referred it (referrerContactId, or referrerName / referrer for the person named, matched or added), and a step, a note or the next step when he says them; stated names every fact he said (one not named is asked back, not kept), but kind, your reading of what they need, is always kept and said as your reading; a new lead is a deal at its first stage",
    example: { say: "Dana Okafor called from my sign at 12 Fixture Way; she wants space for Harbor Studio", patch: { client: "Dana Okafor", company: "Harbor Studio", kind: "tenant_rep", need: "wants space", source: "sign", stated: ["company", "kind", "need", "source"] } },
    run: (biz, _row, patch, ctx) => openLead(biz, patch, ctx),
  },
  record: {
    effect: "internal", fields: RECORD_FIELDS, form: RECORD_FORM,
    describe: "what he says of a lead on file: step (first_call, meeting, proposal, signed, lost) with the day it happened (on), a note (or why it was lost), need, the next step with nextStepOn and nextStepAt, touched, source and who referred it; signed makes the client engaged, lost closes the deal lost (unless other leads are open on it)",
    example: { say: "had the first call with Talia, meeting Tuesday at 2", patch: { step: "first_call", nextStep: "meeting", nextStepOn: "2026-10-20", nextStepAt: "14:00" } },
    run: record,
  },
  agreement: {
    effect: "internal", form: AGREEMENT_FORM,
    describe: "his representation or listing agreement for the lead: its terms VERBATIM and its days kept on the lead (never an offer round); his own form filled from the deal and these terms is fill_document document agreement",
    example: { say: "my representation agreement for Northgate is 3% commission, 12 months", patch: { terms: { commissions: "3%", term: "12 months" } } },
    run: agreement,
  },
};

