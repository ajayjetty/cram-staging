/**
 * WHAT MOVES BETWEEN THE PEOPLE ON A DEAL, AS OPS OF ITS DESCRIPTION (New feature 74; rebuilt on the descriptions, 10-18).
 * An item is added on a deal (op add on an item between the parties: what went to whom, what is owed and by whom, or what
 * was discussed, never an offer), and one owed is marked as come back (op came_back). The person is a contact by #id, or
 * named (matched to his contacts as every person named is, personMatch.ts, or added), put on the deal in the role he says
 * when not on it yet. The
 * deal's record and its task are written through their stores (exchangeRules.ts saveExchange). Nothing is sent to anyone.
 *
 * `addItem` and `itemCameBack` are also what a closing's steps use for what a named person owes (closingOps.ts).
 */
import { resultLine } from "../../../sendResult";
import { todayInZone } from "../../../entities/hisDay";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { RefusedWrite } from "../../../entities/store";
import { getBusinessById } from "../../../db";
import { personOf } from "../../../personMatch";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { saidFields } from "../../../entities/saidFields";
import { wroteOnDeal } from "../lastList";
import { namePossessive } from "../../../../shared/possessive";
import { EXCHANGE_ITEM, EXCHANGE_OWED_BY, EXCHANGE_SIDES } from "./exchange";
import { PARTY_ROLES } from "./vocabularies";
import { dealRec, partiesOf } from "./dealWrites";
import { days, exchangesOf, isOwed, itemLine, saveExchange, sayDay, sayRole, type Exchange, type ExchangeItem, type OpenExchange } from "../exchangeRules";
import { safeZone } from "../../../timezone";
import { dealInBook } from "./deal";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const todayIn = (tz: string) => todayInZone(tz);

async function tzOf(businessId: number): Promise<string> {
  return safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | undefined)?.timezone);
}

/** The deal's record of what moved, read strictly: unread is said, never taken as none (a second record would be made). */
async function recordOf(businessId: number, dealId: number): Promise<OpenExchange | null> {
  try { return (await exchangesOf(businessId)).find((x) => x.dealId === dealId) ?? null; }
  catch { return refuse("What moved between the parties could not be read just now, so nothing was kept."); }
}

export type ItemInput = {
  dealId: number; contactId?: number; who?: string; email?: string; phone?: string; samePerson?: boolean; role?: string; forSide?: string;
  sent?: string; owes?: string; owedBy?: "them" | "me"; on?: string; dueOn?: string; discussed?: string;
};

/**
 * ONE ITEM ADDED ON A DEAL: the person by contact #id (put on the deal in the role he says when not on it), or a new person by
 * the whole name he gave (added to his contacts, then put on the deal); what went, what is owed and by whom and when it is
 * due, or what was discussed. Returns the lines to say. Refused in his words when the deal, the person or the role is not so.
 */
export async function addItem(businessId: number, input: ItemInput, said: string): Promise<{ lines: string[]; item: ExchangeItem; dealTitle: string }> {
  const tz = await tzOf(businessId);
  const today = todayIn(tz);
  const d = await dealRec(businessId, input.dealId);
  if (!d || !dealInBook(d)) refuse(`There is no deal #${input.dealId} in the book. Nothing was kept.`);
  const deal = d!;
  if (input.on && input.on > today) refuse(`Nothing was kept on ${deal.title}: the day it went or began (${sayDay(input.on)}) is still to come.`);
  if (!input.sent && !input.owes && !input.discussed) refuse(`What went, what is owed, or what was discussed? Nothing was kept on ${deal.title}.`);
  if (input.dueOn && !input.owes) refuse("A day it is due needs what is owed. Nothing was kept.");
  const parties = await partiesOf(businessId, [deal.id]);
  // The person named: matched to his contacts (email or number, else the whole name), or added; a question writes nothing.
  let named: { id: number; name: string } | null = null;
  if (input.contactId == null && input.who) {
    const who = await personOf(businessId, { name: input.who, ...(input.email ? { email: input.email } : {}), ...(input.phone ? { phone: input.phone } : {}), ...(input.samePerson != null ? { samePerson: input.samePerson } : {}) }, said, { again: "op add again", idField: "contactId" });
    if ("ask" in who) refuse(who.ask);
    named = who as { id: number; name: string };
  }
  const contactWanted = input.contactId ?? named?.id ?? null;
  let person = contactWanted != null ? parties.find((p) => p.contactId === contactWanted) : undefined;
  const lines: string[] = [];
  if (!person) {
    if (input.contactId == null && !input.who) refuse([`Who on ${deal.title}? Nothing was kept. On it now:`, ...(parties.length ? parties.map((p) => `- #${p.contactId} ${p.name ?? "someone"} (${sayRole(p.role)})`) : ["- nobody yet"])].join("\n"));
    if (!input.role) refuse(`What is ${input.who ?? `contact #${input.contactId}`} on ${deal.title}: ${PARTY_ROLES.map(sayRole).join(", ")}? Nothing was kept.`);
    const contactId = contactWanted;
    let name = named?.name ?? input.who ?? "";
    if (named == null) {
      const { CONTACT_STORE } = await import("../../../entities/horizontal");
      const c = await CONTACT_STORE.get(businessId, contactId!);
      if (!c || c.facts.removedAt != null) refuse(`There is no contact #${contactId}. Nothing was kept.`);
      name = c!.label;
    }
    const { DEAL_PARTY_STORE } = await import("./index");
    const w = await DEAL_PARTY_STORE.create(businessId, { dealId: deal.id, contactId, role: input.role, ...(input.forSide ? { note: `the ${namePossessive(input.forSide)} ${sayRole(input.role!)}` } : {}) }, { ifAbsent: true, op: "create", said });
    if (!w.ok && !w.exists) refuse(`${name} could not be put on ${deal.title}: ${w.refused}\n${resultLine({ roleHeld: { dealId: deal.id } }, [{ job: "change_a_record", kind: "deal_party", args: { op: "add", replace: true } }])}`);
    person = { id: 0, dealId: deal.id, contactId: contactId!, role: input.role!, isPrimary: null, note: null, name, email: null, phone: null };
    lines.push(`${name} is on ${deal.title} now, as ${input.forSide ? `the ${namePossessive(input.forSide)}` : "its"} ${sayRole(input.role!)}.`);
  }
  const existing = await recordOf(businessId, deal.id);
  const x: Exchange = existing ? { dealId: deal.id, dealTitle: deal.title, items: existing.items.map((i) => ({ ...i })) } : { dealId: deal.id, dealTitle: deal.title, items: [] };
  const on = input.on ?? today;
  const item: ExchangeItem = {
    n: x.items.reduce((m, i) => Math.max(m, i.n), 0) + 1, who: person.name ?? input.who ?? "", role: person.role, contactId: person.contactId, on, at: Date.now(),
    ...(input.sent ? { sent: input.sent } : {}), ...(input.owes ? { owes: input.owes, ...(input.owedBy ? { by: input.owedBy } : {}) } : {}), ...(input.owes && input.dueOn ? { dueOn: input.dueOn } : {}),
    ...(input.discussed ? { discussed: input.discussed } : {}), ...(input.forSide ? { forSide: input.forSide } : {}),
  };
  x.items.push(item);
  if (!(await saveExchange(businessId, x, existing, said))) refuse(`What moved on ${deal.title} was changed by something else at the same moment, so nothing was kept. Say it again.`);
  // WHAT IS ON FILE (rule 5): the item as its store read it back after the save, never the one built from what was sent.
  const kept = (await recordOf(businessId, deal.id))?.items.find((i) => i.n === item.n);
  if (!kept) refuse(`What moved on ${deal.title} could not be read back after it was saved, so it is not said as kept.`);
  lines.push(itemLine(kept!, today));
  // What the turn worked on: this deal (lastList.ts), as the old tool kept it.
  wroteOnDeal(businessId, deal.id);
  return { lines, item, dealTitle: deal.title };
}

/** What a person owed came back (or he gave what he owed): the item done on the day given, with what came back. */
export async function itemCameBack(businessId: number, dealId: number, itemRowId: number, on: string | undefined, back: string | undefined, said: string): Promise<string> {
  const tz = await tzOf(businessId);
  const today = todayIn(tz);
  const existing = await recordOf(businessId, dealId);
  const hit = existing?.items.find((i) => i.rowId === itemRowId);
  if (!existing || !hit) refuse("That item is not on file. Nothing was changed.");
  if (!isOwed(hit!)) refuse(`${hit!.who} ${hit!.backOn ? `already ${hit!.by === "me" ? "had it from you" : "gave it back"} on ${sayDay(hit!.backOn)}` : "owes nothing on that item"}. Nothing was changed.`);
  const day = on ?? today;
  if (day > today) refuse(`The day it came back (${sayDay(day)}) is still to come. Nothing was changed.`);
  const x: Exchange = { dealId: existing!.dealId, dealTitle: existing!.dealTitle, items: existing!.items.map((i) => ({ ...i })) };
  const it = x.items.find((i) => i.rowId === itemRowId)!;
  it.backOn = day; it.backAt = Date.now();
  if (back) it.back = back;
  if (!(await saveExchange(businessId, x, existing, said))) refuse(`What moved on ${existing!.dealTitle} was changed by something else at the same moment, so nothing was kept. Say it again.`);
  wroteOnDeal(businessId, existing!.dealId);
  // WHAT IS ON FILE (rule 5): the item read back after the save.
  const k = (await recordOf(businessId, dealId))?.items.find((i) => i.rowId === itemRowId);
  if (!k?.backOn) refuse(`What came back from ${it.who} could not be read back after it was saved, so it is not said as kept.`);
  const kDay = k!.backOn!;
  return k!.by === "me"
    ? `Done: you gave ${k!.who} ${k!.owes}, ${kDay === today ? "today" : sayDay(kDay)}, after ${days(k!.on, kDay)} day${days(k!.on, kDay) === 1 ? "" : "s"}.`
    : `Came back from ${k!.who}: ${k!.owes}${k!.back && k!.back !== k!.owes ? ` (${k!.back})` : ""}, ${kDay === today ? "today" : sayDay(kDay)}, after ${days(k!.on, kDay)} day${days(k!.on, kDay) === 1 ? "" : "s"}.`;
}

// ── The ops ──────────────────────────────────────────────────────────────────────

const DAY = (EXCHANGE_ITEM.createSchema.shape as Record<string, z.ZodTypeAny>).on;
const ADD_OWN = {
  dealId: z.number().int().positive().describe("The deal's #id."),
  contactId: z.number().int().positive().optional().describe("The person, by contact #id (on the deal, or put on it in role)."),
  who: z.string().trim().min(1).max(160).optional().describe("The person named, not given by contactId: their name EXACTLY as he said it; matched to his contacts by email or phone, else by the whole name (several or a different number asked about), else added; put on the deal in role when not on it."),
  email: z.string().trim().max(320).optional().describe("Their email, as said."),
  phone: z.string().trim().max(40).optional().describe("Their number, as said."),
  samePerson: z.boolean().optional().describe("Only on his word: true when he says they are the one of that name on file, false when someone new."),
  role: z.enum(PARTY_ROLES).optional().describe("Their role, when they are not on the deal yet."),
  forSide: z.enum(EXCHANGE_SIDES).optional().describe("Whose side they act for (an attorney, a lender)."),
  sent: z.string().trim().min(1).optional().describe("What went to them, VERBATIM."),
  owes: z.string().trim().min(1).optional().describe("What is owed, VERBATIM."),
  owedBy: z.enum(EXCHANGE_OWED_BY).optional().describe("them (they owe it) or me (he owes it to them)."),
  on: DAY.optional().describe("The day it went or the owing began, YYYY-MM-DD, a day gone by; today when he gives none."),
  dueOn: DAY.optional().describe("The day it is due, YYYY-MM-DD."),
  discussed: z.string().trim().min(1).optional().describe("What they said or asked that is NOT an offer, VERBATIM."),
  step: z.number().int().positive().optional().describe("The closing step (its #id) what is owed is: it takes the day and who it waits on."),
};
/**
 * What he said moved, fact by fact (provenance): every fact of the item the add's form takes (saidFields, from the
 * contract), but links; one passed and not stated, or guessed, is asked back, not kept.
 */
const ADD_PROVENANCE = provenanceForm([[EXCHANGE_ITEM as unknown as EntityContract, saidFields(EXCHANGE_ITEM as unknown as EntityContract, Object.keys(ADD_OWN), {
  // The owner's call (10-20): the gate covers what it always covered; the person and their role are not held.
  who: "the person named is matched to his contacts; never asked back", role: "their role on the deal; never asked back",
})]]);
const ADD_FORM = { ...ADD_PROVENANCE.shape, ...ADD_OWN };

async function add(businessId: number, _row: RecordRow | null, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  if (typeof rawPatch.dealId !== "number") refuse(`Which deal? Nothing was kept.\n${resultLine({ missing: ["dealId"] })}`);
  // What went, what is owed, what was discussed: only as he said them; one guessed or not said is asked back first.
  const { patch, asked } = gateSaid(ADD_PROVENANCE, rawPatch, ["sent", "owes", "discussed"], "change_record op add again with that fact named in stated keeps it.");
  const out = await addItem(businessId, patch as ItemInput, ctx.reason);
  const lines = [`**${out.dealTitle}: between the parties**`, ...out.lines.map((l) => `- ${l}`)];
  if (typeof patch.step === "number" && patch.owes) {
    const { stepOwedBy } = await import("./closingOps");
    lines.push(await stepOwedBy(businessId, inputId(patch.dealId, "dealId"), patch.step, out.item, typeof patch.dueOn === "string" ? patch.dueOn : undefined, ctx.reason));
  }
  const { EXCHANGE_ITEM_STORE } = await import("./index");
  const fresh = (await recordOf(businessId, inputId(patch.dealId, "dealId")))?.items.find((i) => i.n === out.item.n);
  const p = fresh?.rowId ? await EXCHANGE_ITEM_STORE.get(businessId, fresh.rowId) : null;
  const { rowOfProjection } = await import("../../../records/doors");
  const after = p ? rowOfProjection(EXCHANGE_ITEM, p) : { id: 0, label: out.item.who, fields: {} };
  return { before: { id: 0, label: after.label, fields: {} }, after, changed: [], said: [...lines, ...(asked ? ["", asked] : [])].join("\n") };
}

async function cameBack(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { EXCHANGE_STORE } = await import("./index");
  const rec = row ? await EXCHANGE_STORE.get(businessId, Number(row.fields.exchangeId)) : null;
  if (!rec) refuse("That item is not on file. Nothing was changed.");
  const said = await itemCameBack(businessId, Number(rec!.facts.dealId), row!.id, patch.on as string | undefined, patch.back as string | undefined, ctx.reason);
  return { before: row!, after: row!, changed: [{ field: "backOn", after: String(patch.on ?? "") }], said };
}

export const EXCHANGE_ITEM_OPS: Record<string, OpSpec> = {
  add: {
    effect: "internal", creates: true, form: ADD_FORM, fields: [], notOnCard: ["stated", "inferred", "samePerson"],
    describe: "what moves between the people on a deal (dealId): what went to someone (sent), what they owe or he owes them (owes, owedBy, dueOn), or what they said or asked that is NOT an offer (discussed); the person by contactId, or named (who, with email or phone when said: matched to his contacts or added) with role when not on the deal; step ties what is owed to a closing step; stated names each fact he said (one not named is asked back, not kept); nothing is sent",
    example: { say: "sent the redlined lease to Vera Holt, the landlord's attorney on Quillfield, she owes comments by Friday", patch: { dealId: 41, contactId: 77, sent: "the redlined lease", owes: "comments", dueOn: "2026-10-23", forSide: "landlord", stated: ["sent", "owes", "dueOn", "forSide"] } },
    run: (biz, row, patch, ctx) => add(biz, row, patch, ctx),
  },
  came_back: {
    effect: "internal", form: { on: DAY.optional().describe("The day it came back, YYYY-MM-DD; today when he gives none."), back: z.string().trim().min(1).optional().describe("What came back, VERBATIM.") },
    describe: "what was owed on this item came back (or he gave what he owed), on the day he says",
    example: { say: "Vera sent her comments back", patch: { back: "her comments" } },
    run: cameBack,
  },
};
